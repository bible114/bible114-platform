#!/usr/bin/env node
// 예시교회 전체 시험: 대표가 교역자를 관리자로 추가하고 해제할 때까지를 실제 화면·서버·보안 규칙으로 확인한다.
// 새 예시교회를 직접 켜고 끈다. 폰 크기(390) 화면을 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { API, ORIGIN, PEOPLE, callApi, deleteDoc, readDoc, root, signIn, updateAs, writeDoc } from './common.mjs';

const require = createRequire(process.env.PLAYWRIGHT_PATH || '/Users/jaeam/.hermes/hermes-agent/node_modules/');
const { chromium } = require('playwright');
const outDir = path.join(root, 'operations/private/example-church');
if (await fetch(API).then(() => true).catch(() => false)) {
    console.error('예시교회가 이미 켜져 있습니다. 끄고 다시 해 주세요(시험은 늘 새 자료로 합니다).');
    process.exit(1);
}
const church = spawn('node', ['scripts/example-church/start.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => {
    church.stdout.on('data', data => { if (String(data).includes('예시교회 켜짐')) resolve(); });
    church.on('exit', code => reject(new Error(`예시교회가 켜지지 않았습니다(${code}).`)));
});
const { churchId, uids } = JSON.parse(fs.readFileSync(path.join(outDir, 'seed.json'), 'utf8'));
const token = Object.fromEntries(await Promise.all(Object.keys(PEOPLE).map(async key => [key, (await signIn(PEOPLE[key].email)).token])));

let passed = 0;
const failures = [];
const check = (name, ok, detail = '') => {
    if (ok) { passed += 1; console.log(`  통과  ${name}`); } else { failures.push(name); console.log(`  실패  ${name}  ${detail}`); }
};
const api = (who, action, payload) => callApi(token[who], action, payload);
const allowed = (name, result) => check(name, result.status === 200 && result.body.ok === true, JSON.stringify(result));
// 거부는 상태 번호뿐 아니라 이유까지 맞아야 통과다(형식 오류 때문에 막힌 것을 거부로 세지 않는다).
const refused = (name, result, reason) => check(name, result.status >= 400 && result.status < 500
    && reason.test(JSON.stringify(result.body)), JSON.stringify(result));
const status = (name, actual, expected) => check(name, actual === expected, `${actual} (기대 ${expected})`);
const setAdmin = (who, target, enabled) => api(who, 'setCoAdmin', { churchId, memberUid: uids[target], enabled });

const browser = await chromium.launch({ channel: 'chrome' });
const consoleErrors = [];
const open = async key => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.expectErrors = false;
    const note = text => { if (!page.expectErrors) consoleErrors.push(`${PEOPLE[key].name}: ${text.slice(0, 300)}`); };
    page.on('console', message => { if (message.type() === 'error') note(`${message.text()} ${message.location().url}`); });
    page.on('pageerror', error => note(`화면 오류 ${error.message}`));
    page.on('dialog', dialog => { note(`알림창 ${dialog.message()}`); void dialog.accept(); });
    await page.goto(`${ORIGIN}/__login?as=${key}`);
    await page.locator('#tut-menu-btn').waitFor({ timeout: 15000 });
    return page;
};
const button = (page, name, exact = true) => page.getByRole('button', { name, exact });
const toast = async (page, text) => page.getByText(text).first().waitFor().then(() => true, () => false);
const menuHasAdmin = async page => {
    await page.locator('#tut-menu-btn').click();
    const found = await page.locator('details[open]').getByText('관리 화면').count();
    await page.locator('#tut-menu-btn').click();
    return found > 0;
};
const tab = (page, name) => page.locator('#admin-tut-tabs').getByRole('button', { name }).click();
const openMember = async (page, key) => {
    await tab(page, /교인 관리/);
    await page.locator('#admin-tut-member-list').getByText(PEOPLE[key].name).filter({ visible: true }).first().click();
    await button(page, '닫기').waitFor();
};
const section = title => console.log(`\n[${title}]`);

