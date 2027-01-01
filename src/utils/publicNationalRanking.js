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
