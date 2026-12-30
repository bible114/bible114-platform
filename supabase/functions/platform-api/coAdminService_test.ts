import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isCoAdminOf,
  requireNotSelfTarget,
  requireOrganizationAdmin,
} from "../_shared/authz.ts";
import { PlatformError } from "../_shared/errors.ts";
import {
  decodeFirestoreFields,
  type FirestoreDocument,
  type FirestoreValue,
  type FirestoreWrite,
  updateWrite,
} from "../_shared/firestore.ts";
import {
  type CoAdminDependencies,
  listChurchAdmins,
  MAX_CO_ADMINS,
  setCoAdmin,
} from "./coAdminService.ts";
import {
  type MemberLifecycleDependencies,
  setMemberActiveState,
} from "./memberLifecycleService.ts";
import { parsePlatformApiRequest } from "./core.ts";

// 가짜 자료만 쓴다(실제 교인·교회 이름 없음). 메모리 저장소에서 transaction 충돌까지 흉내 낸다.
const PREFIX = "projects/p/databases/(default)/documents/";
const SERVICE = { token: "t", projectId: "p" };
const NOW = new Date("2026-12-30T03:00:00.000Z");
type Data = Record<string, unknown>;
let counter = 0;
const rid = () => {
  counter += 1;
  return `123e4567-e89b-42d3-a456-${String(counter).padStart(12, "0")}`;
};
const who = (uid: string) => ({ uid, anonymous: false });

const seed = (): Record<string, Data> => ({
  "churches/c1": { name: "가나안시험교회", isDeleted: false },
  "churches/c1/private/admin": { adminUid: "admin1", adminEmail: "a@x.test" },
  "churches/c2": { name: "다른시험교회", isDeleted: false },
  "churches/c2/private/admin": { adminUid: "admin2" },
  "churches/legacy": { name: "옛시험교회", adminUid: "adminL" },
  "churches/unaffiliated_v1": { name: "가상", isVirtual: true },
  "settings/platformStats": { total_readers: 10 },
  "users/admin1": { name: "대표1", role: "churchAdmin", churchId: "c1" },
  "users/admin2": { name: "대표2", role: "churchAdmin", churchId: "c2" },
  "users/adminL": { name: "옛대표", role: "churchAdmin", churchId: "legacy" },
  "users/fake": { name: "가짜대표", role: "churchAdmin", churchId: "c1" },
  "users/platform": { name: "운영", role: "superAdmin" },
  // 옛 교인(users.churchId)
  "users/staff": {
    name: "교역자갑",
    role: "member",
    churchId: "c1",
    authProvider: "kakao.com",
    authProviders: ["kakao.com"],
    isDeleted: false,
    platformStatsReaderCounted: true,
  },
  // 개인 계정 + 명부 행
  "users/staff2": {
    name: "교역자을",
    role: "member",
    accountType: "personal",
    churchId: null,
    primaryOrgId: "c1",
    authProvider: "google.com",
    authProviders: ["google.com"],
  },
  "churches/c1/roster/staff2": { uid: "staff2", name: "교역자을", talent: 0 },
  "users/nologin": { name: "옛가입", role: "member", churchId: "c1" },
  "users/outsider": {
    name: "남",
    role: "member",
    churchId: "c2",
    authProvider: "google.com",
  },
  "users/gone": {
    name: "탈퇴",
    role: "member",
    churchId: "c1",
    isDeleted: true,
    authProvider: "google.com",
  },
  "users/legacyMember": {
    name: "옛교인",
    role: "member",
    churchId: "legacy",
    authProvider: "kakao.com",
  },
});

