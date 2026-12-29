import React from 'react';
import { eras, visit } from '../data/guide114_meta.json';
import { getGuestState } from '../utils/guestStorage';
import { getTodayReading } from '../utils/todayReading';

// 문단: 좌우정렬 + 글자 단위 줄바꿈. 숫자가 갈라지거나 끝 한 글자만 떨어지지 않게 묶는다.
const Paragraph = ({ children, className = '' }) => {
    const text = String(children);
    const tailAt = text.length - (text.match(/[가-힣A-Za-z0-9]\s?[가-힣A-Za-z0-9][^가-힣A-Za-z0-9]*$/)?.[0].length || 0);
    const head = text.slice(0, tailAt).split(/(\d+[가-힣]?)/);
    return (
        <p className={`text-justify [line-break:strict] [word-break:break-all] ${className}`}>
            {head.map((part, index) => (
                index % 2 ? <span key={index} className="whitespace-nowrap">{part}</span> : part
            ))}
            <span className="whitespace-nowrap">{text.slice(tailAt)}</span>
        </p>
    );
};

// 카드 전체가 단추 하나다. 안의 글은 미리보기일 뿐 따로 눌리는 것이 없다.
export const TodayReadingCard = ({ onOpen, disabled }) => {
    const { day, passages, isContinuing } = getTodayReading(getGuestState());
    const today = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
    return (
        <button
            type="button"
            data-testid="today-reading-card"
            onClick={onOpen}
            disabled={disabled}
            className="group relative block w-full rounded-lg border border-hairline bg-cream-card px-6 pb-6 pt-9 text-left shadow-[0_30px_60px_-34px_rgba(43,58,42,0.45)] transition-colors hover:border-ink/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink disabled:opacity-60 lg:px-10 lg:pb-9 lg:pt-14"
        >
            <span aria-hidden="true" className="absolute -top-px right-6 h-12 w-7 bg-accent [clip-path:polygon(0_0,100%_0,100%_100%,50%_78%,0_100%)] lg:right-10 lg:h-16 lg:w-9" />
            <span className="block pr-12 text-[17px] font-bold text-ink lg:text-[19px]">
                {isContinuing ? '이어서 읽을 말씀' : '오늘 읽을 말씀'}
            </span>
            <span className="mt-1 block pr-12 text-[16px] tabular-nums text-ink/75 lg:text-[17px]">
                {today}, {day}일째
            </span>
            <span className="mt-5 block font-serif text-[27px] font-semibold leading-[1.4] text-ink lg:mt-8 lg:text-[36px]">
                {passages.map(passage => <span key={passage} className="block break-keep">{passage}</span>)}
            </span>
            <span className="mt-6 block border-t border-hairline pt-4 text-[15px] leading-relaxed text-ink/75 lg:mt-10 lg:text-[16px]">
                소리로 듣기 · 글씨 크게 · 읽기 완료 기록
            </span>
            <span className="mt-2 block text-[17px] font-bold text-ink underline decoration-accent decoration-2 underline-offset-[6px]">
                로그인 없이 읽어 보기
            </span>
        </button>
    );
};

const STEPS = [
    ['오늘 본문을 열어요', '읽을 곳을 찾을 필요 없이 그날 분량이 바로 나와요.'],
    ['읽거나 들어요', '글씨 크기와 읽어주는 속도를 맞출 수 있어요.'],
    ['읽기 완료를 눌러요', '어디까지 읽었는지 기록되고 다음 분량으로 넘어가요.'],
];

