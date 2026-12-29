import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getActualDay } from '../../utils/helpers';
import { BandFig, BandVert, FourTable, KnotFig, KnotVert, eraCol } from './guide/GuideFigures';
import './guide/guide114.css';

// 오늘의 길잡이: 114 순서 계획(개역개정·새번역 일년일독)에서만 쓰는 하루 설명.
// 모양: 승인 시안 J~N(2026-12-18 목사님 "이대로 넣기") — 본문 바로 위 고정 높이 상자, 안에서만 움직임, 직접 그린 바.
// 데이터는 순번(1~365)으로 찾는다. 파일이 커서 처음 필요할 때 불러온다.
export const GUIDE_PLANS = ['1year_revised', '1year_new'];

let guideDataPromise = null;
const loadGuideData = () => {
    if (!guideDataPromise) {
        guideDataPromise = Promise.all([
            import('../../data/guide114.json').then(mod => mod.default || mod),
            import('../../data/guide114_meta.json').then(mod => mod.default || mod),
        ]).then(([text, meta]) => ({ text, meta }));
    }
    return guideDataPromise;
};

// 글꼴(세리프 제목 + 고딕 본문)은 길잡이가 처음 보일 때 한 번만 불러온다.
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700;800&family=Noto+Serif+KR:wght@700&display=swap';
const loadFonts = () => {
    if (typeof document === 'undefined' || document.getElementById('g114-fonts')) return;
    const link = document.createElement('link');
    link.id = 'g114-fonts';
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
};

export const isGuidePlan = (planId) => GUIDE_PLANS.includes(planId || '1year_revised');

const pick = (guide, planId, field) => {
    const alt = planId === '1year_new' ? guide.new?.[field] : undefined;
    return alt !== undefined ? alt : guide[field];
};

/* ---------- 글 다듬기: 둥근 따옴표 + 줄바꿈 묶음(장절 숫자, 문단 끝 두 글자) — 시안 만들기.py glue() ---------- */
const PURE = /[가-힣A-Za-z0-9]/;
const NUM = /\d+(?::\d+)?(?:[-–]\d+(?::\d+)?)?/g;

const curly = (t) => {
    let dq = true, sq = true, out = '';
    for (const ch of t) {
        if (ch === '"') { out += dq ? '“' : '”'; dq = !dq; }
        else if (ch === "'") { out += sq ? '‘' : '’'; sq = !sq; }
        else out += ch;
    }
    return out;
};

const glue = (raw) => {
    const t = curly(String(raw || '')).replace(/ …/g, ' …');
    const pure = [];
    for (let i = 0; i < t.length; i += 1) if (PURE.test(t[i])) pure.push(i);
    let cut = pure.length >= 2 ? pure[pure.length - 2] : 0;
    for (const m of t.matchAll(NUM)) {
        const a = m.index, b = m.index + m[0].length;
        if (a < cut && cut < b) cut = a;
    }
    while (cut > 0 && !PURE.test(t[cut - 1]) && t[cut - 1] !== ' ' && t[cut - 1] !== ' ') cut -= 1;
    const head = t.slice(0, cut), tail = t.slice(cut);
    const out = [];
    let last = 0, n = 0;
    for (const m of head.matchAll(NUM)) {
        out.push(head.slice(last, m.index));
        out.push(<span key={`n${n += 1}`} className="nb">{m[0]}</span>);
        last = m.index + m[0].length;
    }
    out.push(head.slice(last));
    out.push(<span key="t" className="nb nbt">{tail}</span>);
    return out;
};

const lead = (t) => {
    const m = String(t || '').match(/^(연결 구절:|\d+-\d+장:|\d+장:)\s*/);
    if (!m) return glue(t);
    return [<b key="l" className="lead">{m[1]}</b>, ' ', ...glue(t.slice(m[0].length))];
};

/* ---------- 좌우정렬이 1.08배 넘게 벌어지는 문단은 끝 묶음을 풀어 보고, 그래도 넘치면 왼쪽 정렬 ---------- */
const TH = 1.08;
const measureLines = (p) => {
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const L = [];
    let n, c = null;
    const rg = document.createRange();
    while ((n = w.nextNode())) {
        for (let i = 0; i < n.data.length; i += 1) {
            rg.setStart(n, i); rg.setEnd(n, i + 1);
            const r = rg.getClientRects()[0];
            if (!r) continue;
            if (!c || Math.abs(r.top - c.top) > 4) { c = { top: r.top, l: r.left, r: r.right, s: '' }; L.push(c); }
            c.r = r.right; c.s += n.data[i];
        }
    }
    return L;
};
const worst = (p) => {
    const J = measureLines(p);
    const o = p.style.textAlign;
    p.style.textAlign = 'left';
    const N = measureLines(p);
    p.style.textAlign = o;
    let m = 1;
    for (let i = 0; i < J.length - 1; i += 1) if (N[i]) m = Math.max(m, (J[i].r - J[i].l) / Math.max(1, N[i].r - N[i].l));
    return { m, last: J.length > 1 ? J[J.length - 1].s : 'xx' };
};
const fixJustify = (root) => {
    if (!root) return;
    root.querySelectorAll('p.j').forEach(p => {
        p.classList.remove('left');
        const t = p.querySelector('.nbt');
        if (t) t.classList.add('nb');
        if (worst(p).m <= TH) return;
        if (t) {
            t.classList.remove('nb');
            const w = worst(p);
            if (w.m <= TH && w.last.replace(/[^가-힣A-Za-z0-9]/g, '').length >= 2) return;
            t.classList.add('nb');
        }
        p.classList.add('left');
    });
};

