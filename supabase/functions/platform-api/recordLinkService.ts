import { PlatformError } from "../_shared/errors.ts";
import { requireOrganizationAdmin } from "../_shared/authz.ts";
import {
  createFirebaseCustomToken,
  lookupAuthProviders,
  revokeAuthSessions,
} from "../_shared/firebase.ts";
import {
  beginTransaction,
  commitWrites,
  copyWrite,
  deleteWrite,
  type FirestoreDocument,
  type FirestoreWrite,
  getDocument,
  listCollectionDocuments,
  rollbackTransaction,
  runCollectionGroupQuery,
  runCollectionQuery,
  runRootCollectionQuery,
  updateWrite,
} from "../_shared/firestore.ts";
import { getServiceDateKst } from "../_shared/time.ts";
import {
  addTalent,
  isLinkableLegacyUser,
  isLinkBirthdate,
  isRecord,
  type LinkProvider,
  maskEmail,
  matchLegacyCandidates,
  mergeUserRecords,
  normalizeLinkName,
  recordHomeChurchId,
  recordLinkId,
  recordLinkIdentityHash,
  recordSummary,
  type RecordValue,
  rosterProgressPatch,
} from "./recordLinkCore.ts";
import { parseRosterTalentWallets } from "./talentProgramCore.ts";

// recordLinks/{sha256(새 계정 uid)} 한 문서가 "이 카카오·구글 계정은 저 예전 계정을 연다"를 뜻한다.
// 두 계정의 기록 이동, 이전 상태 보관, 상태 변경을 한 transaction에서 끝내므로 중간 상태가 없다.
// 이 컬렉션은 보안 규칙에 없어 브라우저에서는 읽을 수도 쓸 수도 없다.
const LINKS = "recordLinks";
const UNAFFILIATED_CHURCH_ID = "unaffiliated_v1";
const STATS_PATH = "settings/platformStats";
const DAILY_REQUEST_LIMIT = 5;
const CHURCH_PENDING_LIMIT = 200;
const MAX_ROSTERS = 3;
const MAX_COPIED_HISTORY = 3_000;
const MAX_ATTEMPTS = 3;
const LINKED_PREFIX = "linked_";

type Service = { token: string; projectId: string };
type LinkStatus = "pending" | "linked" | "rejected" | "undone";
export type RecordLinkIdentity = {
  uid: string;
  anonymous: boolean;
  signInProvider: string | null;
  claims: RecordValue;
};

const DEFAULT_DEPENDENCIES = {
  beginTransaction,
  commitWrites,
  createFirebaseCustomToken,
  getDocument,
  listCollectionDocuments,
  lookupAuthProviders,
  revokeAuthSessions,
  rollbackTransaction,
  runCollectionGroupQuery,
  runCollectionQuery,
  runRootCollectionQuery,
  now: () => new Date(),
};
export type RecordLinkDependencies = typeof DEFAULT_DEPENDENCIES;

const conflict = (message: string) =>
  new PlatformError("CONFLICT", { message });
const documentId = (name: string) => name.split("/").at(-1) || "";
const toDocs = (documents: FirestoreDocument<RecordValue>[]) =>
  documents.map((document) => ({
    uid: documentId(document.name),
    data: document.data,
  }));

