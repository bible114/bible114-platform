#!/usr/bin/env node
// 기록 연결을 로컬 Firestore 에뮬레이터에서 시험한다. 운영 서버에는 연결하지 않는다.
// 1) 서버 시나리오 전체  2) 브라우저가 보안 규칙을 우회하려는 시도
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 8787;
const HOST = `127.0.0.1:${PORT}`;
const PROJECT = 'demo-record-link';
const emulatorDir = path.join(os.homedir(), '.cache/firebase/emulators');
const jar = fs.existsSync(emulatorDir)
    && fs.readdirSync(emulatorDir).filter(name => /^cloud-firestore-emulator-.*\.jar$/.test(name)).sort().at(-1);
if (!jar) throw new Error('Firestore 에뮬레이터가 없습니다. firebase setup:emulators:firestore 로 받아 주세요.');
const java = [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin/java'), '/opt/homebrew/opt/openjdk/bin/java', 'java']
    .find(candidate => candidate && spawnSync(candidate, ['-version']).status === 0);
if (!java) throw new Error('자바가 없습니다.');

const emulator = spawn(java, [
    '-jar', path.join(emulatorDir, jar), '--host', '127.0.0.1', '--port', String(PORT),
    '--project_id', PROJECT, '--rules', 'firestore.rules',
], { stdio: 'ignore' });

const base = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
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
const call = async (method, documentPath, uid, data, mask) => {
    const url = new URL(`${base}/${documentPath}`);
    (mask || []).forEach(field => url.searchParams.append('updateMask.fieldPaths', field));
    const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${uid === 'owner' ? 'owner' : tokenFor(uid)}`, 'Content-Type': 'application/json' },
        ...(data ? { body: JSON.stringify({ fields: fieldsOf(data) }) } : {}),
    });
    await response.text();
    return response.status;
};

const testRules = async () => {
    const seed = {
        'users/admin1': { name: '가관리', role: 'churchAdmin', churchId: 'c1', isDeleted: false },
        'users/platform': { name: '운영자', role: 'superAdmin', isDeleted: false },
        'users/new': { role: 'member', accountType: 'personal', churchId: null, primaryOrgId: 'c1', isDeleted: false, talent: 5 },
        'users/closed': { role: 'member', accountType: 'personal', churchId: null, isDeleted: true, recordLinkedAway: true },
        'users/legacy': { role: 'member', churchId: 'c1', isDeleted: false, talent: 500, authProvider: 'google.com' },
        'users/legacy/memoBuckets/linked_2026_12_4': { schemaVersion: 2 },
        'recordLinks/link1': { sourceUid: 'new', legacyUid: 'legacy', status: 'pending', churchId: 'c1' },
        'recordLinks/link1/snapshots/1_legacyUser': { name: '홍길동' },
        'recordLinks/link1/heldMemos/1_a': { schemaVersion: 2 },
    };
    for (const [documentPath, data] of Object.entries(seed)) {
        assert.equal(await call('PATCH', documentPath, 'owner', data), 200, documentPath);
    }
    const denied = [];
    for (const uid of ['new', 'legacy', 'admin1', 'platform']) {
        for (const documentPath of ['recordLinks/link1', 'recordLinks/link1/snapshots/1_legacyUser', 'recordLinks/link1/heldMemos/1_a']) {
            denied.push(['GET', documentPath, uid]);
            denied.push(['PATCH', documentPath, uid, { status: 'linked' }, ['status']]);
            denied.push(['DELETE', documentPath, uid]);
        }
        denied.push(['GET', 'recordLinks', uid]);
        denied.push(['PATCH', `recordLinks/made-by-${uid}`, uid, { status: 'linked', sourceUid: uid, legacyUid: 'legacy' }]);
    }
    denied.push(
        // 관리자는 묵상을 볼 수 없다.
        ['GET', 'users/legacy/memoBuckets/linked_2026_12_4', 'admin1'],
        ['GET', 'users/legacy/memoBuckets/linked_2026_12_4', 'platform'],
        ['GET', 'users/legacy/memoBuckets/linked_2026_12_4', 'new'],
        // 새 계정은 연결 전 예전 계정을 직접 읽거나 고칠 수 없다.
        ['GET', 'users/legacy', 'new'],
        ['PATCH', 'users/legacy', 'new', { talent: 9 }, ['talent']],
        // 연결 표시와 닫힘 상태는 브라우저가 바꿀 수 없다.
        ['PATCH', 'users/new', 'new', { recordLinkedAt: 'x' }, ['recordLinkedAt']],
        ['PATCH', 'users/legacy', 'admin1', { recordLinkedAt: 'x' }, ['recordLinkedAt']],
        ['PATCH', 'users/closed', 'closed', { isDeleted: false }, ['isDeleted']],
        ['PATCH', 'users/closed', 'closed', { recordLinkedAway: false }, ['recordLinkedAway']],
    );
    for (const args of denied) assert.equal(await call(...args), 403, `막혀야 함: ${args.slice(0, 3).join(' ')}`);
    assert.equal(await call('GET', 'users/legacy', 'legacy'), 200, '예전 계정 본인은 읽을 수 있다');
    assert.equal(await call('GET', 'users/legacy/memoBuckets/linked_2026_12_4', 'legacy'), 200, '옮긴 묵상은 본인만 본다');
    console.log(`✅ 보안 규칙 우회 시도 ${denied.length}건 모두 거부`);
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
    const result = spawnSync('deno', [
        'test', `--allow-net=${HOST}`, '--allow-env=FIRESTORE_EMULATOR_HOST',
        'supabase/functions/platform-api/recordLinkService_test.ts',
    ], { stdio: 'inherit', env: { ...process.env, FIRESTORE_EMULATOR_HOST: HOST } });
    exitCode = result.status ?? 1;
} finally {
    emulator.kill('SIGKILL');
}
process.exit(exitCode);
