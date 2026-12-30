#!/usr/bin/env node
// 추가 관리자 화면 사진을 가짜 자료로 찍는다(headless, 창을 띄우지 않음).
// - Vite 개발 서버를 이 스크립트 안에서만 띄우고, src/utils/firebase.js 등을 가짜 모듈로 바꾼다.
// - 공개 빌드(vite build)는 index.html만 쓰므로 src/dev/coAdminPreview 는 들어가지 않는다.
// 사용: node scripts/capture-co-admin-screens.mjs [출력폴더]
// playwright가 이 저장소에 없으면 PLAYWRIGHT_PATH(예: …/node_modules/playwright)로,
// 브라우저 판이 안 맞으면 CHROME_PATH(headless shell 실행 파일)로 알려 준다.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'review/co-admin-20261230'));
const fakeDir = path.join(root, 'src/dev/coAdminPreview');
const swaps = {
    [path.join(root, 'src/utils/firebase.js')]: path.join(fakeDir, 'fakeFirebase.js'),
    [path.join(root, 'src/utils/coAdmin.js')]: path.join(fakeDir, 'fakeCoAdmin.js'),
    [path.join(root, 'src/utils/recordLink.js')]: path.join(fakeDir, 'fakeRecordLink.js'),
};

const require = createRequire(import.meta.url);
const loadPlaywright = () => {
    for (const candidate of [process.env.PLAYWRIGHT_PATH, 'playwright'].filter(Boolean)) {
        try { return require(candidate); } catch { /* 다음 후보 */ }
    }
    throw new Error('playwright를 찾지 못했습니다. PLAYWRIGHT_PATH를 지정해 주세요.');
};

const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    server: { port: 5199, strictPort: true, host: '127.0.0.1' },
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
const base = 'http://127.0.0.1:5199/src/dev/coAdminPreview/index.html';

const { chromium } = loadPlaywright();
const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const sizes = [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 860 }]];
const saved = [];
const errors = [];
try {
    fs.mkdirSync(outDir, { recursive: true });
    for (const [label, viewport] of sizes) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'ko-KR' });
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(`${label}: ${error.message}`));
        if (process.env.DEBUG_CO_ADMIN) page.on('console', message => console.error(`[${label}] ${message.type()}: ${message.text()}`));
        const shot = async name => {
            const file = path.join(outDir, `${name}_${label}.png`);
            await page.waitForTimeout(400);
            await page.screenshot({ path: file, fullPage: false });
            saved.push(file);
        };
        const openMember = async name => {
            await page.getByRole('button', { name: /교인 관리/ }).click();
            await page.getByText(name).filter({ visible: true }).first().click();
            await page.getByText('최근 읽기 기록').waitFor();
        };

        // ①②③ 대표 관리자
        await page.goto(`${base}?view=primary`);
        await page.getByRole('button', { name: /교인 관리/ }).waitFor();
        await openMember('김예시');
        await page.getByRole('button', { name: '관리자로 추가' }).waitFor();
        await shot('1_교인상세_관리자로추가');
        await page.getByRole('button', { name: '관리자로 추가' }).click();
        await page.getByText('김예시님을 관리자로 추가할까요?').waitFor();
        await shot('2_확인창');
        await page.getByRole('button', { name: '관리자로 추가' }).last().click();
        await page.getByRole('button', { name: '관리자 해제' }).waitFor();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: /닫기/ }).first().click().catch(() => {});
        await page.waitForTimeout(500);
        await page.getByText('관리자', { exact: true }).filter({ visible: true }).first().scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 120));
        await shot('3a_추가뒤_교인목록_배지');
        await page.getByRole('button', { name: /설정/ }).click();
        await page.locator('#admin-settings-admins').scrollIntoViewIfNeeded();
        await shot('3b_설정_관리자목록');

        // ④ 추가 관리자의 통독 화면 메뉴
        await page.goto(`${base}?view=reader`);
        await page.locator('#tut-menu-btn').click();
        await page.getByRole('button', { name: /관리 화면/ }).waitFor();
        await shot('4_통독화면_관리화면메뉴');

        // ⑤ 추가 관리자의 관리 화면(설정 탭에 입장코드 변경 없음)
        await page.goto(`${base}?view=coAdmin`);
        await page.getByRole('button', { name: /설정/ }).click();
        await page.locator('#admin-settings-admins').waitFor();
        if (await page.getByText('교회 입장코드 변경').count()) throw new Error('추가 관리자 화면에 입장코드 변경이 보입니다.');
        await shot('5_추가관리자_설정탭');
        await context.close();
    }
} catch (error) {
    console.error(errors.join('\n'));
    throw error;
} finally {
    await browser.close();
    await server.close();
}
if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
}
console.log(saved.map(file => path.relative(root, file)).join('\n'));
