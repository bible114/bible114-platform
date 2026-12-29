import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

// 앱 소스는 Vite 방식(확장자 생략·JSON 바로 import)이라 Node에서 같은 규칙으로 읽게 한다.
registerHooks({
    resolve(specifier, context, nextResolve) {
        // 검사 중에 실제 Firebase에 붙지 않게 빈 모듈로 바꾼다.
        if (specifier.startsWith('.') && specifier.endsWith('/firebase')) {
            return { shortCircuit: true, url: 'data:text/javascript,export const db=null,auth=null,firebase=null,authReady=Promise.resolve()' };
        }
        if (/\/src\//.test(context.parentURL || '') && !context.parentURL.includes('/node_modules/') && specifier.startsWith('.') && !/\.(m?js|json)$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (!/\/src\/data\/.*\.json$/.test(url)) return nextLoad(url, context);
        return { format: 'module', shortCircuit: true, source: `export default ${fs.readFileSync(new URL(url), 'utf8')}` };
    },
});

const { getTodayReading, splitReadingRange } = await import('../src/utils/todayReading.js');
const { SCHEDULE_DATA } = await import('../src/data/schedules.js');
const { BOOKS } = await import('../src/utils/quizParsing.js');
const { getGuestState } = await import('../src/utils/guestStorage.js');

const fullNames = new Set(BOOKS.map(book => book.full));
for (const [planId, schedule] of Object.entries(SCHEDULE_DATA)) {
    if (!/^(1year|nt|readable)_/.test(planId)) continue;
    schedule.forEach((entry, index) => {
        const { passages } = getTodayReading({ planId, currentDay: index + 1 });
        assert.ok(passages.length > 0, `${planId} ${index + 1}일째 본문이 비었습니다.`);
        for (const passage of passages) {
            const book = passage.split(' ')[0];
            assert.ok(fullNames.has(book), `${planId} ${index + 1}일째 책 이름이 약자로 남았습니다: ${passage}`);
        }
    });
}
assert.deepEqual(splitReadingRange('요일 3-5장, 요이 1장, 시 90장'), ['요한일서 3-5장', '요한이서 1장', '시편 90편']);

// 처음 오신 분은 114 기본 순서의 오늘 날짜 본문을 본다.
const now = new Date();
const first = getTodayReading(getGuestState());
const dateKey = now.getMonth() === 1 && now.getDate() === 29 ? '3-1' : `${now.getMonth() + 1}-${now.getDate()}`;
const expectedIndex = SCHEDULE_DATA['1year_revised'].findIndex(entry => entry.date === dateKey);
assert.equal(first.day, expectedIndex + 1);
assert.deepEqual(first.passages, splitReadingRange(SCHEDULE_DATA['1year_revised'][expectedIndex].range));
assert.equal(first.isContinuing, false);

const login = fs.readFileSync(new URL('../src/components/LoginView.jsx', import.meta.url), 'utf8');
const sections = fs.readFileSync(new URL('../src/components/LandingSections.jsx', import.meta.url), 'utf8');
for (const text of ['하루 분량씩,', '에 성경 한 번', '로그인 없이 오늘 본문 읽기', '교회나 모임을 이끄시나요?', '공동체를 등록하면', '같이 펼칩니다']) {
    assert.ok(login.includes(text), `첫 화면 문구 누락: ${text}`);
}
assert.match(login, /\{renderEntryChoice\(\)\}\s*\{renderExistingMemberNotice\(\)\}\s*\{renderCommunityStart\(\)\}[\s\S]*<TodayReadingCard/, '공동체 등록 단추는 시작 단추 바로 아래, 오늘 본문 카드보다 위에 있어야 합니다.');
assert.doesNotMatch(login, /오늘도 같은 페이지를 넘기고/, '전체 회원 수를 오늘 읽는 사람처럼 말하면 안 됩니다.');
assert.match(sections, /import \{ eras, visit \} from '\.\.\/data\/guide114_meta\.json'/);
assert.match(sections, /role="img"[\s\S]{0,40}aria-label=\{`분기마다 만나는 성경의 시대/);

console.log('✅ 첫 화면 검증 통과');
