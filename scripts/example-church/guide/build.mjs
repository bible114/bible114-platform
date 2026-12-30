// 찍어 둔 화면(capture.mjs)으로 카카오톡용 안내 이미지(1080×1920) 여섯 장을 만든다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root } from '../common.mjs';

const { chromium } = createRequire(process.env.PLAYWRIGHT_PATH || '/Users/jaeam/.hermes/hermes-agent/node_modules/')('playwright');
const src = path.join(root, 'operations/private/example-church/guide');
const out = path.join(root, 'review/co-admin-20261230/안내이미지');
fs.mkdirSync(out, { recursive: true });
const boxes = JSON.parse(fs.readFileSync(path.join(src, 'shots.json'), 'utf8'));
const data = name => `data:image/png;base64,${fs.readFileSync(path.join(src, `${name}.png`)).toString('base64')}`;
const WIDTH = 920;
// 화면의 한 부분을 잘라 크게 놓고, 누를 자리에 고리를 두른다. crop = [x, y, 너비, 높이] (폰 화면 기준)
const shot = (name, crop, rings = [], width = WIDTH) => {
    const [x, y, w, h] = crop;
    const k = width / w;
    const ring = rings.map(({ key, n, pad = 5, side = 'left' }) => {
        const b = boxes[name][key];
        const left = (b.x - x - pad) * k; const top = (b.y - y - pad) * k;
        const rw = (b.width + pad * 2) * k; const rh = (b.height + pad * 2) * k;
        return `<i class="ring" style="left:${left}px;top:${top}px;width:${rw}px;height:${rh}px"></i>${n ? `<b class="dot" style="left:${side === 'left' ? left - 34 : left + rw - 34}px;top:${top - 34}px">${n}</b>` : ''}`;
    }).join('');
    return `<div class="shot" style="${crop === DIALOG ? 'border-radius:62px;' : ''}width:${width}px;height:${h * k}px"><img src="${data(name)}" style="width:${390 * k}px;left:${-x * k}px;top:${-y * k}px">${ring}</div>`;
};
// 번호 설명과 그 화면을 한 묶음으로 둔다.
const step = (n, text, ...shots) => `<div class="group"><p class="step"><b>${n}</b><span>${text}</span></p>${shots.join('')}</div>`;
const list = (title, items) => `<div class="group"><h2>${title}</h2><ul>${items.map(item => `<li>${item}</li>`).join('')}</ul></div>`;
const menuShots = name => [shot(name, [0, 0, 390, 113], [{ key: 'menu', pad: 3 }]), shot(name, [0, 417, 390, 52], [{ key: 'item', pad: -1 }])];
const DIALOG = [16, 292.5, 358, 259]; // 확인창만 잘라 쓴다
const pages = [
    { part: '준비', who: '교역자가', title: '먼저 우리 교회<br>교인으로 가입합니다', body: `
        ${step(1, 'bible114.net에서 <em>카카오</em>나 <em>구글</em>로 시작', shot('join1', [0, 270, 390, 150], [{ key: 'kakao' }, { key: 'google' }]))}
        ${step(2, '우리 교회를 찾고 <em>입장코드</em> 넣기', shot('join3', [0, 546, 390, 298], [{ key: 'code', pad: 4 }]))}
        <p class="note">이어서 부서와 소그룹을 고릅니다.<br>이미 가입한 분은 다음 장부터 보시면 됩니다.</p>` },
    { part: '추가하기', who: '대표 관리자가', title: '교인 관리에서<br>교역자를 찾습니다', body: `
        ${step(1, '<em>메뉴</em>에서 <em>공동체 관리</em>', ...menuShots('add1'))}
        ${step(2, '<em>교인 관리</em>에서 교역자 <em>이름</em>', shot('add2top', [0, 106, 390, 41], [{ key: 'tab', pad: -1 }]), shot('add2', [0, 316, 390, 178], [{ key: 'name', pad: 5 }]))}` },
    { part: '추가하기', who: '대표 관리자가', title: '관리자로 추가하고<br>확인합니다', body: `
        ${step(3, '<em>관리자로 추가</em>', shot('add3', [0, 0, 390, 236], [{ key: 'add' }]))}
        ${step(4, '한 번 더 <em>관리자로 추가</em>', shot('add4', DIALOG, [{ key: 'ok' }]))}` },
    { part: '들어가기', who: '교역자가', title: '메뉴에서<br>관리 화면을 엽니다', body: `
        ${step(1, '사이트를 새로 열고 <em>메뉴</em>에서 <em>관리 화면</em>', ...menuShots('in1'))}
        ${step(2, '우리 교회 관리 화면이 열립니다', shot('in2', [0, 104, 390, 276]))}` },
    { part: '맡는 일', who: '관리 화면에서', title: '함께 하는 일과<br>대표만 하는 일', body: `
        ${shot('in3', [16, 407, 358, 185])}
        ${list('교역자도 할 수 있어요', ['교인 명단과 읽기 기록 보기', '공지 올리기', '부서와 소그룹 정리, 교인 배정', '달란트 상점 판매·수령·환불'])}
        ${list('대표 관리자만 해요', ['관리자 추가와 해제', '교회 입장코드 변경'])}
        <p class="note">교인 정보를 보게 되니 꼭 필요한 분만 추가해 주세요.</p>` },
    { part: '해제하기', who: '대표 관리자가', title: '사역을 마치면<br>관리자를 해제합니다', body: `
        ${step(1, '교인 관리에서 이름을 누르고 <em>관리자 해제</em>', shot('off1', [0, 0, 390, 196], [{ key: 'off' }]))}
        ${step(2, '한 번 더 <em>관리자 해제</em>', shot('off2', DIALOG, [{ key: 'ok' }]))}
        <p class="note">해제해도 교인 계정과 읽기 기록은 그대로 남습니다.</p>` },
];
const css = `
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@700&display=block');
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css');
*{box-sizing:border-box;margin:0;padding:0}
body{background:#fff;word-break:keep-all}
.page{position:relative;width:1080px;height:1920px;background:#26362b;color:#f5efe2;padding:92px 80px 72px;font-family:Pretendard;overflow:hidden;display:flex;flex-direction:column}
.ribbon{position:absolute;right:80px;top:0;width:128px;height:232px;background:#c0722c;clip-path:polygon(0 0,100% 0,100% 100%,50% 80%,0 100%);text-align:center;padding-top:58px;font:700 84px/1 'Noto Serif KR'}
.part{font-size:38px;font-weight:600;color:#e9a665}
h1{font:700 78px/1.3 'Noto Serif KR';letter-spacing:-.03em;margin:14px 0 0}
.body{flex:1;display:flex;flex-direction:column;justify-content:space-evenly;padding-top:20px}
.step{display:flex;align-items:center;gap:22px;font-size:44px;font-weight:500;letter-spacing:-.02em}
.step b{flex:none;width:64px;height:64px;border:4px solid #e9a665;border-radius:50%;color:#e9a665;font:700 38px/56px Pretendard;text-align:center}
.step em{font-style:normal;font-weight:800;color:#fff}
.shot{position:relative;border-radius:20px;overflow:hidden;background:#fff;flex:none}
.step+.shot{margin-top:24px}.shot+.shot{margin-top:12px}
.shot img{position:absolute}
.ring{position:absolute;border:9px solid #d9691a;border-radius:26px}
.note{font-size:38px;font-weight:500;color:#d9d3c2;letter-spacing:-.02em}
h2{font:700 46px/1.3 Pretendard;color:#e9a665;}
ul{list-style:none;font-size:44px;font-weight:500;letter-spacing:-.02em}li{padding:17px 0;border-bottom:2px solid #46584b}li:last-child{border:0}
h2+ul{margin-top:8px}`;
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><style>${css}</style>${pages.map((p, i) => `<section class="page"><div class="ribbon">${i + 1}</div><p class="part">${p.part} · ${p.who}</p><h1>${p.title}</h1><div class="body">${p.body}</div></section>`).join('')}</html>`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
const report = await page.evaluate(() => ({
    fonts: [document.fonts.check('700 78px "Noto Serif KR"', '교'), document.fonts.check('500 44px Pretendard', '교')],
    pages: [...document.querySelectorAll('.page')].map(s => { const kids = [...s.querySelectorAll('.body > *')].map(e => e.getBoundingClientRect()); const box = s.getBoundingClientRect(); return { 아래여백: Math.round(box.bottom - kids.at(-1).bottom), 묶음간격: kids.slice(1).map((k, n) => Math.round(k.top - kids[n].bottom)), wide: [...s.querySelectorAll('.step,li')].filter(e => e.scrollWidth > e.clientWidth || e.clientHeight > 90).map(e => e.innerText) }; }),
}));
console.log(JSON.stringify(report));
const sections = await page.locator('.page').all();
const names = ['준비_가입하기', '추가하기_1', '추가하기_2', '교역자가_들어가기', '맡는_일', '해제하기'];
for (const [i, section] of sections.entries()) await section.screenshot({ path: path.join(out, `${i + 1}_${names[i]}.png`) });
await browser.close();
