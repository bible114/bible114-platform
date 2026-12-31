// 2026년 완독 증서: 2027년 1월 한 달 동안, 2026년에 1독 이상 하신 분께 보인다.
import { UNAFFILIATED_CHURCH_ID } from '../data/constants.js';
import { BIBLE_VERSIONS } from '../data/bible_options.js';
import { getCalendarYearKst } from './annualReading.js';
import { parseReadDate, summarizeYear } from './certificateStats.js';

export const CERTIFICATE_YEAR = 2026;

// 디자인 시스템의 '114' 표시(크림 바탕에 먹색 네모)
const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#2b3a2a"/><text x="16" y="21" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="13" fill="#fbf7ee">114</text></svg>')}`;

export const CERTIFICATE_THEME = {
    paper: '#fbf7ee', ink: '#2b3a2a', accent: '#b8702a', band: '#fbf7ee', muted: '#5f6b5c', line: '#ddd8ca',
    issuer: '성경통독 114', message: '말씀과 함께 걸어온 한 해를 축하드려요', logo: LOGO,
};

export const isCertificateSeason = (now = Date.now()) => (
    getCalendarYearKst(now) === CERTIFICATE_YEAR + 1
    && new Date(Number(now) + 9 * 60 * 60 * 1000).getUTCMonth() === 0
);

const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

// 전체 독수에서 2027년에 마친 횟수를 뺀다. 새해 첫 접속 때 올해 독수는 0이 되지만 전체 독수는 남는다.
// 신약일독 3회 = 1독은 2027년에 마친 것부터라 2026년 독수에는 적용하지 않는다.
export const getCertificateRounds = (user) => {
    if (!user || user.role === 'guest') return 0;
    const lifetime = Math.max(
        count(user.lifetimeCompletedRounds), count(user.yearCompletedRounds), count(user.readCount) - 1,
    );
    const after = Number(user.readingYear) > CERTIFICATE_YEAR ? count(user.yearCompletedRounds) : 0;
    return Math.max(0, lifetime - after);
};

const bibleLabel = (planId) => {
    const [type, version] = String(planId || '1year_revised').split('_');
    const found = (BIBLE_VERSIONS[type] || []).find(item => item.id === version);
    if (!found) return '';
    if (version === 'sequential') return '개역개정 (창세기부터 순서대로)';
    const name = found.name.replace(/ 114$/, '');
    if (type === 'nt') return `${name} 신약`;
    return type === 'readable' ? `${name} (60일 연대순)` : name;
};

export const buildCertificate = (user, history) => {
    const hasChurch = user.churchName && user.churchId !== UNAFFILIATED_CHURCH_ID;
    return {
        year: CERTIFICATE_YEAR,
        name: String(user.name || '').trim(),
        group: hasChurch ? user.churchName : '',
        rounds: getCertificateRounds(user),
        bible: bibleLabel(user.planId),
        ...summarizeYear(history, CERTIFICATE_YEAR),
    };
};

const dateKey = (item) => {
    const date = parseReadDate(item);
    return date && `${date.year}-${date.month}-${date.day}`;
};

// 새 기록(history)에 없는 날짜만 예전 기록(readHistory)에서 보탠다.
export const mergeHistory = (records, legacy) => {
    const known = new Set(records.map(dateKey));
    return [...records, ...(Array.isArray(legacy) ? legacy : []).filter(item => !known.has(dateKey(item)))];
};

const fetchHistory = async (uid) => {
    const { db } = await import('./firebase.js');
    const snapshot = await db.collection('users').doc(uid).collection('history').get();
    return snapshot.docs.map(doc => doc.data());
};

// 처음 만든 증서를 이 기기에 남긴다. 기록을 다시 읽지 않고, 1월에 계획을 바꿔도 지난해 증서는 그대로다.
export const loadCertificate = async (user, { storage = globalThis.localStorage, readHistory = fetchHistory } = {}) => {
    const key = `b114_certificate_${CERTIFICATE_YEAR}_${user.uid}`;
    try {
        const saved = JSON.parse(storage.getItem(key));
        if (saved && saved.rounds === getCertificateRounds(user)) return saved;
    } catch { /* 저장된 것이 없거나 읽을 수 없으면 새로 만든다 */ }
    const cert = buildCertificate(user, mergeHistory(await readHistory(user.uid), user.readHistory));
    try { storage.setItem(key, JSON.stringify(cert)); } catch { /* 저장이 막혀도 증서는 보인다 */ }
    return cert;
};
