import assert from 'node:assert/strict';
import { buildCertificate, getCertificateRounds, isCertificateSeason, loadCertificate, mergeHistory } from '../src/utils/certificate.js';

const at = value => Date.parse(value);
assert.equal(isCertificateSeason(at('2026-12-31T23:59:59+09:00')), false);
assert.equal(isCertificateSeason(at('2027-01-01T00:00:00+09:00')), true);
assert.equal(isCertificateSeason(at('2027-01-31T23:59:59+09:00')), true);
assert.equal(isCertificateSeason(at('2027-02-01T00:00:00+09:00')), false);

// 새해 첫 접속 때 서버가 올해 독수를 0으로 바꿔도, 새해에 더 마쳐도 2026년 독수는 같다.
const user = { uid: 'a', role: 'member', name: '홍길동', churchId: 'c', churchName: '예시교회', planId: '1year_revised', readCount: 3, readingYear: 2026, yearCompletedRounds: 2, lifetimeCompletedRounds: 2 };
assert.equal(getCertificateRounds(user), 2);
assert.equal(getCertificateRounds({ ...user, readingYear: 2027, yearCompletedRounds: 0 }), 2);
assert.equal(getCertificateRounds({ ...user, readingYear: 2027, yearCompletedRounds: 1, lifetimeCompletedRounds: 3, readCount: 4 }), 2);
assert.equal(getCertificateRounds({ ...user, planId: 'nt_revised', readingYear: 2027, yearCompletedRounds: 1, lifetimeCompletedRounds: 1, readCount: 2, ntRounds: 1 }), 0);
assert.equal(getCertificateRounds({ uid: 'n', role: 'member', readCount: 1 }), 0);
assert.equal(getCertificateRounds({ ...user, role: 'guest' }), 0);
assert.equal(getCertificateRounds(null), 0);

const records = [{ date: 'Sun Aug 02 2026', day: 1 }, { date: 'Sun Aug 02 2026', day: 2 }, { date: 'Fri Jan 01 2027', day: 1 }];
const merged = mergeHistory(records, ['2026-08-02', { date: 'Wed Jul 01 2026' }]);
assert.equal(merged.length, 4);
const cert = buildCertificate(user, merged);
assert.equal(cert.daysRead, 2);
assert.equal(cert.period, '2026.07.01 – 2026.08.02');
assert.deepEqual(cert.months, [0, 0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0]);
assert.equal(cert.group, '예시교회');
assert.equal(cert.bible, '개역개정');
assert.equal(buildCertificate({ ...user, churchId: 'unaffiliated_v1', planId: 'nt_new' }, []).group, '');
assert.equal(buildCertificate({ ...user, planId: 'nt_new' }, []).bible, '새번역 신약');
assert.equal(buildCertificate({ ...user, planId: 'readable_revised' }, []).bible, '개역개정 (60일 연대순)');

// 기록은 기기마다 한 번만 읽고, 읽기에 실패하면 빈 증서를 남기지 않는다.
const store = new Map();
const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
let reads = 0;
await assert.rejects(loadCertificate(user, { storage, readHistory: async () => { throw new Error('offline'); } }));
assert.equal(store.size, 0);
const readHistory = async () => { reads += 1; return records; };
const first = await loadCertificate(user, { storage, readHistory });
assert.deepEqual(await loadCertificate({ ...user, planId: 'nt_revised' }, { storage, readHistory }), first);
assert.equal(reads, 1);

// 교회 이름을 아직 못 받은 개인 계정: 임시 이름을 찍지 않고 직접 읽으며, 못 읽으면 저장하지 않고 다시 만들게 한다.
const names = [];
const readChurchName = async id => { names.push(id); return '예시교회'; };
const personal = { ...user, accountType: 'personal', primaryOrgId: 'c' };
for (const [uid, patch] of [['p1', { churchName: '참여 공동체' }], ['p2', { churchId: null, churchName: null }], ['p6', { churchName: 'c' }]]) {
    assert.equal((await loadCertificate({ ...personal, ...patch, uid }, { storage, readHistory, readChurchName })).group, '예시교회');
}
assert.deepEqual(names, ['c', 'c', 'c']);
await loadCertificate({ ...personal, uid: 'p3' }, { storage, readHistory, readChurchName });
assert.equal((await loadCertificate({ ...personal, uid: 'p4', primaryOrgId: null, churchId: null, churchName: null }, { storage, readHistory, readChurchName })).group, '');
assert.equal(names.length, 3);
await assert.rejects(loadCertificate({ ...personal, uid: 'p5', churchName: '참여 공동체' }, { storage, readHistory, readChurchName: async () => { throw new Error('offline'); } }));
assert.equal(store.has('b114_certificate_2026_p5'), false);
console.log('✅ 완독 증서: 2027년 1월에만, 2026년 독수와 기록으로');
