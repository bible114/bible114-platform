// 신약일독은 3회 마쳐야 1독이다(2027년 1월 1일 이후 마친 것부터, 지난 기록은 그대로).
// 화면 쪽 src/utils/ntRounds.js와 같은 계산이다. readCount 등 기존 숫자는 바꾸지 않는다.
export const NT_ROUNDS_PER_READING = 3;
export const NT_ROUNDS_START_YEAR = 2027;

type NtRoundsSource = {
  ntRounds?: unknown;
  ntRoundsYear?: unknown;
  ntRoundsYearBase?: unknown;
};

export type NtRoundsFields = {
  ntRounds: number;
  ntRoundsYear: number;
  ntRoundsYearBase: number;
};

const count = (value: unknown): number =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;

/** 신약일독을 한 번이라도 마친 사람에게만 있는 칸. 없으면 빈 값이라 기존 응답이 그대로다. */
export const pickNtRounds = (
  value: NtRoundsSource,
): NtRoundsFields | Record<string, never> => {
  const ntRounds = count(value.ntRounds);
  return ntRounds > 0
    ? {
      ntRounds,
      ntRoundsYear: count(value.ntRoundsYear),
      ntRoundsYearBase: Math.min(count(value.ntRoundsYearBase), ntRounds),
    }
    : {};
};

/** 한 바퀴를 마쳤을 때 새로 적을 신약 횟수. 신약일독이 아니거나 2027년 전이면 null. */
export const advanceNtRounds = (
  user: NtRoundsSource & { planId?: unknown },
  year: number,
): NtRoundsFields | null => {
  if (
    year < NT_ROUNDS_START_YEAR || typeof user.planId !== "string" ||
    !user.planId.startsWith("nt_")
  ) return null;
  const before = count(user.ntRounds);
  return {
    ntRounds: before + 1,
    ntRoundsYear: year,
    ntRoundsYearBase: count(user.ntRoundsYear) === year
      ? Math.min(count(user.ntRoundsYearBase), before)
      : before,
  };
};

/** 전체 독수에서 뺄, 아직 1독이 안 된 신약 횟수 */
export const ntLifetimeDiscount = (value: NtRoundsSource): number => {
  const rounds = count(value.ntRounds);
  return rounds - Math.floor(rounds / NT_ROUNDS_PER_READING);
};

/** 그해 독수에서 뺄, 아직 1독이 안 된 신약 횟수 */
export const ntYearDiscount = (value: NtRoundsSource, year: number): number => {
  if (count(value.ntRoundsYear) !== year) return 0;
  const rounds = count(value.ntRounds);
  return ntLifetimeDiscount({ ntRounds: rounds }) -
    ntLifetimeDiscount({
      ntRounds: Math.min(count(value.ntRoundsYearBase), rounds),
    });
};

/** 두 계정 기록을 합칠 때. 올해 독수를 더하지 않으면 새 계정의 올해분도 더하지 않는다. */
export const mergeNtRounds = (
  legacy: NtRoundsSource,
  source: NtRoundsSource,
  sumsYear: boolean,
): NtRoundsFields | Record<string, never> => {
  if (count(source.ntRounds) === 0) return {};
  const year = sumsYear
    ? Math.max(count(legacy.ntRoundsYear), count(source.ntRoundsYear))
    : count(legacy.ntRoundsYear);
  const base = (value: NtRoundsSource) =>
    count(value.ntRoundsYear) === year
      ? Math.min(count(value.ntRoundsYearBase), count(value.ntRounds))
      : count(value.ntRounds);
  return {
    ntRounds: count(legacy.ntRounds) + count(source.ntRounds),
    ntRoundsYear: year,
    ntRoundsYearBase: base(legacy) +
      (sumsYear ? base(source) : count(source.ntRounds)),
  };
};
