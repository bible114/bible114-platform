import React from 'react';
import Icon from '../Icon';
import { SCHEDULE_DATA } from '../../data/schedules';
import { formatReadingRangeForDisplay } from '../../utils/readingRangeDisplay';
import { resolveReadingDate } from '../../utils/dateChange';
import { getPlanTotalDays } from '../../data/schedules';

const DateSettingsModal = ({
    show,
    onClose,
    currentUser,
    currentDay,
    dateSettingsDate,
    setDateSettingsDate,
    dateToOffset,
    changeStartDate,
    onOpenRestart,
}) => {
    const [canClose, setCanClose] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [saveError, setSaveError] = React.useState('');

    React.useEffect(() => {
        if (show) {
            setSaveError('');
            const timer = setTimeout(() => setCanClose(true), 300);
            return () => clearTimeout(timer);
        } else {
            setCanClose(false);
            setSaving(false);
            setSaveError('');
        }
    }, [show]);

    if (!show) return null;

    const planId = currentUser?.planId || '1year_revised';
    const scheduleData = SCHEDULE_DATA?.[planId] || SCHEDULE_DATA?.whole_bible || [];

    const year = dateSettingsDate.getFullYear();
    const month = dateSettingsDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const lastDate = new Date(year, month + 1, 0).getDate();
    const days = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let i = 1; i <= lastDate; i++) days.push(i);

    const getRange = (offset) => {
        const entry = scheduleData[offset];
        return entry ? formatReadingRangeForDisplay(entry.range) : null;
    };

    const saveSelectedDate = async (offset, dateLabel) => {
        if (saving) return;
        const next = resolveReadingDate(
            currentDay, currentUser?.dayOffset || 0, offset, getPlanTotalDays(planId),
        );
        if (next.currentDay !== currentDay
            && !window.confirm(`${dateLabel} 본문으로 옮길까요?\n\nDAY ${currentDay} → DAY ${next.currentDay}\n완독 횟수와 읽은 기록은 그대로입니다.`)) return;
        setSaving(true);
        setSaveError('');
        try {
            const saved = await changeStartDate(offset);
            if (saved === true) {
                onClose();
            } else {
                setSaveError('읽기 진행 상태가 바뀌었거나 날짜를 저장하지 못했습니다. 최신 상태에서 다시 선택해주세요.');
            }
        } catch (error) {
            console.error('날짜 설정 화면 저장 실패:', error);
            setSaveError('날짜를 저장하지 못했습니다. 잠시 후 다시 선택해주세요.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[180] bg-black/50 flex items-center justify-center p-4 animate-in fade-in duration-200"
            onClick={(e) => {
                if (!saving && e.target === e.currentTarget && canClose) onClose();
            }}
        >
            <div
                className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl overflow-y-auto max-h-[90vh] animate-in zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center mb-4 border-b pb-2">
                    <h3 className="text-xl font-bold text-slate-800">📅 날짜 설정</h3>
                    <button type="button" onClick={onClose} disabled={saving} className="text-slate-400 p-1 hover:bg-slate-100 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40"><Icon name="close" /></button>
                </div>
                <div className="mb-4 bg-purple-50 p-4 rounded-xl border border-purple-100 text-center">
                    <p className="text-lg font-bold text-purple-700 leading-relaxed">
                        "읽고 싶은 날짜를 체크해 주세요."
                    </p>
                    <p className="text-[11px] text-purple-500 mt-1 opacity-80">
                        누른 날짜에 맞춰서 성경 읽기 일정이 자동으로 바뀝니다.
                    </p>
                </div>
                <div className="space-y-4">
                    <div className="flex justify-between items-center bg-slate-50 p-2 rounded-xl">
                        <button type="button" disabled={saving} onClick={(e) => { e.stopPropagation(); setDateSettingsDate(new Date(year, month - 1)); }} className="p-2 hover:bg-white rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40"><Icon name="back" size={16} /></button>
                        <span className="font-bold text-slate-700">{year}년 {month + 1}월</span>
                        <button type="button" disabled={saving} onClick={(e) => { e.stopPropagation(); setDateSettingsDate(new Date(year, month + 1)); }} className="p-2 hover:bg-white rounded-lg transition-colors rotate-180 disabled:cursor-not-allowed disabled:opacity-40"><Icon name="back" size={16} /></button>
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-center mb-1">
                        {['일', '월', '화', '수', '목', '금', '토'].map((d, i) => (
                            <div key={i} className={`text-[10px] font-bold py-1 ${i === 0 ? 'text-red-400' : i === 6 ? 'text-blue-400' : 'text-slate-400'}`}>{d}</div>
                        ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {days.map((day, idx) => {
                            if (!day) return <div key={idx}></div>;
                            const offset = dateToOffset(month + 1, day);
                            const range = getRange(offset);
                            const isToday = new Date().getDate() === day && new Date().getMonth() === month;
                            const dayOfWeek = new Date(year, month, day).getDay();
                            return (
                                <button key={idx}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        void saveSelectedDate(offset, `${month + 1}월 ${day}일`);
                                    }}
                                    disabled={saving}
                                    className={`group aspect-square flex flex-col items-center justify-center rounded-lg border transition-all hover:border-purple-400 hover:shadow-sm active:scale-95
                                        ${isToday ? 'bg-purple-50 border-purple-200 ring-1 ring-purple-300' : 'bg-white border-slate-100'}
                                        ${saving ? 'cursor-wait opacity-50' : ''}
                                    `}
                                >
                                    <span className={`text-xs font-bold ${dayOfWeek === 0 ? 'text-red-500' : dayOfWeek === 6 ? 'text-blue-500' : 'text-slate-700'}`}>{day}</span>
                                    {range && (
                                        <span className="text-[7px] text-slate-400 break-keep leading-[1.1] w-full px-0.5 whitespace-pre-wrap" title={range}>
                                            {range}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                    <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                        <p className="text-[11px] text-amber-700 leading-relaxed font-medium">
                            💡 달력에서 오늘 날짜를 찾아서 한 번만 콕 눌러주세요.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => { if (!saving) onOpenRestart(); }}
                    disabled={saving}
                    className="mt-5 w-full rounded-xl border border-red-200 bg-red-50 py-3 font-bold text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    Day 1로 다시 시작
                </button>
                <p className="mt-2 text-center text-[10px] font-medium text-slate-400">
                    현재 진도만 초기화하며 달란트와 묵상, 과거 기록은 보존됩니다.
                </p>
                {(saving || saveError) && (
                    <p className={`mt-3 text-center text-xs font-bold ${saveError ? 'text-red-500' : 'text-purple-600'}`} role="status">
                        {saveError || '날짜를 저장하고 있습니다…'}
                    </p>
                )}
                <button type="button" onClick={onClose} disabled={saving} className="w-full bg-slate-100 font-bold py-3 rounded-xl mt-4 text-slate-600 disabled:cursor-not-allowed disabled:opacity-50">
                    {saving ? '저장 중…' : '닫기'}
                </button>
            </div>
        </div>
    );
};

export default DateSettingsModal;
