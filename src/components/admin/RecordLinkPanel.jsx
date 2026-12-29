import React, { useCallback, useEffect, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { decideRecordLink, listRecordLinks, undoRecordLink } from '../../utils/recordLink';

const MATCH_HELP = {
    none: '맞는 예전 기록을 찾지 못했어요. 예전 이름과 생년월일을 본인에게 확인하고 다시 요청하도록 알려 주세요.',
    multiple: '이름과 생년월일이 같은 기록이 둘 이상이에요. 플랫폼 운영자에게 알려 주세요.',
    unavailable: '연결할 수 없는 계정이에요. 관리자 계정이거나, 이미 연결했거나, 탈퇴한 계정이에요.',
};
const PROVIDER = { 'kakao.com': '카카오', 'google.com': '구글' };

const formatDate = value => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('ko-KR') : '없음';
};

const Summary = ({ title, record }) => (
    <div className="rounded-xl bg-slate-50 p-3">
        <p className="text-xs font-black text-slate-500">{title}</p>
        {record ? (
            <>
                <p className="mt-1 text-sm font-black text-slate-800">
                    {record.name}{record.departmentName ? ` · ${record.departmentName}` : ''}{record.subgroupName ? ` ${record.subgroupName}` : ''}
                </p>
                <p className="mt-1 text-sm text-slate-600">{record.readCount}번째 읽는 중 · DAY {record.currentDay}</p>
                <p className="text-sm text-slate-600">마지막 읽은 날 {formatDate(record.lastReadDate)}</p>
            </>
        ) : <p className="mt-1 text-sm text-slate-600">아직 읽은 기록이 없어요.</p>}
    </div>
);

