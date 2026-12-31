// 신약일독은 3회 마쳐야 1독이다(2027년 1월 1일 이후 마친 것부터, 지난 기록은 그대로).
//
// 서버 supabase/functions/platform-api/ntRoundsCore.ts, 성서교회 앱 src/utils/ntRounds.js와 같은 계산이다.
// readCount·yearCompletedRounds·lifetimeCompletedRounds는 "한 바퀴 돈 횟수" 그대로 두고(읽는 자리·메모 차수에 쓰임),
// 화면에 "N독"을 보일 때만 아직 1독이 안 된 신약 횟수를 뺀다.
//
// - ntRounds: 2027년부터 신약일독을 마친 횟수. 해나 계획이 바뀌어도 이어진다.
// - ntRoundsYear / ntRoundsYearBase: 마지막으로 마친 해와, 그해 시작 때의 ntRounds.
export const NT_ROUNDS_PER_READING = 3;

const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
const discount = rounds => rounds - Math.floor(rounds / NT_ROUNDS_PER_READING);

// 전체 독수에서 뺄 횟수
export const getNtLifetimeDiscount = user => discount(count(user?.ntRounds));

// 그해 독수에서 뺄 횟수. 지난해에 2회, 올해 1회 마쳤으면 올해 1독이다.
export const getNtYearDiscount = (user, year) => {
    if (user?.ntRoundsYear !== year) return 0;
    const rounds = count(user.ntRounds);
    return discount(rounds) - discount(Math.min(count(user.ntRoundsYearBase), rounds));
};

// 1독을 채워 가는 중일 때만 '신약 1/3'
export const getNtProgressLabel = user => {
    const pending = count(user?.ntRounds) % NT_ROUNDS_PER_READING;
    return pending > 0 ? `신약 ${pending}/${NT_ROUNDS_PER_READING}` : '';
};
