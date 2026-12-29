import React, { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { auth, authReady, db } from '../utils/firebase';
import OrgEditor from './OrgEditor';
import ReadingGuideModal from './modals/ReadingGuideModal';
import SocialLoginTransitionModal from './modals/SocialLoginTransitionModal';
import ChurchPicker from './ChurchPicker';
import { getChurchDirectory, getLastChurch, saveLastChurch } from '../utils/churchDirectory';
import { UNAFFILIATED_CHURCH_ID, UNAFFILIATED_CHURCH_NAME } from '../data/constants';
import { getGuestState } from '../utils/guestStorage';
import { GuardianConsent, PolicyConsent, PolicyDialog } from './policies';
import { SERVICE_POLICIES, createEmptyPolicyConsents, isPolicyConsentComplete } from '../data/servicePolicies';
import { validateSignupConsent } from '../utils/signupConsent';
import { normalizeChurchEntryCode } from '../utils/entryCode';
import { KAKAO_RETURNING_KEY } from '../utils/kakaoAuth';
import {
    clearLoginTransitionPending,
    hasPendingLoginTransition,
    markLoginTransitionPending,
} from '../utils/loginTransition';
import {
    dismissSocialLoginTransition,
    shouldShowSocialLoginTransition,
} from '../utils/socialLoginTransition';
import IntroVideoCard from './IntroVideoCard';
import NationalReadingRanking from './NationalReadingRanking';
import { FourTimesSection, HowToReadSection, TodayReadingCard } from './LandingSections';
import MobileSessionNotice from './MobileSessionNotice';
import { normalizePublicNationalRankingSnapshot } from '../utils/publicNationalRanking';
import { getAuthSessionValue } from '../utils/authSessionStorage';
import { detectMobileSessionContext, isInAppBrowserContext } from '../utils/mobileSessionContext';

const DemoTour = lazy(() => import('./DemoTour'));

const MEMBER_LOGIN_RECHECK_MESSAGE = '이름·생년월일·비밀번호를 다시 확인해주세요. 계속 안 되면 비밀번호 찾기·문의를 눌러 도움을 받으세요.';

const isPendingKakaoLoginReturn = () => {
    if (typeof window === 'undefined') return false;
    try {
        if (hasPendingLoginTransition()) return true;
        const params = new URLSearchParams(window.location.search);
        const hasCallback = params.has('code') || params.has('error');
        return hasCallback && getAuthSessionValue(KAKAO_RETURNING_KEY) === 'pending';
    } catch {
        return false;
    }
};

// ─── Input style helper ────────────────────────────────────────────────────────
const inputCls = "w-full bg-cream border border-hairline rounded-lg px-3.5 py-3 text-sm text-ink placeholder-ink/40 focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent/60 transition-all font-sans";

// ─── Main LoginView ────────────────────────────────────────────────────────────
const LoginView = ({
    onMemberLogin,
    onChurchAdminLogin,
    onGoogleAdminLogin,
    onMemberSignup,
    onPersonalSignup,
    onGooglePersonalSignup,
    onKakaoStart,
    onChurchAdminSignup,
    onGoogleAdminSignupStart,
    onKakaoAdminSignupStart,
    onGoogleAdminSignupCancel,
    initialKakaoAdminSignup = null,
    errorMsg,
    setErrorMsg,
    presetChurchId,
    initialTab = 'member',
    onLoginTransitionChange = () => {},
}) => {
    // Tab: 'member' | 'admin' | 'memberSignup' | 'adminSignup'
    const [activeTab, setActiveTab] = useState(initialTab);
    const [signupStep, setSignupStep] = useState(1);
    const [showDemoTour, setShowDemoTour] = useState(false);
    const [showReadingGuide, setShowReadingGuide] = useState(false);
    const [showExistingMemberNotice, setShowExistingMemberNotice] = useState(
        () => shouldShowSocialLoginTransition('landing'),
    );
    const [openPublicPolicyId, setOpenPublicPolicyId] = useState(null);
    const pendingKakaoReturnRef = useRef(isPendingKakaoLoginReturn());
    const setLoginTransitioning = value => {
        const pending = Boolean(value);
        if (pending) markLoginTransitionPending();
        else clearLoginTransitionPending();
        onLoginTransitionChange(pending);
    };

    // Platform stats (Firestore)
    const [stats, setStats] = useState({
        total_churches: 0,
        total_readers: 0,
        finished_total: 0,
        chapters_read_today: 0,
    });
    const [statsLoading, setStatsLoading] = useState(true);
    const [nationalRanking, setNationalRanking] = useState([]);
    const [showRanking, setShowRanking] = useState(false);

    useEffect(() => {
        if (!db) {
            setStatsLoading(false);
            return;
        }
        const today = new Date().toDateString();
        // settings/platformStats는 미인증 공개 읽기 허용 (Firestore 룰)
        db.collection('settings').doc('platformStats').get()
            .then(doc => {
                if (doc.exists) {
                    const d = doc.data();
                    setStats({
                        total_churches: d.total_churches || 0,
                        total_readers: d.total_readers || 0,
                        finished_total: d.finished_total || 0,
                        chapters_read_today: d.today_date === today ? (d.readers_today || 0) : 0,
                    });
                    setNationalRanking(normalizePublicNationalRankingSnapshot(d));
                } else {
                    // platformStats 없으면 공개 디렉토리로 교회 수만 추정
                    // (churches 컬렉션은 Phase 3부터 미인증 read 불가)
                    return getChurchDirectory()
                        .then(list => setStats(prev => ({ ...prev, total_churches: list.filter(c => !c.hidden).length })))
                        .catch(() => {});
                }
            })
            .catch(() => {
                // 실패 시 디렉토리로 교회 수만 추정
                return getChurchDirectory()
                    .then(list => setStats(prev => ({ ...prev, total_churches: list.filter(c => !c.hidden).length })))
                    .catch(() => {});
            })
            .finally(() => setStatsLoading(false));
    }, []);

    // Login form state
    const [loginName, setLoginName] = useState('');
    const [loginBirthdate, setLoginBirthdate] = useState('');
    const [loginChurchId, setLoginChurchId] = useState('');
    const [loginPhone4, setLoginPhone4] = useState('');
    const [loginEmail, setLoginEmail] = useState('');
    const [loginPw, setLoginPw] = useState('');

    // Member signup state
    const [mName, setMName] = useState('');
    const [mBirthdate, setMBirthdate] = useState('');
    const [mPw, setMPw] = useState('');
    const [mPwConfirm, setMPwConfirm] = useState('');
    const [mChurchId, setMChurchId] = useState('');
    const [mChurchCode, setMChurchCode] = useState('');
    const [showMemberEntryCode, setShowMemberEntryCode] = useState(false);
    const [mPhone4, setMPhone4] = useState('');
    const [mPolicyConsents, setMPolicyConsents] = useState(() => createEmptyPolicyConsents('member'));
    const [mGuardianConsent, setMGuardianConsent] = useState(null);

    const [personalMethod, setPersonalMethod] = useState('choice');
    const [pName, setPName] = useState('');
    const [pBirthdate, setPBirthdate] = useState('');
    const [pPhone4, setPPhone4] = useState('');
    const [pPw, setPPw] = useState('');
    const [pPwConfirm, setPPwConfirm] = useState('');
    const [pPolicyConsents, setPPolicyConsents] = useState(() => createEmptyPolicyConsents('personal'));
    const [pGuardianConsent, setPGuardianConsent] = useState(null);
    const [googlePersonalLoading, setGooglePersonalLoading] = useState(false);
    const [kakaoLoading, setKakaoLoading] = useState(false);

    // Admin signup state
    const [aName, setAName] = useState('');
    const [aEmail, setAEmail] = useState('');
    const [aPw, setAPw] = useState('');
    const [aPwConfirm, setAPwConfirm] = useState('');
    const [aChurchName, setAChurchName] = useState('');
    const [aPastorName, setAPastorName] = useState('');
    const [aDenomination, setADenomination] = useState('');
    const [aChurchCode, setAChurchCode] = useState('');
    const [aPolicyConsents, setAPolicyConsents] = useState(() => createEmptyPolicyConsents('communityAdmin'));
    const [aAgeConfirmed14Plus, setAAgeConfirmed14Plus] = useState(false);
    const [orgComms, setOrgComms] = useState([{ id: 'comm_0', name: '', subgroups: [] }]);

    const [loading, setLoading] = useState(false);
    const [googleAdminLoading, setGoogleAdminLoading] = useState(false);
    const [googleAdminSignupLoading, setGoogleAdminSignupLoading] = useState(false);
    const [kakaoAdminSignupLoading, setKakaoAdminSignupLoading] = useState(false);
    const [googleAdminSignupProfile, setGoogleAdminSignupProfile] = useState(null);
    const [guestMigrationPreview, setGuestMigrationPreview] = useState(null);

    useEffect(() => {
        if (!pendingKakaoReturnRef.current || !errorMsg) return;
        pendingKakaoReturnRef.current = false;
        setLoginTransitioning(false);
    }, [errorMsg]);

    // 첫 화면 입구 선택: 'entry'(교회와 함께 / 혼자 읽기 카드) → 'form'(로그인 폼).
    // 재방문자는 preselect(URL 파라미터·최근 교회)가 있으면 바로 'form'으로 건너뛴다.
    const [memberStep, setMemberStep] = useState('entry');
    const [directory, setDirectory] = useState([]);

    const isRestrictedInAppBrowser = isInAppBrowserContext(detectMobileSessionContext());
    const [loginUrlCopied, setLoginUrlCopied] = useState(false);
    const [loginUrlCopyError, setLoginUrlCopyError] = useState('');
    const showGooglePopupHelp = /팝업이 막혔어요/.test(errorMsg || '');
    const copyLoginUrl = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            setLoginUrlCopied(true);
        } catch {
            setLoginUrlCopyError('주소를 복사하지 못했어요. 브라우저 주소창에서 직접 복사해 주세요.');
        }
    };
    const openLoginInBrowser = () => window.open(window.location.href, '_blank', 'noopener,noreferrer');
    const activeTabRef = useRef(activeTab);
    const googleAdminSignupCancelRef = useRef(null);
    activeTabRef.current = activeTab;
    const cardTitleRef = useRef(null);
    const viewMountedRef = useRef(false);
    const kakaoStartRef = useRef(null);
    const [startHighlighted, setStartHighlighted] = useState(false);

    // 첫 화면과 등록·가입 화면은 서로 통째로 바뀌므로, 첫 렌더를 뺀 탭 전환에서 맨 위로 올린다.
    useEffect(() => {
        if (!viewMountedRef.current) { viewMountedRef.current = true; return; }
        // smooth 스크롤은 탭 전환 직후 레이아웃 재계산에 끊길 수 있어 즉시 이동한다.
        const timerId = window.setTimeout(() => {
            window.scrollTo({ top: 0, behavior: 'auto' });
            cardTitleRef.current?.focus({ preventScroll: true });
        }, 80);
        return () => window.clearTimeout(timerId);
    }, [activeTab]);

    useEffect(() => {
        if (!startHighlighted) return undefined;
        const timerId = window.setTimeout(() => setStartHighlighted(false), 1800);
        return () => window.clearTimeout(timerId);
    }, [startHighlighted]);

    const goToStartButtons = () => {
        kakaoStartRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
        kakaoStartRef.current?.focus({ preventScroll: true });
        setStartHighlighted(true);
    };

    useEffect(() => {
        const nextTab = initialTab || 'member';
        activeTabRef.current = nextTab;
        setActiveTab(nextTab);
    }, [initialTab]);

    useEffect(() => {
        if (!initialKakaoAdminSignup || typeof initialKakaoAdminSignup !== 'object') return;
        const draft = initialKakaoAdminSignup.draft && typeof initialKakaoAdminSignup.draft === 'object'
            ? initialKakaoAdminSignup.draft
            : {};
        if (initialKakaoAdminSignup.uid && initialKakaoAdminSignup.provider === 'kakao.com') {
            setGoogleAdminSignupProfile({
                provider: 'kakao.com',
                uid: String(initialKakaoAdminSignup.uid),
                email: String(initialKakaoAdminSignup.email || ''),
                name: String(initialKakaoAdminSignup.name || ''),
            });
        } else {
            setGoogleAdminSignupProfile(null);
        }
        setActiveTab('adminSignup');
        setSignupStep(1);
        setAName(String(draft.name || initialKakaoAdminSignup.name || ''));
        setAEmail(String(draft.contactEmail || initialKakaoAdminSignup.email || ''));
        setAChurchName(String(draft.churchName || ''));
        setAPastorName(String(draft.pastorName || ''));
        setADenomination(String(draft.denomination || ''));
        setAChurchCode(String(draft.churchCode || ''));
        if (draft.policyConsents && typeof draft.policyConsents === 'object') {
            setAPolicyConsents(draft.policyConsents);
        }
        setAAgeConfirmed14Plus(draft.ageConfirmed14Plus === true);
        if (Array.isArray(draft.orgComms) && draft.orgComms.length > 0) setOrgComms(draft.orgComms);
    }, [initialKakaoAdminSignup]);

    useEffect(() => {
        if (activeTab !== 'memberSignup' && activeTab !== 'personalSignup') return;
        const guest = getGuestState();
        setGuestMigrationPreview(!guest.migratedAt && guest.readDates.length > 0 ? guest : null);
    }, [activeTab]);

    // Firebase가 틀린 비밀번호도 invalid-credential로 묶어 반환할 수 있으므로
    // 기존 회원을 "미등록"이라고 단정하지 않고 입력값 재확인과 도움 경로를 안내한다.
    useEffect(() => {
        if (activeTab !== 'member') return;
        if ([
            "등록되지 않은 사용자입니다. 개인 계정으로 전환하셨다면 첫 화면 '시작하기'에서 로그인해주세요.",
            '비밀번호가 틀렸습니다.',
        ].includes(errorMsg)) {
            setErrorMsg(MEMBER_LOGIN_RECHECK_MESSAGE);
        }
    }, [activeTab, errorMsg, setErrorMsg]);

    // URL 파라미터와 최근 교회는 첫 화면을 건너뛰지 않고 안내 뱃지로만 기억한다.
    useEffect(() => {
        let alive = true;
        getChurchDirectory()
            .then(dir => {
                if (!alive) return;
                setDirectory(dir);
                let preset = null;
                if (presetChurchId) {
                    preset = dir.find(c => c.id === presetChurchId) || null;
                }
                if (!preset) {
                    const last = getLastChurch();
                    if (last?.id === UNAFFILIATED_CHURCH_ID) {
                        preset = { id: UNAFFILIATED_CHURCH_ID, name: UNAFFILIATED_CHURCH_NAME };
                    } else if (last?.id) {
                        preset = dir.find(c => c.id === last.id) || null;
                    }
                }
                if (preset) {
                    setLoginChurchId(preset.id);
                    setMChurchId(preset.id);
                }
            })
            .catch(() => {});
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [presetChurchId]);

    const clearError = () => setErrorMsg('');

    const closeExistingMemberNotice = () => {
        dismissSocialLoginTransition('landing');
        setShowExistingMemberNotice(false);
    };

    const startSocialConnectionFromNotice = handler => {
        setShowExistingMemberNotice(false);
        handler();
    };

    const resetGoogleAdminSignupLocalState = () => {
        setGoogleAdminSignupProfile(null);
        setAName('');
        setAEmail('');
        setAPw('');
        setAPwConfirm('');
    };

    const cancelGoogleAdminSignupAndClear = async ({ allowWithoutProfile = false } = {}) => {
        if (googleAdminSignupCancelRef.current) {
            return googleAdminSignupCancelRef.current;
        }
        if (!allowWithoutProfile && !googleAdminSignupProfile && !initialKakaoAdminSignup) return;

        const cancellation = (async () => {
            setLoading(true);
            setGoogleAdminSignupLoading(true);
            try {
                if (typeof onGoogleAdminSignupCancel === 'function') {
                    await onGoogleAdminSignupCancel();
                }
            } catch (err) {
                console.error('구글 공동체 등록 취소 처리 실패:', err);
            } finally {
                resetGoogleAdminSignupLocalState();
                setGoogleAdminSignupLoading(false);
                setLoading(false);
            }
        })();
        googleAdminSignupCancelRef.current = cancellation;
        try {
            return await cancellation;
        } finally {
            if (googleAdminSignupCancelRef.current === cancellation) {
                googleAdminSignupCancelRef.current = null;
            }
        }
    };

    // 탭을 먼저 벗어난 뒤 늦게 Google profile이 도착해도 즉시 가입 흐름을 취소한다.
    // 최종 가입 성공으로 LoginView가 언마운트되는 경우에는 cleanup을 두지 않고 백엔드가 종료한다.
    useEffect(() => {
        if (activeTab !== 'adminSignup' && googleAdminSignupProfile) {
            void cancelGoogleAdminSignupAndClear();
        }
        // cancel ref가 activeTab/profile의 연속 변경에서 중복 취소를 막는다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeTab, googleAdminSignupProfile]);

    const selectUnaffiliatedChurch = () => {
        const church = { id: UNAFFILIATED_CHURCH_ID, name: UNAFFILIATED_CHURCH_NAME };
        setLoginChurchId(church.id);
        setMChurchId(church.id);
        saveLastChurch(church);
        setMemberStep('form');
        clearError();
    };

    // 입구 화면의 교회 검색에서 교회를 고르면 로그인/가입 양쪽 컨텍스트에 반영하고 폼으로 진입.
    const selectChurchById = (id) => {
        if (!id) return;
        setLoginChurchId(id);
        setMChurchId(id);
        const c = directory.find(x => x.id === id);
        if (c) saveLastChurch({ id: c.id, name: c.name });
        setMemberStep('form');
        clearError();
    };

    // "변경" — 입구 선택으로 되돌리기 (선택 컨텍스트 초기화)
    const resetEntryChoice = () => {
        setLoginChurchId('');
        setMChurchId('');
        setMemberStep('entry');
        setActiveTab('member');
        clearError();
    };

    const churchNameOf = (id) => {
        if (id === UNAFFILIATED_CHURCH_ID) return UNAFFILIATED_CHURCH_NAME;
        return directory.find(c => c.id === id)?.name || getLastChurch()?.name || '선택한 교회';
    };

    const isLoginUnaffiliated = loginChurchId === UNAFFILIATED_CHURCH_ID;
    const isSignupUnaffiliated = mChurchId === UNAFFILIATED_CHURCH_ID;

    const attachGuardianConsent = (policyConsents, guardian) => ({
        ...policyConsents,
        ...(guardian ? { childGuardian: guardian } : {}),
    });

    const memberConsentPayload = () => attachGuardianConsent(mPolicyConsents, mGuardianConsent);
    const personalConsentPayload = () => attachGuardianConsent(pPolicyConsents, pGuardianConsent);
    const memberConsentReady = validateSignupConsent({ birthdate: mBirthdate, consents: memberConsentPayload(), audience: 'member' }).ok;
    const personalConsentReady = validateSignupConsent({ birthdate: pBirthdate, consents: personalConsentPayload(), audience: 'personal' }).ok;
    const adminConsentReady = isPolicyConsentComplete(aPolicyConsents, 'communityAdmin') && aAgeConfirmed14Plus;

    const handleMemberLogin = async (e) => {
        e.preventDefault();
        if (!loginName.trim() || !loginBirthdate.trim() || !loginChurchId || !loginPw.trim()) { setErrorMsg('모든 항목을 입력해주세요.'); return; }
        // 1956-03-15 / 1956.03.15 같은 구분자는 걷어내고, 자릿수가 다르면 미등록 오류 대신 형식 안내를 먼저 준다.
        const loginBirthdateDigits = loginBirthdate.replace(/\D/g, '');
        if (!/^\d{8}$/.test(loginBirthdateDigits)) {
            setErrorMsg('생년월일은 연도부터 8자리 숫자로 입력해주세요. (예: 1956년 3월 15일 → 19560315)');
            return;
        }
        if (isLoginUnaffiliated && !/^\d{4}$/.test(loginPhone4.trim())) { setErrorMsg('전화번호 뒤 4자리를 입력해주세요.'); return; }
        setLoading(true);
        setLoginTransitioning(true);
        let didLogin = false;
        try {
            didLogin = await onMemberLogin(loginName.trim(), loginBirthdateDigits, loginPw, loginChurchId, loginPhone4.trim()) === true;
        } finally {
            if (!didLogin) setLoginTransitioning(false);
            setLoading(false);
        }
    };

    const handleAdminLogin = async (e) => {
        e.preventDefault();
        if (!loginEmail.trim() || !loginPw.trim()) { setErrorMsg('이메일과 비밀번호를 입력해주세요.'); return; }
        setLoading(true);
        setLoginTransitioning(true);
        let didLogin = false;
        try {
            didLogin = await onChurchAdminLogin(loginEmail.trim(), loginPw) === true;
        } finally {
            if (!didLogin) setLoginTransitioning(false);
            setLoading(false);
        }
    };

    const handleGoogleAdminLogin = async () => {
        clearError();
        setLoading(true);
        setGoogleAdminLoading(true);
        setLoginTransitioning(true);
        let didLogin = false;
        try {
            didLogin = await onGoogleAdminLogin() === true;
        } finally {
            if (!didLogin) setLoginTransitioning(false);
            setGoogleAdminLoading(false);
            setLoading(false);
        }
    };

    const handleGoogleAdminSignupStart = async () => {
        clearError();
        setLoading(true);
        setGoogleAdminSignupLoading(true);
        try {
            const profile = await onGoogleAdminSignupStart();
            if (!profile) return;
            if (activeTabRef.current !== 'adminSignup') {
                await cancelGoogleAdminSignupAndClear({ allowWithoutProfile: true });
                return;
            }
            if (!profile.uid || !profile.email) {
                await cancelGoogleAdminSignupAndClear({ allowWithoutProfile: true });
                setErrorMsg('구글 계정 정보를 확인하지 못했습니다. 다시 시도해주세요.');
                return;
            }
            const normalizedProfile = {
                provider: 'google.com',
                uid: String(profile.uid),
                email: String(profile.email),
                name: String(profile.name || ''),
            };
            setGoogleAdminSignupProfile(normalizedProfile);
            setAName(normalizedProfile.name);
            setAEmail(normalizedProfile.email);
            setAPw('');
            setAPwConfirm('');
        } finally {
            setGoogleAdminSignupLoading(false);
            setLoading(false);
        }
    };

    const handleKakaoAdminSignupStart = async () => {
        clearError();
        setLoading(true);
        setKakaoAdminSignupLoading(true);
        try {
            await onKakaoAdminSignupStart?.({
                name: aName,
                contactEmail: aEmail,
                churchName: aChurchName,
                pastorName: aPastorName,
                denomination: aDenomination,
                churchCode: aChurchCode,
                policyConsents: aPolicyConsents,
                ageConfirmed14Plus: aAgeConfirmed14Plus,
                orgComms,
            });
        } finally {
            setKakaoAdminSignupLoading(false);
            setLoading(false);
        }
    };

    const handleMemberSignup = async (e) => {
        e.preventDefault();
        if (!mName.trim() || !mBirthdate.trim() || !mPw || !mChurchId || (!isSignupUnaffiliated && !mChurchCode.trim())) { setErrorMsg('모든 항목을 입력해주세요.'); return; }
        const mBirthdateDigits = mBirthdate.replace(/\D/g, '');
        if (!isValidBirthdate(mBirthdateDigits)) {
            setErrorMsg('생년월일은 연도부터 8자리 숫자로 입력해주세요. (예: 1956년 3월 15일 → 19560315)');
            return;
        }
        const consentResult = validateSignupConsent({ birthdate: mBirthdateDigits, consents: memberConsentPayload(), audience: 'member' });
        if (!consentResult.ok) { setErrorMsg('생년월일과 필수 동의 항목을 확인해주세요. 만 14세 미만은 보호자 동의가 필요합니다.'); return; }
        if (isSignupUnaffiliated && !/^\d{4}$/.test(mPhone4.trim())) { setErrorMsg('전화번호 뒤 4자리를 입력해주세요.'); return; }
        if (mPw !== mPwConfirm) { setErrorMsg('비밀번호가 일치하지 않습니다.'); return; }
        if (mPw.length < 6) { setErrorMsg('비밀번호는 6자리 이상이어야 합니다.'); return; }
        setLoading(true);
        await onMemberSignup({
            name: mName.trim(),
            birthdate: mBirthdateDigits,
            password: mPw,
            churchId: mChurchId,
            churchCode: mChurchCode.trim(),
            phone4: mPhone4.trim(),
            consents: memberConsentPayload(),
        });
        setLoading(false);
    };

    const isValidBirthdate = value => {
        if (!/^\d{8}$/.test(value)) return false;
        const year = Number(value.slice(0, 4));
        const month = Number(value.slice(4, 6));
        const day = Number(value.slice(6, 8));
        const date = new Date(year, month - 1, day);
        return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    };

    const handlePersonalSignup = async (e) => {
        e.preventDefault();
        if (!pName.trim() || !isValidBirthdate(pBirthdate) || !/^\d{4}$/.test(pPhone4) || !pPw) {
            setErrorMsg('이름, 생년월일 8자리, 전화번호 뒤 4자리를 정확히 입력해주세요.'); return;
        }
        if (pPw.length < 6) { setErrorMsg('비밀번호는 6자리 이상이어야 합니다.'); return; }
        if (pPw !== pPwConfirm) { setErrorMsg('비밀번호가 일치하지 않습니다.'); return; }
        const consentResult = validateSignupConsent({ birthdate: pBirthdate, consents: personalConsentPayload(), audience: 'personal' });
        if (!consentResult.ok) { setErrorMsg('필수 동의 항목을 확인해주세요. 만 14세 미만은 보호자 동의가 필요합니다.'); return; }
        setLoading(true);
        try { await onPersonalSignup({ name: pName.trim(), birthdate: pBirthdate, phone4: pPhone4, password: pPw, consents: personalConsentPayload() }); }
        finally { setLoading(false); }
    };

    const handleGoogleAccountStart = async () => {
        clearError(); setLoading(true); setGooglePersonalLoading(true);
        setLoginTransitioning(true);
        let didLogin = false;
        try { didLogin = await onGooglePersonalSignup() === true; }
        finally {
            if (!didLogin) setLoginTransitioning(false);
            setGooglePersonalLoading(false);
            setLoading(false);
        }
    };

    const handleGooglePersonalSignup = async () => {
        const consentResult = validateSignupConsent({ birthdate: pBirthdate, consents: personalConsentPayload(), audience: 'personal' });
        if (!consentResult.ok) { setErrorMsg('생년월일과 필수 동의 항목을 확인해주세요. 만 14세 미만은 보호자 동의가 필요합니다.'); return; }
        clearError(); setLoading(true); setGooglePersonalLoading(true);
        try { await onGooglePersonalSignup({ birthdate: pBirthdate, consents: personalConsentPayload() }); }
        finally { setGooglePersonalLoading(false); setLoading(false); }
    };

    const handleKakaoAccountStart = async () => {
        clearError(); setLoading(true); setKakaoLoading(true);
        setLoginTransitioning(true);
        try { await onKakaoStart(); }
        finally { setKakaoLoading(false); setLoading(false); }
    };

    const handleKakaoStart = async () => {
        const consentResult = validateSignupConsent({ birthdate: pBirthdate, consents: personalConsentPayload(), audience: 'personal' });
        if (!consentResult.ok) { setErrorMsg('생년월일과 필수 동의 항목을 확인해주세요. 만 14세 미만은 보호자 동의가 필요합니다.'); return; }
        clearError(); setLoading(true); setKakaoLoading(true);
        setLoginTransitioning(true);
        try { await onKakaoStart({ birthdate: pBirthdate, consents: personalConsentPayload() }); }
        finally { setKakaoLoading(false); setLoading(false); }
    };

    const handleGuestLogin = async () => {
        setLoading(true);
        clearError();
        try {
            await authReady;
            await auth.signInAnonymously();
        } catch (err) {
            console.error('게스트 로그인 실패:', err);
            if (err?.code === 'auth/operation-not-allowed') {
                setErrorMsg('잠시 후 다시 시도해주세요. 문제가 계속되면 관리자에게 알려주세요.');
            } else {
                setErrorMsg('게스트 모드로 들어가지 못했습니다. 잠시 후 다시 시도해주세요.');
            }
        } finally {
            setLoading(false);
        }
    };

    const handleAdminStep1 = (e) => {
        e.preventDefault();
        const isSocialSignup = !!googleAdminSignupProfile;
        if (!isSocialSignup) {
            setErrorMsg('카카오 또는 구글 계정을 먼저 확인해주세요.');
            return;
        }
        if (!aName.trim() || !aEmail.trim() || !aChurchName.trim() || !aPastorName.trim() || !aChurchCode.trim()
            || !googleAdminSignupProfile.uid) {
            setErrorMsg('모든 항목을 입력해주세요.');
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aEmail.trim())) { setErrorMsg('연락받을 수 있는 이메일을 정확히 입력해주세요.'); return; }
        if (!normalizeChurchEntryCode(aChurchCode)) {
            setErrorMsg('교회 입장코드는 4~128자로 입력해주세요.');
            return;
        }
        const consentResult = validateSignupConsent({
            birthdate: null,
            consents: aPolicyConsents,
            audience: 'communityAdmin',
            ageConfirmed14Plus: aAgeConfirmed14Plus,
        });
        if (!consentResult.ok) { setErrorMsg('만 14세 이상 확인과 필수 정책 동의가 필요합니다.'); return; }
        clearError(); setSignupStep(2);
    };

    const handleAdminSignupFinal = async () => {
        const getSubName = (s) => (typeof s === 'string' ? s : s.name);
        const getSubId = (s) => (typeof s === 'string' ? null : s.id);
        const validComms = orgComms.filter(c => c.name.trim()).map((c, departmentIndex) => ({
            id: c.id, name: c.name.trim(),
            subgroups: c.subgroups
                .filter(s => getSubName(s).trim())
                .map((s, subgroupIndex) => ({
                    id: getSubId(s) || `sub_${Date.now().toString(36)}_${departmentIndex}_${subgroupIndex}`,
                    name: getSubName(s).trim(),
                })),
        }));
        if (validComms.length === 0) { setErrorMsg('최소 하나의 부서를 추가해주세요.'); return; }
        setLoading(true);
        try {
            const result = await onChurchAdminSignup({
                name: aName.trim(),
                email: googleAdminSignupProfile?.email || aEmail.trim(),
                contactEmail: aEmail.trim().toLowerCase(),
                password: null,
                churchName: aChurchName.trim(),
                pastorName: aPastorName.trim(),
                denomination: aDenomination.trim(),
                churchCode: normalizeChurchEntryCode(aChurchCode),
                departments: validComms,
                googleProfile: googleAdminSignupProfile,
                ageConfirmed14Plus: aAgeConfirmed14Plus,
                consents: aPolicyConsents,
            });
            if (result?.resetGoogleProfile) {
                // 백엔드가 이미 해당 Google 흐름을 종료했다. cancel callback은 오류문구까지 지우므로 호출하지 않는다.
                resetGoogleAdminSignupLocalState();
                setSignupStep(1);
            }
        } finally {
            setLoading(false);
        }
    };

    const resetAdminSignup = async () => {
        await cancelGoogleAdminSignupAndClear();
        setSignupStep(1);
        setOrgComms([{ id: 'comm_0', name: '', subgroups: [] }]);
        clearError();
    };

    // ── 선택 컨텍스트 뱃지: 폼 상단에 "어디로 들어와 있는지"를 항상 보여준다 ───
    const renderContextBadge = (id, onReset = resetEntryChoice) => {
        if (!id) return null;
        const solo = id === UNAFFILIATED_CHURCH_ID;
        return (
            <div className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 ${solo ? 'bg-emerald-50 border-emerald-200' : 'bg-cream border-hairline'}`}>
                <span className={`text-[13px] font-semibold ${solo ? 'text-emerald-800' : 'text-ink'}`}>
                    {solo ? <>🙋 「{UNAFFILIATED_CHURCH_NAME}」 <span className="font-normal text-emerald-700">· 혼자 읽어요</span></> : <>⛪ {churchNameOf(id)}</>}
                </span>
                <button type="button" onClick={onReset}
                    className="text-[11px] underline underline-offset-2 text-ink/45 hover:text-ink transition-colors shrink-0 ml-2">
                    변경
                </button>
            </div>
        );
    };

    // ── 첫 화면 입구: "우리 교회와 함께 / 혼자 읽어요" 두 카드 + 게스트 ───────
    const renderLegacyEntryChoice = () => (
        <div className="space-y-3.5">
            <button type="button" onClick={() => { setActiveTab('personalSignup'); setPersonalMethod('choice'); clearError(); }} className="w-full rounded-xl border border-blue-200 bg-blue-50 p-4 text-left transition-colors hover:border-blue-400">
                <p className="text-[16px] font-bold text-blue-950">시작하기 · 개인 계정 로그인 →</p>
                <p className="mt-1 text-[11px] text-blue-700">처음 시작하거나 개인 계정으로 전환하셨다면 여기로 들어오세요.</p>
            </button>
            <div className="flex items-center gap-3 py-1"><span className="h-px flex-1 bg-hairline" /><span className="text-[11px] font-semibold text-ink/45">이미 교회에서 가입하셨나요? 교인 로그인</span><span className="h-px flex-1 bg-hairline" /></div>
            <div className="border border-hairline rounded-xl p-4 bg-cream-card">
                <p className="text-[15px] font-bold text-ink mb-0.5">⛪ 우리 교회와 함께 읽어요</p>
                <p className="text-[11px] text-ink/55 mb-2.5">교회 이름을 한 글자만 입력해도 바로 찾아드려요.</p>
                <ChurchPicker value={''} onChange={selectChurchById} label="" />
            </div>
            <button
                type="button"
                onClick={selectUnaffiliatedChurch}
                className="w-full text-left border border-emerald-200 bg-emerald-50 hover:border-emerald-400 rounded-xl p-4 transition-colors"
            >
                <p className="text-[15px] font-bold text-emerald-900 mb-0.5">🙋 혼자 읽어요</p>
                <p className="text-[11px] text-emerald-700 leading-relaxed">
                    「{UNAFFILIATED_CHURCH_NAME}」 모임으로 들어가요. 전국에서 혼자 읽는 분들과 함께 걷는 길이에요.
                </p>
            </button>
            {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
            <div className="pt-3 border-t border-hairline text-center">
                <p className="text-[11px] text-ink/45 mb-2">아직 고민되시나요?</p>
                <button
                    type="button"
                    onClick={handleGuestLogin}
                    disabled={loading}
                    className="w-full bg-cream-card border border-hairline text-ink font-semibold py-3 rounded-full text-sm hover:border-ink/25 hover:bg-cream transition-colors disabled:opacity-50"
                >
                    {loading ? '들어가는 중...' : '로그인 없이 오늘 말씀 먼저 읽어보기 →'}
                </button>
            </div>
        </div>
    );

    const isGuestEntering = loading && !kakaoLoading && !googlePersonalLoading && !googleAdminSignupLoading;
    const openCommunitySignup = () => { setActiveTab('adminSignup'); clearError(); };

    const renderEntryChoice = () => (
        <div className={`space-y-3 lg:space-y-[10px] rounded-xl transition-shadow duration-300 ${startHighlighted ? 'shadow-[0_0_0_4px_#f5efe4,0_0_0_8px_#b8702a]' : ''}`}>
            <button ref={kakaoStartRef} type="button" onClick={handleKakaoAccountStart} disabled={loading || kakaoLoading}
                className="bg-[#FEE500] min-h-[58px] w-full rounded-xl px-5 text-[18px] font-bold text-[#191919] transition-transform active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50">
                {kakaoLoading ? '카카오 계정 확인 중...' : (
                    <span className="flex items-center justify-center gap-2.5">
                        <svg viewBox="0 0 24 24" className="h-5 w-5 fill-[#191919]" aria-hidden="true">
                            <path d="M12 3C6.48 3 2 6.54 2 10.9c0 2.8 1.86 5.25 4.64 6.65-.2.75-.74 2.72-.85 3.14-.13.52.19.51.4.37.17-.11 2.62-1.78 3.68-2.5.68.1 1.39.15 2.13.15 5.52 0 10-3.55 10-7.9S17.52 3 12 3z" />
                        </svg>
                        카카오로 시작
                    </span>
                )}
            </button>
            <button type="button" onClick={handleGoogleAccountStart} disabled={loading || googlePersonalLoading || isRestrictedInAppBrowser}
                className="border border-ink/20 bg-white min-h-[58px] w-full rounded-xl px-5 text-[18px] font-bold text-[#191919] transition-transform active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
                title={isRestrictedInAppBrowser ? 'Google 로그인은 다른 브라우저에서 이용해주세요' : '구글로 시작'}>
                {googlePersonalLoading ? '구글 계정 확인 중...' : (
                    <span className="flex items-center justify-center gap-2.5">
                        <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        </svg>
                        구글로 시작
                    </span>
                )}
            </button>
            <button type="button" onClick={handleGuestLogin} disabled={loading}
                className="min-h-[58px] w-full rounded-xl px-5 text-[18px] font-bold text-ink transition-transform active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 border border-ink/60 bg-transparent">
                {isGuestEntering ? '들어가는 중...' : '로그인 없이 오늘 본문 읽기'}
            </button>
            {errorMsg && <p role="alert" className="break-keep rounded-lg bg-red-50 px-4 py-3 text-[16px] leading-relaxed text-red-700">{errorMsg}</p>}
        </div>
    );

    // 기존 성도 안내
    const renderExistingMemberNotice = () => (
        <div className="mt-5 flex flex-wrap items-center gap-x-3 text-[15px] text-ink/80 lg:mt-[12px]">
            <p className="w-full leading-relaxed [word-break:keep-all]">쓰던 기록이 있다면 전에 연결한 <span className="whitespace-nowrap">카카오·구글</span> 버튼을 눌러 주세요.</p>
            <button type="button" onClick={() => setShowExistingMemberNotice(true)} className="min-h-11 underline underline-offset-2 lg:min-h-[44px]">
                기존 성도이신가요? 안내 보기
            </button>
        </div>
    );

    // 교회·모임을 이끄는 분이 내려 보지 않아도 찾도록 시작 단추 바로 아래에 둔다(2026-12-29).
    const renderCommunityStart = () => (
        <button type="button" onClick={openCommunitySignup} disabled={loading}
            className="mt-2 flex min-h-[72px] lg:mt-[6px] w-full items-center gap-4 rounded-xl bg-ink px-5 py-2.5 text-left text-white transition-transform active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50">
            <span className="min-w-0 flex-1 break-keep leading-snug">
                <span className="block text-[15px]">교회나 모임을 이끄시나요?</span>
                <span className="block text-[18px] font-bold">우리 공동체 등록</span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
    );

    // ── Render login card content ────────────────────────────────────────────
    const renderCard = () => {
        if (activeTab === 'personalSignup') return (
            <div className="space-y-3.5">
                <button type="button" onClick={() => { setActiveTab('member'); setMemberStep('entry'); setPersonalMethod('choice'); clearError(); }} className="text-[12px] text-ink/50 hover:text-ink">← 처음 화면으로</button>
                {personalMethod === 'choice' ? (
                    <>
                        <p className="text-sm font-bold text-ink">시작하기 · 개인 계정 로그인</p>
                        <input inputMode="numeric" value={pBirthdate} onChange={e => setPBirthdate(e.target.value.replace(/\D/g, ''))} placeholder="생년월일 8자리 (예: 19900101)" maxLength={8} className={inputCls} />
                        <PolicyConsent audience="personal" value={pPolicyConsents} onChange={setPPolicyConsents} disabled={loading} />
                        <GuardianConsent birthdate={pBirthdate} value={pGuardianConsent} onChange={setPGuardianConsent} disabled={loading} />
                        {isRestrictedInAppBrowser ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] text-amber-800">앱 안 브라우저에서는 구글 로그인이 제한됩니다. 다른 브라우저로 열어주세요.</p> : <button type="button" onClick={handleGooglePersonalSignup} disabled={loading || !personalConsentReady} className="w-full rounded-full border border-hairline bg-white py-3.5 text-sm font-semibold text-ink disabled:opacity-50">{googlePersonalLoading ? '구글 계정 확인 중...' : 'G 구글로 시작'}</button>}
                        <button type="button" onClick={() => { setPersonalMethod('manual'); clearError(); }} className="w-full rounded-full bg-ink py-3.5 text-sm font-semibold text-cream">이름·생일·전화번호로 시작</button>
                        {guestMigrationPreview && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12px] font-semibold text-emerald-800">지금까지 읽은 {guestMigrationPreview.currentDay}일차 진도를 가져옵니다.</div>}
                        {errorMsg && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-center text-xs text-red-500">{errorMsg}</p>}
                    </>
                ) : (
                    <form onSubmit={handlePersonalSignup} className="space-y-3">
                        <button type="button" onClick={() => { setPersonalMethod('choice'); clearError(); }} className="text-[12px] text-ink/50">← 방법 다시 선택</button>
                        <input value={pName} onChange={e => setPName(e.target.value)} placeholder="이름" className={inputCls} />
                        <input inputMode="numeric" value={pBirthdate} onChange={e => setPBirthdate(e.target.value.replace(/\D/g, ''))} placeholder="생년월일 8자리 (예: 19900101)" maxLength={8} className={inputCls} />
                        <input inputMode="numeric" value={pPhone4} onChange={e => setPPhone4(e.target.value.replace(/\D/g, ''))} placeholder="전화번호 뒤 4자리" maxLength={4} className={inputCls} />
                        <input type="password" value={pPw} onChange={e => setPPw(e.target.value)} placeholder="비밀번호 (6자리 이상)" className={inputCls} />
                        <input type="password" value={pPwConfirm} onChange={e => setPPwConfirm(e.target.value)} placeholder="비밀번호 확인" className={inputCls} />
                        <PolicyConsent audience="personal" value={pPolicyConsents} onChange={setPPolicyConsents} disabled={loading} />
                        <GuardianConsent birthdate={pBirthdate} value={pGuardianConsent} onChange={setPGuardianConsent} disabled={loading} />
                        {guestMigrationPreview && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12px] font-semibold text-emerald-800">지금까지 읽은 {guestMigrationPreview.currentDay}일차 진도를 가져옵니다.</div>}
                        <p className="text-[11px] text-ink/50">개인 계정 비밀번호 지원은 플랫폼 관리자에게 문의해주세요.</p>
                        {errorMsg && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-center text-xs text-red-500">{errorMsg}</p>}
                        <button type="submit" disabled={loading || !personalConsentReady} className="w-full rounded-full bg-ink py-3.5 text-sm font-semibold text-cream disabled:opacity-50">{loading ? '확인 중...' : '시작하기 · 로그인'}</button>
                    </form>
                )}
            </div>
        );

        // ── Member Login ──
        if (activeTab === 'member') return (
            <form onSubmit={handleMemberLogin} className="space-y-3.5">
                {/* 선택한 입구(교회/혼자 읽기) 표시 */}
                {renderContextBadge(loginChurchId)}
                <div>
                    <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">이름</label>
                    <input type="text" value={loginName} onChange={e => setLoginName(e.target.value)} placeholder="홍길동" className={inputCls} />
                </div>
                <div>
                    <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">생년월일</label>
                    <input type="text" inputMode="numeric" value={loginBirthdate} onChange={e => setLoginBirthdate(e.target.value.replace(/\D/g, ''))}
                        placeholder="19900101" maxLength={8} className={inputCls} />
                </div>
                {isLoginUnaffiliated && (
                    <div>
                        <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">전화번호 뒤 4자리</label>
                        <input type="text" inputMode="numeric" value={loginPhone4} onChange={e => setLoginPhone4(e.target.value.replace(/\D/g, ''))}
                            placeholder="1234" maxLength={4} className={inputCls} />
                    </div>
                )}
                <div>
                    <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">비밀번호</label>
                    <input type="password" value={loginPw} onChange={e => setLoginPw(e.target.value)} placeholder="••••••••" className={inputCls} />
                </div>
                {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
                <button type="submit" disabled={loading}
                    className="w-full bg-ink text-cream font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 hover:bg-ink/90 transition-colors disabled:opacity-50 mt-1">
                    {loading ? '로그인 중...' : <>오늘의 본문 펼치기 <span className="opacity-60">→</span></>}
                </button>
                <div className="flex items-center justify-center pt-1">
                    <button type="button" onClick={() => { setActiveTab('memberSignup'); clearError(); }}
                        className="min-h-11 text-sm text-ink/60 hover:text-ink transition-colors">
                        처음 오셨나요? <span className="underline underline-offset-2 font-semibold">회원가입</span>
                    </button>
                </div>
            </form>
        );

        // ── Admin Login ──
        if (activeTab === 'admin') return (
            <form onSubmit={handleAdminLogin} className="space-y-3.5">
                <div className="bg-accent/10 border border-accent/25 rounded-lg px-3.5 py-2.5 flex gap-2.5 items-start">
                    <div className="w-5 h-5 rounded-full bg-accent text-cream flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">!</div>
                    <p className="text-[12px] text-ink leading-relaxed"><b>공동체 관리자 전용</b>입니다. 구역 편성, 성도 관리, 통독 진행률 대시보드를 사용할 수 있어요.</p>
                </div>
                <div>
                    <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">관리자 이메일</label>
                    <input type="email" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} placeholder="admin@church.kr" className={inputCls} />
                </div>
                <div>
                    <label className="block text-[11px] font-semibold text-ink/55 mb-1.5 uppercase tracking-wide">비밀번호</label>
                    <input type="password" value={loginPw} onChange={e => setLoginPw(e.target.value)} placeholder="••••••••" className={inputCls} />
                </div>
                {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
                <button type="submit" disabled={loading}
                    className="w-full bg-accent text-cream font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 hover:bg-accent/90 transition-colors disabled:opacity-50 mt-1">
                    {loading ? '로그인 중...' : <>관리자 대시보드 열기 <span className="opacity-70">→</span></>}
                </button>
                <div className="flex items-center gap-3 py-1" aria-hidden="true">
                    <span className="h-px flex-1 bg-hairline" />
                    <span className="text-[11px] font-semibold text-ink/35">또는</span>
                    <span className="h-px flex-1 bg-hairline" />
                </div>
                {isRestrictedInAppBrowser ? (
                    <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] leading-relaxed text-amber-800">
                        앱 안 브라우저에서는 구글 로그인이 제한됩니다. 화면의 메뉴에서 '다른 브라우저로 열기'를 눌러주세요.
                    </p>
                ) : (
                    <button
                        type="button"
                        onClick={handleGoogleAdminLogin}
                        disabled={loading}
                        aria-label="구글 계정으로 공동체 관리자 로그인"
                        className="w-full rounded-full border border-hairline bg-white py-3.5 text-sm font-semibold text-ink transition-colors hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {googleAdminLoading ? '구글 로그인 중...' : 'G 구글로 로그인'}
                    </button>
                )}
                <div className="pt-1 text-center">
                    <span className="text-[12px] text-ink/50">공동체가 아직 없으신가요?{' '}</span>
                    <button type="button" onClick={() => { setActiveTab('adminSignup'); clearError(); }}
                        className="text-[12px] text-ink font-semibold underline underline-offset-2 hover:text-accent transition-colors">
                        공동체 등록 신청
                    </button>
                </div>
            </form>
        );

        // ── Member Signup ──
        if (activeTab === 'memberSignup') return (
            <form onSubmit={handleMemberSignup} className="space-y-3">
                <button type="button" onClick={() => { setActiveTab('member'); clearError(); }}
                    className="text-[12px] text-ink/50 hover:text-ink flex items-center gap-1 mb-1 transition-colors">← 로그인으로</button>
                <input type="text" value={mName} onChange={e => setMName(e.target.value)} placeholder="이름" className={inputCls} />
                <input type="text" inputMode="numeric" value={mBirthdate} onChange={e => setMBirthdate(e.target.value.replace(/\D/g, ''))}
                    placeholder="생년월일 8자리 (예: 19900101)" maxLength={8} className={inputCls} />
                <input type="password" value={mPw} onChange={e => setMPw(e.target.value)} placeholder="비밀번호 (6자리 이상)" className={inputCls} />
                <input type="password" value={mPwConfirm} onChange={e => setMPwConfirm(e.target.value)} placeholder="비밀번호 확인"
                    className={`w-full bg-cream border rounded-lg px-3.5 py-3 text-sm placeholder-ink/40 focus:outline-none focus:ring-2 transition-all font-sans ${mPwConfirm && mPw !== mPwConfirm ? 'border-red-400 focus:ring-red-400/40' : 'border-hairline focus:ring-accent/40 focus:border-accent/60'}`} />
                {guestMigrationPreview && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                        <p className="text-[12px] text-emerald-800 font-semibold">
                            지금까지 읽은 {guestMigrationPreview.currentDay}일차 진도를 가져옵니다.
                        </p>
                        <p className="text-[11px] text-emerald-700 mt-0.5">점수는 가입 후부터 적립돼요.</p>
                    </div>
                )}
                {mChurchId ? renderContextBadge(mChurchId, () => { setMChurchId(''); clearError(); }) : (
                    <div className="space-y-2">
                        <ChurchPicker value={mChurchId} onChange={(id) => { setMChurchId(id); setLoginChurchId(id); clearError(); }} label="교회 선택" />
                        <button
                            type="button"
                            onClick={selectUnaffiliatedChurch}
                            className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px] font-semibold text-emerald-800 hover:border-emerald-400 transition-colors text-left"
                        >
                            🙋 소속 교회가 없어요 — 「{UNAFFILIATED_CHURCH_NAME}」로 가입
                        </button>
                    </div>
                )}
                {isSignupUnaffiliated ? (
                    <input type="text" inputMode="numeric" value={mPhone4} onChange={e => setMPhone4(e.target.value.replace(/\D/g, ''))}
                        placeholder="전화번호 뒤 4자리" maxLength={4} className={inputCls} />
                ) : (
                    <div className="relative">
                        <input type={showMemberEntryCode ? 'text' : 'password'} value={mChurchCode} onChange={e => setMChurchCode(e.target.value)}
                            maxLength={128} placeholder="교회 입장코드 (관리자에게 문의)" className={`${inputCls} pr-16`} />
                        <button
                            type="button"
                            aria-pressed={showMemberEntryCode}
                            aria-label={showMemberEntryCode ? '교회 입장코드 숨기기' : '교회 입장코드 보기'}
                            onClick={() => setShowMemberEntryCode(value => !value)}
                            className="absolute inset-y-0 right-1 min-h-11 min-w-11 px-2 text-sm font-bold text-accent"
                        >
                            {showMemberEntryCode ? '숨기기' : '보기'}
                        </button>
                    </div>
                )}
                <PolicyConsent audience="member" value={mPolicyConsents} onChange={setMPolicyConsents} disabled={loading} />
                <GuardianConsent birthdate={mBirthdate} value={mGuardianConsent} onChange={setMGuardianConsent} disabled={loading} />
                {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
                <button type="submit" disabled={loading || !memberConsentReady}
                    className="w-full bg-ink text-cream font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 hover:bg-ink/90 transition-colors disabled:opacity-50">
                    {loading ? '가입 중...' : '교인으로 가입하기'}
                </button>
            </form>
        );

        // ── Admin Signup Step 1 ──
        if (activeTab === 'adminSignup' && signupStep === 1) return (
            <form onSubmit={handleAdminStep1} className="space-y-3">
                <button type="button" disabled={loading} onClick={async () => { await resetAdminSignup(); setActiveTab('member'); setMemberStep('entry'); }}
                    className="text-[12px] text-ink/50 hover:text-ink flex items-center gap-1 mb-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50">← 뒤로</button>
                <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-bold text-accent bg-accent/10 px-2 py-1 rounded-full">1단계 / 2단계</span>
                    <span className="text-[11px] text-ink/40">기본 정보 입력</span>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[12px] leading-relaxed text-blue-900">
                    <p className="text-sm font-black">공동체 등록이란?</p>
                    <p>우리 교회(모임)의 관리 계정을 만드는 일이에요.</p>
                    <p className="mt-1 font-semibold">① 성도 검색 가입 가능 · ② 입장코드 보호 · ③ 관리 화면·달란트 상점 운영</p>
                    <p className="mt-1 font-black">무료 · 약 5분 소요</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12px] leading-relaxed text-red-900">
                    <p className="font-black">복음주의 신앙 공동체만 등록할 수 있습니다.</p>
                    <p className="mt-1">한국교회 주요 교단의 공식 결의에서 이단·사이비 또는 참여·교류 금지 대상으로 규정된 단체는 등록과 이용이 제한됩니다.</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-center text-[12px] text-amber-900">
                    성도이신가요? 가입은 첫 화면의 카카오로 시작을 눌러주세요.
                    <button type="button" onClick={async () => { await cancelGoogleAdminSignupAndClear(); setActiveTab('member'); setMemberStep('entry'); clearError(); }} className="ml-1 font-black underline underline-offset-2">← 돌아가기</button>
                </div>
                {!googleAdminSignupProfile && (
                    <>
                        <button
                            type="button"
                            onClick={handleKakaoAdminSignupStart}
                            disabled={loading}
                            aria-label="카카오 계정으로 공동체 등록 시작"
                            className="w-full rounded-2xl bg-[#FEE500] px-5 py-4 text-base font-black text-[#191919] shadow-sm transition-transform active:scale-[0.99] disabled:opacity-50"
                        >
                            {kakaoAdminSignupLoading ? '카카오 계정 확인 중...' : (
                                <span className="flex items-center justify-center gap-2.5">
                                    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-[#191919]" aria-hidden="true">
                                        <path d="M12 3C6.48 3 2 6.54 2 10.9c0 2.8 1.86 5.25 4.64 6.65-.2.75-.74 2.72-.85 3.14-.13.52.19.51.4.37.17-.11 2.62-1.78 3.68-2.5.68.1 1.39.15 2.13.15 5.52 0 10-3.55 10-7.9S17.52 3 12 3z" />
                                    </svg>
                                    카카오로 공동체 등록 시작
                                </span>
                            )}
                        </button>
                        {isRestrictedInAppBrowser ? (
                            <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] leading-relaxed text-amber-800">
                                앱 안 브라우저에서는 구글 로그인이 제한됩니다. 화면의 메뉴에서 '다른 브라우저로 열기'를 눌러주세요.
                            </p>
                        ) : (
                            <button
                                type="button"
                                onClick={handleGoogleAdminSignupStart}
                                disabled={loading}
                                aria-label="구글 계정으로 공동체 등록 시작"
                                className="w-full rounded-2xl bg-slate-100 px-5 py-4 text-base font-black text-[#191919] shadow-sm transition-transform active:scale-[0.99] disabled:opacity-40"
                                title="구글로 시작"
                            >
                                {googleAdminSignupLoading ? '구글 계정 확인 중...' : (
                                    <span className="flex items-center justify-center gap-2.5">
                                        <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                                            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                                            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                                            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                                            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                                        </svg>
                                        구글 계정으로 시작
                                    </span>
                                )}
                            </button>
                        )}
                        <p className="rounded-xl bg-slate-50 px-4 py-3 text-center text-[12px] leading-relaxed text-slate-600">공동체 관리자도 카카오 또는 구글 계정으로만 등록하고 로그인합니다.</p>
                    </>
                )}
                {googleAdminSignupProfile && (
                    <div className={`rounded-xl border px-4 py-3 ${googleAdminSignupProfile.provider === 'kakao.com'
                        ? 'border-yellow-300 bg-yellow-50'
                        : 'border-blue-200 bg-blue-50'}`}>
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold text-slate-700">
                                    {googleAdminSignupProfile.provider === 'kakao.com' ? '카카오 계정으로 시작' : 'G 구글 계정으로 시작'}
                                </p>
                                <p className="mt-1 truncate text-[13px] font-semibold text-ink">
                                    {googleAdminSignupProfile.email || googleAdminSignupProfile.name || '카카오 계정 확인 완료'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => { void cancelGoogleAdminSignupAndClear(); }}
                                disabled={loading}
                                className="shrink-0 text-[11px] font-semibold text-slate-700 underline underline-offset-2 disabled:opacity-50"
                            >
                                {googleAdminSignupLoading ? '전환 중...' : '다른 소셜 계정 선택'}
                            </button>
                        </div>
                    </div>
                )}
                <input type="text" aria-label="교회에서 불리는 이름" value={aName} onChange={e => setAName(e.target.value)} placeholder="교회에서 불리는 이름" className={inputCls} />
                <input
                    type="email"
                    value={aEmail}
                    onChange={e => setAEmail(e.target.value)}
                    placeholder="관리자 연락 이메일 (슈퍼관리자 연락용)"
                    className={inputCls}
                />
                <p className="-mt-1 ml-1 text-[10px] text-ink/45">로그인 방식과 관계없이 운영 안내가 필요할 때 이 주소로 연락드립니다.</p>
                <div className="border-t border-hairline pt-3 space-y-2">
                    <p className="text-[11px] text-ink/55 font-semibold uppercase tracking-wide">공동체 정보</p>
                    <input type="text" value={aChurchName} onChange={e => setAChurchName(e.target.value)} placeholder="교회 이름 (예: ○○교회)" className={inputCls} />
                    <input type="text" value={aPastorName} onChange={e => setAPastorName(e.target.value)} placeholder="담임목사 성함 (필수, 예: 홍길동 목사)" className={inputCls} />
                    <input type="text" value={aDenomination} onChange={e => setADenomination(e.target.value)} placeholder="교단 (예: 예장합동, 감리교 등)" className={inputCls} />
                    <input type="text" value={aChurchCode} onChange={e => setAChurchCode(e.target.value)} maxLength={128} placeholder="교회 입장코드 설정 (4~128자)" className={inputCls} />
                    <p className="text-[10px] text-ink/40 ml-1">입장코드는 교인들이 가입할 때 사용합니다. 나중에 변경 가능합니다.</p>
                </div>
                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-[12px] text-slate-700">
                    <input type="checkbox" checked={aAgeConfirmed14Plus} onChange={e => setAAgeConfirmed14Plus(e.target.checked)} disabled={loading} className="mt-0.5 h-4 w-4" />
                    <span><b>[필수]</b> 공동체 등록자는 만 14세 이상이며, 입력한 공동체를 대표하거나 등록할 권한이 있습니다.</span>
                </label>
                <PolicyConsent audience="communityAdmin" value={aPolicyConsents} onChange={setAPolicyConsents} disabled={loading} showCompletion />
                {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
                <button type="submit" disabled={loading || !adminConsentReady || !googleAdminSignupProfile}
                    className="w-full bg-accent text-cream font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 hover:bg-accent/90 transition-colors disabled:opacity-50">
                    {loading ? '확인 중...' : googleAdminSignupProfile ? '다음: 조직 구성 →' : errorMsg ? '안내를 확인해주세요' : '카카오 또는 구글을 먼저 선택해주세요'}
                </button>
            </form>
        );

        // ── Admin Signup Step 2 ──
        if (activeTab === 'adminSignup' && signupStep === 2) return (
            <div className="space-y-4">
                <button type="button" disabled={loading} onClick={() => { setSignupStep(1); clearError(); }}
                    className="text-[12px] text-ink/50 hover:text-ink flex items-center gap-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50">← 뒤로</button>
                <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-accent bg-accent/10 px-2 py-1 rounded-full">2단계 / 2단계</span>
                    <span className="text-[11px] text-ink/40">조직 구성</span>
                </div>
                <div className="bg-accent/10 rounded-xl p-3 border border-accent/20">
                    <p className="text-sm font-semibold text-ink mb-1">공동체 조직을 구성해주세요</p>
                    <p className="text-[11px] text-ink/60">부서(장년부, 청년부 등)와 소그룹(1구역, 2팀 등)을 설정합니다.</p>
                    <p className="text-[11px] text-accent mt-1 font-semibold">조직은 관리자 메뉴에서도 언제든지 변경이 가능합니다.</p>
                </div>
                <OrgEditor departments={orgComms} onChange={setOrgComms} />
                {errorMsg && <p className="text-red-500 text-xs text-center py-1 bg-red-50 rounded-lg px-3">{errorMsg}</p>}
                <button type="button" onClick={handleAdminSignupFinal} disabled={loading}
                    className="w-full bg-accent text-cream font-semibold py-3.5 rounded-full text-sm flex items-center justify-center gap-2 hover:bg-accent/90 transition-colors disabled:opacity-50">
                    {loading ? '공동체 등록 중...' : '공동체 등록 완료'}
                </button>
            </div>
        );

        return null;
    };

    const isEntryStep = activeTab === 'member' && memberStep === 'entry';
    const cardTitle = {
        member: '기존 회원 로그인',
        admin: '공동체 관리자 로그인',
        memberSignup: '성도 회원가입',
        adminSignup: '공동체 등록',
        personalSignup: '개인 계정 시작',
    }[activeTab] || '로그인';

    const renderLoginNotices = () => (
        <>
            <div className="[&_button]:!min-h-11 [&_p]:!text-[15px] [&_button]:!text-[15px]">
                <MobileSessionNotice className="mb-5" showStandalone />
            </div>
            {(isRestrictedInAppBrowser || showGooglePopupHelp) && (
                <div role="note" className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[15px] leading-relaxed text-amber-900">
                    <p className="break-keep font-bold">{showGooglePopupHelp ? '팝업이 막혔어요. 아래 버튼으로 외부 브라우저에서 열어 주세요.' : '앱 안 브라우저에서는 로그인이 제한될 수 있어요. 외부 브라우저로 열어 주세요.'}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={openLoginInBrowser} className="min-h-11 rounded-lg bg-amber-900 px-3 font-semibold text-white">외부 브라우저로 열기</button>
                        <button type="button" onClick={copyLoginUrl} className="min-h-11 rounded-lg border border-amber-300 bg-white px-3 font-semibold">{loginUrlCopied ? '주소를 복사했어요' : '주소 복사'}</button>
                    </div>
                    {loginUrlCopyError && <p className="mt-2">{loginUrlCopyError}</p>}
                    <p className="mt-2 break-keep">열리지 않으면 복사한 주소를 크롬·사파리 등에서 붙여 넣어 주세요.</p>
                </div>
            )}
        </>
    );

    const platformStats = [
        { num: statsLoading ? '…' : stats.total_churches.toString(), label: '함께하는 교회' },
        { num: statsLoading ? '…' : stats.total_readers.toLocaleString(), label: '참여 성도' },
        { num: statsLoading ? '…' : stats.finished_total.toLocaleString(), label: '누적 완독' },
        ...(statsLoading || stats.chapters_read_today > 0
            ? [{ num: statsLoading ? '…' : stats.chapters_read_today.toLocaleString(), label: '오늘 읽은 성도' }]
            : []),
    ];

    const plainLinkCls = 'inline-flex min-h-11 min-w-[44px] items-center hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
    const textLinkCls = `${plainLinkCls} underline underline-offset-4`;

    const renderLanding = () => (
        <main>
            <section aria-labelledby="landing-title" className="mx-auto max-w-[1180px] px-5 pb-12 pt-8 lg:grid lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16 lg:px-10 lg:pb-20 lg:pt-[20px]">
                <div className="lg:max-w-[500px]">
                    <h1 id="landing-title" className="font-serif text-[38px] font-semibold leading-[1.25] tracking-[-0.03em] lg:text-[60px]">
                        <span className="block whitespace-nowrap">하루 분량씩,</span>
                        <span className="block whitespace-nowrap"><span className="text-accent">1년</span>에 성경 한 번</span>
                    </h1>
                    <p className="break-keep [text-wrap:pretty] mb-7 mt-4 lg:mb-[20px] lg:mt-[12px] text-[17px] leading-[1.7] text-ink/85 lg:text-[18px]">
                        날마다 읽을 본문을 보여 드리고, 소리로 읽어 드리고, 어디까지 읽었는지 기록해 드려요.
                    </p>
                    {renderLoginNotices()}
                    {renderEntryChoice()}
                    {renderExistingMemberNotice()}
                    {renderCommunityStart()}
                </div>
                <div className="mt-8 lg:mt-0">
                    <TodayReadingCard onOpen={handleGuestLogin} disabled={loading} />
                </div>
            </section>

            <div className="border-t border-hairline"><HowToReadSection /></div>
            <FourTimesSection />

            <section aria-labelledby="together-title" className="mx-auto max-w-[1180px] px-5 py-14 lg:px-10 lg:py-24">
                <h2 id="together-title" className="break-keep font-serif text-[28px] font-semibold leading-[1.35] lg:text-[40px]">
                    혼자가 아니라, <span className="whitespace-nowrap">같이 펼칩니다</span>
                </h2>
                <dl data-testid="platform-stats" className={`mt-7 grid gap-y-6 border-y border-hairline py-6 lg:mt-10 lg:py-9 ${platformStats.length === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3'}`}>
                    {platformStats.map(stat => (
                        <div key={stat.label} className="flex flex-col-reverse justify-end">
                            <dt className="mt-1 text-[15px] leading-tight text-ink/80 lg:text-[17px]">{stat.label}</dt>
                            <dd className="font-serif text-[30px] font-semibold leading-tight tabular-nums lg:text-[46px]">{stat.num}</dd>
                        </div>
                    ))}
                </dl>
                <div className="mt-4 flex flex-wrap gap-x-7 text-[17px] font-semibold">
                    <IntroVideoCard />
                    {nationalRanking.length > 0 && (
                        <button type="button" onClick={() => setShowRanking(value => !value)} aria-expanded={showRanking} aria-controls="national-ranking-panel" className={textLinkCls}>
                            {showRanking ? '통독 순위 닫기' : '통독 순위 보기'}
                        </button>
                    )}
                </div>
                <div id="national-ranking-panel" hidden={!showRanking} className="mt-5">
                    {showRanking && <NationalReadingRanking entries={nationalRanking} />}
                </div>
            </section>

            <section aria-labelledby="community-title" className="border-t border-hairline bg-cream-card">
                <div className="mx-auto max-w-[1180px] px-5 py-14 lg:flex lg:items-center lg:justify-between lg:gap-16 lg:px-10 lg:py-20">
                    <div className="lg:max-w-[600px]">
                        <h2 id="community-title" className="break-keep font-serif text-[26px] font-semibold leading-[1.35] lg:text-[34px]">공동체를 등록하면</h2>
                        <p className="break-keep [text-wrap:pretty] mt-3 text-[17px] leading-[1.7] text-ink/85 lg:text-[18px]">
                            성도들이 교회를 찾아 가입하고 함께 읽을 수 있어요. 등록은 무료이고 5분쯤 걸려요.
                        </p>
                    </div>
                    <button type="button" onClick={openCommunitySignup} disabled={loading}
                        className="mt-6 min-h-[58px] w-full shrink-0 rounded-xl bg-ink px-8 text-cream transition-transform active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 lg:mt-0 lg:w-auto">
                        <span className="text-[18px] font-bold">우리 공동체 등록</span>
                    </button>
                </div>
            </section>
        </main>
    );

    // 등록·가입 등 나머지 화면은 기존 카드 그대로 가운데 한 장으로 보여준다.
    const renderFormCard = () => (
        <main className="px-5 pb-14 pt-4 lg:pt-8">
            <div className="mx-auto w-full max-w-lg rounded-lg border border-hairline bg-[#fbf7ee] p-6 shadow-[0_30px_60px_-30px_rgba(43,58,42,0.28)] lg:p-9">
                <h1 ref={cardTitleRef} tabIndex={-1} className="mb-5 font-serif text-[26px] font-semibold tracking-tight text-ink outline-none">{cardTitle}</h1>
                {renderLoginNotices()}
                {renderCard()}
            </div>
        </main>
    );

    return (
        <div
            className="min-h-screen bg-cream font-sans text-ink"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}
        >
            <header className="mx-auto flex max-w-[1180px] items-center justify-between px-5 pt-3 lg:px-10 lg:pt-5">
                <div className="flex min-h-11 items-center gap-2.5">
                    <div aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-ink font-serif text-[15px] font-bold text-cream">114</div>
                    <span className="whitespace-nowrap font-serif text-[19px] font-semibold tracking-tight">성경통독 114</span>
                </div>
                {isEntryStep && (
                    <nav aria-label="바로가기" className="flex items-center gap-7 text-[17px] font-semibold">
                        <span className="hidden lg:contents">
                            <button type="button" onClick={() => setShowReadingGuide(true)} className={plainLinkCls}>읽는 방법</button>
                            <button type="button" onClick={openCommunitySignup} className={plainLinkCls}>교회 등록</button>
                        </span>
                        <button type="button" onClick={goToStartButtons} className={textLinkCls}>로그인</button>
                    </nav>
                )}
            </header>

            {isEntryStep ? renderLanding() : renderFormCard()}

            <footer className="border-t border-hairline">
                <div className="mx-auto flex max-w-[1180px] flex-col gap-x-10 px-5 py-6 text-[15px] text-ink/80 lg:flex-row lg:justify-between lg:px-10 lg:py-8">
                    <nav aria-label="로그인 도움" className="flex flex-wrap gap-x-6">
                        <button type="button" onClick={() => setShowReadingGuide(true)} className={`min-h-11 ${textLinkCls}`}>도움말</button>
                        <button type="button" onClick={() => setShowDemoTour(true)} className={textLinkCls}>앱 화면 둘러보기</button>
                    </nav>
                    <nav aria-label="서비스 정책" className="flex flex-wrap gap-x-6">
                        {['terms', 'privacy', 'community'].map(policyId => (
                            <button
                                key={policyId}
                                type="button"
                                onClick={() => setOpenPublicPolicyId(policyId)}
                                className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink"
                            >
                                {SERVICE_POLICIES[policyId].shortLabel}
                            </button>
                        ))}
                    </nav>
                </div>
            </footer>

            <SocialLoginTransitionModal
                show={showExistingMemberNotice}
                onClose={closeExistingMemberNotice}
                onKakao={() => startSocialConnectionFromNotice(handleKakaoAccountStart)}
                onGoogle={() => startSocialConnectionFromNotice(handleGoogleAccountStart)}
                googleDisabled={isRestrictedInAppBrowser}
            />

            {showDemoTour && (
                <Suspense fallback={null}>
                    <DemoTour
                        onClose={() => setShowDemoTour(false)}
                        onComplete={() => { setShowDemoTour(false); setShowReadingGuide(true); }}
                    />
                </Suspense>
            )}

            <ReadingGuideModal
                show={showReadingGuide}
                onClose={() => setShowReadingGuide(false)}
            />

            {openPublicPolicyId && (
                <PolicyDialog
                    policy={SERVICE_POLICIES[openPublicPolicyId]}
                    onClose={() => setOpenPublicPolicyId(null)}
                />
            )}

        </div>
    );
};

export default LoginView;
