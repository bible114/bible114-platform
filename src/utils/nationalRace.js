// 전국 통독 레이스 계산(그림 없이). NationalRaceMap.jsx와 시험이 함께 쓴다.
import { PERSONAL_MEMBER_NAME } from './publicNationalRanking.js';

export const NATIONAL_RACE_LABEL_LIMIT = 30;
export const YEAR_DAYS = 365;
export const LEADER_POSITION = 0.75; // 1등은 지도 너비의 75%쯤
export const PERSONAL_COLOR = '#64748b';
const PALETTE = ['#E5393B', '#1E88E5', '#8E24AA', '#2E7D32', '#C2185B', '#3F51B5', '#B45309', '#00796B', '#6D4C41', '#5C6BC0', '#AD1457', '#37474F'];
const TICK_STEPS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 60, 100];
export const TICK_SPACING = 48; // 눈금 딱지가 겹치지 않는 가장 좁은 간격(px)

const luminance = ([r, g, b]) => {
    const channel = value => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const hslToRgb = (h, s, l) => {
    const a = s * Math.min(l, 1 - l);
    const f = n => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
};
// 12곳이 넘으면 색을 돌려 쓰지 않고 새로 만든다. 흰 글자가 잘 읽히도록(4.5:1) 어둡게 맞춘다.
const generatedColor = index => {
    const hue = Math.round((index * 137.508 + 20) % 360);
    for (let light = 0.42; light > 0.15; light -= 0.02) {
        const rgb = hslToRgb(hue, 0.62, light);
        if (1.05 / (luminance(rgb) + 0.05) >= 4.5) return `rgb(${rgb.join(',')})`;
    }
    return '#334155';
};

/** 교회마다 다른 색. 앞선 순서대로 정해, 지도와 목록이 같은 색을 쓴다. */
export const churchColors = entries => {
    const colors = new Map();
    for (const { churchName } of entries) {
        if (colors.has(churchName)) continue;
        if (churchName === PERSONAL_MEMBER_NAME) {
            colors.set(churchName, PERSONAL_COLOR);
            continue;
        }
        const index = [...colors.keys()].filter(name => name !== PERSONAL_MEMBER_NAME).length;
        colors.set(churchName, index < PALETTE.length ? PALETTE[index] : generatedColor(index));
    }
    return colors;
};

export const shortChurchName = churchName => (
    churchName === PERSONAL_MEMBER_NAME ? '개인' : (churchName.replace(/\s*교회$/, '') || churchName)
);

const sameEntry = (left, right) => Boolean(left && right)
    && left.rank === right.rank && left.days === right.days
    && left.churchName === right.churchName && left.maskedName === right.maskedName;

/**
 * 지도에 올릴 분들. 앞선 top명 + (withLeaders면) 교회마다 맨 앞 한 분 + 나. 모두 30명까지(나는 늘 포함).
 * 앞선 순서대로, 같은 날수면 내가 먼저.
 */
export const selectNationalRacers = ({ entries = [], leaders = [], me = null, top = 15, withLeaders = true }) => {
    const all = [...entries, ...leaders];
    const seen = new Set();
    let meFound = false;
    const picked = [];
    all.forEach((entry, index) => {
        const first = !seen.has(entry.churchName);
        seen.add(entry.churchName);
        const isMe = !meFound && sameEntry(entry, me);
        if (isMe) meFound = true;
        if (index < top || (withLeaders && first) || isMe) picked.push({ ...entry, isMe });
    });
    if (me && !meFound) picked.push({ ...me, isMe: true });
    picked.sort((left, right) => left.rank - right.rank || right.days - left.days || Number(right.isMe) - Number(left.isMe));
    if (picked.length <= NATIONAL_RACE_LABEL_LIMIT) return picked;
    const mine = picked.find(racer => racer.isMe);
    const others = picked.filter(racer => !racer.isMe).slice(0, NATIONAL_RACE_LABEL_LIMIT - (mine ? 1 : 0));
    return mine ? [...others, mine].sort((left, right) => left.rank - right.rank || Number(right.isMe) - Number(left.isMe)) : others;
};

/** 0~1 사이 자리. 1등이 75%쯤, 365일이 천국성(1). 1등이 274일을 넘으면 그대로 365일 눈금. */
export const racePosition = (days, leaderDays) => {
    const anchor = Math.max(1, Math.min(leaderDays, YEAR_DAYS * LEADER_POSITION));
    const day = Math.max(0, Math.min(days, YEAR_DAYS));
    if (day <= anchor) return (LEADER_POSITION * day) / anchor;
    return LEADER_POSITION + ((1 - LEADER_POSITION) * (day - anchor)) / (YEAR_DAYS - anchor);
};

/** 반듯한 눈금 3~4개. 1등까지(그 너머는 천국성까지 줄여 그리므로 눈금을 두지 않는다), 365일은 넘지 않는다. */
export const raceTicks = (leaderDays, maxCount = 4) => {
    const limit = Math.min(YEAR_DAYS - 1, Math.max(1, leaderDays));
    const most = Math.max(3, Math.min(4, maxCount));
    const step = TICK_STEPS.find(value => Math.floor(limit / value) <= most)
        || Math.ceil(limit / 4 / 100) * 100;
    return Array.from({ length: Math.floor(limit / step) }, (_, index) => (index + 1) * step);
};
