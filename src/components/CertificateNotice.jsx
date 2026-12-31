import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CERTIFICATE_THEME, CERTIFICATE_YEAR, getCertificateRounds, isCertificateSeason, loadCertificate } from '../utils/certificate';
import { renderCertificate } from '../utils/certificateDraw';

const seenKey = uid => `certificate_seen_${CERTIFICATE_YEAR}_${uid}`;

const wasSeen = (uid) => {
    try { return Boolean(localStorage.getItem(seenKey(uid))); } catch { return false; }
};
const markSeen = (uid) => {
    try { localStorage.setItem(seenKey(uid), '1'); } catch { /* 저장이 막힌 기기에서는 다음에 다시 보인다 */ }
};

// 새해 1월, 지난해 1독 이상 하신 분께 완독 증서를 한 번 띄우고, 1월 동안 다시 볼 수 있는 단추를 둔다.
const CertificateNotice = ({ currentUser }) => {
    const [season, setSeason] = useState(() => isCertificateSeason());
    const [open, setOpen] = useState(false);
    const [image, setImage] = useState(null);
    const [failed, setFailed] = useState(false);
    const closeRef = useRef(null);
    const userRef = useRef(currentUser);
    userRef.current = currentUser;
    const uid = currentUser && currentUser.uid;
    const eligible = season && Boolean(uid) && getCertificateRounds(currentUser) > 0;

    // 앱을 켜 둔 채 새해가 된 분도 다시 화면으로 돌아올 때 보인다.
    useEffect(() => {
        const check = () => setSeason(isCertificateSeason());
        document.addEventListener('visibilitychange', check);
        return () => document.removeEventListener('visibilitychange', check);
    }, []);

    useEffect(() => {
        if (eligible && !wasSeen(uid)) setOpen(true);
    }, [eligible, uid]);

    const make = useCallback(async () => {
        setFailed(false);
        try {
            const cert = await loadCertificate(userRef.current);
            const canvas = await renderCertificate(cert, CERTIFICATE_THEME);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            const file = new File([blob], `${CERTIFICATE_YEAR}_성경완독증서_${cert.name}.png`, { type: 'image/png' });
            setImage({ src: canvas.toDataURL('image/png'), file, name: cert.name, rounds: cert.rounds });
        } catch (error) {
            console.error('완독 증서 만들기 실패:', error);
            setFailed(true);
        }
    }, []);

    useEffect(() => {
        if (open && !image) make();
    }, [open, image, make]);

    const close = useCallback(() => {
        markSeen(uid);
        setOpen(false);
    }, [uid]);

    useEffect(() => {
        if (!open) return undefined;
        const onKey = event => { if (event.key === 'Escape') close(); };
        closeRef.current?.focus({ preventScroll: true });
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, close]);

    if (!eligible) return null;

    const canShare = Boolean(image && navigator.canShare && navigator.canShare({ files: [image.file] }));
    // 아이폰은 파일로 내려받으면 사진첩에 안 들어가서, 공유 창의 '이미지 저장'을 쓴다.
    const isApplePhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const share = () => navigator.share({ files: [image.file] }).catch(() => { /* 공유 창을 그냥 닫은 경우 */ });
    const download = () => {
        if (isApplePhone && canShare) {
            share();
            return;
        }
        const url = URL.createObjectURL(image.file);
        const link = document.createElement('a');
        link.href = url;
        link.download = image.file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-[15px] font-bold text-slate-700 hover:border-slate-400"
            >
                {CERTIFICATE_YEAR}년 성경 완독 증서 보기
            </button>

            {open && (
                <div className="fixed inset-0 z-[1100] overflow-y-auto bg-slate-950/70 p-4" onClick={event => { if (event.target === event.currentTarget) close(); }}>
                    <div role="dialog" aria-modal="true" aria-labelledby="certificate-title" className="mx-auto w-full max-w-md rounded-2xl bg-white p-4 text-center shadow-2xl" style={{ wordBreak: 'keep-all' }}>
                        <h2 id="certificate-title" className="text-xl font-bold text-slate-800">{CERTIFICATE_YEAR}년 성경 완독을 축하드려요</h2>
                        <div className="mt-3">
                            {image ? (
                                <img src={image.src} alt={`${image.name}님의 ${CERTIFICATE_YEAR}년 성경 완독 증서, ${image.rounds}독`} className="mx-auto w-full border border-slate-200" style={{ maxHeight: '62vh', objectFit: 'contain', width: 'auto' }} />
                            ) : (
                                <div className="flex min-h-[16rem] flex-col items-center justify-center gap-3 rounded-xl bg-slate-50 p-6 text-base text-slate-600" role="status">
                                    {failed ? (
                                        <>
                                            <p>증서를 만들지 못했어요. 인터넷 연결을 확인해 주세요.</p>
                                            <button type="button" onClick={make} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 font-bold text-slate-700">다시 만들기</button>
                                        </>
                                    ) : <p>증서를 만들고 있어요…</p>}
                                </div>
                            )}
                        </div>
                        <button type="button" onClick={download} disabled={!image} className="mt-4 min-h-[48px] w-full rounded-xl bg-blue-600 px-4 text-base font-bold text-white hover:bg-blue-700 disabled:opacity-40">이미지로 내려받기</button>
                        <div className="mt-2 flex gap-2">
                            {canShare && !isApplePhone && (
                                <button type="button" onClick={share} className="min-h-[48px] flex-1 rounded-xl border border-slate-300 px-4 text-base font-bold text-slate-700 hover:bg-slate-50">보내기</button>
                            )}
                            <button ref={closeRef} type="button" onClick={close} className="min-h-[48px] flex-1 rounded-xl border border-slate-300 px-4 text-base font-bold text-slate-700 hover:bg-slate-50">닫기</button>
                        </div>
                        <p className="mt-3 text-sm text-slate-600">내려받기가 안 되면 증서 그림을 길게 눌러 저장하세요.</p>
                    </div>
                </div>
            )}
        </>
    );
};

export default CertificateNotice;
