import React, { useEffect, useState } from 'react';
import MarkdownRenderer from '../MarkdownRenderer';
import { scheduleScrollIntoView } from '../../utils/readingFlowScroll';
import GuideCard, { isGuidePlan } from './GuideCard';
import { getLifetimeCompletedRounds, getYearCompletedRounds } from '../../utils/annualReading.js';
import { getNtProgressLabel } from '../../utils/ntRounds.js';

const BibleReader = ({
    verseData,
    viewingDay,
    setViewingDay,
    currentUser,
    daysRemaining,
    totalPlanDays = 365,
    handleChangeVersionStart,
    getEncouragementMessage,
    fontSize,
    setFontSize,
    isSpeaking,
    isPaused,
    ttsSpeed,
    handleSpeedChange,
    handleSpeak,
    handleStop,
    availableVoices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    activeChunkIndex,
    jumpToChunk,
    ttsUnavailableApp,
    ttsError,
    clearTtsError,
    hasReadToday,
    readSubmitting,
    handleRead,
    quizContent,
    belowQuizContent,
    completionSummary,
    bibleHeaderRef,
    showGuide = true,
    completionNote = null,
    completionNoteShort = null,
}) => {
    const [showListenOptions, setShowListenOptions] = useState(false);
    const hasContentError = !!verseData.error;
    const isCurrentProgressDay = viewingDay === currentUser.currentDay;
    // '개역개정 12월 29일 / 요한일서 3-5장'에서 날짜 앞부분은 DAY 옆 작은 줄로 보내 범위가 크게 다 보이게 한다.
    const [, rangeDate, rangeText] = String(verseData.subtitle || '').match(/^(.*\d+월 \d+일) \/ (.+)$/) || [null, '', verseData.subtitle];
    const isAdvanceRead = hasReadToday && isCurrentProgressDay;
    const canListen = Boolean(verseData.text && verseData.text.length > 20 && !verseData.loading && !hasContentError);
    const completionForViewingDay = completionSummary?.completedDay === viewingDay
        ? completionSummary
        : null;
    const yearCompletedRounds = getYearCompletedRounds(currentUser);
    const lifetimeCompletedRounds = getLifetimeCompletedRounds(currentUser);
    const ntProgress = getNtProgressLabel(currentUser);
    const readButtonLabel = isAdvanceRead
        ? '한 장 더 읽기'
        : (!isCurrentProgressDay ? `내 진도 DAY ${currentUser.currentDay}에서 완료할 수 있어요` : '오늘 읽기 완료');
    const readButtonHelp = isAdvanceRead
        ? '오늘 분량은 완료했습니다. 원하면 다음 본문을 미리 읽을 수 있습니다.'
        : (!isCurrentProgressDay
            ? '다른 DAY는 살펴보기만 할 수 있습니다. 내 진도로 돌아간 뒤 완료해주세요.'
            : '오늘 본문을 다 읽은 뒤 눌러주세요.');
    const handleAdvanceRead = () => {
        scheduleScrollIntoView(() => bibleHeaderRef?.current, {
            block: 'start',
            behavior: 'auto',
            frameCount: 1,
        });
        return handleRead();
    };

    // 떠 있는 '오늘 읽기 완료' 버튼은 위 일독 카드(글씨·듣기 조절)나 본문 아래 완료 버튼이
    // 화면에 보이는 동안 숨겨 겹침·중복을 없앤다(11/27 정렬 다듬기). 지원 안 되는 브라우저는 그대로 보임.
    const [floatingBlocked, setFloatingBlocked] = useState(false);
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.IntersectionObserver !== 'function') return undefined;
        const targets = ['tut-bible-header', 'tut-read-btn']
            .map(id => document.getElementById(id))
            .filter(Boolean);
        if (targets.length === 0) return undefined;
        const visible = new Set();
        const observer = new window.IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (entry.isIntersecting) visible.add(entry.target);
                else visible.delete(entry.target);
            });
            setFloatingBlocked(visible.size > 0);
        });
        targets.forEach(el => observer.observe(el));
        return () => observer.disconnect();
    }, [verseData.loading, hasContentError, hasReadToday, viewingDay]);

    return (
        <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-100">
            {/* 본문이 첫 화면에서 바로 보이도록 머리에는 DAY·범위·듣기·글씨만 둔다. 일독 배지는 읽기 완료 아래에 있다(2026-12-29). */}
            <div ref={bibleHeaderRef} id="tut-bible-header" className="scroll-mt-28 p-3 text-white relative bg-gradient-to-br from-indigo-600 to-blue-700 sm:p-5 md:scroll-mt-20">
                <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
                    <button
                        onClick={() => setViewingDay(prev => Math.max(1, prev - 1))}
                        aria-label={`이전 본문 DAY ${Math.max(1, viewingDay - 1)} 보기`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/20 p-2 text-white transition-colors hover:bg-white/30 disabled:opacity-30"
                        disabled={viewingDay <= 1}
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
                    </button>

                    <div className="min-w-0 text-center">
                        <h2 className="break-keep text-white [overflow-wrap:anywhere]">
                            <span className="block text-[15px] font-bold leading-tight text-white/90">DAY {viewingDay}{!verseData.loading && rangeDate ? ` · ${rangeDate}` : ''}</span>
                            <span className="mt-0.5 block text-[18px] font-black leading-snug sm:text-2xl">
                                {verseData.loading ? '말씀을 불러오는 중' : rangeText}
                            </span>
                        </h2>
                    </div>

                    <button
                        onClick={() => setViewingDay(prev => Math.min(totalPlanDays, prev + 1))}
                        aria-label={`다음 본문 DAY ${Math.min(totalPlanDays, viewingDay + 1)} 보기`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/20 p-2 text-white transition-colors hover:bg-white/30 disabled:opacity-30"
                        disabled={viewingDay >= totalPlanDays}
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                    </button>
                </div>
                {!isCurrentProgressDay && (
                    <button
                        type="button"
                        onClick={() => setViewingDay(currentUser.currentDay)}
                        className="mt-2 flex min-h-11 w-full flex-wrap items-center justify-center gap-x-2 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-[15px] font-bold text-white hover:bg-white/25"
                    >
                        <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[13px] font-black text-amber-950">다른 DAY 보는 중</span>
                        <span>↩ 내 진도 DAY {currentUser.currentDay}로 돌아가기</span>
                    </button>
                )}

                {/* 듣기·속도·글씨 한 줄 */}
                <div id="tut-tts-area" className="mt-2.5 flex items-center justify-between gap-2 sm:justify-center sm:gap-4">
                    {canListen && !ttsUnavailableApp && (
                        <div className="flex min-w-0 items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => {
                                    if (isSpeaking) { handleStop(); return; }
                                    setShowListenOptions(true);
                                    handleSpeak(verseData.text);
                                }}
                                className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl px-4 text-[16px] font-bold shadow-sm transition-colors ${isSpeaking
                                    ? 'bg-red-600 text-white hover:bg-red-700'
                                    : 'bg-white text-indigo-700 hover:bg-indigo-50'
                                    }`}
                            >
                                {isSpeaking ? '⏹ 중지' : '▶ 듣기'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowListenOptions(value => !value)}
                                aria-expanded={showListenOptions}
                                aria-controls="listen-options"
                                aria-label={`낭독 속도와 목소리, 지금 ${ttsSpeed.toFixed(1)}배`}
                                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-black/20 px-2.5 text-[15px] font-bold text-white hover:bg-black/30"
                            >
                                {ttsSpeed.toFixed(1)}x
                                <span aria-hidden="true" className={`text-[13px] transition-transform ${showListenOptions ? 'rotate-180' : ''}`}>▾</span>
                            </button>
                        </div>
                    )}
                    <div id="tut-font-size" className="ml-auto flex shrink-0 items-center rounded-full bg-white/20 sm:ml-0">
                        <button
                            type="button"
                            onClick={() => {
                                const newSize = Math.max(12, fontSize - 2);
                                setFontSize(newSize);
                                localStorage.setItem('bible_fontSize', newSize);
                            }}
                            className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/30 text-xl font-bold text-white hover:bg-white/50"
                            aria-label="본문 글자 작게"
                        >
                            −
                        </button>
                        <span className="px-2 text-center text-[13px] font-bold leading-tight text-white">글씨<br />{fontSize}</span>
                        <button
                            type="button"
                            onClick={() => {
                                const newSize = Math.min(28, fontSize + 2);
                                setFontSize(newSize);
                                localStorage.setItem('bible_fontSize', newSize);
                            }}
                            className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-white/30 text-xl font-bold text-white hover:bg-white/50"
                            aria-label="본문 글자 크게"
                        >
                            +
                        </button>
                    </div>
                </div>

                {canListen && ttsUnavailableApp && (
                    <p className="mt-2 text-center text-[15px] leading-relaxed text-white/90">
                        네이버, 구글앱은 TTS를 지원하지 않습니다. 영상을 활용해 주세요.
                    </p>
                )}

                {canListen && !ttsUnavailableApp && showListenOptions && (
                    <div id="listen-options" className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-black/15 px-3 py-2 sm:justify-center">
                        <div className="flex items-center gap-1">
                            <span className="text-[15px] font-bold text-white">속도</span>
                            <button
                                type="button"
                                onClick={() => handleSpeedChange(-0.1)}
                                disabled={ttsSpeed <= 0.6}
                                className="flex min-h-11 min-w-11 items-center justify-center text-xl text-white disabled:opacity-30"
                                aria-label="낭독 속도 느리게"
                            >
                                −
                            </button>
                            <span className="min-w-[36px] text-center text-[15px] font-bold tabular-nums text-white">{ttsSpeed.toFixed(1)}x</span>
                            <button
                                type="button"
                                onClick={() => handleSpeedChange(0.1)}
                                disabled={ttsSpeed >= 2.0}
                                className="flex min-h-11 min-w-11 items-center justify-center text-xl text-white disabled:opacity-30"
                                aria-label="낭독 속도 빠르게"
                            >
                                +
                            </button>
                        </div>
                        {isSpeaking && <span role="status" className="text-[15px] text-white">{isPaused ? '잠시 멈춤' : '낭독 중...'}</span>}
                        {availableVoices.length > 0 && (
                            <label className="flex min-w-0 flex-1 basis-56 items-center gap-2 sm:max-w-sm">
                                <span className="shrink-0 text-[15px] font-bold text-white">목소리</span>
                                <select
                                    value={selectedVoiceURI}
                                    onChange={(e) => {
                                        const newVoiceURI = e.target.value;
                                        handleStop();
                                        setSelectedVoiceURI(newVoiceURI);
                                        localStorage.setItem('bible_selectedVoiceURI', newVoiceURI);
                                    }}
                                    className="min-h-11 min-w-0 flex-1 truncate rounded border border-white/20 bg-black/30 px-2 text-[15px] text-white focus:outline-none focus:ring-1 focus:ring-white/60"
                                >
                                    {availableVoices.map(voice => (
                                        <option key={voice.voiceURI} value={voice.voiceURI}>
                                            {voice.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                    </div>
                )}
                {ttsError && (
                    <div role="alert" className="mt-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
                        <p className="text-sm font-bold">낭독이 중단되었습니다.</p>
                        <p className="mt-1 text-xs leading-relaxed">{String(ttsError)}</p>
                        <div className="mt-3 flex gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    clearTtsError?.();
                                    handleSpeak(verseData.text);
                                }}
                                className="min-h-11 flex-1 rounded-xl bg-rose-700 px-3 py-2 text-sm font-bold text-white"
                            >
                                처음부터 다시 듣기
                            </button>
                            <button
                                type="button"
                                onClick={() => clearTtsError?.()}
                                className="min-h-11 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-bold text-rose-700"
                            >
                                닫기
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* 오늘의 길잡이: 본문 바로 위 한 줄. 펼치면 12/18 승인 시안 J~N 상자가 그 자리에서 열린다. */}
            {showGuide && isGuidePlan(currentUser?.planId) && <GuideCard viewingDay={viewingDay} currentUser={currentUser} fontSize={fontSize} />}

            <div className="bg-white px-5 pb-6 pt-4 sm:p-6">
                <div id="tut-bible-text" className="prose prose-slate max-w-none mb-10 min-h-[300px]">
                    {verseData.loading ? (
                        <div className="flex flex-col items-center justify-center py-20 space-y-4">
                            <div className="w-12 h-12 border-4 border-blue-100 border-t-blue-500 rounded-full animate-spin"></div>
                            <p className="font-bold text-slate-600">말씀을 불러오고 있습니다</p>
                            <p className="text-center text-sm leading-relaxed text-slate-500">인터넷이 느리면 잠시 걸릴 수 있어요.<br />화면을 닫지 말고 조금만 기다려 주세요.</p>
                        </div>
                    ) : hasContentError ? (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-6 text-center">
                            <p className="text-base font-bold text-amber-900 mb-2">본문을 아직 불러오지 못했습니다</p>
                            <p className="text-sm leading-6 text-amber-800 whitespace-pre-line">{verseData.text}</p>
                            <button
                                type="button"
                                onClick={() => window.location.reload()}
                                className="mt-4 min-h-11 rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-bold text-white"
                            >
                                본문 다시 불러오기
                            </button>
                        </div>
                    ) : (
                        <MarkdownRenderer
                            content={verseData.text}
                            fontSize={fontSize}
                            activeChunkIndex={activeChunkIndex}
                            onSegmentClick={ttsUnavailableApp ? null : jumpToChunk}
                        />
                    )}
                </div>

                {!verseData.loading && !hasContentError && quizContent && (
                    <div id="tut-quiz-area">
                        {quizContent}
                    </div>
                )}

                {!verseData.loading && !hasContentError && belowQuizContent && (
                    <div className="mt-6">
                        {belowQuizContent}
                    </div>
                )}

                {!verseData.loading && !hasContentError && completionForViewingDay ? (
                    <div id="tut-read-btn" className="scroll-mt-4 mt-8 rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                        <p className="text-xl font-black text-emerald-900">DAY {completionForViewingDay.completedDay} {completionForViewingDay.isFirstReadToday ? '읽기 완료! 🎉' : '추가 읽기 완료! 🎉'}</p>
                        <p className="mt-2 text-lg font-bold text-emerald-700">
                            +{completionForViewingDay.scoreEarned}점
                        </p>
                        {completionForViewingDay.talentProgramEnabled && (
                            <p className="mt-1 text-sm font-bold text-emerald-700">
                                읽기 달란트 +{completionForViewingDay.readingTalentEarned || 0}
                                {completionForViewingDay.quizTalentEarned > 0 ? ` · 퀴즈 +${completionForViewingDay.quizTalentEarned}` : ''}
                            </p>
                        )}
                        {completionForViewingDay.talentMilestoneBonus > 0 && (
                            <p className="mt-1 text-sm font-black text-violet-700">
                                🎁 {completionForViewingDay.newStreak}일 연속 보너스 +{completionForViewingDay.talentMilestoneBonus}
                            </p>
                        )}
                        {completionForViewingDay.talentProgramEnabled && !completionForViewingDay.isFirstReadToday && <p className="mt-1 text-sm font-bold text-emerald-700">추가 읽기는 점수와 달란트가 더 적립되지 않아요.</p>}
                        <button type="button" onClick={handleAdvanceRead} disabled={readSubmitting || !isCurrentProgressDay} className="mt-4 min-h-11 rounded-full border border-emerald-300 bg-white px-5 py-2.5 text-sm font-bold text-emerald-800 disabled:opacity-50">
                            {readSubmitting ? '기록 중...' : '한 장 더 읽기'}
                        </button>
                    </div>
                ) : !verseData.loading && !hasContentError && (
                    <div id="tut-read-btn" className="scroll-mt-4 mt-8 pt-6 border-t border-slate-100">
                        {completionNote && (
                            <p className="mb-3 break-keep text-center text-[15px] leading-relaxed text-amber-900">{completionNote}</p>
                        )}
                        <div className="relative">
                            <button
                                onClick={isAdvanceRead ? handleAdvanceRead : handleRead}
                                disabled={readSubmitting || !isCurrentProgressDay}
                                className={`w-full py-5 rounded-3xl font-bold text-xl transition-all shadow-xl hover:shadow-2xl active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100 flex items-center justify-center gap-3
                                    ${isAdvanceRead
                                        ? "bg-slate-800 text-white"
                                        : "bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700"
                                    }`}
                            >
                                <span className="text-2xl">📖</span>
                                {readSubmitting ? '기록 중...' : readButtonLabel}
                            </button>
                        </div>
                        <p className="mt-4 text-center text-[15px] font-medium leading-relaxed text-slate-600">
                            {readButtonHelp}
                        </p>
                    </div>
                )}

                {!verseData.loading && !hasContentError && (
                    <div className="mt-5 text-center">
                        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[13px] font-bold text-slate-700">
                            <span className="rounded-full bg-purple-100 px-3 py-1 text-purple-800">🏆 올해 {yearCompletedRounds}독</span>
                            <span className="rounded-full bg-slate-100 px-3 py-1">전체 {lifetimeCompletedRounds}독</span>
                            {ntProgress && <span className="rounded-full bg-slate-100 px-3 py-1">{ntProgress}</span>}
                            <span className="rounded-full bg-slate-100 px-3 py-1">🏁 D-{daysRemaining}</span>
                        </div>
                        <p className="mt-2 break-keep text-[15px] text-slate-600">{getEncouragementMessage()}</p>
                    </div>
                )}
            </div>
            {!hasReadToday && isCurrentProgressDay && !verseData.loading && !hasContentError && (
                <div className={`fixed inset-x-0 z-[90] px-4 transition-opacity duration-200 ${floatingBlocked ? 'invisible opacity-0' : 'opacity-100'}`} style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 5.5rem)' }}>
                    <button
                        type="button"
                        onClick={handleRead}
                        disabled={readSubmitting}
                        className="mx-auto flex min-h-12 w-full max-w-xl flex-col items-center justify-center rounded-full bg-indigo-700 px-6 py-2 text-base font-black text-white shadow-xl ring-2 ring-white/90 disabled:opacity-60"
                    >
                        {readSubmitting ? '읽기를 기록하고 있어요…' : '오늘 읽기 완료'}
                        {completionNoteShort && <span className="text-[13px] font-bold text-white/90">{completionNoteShort}</span>}
                    </button>
                </div>
            )}
        </div>
    );
};

export default BibleReader;
