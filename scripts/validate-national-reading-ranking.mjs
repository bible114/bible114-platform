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
} from '../src/utils/publicNationalRanking.js';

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

console.log('✅ 전국 통독 개인 가린이름 50위·기본 5위·펼치기 계약 검증 통과');
