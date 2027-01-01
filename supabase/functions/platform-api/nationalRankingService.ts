import { PlatformError } from "../_shared/errors.ts";
import {
  commitWrites,
  getDocument,
  listCollectionDocuments,
  updateWrite,
} from "../_shared/firestore.ts";
import { getCalendarDateKst } from "../_shared/time.ts";
import {
  buildNationalRace,
  buildNationalRaceMe,
  isMissingFromTop,
  isNationalDayCounts,
  isPersonalMember,
  memberChurchId,
  NATIONAL_RANKING_SCHEMA_VERSION,
  NATIONAL_RANKING_STATUS,
  type NationalDayCount,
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

type NationalRankingResult = {
  year: number;
  updatedAt: string;
  entries: NationalRankingEntry[];
};
export type NationalRaceResult = NationalRankingResult & {
  leaders: NationalRankingEntry[];
  total: number;
  me: NationalRankingEntry | null;
};

type Computed = {
  updatedAt: string;
  entries: NationalRankingEntry[];
  leaders: NationalRankingEntry[];
  total: number;
  dayCounts: NationalDayCount[];
  users: Array<{ name: string; data: RecordValue }> | null;
  churches: Array<{ id: string; data: RecordValue }> | null;
};

/**
 * 전국 순위. 새 화면은 options.race로 레이스 재료(교회별 선두·전체 인원·나)까지 받는다.
 * race가 없으면 지금 열려 있는 옛 화면을 위해 응답이 예전과 꼭 같다.
 */
export function getNationalRanking(
  service: { token: string; projectId: string },
  identity: { uid: string; anonymous: boolean },
  overrides?: Partial<NationalRankingDependencies>,
  options?: { race?: false },
): Promise<NationalRankingResult>;
export function getNationalRanking(
  service: { token: string; projectId: string },
  identity: { uid: string; anonymous: boolean },
  overrides: Partial<NationalRankingDependencies> | undefined,
  options: { race: true; fresh?: boolean },
): Promise<NationalRaceResult>;
export async function getNationalRanking(
  service: { token: string; projectId: string },
  identity: { uid: string; anonymous: boolean },
  overrides: Partial<NationalRankingDependencies> = {},
  options: { race?: boolean; fresh?: boolean } = {},
): Promise<NationalRankingResult | NationalRaceResult> {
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
  let computed: Computed;
  // 예전 모양으로 저장된 사본(새 칸 없음)은 쓰지 않고 새로 센다.
  if (
    options.fresh !== true &&
    saved.national_ranking_schema_version === NATIONAL_RANKING_SCHEMA_VERSION &&
    saved.national_ranking_year === year &&
    Array.isArray(saved.national_ranking) &&
    Array.isArray(saved.national_ranking_leaders) &&
    Number.isSafeInteger(saved.national_ranking_total) &&
    isNationalDayCounts(saved.national_ranking_day_counts) &&
    age >= 0 && age < REFRESH_INTERVAL_MS
  ) {
    computed = {
      updatedAt: savedAt.toISOString(),
      entries: saved.national_ranking as NationalRankingEntry[],
      leaders: saved.national_ranking_leaders as NationalRankingEntry[],
      total: Number(saved.national_ranking_total),
      dayCounts: saved.national_ranking_day_counts,
      users: null,
      churches: null,
    };
  } else {
    const [users, churchDocuments, sungseo] = await Promise.all([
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
    const churches = churchDocuments.map(({ name, data }) => ({
      id: name.split("/").at(-1) || "",
      data,
    }));
    const race = buildNationalRace({
      users: users.map(({ data }) => data),
      churches,
      sungseo: sungseo?.data || null,
    }, year);
    const fields = {
      national_ranking: race.entries,
      national_ranking_leaders: race.leaders,
      national_ranking_total: race.total,
      national_ranking_day_counts: race.dayCounts,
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
    computed = {
      updatedAt: now.toISOString(),
      ...race,
      users,
      churches,
    };
  }

  const base = {
    year,
    updatedAt: computed.updatedAt,
    entries: computed.entries,
  };
  if (options.race !== true) return base;

  // 나는 공개 문서에 저장하지 않고, 부를 때마다 본인 기록 한 건으로 센다.
  const userData = computed.users
    ? computed.users.find(({ name }) => name.split("/").at(-1) === identity.uid)
      ?.data || null
    : (await dependencies.getDocument<RecordValue>(
      token,
      projectId,
      `users/${identity.uid}`,
    ))?.data || null;
  const churchId = userData && !isPersonalMember(userData)
    ? memberChurchId(userData)
    : "";
  let church: { id: string; data: RecordValue } | null = null;
  // 이상한 교회 번호로 다른 문서를 읽지 않게 한다.
  if (
    churchId && !churchId.includes("/") && churchId !== "." && churchId !== ".."
  ) {
    church = computed.churches
      ? computed.churches.find(({ id }) => id === churchId) || null
      : await dependencies.getDocument<RecordValue>(
        token,
        projectId,
        `churches/${churchId}`,
      ).then((document) =>
        document ? { id: churchId, data: document.data } : null
      );
  }
  const me = buildNationalRaceMe(userData, church, computed.dayCounts, year);
  // 사본을 만든 뒤에 읽었으면 명단에 어제의 내가 남아 둘로 보인다. 그때만 한 번 새로 센다.
  if (me && computed.users === null && isMissingFromTop(me, computed.entries)) {
    return await getNationalRanking(service, identity, overrides, {
      race: true,
      fresh: true,
    });
  }
  return { ...base, leaders: computed.leaders, total: computed.total, me };
}