const harness = (extra: Record<string, Data> = {}) => {
  const state = new Map<string, Data>(Object.entries({ ...seed(), ...extra }));
  const versions = new Map<string, number>();
  let version = 1;
  const reads = new Map<string, Map<string, number>>();
  let tx = 0;
  const doc = <T>(path: string): FirestoreDocument<T> | null =>
    state.has(path)
      ? {
        name: PREFIX + path,
        fields: {},
        data: structuredClone(state.get(path)) as T,
      }
      : null;
  const dependencies: CoAdminDependencies = {
    beginTransaction: async () => {
      const id = `tx-${++tx}`;
      reads.set(id, new Map());
      return id;
    },
    rollbackTransaction: async () => {},
    getDocument: (async <T>(
      _t: string,
      _p: string,
      path: string,
      options: { transaction?: string } = {},
    ) => {
      if (options.transaction) {
        reads.get(options.transaction)?.set(path, versions.get(path) ?? 0);
      }
      return doc<T>(path);
    }) as CoAdminDependencies["getDocument"],
    runRootCollectionQuery: (async <T>(
      _t: string,
      _p: string,
      collection: string,
      field: string,
      value: unknown,
    ) =>
      [...state.keys()].filter((path) =>
        path.split("/").length === 2 && path.startsWith(`${collection}/`) &&
        state.get(path)![field] === value
      ).sort().map((path) => doc<T>(path)!)) as CoAdminDependencies[
        "runRootCollectionQuery"
      ],
    commitWrites: (async (
      _t: string,
      _p: string,
      writes: FirestoreWrite[],
      options: { transaction?: string } = {},
    ) => {
      for (const [path, seen] of reads.get(options.transaction || "") ?? []) {
        if ((versions.get(path) ?? 0) !== seen) {
          throw new PlatformError("FIRESTORE_WRITE_FAILED", {
            details: { status: 409 },
          });
        }
      }
      for (const raw of writes) {
        const write = raw as {
          update: { name: string; fields: Record<string, FirestoreValue> };
          updateMask?: { fieldPaths: string[] };
          currentDocument?: { exists?: boolean };
        };
        const path = write.update.name.slice(PREFIX.length);
        const exists = write.currentDocument?.exists;
        if (exists !== undefined && exists !== state.has(path)) {
          throw new PlatformError("FIRESTORE_WRITE_FAILED", {
            details: { status: 409 },
          });
        }
        const decoded = decodeFirestoreFields(write.update.fields);
        const next = write.updateMask ? { ...(state.get(path) || {}) } : {};
        for (
          const field of write.updateMask?.fieldPaths || Object.keys(decoded)
        ) {
          (next as Data)[field] = decoded[field];
        }
        state.set(path, next);
        versions.set(path, version++);
      }
      return {};
    }) as CoAdminDependencies["commitWrites"],
    updateWrite,
    now: () => new Date(NOW),
  };
  const set = (
    actor: string,
    memberUid: string,
    enabled: boolean,
    churchId = "c1",
    requestId = rid(),
  ) =>
    setCoAdmin(
      SERVICE,
      who(actor),
      { requestId, churchId, memberUid, enabled },
      dependencies,
    );
  const lifecycle = {
    ...dependencies,
  } as unknown as MemberLifecycleDependencies;
  return { state, dependencies, set, lifecycle };
};

const rejectsWith = async (
  promise: Promise<unknown>,
  code: string,
  text?: string,
) => {
  const error = await assertRejects(() => promise, PlatformError);
  assertEquals((error as PlatformError).code, code);
  if (text) assert((error as PlatformError).message.includes(text));
};

