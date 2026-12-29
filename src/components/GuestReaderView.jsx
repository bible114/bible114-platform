import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PLAN_TYPES, BIBLE_VERSIONS } from '../data/bible_options';
import { getPlanTotalDays } from '../data/schedules';
import { useBibleContent } from '../hooks/useBibleContent';
import { useTTS } from '../hooks/useTTS';
import { changeGuestPlan, recordGuestRead } from '../utils/guestStorage';
import { scheduleScrollIntoView } from '../utils/readingFlowScroll';
import { DailyVideoCard, BibleReader, QuizLevelToggle, HomeScreenHelpBanner } from './dashboard';

const GuestReaderView = ({ currentUser, setCurrentUser, handleLogout, onSignupClick }) => {
    const { verseData, viewingDay, setViewingDay, loadContent } = useBibleContent(currentUser);
    const bibleHeaderRef = useRef(null);
    const pageHeadingRef = useRef(null);

    useLayoutEffect(() => {
        const previousScrollRestoration = window.history.scrollRestoration;
        const resetGuestEntry = () => {
            window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
            pageHeadingRef.current?.focus({ preventScroll: true });
        };

        // 새로고침에서는 브라우저의 자동 복원이 React mount 뒤에 예전 본문 위치를
        // 다시 적용할 수 있다. 게스트 진입 동안 자동 복원을 끄고 두 프레임에 걸쳐
        // 상단·접근성 초점을 확정한다.
        window.history.scrollRestoration = 'manual';
        resetGuestEntry();
        let secondFrame = 0;
        const firstFrame = window.requestAnimationFrame(() => {
            resetGuestEntry();
            secondFrame = window.requestAnimationFrame(resetGuestEntry);
        });

        return () => {
            window.cancelAnimationFrame(firstFrame);
            if (secondFrame) window.cancelAnimationFrame(secondFrame);
            window.history.scrollRestoration = previousScrollRestoration;
        };
    }, []);

    const currentPlanId = currentUser?.planId || '1year_revised';

    // 게스트가 고를 수 있는 버전 목록 (숨긴 번역은 지금 그 번역으로 읽는 분에게만 보임)
    const versionOptions = useMemo(() => {
        const options = [];
        PLAN_TYPES.forEach(plan => {
            (BIBLE_VERSIONS[plan.id] || []).forEach(version => {
                if (version.hidden && `${plan.id}_${version.id}` !== currentPlanId) return;
                options.push({
                    planId: `${plan.id}_${version.id}`,
                    planTitle: plan.title,
                    versionName: version.name,
                });
            });
        });
        return options;
    }, [currentPlanId]);

    const currentVersion = versionOptions.find(option => option.planId === currentPlanId);

    const [showNextPlanPrompt, setShowNextPlanPrompt] = useState(false);

    const handleGuestVersionChange = (newPlanId) => {
        if (!newPlanId || newPlanId === currentPlanId) return;
        const { currentDay: nextDay } = changeGuestPlan(newPlanId, { restart: showNextPlanPrompt });
        setCurrentUser(prev => (prev ? { ...prev, planId: newPlanId, currentDay: nextDay } : prev));
        setViewingDay(nextDay);
        setShowNextPlanPrompt(false);
    };

    const [fontSize, setFontSize] = useState(() => {
        const saved = localStorage.getItem('bible_fontSize');
        return saved ? parseInt(saved, 10) : 16;
    });
    const [showConfetti, setShowConfetti] = useState(false);
    const [readSubmitting, setReadSubmitting] = useState(false);
    const readSubmittingRef = useRef(false);

    const {
        isSpeaking, isPaused, ttsSpeed, availableVoices, selectedVoiceURI, activeChunkIndex,
        ttsError, clearTtsError,
        ttsUnavailableApp,
        handleSpeedChange, handleTogglePause, handleStop, handleSpeak, jumpToChunk,
        setSelectedVoiceURI,
    } = useTTS(verseData.text);

    useEffect(() => {
        if (!currentUser) return;
        setViewingDay(prev => prev ?? (currentUser.currentDay || 1));
    }, [currentUser, setViewingDay]);

    useEffect(() => {
        if (!currentUser || viewingDay === null) return;
        loadContent(viewingDay);
    }, [currentUser?.uid, currentUser?.planId, viewingDay, loadContent]);

    const hasReadToday = currentUser?.lastReadDate === new Date().toDateString();
    const totalPlanDays = getPlanTotalDays(currentPlanId);
    const daysRemaining = Math.max(0, totalPlanDays - (viewingDay || currentUser?.currentDay || 1) + 1);

    const handleRead = async () => {
        if (readSubmittingRef.current || readSubmitting) return;
        readSubmittingRef.current = true;
        setReadSubmitting(true);

        try {
            const guest = recordGuestRead(viewingDay);
            if (!guest.didRecord) return;
            setCurrentUser(prev => prev ? {
                ...prev,
                planId: guest.planId,
                currentDay: guest.currentDay,
                streak: guest.streak,
                lastReadDate: guest.lastReadDate,
                videoType: guest.videoType,
            } : prev);
            setViewingDay(guest.currentDay);
            scheduleScrollIntoView(() => bibleHeaderRef.current, {
                block: 'start',
                behavior: 'auto',
                frameCount: 2,
            });
            if (guest.requiresNextPlan) setShowNextPlanPrompt(true);
            setShowConfetti(true);
            setTimeout(() => setShowConfetti(false), 3000);
            window.refreshKakaoAdBanner?.();
            // 동기 localStorage 기록도 최소 한 렌더 동안 버튼을 잠가 상태를 분명히 보인다.
            await new Promise(resolve => setTimeout(resolve, 0));
        } finally {
            readSubmittingRef.current = false;
            setReadSubmitting(false);
        }
    };

    const getEncouragementMessage = () => {
        if (hasReadToday) return '오늘의 기록은 이 기기에 저장되어 있어요.';
        return '오늘 분량을 다 읽고 기록을 남겨보세요.';
    };

    return (
        <div className="min-h-screen bg-slate-50 overflow-hidden relative font-sans">
            <h1 ref={pageHeadingRef} tabIndex={-1} className="sr-only">성경통독 114 게스트 읽기</h1>
            {showNextPlanPrompt && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="guest-next-plan-title">
                    <div className="w-full max-w-sm rounded-3xl border-2 border-amber-200 bg-white p-7 text-center shadow-2xl">
                        <div className="text-6xl" aria-hidden="true">🎉</div>
                        <h2 id="guest-next-plan-title" className="mt-4 text-3xl font-black text-slate-800">60일 성경 통독 완주!</h2>
                        <p className="mt-3 font-bold text-purple-600">다음 읽기 계획을 선택해 주세요.</p>
                        <select
                            value=""
                            onChange={(event) => handleGuestVersionChange(event.target.value)}
                            className="mt-6 min-h-12 w-full rounded-xl border-2 border-slate-200 bg-white px-3 font-bold text-slate-800"
                            aria-label="다음 읽기 계획 선택"
                        >
                            <option value="" disabled>다음 계획 선택</option>
                            {versionOptions.map(option => (
                                <option key={option.planId} value={option.planId}>
                                    {option.planTitle} · {option.versionName}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            )}
            {showConfetti && <div className="fixed inset-0 z-50 flex justify-center pt-40 pointer-events-none"><div className="text-6xl animate-bounce">🎊</div></div>}

            <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
                <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center font-serif font-bold text-sm shrink-0">114</div>
                        <div className="min-w-0">
                            <p className="text-sm font-extrabold text-slate-900 truncate">성경통독 114</p>
                            <p className="text-xs font-bold text-emerald-700">게스트 모드</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={onSignupClick}
                            className="min-h-11 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
                        >
                            <span className="sm:hidden">가입하고 저장</span>
                            <span className="hidden sm:inline">가입하고 기록 지키기</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleLogout}
                            className="min-h-11 rounded-xl px-2 py-2 text-sm font-bold text-slate-500 hover:bg-red-50 hover:text-red-600"
                        >
                            나가기
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-5xl mx-auto w-full mt-3 px-4 space-y-3 sm:mt-5 sm:space-y-5" style={{ paddingBottom: 'var(--app-fixed-bottom-clearance)' }}>
                {/* 한 줄 단추 모양. 보이지 않게 겹친 select가 그대로 열려 휴대폰 기본 고르기 창을 쓴다. */}
                {versionOptions.length > 1 && (
                    <div className="relative flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[15px] font-bold focus-within:ring-2 focus-within:ring-blue-500 sm:mx-auto sm:max-w-xl">
                        <span aria-hidden="true" className="shrink-0 text-[13px] text-slate-500">읽는 버전</span>
                        <span aria-hidden="true" className="min-w-0 flex-1 break-keep leading-snug text-slate-800">
                            {currentVersion ? `${currentVersion.planTitle} · ${currentVersion.versionName}` : '골라 주세요'}
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-slate-500">▾</span>
                        <select
                            aria-label="읽는 순서와 성경 번역 선택"
                            value={currentPlanId}
                            onChange={(e) => handleGuestVersionChange(e.target.value)}
                            className="absolute -inset-px cursor-pointer appearance-none text-[16px] opacity-0"
                        >
                            {versionOptions.map(opt => (
                                <option key={opt.planId} value={opt.planId}>
                                    {opt.planTitle} · {opt.versionName}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <BibleReader
                    verseData={verseData}
                    viewingDay={viewingDay || currentUser?.currentDay || 1}
                    setViewingDay={setViewingDay}
                    currentUser={currentUser}
                    daysRemaining={daysRemaining}
                    totalPlanDays={totalPlanDays}
                    handleChangeVersionStart={onSignupClick}
                    getEncouragementMessage={getEncouragementMessage}
                    fontSize={fontSize}
                    setFontSize={setFontSize}
                    isSpeaking={isSpeaking}
                    isPaused={isPaused}
                    ttsSpeed={ttsSpeed}
                    handleSpeedChange={handleSpeedChange}
                    handleSpeak={handleSpeak}
                    handleStop={handleStop}
                    availableVoices={availableVoices}
                    selectedVoiceURI={selectedVoiceURI}
                    setSelectedVoiceURI={setSelectedVoiceURI}
                    activeChunkIndex={activeChunkIndex}
                    ttsError={ttsError}
                    clearTtsError={clearTtsError}
                    jumpToChunk={jumpToChunk}
                    ttsUnavailableApp={ttsUnavailableApp}
                    hasReadToday={hasReadToday}
                    handleRead={handleRead}
                    readSubmitting={readSubmitting}
                    bibleHeaderRef={bibleHeaderRef}
                    completionNote="기록은 이 기기에만 저장되고, 브라우저 데이터를 지우면 사라져요. 가입하면 안전하게 보관돼요."
                    completionNoteShort="기록은 이 기기에만 저장돼요"
                />

                {currentPlanId.startsWith('nt_') && (
                    <div className="flex flex-col items-stretch gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-600">퀴즈 난이도</p>
                            <p className="text-sm text-slate-500">선택한 난이도는 이 기기에 저장돼요.</p>
                        </div>
                        <QuizLevelToggle currentUser={currentUser} setCurrentUser={setCurrentUser} />
                    </div>
                )}

                <DailyVideoCard currentUser={currentUser} />

                <HomeScreenHelpBanner />
            </div>

            {isSpeaking && (
                <div className="fixed left-6 z-[100] flex items-center gap-2" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 32px)' }}>
                    <button
                        onClick={handleTogglePause}
                        className={`flex items-center justify-center gap-2 px-5 py-3 rounded-full shadow-2xl transition-all active:scale-95 ${isPaused ? 'bg-indigo-600 shadow-indigo-200' : 'bg-orange-500 shadow-orange-200'} text-white`}
                    >
                        <span className="text-sm font-bold">{isPaused ? '다시 읽기' : '잠시 멈춤'}</span>
                        <span className="text-xl">{isPaused ? '▶️' : '⏸️'}</span>
                    </button>
                </div>
            )}
        </div>
    );
};

export default GuestReaderView;
