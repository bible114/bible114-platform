#!/usr/bin/env node
// 전국 통독 레이스를 가짜 자료로 띄워 폰·PC 화면을 찍는다(개발용, 실제 서버·회원 자료 안 씀).
//   node scripts/capture-national-race.mjs <저장폴더>
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'review/national-race'));
const fakeDir = path.join(root, 'src/dev/nationalRacePreview');
const swaps = { [path.join(root, 'src/utils/capacityApi.js')]: path.join(fakeDir, 'fakeCapacityApi.js') };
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
    server: { port: 5198, strictPort: true, host: '127.0.0.1' },
    plugins: [react(), {
        name: 'national-race-preview-fakes',
        enforce: 'pre',
        async resolveId(source, importer, options) {
            if (!importer || importer.startsWith(fakeDir)) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            return (resolved && swaps[resolved.id.split('?')[0]]) || null;
        },
    }],
});
await server.listen();
const base = 'http://127.0.0.1:5198/src/dev/nationalRacePreview/index.html';
const { chromium } = loadPlaywright();
const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const widths = [['폰360', 360], ['폰390', 390], ['PC1280', 1280]];
const cases = (process.env.RACE_CASES || 'modal:18:3,modal:120:3,modal:400:3,modal:18:40,modal:120:40,modal:400:40,login:18:3,login:120:40,login:400:40,modalin:120:3').split(',');
const problems = [];
try {
    fs.mkdirSync(outDir, { recursive: true });
    for (const item of cases) {
        const [kind, lead, churches] = item.split(':');
        const view = kind.startsWith('modal') ? 'modal' : 'login';
        const me = kind === 'modalin' ? 'in' : 'out';
        for (const [label, width] of widths) {
            const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
            page.on('pageerror', error => problems.push(`${item} ${label}: ${error.message}`));
            await page.goto(`${base}?view=${view}&lead=${lead}&churches=${churches}&me=${me}`);
            await page.waitForTimeout(3200);
            // 지도 밖으로 나가거나 …로 잘린 이름표, 13px보다 작은 글자를 찾는다.
            const check = await page.evaluate(() => {
                const map = document.querySelector('.bg-sky-texture');
                if (!map) return ['지도 없음'];
                const box = map.getBoundingClientRect();
                const found = [];
                map.querySelectorAll('li').forEach(li => {
                    const r = li.getBoundingClientRect();
                    if (r.left < box.left - 0.5 || r.right > box.right + 0.5) found.push(`밖: ${li.getAttribute('aria-label')}`);
                    if (li.scrollWidth > li.clientWidth + 1) found.push(`잘림: ${li.getAttribute('aria-label')}`);
                });
                const castle = [...map.querySelectorAll('span')].find(s => s.textContent === '🏰')?.parentElement.getBoundingClientRect();
                map.querySelectorAll('li').forEach(li => {
                    const r = li.getBoundingClientRect();
                    if (castle && r.right > castle.left && r.bottom > castle.top && r.top < castle.bottom) found.push(`천국성 겹침: ${li.getAttribute('aria-label')}`);
                });
                document.querySelectorAll('body *').forEach(el => {
                    if (el.childNodes.length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {
                        const size = parseFloat(getComputedStyle(el).fontSize);
                        if (size < 13) found.push(`작은 글자 ${size}px: ${el.textContent.trim().slice(0, 20)}`);
                    }
                });
                if (document.documentElement.scrollWidth > window.innerWidth) found.push('가로 넘침');
                return [...new Set(found)].slice(0, 12).concat(`이름표 ${map.querySelectorAll('li').length}개`);
            });
            problems.push(`${item} ${label}: ${check.join(' / ')}`);
            const file = path.join(outDir, `${view === 'modal' ? (me === 'in' ? '로그인후_나50위안' : '로그인후') : '첫화면'}_1등${lead}일_교회${churches}곳_${label}.png`);
            if (view === 'modal') {
                await page.locator('[role=dialog] .overflow-y-auto').evaluate(el => { el.style.maxHeight = 'none'; el.style.overflow = 'visible'; });
                await page.locator('[role=dialog]').evaluate(el => { el.style.maxHeight = 'none'; el.parentElement.style.position = 'static'; });
            }
            await page.screenshot({ path: file, fullPage: true });
            await page.close();
        }
    }
} finally {
    await browser.close();
    await server.close();
}
console.log(problems.join('\n'));