Deno.test("대표 관리자는 옛 교인과 명부 교인을 관리자로 추가·해제하고 기록을 남긴다", async () => {
  const { state, set } = harness();
  const added = await set("admin1", "staff", true);
  assertEquals(added.status, "added");
  assertEquals(state.get("users/staff")?.coAdminChurchId, "c1");
  assertEquals(state.get("users/staff")?.role, "member");
  const added2 = await set("admin1", "staff2", true);
  assertEquals(added2.coAdminCount, 2);
  assertEquals(state.get("churches/c1/private/coAdmins")?.uids, [
    "staff",
    "staff2",
  ]);
  const removed = await set("admin1", "staff", false);
  assertEquals(removed.status, "removed");
  assertEquals(state.get("users/staff")?.coAdminChurchId, null);
  assertEquals(state.get("churches/c1/private/coAdmins")?.uids, ["staff2"]);
  const logs = [...state.entries()].filter(([path]) =>
    path.startsWith("churches/c1/adminActions/")
  ).map(([, data]) => data);
  assertEquals(logs.length, 3);
  assert(
    logs.every((log) =>
      log.actorUid === "admin1" &&
      String(log.createdAt) === NOW.toISOString()
    ),
  );
  assertEquals(logs.map((log) => log.enabled), [true, true, false]);
});

Deno.test("플랫폼 관리자와 옛 방식(church.adminUid) 대표 관리자도 할 수 있다", async () => {
  const { state, set } = harness();
  assertEquals((await set("platform", "staff", true)).status, "added");
  assertEquals(
    (await set("adminL", "legacyMember", true, "legacy")).status,
    "added",
  );
  assertEquals(state.get("users/legacyMember")?.coAdminChurchId, "legacy");
});

Deno.test("권한 없음: 추가 관리자·일반 교인·다른 교회 관리자·증명 없는 churchAdmin", async () => {
  const { set } = harness();
  await set("admin1", "staff", true);
  // 추가 관리자는 다른 사람을 넣거나 뺄 수 없다(재추가 시도 포함).
  await rejectsWith(set("staff", "staff2", true), "FORBIDDEN");
  await rejectsWith(set("staff", "staff2", false), "FORBIDDEN");
  await rejectsWith(set("nologin", "staff2", true), "FORBIDDEN");
  await rejectsWith(set("admin2", "staff2", true), "FORBIDDEN");
  // private/admin.adminUid가 다른 churchAdmin
  await rejectsWith(set("fake", "staff2", true), "FORBIDDEN");
});

Deno.test("대상 조건: 다른 교회 교인·로그인 없음·삭제·자기 자신·가상 교회·이미 다른 교회 관리자", async () => {
  const { state, set } = harness();
  await rejectsWith(set("admin1", "outsider", true), "CONFLICT", "교인만");
  await rejectsWith(set("admin1", "nologin", true), "CONFLICT", "카카오");
  await rejectsWith(set("admin1", "gone", true), "CONFLICT");
  await rejectsWith(set("admin1", "nobody", true), "NOT_FOUND");
  await rejectsWith(set("admin1", "admin2", true), "NOT_FOUND");
  await rejectsWith(set("admin1", "admin1", true), "CONFLICT", "본인");
  await rejectsWith(
    set("platform", "staff", true, "unaffiliated_v1"),
    "CONFLICT",
  );
  state.set("users/outsider", {
    ...state.get("users/outsider")!,
    coAdminChurchId: "c2",
  });
  state.set("churches/c1/roster/outsider", { uid: "outsider", talent: 0 });
  await rejectsWith(
    set("admin1", "outsider", true),
    "CONFLICT",
    "다른 교회",
  );
});

Deno.test("같은 requestId는 같은 결과를 돌려주고 다른 작업에 쓰면 충돌", async () => {
  const { state, set } = harness();
  const requestId = rid();
  const first = await set("admin1", "staff", true, "c1", requestId);
  const again = await set("admin1", "staff", true, "c1", requestId);
  assertEquals(again, first);
  assertEquals(
    [...state.keys()].filter((path) => path.includes("/adminActions/"))
      .length,
    1,
  );
  await rejectsWith(
    set("admin1", "staff", false, "c1", requestId),
    "CONFLICT",
  );
  // 이미 관리자인 사람을 다시 추가하면 상태만 확인한다.
  assertEquals((await set("admin1", "staff", true)).status, "alreadySet");
  // 관리자가 아닌 사람을 해제해도 오류 없이 끝난다.
  assertEquals((await set("admin1", "staff2", false)).status, "alreadySet");
});

