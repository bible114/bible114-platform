#!/usr/bin/env node
// 추가 관리자(교역자) 기능이 권한을 넓히지 않고, 화면 값이 원래 사용자에 섞이지 않는지 확인한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildCoAdminViewUser, getCoAdminChurchId } from '../src/utils/coAdminUser.js';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const rules = read('firestore.rules');
const app = read('src/App.jsx');
const view = read('src/components/ChurchAdminView.jsx');
const settings = read('src/components/churchAdmin/SettingsTab.jsx');
const header = read('src/components/dashboard/DashboardHeader.jsx');
const service = read('supabase/functions/platform-api/coAdminService.ts');
const pkg = JSON.parse(read('package.json'));

// 1) 규칙: coAdminChurchId는 브라우저 쓰기 허용 목록 어디에도 없다.
const allowLists = [...rules.matchAll(/hasOnly\(\s*\[([^\]]*)\]/g)].map(match => match[1]);
assert.ok(allowLists.length > 5);
for (const list of allowLists) assert.doesNotMatch(list, /coAdminChurchId/, '브라우저가 coAdminChurchId를 쓸 수 있으면 안 된다.');
assert.match(rules, /function isCoAdminData\(me, churchId\) \{\s*return me\.get\('coAdminChurchId', null\) == churchId &&[\s\S]*?me\.get\('role', null\) == 'member'[\s\S]*?roster\/\$\(request\.auth\.uid\)/);
assert.match(rules, /function isChurchAdminData\(me, churchId\) \{\s*return churchId is string && churchId != '' &&\s*me\.get\('isDeleted', false\) != true[\s\S]*?isCoAdminData\(me, churchId\)\);/);
assert.match(rules, /function isChurchAdmin\(churchId\) \{\s*return isSignedIn\(\) && isChurchAdminData\(myData\(\), churchId\);/);
assert.match(rules, /match \/private\/\{privateId\} \{\s*allow read: if isMainChurchAdmin\(churchId\) \|\| isPlatformAdmin\(\);/, '교회 private 문서는 추가 관리자에게 열지 않는다.');
assert.match(rules, /allow delete: if !isPersonalPrimaryRoster\(churchId, memberUid\) &&\s*!isCoAdminUser\(memberUid, churchId\)/, '관리자인 교인은 해제 전 명부 삭제 불가');
assert.match(rules, /before\.get\('coAdminChurchId', null\) == null/, '추가 관리자는 해제 전 소속 이동 불가');
assert.doesNotMatch(rules, /adminActions/, 'adminActions 기록은 규칙에 없어 브라우저가 접근할 수 없다.');

// 2) 서버: 대표 관리자·플랫폼 관리자만, 인원 상한, 멱등 기록.
assert.match(service, /MAX_CO_ADMINS = 20/);
assert.match(service, /if \(!platformAdmin && !primaryAdmin\)/);
assert.match(service, /adminActions\/\$\{input\.requestId\}/);
assert.match(service, /\{ exists: false \}/);
assert.match(read('supabase/functions/platform-api/index.ts'), /requireNotSelfTarget\(freshActor\?\.data \|\| null, uid, parsed\.memberUid\)/);

// 3) 화면 값: 원래 사용자 객체를 바꾸지 않고 새로 만든다.
const original = { uid: 'u1', name: '가', role: 'member', churchId: null, coAdminChurchId: 'c1', talent: 3 };
const snapshot = JSON.stringify(original);
const adminUser = buildCoAdminViewUser(original, '시험교회');
assert.equal(JSON.stringify(original), snapshot);
assert.deepEqual({ ...adminUser }, { uid: 'u1', name: '가', role: 'member', isCoAdmin: true, churchId: 'c1', churchName: '시험교회' });
assert.ok(Object.isFrozen(adminUser));
assert.equal(getCoAdminChurchId({ role: 'churchAdmin', coAdminChurchId: 'c1' }), null);
assert.equal(getCoAdminChurchId({ role: 'member', coAdminChurchId: '' }), null);
assert.doesNotMatch(app, /setCurrentUser\([^)]*coAdmin/i, '관리용 사용자 값이 currentUser로 새면 안 된다.');
assert.match(app, /view === 'church_admin' && coAdminViewUser[\s\S]{0,300}currentUser=\{coAdminViewUser\}/);
assert.match(header, /isCoAdmin && <button[\s\S]{0,300}관리 화면/);

// 4) 관리 화면: 입장코드는 추가 관리자에게 숨기고, 관리자 추가 단추는 대표 관리자에게만.
assert.match(settings, /\{!isCoAdminView && \(\s*<div[^>]*>\s*<p[^>]*>교회 입장코드 변경/);
assert.match(view, /const canManageAdmins = churchAdmins\.canManage && !isCoAdminView;/);
assert.match(view, /교인 명단과 읽기 기록 같은 교인 정보를 볼 수 있게 됩니다/);
assert.match(view, /if \(isCoAdminView\) return;/);
assert.doesNotMatch(view + settings, /누르면 관리자/);

// 5) 시험용 화면은 공개 빌드에 들어가지 않는다.
for (const file of ['src/main.jsx', 'src/App.jsx', 'index.html', 'vite.config.js']) {
    assert.doesNotMatch(read(file), /coAdminPreview|fakeFirebase/, `${file}가 시험용 화면을 불러오면 안 된다.`);
}
assert.match(pkg.scripts.validate, /validate:co-admin/);

// 6) 서버 시험
const result = spawnSync('deno', ['test', 'supabase/functions/platform-api/coAdminService_test.ts'], { stdio: 'inherit' });
assert.equal(result.status, 0, '추가 관리자 서버 시험 실패');
console.log('✅ 추가 관리자 검증 통과');
