// 추가 관리자 화면 값 계산(외부 모듈 없음 — 검증 스크립트에서도 불러 쓴다).
/** 로그인한 교인이 추가 관리자로 맡은 교회 id. 대표 관리자·플랫폼 관리자는 null. */
export const getCoAdminChurchId = user => (
    user && user.role === 'member' && typeof user.coAdminChurchId === 'string' && user.coAdminChurchId
        ? user.coAdminChurchId
        : null
);

/**
 * 관리 화면에 넘길 사용자 값. 원래 currentUser는 바꾸지 않고 새 객체를 만든다.
 * 관리 화면은 churchId·churchName으로 교회를 고르므로 맡은 교회로 바꿔 넣는다.
 */
export const buildCoAdminViewUser = (user, churchName) => {
    const churchId = getCoAdminChurchId(user);
    if (!churchId) return null;
    return Object.freeze({
        uid: user.uid,
        name: user.name,
        role: 'member',
        isCoAdmin: true,
        churchId,
        churchName: churchName || '',
    });
};
