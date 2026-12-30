// 개발용 가짜 setCoAdmin/listChurchAdmins. 실제 화면 함수(getCoAdminChurchId 등)는 그대로 옮겨 둔다.
const state = () => window.__CO_ADMIN_PREVIEW_ADMINS__;

export const listChurchAdmins = async () => {
    const { primary, coAdmins } = state();
    return {
        primary,
        coAdmins: [...coAdmins].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
        canManage: window.__CO_ADMIN_PREVIEW_AUTH__?.uid === primary.uid,
    };
};

export const setCoAdmin = async ({ memberUid, enabled }) => {
    const admins = state();
    const data = window.__CO_ADMIN_PREVIEW_DATA__[`users/${memberUid}`] || {};
    admins.coAdmins = admins.coAdmins.filter(admin => admin.uid !== memberUid);
    if (enabled) admins.coAdmins.push({ uid: memberUid, name: data.name || '' });
    return { status: enabled ? 'added' : 'removed', memberUid, enabled, coAdminCount: admins.coAdmins.length };
};

// 화면용 계산은 실제 파일 것을 그대로 쓴다(이 파일에서 가져올 때는 가짜로 바꾸지 않음).
export { getCoAdminChurchId, buildCoAdminViewUser } from '../../utils/coAdminUser.js';