const inTransaction = async <T>(
  service: Service,
  dependencies: RecordLinkDependencies,
  run: (
    transaction: string,
  ) => Promise<{ writes: FirestoreWrite[]; result: T }>,
): Promise<T> => {
  for (let attempt = 1;; attempt += 1) {
    const transaction = await dependencies.beginTransaction(
      service.token,
      service.projectId,
    );
    try {
      const { writes, result } = await run(transaction);
      if (writes.length === 0) {
        await dependencies.rollbackTransaction(
          service.token,
          service.projectId,
          transaction,
        ).catch(() => {});
      } else {
        await dependencies.commitWrites(
          service.token,
          service.projectId,
          writes,
          { transaction },
        );
      }
      return result;
    } catch (error) {
      await dependencies.rollbackTransaction(
        service.token,
        service.projectId,
        transaction,
      ).catch(() => {});
      const contention = error instanceof PlatformError &&
        ["FIRESTORE_READ_FAILED", "FIRESTORE_WRITE_FAILED"].includes(
          error.code,
        ) && error.details?.status === 409;
      if (!contention || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
};

const reader = (
  service: Service,
  dependencies: RecordLinkDependencies,
  transaction?: string,
) => ({
  get: (path: string) =>
    dependencies.getDocument<RecordValue>(
      service.token,
      service.projectId,
      path,
      { transaction },
    ),
  list: (path: string) =>
    dependencies.listCollectionDocuments<RecordValue>(
      service.token,
      service.projectId,
      path,
      { transaction },
    ),
  usersBornOn: (birthdate: string) =>
    dependencies.runRootCollectionQuery<RecordValue>(
      service.token,
      service.projectId,
      "users",
      "birthdate",
      birthdate,
      { limit: 1_000, transaction },
    ),
  kakaoLinksTo: (uid: string) =>
    dependencies.runRootCollectionQuery<RecordValue>(
      service.token,
      service.projectId,
      "kakaoLinks",
      "uid",
      uid,
      { limit: 1, transaction },
    ),
  purchases: (churchId: string, uid: string) =>
    dependencies.runCollectionQuery<RecordValue>(
      service.token,
      service.projectId,
      `churches/${churchId}`,
      "talentPurchases",
      "uid",
      uid,
      { limit: 1_000, transaction },
    ),
  rosters: async (uid: string) => {
    const documents = await dependencies.runCollectionGroupQuery<RecordValue>(
      service.token,
      service.projectId,
      "roster",
      "uid",
      uid,
      { limit: MAX_ROSTERS + 1, transaction },
    );
    const parsed = parseRosterTalentWallets(documents, uid);
    if (!parsed.ok) {
      throw conflict(
        "가입한 공동체 상태를 확인할 수 없어 연결하지 않았어요. 플랫폼 운영자에게 알려 주세요.",
      );
    }
    return new Map(documents.map((document) => [
      document.name.split("/").at(-3)!,
      document,
    ]));
  },
});

const linkProvider = (identity: RecordLinkIdentity): LinkProvider | null => {
  if (identity.signInProvider === "google.com") return "google.com";
  return identity.signInProvider === "custom" &&
      identity.claims.bible114_auth_provider === "kakao.com"
    ? "kakao.com"
    : null;
};

const requireSocialRequester = (identity: RecordLinkIdentity): LinkProvider => {
  const provider = identity.anonymous ? null : linkProvider(identity);
  if (!provider || identity.claims.bible114_record_link === true) {
    throw new PlatformError("FORBIDDEN", {
      message: "카카오나 구글로 로그인한 뒤 요청해 주세요.",
    });
  }
  return provider;
};

const linkStatus = (link: RecordValue | undefined): LinkStatus | null =>
  ["pending", "linked", "rejected", "undone"].includes(String(link?.status))
    ? link!.status as LinkStatus
    : null;

const events = (link: RecordValue | undefined, event: RecordValue) => [
  ...(Array.isArray(link?.events) ? link!.events : []),
  event,
];

/** 요청한 사람에게는 맞는 계정이 있는지, 무엇이 다른지 알려 주지 않는다. */
const requesterView = (link: RecordValue | undefined) => {
  const status = linkStatus(link);
  return {
    status: !status || status === "undone" ? "none" as const : status,
    churchName: typeof link?.churchName === "string" ? link.churchName : null,
    requestedAt: typeof link?.requestedAt === "string"
      ? link.requestedAt
      : link?.requestedAt instanceof Date
      ? link.requestedAt.toISOString()
      : null,
  };
};

export const requestRecordLink = async (
  service: Service,
  identity: RecordLinkIdentity,
  input: {
    requestId: string;
    churchId: string;
    name: string;
    birthdate: string;
  },
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  const provider = requireSocialRequester(identity);
  const nameKey = normalizeLinkName(input.name);
  if (
    !input.churchId || !nameKey || nameKey.length > 50 ||
    !isLinkBirthdate(input.birthdate)
  ) {
    throw new PlatformError("BAD_REQUEST", {
      message: "교회, 이름, 생년월일 8자리를 확인해 주세요.",
    });
  }
  const path = `${LINKS}/${await recordLinkId(identity.uid)}`;
  const identityHash = await recordLinkIdentityHash(
    input.churchId,
    input.name,
    input.birthdate,
  );
  return await inTransaction(service, dependencies, async (transaction) => {
    const read = reader(service, dependencies, transaction);
    const [linkDocument, sourceDocument, churchDocument, candidates, church] =
      await Promise.all([
        read.get(path),
        read.get(`users/${identity.uid}`),
        read.get(`churches/${input.churchId}`),
        read.usersBornOn(input.birthdate),
        dependencies.runRootCollectionQuery<RecordValue>(
          service.token,
          service.projectId,
          LINKS,
          "churchId",
          input.churchId,
          { limit: 5_000, transaction },
        ),
      ]);
    const link = linkDocument?.data;
    if (link?.requestId === input.requestId) {
      return { writes: [], result: requesterView(link) };
    }
    if (linkStatus(link) === "linked") {
      throw conflict("이미 예전 기록을 연결한 계정이에요.");
    }
    const source = sourceDocument?.data;
    if (
      source &&
      (source.role !== "member" || source.accountType !== "personal" ||
        source.isDeleted === true || source.recordLinkedAt)
    ) {
      throw conflict(
        "이 계정에서는 요청할 수 없어요. 교회 관리자에게 직접 문의해 주세요.",
      );
    }
    if (!churchDocument || churchDocument.data.isDeleted === true) {
      throw new PlatformError("NOT_FOUND", {
        message: "교회를 다시 선택해 주세요.",
      });
    }
    const now = dependencies.now();
    const today = getServiceDateKst(now);
    const attempts = link?.attemptDate === today
      ? Number(link.attemptCount) || 0
      : 0;
    if (attempts >= DAILY_REQUEST_LIMIT) {
      throw new PlatformError("RATE_LIMITED", {
        message: "오늘은 더 요청할 수 없어요. 내일 다시 시도해 주세요.",
        retryable: false,
      });
    }
    const pendingCount = church.filter(({ data, name }) =>
      data.status === "pending" && !name.endsWith(`/${path}`)
    ).length;
    if (pendingCount >= CHURCH_PENDING_LIMIT) {
      throw new PlatformError("RATE_LIMITED");
    }
    const { match, legacyUid } = matchLegacyCandidates(toDocs(candidates), {
      churchId: input.churchId,
      name: input.name,
      sourceUid: identity.uid,
    });
    const next: RecordValue = {
      schemaVersion: 1,
      status: "pending",
      sourceUid: identity.uid,
      legacyUid,
      match,
      identityHash,
      churchId: input.churchId,
      churchName: String(churchDocument.data.name || ""),
      requestedName: input.name.normalize("NFC").trim(),
      provider,
      accountName: typeof identity.claims.name === "string"
        ? identity.claims.name.slice(0, 60)
        : null,
      accountEmail: maskEmail(identity.claims.email),
      requestId: input.requestId,
      requestedAt: now,
      attemptDate: today,
      attemptCount: attempts + 1,
      revision: (Number(link?.revision) || 0) + 1,
      linkCount: Number(link?.linkCount) || 0,
      events: events(link, { type: "requested", at: now }).slice(-100),
      updatedAt: now,
    };
    return {
      writes: [
        updateWrite(service.projectId, path, next, {
          exists: Boolean(linkDocument),
        }),
      ],
      result: requesterView(next),
    };
  });
};

export const getRecordLinkStatus = async (
  service: Service,
  identity: RecordLinkIdentity,
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  const link = await reader(service, dependencies).get(
    `${LINKS}/${await recordLinkId(identity.uid)}`,
  );
  return requesterView(link?.data);
};

/** 연결된 새 계정으로 로그인한 본인에게만 예전 계정을 여는 토큰을 준다. */
export const openLinkedRecord = async (
  service: Service,
  identity: RecordLinkIdentity,
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  requireSocialRequester(identity);
  const read = reader(service, dependencies);
  const link = await read.get(`${LINKS}/${await recordLinkId(identity.uid)}`);
  if (
    linkStatus(link?.data) !== "linked" ||
    link!.data.sourceUid !== identity.uid ||
    typeof link!.data.legacyUid !== "string"
  ) throw new PlatformError("NOT_FOUND");
  const legacyUid = link!.data.legacyUid;
  const legacy = await read.get(`users/${legacyUid}`);
  if (
    !legacy || legacy.data.isDeleted === true ||
    legacy.data.role !== "member" || !legacy.data.recordLinkedAt
  ) {
    throw new PlatformError("FORBIDDEN", {
      message: "연결된 기록을 열 수 없어요. 교회 관리자에게 문의해 주세요.",
    });
  }
  return {
    customToken: await dependencies.createFirebaseCustomToken(legacyUid, {
      bible114_auth_provider: link!.data.provider,
      bible114_record_link: true,
    }),
  };
};

const requireLinkAdmin = async (
  read: ReturnType<typeof reader>,
  identity: RecordLinkIdentity,
  churchId: string,
) => {
  if (identity.anonymous) throw new PlatformError("ANONYMOUS_NOT_ALLOWED");
  const actor = await read.get(`users/${identity.uid}`);
  requireOrganizationAdmin(actor?.data ?? null, churchId);
  return actor!.data;
};

export const listRecordLinks = async (
  service: Service,
  identity: RecordLinkIdentity,
  input: { churchId: string },
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  const read = reader(service, dependencies);
  await requireLinkAdmin(read, identity, input.churchId);
  const documents = await dependencies.runRootCollectionQuery<RecordValue>(
    service.token,
    service.projectId,
    LINKS,
    "churchId",
    input.churchId,
    { limit: 5_000 },
  );
  const rows = documents
    .filter(({ data }) => ["pending", "linked"].includes(String(data.status)))
    .sort((left, right) =>
      String(right.data.updatedAt).localeCompare(String(left.data.updatedAt))
    );
  const visible = [
    ...rows.filter(({ data }) => data.status === "pending"),
    ...rows.filter(({ data }) => data.status === "linked").slice(0, 50),
  ];
  return {
    links: await Promise.all(visible.map(async ({ name, data }) => {
      const [legacy, source] = await Promise.all([
        typeof data.legacyUid === "string"
          ? read.get(`users/${data.legacyUid}`)
          : null,
        read.get(`users/${data.sourceUid}`),
      ]);
      return {
        linkId: documentId(name),
        revision: Number(data.revision),
        status: data.status,
        match: data.status === "linked" ||
            (legacy && isLinkableLegacyUser(legacy.data, input.churchId))
          ? "ready"
          : data.match === "ready"
          ? "unavailable"
          : data.match,
        requestedName: data.requestedName,
        requestedAt: data.requestedAt,
        provider: data.provider,
        accountName: data.accountName ?? null,
        accountEmail: data.accountEmail ?? null,
        legacy: legacy ? recordSummary(legacy.data) : null,
        source: source ? recordSummary(source.data) : null,
        decidedAt: data.decidedAt ?? null,
        decidedByName: data.decidedByName ?? null,
      };
    })),
  };
};

type Wallets = Map<string, FirestoreDocument<RecordValue>>;

const statsWrite = (
  service: Service,
  stats: FirestoreDocument<RecordValue> | null,
  delta: number,
  now: Date,
): FirestoreWrite[] => {
  if (delta === 0) return [];
  const current = stats?.data.total_readers;
  if (!Number.isSafeInteger(current) || Number(current) + delta < 0) {
    throw conflict("플랫폼 통계를 먼저 다시 계산해야 해요.");
  }
  return [
    updateWrite(service.projectId, STATS_PATH, {
      total_readers: Number(current) + delta,
      updatedAt: now,
    }, { updateMask: ["total_readers", "updatedAt"], exists: true }),
  ];
};

const snapshotWrites = (
  service: Service,
  linkPath: string,
  prefix: string,
  documents: Array<
    [string, FirestoreDocument<RecordValue> | null | undefined]
  >,
) =>
  documents.flatMap(([kind, document]) =>
    document
      ? [copyWrite(
        service.projectId,
        `${linkPath}/snapshots/${prefix}_${kind}`,
        document.fields,
      )]
      : []
  );

const boardResetWrites = (service: Service, churchIds: Iterable<string>) =>
  [...new Set(churchIds)].map((churchId) =>
    deleteWrite(service.projectId, `churches/${churchId}/progressCache/meta`)
  );

const calendarResetWrites = (
  service: Service,
  calendars: FirestoreDocument<RecordValue>[],
  uid: string,
) =>
  calendars.map((calendar) =>
    updateWrite(
      service.projectId,
      `users/${uid}/calendarYears/${documentId(calendar.name)}`,
      { backfilledAt: null },
      { updateMask: ["backfilledAt"], exists: true },
    )
  );

export const decideRecordLink = async (
  service: Service,
  identity: RecordLinkIdentity,
  input: {
    linkId: string;
    revision: number;
    decision: "approve" | "reject";
    confirmed: boolean;
  },
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  if (input.decision === "approve" && input.confirmed !== true) {
    throw new PlatformError("BAD_REQUEST", {
      message: "본인에게 직접 확인했는지 먼저 표시해 주세요.",
    });
  }
  const linkPath = `${LINKS}/${input.linkId}`;
  return await inTransaction(service, dependencies, async (transaction) => {
    const read = reader(service, dependencies, transaction);
    const linkDocument = await read.get(linkPath);
    // 다른 교회의 요청이 있는지 알 수 없도록 권한부터 확인하고 같은 오류를 낸다.
    if (!linkDocument) throw new PlatformError("FORBIDDEN");
    const link = linkDocument.data;
    const churchId = String(link.churchId || "");
    const actor = await requireLinkAdmin(read, identity, churchId);
    if ([link.sourceUid, link.legacyUid].includes(identity.uid)) {
      throw new PlatformError("FORBIDDEN");
    }
    const wanted = input.decision === "approve" ? "linked" : "rejected";
    if (link.status === wanted && link.revision === input.revision) {
      return {
        writes: [],
        result: { status: wanted as LinkStatus, alreadyCompleted: true },
      };
    }
    if (link.status !== "pending" || link.revision !== input.revision) {
      throw conflict(
        "요청이 바뀌었어요. 목록을 새로고침한 뒤 다시 확인해 주세요.",
      );
    }
    const now = dependencies.now();
    const decided = {
      status: wanted,
      decidedAt: now,
      decidedBy: identity.uid,
      decidedByName: typeof actor.name === "string" ? actor.name : null,
      events: events(link, {
        type: wanted,
        at: now,
        byUid: identity.uid,
        byRole: actor.role,
        confirmed: input.confirmed === true,
      }),
      updatedAt: now,
    };
    if (input.decision === "reject") {
      return {
        writes: [updateWrite(service.projectId, linkPath, decided, {
          updateMask: Object.keys(decided),
          exists: true,
        })],
        result: { status: "rejected" as LinkStatus, alreadyCompleted: false },
      };
    }

    const sourceUid = String(link.sourceUid || "");
    const legacyUid = typeof link.legacyUid === "string" ? link.legacyUid : "";
    const legacyDocument = legacyUid
      ? await read.get(`users/${legacyUid}`)
      : null;
    const legacy = legacyDocument?.data;
    const cannotLink = () =>
      conflict(
        "이 요청은 연결할 수 없어요. 예전 이름과 생년월일이 맞는지 본인에게 확인해 주세요.",
      );
    if (
      !legacy || !isLinkableLegacyUser(legacy, churchId) ||
      !isLinkBirthdate(legacy.birthdate) ||
      await recordLinkIdentityHash(churchId, legacy.name, legacy.birthdate) !==
        link.identityHash
    ) throw cannotLink();

    const [
      sourceDocument,
      candidates,
      kakaoLinks,
      authAccount,
      stats,
      legacyRosters,
      sourceRosters,
      history,
      memos,
      calendars,
    ] = await Promise.all([
      read.get(`users/${sourceUid}`),
      read.usersBornOn(legacy.birthdate),
      read.kakaoLinksTo(legacyUid),
      dependencies.lookupAuthProviders(service, legacyUid),
      read.get(STATS_PATH),
      read.rosters(legacyUid),
      read.rosters(sourceUid),
      read.list(`users/${sourceUid}/history`),
      read.list(`users/${sourceUid}/memoBuckets`),
      read.list(`users/${legacyUid}/calendarYears`),
    ]);
    const current = matchLegacyCandidates(toDocs(candidates), {
      churchId,
      name: String(legacy.name),
      sourceUid,
    });
    if (
      current.match !== "ready" || current.legacyUid !== legacyUid ||
      kakaoLinks.length > 0 || !authAccount || authAccount.disabled ||
      authAccount.providers.some((provider) =>
        ["google.com", "kakao.com", "oidc.kakao"].includes(provider)
      )
    ) throw cannotLink();

    const source = sourceDocument?.data ?? null;
    if (
      source &&
      (source.role !== "member" || source.accountType !== "personal" ||
        source.isDeleted === true || source.recordLinkedAt)
    ) throw cannotLink();
    // 추가 관리자인 계정은 닫히기 전에 먼저 관리자 해제를 한다(권한이 남지 않게).
    if (
      source && typeof source.coAdminChurchId === "string" &&
      source.coAdminChurchId !== ""
    ) {
      throw conflict(
        "관리자로 추가된 계정이에요. 대표 관리자가 먼저 관리자 해제를 한 뒤 연결해 주세요.",
      );
    }
    if (history.length > MAX_COPIED_HISTORY) {
      throw conflict(
        "새 계정의 읽기 기록이 너무 많아 연결하지 않았어요. 플랫폼 운영자에게 알려 주세요.",
      );
    }
    for (const churchId of sourceRosters.keys()) {
      const purchases = await read.purchases(churchId, sourceUid);
      if (purchases.some(({ data }) => data.status === "pending")) {
        throw conflict(
          "새 계정에 아직 받지 않은 상점 상품이 있어요. 상점에서 수령 완료나 취소를 먼저 해 주세요.",
        );
      }
    }

    const directChurchId = legacy.accountType === "personal"
      ? null
      : recordHomeChurchId(legacy);
    // 새 계정이 공동체별로 모은 달란트. 이관이 남은 users.talent는 기준 공동체 몫이다.
    const sourceTalent = new Map<string, number>();
    for (const [orgId, roster] of sourceRosters) {
      sourceTalent.set(orgId, addTalent(roster.data.talent, 0));
    }
    if (source && addTalent(source.talent, 0) > 0) {
      const home = recordHomeChurchId(source) ?? UNAFFILIATED_CHURCH_ID;
      sourceTalent.set(
        home,
        addTalent(sourceTalent.get(home) ?? 0, source.talent),
      );
    }

    const provider = link.provider as LinkProvider;
    const legacyPatch: RecordValue = {
      ...mergeUserRecords(legacy, source),
      authProvider: provider,
      authProviders: [
        ...new Set([
          ...(Array.isArray(legacy.authProviders) ? legacy.authProviders : [])
            .filter((value) => value === "google.com" || value === "kakao.com"),
          provider,
        ]),
      ],
      recordLinkedAt: now,
      updatedAt: now,
    };
    if (directChurchId && sourceTalent.has(directChurchId)) {
      legacyPatch.talent = addTalent(
        legacy.talent,
        sourceTalent.get(directChurchId),
      );
    }
    const merged = { ...legacy, ...legacyPatch };
    const progress = rosterProgressPatch(merged);
    const writes: FirestoreWrite[] = [
      updateWrite(service.projectId, `users/${legacyUid}`, legacyPatch, {
        updateMask: Object.keys(legacyPatch),
        exists: true,
      }),
    ];
    for (const [orgId, roster] of legacyRosters) {
      const patch = {
        ...progress,
        ...(sourceTalent.has(orgId)
          ? { talent: addTalent(roster.data.talent, sourceTalent.get(orgId)) }
          : {}),
        updatedAt: now,
      };
      writes.push(updateWrite(
        service.projectId,
        `churches/${orgId}/roster/${legacyUid}`,
        patch,
        { updateMask: Object.keys(patch), exists: true },
      ));
    }
    const createdRosterOrgs: string[] = [];
    for (const [orgId, talent] of sourceTalent) {
      if (orgId === directChurchId || legacyRosters.has(orgId)) continue;
      // 혼자 읽기 모임은 새로 시작할 때 자동으로 붙은 소속이라 달란트가 없으면 옮기지 않는다.
      if (orgId === UNAFFILIATED_CHURCH_ID && talent === 0) continue;
      const row = sourceRosters.get(orgId)?.data ?? {};
      createdRosterOrgs.push(orgId);
      writes.push(updateWrite(
        service.projectId,
        `churches/${orgId}/roster/${legacyUid}`,
        {
          uid: legacyUid,
          name: legacy.name,
          ...progress,
          talent,
          departmentId: row.departmentId ?? null,
          departmentName: row.departmentName ?? null,
          subgroupId: row.subgroupId ?? null,
          subgroupName: row.subgroupName ?? null,
          extraMemberships: Array.isArray(row.extraMemberships)
            ? row.extraMemberships
            : [],
          joinedAt: now,
          updatedAt: now,
        },
        { exists: false },
      ));
    }
    if (legacyRosters.size + createdRosterOrgs.length > MAX_ROSTERS) {
      throw conflict(
        "두 계정의 공동체를 합치면 3곳이 넘어요. 새 계정에서 쓰지 않는 공동체를 먼저 나온 뒤 연결해 주세요.",
      );
    }

    for (const item of history) {
      writes.push(copyWrite(
        service.projectId,
        `users/${legacyUid}/history/${LINKED_PREFIX}${documentId(item.name)}`,
        { ...item.fields, uid: { stringValue: legacyUid } },
      ));
    }
    for (const bucket of memos) {
      writes.push(copyWrite(
        service.projectId,
        `users/${legacyUid}/memoBuckets/${LINKED_PREFIX}${
          documentId(bucket.name)
        }`,
        bucket.fields,
      ));
    }
    if (isRecord(source?.memos) && Object.keys(source!.memos).length > 0) {
      writes.push(copyWrite(
        service.projectId,
        `users/${legacyUid}/memoBuckets/${LINKED_PREFIX}user_memos`,
        {
          schemaVersion: { integerValue: "2" },
          entries: sourceDocument!.fields.memos,
        },
      ));
    }
    writes.push(...calendarResetWrites(service, calendars, legacyUid));

    const linkCount = (Number(link.linkCount) || 0) + 1;
    writes.push(...snapshotWrites(service, linkPath, String(linkCount), [
      ["legacyUser", legacyDocument],
      ["sourceUser", sourceDocument],
      ...[...legacyRosters].map(([orgId, roster]) =>
        [`legacyRoster_${orgId}`, roster] as [
          string,
          FirestoreDocument<RecordValue>,
        ]
      ),
      ...[...sourceRosters].map(([orgId, roster]) =>
        [`sourceRoster_${orgId}`, roster] as [
          string,
          FirestoreDocument<RecordValue>,
        ]
      ),
    ]));

    // 새 계정 문서는 지우지 않고 닫기만 한다. 순위와 인원수에 한 사람이 두 번 잡히지 않는다.
    if (sourceDocument) {
      const closed = {
        isDeleted: true,
        deletedAt: now,
        deletedBy: identity.uid,
        platformStatsReaderCounted: false,
        recordLinkedAway: true,
        updatedAt: now,
      };
      writes.push(updateWrite(
        service.projectId,
        `users/${sourceUid}`,
        closed,
        { updateMask: Object.keys(closed), exists: true },
      ));
      writes.push(...statsWrite(
        service,
        stats,
        source!.platformStatsReaderCounted === true ? -1 : 0,
        now,
      ));
    }
    for (const orgId of sourceRosters.keys()) {
      const closed = { isDeleted: true, recordLinkedAway: true };
      writes.push(updateWrite(
        service.projectId,
        `churches/${orgId}/roster/${sourceUid}`,
        closed,
        { updateMask: Object.keys(closed), exists: true },
      ));
    }
    writes.push(...boardResetWrites(service, [
      ...(directChurchId ? [directChurchId] : []),
      ...legacyRosters.keys(),
      ...sourceRosters.keys(),
      ...createdRosterOrgs,
    ]));

    const applied = {
      ...decided,
      linkCount,
      linkedAt: now,
      applied: {
        legacyRosterOrgs: [...legacyRosters.keys()],
        sourceRosterOrgs: [...sourceRosters.keys()],
        createdRosterOrgs,
        hadSourceUser: Boolean(sourceDocument),
        copiedHistory: history.length,
        copiedMemoBuckets: memos.length,
      },
    };
    writes.push(updateWrite(service.projectId, linkPath, applied, {
      updateMask: Object.keys(applied),
      exists: true,
    }));
    return {
      writes,
      result: { status: "linked" as LinkStatus, alreadyCompleted: false },
    };
  });
};

const timeOf = (value: unknown): number =>
  value instanceof Date
    ? value.getTime()
    : typeof value === "string"
    ? Date.parse(value)
    : NaN;
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/**
 * 연결을 되돌린다. 두 계정을 연결 직전 상태로 돌려놓는다.
 * 연결된 동안 예전 계정에 쓴 묵상과 읽기 기록은 누가 썼는지 가릴 수 없으므로
 * 어느 계정에도 보이지 않게 recordLinks 아래에 따로 보관한다.
 */
export const undoRecordLink = async (
  service: Service,
  identity: RecordLinkIdentity,
  input: { linkId: string; revision: number; confirmed: boolean },
  overrides: Partial<RecordLinkDependencies> = {},
) => {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  if (input.confirmed !== true) throw new PlatformError("BAD_REQUEST");
  const linkPath = `${LINKS}/${input.linkId}`;
  const outcome = await inTransaction(
    service,
    dependencies,
    async (transaction) => {
      const read = reader(service, dependencies, transaction);
      const linkDocument = await read.get(linkPath);
      if (!linkDocument) throw new PlatformError("FORBIDDEN");
      const link = linkDocument.data;
      const churchId = String(link.churchId || "");
      const actor = await requireLinkAdmin(read, identity, churchId);
      const sourceUid = String(link.sourceUid || "");
      const legacyUid = String(link.legacyUid || "");
      if ([sourceUid, legacyUid].includes(identity.uid)) {
        throw new PlatformError("FORBIDDEN");
      }
      if (link.status === "undone" && link.revision === input.revision) {
        return { writes: [], result: { legacyUid, alreadyCompleted: true } };
      }
      if (
        link.status !== "linked" || link.revision !== input.revision ||
        !isRecord(link.applied)
      ) {
        throw conflict(
          "연결 상태가 바뀌었어요. 목록을 새로고침한 뒤 다시 확인해 주세요.",
        );
      }
      const applied = link.applied;
      const legacyOrgs = strings(applied.legacyRosterOrgs);
      const sourceOrgs = strings(applied.sourceRosterOrgs);
      const createdOrgs = strings(applied.createdRosterOrgs);
      const prefix = String(link.linkCount);
      const snapshot = (kind: string) =>
        read.get(`${linkPath}/snapshots/${prefix}_${kind}`);
      const [
        beforeLegacy,
        beforeSource,
        legacyDocument,
        legacyRosters,
        stats,
        history,
        memos,
        calendars,
        beforeLegacyRosters,
        beforeSourceRosters,
      ] = await Promise.all([
        snapshot("legacyUser"),
        snapshot("sourceUser"),
        read.get(`users/${legacyUid}`),
        read.rosters(legacyUid),
        read.get(STATS_PATH),
        read.list(`users/${legacyUid}/history`),
        read.list(`users/${legacyUid}/memoBuckets`),
        read.list(`users/${legacyUid}/calendarYears`),
        Promise.all(
          legacyOrgs.map((orgId) => snapshot(`legacyRoster_${orgId}`)),
        ),
        Promise.all(
          sourceOrgs.map((orgId) => snapshot(`sourceRoster_${orgId}`)),
        ),
      ]);
      const askOperator = () =>
        conflict(
          "연결한 뒤 소속이나 계정 상태가 바뀌어 여기서는 되돌릴 수 없어요. 플랫폼 운영자에게 알려 주세요.",
        );
      if (
        !beforeLegacy || !legacyDocument ||
        (applied.hadSourceUser === true && !beforeSource) ||
        beforeLegacyRosters.some((item) => !item) ||
        beforeSourceRosters.some((item) => !item)
      ) throw askOperator();
      const sameAccountState = [
        "role",
        "accountType",
        "churchId",
        "primaryOrgId",
        "isDeleted",
      ].every((field) =>
        (beforeLegacy.data[field] ?? null) ===
          (legacyDocument.data[field] ?? null) ||
        (field === "isDeleted" && beforeLegacy.data[field] !== true &&
          legacyDocument.data[field] !== true)
      );
      const expectedOrgs = [...legacyOrgs, ...createdOrgs].sort().join(",");
      if (
        !sameAccountState ||
        [...legacyRosters.keys()].sort().join(",") !== expectedOrgs
      ) throw askOperator();

      const linkedAt = timeOf(link.linkedAt);
      const homeChurchId = recordHomeChurchId(beforeLegacy.data);
      const walletOrgs = new Set([
        ...(homeChurchId ? [homeChurchId] : []),
        ...legacyRosters.keys(),
      ]);
      for (const orgId of walletOrgs) {
        const purchases = await read.purchases(orgId, legacyUid);
        if (
          purchases.some(({ data }) =>
            data.status !== "cancelled" &&
            timeOf(data.createdAt) >= linkedAt
          )
        ) {
          throw conflict(
            "연결한 뒤에 산 상점 상품이 있어요. 상점에서 먼저 취소·환불한 다음 되돌려 주세요.",
          );
        }
      }

      const now = dependencies.now();
      const writes: FirestoreWrite[] = [
        ...snapshotWrites(service, linkPath, `${prefix}_beforeUndo`, [
          ["legacyUser", legacyDocument],
          ...[...legacyRosters].map(([orgId, roster]) =>
            [`legacyRoster_${orgId}`, roster] as [
              string,
              FirestoreDocument<RecordValue>,
            ]
          ),
        ]),
        copyWrite(
          service.projectId,
          `users/${legacyUid}`,
          beforeLegacy.fields,
        ),
        ...legacyOrgs.map((orgId, index) =>
          copyWrite(
            service.projectId,
            `churches/${orgId}/roster/${legacyUid}`,
            beforeLegacyRosters[index]!.fields,
          )
        ),
        ...createdOrgs.map((orgId) =>
          deleteWrite(
            service.projectId,
            `churches/${orgId}/roster/${legacyUid}`,
          )
        ),
        ...(beforeSource
          ? [copyWrite(
            service.projectId,
            `users/${sourceUid}`,
            beforeSource.fields,
          )]
          : []),
        ...sourceOrgs.map((orgId, index) =>
          copyWrite(
            service.projectId,
            `churches/${orgId}/roster/${sourceUid}`,
            beforeSourceRosters[index]!.fields,
          )
        ),
        ...statsWrite(
          service,
          stats,
          beforeSource?.data.platformStatsReaderCounted === true ? 1 : 0,
          now,
        ),
        ...calendarResetWrites(service, calendars, legacyUid),
        ...boardResetWrites(service, [...walletOrgs, ...sourceOrgs]),
      ];
      let heldHistory = 0;
      for (const item of history) {
        const id = documentId(item.name);
        const path = `users/${legacyUid}/history/${id}`;
        if (id.startsWith(LINKED_PREFIX)) {
          writes.push(deleteWrite(service.projectId, path));
        } else if (timeOf(item.data.ts) >= linkedAt) {
          heldHistory += 1;
          writes.push(
            copyWrite(
              service.projectId,
              `${linkPath}/heldHistory/${id}`,
              item.fields,
            ),
            deleteWrite(service.projectId, path),
          );
        }
      }
      let heldMemos = 0;
      for (const bucket of memos) {
        const id = documentId(bucket.name);
        const path = `users/${legacyUid}/memoBuckets/${id}`;
        if (id.startsWith(LINKED_PREFIX)) {
          writes.push(deleteWrite(service.projectId, path));
          continue;
        }
        const entriesValue = bucket.fields.entries;
        const entries = entriesValue && "mapValue" in entriesValue
          ? entriesValue.mapValue.fields ?? {}
          : {};
        const data = isRecord(bucket.data.entries) ? bucket.data.entries : {};
        const heldKeys = Object.keys(entries).filter((key) =>
          isRecord(data[key]) &&
          timeOf((data[key] as RecordValue).date) >= linkedAt
        );
        if (heldKeys.length === 0) continue;
        heldMemos += heldKeys.length;
        const pick = (held: boolean) => ({
          ...bucket.fields,
          entries: {
            mapValue: {
              fields: Object.fromEntries(
                Object.entries(entries).filter(([key]) =>
                  heldKeys.includes(key) === held
                ),
              ),
            },
          },
        });
        writes.push(
          copyWrite(
            service.projectId,
            `${linkPath}/heldMemos/${prefix}_${id}`,
            pick(true),
          ),
          copyWrite(service.projectId, path, pick(false)),
        );
      }
      const undone = {
        status: "undone",
        undoneAt: now,
        undoneBy: identity.uid,
        held: { history: heldHistory, memos: heldMemos },
        events: events(link, {
          type: "undone",
          at: now,
          byUid: identity.uid,
          byRole: actor.role,
        }),
        updatedAt: now,
      };
      writes.push(updateWrite(service.projectId, linkPath, undone, {
        updateMask: Object.keys(undone),
        exists: true,
      }));
      return { writes, result: { legacyUid, alreadyCompleted: false } };
    },
  );
  // 되돌린 뒤에도 남은 로그인으로 예전 기록을 보지 못하게 끊는다. 실패하면 같은 버튼으로 다시 할 수 있다.
  let sessionsRevoked = true;
  try {
    await dependencies.revokeAuthSessions(
      service,
      outcome.legacyUid,
      dependencies.now(),
    );
  } catch {
    sessionsRevoked = false;
  }
  return {
    status: "undone" as LinkStatus,
    alreadyCompleted: outcome.alreadyCompleted,
    sessionsRevoked,
  };
};
