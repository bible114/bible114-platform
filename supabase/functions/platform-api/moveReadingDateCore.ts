// 날짜 설정에서 고른 날짜로 옮길 때의 Day와 시작 날짜(dayOffset).
// 화면의 확인 문구는 src/utils/dateChange.js가 같은 식으로 계산한다
// (scripts/validate-date-change.mjs가 두 결과를 대조한다).
//
// 독수는 마지막 Day에서 오른다. 읽는 도중 dayOffset만 바꾸면 본문의 끝과
// 마지막 Day가 어긋나, 끝까지 읽어도 독수가 오르지 않는다. 그래서 시작 날짜는
// Day 1에서만 정하고 도중에는 Day를 고른 날짜로 옮긴다.
export type ReadingDateTarget = { currentDay: number; dayOffset: number };

export const resolveReadingDate = (
  currentDay: number,
  dayOffset: number,
  dateOffset: number,
  totalDays = 365,
): ReadingDateTarget => {
  const mod = (value: number) => ((value % totalDays) + totalDays) % totalDays;
  const day = mod(currentDay - 1) + 1;
  const startHere = { currentDay: 1, dayOffset: dateOffset };
  if (day === 1) return startHere;

  const nextDay = mod(dateOffset - dayOffset) + 1;
  // 반 바퀴 넘게 앞으로 튀면 시작 날짜보다 앞을 고른 것이다. 완독 직전으로 보내지 않는다.
  if (nextDay - day > Math.floor(totalDays / 2)) return startHere;
  return { currentDay: nextDay, dayOffset };
};
