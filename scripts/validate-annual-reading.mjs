import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    getCalendarYearKst,
    getLifetimeCompletedRounds,
    getYearCompletedRounds,
    isPastReadingYear,
    needsAnnualReadingSync,
    resetPastYearProgress,
} from '../src/utils/annualReading.js';
import { getDaysRead } from '../src/utils/readingProgress.js';

assert.equal(getCalendarYearKst(Date.parse('2026-12-31T14:59:59Z')), 2026);
assert.equal(getCalendarYearKst(Date.parse('2026-12-31T15:00:00Z')), 2027);

const current = {
    readingYear: 2027,
    yearCompletedRounds: 2,
    lifetimeCompletedRounds: 12,
    readCount: 13,
};
assert.equal(getYearCompletedRounds(current, 2027), 2);
assert.equal(getLifetimeCompletedRounds(current), 12);
assert.equal(needsAnnualReadingSync(current, 2027), false);

assert.equal(getYearCompletedRounds(current, 2028), 0);
assert.equal(needsAnnualReadingSync(current, 2028), true);

const legacy = { readCount: 11 };
assert.equal(getYearCompletedRounds(legacy, 2026), 10);
assert.equal(getLifetimeCompletedRounds(legacy), 10);
assert.equal(needsAnnualReadingSync(legacy, 2026), true);

// 새해에 아직 접속하지 않은 회원은 레이스에서 0일·0점, 접속해 읽은 회원은 읽은 만큼. 전체 독수는 그대로.
const lastYear = {
    planId: '1year_revised', currentDay: 200, readCount: 3, readingYear: 2026, yearCompletedRounds: 2,
    lifetimeCompletedRounds: 2, score: 900, lastReadDate: 'Thu Dec 31 2026',
};
assert.equal(isPastReadingYear(lastYear, 2026), false);
assert.equal(isPastReadingYear(lastYear, 2027), true);
assert.equal(resetPastYearProgress(lastYear, 2026), lastYear);
const reset = resetPastYearProgress(lastYear, 2027);
assert.deepEqual(
    [reset.currentDay, reset.yearCompletedRounds, reset.score, getLifetimeCompletedRounds(reset), lastYear.currentDay],
    [1, 0, 0, 2, 200],
);
const readToday = { ...lastYear, currentDay: 2, readingYear: 2027, yearCompletedRounds: 0, score: 10, lastReadDate: 'Fri Jan 01 2027' };
assert.equal(resetPastYearProgress(readToday, 2027), readToday);
assert.equal(resetPastYearProgress({ ...lastYear, readingYear: null }, 2027).currentDay, 1);
const thisYear = getCalendarYearKst();
assert.equal(getDaysRead({ ...lastYear, readingYear: thisYear - 1 }), 0);
assert.equal(getDaysRead({ ...readToday, readingYear: thisYear }), 1);

const reader = fs.readFileSync(new URL('../src/components/dashboard/BibleReader.jsx', import.meta.url), 'utf8');
const auth = fs.readFileSync(new URL('../src/hooks/useUserAuth.js', import.meta.url), 'utf8');
const normalization = fs.readFileSync(new URL('../supabase/functions/platform-api/normalizeLegacyReadingPositionService.ts', import.meta.url), 'utf8');
assert.match(reader, /올해 \{yearCompletedRounds\}독/);
assert.match(reader, /전체 \{lifetimeCompletedRounds\}독/);
assert.match(auth, /needsAnnualReadingSync\(user\)/);
assert.match(normalization, /currentDay: isNewYear \? 1/);
assert.match(normalization, /yearCompletedRounds: isNewYear[\s\S]*\? 0/);
assert.match(normalization, /score: isNewYear \? 0/);
assert.match(normalization, /startDate: `\$\{currentYear\}-01-01`/);

const actions = fs.readFileSync(new URL('../src/hooks/useUserBibleActions.js', import.meta.url), 'utf8');
assert.match(actions, /if \(isPastReadingYear\(requestStartUser\)\)[\s\S]*await syncNewYear\(\)/, '켜 둔 채 새해가 되면 읽기 전에 새해 기록을 준비해야 합니다.');

console.log('annual reading validation passed');
