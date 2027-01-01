#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  cleanMaskedName,
  formatNationalReadingProgress,
  maskName,
  normalizePublicNationalRanking,
  normalizePublicNationalRankingSnapshot,
  PUBLIC_NATIONAL_RANKING_LIMIT,
  PUBLIC_NATIONAL_RANKING_SCHEMA_VERSION,
  PUBLIC_NATIONAL_RANKING_STATUS,
  normalizeNationalRaceLeaders,
  normalizeNationalRaceMe,
  normalizePublicNationalRaceTotal,
  PERSONAL_MEMBER_NAME,
} from '../src/utils/publicNationalRanking.js';
import {
  churchColors,
  NATIONAL_RACE_LABEL_LIMIT,
  racePosition,
  raceTicks,
  selectNationalRacers,
  shortChurchName,
} from '../src/utils/nationalRace.js';

const validEntries = Array.from({ length: PUBLIC_NATIONAL_RANKING_LIMIT }, (_, index) => ({
  rank: index + 1, churchName: `교회 ${index + 1}`, maskedName: '이＊암', days: 400 - index,
}));
const snapshot = {
  national_ranking_schema_version: PUBLIC_NATIONAL_RANKING_SCHEMA_VERSION,
  national_ranking_publication_status: PUBLIC_NATIONAL_RANKING_STATUS,
  national_ranking_year: 2027,
  national_ranking: validEntries,
};
assert.equal(PUBLIC_NATIONAL_RANKING_LIMIT, 50);
assert.deepEqual(normalizePublicNationalRanking(validEntries), validEntries);
assert.deepEqual(normalizePublicNationalRankingSnapshot(snapshot, 2027), validEntries);
assert.deepEqual(normalizePublicNationalRankingSnapshot(snapshot, 2028), [], '지난해 순위는 새해에 보이면 안 됩니다.');
assert.deepEqual(normalizePublicNationalRankingSnapshot({
  ...snapshot, national_ranking_schema_version: 2, national_ranking_publication_status: 'published_masked_individual_v2',
}, 2027), [], '예전 누적 순위는 보이면 안 됩니다.');
const tied = [1, 1, 3].map((rank, index) => ({ ...validEntries[0], rank, days: index < 2 ? 2 : 1 }));
assert.deepEqual(normalizePublicNationalRanking(tied), tied, '읽은 날 수가 같으면 같은 순위입니다.');
assert.deepEqual(normalizePublicNationalRanking([validEntries[0], { ...validEntries[1], rank: 3 }]), [],
  '공개 순위가 손상되면 부분 행을 표시하지 않고 전체를 거부해야 합니다.');
assert.deepEqual(normalizePublicNationalRanking([{ ...validEntries[0], maskedName: '이재암' }]), [],
  '가리지 않은 이름은 공개 순위에서 거부해야 합니다.');
for (const [name, expected] of [
  ['홍길동', '홍＊동'], ['홍길동✓', '홍＊동'], ['홍길동 ✓', '홍＊동'], ['홍길동1', '홍＊동'],
  ['홍길동*', '홍＊동'], ['홍길동 2 ', '홍＊동'], ['홍길✓', '홍＊'], ['홍길', '홍＊'],
  ['남궁길동', '남＊동'], ['홍길동'.normalize('NFD'), '홍＊동'], ['John2', 'J＊n'],
  ['홍', '＊'], ['123', '＊'], ['', ''], [null, ''],
]) assert.equal(maskName(name), expected, `가린 이름: ${JSON.stringify(name)}`);
for (const [masked, expected] of [
  ['홍＊✓', '홍＊'], ['홍＊1', '홍＊'], ['홍＊*', '홍＊'], ['홍＊동', '홍＊동'], ['홍＊', '홍＊'], ['＊', '＊'],
]) assert.equal(cleanMaskedName(masked), expected, `이미 가린 이름: ${masked}`);
assert.equal(
  normalizePublicNationalRanking([{ ...validEntries[0], maskedName: '홍＊✓' }])[0].maskedName,
  '홍＊',
  '이미 저장된 순위도 표시 문자를 빼고 보여야 합니다.',
);
assert.deepEqual([1, 364, 365, 400, 0].map(days => formatNationalReadingProgress({ days })), ['1일', '364일', '1독 · 365일', '1독 · 400일', '']);

