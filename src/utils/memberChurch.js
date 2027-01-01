// 회원이 소속된 교회. 옛 가입 방식은 churchId, 개인 계정(카카오·구글)은 primaryOrgId에 적힌다.
export const getMemberChurchId = user => (
    (user?.accountType === 'personal' ? user.primaryOrgId : user?.churchId) || user?.primaryOrgId || user?.churchId || null
);
