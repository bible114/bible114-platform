import { PlatformError } from "./errors.ts";

export type PlatformRole =
  | "member"
  | "churchAdmin"
  | "platformAdmin"
  | "superAdmin";

export type AuthorizationUser = {
  role?: unknown;
  churchId?: unknown;
  primaryOrgId?: unknown;
  isDeleted?: unknown;
  coAdminChurchId?: unknown;
  recordLinkedAway?: unknown;
};

export const normalizeRole = (role: unknown): PlatformRole => {
  if (
    role === "churchAdmin" || role === "platformAdmin" || role === "superAdmin"
  ) return role;
  return "member";
};

export const requireActiveUser = <T extends AuthorizationUser>(
  user: T | null,
): T => {
  if (!user || user.isDeleted === true) throw new PlatformError("FORBIDDEN");
  return user;
};

export const requireRole = (
  user: AuthorizationUser | null,
  allowed: readonly PlatformRole[],
): PlatformRole => {
  const activeUser = requireActiveUser(user);
  const role = normalizeRole(activeUser.role);
  if (!allowed.includes(role)) throw new PlatformError("FORBIDDEN");
  return role;
};

export const isPlatformRole = (role: unknown): boolean =>
  role === "platformAdmin" || role === "superAdmin";

// 추가 관리자(교역자 등): 역할은 일반 교인(member) 그대로 두고
// users.coAdminChurchId로만 표시한다. 이 값은 서버 setCoAdmin action만 쓴다.
export const isCoAdminOf = (
  user: AuthorizationUser | null,
  organizationId: string,
): boolean =>
  Boolean(user) && user!.isDeleted !== true &&
  user!.recordLinkedAway !== true &&
  normalizeRole(user!.role) === "member" &&
  typeof organizationId === "string" && organizationId.length > 0 &&
  typeof user!.coAdminChurchId === "string" &&
  user!.coAdminChurchId === organizationId;

export const requireOrganizationAdmin = (
  user: AuthorizationUser | null,
  organizationId: string,
): void => {
  const activeUser = requireActiveUser(user);
  if (isPlatformRole(activeUser.role)) return;
  if (isCoAdminOf(activeUser, organizationId)) return;
  const ownOrganizationId = typeof activeUser.churchId === "string"
    ? activeUser.churchId
    : typeof activeUser.primaryOrgId === "string"
    ? activeUser.primaryOrgId
    : null;
  if (
    normalizeRole(activeUser.role) !== "churchAdmin" || !organizationId ||
    ownOrganizationId !== organizationId
  ) {
    throw new PlatformError("FORBIDDEN");
  }
};

// 관리자가 자기 자신의 달란트를 팔거나 돌려받거나 초기화하지 못하게 한다.
// (대표 관리자는 교인 목록에 없어서 원래 불가능하고, 추가 관리자는 교인이라 따로 막는다.)
export const requireNotSelfTarget = (
  user: AuthorizationUser | null,
  actorUid: string,
  targetUid: unknown,
): void => {
  if (isPlatformRole(user?.role)) return;
  if (typeof targetUid === "string" && targetUid === actorUid) {
    throw new PlatformError("FORBIDDEN", {
      message: "본인 달란트는 다른 관리자가 처리해 주세요.",
    });
  }
};
