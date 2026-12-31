import { getNtLifetimeDiscount, getNtYearDiscount } from './ntRounds.js';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export const getCalendarYearKst = (now = Date.now()) => (
    new Date(Number(now) + KST_OFFSET_MS).getUTCFullYear()
);

const nonNegativeInteger = (value, fallback = 0) => (
    Number.isSafeInteger(value) && value >= 0 ? value : fallback
);

// 화면에 보이는 전체 독수(신약일독 3회 = 1독)
export const getLifetimeCompletedRounds = user => Math.max(0, Math.max(
    nonNegativeInteger(user?.lifetimeCompletedRounds),
    nonNegativeInteger(user?.yearCompletedRounds),
    nonNegativeInteger(user?.readCount, 1) - 1,
) - getNtLifetimeDiscount(user));

// 올해 계획을 끝까지 돈 횟수 그대로. 읽은 날 수를 셀 때만 쓴다.
export const getYearReadingCycles = (user, year = getCalendarYearKst()) => {
    if (Number.isSafeInteger(user?.readingYear)) {
        return user.readingYear === year
            ? nonNegativeInteger(user?.yearCompletedRounds)
            : 0;
    }
    return Math.max(0, nonNegativeInteger(user?.readCount, 1) - 1);
};

// 화면에 보이는 올해 독수(신약일독 3회 = 1독)
export const getYearCompletedRounds = (user, year = getCalendarYearKst()) => (
    Math.max(0, getYearReadingCycles(user, year) - getNtYearDiscount(user, year))
);

// 지난해 기록에 머물러 있는지. 회원이 새해에 처음 접속해야 서버 기록이 0으로 바뀌므로 그 전까지 화면에서 가려 준다.
export const isPastReadingYear = (user, year = getCalendarYearKst()) => (
    Number.isSafeInteger(user?.readingYear) && user.readingYear < year
);

// 새해에 아직 접속하지 않은 회원을 레이스·순위에서 0일·0점으로 보인다(화면에서만, 저장된 기록은 그대로).
export const resetPastYearProgress = (member, year = getCalendarYearKst()) => {
    const readThisYear = new RegExp(`\\b${year}\\b`).test(String(member?.lastReadDate || ''));
    const past = Number.isSafeInteger(member?.readingYear) ? member.readingYear < year : !readThisYear;
    return past
        ? { ...member, currentDay: 1, readingYear: year, yearCompletedRounds: 0, score: 0 }
        : member;
};

export const needsAnnualReadingSync = (user, year = getCalendarYearKst()) => (
    !Number.isSafeInteger(user?.readingYear)
    || user.readingYear !== year
    || !Number.isSafeInteger(user?.yearCompletedRounds)
    || user.yearCompletedRounds < 0
    || !Number.isSafeInteger(user?.lifetimeCompletedRounds)
    || user.lifetimeCompletedRounds < 0
);