try {
    section('추가하기 전');
    // 한 명씩 들어간다. 에뮬레이터는 같은 교회 문서를 읽는 거래가 겹치면 서로 기다리다 실패한다(실제 저장소와 다른 점).
    const pages = [];
    for (const key of ['admin', 'staff', 'staff2', 'm1']) pages.push(await open(key));
    const [admin, staff, staff2, member] = pages;
    check('교역자(개인 계정) 메뉴에 관리 화면이 없다', !await menuHasAdmin(staff));
    check('교역자(옛 가입) 메뉴에 관리 화면이 없다', !await menuHasAdmin(staff2));
    status('규칙: 교역자의 공지 저장 거부', await writeDoc(`churches/${churchId}/settings/announcement`, { text: 'x' }, token.staff), 403);
    status('규칙: 교역자의 다른 교인 정보 읽기 거부', (await readDoc(`users/${uids.staff2}`, token.staff)).status, 403);
    refused('서버: 일반 교인의 관리자 추가 거부', await setAdmin('m1', 'm2', true), /FORBIDDEN|PERMISSION/);
    refused('서버: 일반 교인이 스스로 관리자 되기 거부', await setAdmin('m1', 'm1', true), /본인은 관리자로/);
    refused('서버: 일반 교인의 관리자 목록 보기 거부', await api('m1', 'listChurchAdmins', { churchId }), /FORBIDDEN|PERMISSION/);
    status('규칙: 교인이 권한 표시를 직접 쓰기 거부', await updateAs(token.m1, `users/${uids.m1}`, { coAdminChurchId: churchId }), 403);

    section('대표가 화면에서 추가');
    await button(admin, '지금 관리 화면 열기 →').click();
    await admin.locator('#admin-tut-tabs').waitFor();
    for (const key of ['staff', 'staff2']) {
        await openMember(admin, key);
        await button(admin, '관리자로 추가').click();
        await admin.getByText(`${PEOPLE[key].name}님을 관리자로 추가할까요?`).waitFor();
        await button(admin, '관리자로 추가').last().click();
        check(`${PEOPLE[key].role} 추가 완료 알림`, await toast(admin, `${PEOPLE[key].name}님을 관리자로 추가했어요.`));
        await button(admin, '관리자 해제').waitFor();
        await button(admin, '닫기').first().click();
        const { data } = await readDoc(`users/${uids[key]}`);
        check(`${PEOPLE[key].name}: 권한 표시는 붙고 역할은 교인 그대로`, data.coAdminChurchId === churchId && data.role === 'member', JSON.stringify(data));
    }
    await tab(admin, /설정/);
    check('대표 설정에 관리자 두 명이 보인다', await admin.locator('#admin-settings-admins').getByText('교역').count() === 2);
    check('대표 설정에는 입장코드 변경 칸이 있다', await admin.getByText('교회 입장코드 변경').count() === 1);

    section('교역자가 관리 화면을 쓴다');
    for (const [index, page] of [staff, staff2].entries()) {
        const name = index ? '이교역' : '김교역';
        await page.reload();
        await page.locator('#tut-menu-btn').waitFor();
        await page.locator('#tut-menu-btn').click();
        await page.locator('details[open]').getByRole('button', { name: /관리 화면/ }).click();
        await page.locator('#admin-tut-tabs').waitFor();
        await tab(page, /교인 관리/);
        const list = page.locator('#admin-tut-member-list');
        await list.waitFor();
        const names = Object.keys(uids).filter(key => !['admin', 'platform'].includes(key)).map(key => PEOPLE[key].name);
        const seen = await Promise.all(names.map(person => list.getByText(person).filter({ visible: true }).first().waitFor().then(() => true, () => false)));
        check(`${name}: 교인 목록에 다섯 분이 모두 보인다`, seen.every(Boolean), String(seen));
        await openMember(page, 'm2');
        check(`${name}: 교인 상세에 관리자로 추가 단추가 없다`, await button(page, '관리자로 추가').count() === 0);
        await button(page, '닫기').first().click();
        await tab(page, /설정/);
        await page.locator('#admin-settings-admins').getByText('박대표').waitFor();
        check(`${name}: 설정에 입장코드 변경 칸이 없다`, await page.getByText('교회 입장코드 변경').count() === 0);
    }
    await tab(staff, /공지/);
    await staff.getByLabel('공지 표시 활성화').check();
    await staff.getByPlaceholder('공지사항 내용을 입력하세요...').fill('이번 주 구역 모임은 토요일 오전 10시입니다.');
    await button(staff, '공지 저장').click();
    check('교역자의 공지 저장', await toast(staff, '공지를 저장했습니다.'));
    await member.reload();
    check('교인 화면에 그 공지가 보인다', await member.getByText('이번 주 구역 모임은').first().waitFor().then(() => true, () => false));
    await tab(staff2, /조직/);
    await staff2.locator('#admin-tut-org-section input').first().waitFor();
    const inputs = staff2.locator('#admin-tut-org-section input');
    for (let i = 0; i < await inputs.count(); i += 1) if (await inputs.nth(i).inputValue() === '청년부') await inputs.nth(i).fill('청년1부');
    await button(staff2, '✅ 조직 저장하기').click();
    check('교역자의 조직 저장', await toast(staff2, '조직을 저장했습니다.'));
    check('조직이 실제로 바뀌었다', (await readDoc(`churches/${churchId}`)).data.departments.some(d => d.name === '청년1부'));

    section('달란트');
    await tab(staff, /달란트 상점/);
    const shop = staff.locator('#admin-tut-talent-shop');
    const seller = shop.locator('select').filter({ has: staff.locator('option', { hasText: '교인 선택' }) });
    const sell = async (uid, item) => {
        await seller.selectOption(uid);
        await shop.getByPlaceholder('구입 물품 (필수, 예: 세탁세제)').fill(item);
        await shop.getByPlaceholder('달란트', { exact: true }).fill('10');
        await shop.getByPlaceholder('달란트', { exact: true }).locator('xpath=following::button[1]').click();
    };
    await sell(uids.m1, '예시 공책');
    await button(staff, '차감하기').last().click();
    check('교역자가 교인에게 판매', await toast(staff, '최예시님 ⭐10 차감 완료'));
    status('판매 뒤 교인 잔액 90→80', (await readDoc(`churches/${churchId}/roster/${uids.m1}`)).data.talent, 80);
    await sell(uids.staff, '예시 공책');
    check('화면: 자기 달란트 판매 막힘', await toast(staff, '본인 달란트는 다른 관리자가 처리해 주세요.'));
    const sale = { churchId, departmentId: 'd1', marketId: 'shared', itemName: '예시 공책', price: 10 };
    const self = /본인|SELF|다른 관리자/;
    refused('서버: 자기 달란트 판매 거부', await api('staff', 'adminCounterSale', { ...sale, memberUid: uids.staff }), self);
    allowed('서버: 다른 관리자는 그 교역자에게 판매할 수 있다', await api('staff2', 'adminCounterSale', { ...sale, memberUid: uids.staff }));
    const buy = async who => {
        const result = await api(who, 'purchaseItem', { churchId, itemId: 'note', departmentId: 'd1', marketId: 'shared' });
        allowed(`${PEOPLE[who].name}의 상점 구매`, result);
        return result.body.purchase?.id || result.body.purchaseId || result.body.requestId;
    };
    const mine = await buy('staff');
    refused('서버: 자기 구매 환불 거부', await api('staff', 'adminRefundPurchase', { churchId, purchaseId: mine }), self);
    refused('서버: 자기 구매 수령 처리 거부', await api('staff', 'adminDeliverPurchase', { churchId, purchaseId: mine }), self);
    allowed('서버: 대표는 그 구매를 환불할 수 있다', await api('admin', 'adminRefundPurchase', { churchId, purchaseId: mine }));
    allowed('서버: 교역자가 교인 구매를 환불할 수 있다', await api('staff', 'adminRefundPurchase', { churchId, purchaseId: await buy('m1') }));
    allowed('서버: 교역자가 교인 구매를 수령 처리할 수 있다', await api('staff', 'adminDeliverPurchase', { churchId, purchaseId: await buy('m1') }));

    section('대표만 할 수 있는 일');
    refused('서버: 교역자의 입장코드 변경 거부', await api('staff', 'rotateChurchAccessCode', { churchId, entryCode: 'changed2027', expectedVersion: 1 }), /FORBIDDEN|PERMISSION/);
    refused('서버: 교역자가 다른 분을 관리자로 추가 거부', await setAdmin('staff', 'm1', true), /FORBIDDEN|PERMISSION/);
    refused('서버: 교역자가 다른 관리자 해제 거부', await setAdmin('staff', 'staff2', false), /FORBIDDEN|PERMISSION/);
    status('규칙: 교역자의 대표 전용 문서 읽기 거부', (await readDoc(`churches/${churchId}/private/admin`, token.staff)).status, 403);
    status('규칙: 대표는 그 문서를 읽는다', (await readDoc(`churches/${churchId}/private/admin`, token.admin)).status, 200);
    status('규칙: 교역자가 권한 표시를 직접 쓰기 거부', await updateAs(token.staff, `users/${uids.staff}`, { coAdminChurchId: 'other' }), 403);

    section('관리자인 동안 삭제·탈퇴·이동 막힘');
    await openMember(admin, 'staff2');
    await button(admin, '삭제 처리').click();
    check('화면: 관리자 삭제 막힘', await toast(admin, '관리자로 추가된 분이에요.'));
    await button(admin, '닫기').first().click();
    refused('서버: 관리자 삭제 거부', await api('admin', 'setMemberActiveState', { memberUid: uids.staff2, active: false }), /관리자/);
    const move = () => updateAs(token.platform, `users/${uids.staff2}`, { churchId: 'other-church', churchName: '다른 예시교회' });
    status('규칙: 관리자의 소속 이동 거부', await move(), 403);
    // 탈퇴: 기본 공동체와 달란트 조건을 모두 치운 뒤에도 관리자라는 이유만으로 막히는지 본다.
    allowed('한사례를 관리자로 추가', await setAdmin('admin', 'm3', true));
    status('한사례의 기본 공동체 비우기', await updateAs(token.m3, `users/${uids.m3}`, { primaryOrgId: null }), 200);
    const m3Row = `churches/${churchId}/roster/${uids.m3}`;
    status('규칙: 관리자의 탈퇴 거부', await deleteDoc(m3Row, token.m3), 403);
    allowed('한사례 관리자 해제', await setAdmin('admin', 'm3', false));
    status('규칙: 해제 뒤에는 탈퇴된다', await deleteDoc(m3Row, token.m3), 200);

    section('대표가 화면에서 해제');
    status('해제 전: 교역자가 교인 정보를 읽는다', (await readDoc(`users/${uids.staff2}`, token.staff)).status, 200);
    for (const key of ['staff', 'staff2']) {
        await openMember(admin, key);
        await button(admin, '관리자 해제').click();
        await admin.getByText(`${PEOPLE[key].name}님을 관리자에서 해제할까요?`).waitFor();
        await button(admin, '관리자 해제').last().click();
        check(`${PEOPLE[key].name} 해제 완료 알림`, await toast(admin, `${PEOPLE[key].name}님을 관리자에서 해제했어요.`));
        await button(admin, '관리자로 추가').waitFor();
        await button(admin, '닫기').first().click();
    }
    staff.expectErrors = true; // 아래는 거부돼야 맞는 저장이라 콘솔 오류가 난다.
    await tab(staff, /공지/);
    await button(staff, '공지 저장').click();
    check('열어 둔 관리 화면에서도 저장이 막힌다', await toast(staff, '공지 저장에 실패했습니다.'));
    staff.expectErrors = false;
    for (const [index, page] of [staff, staff2].entries()) {
        await page.reload();
        await page.locator('#tut-menu-btn').waitFor();
        check(`${index ? '이교역' : '김교역'}: 메뉴에서 관리 화면이 사라졌다`, !await menuHasAdmin(page));
    }
    status('규칙: 해제 뒤 공지 저장 거부', await writeDoc(`churches/${churchId}/settings/announcement`, { text: 'x' }, token.staff), 403);
    status('규칙: 해제 뒤 교인 정보 읽기 거부', (await readDoc(`users/${uids.staff2}`, token.staff)).status, 403);
    refused('서버: 해제 뒤 판매 거부', await api('staff', 'adminCounterSale', { ...sale, memberUid: uids.m1 }), /FORBIDDEN|PERMISSION/);
    refused('서버: 해제 뒤 관리자 목록 거부', await api('staff', 'listChurchAdmins', { churchId }), /FORBIDDEN|PERMISSION/);
    status('해제 뒤에는 소속을 옮길 수 있다', await move(), 200);

    section('화면 오류');
    check('시험 내내 콘솔·화면 오류가 없다', consoleErrors.length === 0, `\n    ${consoleErrors.join('\n    ')}`);
} catch (error) {
    failures.push('시험이 중간에 멈춤');
    console.error(error);
    const opened = browser.contexts().flatMap(context => context.pages());
    await Promise.all(opened.map((page, i) => page.screenshot({ path: path.join(outDir, `멈춘화면_${i}.png`) }).catch(() => {})));
} finally {
    await browser.close();
    church.removeAllListeners('exit');
    church.kill('SIGTERM');
}
console.log(`\n${failures.length ? '❌' : '✅'} 예시교회 시험: ${passed}건 통과, ${failures.length}건 실패${failures.length ? `\n  - ${failures.join('\n  - ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
