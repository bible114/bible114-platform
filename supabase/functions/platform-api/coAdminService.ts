import { isCoAdminOf, isPlatformRole } from "../_shared/authz.ts";
import { PlatformError } from "../_shared/errors.ts";
import {
  beginTransaction,
  commitWrites,
  getDocument,
  rollbackTransaction,
  runRootCollectionQuery,
  updateWrite,
} from "../_shared/firestore.ts";
import { hasSocialProvider } from "./recordLinkCore.ts";

// 교역자 등을 "추가 관리자"로 넣고 빼는 서버 action.
// - users/{uid}.coAdminChurchId 가 권한 표시다(역할은 member 그대로).
// - churches/{id}/private/coAdmins 는 인원 상한과 목록을 transaction으로 지키는 원장이다.
// - churches/{id}/adminActions/{requestId} 에 누가·누구를·언제·추가/해제를 남긴다(멱등 ledger 겸용).
export const SET_CO_ADMIN_ACTION = "setCoAdmin" as const;
export const LIST_CHURCH_ADMINS_ACTION = "listChurchAdmins" as const;
export const MAX_CO_ADMINS = 20;
export const UNAFFILIATED_CHURCH_ID = "unaffiliated_v1";
const REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RecordValue = Record<string, unknown>;
type Service = { token: string; projectId: string };
export type CoAdminIdentity = { uid: string; anonymous: boolean };
export type SetCoAdminInput = {
  requestId: string;
  churchId: string;
  memberUid: string;
  enabled: boolean;
};
export type SetCoAdminResult = {
  status: "added" | "removed" | "alreadySet";
  churchId: string;
  memberUid: string;
  enabled: boolean;
  coAdminCount: number;
};
export type CoAdminDependencies = {
  beginTransaction: typeof beginTransaction;
  commitWrites: typeof commitWrites;
  getDocument: typeof getDocument;
  rollbackTransaction: typeof rollbackTransaction;
  runRootCollectionQuery: typeof runRootCollectionQuery;
  updateWrite: typeof updateWrite;
  now: () => Date;
};
const DEFAULT_DEPENDENCIES: CoAdminDependencies = {
  beginTransaction,
  commitWrites,
  getDocument,
  rollbackTransaction,
  runRootCollectionQuery,
  updateWrite,
  now: () => new Date(),
};

const isRecord = (value: unknown): value is RecordValue =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const conflict = (message: string) =>
  new PlatformError("CONFLICT", { message });
const safeId = (value: unknown): string | null =>
  typeof value === "string" && value === value.trim() && value.length >= 1 &&
    value.length <= 128 && !value.includes("/") && value !== "." &&
    value !== ".." && !/[\u0000-\u001f\u007f]/.test(value)
    ? value
    : null;
const uidList = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.flatMap((uid) => safeId(uid) ? [uid as string] : []))]
    : [];
const displayName = (value: unknown): string =>
  typeof value === "string" ? value.trim().slice(0, 50) : "";

/** 대표 관리자(교회를 등록한 분)인지: 역할·교회·private/admin 증명이 모두 맞아야 한다. */
export const isPrimaryChurchAdmin = (
  uid: string,
  actor: RecordValue | null,
  churchId: string,
  church: RecordValue | null,
  privateAdmin: RecordValue | null,
): boolean => {
  if (
    !actor || actor.isDeleted === true || actor.role !== "churchAdmin" ||
    actor.churchId !== churchId || !church
  ) return false;
  // rotateChurchAccessCode와 같은 방식: private/admin이 있으면 그것만, 없으면 옛 church.adminUid.
  if (privateAdmin) return safeId(privateAdmin.adminUid) === uid;
  return safeId(church.adminUid) === uid;
};

