#!/usr/bin/env node
// 추가 관리자(교역자) 권한을 로컬 Firestore 에뮬레이터 보안 규칙으로 시험한다.
// 운영 서버에는 연결하지 않는다. 가짜 자료만 쓴다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 8788;
const HOST = `127.0.0.1:${PORT}`;
const PROJECT = 'demo-co-admin';
const emulatorDir = path.join(os.homedir(), '.cache/firebase/emulators');
const jar = fs.existsSync(emulatorDir)
    && fs.readdirSync(emulatorDir).filter(name => /^cloud-firestore-emulator-.*\.jar$/.test(name)).sort().at(-1);
if (!jar) throw new Error('Firestore 에뮬레이터가 없습니다. firebase setup:emulators:firestore 로 받아 주세요.');
const java = [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin/java'), '/opt/homebrew/opt/openjdk/bin/java', 'java']
    .find(candidate => candidate && spawnSync(candidate, ['-version']).status === 0);
if (!java) throw new Error('자바가 없습니다.');

// 한국어 로캘에서는 에뮬레이터가 규칙 오류 문구 파일을 못 찾아 500을 낸다. 영어 로캘로 띄운다.
const emulator = spawn(java, [
    '-Duser.language=en', '-Duser.country=US',
    '-jar', path.join(emulatorDir, jar), '--host', '127.0.0.1', '--port', String(PORT),
    '--project_id', PROJECT, '--rules', process.env.CO_ADMIN_RULES || 'firestore.rules',
], { stdio: 'ignore' });

const root = `projects/${PROJECT}/databases/(default)/documents`;
const base = `http://${HOST}/v1/${root}`;
const encode = value => (typeof value === 'boolean' ? { booleanValue: value }
    : typeof value === 'number' ? { integerValue: String(value) }
        : Array.isArray(value) ? { arrayValue: { values: value.map(encode) } }
            : value === null ? { nullValue: null } : { stringValue: value });
const fieldsOf = data => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]));
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const tokenFor = (uid, provider = 'google.com') => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600,
    firebase: { sign_in_provider: provider, identities: {} },
})}.`;
const headers = uid => ({ Authorization: `Bearer ${uid === 'owner' ? 'owner' : tokenFor(uid)}`, 'Content-Type': 'application/json' });
const call = async (method, documentPath, uid, data, mask) => {
    const url = new URL(`${base}/${documentPath}`);
    (mask || []).forEach(field => url.searchParams.append('updateMask.fieldPaths', field));
    const response = await fetch(url, {
        method, headers: headers(uid),
        ...(data ? { body: JSON.stringify({ fields: fieldsOf(data) }) } : {}),
    });
    await response.text();
    return response.status;
};
// users where churchId == value (관리 화면의 교인 목록 쿼리와 같은 모양)
const queryUsers = async (uid, churchId) => {
    const response = await fetch(`${base}:runQuery`, {
        method: 'POST', headers: headers(uid),
        body: JSON.stringify({
            structuredQuery: {
                from: [{ collectionId: 'users' }],
                where: { fieldFilter: { field: { fieldPath: 'churchId' }, op: 'EQUAL', value: encode(churchId) } },
            },
        }),
    });
    const body = await response.json();
    if (process.env.DEBUG_CO_ADMIN && response.status !== 200) console.error(uid, JSON.stringify(body).slice(0, 600));
    return { status: response.status, count: Array.isArray(body) ? body.filter(row => row.document).length : 0 };
};
// updatedAt == request.time 이 필요한 플랫폼 관리자 소속 이동
const commitMove = async (uid, memberUid, churchId) => {
    const response = await fetch(`${base}:commit`, {
        method: 'POST', headers: headers(uid),
        body: JSON.stringify({
            writes: [{
                update: { name: `${root}/users/${memberUid}`, fields: fieldsOf({ churchId, churchName: '옮긴시험교회' }) },
                updateMask: { fieldPaths: ['churchId', 'churchName'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            }],
        }),
    });
    await response.text();
    return response.status;
};

const seed = {
    'churches/c1': { name: '가시험교회', isDeleted: false },
    'churches/c1/private/admin': { adminUid: 'admin1', adminEmail: 'a@x.test' },
    'churches/c1/private/coAdmins': { uids: ['staff', 'staff2', 'staff3'] },
    'churches/c1/settings/announcement': { text: '공지', enabled: true },
    'churches/c1/talentPurchases/p1': { uid: 'plain', status: 'pending' },
    'churches/c2': { name: '나시험교회', isDeleted: false },
    'users/admin1': { name: '대표', role: 'churchAdmin', churchId: 'c1', isDeleted: false },
    'users/platform': { name: '운영', role: 'superAdmin', isDeleted: false },
    // 옛 교인 추가 관리자
    'users/staff': { name: '교역자갑', role: 'member', churchId: 'c1', coAdminChurchId: 'c1', isDeleted: false, authProvider: 'kakao.com' },
    // 개인 계정 추가 관리자(명부 행으로 소속)
    'users/staff2': { name: '교역자을', role: 'member', accountType: 'personal', churchId: null, primaryOrgId: 'c1', coAdminChurchId: 'c1', isDeleted: false },
    'churches/c1/roster/staff2': { uid: 'staff2', name: '교역자을', talent: 0 },
    // 다른 공동체가 주 소속인 개인 계정 추가 관리자(이 교회 명부 행은 지울 수 있는 형태)
    'users/staff3': { name: '교역자병', role: 'member', accountType: 'personal', churchId: null, primaryOrgId: 'c2', coAdminChurchId: 'c1', isDeleted: false },
    'churches/c1/roster/staff3': { uid: 'staff3', name: '교역자병', talent: 0 },
    'churches/c2/roster/staff3': { uid: 'staff3', name: '교역자병', talent: 0 },
    // 필드는 남았지만 이 교회 교인이 아닌 경우(소속 이동 뒤 남은 값 가정)
    'users/ghost': { name: '옮긴분', role: 'member', churchId: 'c2', coAdminChurchId: 'c1', isDeleted: false },
    // 삭제 처리된 추가 관리자
    'users/deadstaff': { name: '삭제분', role: 'member', churchId: 'c1', coAdminChurchId: 'c1', isDeleted: true },
    // 역할이 member가 아닌데 값만 있는 경우
    'users/weird': { name: '이상', role: 'guest', churchId: 'c1', coAdminChurchId: 'c1', isDeleted: false },
    'users/plain': { name: '일반', role: 'member', churchId: 'c1', isDeleted: false },
    'users/plain/history/h1': { day: 1, score: 10 },
    'users/other': { name: '남', role: 'member', churchId: 'c2', isDeleted: false },
    'users/ext': { name: '외부', role: 'member', accountType: 'personal', churchId: null, primaryOrgId: 'c2', isDeleted: false },
    'churches/c1/roster/ext': { uid: 'ext', name: '외부', talent: 0 },
    'users/nullA': { name: '무소속갑', role: 'member', churchId: null, coAdminChurchId: null, isDeleted: false },
    'users/nullB': { name: '무소속을', role: 'member', churchId: null, isDeleted: false },
};

const testRules = async () => {
    for (const [documentPath, data] of Object.entries(seed)) {
        assert.equal(await call('PATCH', documentPath, 'owner', data), 200, documentPath);
    }
    let checks = 0;
    const expect = async (status, label, promise) => {
        const actual = await promise;
        assert.equal(typeof actual === 'object' ? actual.status : actual, status, label);
        checks += 1;
        return actual;
    };

    // 1) 추가 관리자에게 열리는 읽기·쓰기 (옛 교인형·개인 계정형 둘 다)
    for (const uid of ['admin1', 'staff', 'staff2']) {
        const list = await expect(200, `${uid}: 교인 목록 쿼리`, queryUsers(uid, 'c1'));
        assert.ok(list.count >= 4, `${uid}: 교인 목록 개수`);
        await expect(200, `${uid}: 교인 문서`, call('GET', 'users/plain', uid));
        await expect(200, `${uid}: 교인 읽기 기록`, call('GET', 'users/plain/history/h1', uid));
        await expect(200, `${uid}: 명부 목록`, call('GET', 'churches/c1/roster', uid));
        await expect(200, `${uid}: 명부 행`, call('GET', 'churches/c1/roster/ext', uid));
        await expect(200, `${uid}: 공지 읽기`, call('GET', 'churches/c1/settings/announcement', uid));
        await expect(200, `${uid}: 공지 쓰기`, call('PATCH', 'churches/c1/settings/announcement', uid, { text: `${uid} 공지`, enabled: true }));
        await expect(200, `${uid}: 상점 구매 내역`, call('GET', 'churches/c1/talentPurchases/p1', uid));
        await expect(200, `${uid}: 소속 배정`, call('PATCH', 'users/plain', uid, { departmentId: `d-${uid}` }, ['departmentId']));
        await expect(200, `${uid}: 조직표`, call('PATCH', 'churches/c1', uid, { departments: [] }, ['departments']));
    }
    await expect(200, '대표 관리자는 private 읽기', call('GET', 'churches/c1/private/admin', 'admin1'));

    // 2) 막혀야 하는 것
    const denied = [
        ['GET', 'churches/c1/private/admin', 'staff'],
        ['GET', 'churches/c1/private/coAdmins', 'staff2'],
        ['GET', 'users/other', 'staff'],
        ['GET', 'users/other', 'staff2'],
        ['GET', 'users/plain', 'ghost'],
        ['GET', 'users/plain', 'deadstaff'],
        ['GET', 'users/plain', 'weird'],
        ['GET', 'users/plain/history/h1', 'ghost'],
        ['GET', 'churches/c1/talentPurchases/p1', 'ghost'],
        ['PATCH', 'churches/c1/settings/announcement', 'ghost', { text: 'x' }],
        ['GET', 'users/nullB', 'nullA'],
        ['GET', 'users/nullB', 'staff'],
        // coAdminChurchId는 브라우저가 쓸 수 없다(본인·대표 관리자·추가 관리자·플랫폼 관리자 모두).
        ['PATCH', 'users/plain', 'plain', { coAdminChurchId: 'c1' }, ['coAdminChurchId']],
        ['PATCH', 'users/staff', 'staff', { coAdminChurchId: null }, ['coAdminChurchId']],
        ['PATCH', 'users/staff', 'staff', { coAdminChurchId: 'c2' }, ['coAdminChurchId']],
        ['PATCH', 'users/plain', 'admin1', { coAdminChurchId: 'c1' }, ['coAdminChurchId']],
        ['PATCH', 'users/plain', 'staff', { coAdminChurchId: 'c1' }, ['coAdminChurchId']],
        ['PATCH', 'users/plain', 'platform', { coAdminChurchId: 'c1' }, ['coAdminChurchId']],
        ['PATCH', 'users/ghost', 'ghost', { coAdminChurchId: 'c2' }, ['coAdminChurchId']],
        ['PATCH', 'users/plain', 'staff', { role: 'churchAdmin' }, ['role']],
        // 서버 전용 기록·목록
        ['PATCH', 'churches/c1/private/coAdmins', 'admin1', { uids: ['plain'] }],
        ['PATCH', 'churches/c1/adminActions/x', 'admin1', { action: 'setCoAdmin' }],
        ['GET', 'churches/c1/adminActions/x', 'admin1'],
        ['GET', 'churches/c1/adminActions/x', 'staff'],
        // 관리자인 교인은 해제 전 명부에서 빠질 수 없다(본인 탈퇴·대표 제명·추가 관리자끼리 제명).
        ['DELETE', 'churches/c1/roster/staff3', 'staff3'],
        ['DELETE', 'churches/c1/roster/staff3', 'admin1'],
        ['DELETE', 'churches/c1/roster/staff3', 'staff'],
        ['DELETE', 'churches/c1/roster/staff2', 'staff'],
        // 다른 교회 명부는 건드릴 수 없다.
        ['DELETE', 'churches/c2/roster/staff3', 'staff'],
    ];
    for (const args of denied) await expect(403, `막혀야 함: ${args.slice(0, 3).join(' ')}`, call(...args));
    await expect(403, 'ghost: 교인 목록 쿼리', queryUsers('ghost', 'c1'));
    await expect(403, 'staff: 다른 교회 목록 쿼리', queryUsers('staff', 'c2'));
    await expect(403, 'nullA: 무소속 목록 쿼리', queryUsers('nullA', null));
    // 플랫폼 관리자의 소속 이동: 일반 교인은 되고, 추가 관리자는 해제 전에는 안 된다.
    await expect(403, '추가 관리자 소속 이동', commitMove('platform', 'staff', 'c2'));
    await expect(200, '일반 교인 소속 이동(대조)', commitMove('platform', 'other', 'c2'));

    // 3) 권한이 사라지는 경우
    // 다른 공동체 주 소속인 추가 관리자: 해제(서버가 값을 null로) 뒤에는 명부에서 빠질 수 있고 권한도 없다.
    assert.equal(await call('PATCH', 'users/staff3', 'owner', { coAdminChurchId: null }, ['coAdminChurchId']), 200);
    await expect(200, '해제 뒤 본인 탈퇴', call('DELETE', 'churches/c1/roster/staff3', 'staff3'));
    await expect(403, '탈퇴 뒤 교인 읽기 불가', call('GET', 'users/plain', 'staff3'));
    // 일반 외부 멤버는 추가 관리자가 제명할 수 있다.
    await expect(200, '추가 관리자가 일반 외부 멤버 제명', call('DELETE', 'churches/c1/roster/ext', 'staff'));
    // 명부 행이 서버 작업 등으로 사라지면 값이 남아 있어도 권한이 없다.
    assert.equal(await call('DELETE', 'churches/c1/roster/staff2', 'owner'), 200);
    await expect(403, '명부 행이 없으면 권한 없음', call('GET', 'users/plain', 'staff2'));
    await expect(403, '명부 행이 없으면 목록 쿼리 불가', queryUsers('staff2', 'c1'));
    // 삭제 처리(isDeleted)되면 권한 없음
    assert.equal(await call('PATCH', 'users/staff', 'owner', { isDeleted: true }, ['isDeleted']), 200);
    await expect(403, '삭제 처리 뒤 권한 없음', call('GET', 'users/plain', 'staff'));
    // 기록 연결로 닫힌 계정도 권한 없음
    assert.equal(await call('PATCH', 'users/staff', 'owner', { isDeleted: false, recordLinkedAway: true }, ['isDeleted', 'recordLinkedAway']), 200);
    await expect(403, '기록 연결로 닫힌 계정 권한 없음', call('GET', 'users/plain', 'staff'));
    // 해제(서버가 null로)하면 권한 없음
    assert.equal(await call('PATCH', 'users/staff', 'owner', { recordLinkedAway: false, coAdminChurchId: null }, ['recordLinkedAway', 'coAdminChurchId']), 200);
    await expect(403, '해제 뒤 권한 없음', call('GET', 'users/plain', 'staff'));
    await expect(403, '해제 뒤 목록 쿼리 불가', queryUsers('staff', 'c1'));
    // 대표 관리자는 그대로
    await expect(200, '대표 관리자 목록 쿼리', queryUsers('admin1', 'c1'));
    console.log(`✅ 추가 관리자 보안 규칙 시험 ${checks}건 통과`);
};

let exitCode = 1;
try {
    let ready = false;
    for (let i = 0; i < 120 && !ready; i += 1) {
        ready = await fetch(`http://${HOST}/`).then(response => response.ok).catch(() => false);
        if (!ready) await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error('에뮬레이터가 켜지지 않았습니다.');
    await testRules();
    exitCode = 0;
} catch (error) {
    console.error(error);
} finally {
    emulator.kill('SIGKILL');
}
process.exit(exitCode);
