import { auth } from './firebase';
import { callPlatformApi, createRequestId } from './platformApi';

// 교역자 등 추가 관리자. 넣고 빼기는 대표 관리자만, 서버 setCoAdmin action으로만 한다.
export const MAX_CO_ADMINS = 20;

const call = (action, payload, options = {}) => callPlatformApi(action, payload, {
    expectedUid: auth.currentUser?.uid,
    timeoutMs: 30_000,
    ...options,
}).then(response => {
    if (response?.ok !== true || response.action !== action || !response.result) {
        throw new Error('결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    return response.result;
});

const summary = value => (
    value && typeof value.uid === 'string' && value.uid
        ? { uid: value.uid, name: typeof value.name === 'string' ? value.name : '' }
        : null
);

export const listChurchAdmins = churchId => call('listChurchAdmins', { churchId }).then(result => ({
    primary: summary(result.primary),
    coAdmins: Array.isArray(result.coAdmins) ? result.coAdmins.map(summary).filter(Boolean) : [],
    canManage: result.canManage === true,
}));

export const setCoAdmin = ({ churchId, memberUid, enabled }, options = {}) => call(
    'setCoAdmin',
    { churchId, memberUid, enabled: enabled === true },
    { requestId: options.requestId || createRequestId() },
);

export { buildCoAdminViewUser, getCoAdminChurchId } from './coAdminUser.js';
