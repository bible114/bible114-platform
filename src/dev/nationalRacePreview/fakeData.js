// 가짜 전국 순위 자료. 주소 ?lead=1등날수&churches=교회수 로 바꾼다. 실제 회원 자료는 쓰지 않는다.
const params = new URLSearchParams(window.location.search);
const lead = Number(params.get('lead') || 18);
const churchCount = Number(params.get('churches') || 3);
const meRank = params.get('me') || 'out';

const FAMILY = '김이박최정강조윤장임한오서신권황안송류홍';
const GIVEN = '희영수진호민숙경은현우준미정아';
const NAMES = ['성서교회', '안디옥교회', '서울중앙새예루살렘순복음교회', '베다니교회', '빌립보교회', '갈릴리교회', '에베소교회', '데살로니가교회', '벧엘교회', '가나교회', '두란노교회', '현산교회'];
const churchName = index => NAMES[index] || `예시${index + 1}교회`;

let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = text => text[Math.floor(random() * text.length)];

const rows = [];
for (let c = 0; c < churchCount; c += 1) {
    const size = Math.max(1, Math.round(30 / (c + 1)));
    const top = Math.max(1, Math.round(lead * (1 - c / (churchCount + 2))));
    for (let k = 0; k < size; k += 1) {
        rows.push({ churchName: churchName(c), maskedName: `${pick(FAMILY)}＊${pick(GIVEN)}`, days: Math.max(1, Math.round(top * (1 - k / size) ** 1.6)) });
    }
}
for (let k = 0; k < 12; k += 1) {
    rows.push({ churchName: '개인회원', maskedName: `${pick(FAMILY)}＊${pick(GIVEN)}`, days: Math.max(1, Math.round(lead * 0.7 * (1 - k / 12) ** 2)) });
}
rows[0].days = lead;
rows.sort((a, b) => b.days - a.days || a.churchName.localeCompare(b.churchName, 'ko'));
const ranked = rows.map((row, index) => ({ ...row, rank: 0, index }));
ranked.forEach((row, index) => { row.rank = index && ranked[index - 1].days === row.days ? ranked[index - 1].rank : index + 1; });
const clean = ({ rank, churchName: name, maskedName, days }) => ({ rank, churchName: name, maskedName, days });

export const entries = ranked.slice(0, 50).map(clean);
const seen = new Set(entries.map(entry => entry.churchName));
export const leaders = ranked.slice(50).filter(row => (seen.has(row.churchName) ? false : (seen.add(row.churchName), true))).map(clean);
export const total = ranked.length;
const meRow = meRank === 'in' ? ranked[Math.min(6, ranked.length - 1)] : ranked.at(-1);
export const me = clean(meRow);
