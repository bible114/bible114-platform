#!/usr/bin/env node
// 추가 관리자 화면을 가짜 자료로 직접 눌러 보는 개발용 서버(운영 서버에 연결하지 않음).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root); // Tailwind 설정을 이 폴더에서 찾게 한다.
const fakeDir = path.join(root, 'src/dev/coAdminPreview');
const swaps = {
    [path.join(root, 'src/utils/firebase.js')]: path.join(fakeDir, 'fakeFirebase.js'),
    [path.join(root, 'src/utils/coAdmin.js')]: path.join(fakeDir, 'fakeCoAdmin.js'),
    [path.join(root, 'src/utils/recordLink.js')]: path.join(fakeDir, 'fakeRecordLink.js'),
};

const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    server: { port: 5198, strictPort: true, host: '127.0.0.1' },
    plugins: [react(), {
        name: 'co-admin-preview-fakes',
        enforce: 'pre',
        async resolveId(source, importer, options) {
            if (!importer || importer.startsWith(fakeDir)) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            const target = resolved && swaps[resolved.id.split('?')[0]];
            return target || null;
        },
    }],
});
await server.listen();
console.log('http://127.0.0.1:5198/src/dev/coAdminPreview/index.html');
