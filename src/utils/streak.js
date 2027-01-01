// 지금도 이어지고 있는 연속일수. 저장된 streak은 읽을 때만 바뀌므로, 어제도 오늘도(한국 시간) 안 읽었으면 0으로 본다.
const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayStringKst = (now) => {
    const date = new Date(Number(now) + 9 * 60 * 60 * 1000);
    return `${WEEKDAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2, '0')} ${date.getUTCFullYear()}`;
};

export const getActiveStreak = (member, now = Date.now()) => {
    const last = member?.lastReadDate;
    if (!last || (last !== dayStringKst(now) && last !== dayStringKst(Number(now) - DAY_MS))) return 0;
    return member.streak || 0;
};
