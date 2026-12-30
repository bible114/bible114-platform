// 개발용 확인 화면(공개 빌드에 들어가지 않음).
// scripts/capture-co-admin-screens.mjs 가 가짜 Firebase로 바꿔 띄운 뒤 headless 브라우저로 사진을 찍는다.
// ?view=primary  대표 관리자의 관리 화면
// ?view=coAdmin  추가 관리자의 관리 화면
// ?view=reader   추가 관리자로 본 통독 화면(메뉴 열림)
import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import '../../index.css';
import ChurchAdminView from '../../components/ChurchAdminView';
import { BibleReader, DashboardHeader } from '../../components/dashboard';
import { buildCoAdminViewUser } from '../../utils/coAdmin';

// 운영 서버로 나가는 요청은 모두 막는다.
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (url.hostname !== window.location.hostname) {
        return Promise.reject(new Error(`blocked in preview: ${url.hostname}`));
    }
    return realFetch(input, init);
};

const CHURCH_ID = 'preview-church';
const member = (uid, name, overrides = {}) => ({
    uid, name, role: 'member', churchId: CHURCH_ID, churchName: '시험교회',
    departmentId: 'd1', departmentName: '장년부', subgroupId: '1구역', subgroupName: '1구역',
    currentDay: 120, readCount: 1, streak: 5, talent: 30, isDeleted: false, password: null,
    lastReadDate: new Date().toDateString(), authProvider: 'kakao.com',
    ...overrides,
});
const users = [
    member('staff', '김예시', { currentDay: 210, streak: 32, talent: 80 }),
    member('m2', '박샘플', { departmentId: 'd2', departmentName: '청년부', subgroupId: '새가족', subgroupName: '새가족', currentDay: 95 }),
    member('m3', '이시험', { currentDay: 160, streak: 12 }),
    member('m4', '최가상', { departmentId: 'd2', departmentName: '청년부', subgroupId: '새가족', subgroupName: '새가족', currentDay: 40, streak: 0 }),
    member('m5', '정모의', { currentDay: 300, readCount: 2, streak: 60 }),
];
window.__CO_ADMIN_PREVIEW_DATA__ = {
    [`churches/${CHURCH_ID}`]: {
        name: '시험교회',
        departments: [
            { id: 'd1', name: '장년부', subgroups: ['1구역', '2구역'] },
            { id: 'd2', name: '청년부', subgroups: ['새가족'] },
        ],
    },
    [`churches/${CHURCH_ID}/settings/announcement`]: { text: '', links: [], enabled: false },
    [`churches/${CHURCH_ID}/settings/kakao`]: { url: '' },
    [`churches/${CHURCH_ID}/settings/talentShop`]: { enabled: false, items: [] },
    'settings/platform': {},
    'users/admin': { name: '박대표', role: 'churchAdmin', churchId: CHURCH_ID },
    ...Object.fromEntries(users.map(({ uid, ...data }) => [`users/${uid}`, data])),
};

const qs = new URLSearchParams(window.location.search);
const view = qs.get('view') || 'primary';
const startAsCoAdmin = qs.get('added') === '1' || view !== 'primary';
window.__CO_ADMIN_PREVIEW_ADMINS__ = {
    primary: { uid: 'admin', name: '박대표' },
    coAdmins: startAsCoAdmin ? [{ uid: 'staff', name: '김예시' }] : [],
};

const primaryUser = { uid: 'admin', name: '박대표', role: 'churchAdmin', churchId: CHURCH_ID, churchName: '시험교회' };
const signedInCoAdmin = { ...users[0], coAdminChurchId: CHURCH_ID };
window.__CO_ADMIN_PREVIEW_AUTH__ = { uid: view === 'primary' ? 'admin' : 'staff' };

const VERSE = {
    title: '성경통독 114 DAY 210',
    subtitle: '시편 23편',
    text: '# 시편 23편\n\n[[VERSE:1]]여호와는 나의 목자시니 내게 부족함이 없으리로다\n\n[[VERSE:2]]그가 나를 푸른 풀밭에 누이시며 쉴 만한 물 가로 인도하시는도다',
    audioUrl: null,
    loading: false,
};

const Reader = () => {
    const [fontSize, setFontSize] = useState(16);
    const [viewingDay, setViewingDay] = useState(210);
    const noop = () => {};
    return (
        <div className="min-h-screen bg-slate-50 font-sans">
            <DashboardHeader
                handleLogout={noop} streak={32} talent={80}
                setShowAchievements={noop} setShowDateSettings={noop} setShowCalendar={noop}
                setShowReadingGuide={noop} planTypeName="성경통독 114" versionName="개역개정"
                handleChangeVersionStart={noop} setView={next => { if (next === 'church_admin') window.location.search = '?view=coAdmin'; }}
                isChurchAdmin={false} isCoAdmin
            />
            <main className="mx-auto w-full max-w-3xl space-y-6 px-4 pb-12 pt-3">
                <BibleReader
                    verseData={VERSE} viewingDay={viewingDay} setViewingDay={setViewingDay}
                    currentUser={{ ...signedInCoAdmin, planId: '1year_revised' }} showGuide={false} daysRemaining={155}
                    handleChangeVersionStart={noop} getEncouragementMessage={() => '🔥 32일 연속 읽기 중이에요'}
                    fontSize={fontSize} setFontSize={setFontSize}
                    isSpeaking={false} isPaused={false} ttsSpeed={1} handleSpeedChange={noop}
                    handleSpeak={noop} handleStop={noop} availableVoices={[]} selectedVoiceURI=""
                    setSelectedVoiceURI={noop} activeChunkIndex={-1} jumpToChunk={noop}
                    hasReadToday={false} readSubmitting={false} handleRead={noop}
                />
            </main>
        </div>
    );
};

const Preview = () => {
    if (view === 'reader') return <Reader />;
    const adminUser = view === 'coAdmin' ? buildCoAdminViewUser(signedInCoAdmin, '시험교회') : primaryUser;
    return <ChurchAdminView currentUser={adminUser} handleLogout={() => {}} onBack={() => { if (view === 'coAdmin') window.location.search = '?view=reader'; }} />;
};

ReactDOM.createRoot(document.getElementById('root')).render(<Preview />);
