#!/usr/bin/env node
// 게스트 읽기 계획: 계획 바꾸기 → 새로고침 → 읽기 완료가 같은 Day로 이어지는지 확인한다.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { createServer } from 'vite';

const store = new Map();
globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
};
const KEY = 'b114_guest_v1';
const seed = state => (state ? store.set(KEY, JSON.stringify(state)) : store.clear());

const server = await createServer({
    configFile: false,
    // 날짜 계산만 검사하므로 운영 Firebase에는 연결하지 않는다.
    plugins: [{
        name: 'stub-firebase',
        enforce: 'pre',
        load: id => (id.endsWith('/src/utils/firebase.js')
            ? 'export const firebase = {}; export const auth = null; export const db = null; export const authReady = Promise.resolve();'
            : null),
    }],
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
});
const failures = [];
const check = (label, run) => {
    try {
        run();
        console.log(`✓ ${label}`);
    } catch (error) {
        failures.push(label);
        console.error(`✗ ${label}: ${error.message}`);
    }
};

try {
    const { getGuestState, changeGuestPlan, recordGuestRead, getGuestQuizKey, recordGuestQuizAnswer } = await server.ssrLoadModule('/src/utils/guestStorage.js');
    const setToday = (...date) => {
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date'], now: new Date(...date) });
    };

    // 2026-12-29 = 365일 계획의 DAY 363. 예전 계산으로는 60일 계획이 DAY 3으로 열렸다.
    for (const [label, date, calendarDay] of [
        ['12월 29일', [2026, 11, 29, 9], 363],
        ['3월 2일', [2026, 2, 2, 9], 61],
        ['1월 1일', [2027, 0, 1, 9], 1],
    ]) {
        check(`${label}: 기록 없는 게스트가 60일 계획을 고르면 DAY 1, 완료하면 DAY 2`, () => {
            setToday(...date);
            seed(null);
            assert.equal(getGuestState().currentDay, calendarDay);
            const changed = changeGuestPlan('readable_revised');
            assert.equal(changed.currentDay, 1, '고른 직후');
            assert.equal(getGuestState().currentDay, 1, '새로고침');
            const read = recordGuestRead(changed.currentDay);
            assert.equal(read.didRecord, true);
            assert.equal(read.currentDay, 2, '완료 직후');
            assert.equal(getGuestState().currentDay, 2, '완료 뒤 새로고침');
        });
        check(`${label}: 기록 없이 60일 → 1년 계획으로 돌아가면 달력 날짜`, () => {
            setToday(...date);
            seed(null);
            changeGuestPlan('readable_revised');
            for (const planId of ['1year_revised', '1year_sequential', 'nt_revised']) {
                assert.equal(changeGuestPlan(planId).currentDay, calendarDay, planId);
                assert.equal(getGuestState().currentDay, calendarDay, `${planId} 새로고침`);
            }
            assert.equal(recordGuestRead(calendarDay).currentDay, calendarDay + 1, '완료 직후');
        });
    }

    check('기록이 있는 게스트의 진도는 날짜와 상관없이 그대로다', () => {
        setToday(2026, 11, 29, 9);
        const reader = {
            planId: '1year_revised', currentDay: 40, streak: 5,
            lastReadDate: new Date(2026, 11, 20).toDateString(),
            readDates: [new Date(2026, 11, 20).toDateString()],
        };
        seed(reader);
        assert.equal(getGuestState().currentDay, 40);
        assert.equal(changeGuestPlan('readable_revised').currentDay, 40);
        assert.equal(changeGuestPlan('1year_revised').currentDay, 40);
        assert.equal(getGuestState().currentDay, 40);
        assert.deepEqual(getGuestState().readDates, reader.readDates);
        assert.equal(recordGuestRead(40).currentDay, 41);
        seed({ ...reader, currentDay: 125 });
        assert.equal(changeGuestPlan('readable_revised').currentDay, 5);
    });

    check('60일 완주 뒤 다음 계획은 DAY 1부터', () => {
        setToday(2026, 11, 29, 9);
        seed({ planId: 'readable_revised', currentDay: 60, lastReadDate: new Date(2026, 11, 28).toDateString(), readDates: [] });
        assert.equal(recordGuestRead(60).requiresNextPlan, true);
        assert.equal(changeGuestPlan('1year_revised', { restart: true }).currentDay, 1);
        assert.equal(getGuestState().currentDay, 1);
    });

    check('화면을 열어 둔 채 자정을 넘겨도 읽은 Day의 다음 Day로 간다', () => {
        setToday(2026, 5, 10, 23);
        seed(null);
        const shownDay = getGuestState().currentDay;
        setToday(2026, 5, 11, 0, 5);
        assert.equal(recordGuestRead(shownDay).currentDay, shownDay + 1);
    });
    check('게스트 퀴즈: 두 번까지 답하고, 맞히면 끝, 난이도·날짜마다 따로 남는다', () => {
        setToday(2026, 11, 31, 9);
        seed(null);
        const key = getGuestQuizKey('nt_revised', 'standard', 365);
        assert.deepEqual(recordGuestQuizAnswer(key, false), { attempts: 1, solved: false });
        assert.deepEqual(recordGuestQuizAnswer(key, true), { attempts: 2, solved: true });
        assert.deepEqual(recordGuestQuizAnswer(key, false), { attempts: 2, solved: true }, '끝난 문제는 그대로');
        const easyKey = getGuestQuizKey('nt_revised', 'easy', 365);
        recordGuestQuizAnswer(easyKey, false);
        assert.deepEqual(recordGuestQuizAnswer(easyKey, false), { attempts: 2, solved: false });
        assert.deepEqual(recordGuestQuizAnswer(easyKey, true), { attempts: 2, solved: false }, '세 번째 답은 세지 않음');
        assert.deepEqual(Object.keys(getGuestState().quizProgress), [key, easyKey], '새로고침');
    });

    check('게스트 퀴즈: 읽기 완료 뒤에도 남고, 한 바퀴를 마치면 비우고, 60개까지만 둔다', () => {
        setToday(2026, 11, 29, 9);
        seed(null);
        for (let day = 1; day <= 70; day += 1) recordGuestQuizAnswer(getGuestQuizKey('1year_revised', 'standard', day), true);
        assert.equal(Object.keys(getGuestState().quizProgress).length, 60);
        assert.equal(getGuestState().quizProgress[getGuestQuizKey('1year_revised', 'standard', 70)].solved, true);
        recordGuestRead(363);
        assert.equal(Object.keys(getGuestState().quizProgress).length, 60);
        seed({ planId: '1year_revised', currentDay: 365, lastReadDate: new Date(2026, 11, 28).toDateString(), quizProgress: { a: { attempts: 1, solved: true } } });
        recordGuestRead(365);
        assert.deepEqual(getGuestState().quizProgress, {});
        seed({ quizProgress: 'broken' });
        assert.deepEqual(getGuestState().quizProgress, {});
    });
} finally {
    mock.timers.reset();
    await server.close();
}

assert.deepEqual(failures, [], '게스트 읽기 계획 검사 실패');
console.log('✅ 게스트 읽기 계획 검증 통과');
