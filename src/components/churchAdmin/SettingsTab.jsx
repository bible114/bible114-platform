const AdminList = ({ churchAdmins }) => {
    const primary = churchAdmins?.primary || null;
    const coAdmins = Array.isArray(churchAdmins?.coAdmins) ? churchAdmins.coAdmins : [];
    return (
        <div id="admin-settings-admins" className="bg-white rounded-2xl p-4 border border-slate-100">
            <p className="font-bold text-slate-700 mb-1">관리자</p>
            <p className="text-xs text-slate-400 mb-3">
                이 교회의 관리 화면을 함께 쓰는 분들이에요. 관리자 추가와 해제는 대표 관리자만 할 수 있어요.
            </p>
            {!churchAdmins?.loaded ? (
                <p className="text-xs font-bold text-slate-300">불러오는 중...</p>
            ) : (
                <ul className="divide-y divide-slate-100">
                    <li className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0 truncate text-sm font-bold text-slate-800">{primary?.name || '대표 관리자'}</span>
                        <span className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-white">대표</span>
                    </li>
                    {coAdmins.map(admin => (
                        <li key={admin.uid} className="flex items-center justify-between gap-3 py-2.5">
                            <span className="min-w-0 truncate text-sm font-bold text-slate-800">{admin.name || '이름 없음'}</span>
                            <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">관리자</span>
                        </li>
                    ))}
                    {coAdmins.length === 0 && (
                        <li className="py-2.5 text-xs font-bold text-slate-400">추가된 관리자가 아직 없어요.</li>
                    )}
                </ul>
            )}
        </div>
    );
};

const SettingsTab = ({
    currentUser, churchInfo,
    printMemberGuide, printAdminManual,
    newChurchCode, setNewChurchCode, saveChurchCode, savingCode,
    isCoAdminView = false, churchAdmins = null,
}) => (
    <div id="admin-tut-settings-section" className="space-y-4 max-w-2xl">
        <div className="bg-white rounded-2xl p-4 border border-slate-100">
            <p className="font-bold text-slate-700 mb-1">🖨️ 인쇄물</p>
            <p className="text-xs text-slate-400 mb-3">
                A4 용지에 인쇄해서 사용하세요. 성도용 안내문에는 기존 성도의 기록 연결과 신규 성도의 가입 방법이 큰 글씨로 담기고{churchInfo?.churchCode ? ' 입장코드도 함께 인쇄돼요' : ' 입장코드 자리는 빈칸이라 직접 적어주시면 돼요'}. 관리자 매뉴얼은 책상에 두고 보는 용도예요.
            </p>
            <div className="flex flex-wrap gap-2">
                <button onClick={printMemberGuide} className="bg-emerald-600 text-white font-bold px-4 py-2.5 rounded-xl text-sm hover:bg-emerald-700">📱 성도용 로그인·가입 안내문 인쇄</button>
                <button onClick={printAdminManual} className="bg-slate-700 text-white font-bold px-4 py-2.5 rounded-xl text-sm hover:bg-slate-800">📘 관리자 매뉴얼 인쇄</button>
            </div>

            {!isCoAdminView && (
                <p className="mt-2 text-xs font-bold text-amber-700">입장코드를 입력하거나 변경한 직후 인쇄하면 코드가 자동으로 들어갑니다. 나중에 인쇄하면 빈칸에 직접 적어주세요.</p>
            )}
        </div>
        {/* 입장코드 변경은 대표 관리자만 한다. 추가 관리자 화면에는 이 칸을 두지 않는다. */}
        {!isCoAdminView && (
            <div className="bg-white rounded-2xl p-4 border border-slate-100">
                <p className="font-bold text-slate-700 mb-1">교회 입장코드 변경</p>
                <p className="text-xs text-slate-400 mb-3">교인들이 가입할 때 사용하는 코드입니다.</p>
                <div className="flex gap-2">
                    <input type="text" value={newChurchCode} onChange={e => setNewChurchCode(e.target.value)} maxLength={128}
                        placeholder="새 입장코드 (4~128자)" className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm" />
                    <button onClick={saveChurchCode} disabled={savingCode}
                        className="bg-indigo-600 text-white font-bold px-4 rounded-xl text-sm disabled:opacity-50 hover:bg-indigo-700">
                        {savingCode ? '...' : '변경'}
                    </button>
                </div>
            </div>
        )}
        <AdminList churchAdmins={churchAdmins} />
        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 text-xs text-slate-400">
            <p className="font-bold text-slate-600 mb-1">교회 정보</p>
            <p>교회명: {churchInfo?.name}</p>
            <p>{isCoAdminView ? '내 역할: 관리자' : `대표 관리자: ${currentUser.name}`}</p>
        </div>
    </div>
);

export default SettingsTab;
