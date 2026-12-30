// 안내 이미지에 쓸 예시교회 화면(가짜 자료)을 찍고, 누를 자리도 함께 적는다. 예시교회를 켠 뒤 실행한다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CHURCH_NAME, ENTRY_CODE, ORIGIN, PEOPLE, root } from '../common.mjs';

const { chromium } = createRequire(process.env.PLAYWRIGHT_PATH || '/Users/jaeam/.hermes/hermes-agent/node_modules/')('playwright');
const out = path.join(root, 'operations/private/example-church/guide');
const shots = {};
const browser = await chromium.launch({ channel: 'chrome' });
const newPage = async () => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ko-KR' })).newPage();
    page.setDefaultTimeout(5000);
    return page;
};
// targets: { 이름: locator } — 표시할 자리
const shot = async (page, name, targets = {}) => {
    await page.waitForTimeout(700);
    const boxes = {};
    for (const [key, locator] of Object.entries(targets)) boxes[key] = await locator.boundingBox();
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    shots[name] = boxes;
};
const login = async key => {
    const page = await newPage();
    await page.goto(`${ORIGIN}/__login?as=${key}`);
    await page.locator('#tut-menu-btn').waitFor({ timeout: 20000 });
    return page;
};
const button = (page, name, exact = true) => page.getByRole('button', { name, exact });
const tab = (page, name) => page.locator('#admin-tut-tabs').getByRole('button', { name });

// 준비: 교역자가 교인으로 가입
const guest = await newPage();
await guest.goto(ORIGIN);
const kakao = guest.getByRole('button', { name: /카카오로 시작/ }).first();
const google = guest.getByRole('button', { name: /구글로 시작/ }).first();
await google.waitFor();
await shot(guest, 'join1', { kakao, google });
const [popup] = await Promise.all([guest.waitForEvent('popup'), google.click()]);
await popup.waitForLoadState();
await popup.getByText(/Add new account/).first().click();
await popup.locator('#email-input').fill(`guide${Date.now()}@example.test`);
await popup.locator('#display-name-input').fill('김교역');
await popup.locator('#sign-in').click();
await guest.getByPlaceholder('교회에서 불리는 이름').fill('김교역');
await guest.getByPlaceholder(/생년월일 8자리/).fill('19850315');
await guest.getByText('필수 정책에 모두 동의합니다').click();
await shot(guest, 'join2');
await button(guest, '다음').click();
await button(guest, '공동체 찾아보기').click();
await guest.getByPlaceholder('교회 이름을 입력하세요').fill(CHURCH_NAME);
await guest.waitForTimeout(800);
await guest.getByRole('dialog').getByRole('button', { name: new RegExp(CHURCH_NAME) }).click();
await guest.getByPlaceholder('공동체 입장코드').fill(ENTRY_CODE);
await guest.getByPlaceholder('공동체 입장코드').blur();
await shot(guest, 'join3', { next: button(guest, '다음').last(), code: guest.getByPlaceholder('공동체 입장코드'), church: guest.getByRole('dialog').getByText(CHURCH_NAME).last() });
await button(guest, '다음').last().click();
await guest.getByText('부서 선택').waitFor();
await button(guest, '장년부').click();
await button(guest, '1구역').click();
await shot(guest, 'join4');

// 추가하기: 대표 관리자
const admin = await login('admin');
await button(admin, /확인했어요/, false).click();
await admin.locator('#tut-menu-btn').click();
const adminMenu = page => page.locator('details[open]').getByRole('button', { name: /관리/ }).last();
await shot(admin, 'add1', { menu: admin.locator('#tut-menu-btn'), item: adminMenu(admin) });
await adminMenu(admin).click();
await tab(admin, /교인 관리/).click();
const card = (page, key) => page.locator('#admin-tut-member-list').getByText(PEOPLE[key].name).filter({ visible: true }).first();
await card(admin, 'staff').waitFor();
await shot(admin, 'add2top', { tab: tab(admin, /교인 관리/) });
await card(admin, 'staff').evaluate(el => { const y = el.getBoundingClientRect().top; window.scrollBy(0, y - 330); });
await shot(admin, 'add2', { tab: tab(admin, /교인 관리/), name: card(admin, 'staff') });
await card(admin, 'staff').click();
await button(admin, '관리자로 추가').waitFor();
await shot(admin, 'add3', { add: button(admin, '관리자로 추가') });
await button(admin, '관리자로 추가').click();
await admin.getByText('관리자로 추가할까요?').waitFor();
await shot(admin, 'add4', { ok: button(admin, '관리자로 추가').last() });
await button(admin, '관리자로 추가').last().click();
await button(admin, '관리자 해제').waitFor();
await admin.waitForTimeout(4500);
await shot(admin, 'off1', { off: button(admin, '관리자 해제') });

// 교역자 쪽
const staff = await login('staff');
await staff.locator('#tut-menu-btn').click();
await shot(staff, 'in1', { menu: staff.locator('#tut-menu-btn'), item: adminMenu(staff) });
await adminMenu(staff).click();
await tab(staff, /대시보드/).waitFor();
await staff.waitForTimeout(1200);
await shot(staff, 'in2', { tabs: staff.locator('#admin-tut-tabs') });
await tab(staff, /설정/).click();
await staff.locator('#admin-settings-admins').getByText('박대표').waitFor();
await shot(staff, 'in3', { list: staff.locator('#admin-settings-admins') });

await button(admin, '관리자 해제').click();
await admin.getByText('관리자에서 해제할까요?').waitFor();
await shot(admin, 'off2', { ok: button(admin, '관리자 해제').last() });
fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify(shots, null, 2));
await browser.close();