const loginView = fs.readFileSync('src/components/LoginView.jsx', 'utf8');
const rankingComponent = fs.readFileSync('src/components/NationalReadingRanking.jsx', 'utf8');
const syncScript = fs.readFileSync('scripts/sync-national-reading-ranking.mjs', 'utf8');
const rankingServer = fs.readFileSync('supabase/functions/platform-api/nationalRankingCore.ts', 'utf8');
const dashboardHeader = fs.readFileSync('src/components/dashboard/DashboardHeader.jsx', 'utf8');
assert.match(syncScript, /maskedName: maskName\(member\.name\)/);
assert.doesNotMatch(syncScript, /birthdate|phone4|password/);
assert.match(rankingServer, /user\.readingYear !== year/, '올해 기록만 세야 합니다.');
assert.match(rankingServer, new RegExp(PUBLIC_NATIONAL_RANKING_STATUS));
assert.match(rankingServer, new RegExp(`NATIONAL_RANKING_SCHEMA_VERSION = ${PUBLIC_NATIONAL_RANKING_SCHEMA_VERSION};`));
assert.match(dashboardHeader, /전국 순위/);
const firestoreRules = fs.readFileSync('firestore.rules', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

assert.match(loginView, /normalizePublicNationalRankingSnapshot\(d\)/);
assert.match(loginView, /<NationalReadingRanking[\s\S]*entries=\{nationalRanking\}/);
const statsStripIndex = loginView.indexOf('data-testid="platform-stats"');
const introVideoIndex = loginView.indexOf('<IntroVideoCard />');
assert.notEqual(statsStripIndex, -1, '첫 화면 공개 통계 영역이 있어야 합니다.');
assert.notEqual(introVideoIndex, -1, '첫 화면 소개 영상이 있어야 합니다.');
assert.equal(statsStripIndex < introVideoIndex, true, '공개 통계는 소개 영상보다 먼저 보여야 합니다.');
assert.match(loginView, /data-testid="platform-stats" className=\{`[^`]*\$\{platformStats\.length === 4 \? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3'\}/);
assert.match(rankingComponent, /h-\[270px\].*overflow-y-auto.*overscroll-contain/);
assert.match(rankingComponent, /\{entry\.churchName\}[\s\S]*·[\s\S]*\{entry\.maskedName\}/);
assert.match(rankingComponent, /formatNationalReadingProgress\(entry\)/);
assert.match(rankingComponent, /entries\.slice\(0, 5\)/);
assert.match(rankingComponent, /전체 \$\{entries\.length\}명 보기/);
assert.match(rankingComponent, /aria-expanded=\{showAll\}/);
assert.doesNotMatch(rankingComponent, /🥇|🥈|🥉/);
assert.match(
  firestoreRules,
  /match \/platformInternal\/\{documentId\} \{\s*allow read, write: if false;\s*\}/,
);
assert.equal(
  packageJson.scripts['sync:national-ranking'],
  'node scripts/sync-national-reading-ranking.mjs',
);

// ── 전국 통독 레이스(1/1 목사님 "이대로 넣기") ──
const row = (rank, churchName, maskedName, days) => ({ rank, churchName, maskedName, days });
const leaders = [row(61, PERSONAL_MEMBER_NAME, '혼＊일', 29), row(62, '나교회', '나＊두', 19)];
assert.deepEqual(normalizeNationalRaceLeaders(leaders), leaders, '50위 밖 교회 선두(개인회원 포함)를 받아야 합니다.');
assert.deepEqual(normalizeNationalRaceLeaders([row(62, '나교회', '나둘째', 19)]), [], '가리지 않은 이름은 레이스에서도 거부해야 합니다.');
assert.deepEqual(normalizeNationalRaceLeaders([row(20, '나교회', '나＊두', 1)]), [row(20, '나교회', '나＊두', 1)], '동점이 많아 51번째 분이 20위여도 받아야 합니다(2027-01-01 실제로 1일 25명 동점).');
assert.deepEqual(normalizeNationalRaceLeaders([leaders[1], leaders[0]]), [], '선두는 앞선 순서여야 합니다.');
assert.deepEqual(normalizeNationalRaceMe(row(63, '나교회', '나＊째', 18)), row(63, '나교회', '나＊째', 18), '50위 밖 나도 진짜 등수로 받습니다.');
assert.equal(normalizeNationalRaceMe(row(63, '나교회', '나둘째', 18)), null, '가리지 않은 내 이름은 거부해야 합니다.');
assert.equal(normalizeNationalRaceMe(null), null);
assert.equal(normalizePublicNationalRaceTotal({ ...snapshot, national_ranking_total: 196 }, 2027), 196);
assert.equal(normalizePublicNationalRaceTotal(snapshot, 2027), 50, '예전 문서(전체 인원 없음)는 순위 수로 대신합니다.');
assert.equal(shortChurchName(PERSONAL_MEMBER_NAME), '개인');
assert.equal(shortChurchName('성서교회'), '성서');

// 지도: 1등은 75%쯤, 365일은 천국성(1), 2독도 밖으로 나가지 않음. 눈금은 반듯한 수 3~4개.
for (const lead of [1, 18, 120, 274, 365, 400]) {
  const position = racePosition(Math.min(lead, 365), lead);
  assert.ok(position >= 0.7 && position <= 1, `1등 ${lead}일 자리 ${position}`);
  assert.equal(racePosition(365, lead), 1);
  assert.equal(racePosition(730, lead), 1, '2독도 천국성을 넘지 않습니다.');
}
assert.deepEqual(raceTicks(18), [5, 10, 15]);
assert.deepEqual(raceTicks(120), [25, 50, 75, 100]);
assert.deepEqual(raceTicks(120, 3), [40, 80, 120]);
assert.deepEqual(raceTicks(400), [100, 200, 300]);
for (const lead of [9, 18, 45, 120, 200, 300, 365]) { // 8일 아래는 반듯한 수가 2개뿐일 수 있음
  const ticks = raceTicks(lead);
  assert.ok(ticks.length >= 3 && ticks.length <= 4, `1등 ${lead}일 눈금 ${ticks}`);
}

// 지도에 올릴 분: 앞선 15 + 교회마다 맨 앞 한 분 + 나, 모두 30명까지(나는 늘 포함).
const manyEntries = Array.from({ length: 50 }, (_, index) => row(index + 1, `교회${index}`, '이＊암', 400 - index));
const manyLeaders = Array.from({ length: 40 }, (_, index) => row(51 + index, `먼교회${index}`, '김＊수', 300 - index));
const me = row(500, '먼교회99', '박＊호', 1);
const racers = selectNationalRacers({ entries: manyEntries, leaders: manyLeaders, me });
assert.equal(racers.length, NATIONAL_RACE_LABEL_LIMIT);
assert.equal(racers.at(-1).isMe, true, '교회가 많아도 나는 늘 지도에 나옵니다.');
assert.deepEqual(racers.slice(0, 15).map(r => r.rank), Array.from({ length: 15 }, (_, i) => i + 1));
const few = selectNationalRacers({ entries: [row(1, '가교회', '홍＊동', 5), row(2, '가교회', '김＊수', 4)], me: row(2, '가교회', '김＊수', 4) });
assert.equal(few.length, 2, '50위 안의 나는 두 번 나오지 않습니다.');
assert.equal(few[1].isMe, true);
const firstScreen = selectNationalRacers({ entries: manyEntries, leaders: manyLeaders, top: 10, withLeaders: false });
assert.equal(firstScreen.length, 10, '첫 화면 레이스는 앞선 열 분만.');
const colors = churchColors([...manyEntries, ...manyLeaders]);
assert.equal(new Set(colors.values()).size, colors.size, '교회가 수십 곳이어도 색이 겹치지 않습니다.');

const raceMap = fs.readFileSync('src/components/NationalRaceMap.jsx', 'utf8');
const rankingModal = fs.readFileSync('src/components/modals/NationalRankingModal.jsx', 'utf8');
const capacityApi = fs.readFileSync('src/utils/capacityApi.js', 'utf8');
assert.doesNotMatch(raceMap + rankingModal, /innerHTML|dangerouslySetInnerHTML/, '이름표는 React가 글로 넣어야 합니다.');
assert.doesNotMatch(raceMap + rankingModal + rankingComponent, /누르면/, '화면에 사용법 글을 넣지 않습니다.');
assert.match(raceMap, /prefers-reduced-motion/);
assert.match(raceMap, /aria-label=\{spoken\}/);
assert.match(raceMap, /mountain-back[\s\S]*mountain-front[\s\S]*천국성/, '천로역정 레이스의 하늘·산·천국성 모습을 씁니다.');
assert.match(rankingModal, /race: true/, '새 화면만 레이스 표시를 보냅니다.');
assert.match(capacityApi, /race \? \{ race: true \} : \{\}/, '표시 없는 요청은 예전과 같습니다.');
assert.match(rankingComponent, /<NationalRaceMap/);
assert.doesNotMatch(rankingComponent, /truncate/, '긴 교회 이름을 …로 자르지 않습니다.');

console.log('✅ 전국 통독 개인 가린이름 50위·기본 5위·펼치기 계약 검증 통과');
