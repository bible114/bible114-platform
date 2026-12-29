#!/usr/bin/env node
// 예전 기록 연결 화면이 서버 확인을 거치고, 다시 들어올 수 없는 전환을 막는지 확인한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rosterSnapshotToMembers } from '../src/utils/rosterMembers.js';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const card = read('src/components/RecordLinkCard.jsx');
const panel = read('src/components/admin/RecordLinkPanel.jsx');
const service = read('supabase/functions/platform-api/recordLinkService.ts');
const rules = read('firestore.rules');
const auth = read('src/hooks/useAuth.js');
const session = read('src/hooks/useUserAuth.js');
const migration = read('src/utils/personalAccountMigration.js');
const migrationCard = read('src/components/dashboard/PersonalAccountMigrationCard.jsx');

// 성도: 가입 과정과 가입 뒤 모두에서 요청할 수 있고 비밀번호는 받지 않는다.
assert.match(read('src/components/SocialOnboardingView.jsx'), /<RecordLinkCard onboarding \/>/);
assert.match(read('src/components/DashboardView.jsx'), /accountType === 'personal' && !currentUser\.recordLinked && <RecordLinkCard \/>/);
assert.doesNotMatch(card, /type="password"|비밀번호/);
assert.doesNotMatch(card, /이름이 다|생년월일이 다|찾지 못했/, '무엇이 틀렸는지 알려 주면 안 된다.');

// 관리자: 본인 확인을 표시해야 승인하고, 화면이 DB를 직접 읽거나 쓰지 않는다.
assert.match(panel, /confirmDisabled=\{!confirmed\}/);
assert.match(panel, /본인을 직접 만나거나 전화해서/);
assert.doesNotMatch(panel, /db\.collection|birthdate|생년월일은|memo/i);
assert.doesNotMatch(rules, /recordLinks/, 'recordLinks는 규칙에 없어 브라우저가 접근할 수 없어야 한다.');
assert.doesNotMatch(rules, /match \/\{document=\*\*\}/, '전체를 여는 규칙이 있으면 recordLinks도 열린다.');
assert.match(service, /requireOrganizationAdmin/);

// 연결된 계정은 로그인과 새로고침 모두에서 예전 계정으로 열린다.
assert.equal((auth.match(/openLinkedRecordAccount\(loginTiming, deadline\)/g) || []).length, 2);
assert.match(session, /recordLinkedAway === true[\s\S]{0,200}openLinkedRecord\(\)[\s\S]*userData\.isDeleted === true/);

// 닫은 새 계정은 관리자 명부에 다시 나오지 않는다.
const doc = (id, data) => ({ id, ref: { path: `churches/c1/roster/${id}`, parent: { parent: { id: 'c1' } } }, data: () => ({ uid: id, ...data }) });
assert.deepEqual(
    rosterSnapshotToMembers({ docs: [doc('a', { name: '가' }), doc('b', { name: '나', recordLinkedAway: true })] }).map(member => member.uid),
    ['a'],
);

// 카카오·구글이 없으면 이메일을 바꾸기 전에 전환을 멈춘다.
assert.ok(migration.indexOf("'migration/social-required'") > 0);
assert.ok(migration.indexOf("'migration/social-required'") < migration.indexOf('firebaseUser.updateEmail('));
assert.match(migrationCard, /canSignInAgain \? <>[\s\S]*개인 계정으로 전환하기[\s\S]*<\/> : <>[\s\S]*카카오나 구글을 먼저 연결해 주세요/);

console.log('✅ 예전 기록 연결 화면 계약 검증 통과');
