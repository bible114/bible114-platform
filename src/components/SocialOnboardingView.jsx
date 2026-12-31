import React, { useState } from 'react';
import { PLAN_TYPES, getVisibleBibleVersions, getVisiblePlanTypes } from '../data/bible_options';
import { UNAFFILIATED_CHURCH_ID, UNAFFILIATED_CHURCH_NAME } from '../data/constants';
import RecordLinkCard from './RecordLinkCard';
import CommunityMembershipCard from './dashboard/CommunityMembershipCard';
import { GuardianConsent, PolicyConsent } from './policies';
import { createEmptyPolicyConsents } from '../data/servicePolicies';
import { validateSignupConsent } from '../utils/signupConsent';

const SocialOnboardingView = ({ tempUser, onComplete }) => {
    const [step, setStep] = useState(1);
    const [name, setName] = useState(tempUser?.name || '');
    const [birthdate, setBirthdate] = useState(tempUser?.signupBirthdate || '');
    const [policyConsents, setPolicyConsents] = useState(() => ({
        ...createEmptyPolicyConsents('personal'),
        ...(tempUser?.signupConsents || {}),
    }));
    const [guardianConsent, setGuardianConsent] = useState(tempUser?.signupConsents?.childGuardian || null);
    const [organization, setOrganization] = useState(null);
    const [planType, setPlanType] = useState(null);
    const planNote = PLAN_TYPES.find(plan => plan.id === planType)?.note;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const consentPayload = {
        ...policyConsents,
        ...(guardianConsent ? { childGuardian: guardianConsent } : {}),
    };
    const consentReady = validateSignupConsent({ birthdate, consents: consentPayload, audience: 'personal' }).ok;

    const chooseOrganization = org => {
        setOrganization(org);
        setStep(3);
    };

    const chooseSolo = () => chooseOrganization({
        orgId: UNAFFILIATED_CHURCH_ID,
        orgName: UNAFFILIATED_CHURCH_NAME,
        departmentId: null,
        departmentName: null,
        subgroupId: null,
        subgroupName: null,
    });

    const finish = async versionId => {
        setBusy(true);
        setError('');
        try {
            await onComplete({
                name: name.trim(),
                organization,
                planId: `${planType}_${versionId}`,
                birthdate,
                consents: consentPayload,
            });
        } catch (err) {
            console.error('소셜 온보딩 완료 실패:', err);
            setError(err?.message || '시작 설정을 저장하지 못했습니다. 다시 시도해주세요.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 px-5 py-10" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 72px)' }}>
            <div className="mx-auto w-full max-w-lg">
                {tempUser?.legacyRecoveryOnly ? (
                    <section className="rounded-3xl bg-white p-6 shadow-sm">
                        <p className="text-sm font-bold text-blue-600">소셜 로그인 확인 완료</p>
                        <h1 className="mt-2 text-2xl font-black text-slate-900">기존 기록 연결 안내</h1>
                        <p className="mt-2 text-sm leading-relaxed text-slate-600">기존 기록을 찾으려면 교회 관리자에게 문의해 주세요. 로그인은 카카오·구글만 이용할 수 있습니다.</p>
                        <button type="button" onClick={() => window.location.assign('/')} className="mt-6 min-h-14 w-full rounded-2xl bg-blue-600 px-5 py-4 text-base font-black text-white">로그인 처음 화면</button>
                    </section>
                ) : (
                    <>
                        <div className="mb-6 flex items-center justify-center gap-2" aria-label={`${step}단계 / 3단계`}>
                            {[1, 2, 3].map(number => <span key={number} className={`h-2 rounded-full transition-all ${number === step ? 'w-10 bg-blue-600' : number < step ? 'w-5 bg-blue-300' : 'w-5 bg-slate-200'}`} />)}
                        </div>
                        {step === 1 && <div className="mb-4"><RecordLinkCard onboarding /></div>}
                        {step === 1 && <section className="rounded-3xl bg-white p-6 shadow-sm">
                            <p className="text-xs font-bold text-blue-600">1단계 / 3단계</p>
                            <h1 className="mt-2 text-2xl font-black text-slate-900">교회에서 불리는 이름이 어떻게 되세요?</h1>
                            <p className="mt-2 text-sm text-slate-500">랭킹과 단체 명부에 보이는 이름이에요. 구글 이름은 기본값이며 바꿀 수 있어요.</p>
                            <input aria-label="교회에서 불리는 이름" value={name} onChange={event => setName(event.target.value)} maxLength={30} className="mt-6 w-full rounded-xl border border-slate-200 px-4 py-3 text-base" placeholder="교회에서 불리는 이름" autoFocus />
                            <input inputMode="numeric" value={birthdate} onChange={event => setBirthdate(event.target.value.replace(/\D/g, ''))} maxLength={8} className="mt-3 w-full rounded-xl border border-slate-200 px-4 py-3 text-base" placeholder="생년월일 8자리 (예: 20150101)" />
                            <PolicyConsent audience="personal" value={policyConsents} onChange={setPolicyConsents} disabled={busy} className="mt-4" />
                            <div className="mt-3"><GuardianConsent birthdate={birthdate} value={guardianConsent} onChange={setGuardianConsent} disabled={busy} /></div>
                            <button type="button" disabled={!name.trim() || !consentReady} onClick={() => setStep(2)} className="mt-4 w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white disabled:bg-slate-300">다음</button>
                        </section>}
                        {step === 2 && <div>
                            <div className="mb-4 text-center"><p className="text-xs font-bold text-blue-600">2단계 / 3단계</p><h1 className="mt-2 text-2xl font-black text-slate-900">함께 읽는 단체가 있나요?</h1></div>
                            <CommunityMembershipCard currentUser={{ ...tempUser, name }} setCurrentUser={() => {}} onboarding selectionOnly onJoinComplete={chooseOrganization} onSkip={chooseSolo} skipLabel="🙋 아니요, 혼자 읽어요" />
                            <p className="mt-3 text-center text-xs text-slate-500">혼자 읽기를 선택하면 전국의 「성경 읽는 사람들」 모임과 함께 시작해요.</p>
                        </div>}
                        {step === 3 && <section className="rounded-3xl bg-white p-6 shadow-sm">
                            <p className="text-xs font-bold text-blue-600">3단계 / 3단계</p>
                            <h1 className="mt-2 text-2xl font-black text-slate-900">읽기 계획 선택</h1>
                            {!planType ? <div className="mt-5 space-y-3">{getVisiblePlanTypes().map(plan => <button type="button" key={plan.id} onClick={() => setPlanType(plan.id)} className="w-full rounded-xl border border-slate-200 p-4 text-left hover:border-blue-400"><p className="font-bold text-slate-800">{plan.title}</p><p className="mt-1 text-xs text-slate-500">{plan.desc}</p>{plan.note && <p className="mt-2 text-sm font-bold text-blue-700 break-keep">{plan.note}</p>}</button>)}</div>
                                : <div className="mt-5 space-y-3"><button type="button" onClick={() => setPlanType(null)} className="text-xs font-bold text-slate-500">← 계획 다시 선택</button>{planNote && <p className="text-sm font-bold text-blue-700 break-keep">{planNote}</p>}{getVisibleBibleVersions(planType, { ...tempUser, name }).map(version => <button type="button" key={version.id} disabled={busy} onClick={() => finish(version.id)} className="w-full rounded-xl border border-slate-200 p-4 text-left hover:border-blue-400 disabled:opacity-50"><p className="font-bold text-slate-800">{version.name}</p><p className="mt-1 text-xs text-slate-500">{version.desc}</p></button>)}</div>}
                            {error && <p role="alert" className="mt-4 text-xs font-bold text-red-600">{error}</p>}
                        </section>}
                    </>
                )}
            </div>
        </div>
    );
};

export default SocialOnboardingView;