export const HowToReadSection = () => (
    <section aria-labelledby="how-to-read-title" className="mx-auto max-w-[1180px] px-5 py-14 lg:px-10 lg:py-24">
        <h2 id="how-to-read-title" className="font-serif text-[28px] font-semibold leading-snug lg:text-[40px]">이렇게 읽어요</h2>
        <ol className="mt-6 lg:mt-10 lg:grid lg:grid-cols-3 lg:gap-10">
            {STEPS.map(([title, body], index) => (
                <li key={title} className="grid grid-cols-[40px_1fr] border-t border-hairline py-5 lg:block lg:border-ink/40 lg:pt-6">
                    <span aria-hidden="true" className="font-serif text-[30px] font-semibold leading-none text-accent lg:text-[40px]">{index + 1}</span>
                    <div className="lg:mt-5">
                        <h3 className="text-[19px] font-bold leading-snug lg:text-[22px]">{title}</h3>
                        <p className="mt-1.5 break-keep text-[16px] leading-relaxed text-ink/80 [text-wrap:pretty] lg:text-[17px]">{body}</p>
                    </div>
                </li>
            ))}
        </ol>
    </section>
);

const QUARTERS = [1, 2, 3, 4];
const eraNames = quarter => (visit[quarter] || []).map(index => eras[index]).join(', ');

// 본문 화면 길잡이(GuideFigures의 BandFig)와 같은 자료(guide114_meta.json)를 쓴다.
const QuarterChart = () => (
    <div
        role="img"
        aria-label={`분기마다 만나는 성경의 시대. ${QUARTERS.map(quarter => `${quarter}분기: ${eraNames(quarter)}`).join('. ')}.`}
        className="text-[13px] lg:text-[16px]"
    >
        <div className="grid grid-cols-[38px_repeat(8,minmax(0,1fr))] pb-2 lg:grid-cols-[60px_repeat(8,minmax(0,1fr))]">
            <span />
            {eras.map(era => <span key={era} className="whitespace-nowrap text-center font-semibold tracking-[-0.04em] text-cream/90">{era}</span>)}
        </div>
        {QUARTERS.map(quarter => (
            <div key={quarter} className="relative grid h-11 grid-cols-[38px_repeat(8,minmax(0,1fr))] items-center lg:h-16 lg:grid-cols-[60px_repeat(8,minmax(0,1fr))]">
                <span className="whitespace-nowrap font-semibold tracking-[-0.04em] text-cream/90">{quarter}분기</span>
                <span className="absolute left-[44px] right-0 top-1/2 h-px bg-cream/25 lg:left-[68px]" />
                {eras.map((era, index) => (
                    <span key={era} className="relative flex justify-center">
                        {(visit[quarter] || []).includes(index)
                            ? <span className="h-4 w-4 rounded-full bg-[#e6a75f] lg:h-6 lg:w-6" />
                            : <span className="h-2 w-2 rounded-full border border-cream/50 bg-ink lg:h-2.5 lg:w-2.5" />}
                    </span>
                ))}
            </div>
        ))}
    </div>
);

export const FourTimesSection = () => (
    <section aria-labelledby="four-times-title" className="bg-ink text-cream">
        <div className="mx-auto max-w-[1180px] px-5 py-14 lg:grid lg:grid-cols-[1fr_1.15fr] lg:items-center lg:gap-16 lg:px-10 lg:py-24">
            <div>
                <h2 id="four-times-title" className="font-serif text-[28px] font-semibold leading-[1.35] lg:text-[40px]">
                    <span className="block">1년에 한 번 읽고,</span>
                    <span className="block">네 번 읽는 효과</span>
                </h2>
                <Paragraph className="mt-5 text-[17px] leading-[1.75] text-cream/90 lg:text-[18px]">
                    성경의 여러 시대를 3개월마다 다시 만나도록 순서를 짰어요. 밀려도 다음 분기에 다시 시작할 수 있어요. 114는 1년에 1번 읽고 4번 읽는 효과를 낸다는 뜻이에요.
                </Paragraph>
                <p className="mt-5 break-keep text-[15px] leading-relaxed text-cream/80 lg:text-[16px]">
                    읽기표를 만든 이: 조병수 <span className="whitespace-nowrap">(합동신학대학원대학교 명예교수)</span>
                </p>
            </div>
            <div className="mt-10 lg:mt-0"><QuarterChart /></div>
        </div>
    </section>
);
