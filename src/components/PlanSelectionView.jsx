import React from 'react';
import Icon from './Icon';
import { PLAN_TYPES, getVisibleBibleVersions, getVisiblePlanTypes } from '../data/bible_options';
import ReadingGuideModal from './modals/ReadingGuideModal';


const Bible114Guide = () => {
    const [showGuide, setShowGuide] = React.useState(false);
    return (
        <>
            <div className="w-full max-w-2xl mt-5">
                <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
                    <p className="text-sm text-blue-800 font-medium text-center">
                        📖 지루하지 않게 1년 1독을 할 수 있는 <strong>성경통독 114</strong>
                    </p>
                    <button
                        onClick={() => setShowGuide(true)}
                        className="w-full mt-2 text-xs text-blue-600 font-bold flex items-center justify-center gap-1 hover:opacity-75 transition-opacity"
                    >
                        성경통독 114 가이드 보기 ▶
                    </button>
                </div>
            </div>
            <ReadingGuideModal show={showGuide} onClose={() => setShowGuide(false)} />
        </>
    );
};

const PlanSelectionView = ({
    view,
    currentUser,
    tempUser,
    setView,
    selectedPlanType,
    handlePlanTypeSelect,
    handleVersionSelect,
    handleCommunitySelect,
    handleSubgroupSelect,
    churchCommunities,
}) => {
    const communities = Array.isArray(churchCommunities) ? churchCommunities : [];

    if (view === 'plan_type_select') {
        return (
            <div
                className="min-h-screen bg-slate-50 p-6 flex flex-col items-center justify-center"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 72px)' }}
            >
                <div className="w-full max-w-2xl mb-6">
                    {currentUser && !tempUser && (
                        <button onClick={() => setView('dashboard')} className="text-sm text-slate-400 flex items-center hover:text-slate-600 mb-4">
                            <Icon name="back" size={16} className="mr-1" /> 대시보드로 돌아가기
                        </button>
                    )}
                    <h2 className="text-xl font-bold text-slate-800 text-center">
                        {currentUser && !tempUser ? '읽는 버전 바꾸기' : `환영합니다, ${(tempUser && tempUser.name) || ''}님!`}
                    </h2>
                    <p className="text-slate-500 text-sm text-center mt-1">어떤 계획으로 읽으시겠습니까?</p>
                </div>
                <div className="w-full max-w-2xl space-y-3">
                    {getVisiblePlanTypes().map(type => (
                        <button key={type.id} onClick={() => handlePlanTypeSelect(type.id)}
                            className="w-full bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-500 hover:bg-blue-50 transition-all text-left">
                            <div className="font-bold text-slate-800 text-lg mb-1">{type.title}</div>
                            <div className="text-xs text-slate-400">{type.desc}</div>
                            {type.note && <div className="mt-2 text-sm font-bold text-blue-700 break-keep">{type.note}</div>}
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    if (view === 'bible_version_select') {
        const versions = getVisibleBibleVersions(selectedPlanType);
        const planTypeData = PLAN_TYPES.find(t => t.id === selectedPlanType);
        return (
            <div
                className="min-h-screen bg-slate-50 p-6 flex flex-col items-center justify-center"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 72px)' }}
            >
                <div className="w-full max-w-2xl">
                    <button onClick={() => setView('plan_type_select')} className="text-sm text-slate-400 flex items-center hover:text-slate-600 mb-4">
                        <Icon name="back" size={16} className="mr-1" /> 뒤로가기
                    </button>
                    <div className="text-center mb-6">
                        <h2 className="text-xl font-bold text-slate-800">{planTypeData?.title} 버전 선택</h2>
                        {planTypeData?.note && <p className="mt-2 text-sm font-bold text-blue-700 break-keep">{planTypeData.note}</p>}
                        <div className="bg-yellow-50 text-yellow-800 text-xs font-bold p-2 rounded-lg mt-2 break-keep">
                            {selectedPlanType === 'readable'
                                ? '📢 선택한 번역으로 60일간 읽습니다. 60일 완독 후 다음 읽기 계획을 선택할 수 있습니다.'
                                : '📢 오늘 설정하시면 기본적으로 1년간 이 버전으로 읽게 됩니다. 읽는 중간에도 버전을 바꿀 수 있습니다.'}
                        </div>
                    </div>
                </div>
                <div className="w-full max-w-2xl space-y-3">
                    {versions.map(ver => (
                        <button key={ver.id} onClick={() => handleVersionSelect(ver.id)}
                            className="w-full bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-500 hover:bg-blue-50 transition-all text-left">
                            <div className="font-bold text-slate-800 text-lg mb-1">{ver.name}</div>
                            <div className="text-xs text-slate-400">{ver.desc}</div>
                        </button>
                    ))}
                </div>
                {selectedPlanType === '1year' && (
                    <Bible114Guide />
                )}
            </div>
        );
    }

    if (view === 'community_select') {
        return (
            <div
                className="min-h-screen bg-slate-50 p-6 flex flex-col items-center justify-center"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 72px)' }}
            >
                <div className="text-center mb-6">
                    <h2 className="text-xl font-bold text-slate-800">소속 공동체 선택</h2>
                    <p className="text-slate-500 text-sm">어느 부서에 소속되어 계신가요?</p>
                    <p className="mx-auto mt-3 max-w-lg rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-left text-xs font-bold leading-5 text-indigo-800">
                        먼저 자신의 소그룹으로 가입하세요. 주일학교 선생님은 가입 후 <b>메뉴 → 공동체 선택</b>에서 맡은 반도 함께 추가할 수 있어요.
                    </p>
                </div>
                {communities.length === 0 ? (
                    <div className="w-full max-w-2xl text-center py-12 bg-white rounded-2xl border border-slate-200 shadow-sm">
                        <div className="text-4xl mb-3">🏛️</div>
                        <p className="font-bold text-slate-600">아직 교회 조직이 설정되지 않았습니다.</p>
                        <p className="text-xs text-slate-400 mt-2">공동체 관리자에게 조직 설정을 요청해주세요.</p>
                    </div>
                ) : (
                    <div className="w-full max-w-2xl space-y-3">
                        {communities.map((comm) => {
                            return (
                                <button key={comm.id}
                                    onClick={() => handleCommunitySelect(comm.id, comm.name)}
                                    className="w-full bg-white p-4 rounded-2xl shadow-sm border border-slate-200 hover:border-blue-500 hover:bg-blue-50 transition-all flex items-center gap-4 text-left">
                                    <div className="w-12 h-12 rounded-full bg-ink flex items-center justify-center text-cream font-serif font-bold text-lg flex-shrink-0">
                                        {(comm.name || '부')[0]}
                                    </div>
                                    <div className="flex-1">
                                        <div className="font-bold text-slate-800 text-lg">{comm.name}</div>
                                        {comm.subgroups && comm.subgroups.length > 0 && (
                                            <div className="text-xs text-slate-400 mt-0.5">{comm.subgroups.slice(0, 3).map(s => typeof s === 'string' ? s : s.name).join(', ')}{comm.subgroups.length > 3 ? ' 외...' : ''}</div>
                                        )}
                                    </div>
                                    <Icon name="arrowRight" className="text-slate-300" />
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    if (view === 'subgroup_select') {
        const selectedComm = communities.find(c => c.id === (tempUser ? tempUser.departmentId : null));
        return (
            <div
                className="min-h-screen bg-slate-50 p-6 flex flex-col items-center justify-center"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 72px)' }}
            >
                <div className="w-full max-w-2xl mb-4">
                    <button onClick={() => setView('community_select')} className="text-sm text-slate-400 flex items-center hover:text-slate-600">
                        <Icon name="back" size={16} className="mr-1" /> 뒤로가기
                    </button>
                </div>
                <div className="text-center mb-6">
                    <h2 className="text-xl font-bold text-slate-800">{tempUser?.churchName ? `${tempUser.churchName} 소그룹 선택` : '소그룹 선택'}</h2>
                    <p className="text-slate-500 text-sm">{tempUser?.departmentName} 내의 소그룹을 선택해주세요.</p>
                    <p className="mx-auto mt-3 max-w-lg rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-left text-xs font-bold leading-5 text-indigo-800">
                        주일학교 선생님은 먼저 자신의 소그룹을 선택하고, 가입 후 <b>메뉴 → 공동체 선택</b>에서 맡은 반을 추가하세요.
                    </p>
                </div>
                {(!selectedComm || !Array.isArray(selectedComm.subgroups)
                    || selectedComm.subgroups.length === 0) ? (
                    <div className="w-full max-w-2xl text-center py-12 bg-white rounded-2xl border border-slate-200 shadow-sm">
                        <p className="font-bold text-slate-600">이 부서에 소그룹이 없습니다.</p>
                        <button onClick={() => handleSubgroupSelect('')}
                            className="mt-4 bg-blue-600 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-blue-700 text-sm">
                            소그룹 없이 계속하기
                        </button>
                    </div>
                ) : (
                    <div className="w-full max-w-2xl grid grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto content-start">
                        {selectedComm.subgroups.map((sub, idx) => {
                            const subName = typeof sub === 'string' ? sub : sub.name;
                            return (
                                <button key={typeof sub === 'string' ? idx : sub.id} onClick={() => handleSubgroupSelect(sub)}
                                    className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 hover:border-blue-500 hover:bg-blue-50 transition-all text-center flex flex-col items-center justify-center aspect-video">
                                    <span className="text-2xl mb-2 opacity-80">🏕️</span>
                                    <span className="font-bold text-slate-700 text-sm">{subName}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    return null;
};

export default PlanSelectionView;
