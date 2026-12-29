import { auth } from './firebase';
import { callPlatformApi } from './platformApi';

const LINK_STATUSES = new Set(['none', 'pending', 'linked', 'rejected']);
const LINK_ID = /^[0-9a-f]{64}$/;

const call = (action, payload = {}, options = {}) => callPlatformApi(action, payload, {
    expectedUid: auth.currentUser?.uid,
    timeoutMs: 30_000,
    ...options,
}).then(response => {
    if (response?.ok !== true || response.action !== action || !response.result) {
        throw new Error('결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    return response.result;
});

const statusResult = result => ({
    status: LINK_STATUSES.has(result.status) ? result.status : 'none',
    churchName: typeof result.churchName === 'string' ? result.churchName : '',
});

export const getRecordLinkStatus = () => call('getRecordLinkStatus').then(statusResult);

export const requestRecordLink = ({ churchId, name, birthdate }, options) => (
    call('requestRecordLink', { churchId, name: name.trim(), birthdate }, options).then(statusResult)
);

export const listRecordLinks = churchId => call('listRecordLinks', { churchId }).then(result => (
    Array.isArray(result.links) ? result.links.filter(link => LINK_ID.test(link?.linkId)) : []
));

export const decideRecordLink = ({ linkId, revision }, decision, confirmed) => (
    call('decideRecordLink', { linkId, revision, decision, confirmed })
);

export const undoRecordLink = ({ linkId, revision }) => (
    call('undoRecordLink', { linkId, revision, confirmed: true })
);

// 이 카카오·구글 계정에 연결된 예전 계정이 있으면 그 계정으로 로그인한다. 없으면 null.
export const openLinkedRecord = async () => {
    let result;
    try {
        result = await call('openLinkedRecord');
    } catch (error) {
        // 연결이 없거나(404) 이 기능이 없는 서버(400)면 원래 흐름을 잇는다.
        if ([400, 404].includes(Number(error?.status))) return null;
        throw error;
    }
    if (typeof result.customToken !== 'string' || !result.customToken) return null;
    return auth.signInWithCustomToken(result.customToken);
};
