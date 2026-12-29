import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const login = read('src/components/LoginView.jsx');
const onboarding = read('src/components/SocialOnboardingView.jsx');
const auth = read('src/hooks/useAuth.js');
const app = read('src/App.jsx');
const dashboard = read('src/components/DashboardView.jsx');
const transitionModal = read('src/components/modals/SocialLoginTransitionModal.jsx');
const transition = read('src/utils/socialLoginTransition.js');
const transitionAudit = read('scripts/audit-unlinked-social-accounts.mjs');
const transitionHelpers = await import('../src/utils/socialLoginTransition.js');

const entry = login.slice(
    login.indexOf('const renderEntryChoice ='),
    login.indexOf('// ── Render login card content'),
);
assert.match(entry, /카카오로 시작/);
assert.match(entry, /구글로 시작/);
assert.match(entry, /기존 성도이신가요\? 안내 보기/);
assert.doesNotMatch(entry, /교인 로그인|관리자 로그인|비밀번호로 로그인/);

const adminSignup = login.slice(
    login.indexOf('// ── Admin Signup Step 1'),
    login.indexOf('// ── Admin Signup Step 2'),
);
assert.match(adminSignup, /카카오로 공동체 등록 시작/);
assert.match(adminSignup, /구글 계정으로 시작/);
assert.match(adminSignup, /aria-label="카카오 계정으로 공동체 등록 시작"[\s\S]*rounded-2xl bg-\[#FEE500\] px-5 py-4 text-base[\s\S]*viewBox="0 0 24 24"/);
assert.match(adminSignup, /aria-label="구글 계정으로 공동체 등록 시작"[\s\S]*rounded-2xl bg-slate-100 px-5 py-4 text-base[\s\S]*viewBox="0 0 48 48"/);
assert.doesNotMatch(adminSignup, /이메일과 비밀번호로 등록|placeholder="비밀번호/);
assert.doesNotMatch(adminSignup, /setActiveTab\('admin'\)/);
assert.match(login, /if \(!isSocialSignup\)[\s\S]{0,160}카카오 또는 구글 계정을 먼저 확인/);
assert.match(login, /password: null/);
assert.match(login, /shouldShowSocialLoginTransition\('landing'\)/);
assert.match(login, /dismissSocialLoginTransition\('landing'\)/);
assert.match(login, /SocialLoginTransitionModal/);
assert.match(transitionModal, /카카오·구글로만 로그인해요/);
assert.match(transitionModal, /기존 진도와 달란트를 그대로 연결하고, 소속 교회도 유지/);
assert.match(transitionModal, /새 계정이 만들어져 예전 기록과 나뉠 수 있어요[\s\S]*교회 관리자에게 먼저 문의/);
// 직접 연결 화면은 없어졌으므로(68fd6c1) 첫 화면·로그인 오류가 없는 버튼이나 지난 날짜를 안내하면 안 된다.
for (const [name, source] of [['첫 화면', login], ['안내 창', transitionModal], ['로그인 오류', auth]]) {
    assert.doesNotMatch(source, /기존 (진도·달란트|기록) 이어보기|7월 31일|8월 1일/, `${name}의 옛 연결 안내`);
}
assert.doesNotMatch(entry, /새로 시작해 주세요/, '기존 성도에게 새 계정을 만들라고 안내하면 기록이 나뉜다.');
assert.match(transition, /2026-08-01T00:00:00\+09:00/);
assert.match(transition, /SOCIAL_LOGIN_TRANSITION_NOTICE_VERSION = '20260731_v1'/);
assert.match(dashboard, /hasSocialLoginProvider\(currentUser, auth\.currentUser\)/);
assert.match(dashboard, /shouldShowSocialLoginTransition\(currentUser\?\.uid\)/);
assert.match(dashboard, /accountLinkMode/);
assert.equal(
    transitionHelpers.isSocialLoginTransitionActive(Date.parse('2026-07-31T23:59:59+09:00')),
    true,
);
assert.equal(
    transitionHelpers.isSocialLoginTransitionActive(Date.parse('2026-08-01T00:00:00+09:00')),
    false,
);
assert.equal(transitionHelpers.hasSocialLoginProvider({ authProvider: 'google.com' }), true);
assert.equal(transitionHelpers.hasSocialLoginProvider({ authProviders: ['kakao.com'] }), true);
assert.equal(transitionHelpers.hasSocialLoginProvider({ authProvider: 'password' }), false);

assert.match(onboarding, /기존 기록을 찾으려면 교회 관리자에게 문의/);
assert.doesNotMatch(onboarding, /onLegacyLink|legacyPassword|기존 비밀번호|type="password"/);

const churchAdmin = read('src/components/ChurchAdminView.jsx');
const churchAdminSettings = read('src/components/churchAdmin/SettingsTab.jsx');
const readingGuide = read('src/components/modals/ReadingGuideModal.jsx');
const migration = read('src/components/dashboard/PersonalAccountMigrationCard.jsx');
assert.match(churchAdmin, /기존 성도님:[\s\S]*새로 가입하거나 교회를 다시 찾지 마세요/);
assert.match(churchAdmin, /신규 성도만[\s\S]*처음 시작하기/);
assert.match(churchAdmin, /신규 성도의 교회 입장코드/);
assert.match(churchAdmin, /7월 31일까지[\s\S]*8월 1일부터는 카카오·구글 로그인만/);
assert.match(churchAdminSettings, /성도용 로그인·가입 안내문 인쇄/);
assert.match(readingGuide, /휴대폰을 바꿨어요[\s\S]*카카오 또는 구글[\s\S]*기존 진도·달란트 이어보기/);
assert.doesNotMatch(readingGuide, /로그인이 안 돼요|비밀번호를 잊었어요/);
assert.match(migration, /카카오·구글[\s\S]*기존 진도·달란트 이어보기[\s\S]*소속 교회 없이 혼자 읽었어요/);

assert.match(auth, /legacyRecoveryOnly: true/);
assert.doesNotMatch(auth.slice(auth.lastIndexOf('return {')), /handleLegacySocialRecovery/);
assert.match(transitionAudit, /transitionRoles = new Set\(\['member', 'churchAdmin', 'platformAdmin', 'superAdmin'\]\)/);
assert.match(transitionAudit, /transitionUnlinkedWithAuth/);
assert.match(transitionAudit, /transitionUnlinkedWithoutAuth/);

assert.doesNotMatch(app, /onLegacyLink=|handleLegacySocialRecovery/);
assert.match(app, /const handleGuestSignupStart = async \(\) => \{\s*setLoginInitialTab\('member'\)/);

console.log('social-only login validation passed');
