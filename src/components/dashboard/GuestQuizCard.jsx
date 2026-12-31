import React, { useEffect, useState } from 'react';
import { buildDayQuiz, QuizLevelToggle } from './BibleQuizCard';
import { getGuestQuizKey, getGuestState, recordGuestQuizAnswer } from '../../utils/guestStorage';
import { getQuizLevel } from '../../utils/quizProgress';

const MAX_ATTEMPTS = 2;

// 로그인하지 않은 분의 성경퀴즈. 문제는 회원과 같은 방법으로 고르고,
// 답은 서버에 보내지 않고 이 기기에만 남긴다(달란트 없음).
const GuestQuizCard = ({ currentUser, setCurrentUser, viewingDay }) => {
    const planId = currentUser?.planId || '1year_revised';
    const level = getQuizLevel(currentUser);
    const guestQuizKey = getGuestQuizKey(planId, level, viewingDay);
    const [quizState, setQuizState] = useState({ key: null, quiz: null, failed: false });
    const [answer, setAnswer] = useState({ key: null, attempts: 0, solved: false, selectedIndex: null });
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const saved = getGuestState().quizProgress[guestQuizKey];
        setAnswer({
            key: guestQuizKey,
            attempts: saved?.attempts || 0,
            solved: saved?.solved === true,
            selectedIndex: null,
        });
        setQuizState({ key: null, quiz: null, failed: false });
        buildDayQuiz({ planId, quizLevel: level }, viewingDay)
            .then(result => {
                if (!cancelled) setQuizState({ key: guestQuizKey, quiz: result?.quiz || null, failed: false });
            })
            .catch(error => {
                console.error('게스트 퀴즈 로딩 실패:', error);
                if (!cancelled) setQuizState({ key: guestQuizKey, quiz: null, failed: true });
            });
        return () => { cancelled = true; };
    }, [guestQuizKey, planId, level, viewingDay, reloadToken]);

    // 날짜나 난이도를 바꾼 직후 한 번 그려지는 동안 앞 문제가 비치지 않게 한다.
    const loading = quizState.key !== guestQuizKey || answer.key !== guestQuizKey;
    const quiz = loading ? null : quizState.quiz;
    const { attempts, solved, selectedIndex } = answer;
    const finished = !loading && (solved || attempts >= MAX_ATTEMPTS);

    const submitAnswer = () => {
        if (!quiz || selectedIndex === null || finished) return;
        const saved = recordGuestQuizAnswer(guestQuizKey, selectedIndex === quiz.answerIndex);
        setAnswer({ key: guestQuizKey, ...saved, selectedIndex: saved.solved ? selectedIndex : null });
    };

    let message = null;
    if (finished) {
        message = solved
            ? { tone: 'text-emerald-700', text: '정답이에요!' }
            : { tone: 'text-slate-600', text: '아쉬워요. 정답을 확인해 보세요.' };
    } else if (!loading && attempts > 0) {
        message = { tone: 'text-amber-700', text: '아쉬워요. 한 번 더 골라 보세요.' };
    }

    return (
        <section aria-label="성경퀴즈" data-testid="guest-quiz" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-start justify-between gap-3">
                <p className="pt-0.5 text-xl font-black leading-tight tracking-[-0.02em] text-indigo-600 sm:text-2xl">DAY {viewingDay} 성경퀴즈</p>
                <QuizLevelToggle currentUser={currentUser} setCurrentUser={setCurrentUser} />
            </div>

            {!loading && !quiz ? (
                <div className="text-center">
                    <p className="text-base font-bold text-slate-700">
                        {quizState.failed ? '퀴즈를 불러오지 못했어요.' : '이 본문의 퀴즈는 아직 없어요.'}
                    </p>
                    {quizState.failed && (
                        <button
                            type="button"
                            onClick={() => setReloadToken(value => value + 1)}
                            className="mt-3 min-h-11 rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-700"
                        >
                            다시 불러오기
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <h2 className="mb-4 break-keep text-lg font-black leading-snug text-slate-800">
                        {loading ? '문제를 준비하고 있어요...' : quiz.q}
                    </h2>
                    {!loading && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {quiz.choices.map((choice, index) => {
                                const isAnswer = finished && index === quiz.answerIndex;
                                const isSelected = !finished && selectedIndex === index;
                                return (
                                    <button
                                        key={`${choice}_${index}`}
                                        type="button"
                                        disabled={finished}
                                        aria-pressed={isSelected}
                                        onClick={() => setAnswer(previous => ({ ...previous, selectedIndex: index }))}
                                        className={`min-h-12 break-keep rounded-2xl border px-4 py-3 text-left text-[15px] font-bold transition-colors disabled:cursor-default ${
                                            isAnswer
                                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                                : isSelected
                                                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                                    : 'border-slate-100 bg-slate-50 text-slate-700 hover:border-indigo-200 hover:bg-indigo-50'
                                        }`}
                                    >
                                        <span className="mr-2 text-xs text-slate-500">{index + 1}.</span>
                                        {choice}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    {message && <p role="status" className={`mt-4 text-[15px] font-bold ${message.tone}`}>{message.text}</p>}
                    {finished && quiz ? (
                        <div className="mt-3 rounded-2xl bg-slate-50 px-4 py-3">
                            <p className="break-keep text-[15px] font-black text-slate-700">정답: {quiz.choices[quiz.answerIndex]}</p>
                            <p className="mt-1 text-sm font-bold text-slate-500">근거: {quiz.ref}</p>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={submitAnswer}
                            disabled={loading || selectedIndex === null}
                            className="mt-4 min-h-12 w-full rounded-2xl bg-indigo-600 px-5 py-3 text-[15px] font-black text-white disabled:bg-slate-200 disabled:text-slate-500 sm:w-auto"
                        >
                            정답 확인
                        </button>
                    )}
                </>
            )}
        </section>
    );
};

export default GuestQuizCard;
