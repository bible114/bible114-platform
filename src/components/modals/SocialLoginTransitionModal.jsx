import React, { useEffect, useRef } from 'react';

const SocialLoginTransitionModal = ({
    show,
    onClose,
    onKakao,
    onGoogle,
    googleDisabled = false,
    accountLinkMode = false,
}) => {
    const dialogRef = useRef(null);

    useEffect(() => {
        if (!show) return undefined;
        const previouslyFocused = document.activeElement;
        const previousBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = dialogRef.current?.querySelectorAll(
                'button:not([disabled]), a[href], summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            );
            if (!focusable?.length) {
                event.preventDefault();
                dialogRef.current?.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!dialogRef.current?.contains(document.activeElement)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        dialogRef.current?.querySelector('button:not([disabled])')?.focus();
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousBodyOverflow;
            previouslyFocused?.focus?.();
        };
    }, [onClose, show]);

    if (!show) return null;

    return (
        <div className="fixed inset-0 z-[10030] flex items-end justify-center overflow-y-auto bg-black/60 p-0 sm:items-center sm:p-5">
            <section
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="social-login-transition-title"
                tabIndex={-1}
                className="max-h-[calc(100dvh-16px)] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] shadow-2xl sm:max-h-[calc(100dvh-40px)] sm:rounded-3xl sm:p-6"
            >
                <p className="text-sm font-black text-blue-700">기존 성도 안내</p>
                <h2 id="social-login-transition-title" className="mt-1 text-xl font-black leading-snug text-slate-900">
                    이제 카카오·구글로만 로그인해요
                </h2>
                <p className="mt-2 break-keep text-sm leading-relaxed text-slate-600">
                    예전의 이름·생년월일·비밀번호 로그인은 끝났어요.
                </p>

                <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-4">
                    <p className="text-sm font-black text-blue-950">
                        {accountLinkMode ? '지금 계정에 카카오나 구글을 연결해 주세요' : '카카오·구글을 연결한 적이 있다면'}
                    </p>
                    <p className="mt-1 break-keep text-sm font-bold leading-relaxed text-blue-800">
                        {accountLinkMode
                            ? '기존 진도와 달란트를 그대로 연결하고, 소속 교회도 유지해요.'
                            : '전에 연결한 버튼으로 로그인해 주세요. 진도와 달란트가 그대로 이어져요.'}
                    </p>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                        type="button"
                        onClick={onKakao}
                        className="min-h-12 rounded-xl bg-[#FEE500] px-4 py-3 text-sm font-black text-[#191919]"
                    >
                        {accountLinkMode ? '카카오 연결하기' : '카카오로 로그인'}
                    </button>
                    <button
                        type="button"
                        onClick={onGoogle}
                        disabled={googleDisabled}
                        className="min-h-12 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 disabled:bg-slate-100 disabled:text-slate-400"
                    >
                        {accountLinkMode ? '구글 연결하기' : '구글로 로그인'}
                    </button>
                </div>
                {googleDisabled && (
                    <p className="mt-2 text-center text-xs font-bold text-amber-700">
                        앱 안에서 연 화면에서는 구글 로그인을 쓸 수 없어요. 카카오를 이용하거나 다른 브라우저로 열어 주세요.
                    </p>
                )}

                {!accountLinkMode && (
                    <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
                        <p className="text-sm font-black">아직 연결하지 않았다면</p>
                        <p className="mt-1 break-keep text-sm font-bold leading-relaxed">
                            카카오나 구글로 시작한 뒤 ‘예전 기록이 있어요’에서 요청해 주세요. 교회 관리자가 본인인지 확인하면 예전 기록이 이어져요.
                        </p>
                        <p className="mt-2 break-keep text-sm leading-relaxed">
                            예전 계정으로 아직 로그인되어 있는 휴대폰이 있다면, 그 휴대폰의 ‘메뉴 → 로그인·바로가기’에서 카카오나 구글을 연결할 수 있어요.
                        </p>
                    </div>
                )}

                <button
                    type="button"
                    onClick={onClose}
                    className="mt-4 min-h-12 w-full rounded-xl bg-slate-800 px-4 py-3 text-sm font-black text-white"
                >
                    닫기
                </button>
            </section>
        </div>
    );
};

export default SocialLoginTransitionModal;
