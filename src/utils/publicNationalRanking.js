// 전국 통독 순위: 올해 1월 1일부터 읽은 날만으로 매긴다. 서버 nationalRankingCore.ts가 만들고 화면은 확인해서 보여 준다.
import { getCalendarYearKst } from './annualReading.js';

export const PUBLIC_NATIONAL_RANKING_LIMIT = 50;
export const PUBLIC_NATIONAL_RANKING_SCHEMA_VERSION = 3;
export const PUBLIC_NATIONAL_RANKING_STATUS = 'published_masked_year_v3';

const safePositiveInteger = value => (
    Number.isSafeInteger(value) && value >= 1 ? value : null
);

const exactKeys = (value, keys) => (
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && Object.keys(value).sort().join('\0') === [...keys].sort().join('\0')
);

// 이름 뒤에 붙은 읽음 표시(✓), 동명이인 숫자, 별표, 공백은 이름이 아니므로 뺀다.
const withoutTrailingMarks = value => (
    String(value || '').normalize('NFC').replace(/\s+/g, '').replace(/[^\p{L}\p{M}]+$/u, '')
);

export const maskName = value => {
    if (!String(value || '').trim()) return '';
    const characters = Array.from(withoutTrailingMarks(value));
    if (characters.length <= 1) return '＊';
    if (characters.length === 2) return `${characters[0]}＊`;
    return `${characters[0]}＊${characters.at(-1)}`;
};

// 이미 가려져 들어온 이름은 원래 끝 글자를 알 수 없으므로 표시 문자만 떼어 '이＊'로 둔다.
export const cleanMaskedName = value => {
    const characters = Array.from(String(value || '').trim());
    return characters.length === 3 && characters[1] === '＊' && !withoutTrailingMarks(characters[2])
        ? `${characters[0]}＊`
        : characters.join('');
};

export const isMaskedName = value => {
    const characters = Array.from(String(value || ''));
    return (
        (characters.length === 1 && characters[0] === '＊')
        || (characters.length === 2 && characters[1] === '＊')
        || (characters.length === 3 && characters[1] === '＊')
    );
};

// 365일을 채우면 1독
export const formatNationalReadingProgress = ({ days } = {}) => {
    if (!safePositiveInteger(days)) return '';
    const rounds = Math.floor(days / 365);
    return rounds > 0 ? `${rounds}독 · ${days}일` : `${days}일`;
};

export const normalizePublicNationalRanking = value => {
    if (!Array.isArray(value) || value.length > PUBLIC_NATIONAL_RANKING_LIMIT) return [];

    const normalized = [];
    for (const [index, entry] of value.entries()) {
        if (!exactKeys(entry, ['rank', 'churchName', 'maskedName', 'days'])) return [];
        const rank = safePositiveInteger(entry.rank);
        const days = safePositiveInteger(entry.days);
        const churchName = typeof entry.churchName === 'string' ? entry.churchName.trim() : '';
        const maskedName = typeof entry.maskedName === 'string' ? cleanMaskedName(entry.maskedName) : '';
        const previous = normalized[index - 1];
        // 읽은 날 수가 같으면 같은 순위, 적으면 그 자리 번호가 순위다.
        const expectedRank = previous?.days === days ? previous.rank : index + 1;
        if (!days || rank !== expectedRank || (previous && previous.days < days)
            || !churchName || !isMaskedName(maskedName)) return [];
        normalized.push({ rank, churchName, maskedName, days });
    }
    return normalized;
};

// 지난해에 만든 순위는 새해에 보여 주지 않는다.
export const normalizePublicNationalRankingSnapshot = (value, year = getCalendarYearKst()) => {
    if (
        !value
        || value.national_ranking_schema_version !== PUBLIC_NATIONAL_RANKING_SCHEMA_VERSION
        || value.national_ranking_publication_status !== PUBLIC_NATIONAL_RANKING_STATUS
        || value.national_ranking_year !== year
    ) {
        return [];
    }
    return normalizePublicNationalRanking(value.national_ranking);
};

// 전국 레이스 재료: 50위 밖 교회마다 맨 앞 한 분(leaders), 로그인한 본인(me), 1일 이상 읽은 전체 인원(total).
export const PERSONAL_MEMBER_NAME = '개인회원';
export const NATIONAL_RACE_LEADER_LIMIT = 300;

const normalizeRaceEntry = entry => {
    if (!exactKeys(entry, ['rank', 'churchName', 'maskedName', 'days'])) return null;
    const rank = safePositiveInteger(entry.rank);
    const days = safePositiveInteger(entry.days);
    const churchName = typeof entry.churchName === 'string' ? entry.churchName.trim() : '';
    const maskedName = typeof entry.maskedName === 'string' ? cleanMaskedName(entry.maskedName) : '';
    if (!rank || !days || !churchName || churchName.length > 120 || !isMaskedName(maskedName)) return null;
    return { rank, churchName, maskedName, days };
};

// 50위 밖 선두들: 등수는 50보다 크고, 앞선 순서대로여야 한다. 하나라도 이상하면 모두 버린다.
export const normalizeNationalRaceLeaders = value => {
    if (!Array.isArray(value) || value.length > NATIONAL_RACE_LEADER_LIMIT) return [];
    const normalized = [];
    for (const entry of value) {
        const row = normalizeRaceEntry(entry);
        const previous = normalized.at(-1);
        if (!row || row.rank <= PUBLIC_NATIONAL_RANKING_LIMIT
            || (previous && (previous.days < row.days || previous.rank > row.rank))) return [];
        normalized.push(row);
    }
    return normalized;
};

export const normalizeNationalRaceMe = value => (value === null ? null : normalizeRaceEntry(value));

export const normalizeNationalRaceTotal = (value, entries = []) => (
    Number.isSafeInteger(value) && value >= entries.length ? value : entries.length
);

// 로그인 전 첫 화면: 공개 문서에 함께 저장된 전체 인원
export const normalizePublicNationalRaceTotal = (value, year = getCalendarYearKst()) => (
    normalizeNationalRaceTotal(
        value?.national_ranking_total,
        normalizePublicNationalRankingSnapshot(value, year),
    )
);
