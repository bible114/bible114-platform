#!/usr/bin/env node
// 1/1 점검 수리 시험: 관리자가 개인 계정 교인의 기록을 보는지, 남의 교회 교인은 막히는지, 지난해 묵상이 안 나오는지, 자정이 지나면 단추가 돌아오는지.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { ORIGIN, PEOPLE, readDoc, root, signIn, writeDoc } from './common.mjs';
const { chromium } = createRequire(process.env.PLAYWRIGHT_PATH || '/Users/jaeam/.hermes/hermes-agent/node_modules/')('playwright');
const church = spawn('node', ['scripts/example-church/start.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => { church.stdout.on('data', d => String(d).includes('켜짐') && resolve()); church.on('exit', c => reject(new Error(String(c)))); });
let bad = 0; const check = (name, ok, more = '') => { if (!ok) bad += 1; console.log(ok ? '통과' : '실패', name, more); };
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const { churchId, uids } = JSON.parse(fs.readFileSync(path.join(root, 'operations/private/example-church/seed.json'), 'utf8'));
    const token = {}; for (const key of ['admin', 'm1', 'm2']) token[key] = (await signIn(PEOPLE[key].email)).token;
    const base = new Date('2026-12-01T00:00:00Z').getTime();
    for (let i = 0; i < 14; i += 1) {
        const ts = new Date(base + i * 86400000);
        await writeDoc(`users/${uids.m1}/history/h${i}`, { date: ts.toDateString(), day: 100 + i, score: 10, ts });
    }
    const get = async (who, uid) => (await readDoc(`users/${uid}/history/h1`, token[who])).status;
    check('관리자가 우리 교회 개인 계정 교인 기록 읽기', await get('admin', uids.m1) === 200);
    check('다른 교인은 못 읽음', await get('m2', uids.m1) === 403);
    await writeDoc('users/other', { accountType: 'personal', primaryOrgId: 'another', name: '남' });
    await writeDoc('users/other/history/h1', { day: 1 });
    check('다른 교회 교인 기록은 못 읽음', await get('admin', 'other') === 403);
    await writeDoc('users/fake', { accountType: 'personal', primaryOrgId: churchId, name: '명부없음' });
    await writeDoc('users/fake/history/h1', { day: 1 });
    check('명부에 없는 사람 기록은 못 읽음', await get('admin', 'fake') === 403);
    const me = (await readDoc(`users/${uids.m1}`)).data;
    const memo = (text, date) => ({ texts: [text], date, title: '', round: me.readCount || 1, day: me.currentDay - 1 });
    const now = new Date();
    for (let day = 1; day <= 365; day += 1) await writeDoc(`verses/1year_revised_${day}`, { title: `시험 ${day}`, text: '시험용 본문입니다. '.repeat(20), day, planId: '1year_revised' });
    await writeDoc(`users/${uids.m1}/memoBuckets/2026_01_1`, { schemaVersion: 2, year: 2026, month: 1, entries: { a: memo('지난해 묵상', '2026-01-03T03:00:00.000Z') } });
    await writeDoc(`users/${uids.m1}/memoBuckets/2027_01_1`, { schemaVersion: 2, year: 2027, month: 1, entries: { b: memo('올해 묵상', now.toISOString()) } });
    const open = async key => {
        const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' })).newPage();
        page.setDefaultTimeout(12000); page.on('pageerror', e => check('화면 오류 없음', false, e.message));
        await page.clock.install({ time: new Date() });
        await page.goto(`${ORIGIN}/__login?as=${key}`); await page.locator('#tut-menu-btn').waitFor({ timeout: 20000 }); return page;
    };
    const admin = await open('admin');
    await admin.getByRole('button', { name: '지금 관리 화면 열기 →' }).click();
    await admin.locator('#admin-tut-tabs').getByRole('button', { name: /교인 관리/ }).click();
    await admin.locator('#admin-tut-member-list').getByText(PEOPLE.m1.name).filter({ visible: true }).first().click();
    await admin.getByText('최근 읽기 기록').waitFor(); await admin.getByText('DAY 113', { exact: true }).waitFor();
    const shown = (await admin.getByText(/^DAY 1\d\d$/).allInnerTexts()).filter(t => Number(t.slice(4)) >= 100 && Number(t.slice(4)) <= 113);
    check('최근 것부터 10개', shown.slice(0, 2).join() === 'DAY 113,DAY 112' && shown.includes('DAY 104') && !shown.includes('DAY 103'), shown.join(' '));
    const member = await open('m1');
    await member.getByText('올해 묵상').first().waitFor();
    check('지난해 묵상은 오늘 묵상 칸에 없음', await member.locator('#tut-memo-section').getByText('지난해 묵상').count() === 0);
    const floating = member.getByRole('button', { name: /오늘 읽기 완료/ });
    const more = member.getByRole('button', { name: /한 장 더 읽기/ });
    if (me.lastReadDate !== new Date().toDateString()) { await floating.first().click(); }
    await more.first().waitFor();
    check('오늘 읽은 뒤에는 단추가 바뀜', await floating.count() === 0);
    await member.clock.fastForward('24:00:00'); await member.waitForTimeout(1500);
    check('자정이 지나면 오늘 읽기 완료가 다시 나옴', await floating.count() > 0);
} catch (error) { check('시험 진행', false, error.message.slice(0, 500)); } finally { await browser.close(); church.kill('SIGTERM'); }
console.log(bad ? `실패 ${bad}` : '모두 통과'); process.exit(bad ? 1 : 0);
