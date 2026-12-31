import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rankWeeklyMembers } from '../src/utils/weeklyRanking.js';
import { getCompletedReadingRounds, getReadingRoundBadgeLabel } from '../src/utils/readingRounds.js';
import { detectMobileSessionContext } from '../src/utils/mobileSessionContext.js';

const guest = fs.readFileSync(new URL('../src/components/GuestReaderView.jsx', import.meta.url), 'utf8');
const reader = fs.readFileSync(new URL('../src/components/dashboard/BibleReader.jsx', import.meta.url), 'utf8');
const raceMap = fs.readFileSync(new URL('../src/components/dashboard/RaceMap.jsx', import.meta.url), 'utf8');
const header = fs.readFileSync(new URL('../src/components/dashboard/DashboardHeader.jsx', import.meta.url), 'utf8');
const video = fs.readFileSync(new URL('../src/components/dashboard/DailyVideoCard.jsx', import.meta.url), 'utf8');
const quiz = fs.readFileSync(new URL('../src/components/dashboard/BibleQuizCard.jsx', import.meta.url), 'utf8');
const announcement = fs.readFileSync(new URL('../src/components/dashboard/AnnouncementBanner.jsx', import.meta.url), 'utf8');
const readingGuide = fs.readFileSync(new URL('../src/components/modals/ReadingGuideModal.jsx', import.meta.url), 'utf8');
const dateSettings = fs.readFileSync(new URL('../src/components/modals/DateSettingsModal.jsx', import.meta.url), 'utf8');
const calendar = fs.readFileSync(new URL('../src/components/modals/CalendarModal.jsx', import.meta.url), 'utf8');
const achievements = fs.readFileSync(new URL('../src/components/modals/AchievementsModal.jsx', import.meta.url), 'utf8');
const memo = fs.readFileSync(new URL('../src/components/dashboard/MemoSection.jsx', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../src/components/DashboardView.jsx', import.meta.url), 'utf8');
const rankingSummary = fs.readFileSync(new URL('../src/components/dashboard/CommunityRankingSummary.jsx', import.meta.url), 'utf8');
const readingChampion = fs.readFileSync(new URL('../src/components/dashboard/ReadingChampionSection.jsx', import.meta.url), 'utf8');
const statsUtils = fs.readFileSync(new URL('../src/utils/statsUtils.js', import.meta.url), 'utf8');
const helpers = fs.readFileSync(new URL('../src/utils/helpers.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const login = fs.readFileSync(new URL('../src/components/LoginView.jsx', import.meta.url), 'utf8');
const platformPopup = fs.readFileSync(new URL('../src/components/PlatformPopupAd.jsx', import.meta.url), 'utf8');
const mobileSessionNotice = fs.readFileSync(new URL('../src/components/MobileSessionNotice.jsx', import.meta.url), 'utf8');
const homeScreenHelp = fs.readFileSync(new URL('../src/components/dashboard/HomeScreenHelpBanner.jsx', import.meta.url), 'utf8');
const churchAdmin = fs.readFileSync(new URL('../src/components/ChurchAdminView.jsx', import.meta.url), 'utf8');
const userAuth = fs.readFileSync(new URL('../src/hooks/useUserAuth.js', import.meta.url), 'utf8');
const firebaseClient = fs.readFileSync(new URL('../src/utils/firebase.js', import.meta.url), 'utf8');
const googleLinkCard = fs.readFileSync(new URL('../src/components/admin/GoogleLinkCard.jsx', import.meta.url), 'utf8');

assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (iPhone) KAKAOTALK/25.0',
    standalone: false,
}), 'kakao');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 15) NAVER(inapp; search; 2000)',
    standalone: false,
}), 'naver');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (iPhone) Mobile Instagram 350.0',
    standalone: false,
}), 'instagram');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/500.0]',
    standalone: false,
}), 'facebook');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (iPhone) Line/14.0',
    standalone: false,
}), 'line');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1',
    standalone: true,
}), 'ios-standalone');
assert.equal(detectMobileSessionContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36',
    standalone: false,
}), null);
assert.match(mobileSessionNotice, /지금 \$\{contextLabel\} 안에서 열렸어요/);
assert.match(mobileSessionNotice, /Safari·Chrome·홈 화면 114 아이콘의 로그인과 따로 저장돼요/);
assert.match(mobileSessionNotice, /메뉴 → 다른 브라우저로 열기/);
assert.match(login, /<MobileSessionNotice className="mb-5" showStandalone \/>/);
assert.match(dashboard, /<MobileSessionNotice className="mx-4 mb-6" dismissible \/>/);
assert.match(homeScreenHelp, /114 아이콘을 열고[\s\S]*그 아이콘 안에서 한 번만 로그인/);
assert.match(churchAdmin, /114 아이콘[\s\S]*카카오·구글 로그인 한 번/);
assert.doesNotMatch(churchAdmin, /로그인도 유지됩니다!/);
assert.match(login, /isRestrictedInAppBrowser[\s\S]*googleDisabled=\{isRestrictedInAppBrowser\}/);
assert.match(googleLinkCard, /isInAppBrowserContext\(detectMobileSessionContext\(\)\)/);
assert.match(firebaseClient, /export const retryAuthPersistence[\s\S]*configureAuthPersistence\(\)/);
assert.match(userAuth, /AUTH_PERSISTENCE_TIMEOUT_MS = 8_000/);
assert.match(userAuth, /AUTH_RESTORE_TIMEOUT_MS = 20_000/);
assert.match(userAuth, /retryKey > 0 \? retryAuthPersistence\(\) : authReady/);
assert.match(userAuth, /사용자 문서 없는 인증 세션 종료 실패/);
assert.match(app, /const handleLogout = async \(\)[\s\S]*await auth\.signOut\(\)/);
assert.match(app, /const handleGuestSignupStart = async \(\)[\s\S]*await auth\.signOut\(\)/);

