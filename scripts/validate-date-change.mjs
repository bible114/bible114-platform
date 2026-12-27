// 날짜 설정: 화면 확인 문구의 계산과 서버 저장 계산이 모든 경우에 같은지 대조한다.
import assert from 'node:assert/strict';
import { resolveReadingDate as client } from '../src/utils/dateChange.js';
import { resolveReadingDate as server } from '../supabase/functions/platform-api/moveReadingDateCore.ts';

const wrap = (n, total) => ((n - 1) % total + total) % total + 1;
for (const total of [365, 60]) {
    for (let day = 1; day <= total; day += 1) {
        for (const offset of [0, -324, -141, -10, 24, 161, 364]) {
            for (let date = 0; date < 365; date += 3) {
                const next = client(day, offset, date, total);
                assert.deepEqual(next, server(day, offset, date, total));
                assert.ok(next.currentDay >= 1 && next.currentDay <= total);
                assert.equal(wrap(next.currentDay + next.dayOffset, total), wrap(date + 1, total));
                assert.ok(next.currentDay - day <= total / 2, '완독 직전으로 튀면 안 된다.');
            }
        }
    }
}
assert.deepEqual(client(325, 0, 0), { currentDay: 1, dayOffset: 0 });
assert.deepEqual(client(1, 0, 189), { currentDay: 1, dayOffset: 189 });
assert.deepEqual(client(2, 189, 193), { currentDay: 5, dayOffset: 189 });
assert.deepEqual(client(2, 189, 185), { currentDay: 1, dayOffset: 185 });
console.log('날짜 설정 계산 검사 통과');
