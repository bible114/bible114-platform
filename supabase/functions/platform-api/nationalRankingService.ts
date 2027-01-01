import { PlatformError } from "../_shared/errors.ts";
import {
  commitWrites,
  getDocument,
  listCollectionDocuments,
  updateWrite,
} from "../_shared/firestore.ts";
import { getCalendarDateKst } from "../_shared/time.ts";
import {
  buildNationalRanking,
  NATIONAL_RANKING_SCHEMA_VERSION,
  NATIONAL_RANKING_STATUS,
  type NationalRankingEntry,
} from "./nationalRankingCore.ts";

/** 누가 열 때마다 모두 세면 읽기 요금이 커지므로, 이 시간 안에는 만들어 둔 순위를 준다. */
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const STATS_PATH = "settings/platformStats";
const SUNGSEO_SOURCE_PATH = "platformInternal/nationalRankingSungseo";

type RecordValue = Record<string, unknown>;
export type NationalRankingDependencies = {
  getDocument: typeof getDocument;
  listCollectionDocuments: typeof listCollectionDocuments;
  commitWrites: typeof commitWrites;
  updateWrite: typeof updateWrite;
  now: () => Date;
};
const DEFAULT_DEPENDENCIES: NationalRankingDependencies = {
  getDocument,
  listCollectionDocuments,
  commitWrites,
  updateWrite,
  now: () => new Date(),
};

export const getNationalRanking = async (
  service: { token: string; projectId: string },
  identity: { uid: string; anonymous: boolean },
  overrides: Partial<NationalRankingDependencies> = {},
): Promise<
  { year: number; updatedAt: string; entries: NationalRankingEntry[] }
> => {
  if (!identity.uid || identity.anonymous) throw new PlatformError("FORBIDDEN");
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  const { token, projectId } = service;
  const now = dependencies.now();
  const date = getCalendarDateKst(now);
  const year = Number(date.slice(0, 4));

  const stats = await dependencies.getDocument<RecordValue>(
    token,
    projectId,
    STATS_PATH,
  );
  const saved = stats?.data || {};
  const savedAt = new Date(String(saved.national_ranking_updated_at || ""));
  const age = now.getTime() - savedAt.getTime();
  if (
    saved.national_ranking_schema_version === NATIONAL_RANKING_SCHEMA_VERSION &&
    saved.national_ranking_year === year &&
    Array.isArray(saved.national_ranking) &&
    age >= 0 && age < REFRESH_INTERVAL_MS
  ) {
    return {
      year,
      updatedAt: savedAt.toISOString(),
      entries: saved.national_ranking as NationalRankingEntry[],
    };
  }

  const [users, churches, sungseo] = await Promise.all([
    dependencies.listCollectionDocuments<RecordValue>(
      token,
      projectId,
      "users",
    ),
    dependencies.listCollectionDocuments<RecordValue>(
      token,
      projectId,
      "churches",
    ),
    dependencies.getDocument<RecordValue>(
      token,
      projectId,
      SUNGSEO_SOURCE_PATH,
    ),
  ]);
  const entries = buildNationalRanking({
    users: users.map(({ data }) => data),
    churches: churches.map(({ name, data }) => ({
      id: name.split("/").at(-1) || "",
      data,
    })),
    sungseo: sungseo?.data || null,
  }, year);
  const fields = {
    national_ranking: entries,
    national_ranking_year: year,
    national_ranking_date: date,
    national_ranking_updated_at: now,
    national_ranking_schema_version: NATIONAL_RANKING_SCHEMA_VERSION,
    national_ranking_publication_status: NATIONAL_RANKING_STATUS,
  };
  // 순위 칸만 바꾼다. 읽은 사람 수 같은 다른 통계는 건드리지 않는다.
  await dependencies.commitWrites(token, projectId, [
    dependencies.updateWrite(projectId, STATS_PATH, fields, {
      updateMask: Object.keys(fields),
    }),
  ]);
  return { year, updatedAt: now.toISOString(), entries };
};