Deno.test(`인원 상한은 ${MAX_CO_ADMINS}명`, async () => {
  const extra: Record<string, Data> = {};
  for (let index = 0; index <= MAX_CO_ADMINS; index += 1) {
    extra[`users/m${index}`] = {
      name: `시험${index}`,
      role: "member",
      churchId: "c1",
      authProvider: "google.com",
    };
  }
  const { set } = harness(extra);
  for (let index = 0; index < MAX_CO_ADMINS; index += 1) {
    await set("admin1", `m${index}`, true);
  }
  await rejectsWith(
    set("admin1", `m${MAX_CO_ADMINS}`, true),
    "CONFLICT",
    `${MAX_CO_ADMINS}명`,
  );
  await set("admin1", "m0", false);
  assertEquals(
    (await set("admin1", `m${MAX_CO_ADMINS}`, true)).status,
    "added",
  );
});

Deno.test("관리자 목록은 이름과 uid만 돌려주고 교인은 볼 수 없다", async () => {
  const { set, dependencies } = harness();
  await set("admin1", "staff", true);
  await set("admin1", "staff2", true);
  const byPrimary = await listChurchAdmins(
    SERVICE,
    who("admin1"),
    { churchId: "c1" },
    dependencies,
  );
  assertEquals(byPrimary.primary, { uid: "admin1", name: "대표1" });
  assertEquals(byPrimary.coAdmins.map((admin) => Object.keys(admin)), [
    ["uid", "name"],
    ["uid", "name"],
  ]);
  assertEquals(byPrimary.canManage, true);
  const byCoAdmin = await listChurchAdmins(
    SERVICE,
    who("staff"),
    { churchId: "c1" },
    dependencies,
  );
  assertEquals(byCoAdmin.canManage, false);
  assertEquals(byCoAdmin.coAdmins.length, 2);
  await rejectsWith(
    listChurchAdmins(SERVICE, who("nologin"), { churchId: "c1" }, dependencies),
    "FORBIDDEN",
  );
  await rejectsWith(
    listChurchAdmins(SERVICE, who("staff"), { churchId: "c2" }, dependencies),
    "FORBIDDEN",
  );
});

Deno.test("서버 권한 확인: 추가 관리자는 자기 교회 관리 action만, 삭제·닫힘이면 권한 없음", () => {
  const coAdmin = { role: "member", coAdminChurchId: "c1", churchId: null };
  requireOrganizationAdmin(coAdmin, "c1");
  assert(isCoAdminOf(coAdmin, "c1"));
  assert(!isCoAdminOf(coAdmin, "c2"));
  assert(!isCoAdminOf({ role: "member", coAdminChurchId: null }, ""));
  assert(!isCoAdminOf({ role: "member" }, ""));
  for (
    const user of [
      { ...coAdmin, isDeleted: true },
      { ...coAdmin, recordLinkedAway: true },
      { ...coAdmin, role: "churchAdmin", churchId: "c2" },
    ]
  ) {
    let denied = false;
    try {
      requireOrganizationAdmin(user, "c1");
    } catch (error) {
      denied = error instanceof PlatformError && error.code === "FORBIDDEN";
    }
    assert(denied);
  }
  let selfDenied = false;
  try {
    requireNotSelfTarget(coAdmin, "staff", "staff");
  } catch (error) {
    selfDenied = error instanceof PlatformError && error.code === "FORBIDDEN";
  }
  assert(selfDenied);
  requireNotSelfTarget(coAdmin, "staff", "other");
  requireNotSelfTarget({ role: "superAdmin" }, "platform", "platform");
});

