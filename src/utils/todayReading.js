import { SCHEDULE_DATA, getPlanTotalDays } from '../data/schedules.js';
import { BOOKS } from './quizParsing.js';
import { formatReadingRangeForDisplay } from './readingRangeDisplay.js';

const FULL_BOOK_NAME = new Map(
    BOOKS.flatMap(book => book.aliases.map(alias => [alias, book.full])),
);

// '요일 3-5장, 요이 1장' → ['요한일서 3-5장', '요한이서 1장']
// 처음 오신 분은 약자를 모르므로 첫 화면에서는 책 이름을 다 풀어 쓴다.
export const splitReadingRange = range => (
    String(range || '')
        .split(/[,;]/)
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
            const [, book, rest] = part.match(/^(\S+)(\s.*)?$/) || [];
            const full = FULL_BOOK_NAME.get(book);
            return formatReadingRangeForDisplay(full ? `${full}${rest || ''}` : part);
        })
);

// guest는 getGuestState()의 값이다. 처음 오신 분은 114 기본 순서의 오늘 날짜 본문,
// 이미 읽던 분은 그분이 이어 읽을 본문이라 눌렀을 때 열리는 본문과 늘 같다.
export const getTodayReading = guest => {
    const planId = SCHEDULE_DATA[guest?.planId] ? guest.planId : '1year_revised';
    const day = Math.min(getPlanTotalDays(planId), Math.max(1, Number(guest?.currentDay) || 1));
    return {
        day,
        passages: splitReadingRange(SCHEDULE_DATA[planId]?.[day - 1]?.range),
        isContinuing: Boolean(guest?.lastReadDate),
    };
};
