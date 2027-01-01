import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import NationalRaceMap, { churchColors, selectNationalRacers } from '../NationalRaceMap';
import { formatNationalReadingProgress } from '../../utils/publicNationalRanking';

const updatedTime = value => new Date(value).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

const isSame = (left, right) => Boolean(left && right)
    && left.rank === right.rank && left.days === right.days
    && left.churchName === right.churchName && left.maskedName === right.maskedName;

const RankingRow = ({ entry, color, isMe }) => {
    const progressText = formatNationalReadingProgress(entry);
    return (
        <li
            className={`flex min-h-[54px] items-center gap-3 border-b border-slate-200 px-2.5 py-1.5 ${isMe ? 'bg-yellow-100' : ''}`}
            aria-label={`${isMe ? '나, ' : ''}${entry.rank}위 ${entry.churchName} ${entry.maskedName}, ${progressText}`}
        >
            <span aria-hidden="true" className="w-8 shrink-0 text-[18px] font-black tabular-nums text-slate-800">{entry.rank}</span>
            <span aria-hidden="true" className="min-w-0 flex-1 text-base font-extrabold text-slate-800">
                <span className="mr-2 inline-block break-keep rounded-full px-2.5 py-[3px] text-[13px] font-extrabold leading-[18px] text-white [overflow-wrap:anywhere]" style={{ backgroundColor: color }}>
                    {entry.churchName}
                </span>
                {isMe ? '나' : entry.maskedName}
            </span>
            <span aria-hidden="true" className="shrink-0 text-right text-base font-black tabular-nums text-blue-700">{progressText}</span>
        </li>
    );
};

const NationalRankingModal = ({ show, onClose, uid }) => {
    const [ranking, setRanking] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!show) return undefined;
        let cancelled = false;
        setFailed(false);
        import('../../utils/capacityApi.js')
            .then(({ getNationalRanking }) => getNationalRanking({ expectedUid: uid, timeoutMs: 30_000, race: true }))
            .then(result => { if (!cancelled) setRanking(result); })
            .catch(error => {
                console.error('전국 순위 불러오기 실패:', error);
                if (!cancelled) setFailed(true);
            });
        return () => { cancelled = true; };
    }, [show, uid]);

    const view = useMemo(() => {
        if (!ranking) return null;
        const { entries, leaders = [], me = null } = ranking;
        const colors = churchColors([...entries, ...leaders, ...(me ? [me] : [])]);
        const racers = selectNationalRacers({ entries, leaders, me, top: 15, withLeaders: true });
        const meIndex = me ? entries.findIndex(entry => isSame(entry, me)) : -1;
        return { colors, racers, meIndex };
    }, [ranking]);

    if (!show) return null;
    const message = failed ? '순위를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'
        : !ranking ? '순위를 불러오는 중입니다.'
            : ranking.entries.length === 0 ? '아직 올해 기록이 없습니다.' : '';

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-2 sm:p-4" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="national-ranking-title" className="flex max-h-[92vh] w-full max-w-[480px] flex-col rounded-2xl bg-slate-50 p-3 shadow-2xl sm:p-5">
                <div className="flex items-start justify-between gap-3 pb-3">
                    <div>
                        <h2 id="national-ranking-title" className="text-xl font-black text-slate-800"><span aria-hidden="true">🏃 </span>{ranking ? `${ranking.year} ` : ''}전국 통독 레이스</h2>
                        {ranking && !failed && <p className="mt-1 text-sm text-slate-500">1월 1일부터 읽은 날 · {updatedTime(ranking.updatedAt)} 기준</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="전국 통독 순위 닫기" className="flex min-h-11 min-w-11 items-center justify-center text-slate-500"><Icon name="close" /></button>
                </div>
                {message ? <p role="status" className="py-12 text-center text-base text-slate-500">{message}</p> : (
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                        <NationalRaceMap racers={view.racers} total={ranking.total} colors={view.colors} />
                        <h3 className="mb-1 mt-6 text-xl font-black text-slate-800">전국 순위</h3>
                        <ol aria-label={`전국 통독 순위 ${ranking.entries.length}명`}>
                            {ranking.entries.map((entry, index) => (
                                <RankingRow
                                    key={index}
                                    entry={entry}
                                    color={view.colors.get(entry.churchName)}
                                    isMe={index === view.meIndex}
                                />
                            ))}
                            {ranking.me && view.meIndex === -1 && (
                                <>
                                    <li aria-hidden="true" className="py-1 text-center text-lg font-black leading-none text-slate-400">⋮</li>
                                    <RankingRow entry={ranking.me} color={view.colors.get(ranking.me.churchName)} isMe />
                                </>
                            )}
                        </ol>
                    </div>
                )}
            </section>
        </div>
    );
};

export default NationalRankingModal;
