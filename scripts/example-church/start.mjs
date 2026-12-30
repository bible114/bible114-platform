#!/usr/bin/env node
// 예시교회: 실제 앱·실제 서버 코드·실제 보안 규칙을 이 컴퓨터 안에서만 켠다.
// 저장소와 로그인만 Firebase 에뮬레이터를 쓴다. 운영 사이트·운영 DB에는 연결하지 않는다.
// 켜기: npm run example-church     시험: npm run test:example-church
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { API, ORIGIN, PEOPLE, PORTS, PROJECT, googleCredential, root } from './common.mjs';
import { seedExampleChurch } from './seed.mjs';

process.chdir(root);
const here = path.join(root, 'scripts/example-church');
const children = [];
const stop = code => { children.forEach(child => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* 이미 꺼짐 */ } }); process.exit(code); };
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
const logDir = path.join(root, 'operations/private/example-church');
fs.mkdirSync(logDir, { recursive: true });
const run = (name, command, args, env, cwd = root) => {
    const log = fs.openSync(path.join(logDir, `${name}.log`), 'w');
    const child = spawn(command, args, { cwd, detached: true, stdio: ['ignore', log, log], env: { ...process.env, ...env } });
    child.on('exit', code => { console.error(`${name} 꺼짐(${code}). ${logDir}/${name}.log 확인`); stop(1); });
    children.push(child);
};
const waitFor = async (url, what) => {
    for (let i = 0; i < 160; i += 1) {
        if (await fetch(url).then(() => true).catch(() => false)) return;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`${what}이(가) 켜지지 않았습니다.`);
};

const java = '/opt/homebrew/opt/openjdk/bin';
if (spawnSync(path.join(java, 'java'), ['-version']).status !== 0) throw new Error('자바가 필요합니다.');
const configDir = path.join(logDir, 'emulator');
fs.mkdirSync(configDir, { recursive: true });
fs.copyFileSync(path.join(root, 'firestore.rules'), path.join(configDir, 'firestore.rules'));
fs.copyFileSync(path.join(root, 'firestore.indexes.json'), path.join(configDir, 'firestore.indexes.json'));
fs.writeFileSync(path.join(configDir, 'firebase.json'), JSON.stringify({
    firestore: { rules: 'firestore.rules', indexes: 'firestore.indexes.json' },
    emulators: {
        auth: { host: '127.0.0.1', port: PORTS.auth }, firestore: { host: '127.0.0.1', port: PORTS.firestore },
        ui: { enabled: false }, hub: { host: '127.0.0.1', port: 4499 }, logging: { host: '127.0.0.1', port: 4599 }, singleProjectMode: true,
    },
}));
run('emulators', 'firebase', ['emulators:start', '--only', 'auth,firestore', '--project', PROJECT], {
    PATH: `${java}:${process.env.PATH}`, JAVA_TOOL_OPTIONS: '-Duser.language=en -Duser.country=US',
}, configDir);

const shared = pathToFileURL(path.join(root, 'supabase/functions/_shared/firebase.ts')).href;
const shim = pathToFileURL(path.join(here, 'shim-firebase.ts')).href;
const importMap = path.join(logDir, 'import_map.json');
fs.writeFileSync(importMap, JSON.stringify({ imports: { [shared]: shim }, scopes: { [shim]: { [shared]: shared } } }));
run('server', 'deno', ['run', '--allow-net=127.0.0.1', '--allow-env', '--allow-read', `--import-map=${importMap}`, 'supabase/functions/platform-api/index.ts'], {
    DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${PORTS.api}`, EXAMPLE_PROJECT: PROJECT, FIREBASE_SERVICE_ACCOUNT: '',
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORTS.firestore}`, FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${PORTS.auth}`,
});
await Promise.all([
    waitFor(`http://127.0.0.1:${PORTS.auth}/`, '로그인 에뮬레이터'),
    waitFor(`http://127.0.0.1:${PORTS.firestore}/`, '저장소 에뮬레이터'), waitFor(API, '서버'),
]);
const seeded = await seedExampleChurch();
fs.writeFileSync(path.join(logDir, 'seed.json'), JSON.stringify(seeded, null, 2));

process.env.VITE_PLATFORM_API_URL = API;
const firebaseFile = path.join(root, 'src/utils/firebase.js');
const people = Object.entries(PEOPLE).map(([key, p]) => `<li><a href="/__login?as=${key}"><b>${p.name}</b> ${p.role}</a></li>`).join('');
const page = body => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="icon" href="/icon.png"><title>예시교회</title>
<style>body{font:18px/1.5 'Apple SD Gothic Neo',sans-serif;max-width:480px;margin:12vh auto;padding:0 24px;color:#1e293b}ul{padding:0;list-style:none}a{display:block;padding:14px 0;border-bottom:1px solid #e2e8f0;color:inherit;text-decoration:none}a:hover{color:#4f46e5}</style>${body}`;
const server = await createServer({
    root,
    server: { port: PORTS.web, strictPort: true, host: 'localhost' },
    plugins: [{
        name: 'example-church', enforce: 'pre',
        transform(code, id) {
            if (id.split('?')[0] !== firebaseFile) return null;
            // 실제 파일을 그대로 쓰되 주소만 에뮬레이터로 바꾼다. 바꿀 곳을 못 찾으면 멈춘다.
            const next = code
                .replace(/const firebaseConfig = \{[\s\S]*?\};/, `const firebaseConfig = { apiKey: 'demo', authDomain: '${PROJECT}.firebaseapp.com', projectId: '${PROJECT}', appId: 'demo' };`)
                .replace('auth = firebase.auth();', `auth = firebase.auth(); auth.useEmulator('http://127.0.0.1:${PORTS.auth}', { disableWarnings: true });`)
                .replace('db = firebase.firestore();', `db = firebase.firestore(); db.useEmulator('127.0.0.1', ${PORTS.firestore});`);
            if (next.includes('bible114-platform') || (next.match(/useEmulator/g) || []).length !== 2) throw new Error('firebase.js를 예시교회용으로 바꾸지 못했습니다.');
            return next;
        },
        configureServer(vite) {
            vite.middlewares.use(async (req, res, next) => {
                const url = new URL(req.url, ORIGIN);
                if (!['/__people', '/__login'].includes(url.pathname)) return next();
                const person = PEOPLE[url.searchParams.get('as')];
                const html = url.pathname === '/__login' && person
                    ? page(`<p>${person.name} 님으로 들어가는 중</p><script type="module">
import { auth, authReady, firebase } from '/src/utils/firebase.js';
await authReady; await auth.signOut(); sessionStorage.clear();
await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(${JSON.stringify(googleCredential(person.email))}));
location.replace('/');</script>`)
                    : page(`<h1>예시교회</h1><ul>${people}<li><a href="/">로그인 전 첫 화면</a></li></ul>`);
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                // 사람마다 주소를 다르게 준다. 같으면 Vite가 처음 만든 로그인 코드를 다시 써서 늘 첫 사람으로 들어간다.
                res.end(await vite.transformIndexHtml(`/__example-${person ? url.searchParams.get('as') : 'people'}.html`, html));
                return undefined;
            });
        },
    }],
});
await server.listen();
console.log(`예시교회 켜짐: ${ORIGIN}/__people`);
