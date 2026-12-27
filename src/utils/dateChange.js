// 날짜 설정 확인 문구용 계산. 실제 저장은 서버(moveReadingDateCore.ts)가 같은 식으로 한다.
// 두 식이 같은지는 scripts/validate-date-change.mjs가 대조한다.
export const resolveReadingDate = (currentDay, dayOffset, dateOffset, totalDays = 365) => {
    const mod = (value) => ((value % totalDays) + totalDays) % totalDays;
    const day = mod(currentDay - 1) + 1;
    const startHere = { currentDay: 1, dayOffset: dateOffset };
    if (day === 1) return startHere;

    const nextDay = mod(dateOffset - dayOffset) + 1;
    if (nextDay - day > Math.floor(totalDays / 2)) return startHere;
    return { currentDay: nextDay, dayOffset };
};
