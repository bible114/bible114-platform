import React from 'react';

// 오늘의 길잡이 그림 — 승인 시안 J~N(2026-12-18)의 SVG를 그대로 옮김.
// 원본: 성경통독114_해설/웹_길잡이_시안/도구/만들기.py(fig_knot·fig_band·fig_four), 만들기_상자.py(fig_knot_v).
// 데이터: src/data/guide114_meta.json (도구/메타_만들기.py가 manifest·분기글.py에서 기계로 뽑음).

export const eraCol = (eras, era) => eras.findIndex(e => (era || '').startsWith(e));

const fx = (n) => Number(n.toFixed(1));

/* 전환 날: 어제 책 → 오늘 새 책(금 매듭) → 다음 책. 위에 시대 띠. */
export const KnotFig = ({ k }) => {
    const W = 326, h = 150, xs = [52, 163, 280], ty = 62;
    const { prev, now, next } = k;
    const split = prev.era !== now.era;
    const bx = split ? (xs[0] + xs[1]) / 2 : 0;
    const lab = [
        ['어제까지', prev.book, prev.range, 'muted', 'ink'],
        ['오늘 시작', now.book, now.range, 'gold-deep', 'royal'],
        next ? ['다음 책', next.book, next.range, 'muted', 'muted'] : null,
    ];
    return (
        <svg className="fig" viewBox={`0 0 ${W} ${h}`} width={W} height={h} role="img" aria-label={`${prev.book}에서 ${now.book}로`}>
            {split && <rect x="0" y="0" width={Math.round(bx - 2)} height="24" rx="3" fill="var(--band)" />}
            {split && <text x={Math.round(bx / 2)} y="16.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--muted)">{prev.era}</text>}
            <rect x={Math.round(bx)} y="0" width={Math.round(W - bx)} height="24" rx="3" fill="var(--royal-tint)" />
            <text x={Math.round((bx + W) / 2)} y="16.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--royal)">{now.era}</text>
            <line x1="4" y1={ty} x2={xs[1]} y2={ty} stroke="var(--royal)" strokeWidth="4" strokeLinecap="round" />
            {next && <line x1={xs[1]} y1={ty} x2={W - 4} y2={ty} stroke="var(--royal)" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" opacity=".55" />}
            <circle cx={xs[0]} cy={ty} r="8" fill="var(--paper)" stroke="var(--royal)" strokeWidth="3" />
            <circle cx={xs[1]} cy={ty} r="14" fill="var(--gold)" />
            {next && <circle cx={xs[2]} cy={ty} r="7" fill="var(--paper)" stroke="var(--gold)" strokeWidth="3" />}
            {lab.map((row, i) => row && (
                <g key={i}>
                    <text x={xs[i]} y={ty - 22} textAnchor="middle" fontSize="12.5" fontWeight="700" fill={`var(--${row[3]})`}>{row[0]}</text>
                    <text x={xs[i]} y={ty + 40} textAnchor="middle" fontSize="18" fontWeight="700" className="serif" fill={`var(--${row[4]})`}>{row[1]}</text>
                    <text x={xs[i]} y={ty + 62} textAnchor="middle" fontSize="13.5" fontWeight="600" className="num" fill="var(--muted)">{row[2]}</text>
                </g>
            ))}
        </svg>
    );
};

/* 큰 글씨: 같은 내용을 세로 실로(안내서 10쪽처럼). 글자는 글씨 크기를 따라 커짐. */
export const KnotVert = ({ k, eraPrev, eraNow }) => {
    const rows = [
        ['prev', `어제까지 · ${eraPrev}`, k.prev.book, k.prev.range],
        ['gold', `오늘 시작 · ${eraNow}`, k.now.book, k.now.range],
        k.next ? ['next', '다음 책', k.next.book, k.next.range] : null,
    ].filter(Boolean);
    return (
        <ol className="kv">
            {rows.map(([c, a, b, d]) => (
                <li key={c} className={c}>
                    <span className="kn" />
                    <small>{a}</small>
                    <b className="serif">{b}</b>
                    <span className="num">{d}</span>
                </li>
            ))}
        </ol>
    );
};

/* 이음 날: 시대 띠를 네 번 감는 실. 지금 분기 줄·오늘 시대 칸 표시. */
export const BandFig = ({ eras, visit, q, col }) => {
    const W = 326, LW = 44, top = 30, rh = 27;
    const cw = (W - LW) / 8;
    const cx = i => LW + cw * i + cw / 2;
    const h = top + rh * 4 + 6;
    return (
        <svg className="fig" viewBox={`0 0 ${W} ${h}`} width={W} height={h} role="img" aria-label={`${q}분기, ${eras[col] || ''} 칸`}>
            {eras.map((e, i) => {
                const x = fx(LW + cw * i + 1.5);
                const on = i === col;
                return (
                    <g key={e}>
                        <rect x={x} y="0" width={fx(cw - 3)} height={h} rx="3" fill={`var(${on ? '--royal-tint' : '--band'})`} />
                        <rect x={x} y="0" width={fx(cw - 3)} height="22" rx="3" fill={`var(${on ? '--royal' : '--band'})`} />
                        <text x={fx(cx(i))} y="15.5" textAnchor="middle" fontSize={e.length === 3 ? 11.5 : 13} fontWeight="700" fill={`var(${on ? '--paper' : '--muted'})`}>{e}</text>
                    </g>
                );
            })}
            {[1, 2, 3, 4].map(kq => {
                const y = top + rh * (kq - 1) + rh / 2;
                const cur = kq === q;
                return (
                    <g key={kq}>
                        <text x="0" y={fx(y + 4.5)} fontSize="12.5" fontWeight={cur ? 800 : 600} fill={`var(${cur ? '--royal' : '--muted'})`} className="num">{kq}분기</text>
                        <line x1={fx(cx(0) - 6)} y1={y} x2={fx(cx(7) + 6)} y2={y} stroke="var(--royal)" strokeWidth={cur ? 4 : 3} strokeLinecap="round" opacity={cur ? 1 : 0.32} />
                        {(visit[String(kq)] || []).filter(i => !(cur && i === col)).map(i => (
                            <circle key={i} cx={fx(cx(i))} cy={y} r={cur ? 6 : 5} fill="var(--gold)" opacity={cur ? 1 : 0.45} />
                        ))}
                        {cur && col >= 0 && <circle cx={fx(cx(col))} cy={y} r="10" fill="var(--paper)" stroke="var(--royal)" strokeWidth="2.5" />}
                        {cur && col >= 0 && <circle cx={fx(cx(col))} cy={y} r="6.5" fill="var(--gold)" />}
                    </g>
                );
            })}
        </svg>
    );
};

/* 큰 글씨 이음 날: 같은 시대 띠를 세로로(시대 = 줄, 분기 = 칸). 글자는 글씨 크기를 따라 커짐. */
export const BandVert = ({ eras, visit, q, col, k = 1 }) => {
    const LW = 64 * k, cw = 44 * k, rh = 30 * k, top = 26 * k;
    const W = LW + cw * 4, h = top + rh * eras.length + 4;
    const cx = kq => LW + cw * (kq - 1) + cw / 2;
    const fs = 13 * k;
    return (
        <svg className="fig" viewBox={`0 0 ${fx(W)} ${fx(h)}`} width={fx(W)} height={fx(h)} role="img" aria-label={`${q}분기, ${eras[col] || ''} 칸`}>
            {eras.map((e, i) => {
                const y = top + rh * i;
                const on = i === col;
                return (
                    <g key={e}>
                        <rect x="0" y={fx(y + 1.5)} width={fx(W)} height={fx(rh - 3)} rx="3" fill={`var(${on ? '--royal-tint' : '--band'})`} />
                        <rect x="0" y={fx(y + 1.5)} width={fx(LW - 6)} height={fx(rh - 3)} rx="3" fill={`var(${on ? '--royal' : '--band'})`} />
                        <text x={fx((LW - 6) / 2)} y={fx(y + rh / 2 + fs * 0.36)} textAnchor="middle" fontSize={fx(e.length === 3 ? fs * 0.9 : fs)} fontWeight="700" fill={`var(${on ? '--paper' : '--muted'})`}>{e}</text>
                    </g>
                );
            })}
            {[1, 2, 3, 4].map(kq => {
                const x = cx(kq);
                const cur = kq === q;
                const y0 = top + rh / 2 - 6, y1 = top + rh * (eras.length - 1) + rh / 2 + 6;
                const cy = i => top + rh * i + rh / 2;
                return (
                    <g key={kq}>
                        <text x={fx(x)} y={fx(fs)} textAnchor="middle" fontSize={fx(fs * 0.96)} fontWeight={cur ? 800 : 600} fill={`var(${cur ? '--royal' : '--muted'})`} className="num">{kq}분기</text>
                        <line x1={fx(x)} y1={fx(y0)} x2={fx(x)} y2={fx(y1)} stroke="var(--royal)" strokeWidth={cur ? 4 : 3} strokeLinecap="round" opacity={cur ? 1 : 0.32} />
                        {(visit[String(kq)] || []).filter(i => !(cur && i === col)).map(i => (
                            <circle key={i} cx={fx(x)} cy={fx(cy(i))} r={fx((cur ? 6 : 5) * Math.min(k, 1.3))} fill="var(--gold)" opacity={cur ? 1 : 0.45} />
                        ))}
                        {cur && col >= 0 && <circle cx={fx(x)} cy={fx(cy(col))} r={fx(10 * Math.min(k, 1.3))} fill="var(--paper)" stroke="var(--royal)" strokeWidth="2.5" />}
                        {cur && col >= 0 && <circle cx={fx(x)} cy={fx(cy(col))} r={fx(6.5 * Math.min(k, 1.3))} fill="var(--gold)" />}
                    </g>
                );
            })}
        </svg>
    );
};

/* 분기 첫날: 네 책의 토막(안내서 3·7쪽). 지난 분기 = 옅게, 이번 분기 = 채움. */
export const FourTable = ({ four, q }) => (
    <div className="four" role="table">
        <div className="fr fh">
            {[1, 2, 3, 4].map(kq => <span key={kq} className={kq === q ? 'on' : ''}>{kq}분기</span>)}
        </div>
        {four.map(row => (
            <div className="fr" key={row.name}>
                <b>{row.name}</b>
                {row.cells.map((c, i) => {
                    const kq = i + 1;
                    const st = kq === q ? 'now' : (kq < q ? 'past' : 'next');
                    return <span key={kq} className={`c ${st}`} data-q={`${kq}분기`}>{c}</span>;
                })}
            </div>
        ))}
    </div>
);
