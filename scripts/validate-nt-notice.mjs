import assert from 'node:assert/strict';
import { markNtNoticeSeen, shouldShowNtNotice } from '../src/utils/ntNotice.js';

const DEC31 = Date.parse('2026-12-31T23:59:00+09:00');
const JAN1 = Date.parse('2027-01-01T00:01:00+09:00');
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const nt = { uid: 'a', planId: 'nt_easy' };
const s = memory();
assert.equal(shouldShowNtNotice(nt, DEC31, s), false);
assert.equal(shouldShowNtNotice(nt, JAN1, s), true);
markNtNoticeSeen(nt, s);
assert.equal(shouldShowNtNotice(nt, JAN1, s), false);
assert.equal(shouldShowNtNotice({ ...nt, uid: 'b' }, JAN1, s), true);
assert.equal(shouldShowNtNotice({ uid: 'a', planId: '1year_new' }, JAN1, memory()), false);
assert.equal(shouldShowNtNotice(null, JAN1, memory()), false);
console.log('✅ 신약일독 안내: 2027년부터, 신약일독 읽는 분께 한 번만');