assert.match(guest, /가입하고 저장/);
assert.match(guest, /읽는 순서와 성경 번역 선택/);
const guestQuiz = fs.readFileSync(new URL('../src/components/dashboard/GuestQuizCard.jsx', import.meta.url), 'utf8');
assert.match(guestQuiz, /grid-cols-1 gap-2 sm:grid-cols-2[\s\S]*min-h-12[\s\S]*정답 확인/);
// 계획 고르기는 한 줄 단추 모양 위에 select를 겹친다(2026-12-29 본문 먼저 보이기).
assert.match(guest, /relative flex min-h-11[\s\S]*aria-label="읽는 순서와 성경 번역 선택"[\s\S]*absolute -inset-px cursor-pointer/);
assert.doesNotMatch(guest, /className="bg-emerald-600[^\n]*text-xs/);
assert.doesNotMatch(guest, /className="text-xs font-bold text-slate-400 hover:text-red-500 px-1"/);
assert.match(login, /서비스 정책[\s\S]*inline-flex min-h-11 items-center/);
assert.match(login, /구글로 시작[\s\S]*onClick=\{openCommunitySignup\}[\s\S]*text-\[18px\][^\n]*우리 공동체 등록/);
assert.match(login, /카카오로 시작[\s\S]*구글로 시작/);
assert.match(platformPopup, /광고 닫기[\s\S]*h-11 w-11/);
assert.equal((platformPopup.match(/inline-flex min-h-11 items-center/g) || []).length >= 2, true);

assert.match(reader, /말씀을 불러오는 중/);
assert.match(reader, /인터넷이 느리면 잠시 걸릴 수 있어요/);
assert.equal((reader.match(/min-h-11 min-w-11/g) || []).length >= 6, true);
assert.match(reader, /text-center text-\[15px\] font-medium leading-relaxed text-slate-600/);
assert.doesNotMatch(reader, /내가 읽을 차례|읽을 차례 \$\{currentUser\.currentDay\}/);
assert.match(reader, /!isCurrentProgressDay[\s\S]*다른 DAY 보는 중/);
assert.match(raceMap, /getReadingRoundBadgeLabel\(racer\)/);
assert.match(raceMap, /-left-2 -top-2[\s\S]*h-3\.5 w-3\.5[\s\S]*rounded-full[\s\S]*\{readingRoundBadge\}/,
    '완독 숫자 배지는 이름 글자 앞까지 침범하지 않는 작은 고정 크기 원형이어야 한다.');
assert.match(raceMap, /data-reading-round-badge[\s\S]*data-racer-nameplate[\s\S]*data-racer-name/,
    '완독 숫자 배지와 이름표는 실제 화면에서 겹침을 측정할 수 있어야 한다.');
assert.match(raceMap, /data-community-participant-count[\s\S]*함께 달리는 중[\s\S]*participantCount[\s\S]*명/,
    '천로역정 지도 왼쪽 위에 교회별 참여자 수 배지가 있어야 한다.');
assert.match(dashboard, /<RaceMap[\s\S]*participantCount=\{allRacersSorted\.length\}/,
    '천로역정 참여자 수는 현재 교회의 전체 진행판 인원으로 계산해야 한다.');
assert.doesNotMatch(raceMap, /-left-1\.5 -top-2[\s\S]*h-5 w-5/,
    '기존 20px 완독 배지는 이름 첫 글자를 가리므로 다시 사용하면 안 된다.');
assert.doesNotMatch(raceMap, /min-w-6[\s\S]*readingRoundBadge|readingRoundBadge[\s\S]*px-1 py-0\.5/,
    '완독 숫자 배지가 내용 길이에 따라 캡슐형으로 늘어나면 안 된다.');
assert.match(raceMap, /8 \+ \(idx % 10\) \* 8/);
assert.doesNotMatch(raceMap, />\{racerReadCount\}<\/span>/);

assert.match(header, /grid-cols-\[minmax\(0,1fr\)_auto\][\s\S]*group flex min-h-11 min-w-0[\s\S]*읽는 버전/);
assert.match(header, /☰ <span>메뉴<\/span>[\s\S]*로그인·바로가기[\s\S]*로그아웃/);
assert.match(header, /성경통독 114 가이드[\s\S]*자주 묻는 질문[\s\S]*앱 화면 투어/);
assert.doesNotMatch(header, /읽는 방법·FAQ/);
assert.match(header, /<header className="mb-4 space-y-3">[\s\S]*<div className="relative z-\[90\][\s\S]*공동체 선택/);
assert.doesNotMatch(header, /<header className="[^"]*z-\[90\]/);
assert.doesNotMatch(header, />\{currentOrganizationName \|\| '내 단체 관리'\}<\/span>/);
assert.doesNotMatch(header, /md:flex-nowrap md:justify-end/);

assert.equal((video.match(/min-h-\[56px\]/g) || []).length >= 2, true, '묵상해설 단추는 어르신이 누르기 쉽게 56px 이상이어야 합니다.');
assert.match(video, /mode: 'adult', label: '묵상해설 듣기', emoji: '📖'[\s\S]*mode: 'kids', label: '어린이 묵상해설 듣기', emoji: '🧒'/);
assert.match(video, /그만 듣기/);
assert.match(quiz, /min-h-11 rounded-xl px-3 py-2 text-sm font-bold[\s\S]*이 DAY는 건너뛰기/);
assert.match(quiz, /DAY \{progressDay\} 성경퀴즈[\s\S]*QuizLevelToggle/);
assert.match(quiz, /text-xl font-black[\s\S]*sm:text-2xl[^>]*>DAY \{progressDay\} 성경퀴즈/);
assert.match(memo, /min-h-11 rounded-xl px-3 py-2 text-sm font-bold[\s\S]*내 기록 보기/);
assert.match(dashboard, /lazy\(\(\) => import\('\.\/dashboard\/TalentShop'\)\)/);
assert.match(dashboard, /show=\{showFaq\}[\s\S]*mode="faq"/);
assert.match(dashboard, /setShowFaq=\{setShowFaq\}[\s\S]*setShowTutorial=\{setShowTutorial\}/);
assert.equal((dashboard.match(/<Suspense fallback=/g) || []).length >= 1, true);
assert.match(dashboard, /<BibleReader[\s\S]*belowQuizContent[\s\S]*<TalentShop[\s\S]*<DailyVideoCard[\s\S]*<AnnouncementBanner[\s\S]*함께 읽는 통독 현황[\s\S]*<RaceMap[\s\S]*<CommunityRankingSummary[\s\S]*aria-label="읽기왕"[\s\S]*<ReadingChampionSection/);
assert.match(app, /getWeeklyMVP=\{\(\) => getWeeklyMVP\(allMembersForRace\)\}/,
    '읽기왕은 현재 부서만이 아니라 활동 중인 교회 전체 명단으로 계산해야 한다.');
assert.doesNotMatch(app, /getWeeklyMVP=\{\(\) => getWeeklyMVP\(departmentMembers\)\}/,
    '부서 인원이 적다는 이유로 주간 2~10위가 비어서는 안 된다.');
assert.match(helpers, /fixtureType: d\.fixtureType \?\? null/,
    '운영 화면에서 테스트 계정을 구분할 수 있어야 한다.');
assert.match(statsUtils, /filter\(member => member\.fixtureType !== 'reading-badge-test'\)/,
    '읽기왕 순위에 배지 테스트 계정이 섞이면 안 된다.');
assert.match(announcement, /aria-label="교회 소식"/);
assert.match(announcement, /rounded-full px-4 py-2 text-sm font-black/);
assert.doesNotMatch(announcement, /bg-\[#03C75A\]|min-w-\[140px\]|p-7|mb-10/);
assert.match(announcement, /h-2 w-2 rounded-full bg-indigo-500/);
assert.doesNotMatch(announcement, /M4 13\.5|bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-400|grid h-10 w-10/);
for (const [name, source] of [
    ['성경통독 가이드와 FAQ', readingGuide],
    ['읽기 날짜 설정', dateSettings],
    ['읽기 달력', calendar],
    ['나의 업적과 기록', achievements],
]) {
    assert.match(source, /fixed inset-0 z-\[180\]/, `${name} 창은 상단 메뉴보다 높은 공통 레이어여야 합니다.`);
}
assert.equal((dashboard.match(/fixed inset-0 z-\[180\]/g) || []).length, 2, '공동체 선택과 로그인 바로가기 창도 공통 레이어여야 합니다.');
const rankingModal = fs.readFileSync(new URL('../src/components/modals/RankingModal.jsx', import.meta.url), 'utf8');
assert.doesNotMatch(rankingModal, /평균 진행률.*소그룹 평균 Day/s);
assert.match(rankingSummary, /aria-label="소그룹 누적 랭킹"[\s\S]*progressRanking\.map/,
    '소그룹 누적 랭킹은 접힌 요약이 아니라 전체 목록으로 항상 보여야 한다.');
assert.doesNotMatch(rankingSummary, /전체 랭킹/);
assert.doesNotMatch(dashboard, /로그인·홈 화면 이용 안내|공동체 현황·랭킹 모아보기/);
assert.match(dashboard, /aria-label="로그인과 바로가기"[\s\S]*로그인·바로가기[\s\S]*<HomeScreenHelpBanner \/>/);
assert.doesNotMatch(dashboard, /<HomeScreenHelpBanner \/>[\s\S]*성경통독 114 가이드/);

const weeklyRanking = rankWeeklyMembers([
    { uid: 'weekly-1', name: '이번주 독자', weeklyCount: 1, totalCount: 4 },
    { uid: 'weekly-2', name: '둘째 성도', weeklyCount: 0, totalCount: 3 },
    { uid: 'weekly-3', name: '셋째 성도', weeklyCount: 0, totalCount: 2 },
]);
assert.equal(weeklyRanking.winner?.uid, 'weekly-1');
assert.deepEqual(
    weeklyRanking.top10.map(member => [member.uid, member.weeklyCount]),
    [['weekly-1', 1], ['weekly-2', 0], ['weekly-3', 0]],
    '이번 주 독자가 한 명뿐이어도 공동체의 주간 2~10위는 0일을 포함해 보여야 합니다.',
);
const emptyWeeklyRanking = rankWeeklyMembers([
    { uid: 'weekly-0-a', weeklyCount: 0, totalCount: 10 },
    { uid: 'weekly-0-b', weeklyCount: 0, totalCount: 9 },
]);
assert.equal(emptyWeeklyRanking.winner, null);
assert.deepEqual(emptyWeeklyRanking.top10, [], '이번 주 독자가 전혀 없으면 억지로 주간 순위를 만들면 안 됩니다.');
assert.equal(getCompletedReadingRounds({ readCount: 1 }), 0);
assert.equal(getCompletedReadingRounds({ readCount: 2 }), 1);
assert.equal(getCompletedReadingRounds({ readCount: 11 }), 10);
assert.equal(getReadingRoundBadgeLabel({ readCount: 2 }), '1');
assert.equal(getReadingRoundBadgeLabel({ readCount: 11 }), '10');
assert.match(readingChampion, /<ReadingRoundBadge member=\{streakMVP\}/);
assert.match(readingChampion, /<ReadingRoundBadge member=\{progressMVP\}/);
assert.equal((readingChampion.match(/<ReadingRoundBadge member=\{member\}/g) || []).length, 2);
assert.match(readingChampion, /flex h-5 w-5[\s\S]*rounded-full[\s\S]*\{label\}/,
    '읽기왕의 완독 숫자 배지도 고정 크기 원형이어야 한다.');
assert.doesNotMatch(readingChampion, /bg-purple-100 px-1\.5 py-0\.5/,
    '읽기왕에 기존 캡슐형 완독 배지가 남으면 안 된다.');

console.log('novice mobile controls validation passed');
