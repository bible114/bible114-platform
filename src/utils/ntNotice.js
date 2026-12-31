// 신약일독 "3회 = 1독" 안내: 2027년에 신약일독을 읽는 분께 한 번만 보인다(12/31 목사님).
// 성서교회 앱 src/utils/ntNotice.js와 같은 규칙이다.
import { getCalendarYearKst } from './annualReading.js';

const NOTICE_YEAR = 2027;
const noticeKey = uid => `b114_nt_three_rounds_notice_${NOTICE_YEAR}_${uid}`;

export const shouldShowNtNotice = (user, now = Date.now(), storage = globalThis.localStorage) => {
    if (!user?.uid || !String(user.planId || '').startsWith('nt_')) return false;
    if (getCalendarYearKst(now) !== NOTICE_YEAR) return false;
    try {
        return !storage.getItem(noticeKey(user.uid));
    } catch {
        return true;
    }
};

export const markNtNoticeSeen = (user, storage = globalThis.localStorage) => {
    try {
        storage.setItem(noticeKey(user.uid), '1');
    } catch { /* 저장이 막힌 기기에서는 다음에 다시 보인다 */ }
};
