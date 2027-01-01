// 전국 통독 순위: 올해(한국 시간 1월 1일부터) 읽은 날만으로 매긴다(2027-01-01 목사님).
// 지난해 진도는 회원이 아직 접속하지 않아 남아 있어도 세지 않는다.
import { NT_ROUNDS_PER_READING } from "./ntRoundsCore.ts";
import { UNAFFILIATED_CHURCH_ID } from "./adminChurchVisibilityCore.ts";

export const NATIONAL_RANKING_LIMIT = 50;
export const NATIONAL_RANKING_SCHEMA_VERSION = 3;
export const NATIONAL_RANKING_STATUS = "published_masked_year_v3";
export const SUNGSEO_CHURCH_ID = "sungseo_promo_v1";
const SUNGSEO_CHURCH_NAME = "성서교회";

type RecordValue = Record<string, unknown>;
export type NationalRankingEntry = {
  rank: number;
  churchName: string;
  maskedName: string;
  days: number;
};
type Reader = { churchName: string; maskedName: string; units: number };

const count = (value: unknown): number =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;

/** 화면 쪽 src/utils/publicNationalRanking.js의 maskName과 같은 규칙 */
export const maskName = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim()) return "";
  const characters = Array.from(
    value.normalize("NFC").replace(/\s+/g, "").replace(/[^\p{L}\p{M}]+$/u, ""),
  );
  if (characters.length <= 1) return "＊";
  if (characters.length === 2) return `${characters[0]}＊`;
  return `${characters[0]}＊${characters.at(-1)}`;
};
const isMaskedName = (value: unknown): value is string =>
  typeof value === "string" && /^(?:＊|.＊.?)$/u.test(value);

/** 올해 읽은 분량. 하루치 = 3, 신약일독 하루치 = 1 (신약은 3일치가 1일) */
export const yearReadingUnits = (user: RecordValue, year: number): number => {
  if (user.readingYear !== year) return 0;
  const planId = typeof user.planId === "string" ? user.planId : "";
  const cycleDays = planId.startsWith("readable_") ? 60 : 365;
  const position = (Math.max(1, count(user.currentDay)) - 1) % cycleDays;
  const days = count(user.yearCompletedRounds) * cycleDays + position;
  return planId.startsWith("nt_") ? days : days * NT_ROUNDS_PER_READING;
};

const platformReaders = (
  users: RecordValue[],
  churchNames: Map<string, string>,
  year: number,
): Reader[] =>
  users.flatMap((user) => {
    if (
      user.isDeleted === true || user.recordLinkedAway === true ||
      user.excludeFromPublicStats === true ||
      user.hideFromPublicRanking === true ||
      user.fixtureType === "reading-badge-test" ||
      ["platformAdmin", "superAdmin"].includes(String(user.role || ""))
    ) return [];
    const churchId = String(user.primaryOrgId || user.churchId || "").trim();
    const churchName = churchNames.get(churchId);
    const maskedName = maskName(user.name);
    return churchName && maskedName
      ? [{ churchName, maskedName, units: yearReadingUnits(user, year) }]
      : [];
  });

/** 성서교회 앱은 저장소가 달라, 올해 읽은 분량만 따로 받아 둔 문서를 쓴다. */
const sungseoReaders = (
  source: RecordValue | null,
  year: number,
): Reader[] => {
  if (source?.year !== year || !Array.isArray(source.entries)) return [];
  return source.entries.flatMap((entry) => {
    const row = entry && typeof entry === "object" ? entry as RecordValue : {};
    return isMaskedName(row.maskedName)
      ? [{
        churchName: SUNGSEO_CHURCH_NAME,
        maskedName: row.maskedName,
        units: count(row.units),
      }]
      : [];
  });
};

const compareText = (left: string, right: string) =>
  left.localeCompare(right, "ko");

export const buildNationalRanking = (
  input: {
    users: RecordValue[];
    churches: Array<{ id: string; data: RecordValue }>;
    sungseo: RecordValue | null;
  },
  year: number,
): NationalRankingEntry[] => {
  const churchNames = new Map(
    input.churches.flatMap(({ id, data }): Array<[string, string]> => {
      const name = String(data.name || data.churchName || "").trim();
      return name && data.isDeleted !== true && data.isVirtual !== true &&
          data.hiddenFromDirectory !== true && id !== UNAFFILIATED_CHURCH_ID &&
          id !== SUNGSEO_CHURCH_ID
        ? [[id, name]]
        : [];
    }),
  );
  const readers = [
    ...platformReaders(input.users, churchNames, year),
    ...sungseoReaders(input.sungseo, year),
  ].filter(({ units }) => units >= NT_ROUNDS_PER_READING)
    .sort((left, right) =>
      right.units - left.units ||
      compareText(left.churchName, right.churchName) ||
      compareText(left.maskedName, right.maskedName)
    );
  // 읽은 날 수가 같으면 같은 순위다.
  const days = readers.map(({ units }) =>
    Math.floor(units / NT_ROUNDS_PER_READING)
  );
  return readers.slice(0, NATIONAL_RANKING_LIMIT).map((reader, index) => ({
    rank: days.indexOf(days[index]) + 1,
    churchName: reader.churchName,
    maskedName: reader.maskedName,
    days: days[index],
  }));
};
