import React, { useEffect, useState } from 'react';
import ChurchPicker from './ChurchPicker';
import { UNAFFILIATED_CHURCH_ID } from '../data/constants';
import { getRecordLinkStatus, openLinkedRecord, requestRecordLink } from '../utils/recordLink';

const inputCls = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900';
const primaryCls = 'min-h-12 w-full rounded-xl bg-blue-600 px-4 py-3 text-base font-black text-white disabled:bg-slate-300';
const textButtonCls = 'min-h-11 w-full text-sm font-bold text-slate-500 underline underline-offset-4';

// 예전 이름·생년월일로 읽던 성도가 새 카카오·구글 계정에서 기록 연결을 요청한다.
const RecordLinkCard = ({ onboarding = false }) => {
    const [link, setLink] = useState(null);
    const [open, setOpen] = useState(false);
    const [solo, setSolo] = useState(false);
    const [churchId, setChurchId] = useState('');
    const [name, setName] = useState('');
    const [birthdate, setBirthdate] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let alive = true;
        getRecordLinkStatus()
            .then(result => { if (alive) setLink(result); })
            .catch(() => { if (alive) setLink({ status: 'none' }); });
        return () => { alive = false; };
    }, []);

    if (!link) return null;
    const run = async work => {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            await work();
        } catch (err) {
            setError(err?.message || '잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy(false);
        }
    };
    const submit = event => {
        event.preventDefault();
        run(async () => {
            setLink(await requestRecordLink({
                churchId: solo ? UNAFFILIATED_CHURCH_ID : churchId, name, birthdate,
            }));
            setOpen(false);
        });
    };
    const openRecord = () => run(async () => {
        if (!await openLinkedRecord()) throw new Error('연결된 기록을 열지 못했어요. 교회 관리자에게 문의해 주세요.');
        window.location.assign('/');
    });
    const ready = (solo || churchId) && name.trim() && /^\d{8}$/.test(birthdate);
    const errorLine = error && <p role="alert" className="mt-3 text-sm font-bold text-red-600">{error}</p>;

    return (
        <section aria-label="예전 기록 연결" className="rounded-2xl border border-blue-100 bg-blue-50 p-5">
            <h2 className="text-base font-black text-blue-950">예전 기록 연결</h2>
            {open ? (
                <form onSubmit={submit} className="mt-3 space-y-3">
                    <p className="break-keep text-sm leading-relaxed text-slate-600">예전에 가입할 때 쓴 정보를 적어 주세요.</p>
                    {!solo && <ChurchPicker value={churchId} onChange={setChurchId} label="다니던 교회" />}
                    <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-slate-700">
                        <input type="checkbox" checked={solo} onChange={event => setSolo(event.target.checked)} className="h-5 w-5" />
                        교회 없이 혼자 읽었어요
                    </label>
                    <label className="block text-sm font-bold text-slate-700">
                        예전에 쓰던 이름
                        <input value={name} onChange={event => setName(event.target.value)} maxLength={50} autoComplete="name" className={inputCls} />
                    </label>
                    <label className="block text-sm font-bold text-slate-700">
                        생년월일 8자리
                        <input inputMode="numeric" value={birthdate} onChange={event => setBirthdate(event.target.value.replace(/\D/g, ''))} maxLength={8} placeholder="예: 19700102" className={inputCls} />
                    </label>
                    {errorLine}
                    <button type="submit" disabled={!ready || busy} className={primaryCls}>{busy ? '보내는 중…' : '연결 요청하기'}</button>
                    <button type="button" onClick={() => { setOpen(false); setError(''); }} className={textButtonCls}>닫기</button>
                </form>
            ) : link.status === 'linked' ? (
                <>
                    <p className="mt-2 break-keep text-sm leading-relaxed text-slate-700">예전 기록이 연결됐어요.</p>
                    {errorLine}
                    <button type="button" onClick={openRecord} disabled={busy} className={`mt-4 ${primaryCls}`}>{busy ? '여는 중…' : '예전 기록 열기'}</button>
                </>
            ) : link.status === 'pending' ? (
                <>
                    <p role="status" className="mt-2 break-keep text-sm leading-relaxed text-slate-700">
                        요청을 보냈어요. {`${link.churchName} 관리자`.trim()}가 본인인지 확인하면 연결돼요. 관리자에게도 말씀해 주세요.
                    </p>
                    <p className="mt-2 break-keep text-sm leading-relaxed text-slate-700">
                        {onboarding ? '기다리는 동안 새로 시작해도 돼요. ' : ''}지금 읽은 기록은 연결할 때 예전 기록에 더해져요.
                    </p>
                    <button type="button" onClick={() => setOpen(true)} className={`mt-2 ${textButtonCls}`}>정보를 고쳐 다시 요청하기</button>
                </>
            ) : (
                <>
                    <p className="mt-2 break-keep text-sm leading-relaxed text-slate-700">
                        {link.status === 'rejected'
                            ? '연결하지 못했어요. 교회 관리자에게 직접 문의해 주세요.'
                            : '이름과 생년월일로 가입해 읽던 기록이 있다면 이 계정에 이어 드려요.'}
                    </p>
                    <button type="button" onClick={() => setOpen(true)} className="mt-4 min-h-12 w-full rounded-xl border border-blue-200 bg-white px-4 py-3 text-base font-black text-blue-700">
                        {link.status === 'rejected' ? '다시 요청하기' : '예전 기록이 있어요'}
                    </button>
                </>
            )}
        </section>
    );
};

export default RecordLinkCard;