const validateInput = (
  identity: CoAdminIdentity,
  rawInput: SetCoAdminInput,
): { actorUid: string; input: SetCoAdminInput } => {
  const actorUid = safeId(identity?.uid);
  if (identity?.anonymous !== false || !actorUid) {
    throw new PlatformError("FORBIDDEN");
  }
  const churchId = safeId(rawInput?.churchId);
  const memberUid = safeId(rawInput?.memberUid);
  if (
    !isRecord(rawInput) ||
    Object.keys(rawInput).sort().join(",") !==
      "churchId,enabled,memberUid,requestId" ||
    typeof rawInput.requestId !== "string" ||
    !REQUEST_ID_PATTERN.test(rawInput.requestId) ||
    !churchId || churchId !== rawInput.churchId ||
    !memberUid || memberUid !== rawInput.memberUid ||
    typeof rawInput.enabled !== "boolean"
  ) {
    throw new PlatformError("BAD_REQUEST");
  }
  if (churchId === UNAFFILIATED_CHURCH_ID) {
    throw conflict("이 공동체에는 관리자를 추가할 수 없어요.");
  }
  if (memberUid === actorUid) {
    throw conflict("본인은 관리자로 추가하거나 해제할 수 없어요.");
  }
  return {
    actorUid,
    input: {
      requestId: rawInput.requestId,
      churchId,
      memberUid,
      enabled: rawInput.enabled,
    },
  };
};

const validateReplay = (
  ledger: RecordValue,
  input: SetCoAdminInput,
  actorUid: string,
): SetCoAdminResult => {
  const result = ledger.result;
  if (
    ledger.action !== SET_CO_ADMIN_ACTION || ledger.actorUid !== actorUid ||
    ledger.memberUid !== input.memberUid ||
    ledger.churchId !== input.churchId || ledger.enabled !== input.enabled ||
    !isRecord(result) ||
    !["added", "removed", "alreadySet"].includes(String(result.status)) ||
    result.memberUid !== input.memberUid ||
    result.churchId !== input.churchId || result.enabled !== input.enabled ||
    !Number.isSafeInteger(result.coAdminCount)
  ) {
    throw conflict("같은 요청 번호가 다른 관리자 작업에 사용되었습니다.");
  }
  return result as SetCoAdminResult;
};

