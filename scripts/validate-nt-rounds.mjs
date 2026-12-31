// 신약일독 3회 = 1독. 서버와 화면 계산을 같은 사람 기록으로 끝까지 돌려 본다.
import assert from 'node:assert/strict';
import { calculateReadCompletion } from '../supabase/functions/platform-api/readCore.ts';
import { mergeUserRecords } from '../supabase/functions/platform-api/recordLinkCore.ts';
import { ntLifetimeDiscount } from '../supabase/functions/platform-api/ntRoundsCore.ts';
import { getLifetimeCompletedRounds, getYearCompletedRounds } from '../src/utils/annualReading.js';
import { getNtLifetimeDiscount, getNtProgressLabel } from '../src/utils/ntRounds.js';
import { getDaysRead } from '../src/utils/readingProgress.js';
import { splitNtRounds } from '../src/utils/platformApi.js';
import { normalizeCommunityProgressMember } from '../src/utils/capacityApi.js';
import { projectCommunityProgressMember } from '../supabase/functions/platform-api/communityProgressCore.ts';

const finish = (user, planId, year) => {
    const day = planId.startsWith('readable') ? 60 : 365;
    const start = user.readingYear === year ? user : { ...user, readingYear: year, yearCompletedRounds: 0 };
    const result = calculateReadCompletion(
        { ...start, planId, currentDay: day },
        { cycle: start.readCount, day },
        new Date(Date.UTC(year, 5, 15)).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+).*/, '$1 $3 $2 $4'),
    );
    assert.equal(result.status, 'ready');
    return { ...start, ...result.updateData, planId };
};
const shown = (user, year) => [getYearCompletedRounds(user, year), getLifetimeCompletedRounds(user), getNtProgressLabel(user)];
const fresh = { readCount: 1, readingYear: 2026, yearCompletedRounds: 0, lifetimeCompletedRounds: 0 };

// 2026년까지는 지금처럼 1회 = 1독이고 지난 기록이 그대로다.
let user = finish(fresh, 'nt_new', 2026);
assert.deepEqual(shown(user, 2026), [1, 1, '']);
assert.equal('ntRounds' in user, false);

// 2027년 두 번, 2028년 한 번: 해가 바뀌어도 이어져 2028년에 1독이 된다.
user = finish(user, 'nt_new', 2027);
assert.deepEqual(shown(user, 2027), [0, 1, '신약 1/3']);
assert.equal(user.readCount, 3, '읽는 자리 번호는 그대로 오른다');
assert.equal(getDaysRead({ ...user, readingYear: new Date().getFullYear() }), 365, '읽은 날수는 줄지 않는다');
user = finish(user, 'nt_revised', 2027);
assert.deepEqual(shown(user, 2027), [0, 1, '신약 2/3']);
assert.deepEqual(shown({ ...user, readingYear: 2028, yearCompletedRounds: 0 }, 2028), [0, 1, '신약 2/3']);
// 사이에 일년일독을 마쳐도 1독으로 바로 세고 신약 횟수는 남는다.
user = finish(user, '1year_new', 2028);
assert.deepEqual(shown(user, 2028), [1, 2, '신약 2/3']);
user = finish(user, 'nt_new', 2028);
assert.deepEqual(shown(user, 2028), [2, 3, '']);
for (let i = 0; i < 3; i += 1) user = finish(user, 'nt_easy', 2028);
assert.deepEqual(shown(user, 2028), [3, 4, '']);

// 어떤 순서로 읽어도: 독수는 줄지 않고, 전체 = 일년일독·60일 횟수 + 신약 횟수 ÷ 3.
let seed = 7;
const next = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
for (let person = 0; person < 300; person += 1) {
    let current = { ...fresh };
    let whole = 0;
    let nt = 0;
    let year = 2027;
    let perYear = 0;
    for (let step = 0; step < 14; step += 1) {
        if (next(4) === 0) { year += 1; perYear = 0; }
        const planId = ['nt_new', 'nt_revised', '1year_revised', 'readable_new'][next(4)];
        const before = Math.floor(nt / 3);
        if (planId.startsWith('nt_')) nt += 1; else whole += 1;
        perYear += planId.startsWith('nt_') ? Math.floor(nt / 3) - before : 1;
        current = finish(current, planId, year);
        assert.equal(getLifetimeCompletedRounds(current), whole + Math.floor(nt / 3));
        assert.equal(getYearCompletedRounds(current, year), perYear);
        assert.equal(getNtLifetimeDiscount(current), ntLifetimeDiscount(current));
    }
}

// 두 계정을 합치면 신약 횟수도 더한다(2회 + 1회 = 1독).
const two = finish(finish(fresh, 'nt_new', 2027), 'nt_new', 2027);
const one = finish(fresh, 'nt_new', 2027);
const merged = { ...two, ...mergeUserRecords(two, one) };
assert.deepEqual(shown(merged, 2027), [1, 1, '']);
// 다른 해 기록은 올해 앞에 읽은 것으로 붙어, 올해 2회와 합쳐 1독이 된다.
const oldYear = { ...two, ...mergeUserRecords(two, finish(fresh, 'nt_new', 2028)) };
assert.deepEqual(shown(oldYear, 2027), [1, 1, '']);

// 응답: 칸이 없던 예전 응답도 받고, 세 칸 중 일부만 오면 거부한다.
assert.deepEqual(splitNtRounds({ a: 1 }), { ntRounds: {}, rest: { a: 1 } });
assert.equal(splitNtRounds({ ntRounds: 1 }).ntRounds, null);
assert.equal(splitNtRounds({ ntRounds: 1, ntRoundsYear: 2027, ntRoundsYearBase: 2 }).ntRounds, null);
for (const row of [{ ...one, name: '김하나' }, { ...fresh, name: '김하나', planId: 'nt_new' }]) {
    const member = normalizeCommunityProgressMember(projectCommunityProgressMember('uid-1', row));
    assert.equal(getNtProgressLabel(member), row.ntRounds ? '신약 1/3' : '');
}

console.log('신약일독 3회 = 1독 검증 통과');
