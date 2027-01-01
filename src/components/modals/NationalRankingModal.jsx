import React, { useEffect, useState } from 'react';
import Icon from '../Icon';
import { formatNationalReadingProgress } from '../../utils/publicNationalRanking';

const rankColor = rank => (
    rank === 1 ? 'bg-yellow-100 text-yellow-700'
        : rank === 2 ? 'bg-slate-200 text-slate-700'
            : rank === 3 ? 'bg-orange-100 text-orange-700'
                : 'bg-white text-slate-500'
);

const updatedTime = value => new Date(value).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

const NationalRankingModal = ({ show, onClose, uid }) => {
    const [ranking, setRanking] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!show) return undefined;
        let cancelled = false;
        setFailed(false);
        import('../../utils/capacityApi.js')
            .then(({ getNationalRanking }) => getNationalRanking({ expectedUid: uid, timeoutMs: 30_000 }))
            .then(result => { if (!cancelled) setRanking(result); })
            .catch(error => {
                console.error('전국 순위 불러오기 실패:', error);
                if (!cancelled) setFailed(true);
            });
        return () => { cancelled = true; };
    }, [show, uid]);

    if (!show) return null;
    const message = failed ? '순위를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'
        : !ranking ? '순위를 불러오는 중입니다.'
            : ranking.entries.length === 0 ? '아직 올해 기록이 없습니다.' : '';

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="national-ranking-title" className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white p-5 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                        <h2 id="national-ranking-title" className="text-xl font-black text-slate-800">🏆 {ranking ? `${ranking.year} ` : ''}전국 통독 순위</h2>
                        {ranking && !failed && <p className="mt-1 text-sm text-slate-500">1월 1일부터 읽은 날 · {updatedTime(ranking.updatedAt)} 기준</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="전국 통독 순위 닫기" className="flex min-h-11 min-w-11 items-center justify-center text-slate-500"><Icon name="close" /></button>
                </div>
                {message ? <p role="status" className="py-12 text-center text-base text-slate-500">{message}</p> : (
                    <ol className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
                        {ranking.entries.map((entry, index) => (
                            <li key={index} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black tabular-nums ${rankColor(entry.rank)}`}>{entry.rank}</span>
                                <span className="min-w-0 flex-1 truncate text-base text-slate-700">{entry.churchName} <strong>{entry.maskedName}</strong></span>
                                <span className="shrink-0 text-base font-black tabular-nums text-blue-700">{formatNationalReadingProgress(entry)}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </section>
        </div>
    );
};

export default NationalRankingModal;