export const setCoAdmin = async (
  service: Service,
  identity: CoAdminIdentity,
  rawInput: SetCoAdminInput,
  dependencies: CoAdminDependencies = DEFAULT_DEPENDENCIES,
): Promise<SetCoAdminResult> => {
  const { actorUid, input } = validateInput(identity, rawInput);
  const churchPath = `churches/${input.churchId}`;
  const actorPath = `users/${actorUid}`;
  const memberPath = `users/${input.memberUid}`;
  const listPath = `${churchPath}/private/coAdmins`;
  const ledgerPath = `${churchPath}/adminActions/${input.requestId}`;
  const transaction = await dependencies.beginTransaction(
    service.token,
    service.projectId,
  );
  const read = (path: string) =>
    dependencies.getDocument<RecordValue>(
      service.token,
      service.projectId,
      path,
      { transaction },
    );
  try {
    const [
      actorDocument,
      memberDocument,
      churchDocument,
      privateAdminDocument,
      listDocument,
      rosterDocument,
      ledgerDocument,
    ] = await Promise.all([
      read(actorPath),
      read(memberPath),
      read(churchPath),
      read(`${churchPath}/private/admin`),
      read(listPath),
      read(`${churchPath}/roster/${input.memberUid}`),
      read(ledgerPath),
    ]);
    const actor = actorDocument?.data ?? null;
    if (!actor || actor.isDeleted === true) {
      throw new PlatformError("FORBIDDEN");
    }
    const platformAdmin = isPlatformRole(actor.role);
    const primaryAdmin = isPrimaryChurchAdmin(
      actorUid,
      actor,
      input.churchId,
      churchDocument?.data ?? null,
      privateAdminDocument?.data ?? null,
    );
    // 추가 관리자는 다른 관리자를 넣거나 뺄 수 없다.
    if (!platformAdmin && !primaryAdmin) {
      throw new PlatformError("FORBIDDEN", {
        message: "관리자 추가·해제는 대표 관리자만 할 수 있어요.",
      });
    }
    if (ledgerDocument) {
      const replay = validateReplay(ledgerDocument.data, input, actorUid);
      await dependencies.rollbackTransaction(
        service.token,
        service.projectId,
        transaction,
      ).catch(() => {});
      return replay;
    }
    const church = churchDocument?.data;
    if (!church || church.isDeleted === true || church.isVirtual === true) {
      throw new PlatformError("NOT_FOUND", {
        message: "운영 중인 교회를 찾을 수 없어요.",
      });
    }
    const listed = uidList(listDocument?.data.uids);
    const member = memberDocument?.data ?? null;
    const currentlyThisChurch = member?.coAdminChurchId === input.churchId;
    const now = dependencies.now();
    let nextList = listed;
    let status: SetCoAdminResult["status"];
    const writes = [];

    if (input.enabled) {
      if (!member || member.role !== "member") {
        throw new PlatformError("NOT_FOUND", {
          message: "관리자로 추가할 교인을 찾을 수 없어요.",
        });
      }
      if (member.isDeleted === true || member.recordLinkedAway === true) {
        throw conflict("삭제되었거나 닫힌 계정은 관리자로 추가할 수 없어요.");
      }
      const isMember = member.churchId === input.churchId ||
        (rosterDocument !== null &&
          (rosterDocument.data.uid === undefined ||
            rosterDocument.data.uid === input.memberUid));
      if (!isMember) {
        throw conflict("이 교회 교인만 관리자로 추가할 수 있어요.");
      }
      if (!hasSocialProvider(member)) {
        throw conflict(
          "카카오나 구글로 로그인하는 분만 관리자로 추가할 수 있어요.",
        );
      }
      if (
        typeof member.coAdminChurchId === "string" &&
        member.coAdminChurchId !== "" && !currentlyThisChurch
      ) {
        throw conflict("이미 다른 교회의 관리자로 추가된 분이에요.");
      }
      if (currentlyThisChurch) {
        status = "alreadySet";
        if (!listed.includes(input.memberUid)) {
          nextList = [...listed, input.memberUid];
        }
      } else {
        if (
          listed.filter((uid) => uid !== input.memberUid).length >=
            MAX_CO_ADMINS
        ) {
          throw conflict(
            `관리자는 대표 관리자 외에 ${MAX_CO_ADMINS}명까지 추가할 수 있어요.`,
          );
        }
        status = "added";
        nextList = [
          ...listed.filter((uid) => uid !== input.memberUid),
          input.memberUid,
        ];
      }
    } else {
      // 해제는 계정 상태와 상관없이 언제든 할 수 있어야 한다(권한 정리).
      nextList = listed.filter((uid) => uid !== input.memberUid);
      status = currentlyThisChurch || nextList.length !== listed.length
        ? "removed"
        : "alreadySet";
    }

    if (
      member && (input.enabled ? !currentlyThisChurch : currentlyThisChurch)
    ) {
      writes.push(
        dependencies.updateWrite(service.projectId, memberPath, {
          coAdminChurchId: input.enabled ? input.churchId : null,
          coAdminUpdatedAt: now,
          updatedAt: now,
        }, {
          updateMask: ["coAdminChurchId", "coAdminUpdatedAt", "updatedAt"],
          exists: true,
        }),
      );
    }
    if (
      nextList.length !== listed.length ||
      nextList.some((uid, index) => uid !== listed[index]) || !listDocument
    ) {
      writes.push(
        dependencies.updateWrite(service.projectId, listPath, {
          uids: nextList,
          updatedAt: now,
        }),
      );
    }
    const result: SetCoAdminResult = {
      status,
      churchId: input.churchId,
      memberUid: input.memberUid,
      enabled: input.enabled,
      coAdminCount: nextList.length,
    };
    writes.push(
      dependencies.updateWrite(service.projectId, ledgerPath, {
        schemaVersion: 1,
        action: SET_CO_ADMIN_ACTION,
        requestId: input.requestId,
        churchId: input.churchId,
        actorUid,
        actorRole: platformAdmin ? "platformAdmin" : "churchAdmin",
        memberUid: input.memberUid,
        enabled: input.enabled,
        result,
        createdAt: now,
      }, { exists: false }),
    );
    await dependencies.commitWrites(
      service.token,
      service.projectId,
      writes,
      { transaction },
    );
    return result;
  } catch (error) {
    await dependencies.rollbackTransaction(
      service.token,
      service.projectId,
      transaction,
    ).catch(() => {});
    throw error;
  }
};

