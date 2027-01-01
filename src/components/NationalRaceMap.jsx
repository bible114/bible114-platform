import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    churchColors,
    LEADER_POSITION,
    PERSONAL_COLOR,
    racePosition,
    raceTicks,
    shortChurchName,
    TICK_SPACING,
} from '../utils/nationalRace';

export { churchColors, selectNationalRacers } from '../utils/nationalRace';

// 전국 통독 레이스: 성서교회 천로역정 레이스(dashboard/RaceMap.jsx)의 하늘·산·천국성 모습을 그대로 쓴다.
// 로그인 전 첫 화면(앞선 10명)과 로그인 뒤 전국 순위 창(앞선 15명 + 교회마다 맨 앞 한 분 + 나)이 함께 쓴다.

const MAP_LEFT = 24;
const CASTLE_WIDTH = 66;
const LABEL_TOP = 84;
const LABEL_GAP = 4;

const usePrefersReducedMotion = () => {
    const query = '(prefers-reduced-motion: reduce)';
    const [reduced, setReduced] = useState(() => (
        typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
    ));
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
        const media = window.matchMedia(query);
        const update = () => setReduced(media.matches);
        media.addEventListener?.('change', update);
        return () => media.removeEventListener?.('change', update);
    }, []);
    return reduced;
};

const NationalRaceMap = ({ racers = [], total = 0, colors: givenColors = null }) => {
    const mapRef = useRef(null);
    const labelRefs = useRef([]);
    const [width, setWidth] = useState(0);
    const [sizes, setSizes] = useState([]);
    const [started, setStarted] = useState(false);
    const reducedMotion = usePrefersReducedMotion();
    const colors = useMemo(() => givenColors || churchColors(racers), [givenColors, racers]);
    const leaderDays = racers.reduce((max, racer) => Math.max(max, racer.days), 1);

    useLayoutEffect(() => {
        const node = mapRef.current;
        if (!node) return undefined;
        const measure = () => setWidth(node.clientWidth);
        measure();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        const next = racers.map((_, index) => {
            const node = labelRefs.current[index];
            return node ? { width: node.offsetWidth, height: node.offsetHeight } : { width: 0, height: 26 };
        });
        setSizes(previous => (
            previous.length === next.length && previous.every((size, index) => (
                size.width === next[index].width && size.height === next[index].height
            )) ? previous : next
        ));
    }, [racers, width]);

    useEffect(() => {
        if (reducedMotion) {
            setStarted(true);
            return undefined;
        }
        const timer = setTimeout(() => setStarted(true), 350);
        return () => clearTimeout(timer);
    }, [reducedMotion]);

    const trackWidth = Math.max(0, width - MAP_LEFT - CASTLE_WIDTH + 20);
    const x = days => MAP_LEFT + racePosition(days, leaderDays) * trackWidth;
    // 좁은 폰에서는 눈금을 3개로 줄여 딱지가 겹치지 않게 한다.
    const ticks = raceTicks(leaderDays, Math.floor((LEADER_POSITION * trackWidth) / TICK_SPACING));
    const labelRight = Math.max(0, width - CASTLE_WIDTH - 2);
    let top = LABEL_TOP;
    const placed = racers.map((racer, index) => {
        const size = sizes[index] || { width: 0, height: 26 };
        const left = Math.max(8, Math.min(x(racer.days) - size.width / 2, labelRight - size.width));
        const place = { top, left };
        top += size.height + LABEL_GAP;
        return place;
    });
    const height = Math.max(330, top + 12);

    return (
        <div
            ref={mapRef}
            className="relative w-full overflow-hidden rounded-3xl border border-slate-100 bg-sky-texture shadow-xl"
            style={{ height }}
        >
            <div className="absolute left-3 top-3 z-30 rounded-full bg-white/95 px-3 py-1 text-[13px] font-extrabold text-slate-700 shadow-md">
                함께 달리는 중 <strong className="tabular-nums text-blue-600">{total}명</strong>
            </div>
            <div className="mountain-back" aria-hidden="true"></div>
            <div className="mountain-front" aria-hidden="true"></div>
            <div aria-hidden="true" className={`absolute top-2.5 text-2xl ${reducedMotion ? '' : 'animate-float'}`} style={{ right: 70 }}>☁️</div>
            <div aria-hidden="true" className={`absolute top-3.5 text-lg ${reducedMotion ? '' : 'animate-float'}`} style={{ left: '52%', animationDelay: '2s' }}>☁️</div>
            {width > 0 && ticks.map(day => (
                <div key={day} aria-hidden="true" className="absolute bottom-0 top-[50px] z-[3] flex -translate-x-1/2 flex-col items-center" style={{ left: x(day) }}>
                    <span className="rounded-full border-2 border-slate-400 bg-white/95 px-2 py-[3px] text-[13px] font-bold leading-none text-slate-700 tabular-nums">{day}</span>
                    <span className="w-0.5 flex-1 bg-slate-400/40"></span>
                </div>
            ))}
            <div aria-hidden="true" className="absolute right-1 top-[52%] z-[4] flex flex-col items-center">
                <span className="text-[52px] leading-none" style={{ filter: 'drop-shadow(0 0 14px #facc15)' }}>🏰</span>
                <span className="mt-1 rounded-full bg-white/90 px-2 text-[13px] font-extrabold text-slate-600">천국성</span>
            </div>
            <ol className="m-0 list-none p-0" aria-label={`전국 통독 레이스, 함께 달리는 중 ${total}명`}>
                {racers.map((racer, index) => {
                    const place = placed[index];
                    const color = colors.get(racer.churchName) || PERSONAL_COLOR;
                    const spoken = `${racer.isMe ? '나, ' : ''}${racer.rank}위 ${racer.churchName} ${racer.maskedName} ${racer.days}일`;
                    return (
                        <li
                            key={`${racer.rank}-${racer.churchName}-${racer.maskedName}-${racer.isMe ? 'me' : index}`}
                            ref={node => { labelRefs.current[index] = node; }}
                            aria-label={spoken}
                            className={`absolute left-0 flex max-w-[calc(100%-82px)] overflow-hidden rounded-[13px] font-extrabold shadow-[0_3px_7px_rgba(0,0,0,0.2)] ${racer.isMe ? 'z-[29] ring-2 ring-white outline outline-[3px] outline-offset-2 outline-yellow-400' : 'z-[25]'} ${reducedMotion ? '' : 'transition-transform duration-[2400ms] ease-[cubic-bezier(.3,.7,.3,1)]'}`}
                            style={{
                                top: place.top,
                                transform: `translateX(${started && width > 0 ? place.left : 8}px)`,
                                visibility: width > 0 ? 'visible' : 'hidden',
                            }}
                        >
                            <span aria-hidden="true" className="flex items-center break-keep py-[3px] pl-2.5 pr-[7px] text-[15px] leading-5 text-white [overflow-wrap:anywhere]" style={{ backgroundColor: color }}>
                                {shortChurchName(racer.churchName)}
                            </span>
                            <span aria-hidden="true" className="flex shrink-0 items-center whitespace-nowrap bg-white pl-2 pr-2.5 text-[15px] leading-[26px] text-slate-800">
                                {racer.isMe ? '나' : racer.maskedName}
                                <em className="ml-1.5 text-[13px] not-italic tabular-nums text-blue-700">{racer.days}일</em>
                            </span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
};

export default NationalRaceMap;