const RecordLinkPanel = ({ churchId, onChanged, toast, onPendingCount }) => {
    const [links, setLinks] = useState(null);
    const [loadError, setLoadError] = useState(false);
    const [dialog, setDialog] = useState(null);
    const [confirmed, setConfirmed] = useState(false);
    const [busy, setBusy] = useState(false);
    const requestRef = useRef(0);

    const load = useCallback(async () => {
        const request = ++requestRef.current;
        setLoadError(false);
        try {
            const next = await listRecordLinks(churchId);
            if (request !== requestRef.current) return;
            setLinks(next);
            onPendingCount?.(next.filter(link => link.status === 'pending').length);
        } catch (error) {
            console.error('기록 연결 요청 불러오기 실패:', error?.code || error?.message);
            if (request === requestRef.current) setLoadError(true);
        }
    }, [churchId, onPendingCount]);

    useEffect(() => {
        setLinks(null);
        load();
        return () => { requestRef.current += 1; };
    }, [load]);

    const openDialog = (type, link) => { setConfirmed(false); setDialog({ type, link }); };
    const submit = async () => {
        if (busy) return;
        const { type, link } = dialog;
        setBusy(true);
        try {
            if (type === 'undo') {
                const result = await undoRecordLink(link);
                if (result.sessionsRevoked) toast?.success('연결을 되돌렸어요.');
                else toast?.error('연결은 되돌렸지만 남은 로그인을 끊지 못했어요. 플랫폼 운영자에게 알려 주세요.');
            } else {
                await decideRecordLink(link, type, type === 'approve');
                toast?.success(type === 'approve' ? '예전 기록을 연결했어요.' : '요청을 거절했어요.');
            }
            setDialog(null);
            if (type !== 'reject') onChanged?.();
        } catch (error) {
            toast?.error(error?.message || '처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
            setDialog(null);
        } finally {
            setBusy(false);
            load();
        }
    };

    const pending = (links || []).filter(link => link.status === 'pending');
    const linked = (links || []).filter(link => link.status === 'linked');

    return (
        <section aria-label="예전 기록 연결 요청" className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-black text-slate-800">예전 기록 연결 요청 {links && <span className="text-blue-600">{pending.length}</span>}</h3>
                <button type="button" onClick={load} className="min-h-11 px-2 text-xs font-bold text-slate-500 underline underline-offset-4">새로고침</button>
            </div>
            {loadError ? <p role="alert" className="text-sm font-bold text-red-600">요청을 불러오지 못했어요. 잠시 후 새로고침해 주세요.</p>
                : !links ? <p className="text-sm text-slate-500">불러오는 중…</p>
                    : pending.length === 0 ? <p className="text-sm text-slate-500">기다리는 요청이 없어요.</p> : null}
            <ul className="space-y-3">
                {pending.map(link => (
                    <li key={link.linkId} className="rounded-xl border border-slate-200 p-4">
                        <p className="text-base font-black text-slate-900">{link.requestedName}</p>
                        <p className="mt-1 break-words text-sm text-slate-600">
                            {PROVIDER[link.provider] || '소셜'} 계정 {[link.accountName, link.accountEmail].filter(Boolean).join(' · ') || '이름 없음'} · {formatDate(link.requestedAt)} 요청
                        </p>
                        {link.match === 'ready' ? (
                            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                                <Summary title="예전 기록" record={link.legacy} />
                                <Summary title="새 계정" record={link.source} />
                            </div>
                        ) : <p className="mt-3 break-keep rounded-xl bg-amber-50 p-3 text-sm font-bold leading-relaxed text-amber-900">{MATCH_HELP[link.match] || MATCH_HELP.none}</p>}
                        <div className="mt-3 flex justify-end gap-2">
                            <button type="button" onClick={() => openDialog('reject', link)} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-600">거절</button>
                            {link.match === 'ready' && <button type="button" onClick={() => openDialog('approve', link)} className="min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-black text-white">확인하고 연결</button>}
                        </div>
                    </li>
                ))}
            </ul>
            {linked.length > 0 && (
                <details className="mt-3 border-t border-slate-100 pt-2">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-slate-600">연결한 기록 {linked.length}</summary>
                    <ul className="divide-y divide-slate-100">
                        {linked.map(link => (
                            <li key={link.linkId} className="flex items-center justify-between gap-3 py-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-bold text-slate-800">{link.legacy?.name || link.requestedName}</p>
                                    <p className="text-xs text-slate-500">{formatDate(link.decidedAt)} {link.decidedByName ? `${link.decidedByName} 승인` : ''}</p>
                                </div>
                                <button type="button" onClick={() => openDialog('undo', link)} className="min-h-11 shrink-0 px-2 text-sm font-bold text-red-600">되돌리기</button>
                            </li>
                        ))}
                    </ul>
                </details>
            )}

            <ConfirmDialog
                open={dialog?.type === 'approve'}
                title={`${dialog?.link.requestedName || ''} 님의 예전 기록을 연결할까요?`}
                message="다른 사람에게 연결하면 그 사람이 예전 기록과 묵상을 보게 돼요. 진도는 예전 기록을 따르고, 새 계정의 달란트와 점수는 더해져요."
                confirmLabel="연결하기"
                confirmDisabled={!confirmed}
                loading={busy}
                onConfirm={submit}
                onCancel={() => { if (!busy) setDialog(null); }}
            >
                <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm font-bold leading-relaxed text-slate-800">
                    <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" />
                    본인을 직접 만나거나 전화해서 이 요청을 보낸 것이 맞는지 확인했어요.
                </label>
            </ConfirmDialog>
            <ConfirmDialog
                open={dialog?.type === 'reject'}
                title="이 요청을 거절할까요?"
                message="기록은 바뀌지 않고, 성도는 다시 요청할 수 있어요."
                confirmLabel="거절하기"
                loading={busy}
                onConfirm={submit}
                onCancel={() => { if (!busy) setDialog(null); }}
            />
            <ConfirmDialog
                open={dialog?.type === 'undo'}
                danger
                title="연결을 되돌릴까요?"
                message="두 계정이 연결하기 전으로 돌아가요. 연결한 뒤에 읽은 기록과 묵상은 두 계정에서 사라지고 따로 보관돼요."
                confirmLabel="되돌리기"
                loading={busy}
                onConfirm={submit}
                onCancel={() => { if (!busy) setDialog(null); }}
            />
        </section>
    );
};

export default RecordLinkPanel;
