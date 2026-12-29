#!/usr/bin/env node
// 배포로 사라진 파일 때문에 생긴 오류만 한 번 새로고침하는지 확인한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    CHUNK_RELOAD_COOLDOWN_MS, CHUNK_RELOAD_KEY, isChunkLoadError, reloadForChunkError,
} from '../src/utils/chunkReload.js';

const chunkErrors = [
    new TypeError('Failed to fetch dynamically imported module: https://www.bible114.net/assets/DashboardView-abc.js'),
    new TypeError('error loading dynamically imported module: https://www.bible114.net/assets/a.js'),
    new TypeError('Importing a module script failed.'),
    new Error('Unable to preload CSS for /assets/a.css'),
    Object.assign(new Error('Loading chunk 3 failed.'), { name: 'ChunkLoadError' }),
];
for (const error of chunkErrors) assert.equal(isChunkLoadError(error), true, error.message);
for (const error of [
    new TypeError("Cannot read properties of undefined (reading 'name')"),
    new TypeError('Failed to fetch'),
    new Error('Minified React error #31'),
    null, undefined, '',
]) assert.equal(isChunkLoadError(error), false, String(error));

const makeStorage = () => {
    const data = new Map();
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data };
};
const attempt = async (overrides = {}) => {
    let reloads = 0;
    const environment = {
        storage: makeStorage(), online: true, buildId: 'build-1', now: 1_000_000,
        isReachable: async () => true, reload: () => { reloads += 1; }, ...overrides,
    };
    const result = await reloadForChunkError(overrides.error || chunkErrors[0], environment);
    assert.equal(result, reloads === 1);
    return reloads;
};

assert.equal(await attempt(), 1, '파일이 없어진 오류는 한 번 새로고침한다');
assert.equal(await attempt({ error: new TypeError('x is not a function') }), 0, '다른 오류는 안내만 보여준다');
assert.equal(await attempt({ online: false }), 0, '오프라인이면 새로고침하지 않는다');
assert.equal(await attempt({ isReachable: async () => false }), 0, '사이트에 닿지 않으면 새로고침하지 않는다');
assert.equal(await attempt({ storage: null }), 0, '기록할 수 없으면 자동으로 하지 않는다');
assert.equal(await attempt({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } }), 0);
assert.equal(await attempt({ storage: { getItem: () => null, setItem: () => {} } }), 0, '저장이 조용히 무시되면 하지 않는다');

const storage = makeStorage();
assert.equal(await attempt({ storage }), 1);
assert.equal(await attempt({ storage, now: 1_000_100 }), 0, '바로 다시 나면 반복하지 않는다');
assert.equal(await attempt({ storage, now: 1_000_100, buildId: 'build-2' }), 0, '새 빌드라도 방금 했다면 하지 않는다');
const later = 1_000_000 + CHUNK_RELOAD_COOLDOWN_MS;
assert.equal(await attempt({ storage, now: later }), 0, '같은 빌드에서는 시간이 지나도 다시 하지 않는다');
assert.equal(await attempt({ storage, now: later, buildId: 'build-2' }), 1, '다음 배포에서는 다시 한 번 할 수 있다');
assert.equal(JSON.parse(storage.data.get(CHUNK_RELOAD_KEY)).buildId, 'build-2');

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
assert.match(read('src/components/ErrorBoundary.jsx'), /reloadForChunkError\(error\)/);
assert.match(read('src/App.jsx'), /useMemoDraft\(currentUser\?\.uid \|\| null\)/, '쓰던 묵상은 새로고침 뒤에도 남아야 한다');
console.log('✅ 배포 뒤 자동 새로고침 검증 통과');