export type ChurchAdminSummary = { uid: string; name: string };
export type ListChurchAdminsResult = {
  primary: ChurchAdminSummary | null;
  coAdmins: ChurchAdminSummary[];
  canManage: boolean;
};

/** 설정 탭의 관리자 목록. 이름과 uid만 돌려준다. */
export const listChurchAdmins = async (
  service: Service,
  identity: CoAdminIdentity,
  rawInput: { churchId: string },
  dependencies: CoAdminDependencies = DEFAULT_DEPENDENCIES,
): Promise<ListChurchAdminsResult> => {
  const actorUid = safeId(identity?.uid);
  const churchId = safeId(rawInput?.churchId);
  if (identity?.anonymous !== false || !actorUid) {
    throw new PlatformError("FORBIDDEN");
  }
  if (!churchId || churchId !== rawInput.churchId) {
    throw new PlatformError("BAD_REQUEST");
  }
  const read = (path: string) =>
    dependencies.getDocument<RecordValue>(
      service.token,
      service.projectId,
      path,
    );
  const churchPath = `churches/${churchId}`;
  const [actorDocument, churchDocument, privateAdminDocument] = await Promise
    .all([
      read(`users/${actorUid}`),
      read(churchPath),
      read(`${churchPath}/private/admin`),
    ]);
  const actor = actorDocument?.data ?? null;
  const church = churchDocument?.data ?? null;
  const privateAdmin = privateAdminDocument?.data ?? null;
  const platformAdmin = Boolean(actor) && actor!.isDeleted !== true &&
    isPlatformRole(actor!.role);
  const primaryAdmin = isPrimaryChurchAdmin(
    actorUid,
    actor,
    churchId,
    church,
    privateAdmin,
  );
  // 옛 자료에서 private/admin이 비어 있어도 대표 관리자 화면은 목록을 볼 수 있게 한다.
  const sameChurchAdmin = Boolean(actor) && actor!.isDeleted !== true &&
    actor!.role === "churchAdmin" && actor!.churchId === churchId;
  if (
    !platformAdmin && !primaryAdmin && !sameChurchAdmin &&
    !isCoAdminOf(actor, churchId)
  ) {
    throw new PlatformError("FORBIDDEN");
  }
  const primaryUid = safeId(privateAdmin?.adminUid) ||
    safeId(church?.adminUid);
  const [primaryDocument, coAdminDocuments] = await Promise.all([
    primaryUid ? read(`users/${primaryUid}`) : Promise.resolve(null),
    dependencies.runRootCollectionQuery<RecordValue>(
      service.token,
      service.projectId,
      "users",
      "coAdminChurchId",
      churchId,
      { limit: MAX_CO_ADMINS * 2 },
    ),
  ]);
  const coAdmins = coAdminDocuments
    .filter(({ data }) => data.isDeleted !== true && data.role === "member")
    .map(({ name, data }) => ({
      uid: name.split("/").at(-1) || "",
      name: displayName(data.name),
    }))
    .filter(({ uid }) => uid)
    .sort((left, right) => left.name.localeCompare(right.name, "ko"));
  return {
    primary: primaryUid && primaryDocument
      ? { uid: primaryUid, name: displayName(primaryDocument.data.name) }
      : null,
    coAdmins,
    canManage: platformAdmin || primaryAdmin,
  };
};
