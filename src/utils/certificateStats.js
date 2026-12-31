// 읽은 기록에서 그해의 날수·기간·달마다 읽은 분량을 센다.
// 바이블114와 성서교회 앱이 같은 파일을 쓴다. 한쪽을 고치면 다른 쪽도 같이 고칠 것.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 'Thu Jan 01 2026'과 '2026-01-01' 두 모양을 모두 읽는다.
export const parseReadDate = (item) => {
    const value = typeof item === 'string' ? item : item && item.date;
    if (typeof value !== 'string') return null;
    const legacy = value.match(/([A-Z][a-z]{2}) (\d{1,2}) (\d{4})$/);
    if (legacy && MONTHS.includes(legacy[1])) {
        return { year: Number(legacy[3]), month: MONTHS.indexOf(legacy[1]) + 1, day: Number(legacy[2]) };
    }
    const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) } : null;
};

export const summarizeYear = (history, year) => {
    const months = Array(12).fill(0);
    const days = new Set();
    (Array.isArray(history) ? history : []).forEach((item) => {
        const date = parseReadDate(item);
        if (!date || date.year !== year || date.month < 1 || date.month > 12) return;
        const amount = Number(item && item.daysRead);
        months[date.month - 1] += amount > 0 ? amount : 1;
        days.add(`${year}.${String(date.month).padStart(2, '0')}.${String(date.day).padStart(2, '0')}`);
    });
    const sorted = [...days].sort();
    return {
        daysRead: sorted.length,
        period: sorted.length ? `${sorted[0]} – ${sorted[sorted.length - 1]}` : '',
        months,
    };
};