Deno.test("교인 삭제: 추가 관리자는 다른 교인을 삭제할 수 있지만 관리자인 교인은 해제 전 삭제 불가", async () => {
  const { state, set, lifecycle } = harness({
    "users/plain": {
      name: "일반",
      role: "member",
      churchId: "c1",
      authProvider: "google.com",
      platformStatsReaderCounted: true,
    },
    "users/staff3": {
      name: "교역자병",
      role: "member",
      churchId: "c1",
      authProvider: "google.com",
      platformStatsReaderCounted: true,
    },
  });
  await set("admin1", "staff", true);
  await set("admin1", "staff3", true);
  // 추가 관리자가 일반 교인을 삭제
  const result = await setMemberActiveState(
    SERVICE,
    who("staff"),
    { requestId: rid(), memberUid: "plain", active: false },
    lifecycle,
  );
  assertEquals(result.status, "deactivated");
  // 추가 관리자가 다른 추가 관리자를 삭제 → 막힘. 대표 관리자도 해제 전에는 막힘.
  await rejectsWith(
    setMemberActiveState(
      SERVICE,
      who("staff"),
      { requestId: rid(), memberUid: "staff3", active: false },
      lifecycle,
    ),
    "CONFLICT",
    "관리자 해제",
  );
  await rejectsWith(
    setMemberActiveState(
      SERVICE,
      who("admin1"),
      { requestId: rid(), memberUid: "staff3", active: false },
      lifecycle,
    ),
    "CONFLICT",
  );
  // 다른 교회 추가 관리자는 이 교회 교인을 못 지운다.
  state.set("users/staff2", {
    ...state.get("users/staff2")!,
    coAdminChurchId: "c2",
  });
  await rejectsWith(
    setMemberActiveState(
      SERVICE,
      who("staff2"),
      { requestId: rid(), memberUid: "staff3", active: false },
      lifecycle,
    ),
    "FORBIDDEN",
  );
  // 해제한 뒤에는 삭제되고, 삭제된 사람은 서버 관리 권한이 없다.
  await set("admin1", "staff3", false);
  const deactivated = await setMemberActiveState(
    SERVICE,
    who("admin1"),
    { requestId: rid(), memberUid: "staff3", active: false },
    lifecycle,
  );
  assertEquals(deactivated.status, "deactivated");
  // 삭제 처리된 추가 관리자(필드가 남은 경우를 가정)도 권한이 없다.
  state.set("users/staff", { ...state.get("users/staff")!, isDeleted: true });
  let denied = false;
  try {
    requireOrganizationAdmin(state.get("users/staff")!, "c1");
  } catch {
    denied = true;
  }
  assert(denied);
  await rejectsWith(
    setMemberActiveState(
      SERVICE,
      who("staff"),
      { requestId: rid(), memberUid: "plain", active: true },
      lifecycle,
    ),
    "FORBIDDEN",
  );
});

Deno.test("요청 형식: setCoAdmin·listChurchAdmins는 정해진 필드만 받는다", () => {
  const requestId = rid();
  assertEquals(
    parsePlatformApiRequest({
      action: "setCoAdmin",
      requestId,
      churchId: "c1",
      memberUid: "staff",
      enabled: true,
    }),
    {
      action: "setCoAdmin",
      requestId,
      churchId: "c1",
      memberUid: "staff",
      enabled: true,
    },
  );
  for (
    const body of [
      { churchId: "c1", memberUid: "staff", enabled: "yes" },
      { churchId: "c1", memberUid: "a/b", enabled: true },
      { churchId: "unaffiliated_v1", memberUid: "staff", enabled: true },
      { churchId: "c1", memberUid: "staff", enabled: true, role: "x" },
    ]
  ) {
    let rejected = false;
    try {
      parsePlatformApiRequest({ action: "setCoAdmin", requestId, ...body });
    } catch {
      rejected = true;
    }
    assert(rejected, JSON.stringify(body));
  }
  assertEquals(
    parsePlatformApiRequest({
      action: "listChurchAdmins",
      requestId,
      churchId: "c1",
    }).action,
    "listChurchAdmins",
  );
});
