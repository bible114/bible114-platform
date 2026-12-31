import React, { useEffect, useState } from 'react';
import { markNtNoticeSeen, shouldShowNtNotice } from '../../utils/ntNotice';

const NtNoticeModal = ({ currentUser }) => {
    const [show, setShow] = useState(false);
    const uid = currentUser && currentUser.uid;
    const planId = currentUser && currentUser.planId;

    // 앱을 켜 둔 채 새해가 된 분도 다시 화면으로 돌아올 때 보인다.
    useEffect(() => {
        const check = () => setShow(shouldShowNtNotice({ uid, planId }));
        check();
        document.addEventListener('visibilitychange', check);
        return () => document.removeEventListener('visibilitychange', check);
    }, [uid, planId]);

    if (!show) return null;

    const close = () => {
        markNtNoticeSeen({ uid });
        setShow(false);
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="nt-notice-title" className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl text-center" style={{ wordBreak: 'keep-all' }}>
                <div className="text-5xl mb-4">📖</div>
                <h3 id="nt-notice-title" className="text-xl font-bold text-slate-800 mb-3">신약일독은 3회 읽으면<br />1독이 됩니다</h3>
                <p className="text-base text-slate-600 leading-relaxed mb-6">
                    2027년 1월 1일부터 마치는<br />신약일독에 적용됩니다.<br />
                    지금까지의 독수는 그대로입니다.
                </p>
                <button onClick={close} className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 transition-colors">확인</button>
            </div>
        </div>
    );
};

export default NtNoticeModal;
