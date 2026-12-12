import React, { useEffect, useState } from 'react';
import { getActualDay } from '../../utils/helpers';

// 오늘의 길잡이: 114 순서 계획(개역개정·새번역 일년일독)에서만 쓰는 하루 설명.
// 데이터는 순번(1~365)으로 찾는다. 파일이 커서 처음 필요할 때 불러온다.
export const GUIDE_PLANS = ['1year_revised', '1year_new'];

let guideDataPromise = null;
const loadGuideData = () => {
    if (!guideDataPromise) {
        guideDataPromise = import('../../data/guide114.json').then(mod => mod.default || mod);
    }
    return guideDataPromise;
};

export const isGuidePlan = (planId) => GUIDE_PLANS.includes(planId || '1year_revised');

const pick = (guide, planId, field) => {
    const alt = planId === '1year_new' ? guide.new?.[field] : undefined;
    return alt !== undefined ? alt : guide[field];
};

const GuideCard = ({ viewingDay, currentUser }) => {
    const planId = currentUser?.planId || '1year_revised';
    const sequence = getActualDay(Number(viewingDay) || 1, currentUser?.dayOffset || 0, 365);
    const [data, setData] = useState(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        let alive = true;
        loadGuideData().then(d => { if (alive) setData(d); }).catch(() => {});
        return () => { alive = false; };
    }, []);

    // 다른 날로 넘기면 접힌 상태로 돌아간다
    useEffect(() => { setOpen(false); }, [sequence, planId]);

    const guide = data ? data[String(sequence)] : null;
    if (!guide) return null;

    const one = pick(guide, planId, 'one');
    const from = pick(guide, planId, 'B') || [];
    const why = pick(guide, planId, 'C') || [];
    const book = pick(guide, planId, 'D') || [];
    const badge = guide.kind === '전환'
        ? '새 책 시작'
        : (guide.kind === '분기첫날' ? `${(guide.qday.match(/^\d+분기/) || [''])[0]} 시작` : '');
    const whyTitle = guide.kind === '이음' ? '오늘 눈여겨볼 것' : '왜 지금 이 책인가';

    return (
        <div id="guide-card" className="mt-3 rounded-2xl border border-white/20 bg-white/10 p-3 backdrop-blur-md">
            {badge && (
                <span className="mb-1.5 inline-block rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-black text-amber-950 shadow-sm">{badge}</span>
            )}
            <p className="text-sm font-bold leading-snug text-white break-keep [overflow-wrap:anywhere]">{one}</p>
            <p className="mt-1 text-xs leading-snug text-white/80 break-keep [overflow-wrap:anywhere]">{guide.qday} · {guide.era}</p>
            <button
                type="button"
                onClick={() => setOpen(v => !v)}
                aria-expanded={open}
                className="mt-2 flex min-h-11 w-full items-center justify-between rounded-xl border border-white/30 bg-white/15 px-4 py-2 text-sm font-bold text-white hover:bg-white/25"
            >
                <span>오늘의 길잡이</span>
                <span aria-hidden="true">{open ? '▴' : '▾'}</span>
            </button>
            {open && (
                <div className="mt-2 space-y-3 rounded-xl bg-white p-4 text-sm leading-relaxed text-slate-700 break-keep [overflow-wrap:anywhere]">
                    {from.length > 0 && (
                        <section>
                            <h3 className="mb-1 text-xs font-black text-indigo-600">어디서 왔나</h3>
                            {from.map((t, i) => <p key={i}>{t}</p>)}
                        </section>
                    )}
                    {why.length > 0 && (
                        <section>
                            <h3 className="mb-1 text-xs font-black text-indigo-600">{whyTitle}</h3>
                            <ul className="space-y-1.5">
                                {why.map((t, i) => <li key={i} className="pl-3 -indent-3 before:content-['·_']">{t}</li>)}
                            </ul>
                        </section>
                    )}
                    {book.length > 0 && (
                        <section>
                            <h3 className="mb-1 text-xs font-black text-indigo-600">이 책 한 문단</h3>
                            {book.map((t, i) => <p key={i}>{t}</p>)}
                        </section>
                    )}
                </div>
            )}
        </div>
    );
};

export default GuideCard;
