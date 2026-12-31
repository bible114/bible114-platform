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

export const needsAnnualReadingSync = (user, year = getCalendarYearKst()) => (
    !Number.isSafeInteger(user?.readingYear)
    || user.readingYear !== year
    || !Number.isSafeInteger(user?.yearCompletedRounds)
    || user.yearCompletedRounds < 0
    || !Number.isSafeInteger(user?.lifetimeCompletedRounds)
    || user.lifetimeCompletedRounds < 0
);
