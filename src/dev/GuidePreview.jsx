// 개발용 확인 화면: /guide-preview.html?day=21&fs=18&plan=1year_revised&text=<본문 캐시 주소>
// 로그인·Firestore 없이 모의 사용자로 실제 BibleReader(+GuideCard)를 띄운다. 빌드에는 들어가지 않는다.
import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import BibleReader from '../components/dashboard/BibleReader';
import NtNoticeModal from '../components/modals/NtNoticeModal';
import CertificateNotice from '../components/CertificateNotice';
import '../index.css';

const qs = new URLSearchParams(window.location.search);
const day = Number(qs.get('day') || 21);
const planId = qs.get('plan') || '1year_revised';
const textBase = qs.get('text') || '/bible-cache';

// &mock={"name":"확인","readCount":3} 로 완독 증서에 쓸 모의 기록을 덧씌운다.
const mock = JSON.parse(qs.get('mock') || '{}');

const Preview = () => {
    const [fontSize, setFontSize] = useState(Number(qs.get('fs') || 18));
    const [viewingDay, setViewingDay] = useState(day);
    const [verseData, setVerseData] = useState({ loading: true, title: '', subtitle: '', text: '' });
    useEffect(() => {
        const cachePlan = planId.endsWith('_new') ? '1year_new' : '1year_revised';
        fetch(`${textBase}/${cachePlan}/${String(viewingDay).padStart(3, '0')}.json`)
            .then(r => r.json())
            .then(d => setVerseData({ loading: false, title: d.title, subtitle: d.subtitle || '', text: d.text }))
            .catch(() => setVerseData({ loading: false, title: `DAY ${viewingDay}`, subtitle: '', text: '' }));
    }, [viewingDay]);
    const currentUser = { uid: 'preview', name: '확인', planId, currentDay: viewingDay, dayOffset: 0, readCount: 1 };
    return (
        <div className="max-w-5xl mx-auto w-full mt-4">
            <NtNoticeModal currentUser={currentUser} />
            <main className="px-4 space-y-6">
                <CertificateNotice currentUser={{ ...currentUser, ...mock }} />
                <BibleReader
                    verseData={verseData}
                    viewingDay={viewingDay}
                    setViewingDay={setViewingDay}
                    currentUser={currentUser}
                    daysRemaining={366 - viewingDay}
                    totalPlanDays={365}
                    getEncouragementMessage={() => ''}
                    fontSize={fontSize}
                    setFontSize={setFontSize}
                    isSpeaking={false}
                    isPaused={false}
                    ttsSpeed={1}
                    handleSpeedChange={() => {}}
                    handleSpeak={() => {}}
                    handleStop={() => {}}
                    availableVoices={[]}
                    selectedVoiceURI=""
                    setSelectedVoiceURI={() => {}}
                    activeChunkIndex={-1}
                    jumpToChunk={() => {}}
                    hasReadToday={false}
                    handleRead={() => {}}
                    readSubmitting={false}
                />
            </main>
        </div>
    );
};

ReactDOM.createRoot(document.getElementById('root')).render(<Preview />);
