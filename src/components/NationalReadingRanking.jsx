import React, { useMemo, useState } from 'react';
import { formatNationalReadingProgress } from '../utils/publicNationalRanking';
import NationalRaceMap, { selectNationalRacers } from './NationalRaceMap';

const rankStyle = rank => {
    if (rank === 1) return 'bg-[#ac7b29] text-[#191919]';
    if (rank === 2) return 'bg-[#6d7b73] text-white';
    if (rank === 3) return 'bg-[#9e6241] text-white';
    return 'bg-[#ecece6] text-[#5f675f]';
};

const NationalReadingRanking = ({ entries = [], total = 0 }) => {
    const [showAll, setShowAll] = useState(false);
    // 로그인 전에는 레이스에 앞선 열 분만 올린다.
    const racers = useMemo(() => selectNationalRacers({ entries, top: 10, withLeaders: false }), [entries]);
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const visibleEntries = showAll ? entries : entries.slice(0, 5);

    return (
        <section
            aria-labelledby="national-reading-ranking-title"
            className="w-full max-w-lg overflow-hidden rounded-lg border border-hairline bg-cream-card"
        >
            <div className="flex min-h-[56px] items-center justify-between px-4">
                <h2 id="national-reading-ranking-title" className="font-serif text-[19px] font-bold tracking-[-0.02em] text-ink">
                    {new Date(Date.now() + 9 * 3600e3).getUTCFullYear()} 전국 통독 순위
                </h2>
                {entries.length > 5 && (
                    <button type="button" onClick={() => setShowAll(value => !value)}
                        aria-expanded={showAll}
                        className="min-h-11 px-2 text-[15px] font-bold text-ink/80 underline underline-offset-2">
                        {showAll ? '접기' : `전체 ${entries.length}명 보기`}
                    </button>
                )}
            </div>
            <div className="px-3 pb-4">
                <NationalRaceMap racers={racers} total={Math.max(total, entries.length)} />
            </div>
            <ol
                className="h-[270px] snap-y snap-mandatory overflow-y-auto overscroll-contain border-t border-hairline [scrollbar-color:rgba(43,58,42,0.18)_transparent] [scrollbar-width:thin]"
                aria-label={`전국 통독 순위 ${visibleEntries.length}명`}
                tabIndex={0}
            >
                {visibleEntries.map((entry, index) => {
                    const progressText = formatNationalReadingProgress(entry);
                    return (
                        <li
                            key={index}
                            className="flex min-h-[62px] snap-start items-center gap-3 border-b border-hairline px-4 py-1.5 last:border-b-0 hover:bg-white/65"
                            aria-label={`${entry.rank}위 ${entry.churchName} ${entry.maskedName}, ${progressText}`}
                        >
                            <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-extrabold tabular-nums ${rankStyle(entry.rank)}`}
                                aria-hidden="true"
                            >
                                {entry.rank}
                            </span>
                            <div className="min-w-0 flex-1" aria-hidden="true">
                                <p className="break-keep text-[16px] text-ink [overflow-wrap:anywhere]">
                                    {entry.churchName} · <span className="whitespace-nowrap font-bold">{entry.maskedName}</span>
                                </p>
                                <p className="text-[15px] tabular-nums text-ink/75">
                                    {progressText}
                                </p>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
};

export default NationalReadingRanking;
