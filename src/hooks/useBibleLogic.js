import { useEffect, useCallback, useRef, useState } from 'react';
import { calculateSubgroupStats } from '../utils/statsUtils';
import { belongsToDepartment } from '../utils/memberships';

// Sub-hooks
import { useBibleContent } from './useBibleContent';
import { useMemos } from './useMemos';
import { useDepartment } from './useDepartment';
import { useUserBibleActions } from './useUserBibleActions';

export const useBibleLogic = (currentUser, setCurrentUser, view, communities, onReadComplete) => {
    const communityRequestRef = useRef(0);
    const userDataRequestRef = useRef(0);
    const [communityRefreshNonce, setCommunityRefreshNonce] = useState(0);
    const requestCommunityRefresh = useCallback(() => {
        setCommunityRefreshNonce(value => value + 1);
    }, []);
    // 1. Content Hook
    const {
        verseData, setVerseData, viewingDay, setViewingDay, loadContent
    } = useBibleContent(currentUser);

    // 2. Community & Stats Hook
    const {
        subgroupStats, setSubgroupStats, departmentMembers, setDepartmentMembers,
        allMembersForRace, setAllMembersForRace, announcement, loadAnnouncement,
        kakaoLink, loadKakaoLink, setKakaoLink,
        loadAllMembers
    } = useDepartment(currentUser);

    // 3. User Actions Hook
    const {
        hasReadToday, setHasReadToday,
        showConfetti, setShowConfetti, levelUpToast, setLevelUpToast,
        bonusToast, setBonusToast, completionSummary, setCompletionSummary,
        newAchievement, setNewAchievement,
        readSubmitting, restartSubmitting,
        handleRead, handleRestart, changeStartDate, checkAchievements
    } = useUserBibleActions(
        currentUser, setCurrentUser,
        setViewingDay,
        viewingDay,
        onReadComplete,
        requestCommunityRefresh,
    );

    // 4. Memos Hook
    const {
        memos,
        setMemos,
        memoLoadError,
        memoMigrating,
        loadMemos,
        saveMemo,
    } = useMemos(currentUser);

    // [Effect 1] Load Bible Content when viewingDay changes
    useEffect(() => {
        if (view !== 'dashboard' || !currentUser || viewingDay === null) return;
        loadContent(viewingDay);
    }, [view, currentUser?.uid, viewingDay, currentUser?.planId, currentUser?.dayOffset, loadContent]);

    // [Effect 2] 활동 공동체 전용 데이터. 공동체를 빠르게 바꿔도 이전
    // 요청 결과가 새 화면을 덮지 않도록 요청 세대를 확인한다.
    useEffect(() => {
        if (view !== 'dashboard' || !currentUser) return;

        if (viewingDay === null) {
            setViewingDay(currentUser.currentDay || 1);
        }

        const requestId = ++communityRequestRef.current;
        const isCurrentRequest = () => requestId === communityRequestRef.current;
        setAllMembersForRace([]);
        setDepartmentMembers([]);
        setSubgroupStats({});

        const loadCommunityData = async () => {
            const allMembers = await loadAllMembers();
            if (!isCurrentRequest()) return;
            setAllMembersForRace(allMembers);
            if (allMembers && allMembers.length > 0) {
                setSubgroupStats(calculateSubgroupStats(allMembers, communities));
                if (currentUser.departmentId) {
                    const myCommMembers = allMembers.filter(m => belongsToDepartment(m, currentUser.departmentId));
                    setDepartmentMembers(myCommMembers);
                } else setDepartmentMembers(allMembers);
            }
        };

        void loadCommunityData();
        void loadAnnouncement();
        void loadKakaoLink();
        return () => {
            if (communityRequestRef.current === requestId) communityRequestRef.current += 1;
        };
    }, [
        view,
        currentUser?.uid,
        currentUser?.churchId,
        currentUser?.departmentId,
        communityRefreshNonce,
        loadAllMembers, loadAnnouncement, loadKakaoLink,
        setAllMembersForRace, setSubgroupStats, setDepartmentMembers,
    ]);

    // [Effect 3] 사용자 공통 메모. 읽기 달력은 사용자가 열 때만 별도로 불러온다.
    useEffect(() => {
        if (view !== 'dashboard' || !currentUser?.uid) return;
        const uid = currentUser.uid;
        const requestId = ++userDataRequestRef.current;
        const loadUserData = async () => {
            try {
                await loadMemos(uid);
            } catch {
                // useMemos가 빈 상태로 복구하고 memoLoadError를 노출한다.
            }
        };

        void loadUserData();
        return () => {
            if (userDataRequestRef.current === requestId) userDataRequestRef.current += 1;
        };
    }, [view, currentUser?.uid, loadMemos]);

    // [Effect 4] Recompute subgroup stats when members OR communities change
    // communities arrives async after allMembersForRace, so this handles the timing gap
    useEffect(() => {
        if (!allMembersForRace || allMembersForRace.length === 0) return;
        setSubgroupStats(calculateSubgroupStats(allMembersForRace, communities));
    }, [allMembersForRace, communities, setSubgroupStats]);

    // 앱을 켜 둔 채 자정을 넘기면 '오늘 읽기 완료' 단추가 다시 나오게 날짜를 살핀다.
    const [today, setToday] = useState(() => new Date().toDateString());
    useEffect(() => {
        const check = () => setToday(new Date().toDateString());
        const timer = setInterval(check, 60_000);
        document.addEventListener('visibilitychange', check);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
        };
    }, []);

    // Check if user has read today
    useEffect(() => {
        if (currentUser && currentUser.lastReadDate === today) {
            setHasReadToday(true);
        } else {
            setHasReadToday(false);
        }
    }, [currentUser, today, setHasReadToday]);

    return {
        // States
        verseData, setVerseData,
        subgroupStats, setSubgroupStats,
        departmentMembers, setDepartmentMembers,
        allMembersForRace, setAllMembersForRace,
        memos, setMemos,
        memoLoadError,
        memoMigrating,
        announcement,
        kakaoLink,
        viewingDay, setViewingDay,
        hasReadToday, setHasReadToday,

        // UI States
        showConfetti, setShowConfetti,
        levelUpToast, setLevelUpToast,
        bonusToast, setBonusToast,
        completionSummary, setCompletionSummary,
        newAchievement, setNewAchievement,
        readSubmitting,
        restartSubmitting,

        // Actions
        handleRead,
        saveMemo: (readCount, day, memoText, onComplete) =>
            saveMemo(readCount, day, memoText, verseData?.subtitle, checkAchievements, onComplete),
        handleRestart,
        changeStartDate,

        // Data Loaders
        loadAllMembers,
        loadMemos,
        loadAnnouncement,
        loadKakaoLink,
        setKakaoLink // 셋터도 추가 (관리자용)
    };
};
