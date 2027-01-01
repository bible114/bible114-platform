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

/** 교회에 속하지 않은 개인회원. 교회 이름 자리에 이 글을 쓴다. */
export const PERSONAL_MEMBER_NAME = "개인회원";
/** 교회마다 맨 앞 한 분은 이만큼까지만 저장한다(교회가 아주 많아져도 문서가 커지지 않게). */
export const NATIONAL_RANKING_LEADER_LIMIT = 300;

export type ChurchInput = { id: string; data: RecordValue };

/** 순위에 나올 수 있는 교회만. 닫은·숨긴·지운·이름 없는 교회는 뺀다. */
export const publicChurchName = (church: ChurchInput | null): string => {
  if (!church) return "";
  const { id, data } = church;
  const name = String(data.name || data.churchName || "").trim();
  return name && data.isDeleted !== true && data.isVirtual !== true &&
      data.hiddenFromDirectory !== true && id !== UNAFFILIATED_CHURCH_ID &&
      id !== SUNGSEO_CHURCH_ID
    ? name
    : "";
};

/** 회원이 적힌 교회 번호. 개인 계정은 primaryOrgId, 옛 가입은 churchId(화면 memberChurch.js와 같은 순서). */
export const memberChurchId = (user: RecordValue): string =>
  String(
    (user.accountType === "personal" ? user.primaryOrgId : user.churchId) ||
      user.primaryOrgId || user.churchId || "",
  ).trim();

/** 교회 없이 혼자 읽는 개인 계정인지. 닫힌 교회 교인을 개인회원으로 바꾸지 않도록 교회 번호가 비었거나 '소속 없음'일 때만. */
export const isPersonalMember = (user: RecordValue): boolean => {
  const churchId = memberChurchId(user);
  return churchId === UNAFFILIATED_CHURCH_ID ||
    (!churchId && user.accountType === "personal");
};

const isPublicReader = (user: RecordValue): boolean =>
  !(
    user.isDeleted === true || user.recordLinkedAway === true ||
    user.excludeFromPublicStats === true ||
    user.hideFromPublicRanking === true ||
    user.fixtureType === "reading-badge-test" ||
    ["platformAdmin", "superAdmin"].includes(String(user.role || ""))
  );

/** 바이블114 회원 한 분을 순위에 올릴 모양으로. 못 올리면 null. */
export const platformReader = (
  user: RecordValue,
  churchName: (churchId: string) => string,
  year: number,
): Reader | null => {
  if (!isPublicReader(user)) return null;
  const name = isPersonalMember(user)
    ? PERSONAL_MEMBER_NAME
    : churchName(memberChurchId(user));
  const maskedName = maskName(user.name);
  return name && maskedName
    ? { churchName: name, maskedName, units: yearReadingUnits(user, year) }
    : null;
};

const platformReaders = (
  users: RecordValue[],
  churchNames: Map<string, string>,
  year: number,
): Reader[] =>
  users.flatMap((user) => {
    const reader = platformReader(
      user,
      (id) => churchNames.get(id) || "",
      year,
    );
    return reader ? [reader] : [];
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

export type NationalDayCount = { days: number; count: number };
export type NationalRace = {
  entries: NationalRankingEntry[];
  leaders: NationalRankingEntry[];
  total: number;
  dayCounts: NationalDayCount[];
};

/** 하루 이상 읽은 분만, 많이 읽은 순서로. 날수가 같으면 같은 등수. */
export const buildNationalRace = (
  input: {
    users: RecordValue[];
    churches: ChurchInput[];
    sungseo: RecordValue | null;
  },
  year: number,
): NationalRace => {
  const churchNames = new Map(
    input.churches.flatMap((church): Array<[string, string]> => {
      const name = publicChurchName(church);
      return name ? [[church.id, name]] : [];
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
  const ranked = readers.map((reader, index) => ({
    rank: days.indexOf(days[index]) + 1,
    churchName: reader.churchName,
    maskedName: reader.maskedName,
    days: days[index],
  }));
  const entries = ranked.slice(0, NATIONAL_RANKING_LIMIT);
  // 교회마다 맨 앞 한 분. 50위 안에 이미 그 교회 분이 있으면 뺀다.
  const seen = new Set(entries.map(({ churchName }) => churchName));
  const leaders = ranked.slice(NATIONAL_RANKING_LIMIT).filter((entry) => {
    if (seen.has(entry.churchName)) return false;
    seen.add(entry.churchName);
    return true;
  }).slice(0, NATIONAL_RANKING_LEADER_LIMIT);
  const counts = new Map<number, number>();
  for (const value of days) counts.set(value, (counts.get(value) || 0) + 1);
  return {
    entries,
    leaders,
    total: ranked.length,
    dayCounts: [...counts].map(([value, count]) => ({ days: value, count })),
  };
};

export const buildNationalRanking = (
  input: {
    users: RecordValue[];
    churches: ChurchInput[];
    sungseo: RecordValue | null;
  },
  year: number,
): NationalRankingEntry[] => buildNationalRace(input, year).entries;

/** 저장해 둔 날수별 인원으로 센 진짜 전국 등수: 나보다 많이 읽은 분 수 + 1 */
export const rankFromDayCounts = (
  dayCounts: NationalDayCount[],
  days: number,
): number =>
  1 +
  dayCounts.reduce(
    (sum, entry) => entry.days > days ? sum + entry.count : sum,
    0,
  );

/** 로그인한 본인 한 분의 자리. 안 읽었거나 숨김·관리자·닫힌 교회면 null. */
export const buildNationalRaceMe = (
  user: RecordValue | null,
  church: ChurchInput | null,
  dayCounts: NationalDayCount[],
  year: number,
): NationalRankingEntry | null => {
  if (!user) return null;
  const reader = platformReader(
    user,
    (id) => church && church.id === id ? publicChurchName(church) : "",
    year,
  );
  if (!reader || reader.units < NT_ROUNDS_PER_READING) return null;
  const days = Math.floor(reader.units / NT_ROUNDS_PER_READING);
  return {
    rank: rankFromDayCounts(dayCounts, days),
    churchName: reader.churchName,
    maskedName: reader.maskedName,
    days,
  };
};

/** 저장된 순위 칸이 새 모양(교회별 선두·전체 인원·날수별 인원)까지 다 갖췄는지 */
export const isNationalDayCounts = (
  value: unknown,
): value is NationalDayCount[] =>
  Array.isArray(value) &&
  value.every((entry) =>
    entry && typeof entry === "object" &&
    Number.isSafeInteger((entry as RecordValue).days) &&
    Number.isSafeInteger((entry as RecordValue).count)
  );

/** 날수로는 50명 안인데 저장된 명단에 없는지(명단을 만든 뒤에 읽은 경우) */
export const isMissingFromTop = (
  me: NationalRankingEntry,
  entries: NationalRankingEntry[],
): boolean =>
  (entries.length < NATIONAL_RANKING_LIMIT ||
    me.days > entries[entries.length - 1].days) &&
  !entries.some((entry) =>
    entry.days === me.days && entry.churchName === me.churchName &&
    entry.maskedName === me.maskedName
  );