const Sec = ({ label, node = 'hollow', cls = '', children }) => (
    <section className={`gs ${cls}`}>
        <span className={`node ${node}`} />
        <h3>{label}</h3>
        {children}
    </section>
);
const Paras = ({ items }) => items.map((t, i) => <p key={i} className="j">{glue(t)}</p>);
const Items = ({ items }) => (
    <ul className="it">
        {items.map((t, i) => <li key={i}><p className="j">{lead(t)}</p></li>)}
    </ul>
);

// 길잡이를 펼쳐 두고 읽는 분은 다음에도 펼친 채로 본다(이 기기에만 기억).
const OPEN_KEY = 'b114_guide_open_v1';
const readOpen = () => {
    try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; }
};

const GuideCard = ({ viewingDay, currentUser, fontSize = 18 }) => {
    const planId = currentUser?.planId || '1year_revised';
    const sequence = getActualDay(Number(viewingDay) || 1, currentUser?.dayOffset || 0, 365);
    const [data, setData] = useState(null);
    const [open, setOpen] = useState(readOpen);
    const toggleOpen = () => {
        const next = !open;
        setOpen(next);
        try { localStorage.setItem(OPEN_KEY, next ? '1' : '0'); } catch { /* 저장이 막혀도 지금 화면에서는 열고 닫힌다. */ }
    };
    const boxRef = useRef(null);
    const scrollRef = useRef(null);
    const trackRef = useRef(null);
    const thumbRef = useRef(null);
    const fadeRef = useRef(null);
    const fadeTopRef = useRef(null);

    useEffect(() => {
        let alive = true;
        loadFonts();
        loadGuideData().then(d => { if (alive) setData(d); }).catch(() => {});
        return () => { alive = false; };
    }, []);

    // 바: 길이 = 보이는 비율, 자리 = 지금 위치. 아래 흐림은 끝에 닿으면 사라지고, 내리면 위 흐림.
    const draw = useCallback(() => {
        const sc = scrollRef.current, tr = trackRef.current, th = thumbRef.current;
        if (!sc || !tr || !th) return;
        const H = tr.clientHeight;
        const max = sc.scrollHeight - sc.clientHeight;
        const hh = Math.max(44, H * Math.min(1, sc.clientHeight / Math.max(1, sc.scrollHeight)));
        const y = max > 0 ? (H - hh) * sc.scrollTop / max : 0;
        th.style.height = `${hh}px`;
        th.style.transform = `translateY(${y}px)`;
        if (fadeRef.current) fadeRef.current.style.opacity = sc.scrollTop >= max - 2 ? 0 : 1;
        if (fadeTopRef.current) fadeTopRef.current.style.opacity = sc.scrollTop > 2 ? 1 : 0;
    }, []);

    // 손잡이 끌기 = 상자 안 움직임(마우스·손가락 모두)
    const dragRef = useRef(null);
    const onPointerDown = (e) => {
        const sc = scrollRef.current;
        if (!sc) return;
        dragRef.current = { y: e.clientY, t: sc.scrollTop };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        e.preventDefault();
    };
    const onPointerMove = (e) => {
        const d = dragRef.current, sc = scrollRef.current, tr = trackRef.current, th = thumbRef.current;
        if (!d || !sc || !tr || !th) return;
        const H = tr.clientHeight - th.clientHeight;
        const max = sc.scrollHeight - sc.clientHeight;
        sc.scrollTop = d.t + (e.clientY - d.y) * max / Math.max(1, H);
    };
    const endDrag = () => { dragRef.current = null; };

    const guide = data ? data.text[String(sequence)] : null;
    const big = fontSize >= 24;

    // 다른 날·글씨 크기로 바뀌면 맨 위로, 줄 재기·바 다시 그리기
    useLayoutEffect(() => {
        if (!guide || !open) return undefined;
        const sc = scrollRef.current;
        if (sc) sc.scrollTop = 0;
        let alive = true;
        const run = () => { if (!alive) return; fixJustify(boxRef.current); draw(); };
        run();
        const ready = document.fonts?.ready;
        if (ready) ready.then(() => setTimeout(run, 60));
        const onResize = () => run();
        window.addEventListener('resize', onResize);
        return () => { alive = false; window.removeEventListener('resize', onResize); };
    }, [guide, open, sequence, planId, fontSize, draw]);

    if (data && !guide) return null;
    const toggle = (
        <button
            type="button"
            onClick={toggleOpen}
            aria-expanded={open}
            aria-controls="guide-card"
            className="flex min-h-[56px] w-full items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-left hover:bg-slate-100"
        >
            <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold leading-snug text-[#7A2E5A]">오늘 본문 길잡이 {open ? '닫기' : '보기'}</span>
                <span className="block min-h-[21px] break-keep text-[15px] leading-snug text-slate-700">{guide ? pick(guide, planId, 'one') : ''}</span>
            </span>
            <span aria-hidden="true" className={`shrink-0 text-lg text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
        </button>
    );
    if (!guide || !open) return toggle;
    const { meta } = data;

    const one = pick(guide, planId, 'one');
    const from = pick(guide, planId, 'B') || [];
    const why = pick(guide, planId, 'C') || [];
    const book = pick(guide, planId, 'D') || [];
    const q = Number((guide.qday.match(/^(\d)분기/) || [])[1]) || 1;
    const k = (Number(fontSize) || 18) / 18;
    const day = <span className="dayn"><b>{sequence}</b>일째</span>;
    const era = <span className="era">{guide.era}</span>;
    const col = eraCol(meta.eras, guide.era);

    let body;
    if (guide.kind === '분기첫날') {
        const P = meta.quarters[String(q)];
        body = (
            <>
                <p className="eyebrow">{day}<span className="tag">{q}분기 시작</span>{era}</p>
                <h2 className="gt">{q}분기, {P.title}</h2>
                <p className="one">오늘 · {glue(one)}</p>
                <div className="figwrap"><FourTable four={meta.four} q={q} /></div>
                <ul className="pillars">
                    {P.pillars.map(p => (
                        <li key={p.book}><span className="knot" /><b className="serif">{p.book}</b><span className="num">{p.date}</span></li>
                    ))}
                </ul>
                <div className="thread">
                    {from.length > 0 && <Sec label="어디서 왔나"><Paras items={from} /></Sec>}
                    {why.length > 0 && <Sec label={`${q}분기 안내`}><Items items={why} /></Sec>}
                    <blockquote className="prof"><p>“{P.word}”</p><cite>조병수 교수님</cite></blockquote>
                    {book.length > 0 && <Sec label="오늘 읽는 책 한 문단" node="gold"><Paras items={book} /></Sec>}
                </div>
            </>
        );
    } else {
        const isNew = guide.kind === '전환';
        const kn = isNew ? meta.knot[String(sequence)] : null;
        let fig = null;
        if (kn) {
            const prevGuide = data.text[String(sequence - 1)];
            fig = big
                ? <KnotVert k={kn} eraPrev={prevGuide?.era || kn.prev.era} eraNow={guide.era} />
                : <KnotFig k={kn} />;
        } else if (!isNew) {
            fig = big
                ? <BandVert eras={meta.eras} visit={meta.visit} q={q} col={col} k={k} />
                : <BandFig eras={meta.eras} visit={meta.visit} q={q} col={col} />;
        }
        body = (
            <>
                <p className="eyebrow">{day}{isNew && <span className="tag">새 책 시작</span>}<span className="qs">{q}분기</span>{era}</p>
                <h2 className="gt">{glue(one)}</h2>
                {fig && <div className="figwrap">{fig}</div>}
                <div className="thread">
                    {from.length > 0 && <Sec label="어디서 왔나"><Paras items={from} /></Sec>}
                    {why.length > 0 && (isNew
                        ? <Sec label="왜 여기서?" node="gold" cls="why"><Items items={why} /></Sec>
                        : <Sec label="오늘 눈여겨볼 것"><Items items={why} /></Sec>)}
                    {book.length > 0 && <Sec label="이 책 한 문단"><Paras items={book} /></Sec>}
                </div>
            </>
        );
    }

    return (
        <>
        {toggle}
        <section
            id="guide-card"
            ref={boxRef}
            className={`g114${big ? ' big' : ''}`}
            style={{ '--k': k }}
            aria-label="오늘의 길잡이"
        >
            <div ref={scrollRef} className="gscroll" onScroll={draw}>
                <div className="guide">{body}</div>
            </div>
            <div ref={fadeTopRef} className="fade-top" aria-hidden="true" />
            <div ref={fadeRef} className="fade" aria-hidden="true" />
            <div ref={trackRef} className="track" aria-hidden="true">
                <span className="line" />
                <span
                    ref={thumbRef}
                    className="thumb"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                ><i /></span>
            </div>
        </section>
        </>
    );
};

export default GuideCard;
