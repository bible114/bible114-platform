#!/usr/bin/env node
// 성서교회 앱에서 올해 읽은 분량을 받아 바이블114 전국 순위의 재료로 넣는다.
// 순위 자체는 서버(getNationalRanking)가 만든다. 성서교회 회원의 이름은 가려서만 보낸다.
//   미리보기: node scripts/sync-national-reading-ranking.mjs
//   반영:     node scripts/sync-national-reading-ranking.mjs --apply --confirm=SYNC_NATIONAL_READING_RANKING
// 두 계정(성서교회·바이블114)의 firebase 로그인이 살아 있어야 한다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { maskName } from '../src/utils/publicNationalRanking.js';

const SOURCE = { project: 'bible-sungseo', account: 'admin@kimhaehangil.co.kr' };
const TARGET = { project: 'bible114-platform', account: 'admin@bible114.net' };
const SOURCE_PATH = 'platformInternal/nationalRankingSungseo';
const CONFIRM_PHRASE = 'SYNC_NATIONAL_READING_RANKING';
const apply = process.argv.includes('--apply');
if (apply && !process.argv.includes(`--confirm=${CONFIRM_PHRASE}`)) throw new Error(`Apply requires --confirm=${CONFIRM_PHRASE}`);

const sungseoApp = process.env.SUNGSEO_APP_DIR || path.resolve('../성서교회 API/성경읽기-완독증서');
const { getYearReadAmount, kstYear } = await import(pathToFileURL(path.join(sungseoApp, 'src/utils/yearReadCount.js')).href);

const toolsRoot = ['/opt/homebrew/lib/node_modules/firebase-tools', '/usr/local/lib/node_modules/firebase-tools']
  .find(root => fs.existsSync(path.join(root, 'package.json')));
if (!toolsRoot) throw new Error('Firebase CLI installation not found.');
// firebase-tools는 한 프로세스에서 먼저 받은 열쇠를 다시 돌려주므로, 계정마다 따로 켜서 받는다.
const tokenFor = async email => {
  const child = spawnSync(process.execPath, ['-e', `
    const auth = require(${JSON.stringify(path.join(toolsRoot, 'lib/auth'))});
    const account = auth.getAllAccounts().find(({ user }) => user.email === process.argv[1]);
    if (!account) process.exit(1);
    auth.getAccessToken(account.tokens.refresh_token, String(account.tokens.scope || '').split(/\\s+/).filter(Boolean))
      .then(result => { process.stdout.write(result.access_token || result); process.exit(0); }, () => process.exit(1));
  `, email], { encoding: 'utf8' });
  if (child.status !== 0 || !child.stdout) throw new Error(`${email} 로그인이 필요합니다.`);
  return child.stdout.trim();
};
const documents = project => `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
const request = async (url, token, init = {}) => {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${new URL(url).pathname}: HTTP ${response.status}`);
  return response.json();
};
const decode = value => ('integerValue' in value ? Number(value.integerValue)
  : 'doubleValue' in value ? value.doubleValue
    : 'arrayValue' in value ? (value.arrayValue.values || []).map(decode)
      : 'mapValue' in value ? Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decode(item)]))
        : 'nullValue' in value ? null : Object.values(value)[0]);

const now = new Date();
const year = kstYear(now);
const summary = await request(`${documents(SOURCE.project)}/summary/global`, await tokenFor(SOURCE.account));
const members = Object.values(decode(summary.fields.members));
const entries = members
  .map(member => ({ maskedName: maskName(member.name), units: Math.round(getYearReadAmount(member, now) * 3) }))
  .filter(({ maskedName, units }) => maskedName && units > 0)
  .sort((left, right) => right.units - left.units || left.maskedName.localeCompare(right.maskedName, 'ko'));
console.log(JSON.stringify({ year, members: members.length, readers: entries.length, top: entries.slice(0, 5), apply }, null, 2));
if (!apply) process.exit(0);

const token = await tokenFor(TARGET.account);
await request(`${documents(TARGET.project)}/${SOURCE_PATH}`, token, {
  method: 'PATCH',
  body: JSON.stringify({ fields: {
    year: { integerValue: String(year) },
    capturedAt: { timestampValue: now.toISOString() },
    entries: { arrayValue: { values: entries.map(({ maskedName, units }) => ({ mapValue: { fields: {
      maskedName: { stringValue: maskedName }, units: { integerValue: String(units) },
    } } })) } },
  } }),
});
// 다음에 누가 순위를 열면 바로 다시 세도록 만든 시각만 비운다.
await request(`${documents(TARGET.project)}/settings/platformStats?updateMask.fieldPaths=national_ranking_updated_at&currentDocument.exists=true`, token, {
  method: 'PATCH', body: JSON.stringify({ fields: { national_ranking_updated_at: { nullValue: null } } }),
});
console.log('반영했습니다.');
