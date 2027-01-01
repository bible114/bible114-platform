import {
  handleCors,
  jsonResponse as baseJsonResponse,
  platformErrorResponse,
} from "../_shared/cors.ts";
import {
  normalizeRole,
  requireNotSelfTarget,
  requireOrganizationAdmin,
  requireRole,
} from "../_shared/authz.ts";
import { PlatformError } from "../_shared/errors.ts";
import { listChurchAdmins, setCoAdmin } from "./coAdminService.ts";
import {
  getBearerToken,
  getServiceAccessToken,
  verifyFirebaseIdToken,
} from "../_shared/firebase.ts";
import {
  beginTransaction,
  commitWrites,
  getDocument,
  rollbackTransaction,
  runCollectionGroupQuery,
  updateWrite,
} from "../_shared/firestore.ts";
import {
  getCalendarDateKst,
  getLegacyCalendarDateStringKst,
  getServiceDateKst,
} from "../_shared/time.ts";
import { parsePlatformApiRequest, PlatformApiRequestError } from "./core.ts";
import quizAnswerIndex from "./quiz-answer-index.json" with { type: "json" };
import {
  type QuizIndexRecord,
  type StoredQuizUser,
  validateQuizSubmission,
} from "./quizCore.ts";
import { calculateReadCompletion, type StoredReadUser } from "./readCore.ts";
import {
  type JoinCommunityChurch,
  type JoinCommunityUser,
  JoinCommunityValidationError,
  validateJoinCommunity,
} from "./joinCore.ts";
import {
  buildMemberReactivation,
  type MemberSignupChurch,
  type MemberSignupConsent,
  type MemberSignupCredentials,
  type MemberSignupUser,
  MemberSignupValidationError,
  validateMemberSignup,
} from "./memberSignupCore.ts";
import {
  type PersonalSignupChurch,
  type PersonalSignupConsent,
  type PersonalSignupUser,
  PersonalSignupValidationError,
  validatePersonalSignup,
} from "./personalSignupCore.ts";
import {
  type PurchaseRecord,
  PurchaseValidationError,
  validatePurchase,
} from "./purchaseCore.ts";
import {
  type AdminPurchaseRecord,
  AdminPurchaseValidationError,
  readAdminTalentBalance,
  resolveAdminRefundWalletKind,
  validateAdminCounterSale,
  validateAdminPurchaseDelivery,
  validateAdminPurchaseRefund,
  validateAdminPurchaseReplay,
} from "./adminPurchaseCore.ts";
import {
  buildJoinRateLimitScopes,
  canConsumeJoinAttempt,
  type JoinPurpose,
  type JoinTicketRecord,
  validateJoinTicketUse,
} from "./joinSecurityCore.ts";
import {
  normalizeStoredDocumentId,
  parseRosterTalentWallets,
  resolveTalentWalletPrograms,
  type TalentMembershipUser,
} from "./talentProgramCore.ts";
import {
  adminPreviewDailyVideo,
  resolveDailyVideo,
} from "./dailyVideoResolve.ts";
import { completeReadTransaction } from "./readCompletionService.ts";
import { moveReadingDate } from "./moveReadingDateService.ts";
import { restartReading } from "./restartReadingService.ts";
import { syncAchievements } from "./achievementSyncService.ts";
import { migratePersonalTalentWallet } from "./personalTalentWalletMigrationService.ts";
import { normalizeLegacyReadingPosition } from "./normalizeLegacyReadingPositionService.ts";
import { completeMemberOnboarding } from "./ownMembershipService.ts";
import { joinSoloCommunity } from "./joinSoloCommunityService.ts";
import { adminSetChurchVisibility } from "./adminChurchVisibilityService.ts";
import { adminRenameChurch } from "./adminChurchRenameService.ts";
import { adminSetChurchLifecycle } from "./adminChurchLifecycleService.ts";
import { setMemberActiveState } from "./memberLifecycleService.ts";
import {
  nextPlatformStatsAfterSignup,
  rebuildPlatformStats,
} from "./platformStatsService.ts";
import { convertToPersonalAccount } from "./convertToPersonalAccountService.ts";
import { completeChurchAdminSignup } from "./completeChurchAdminSignupService.ts";
import { churchAdminSignupIdentityFromVerifiedUser } from "./completeChurchAdminSignupCore.ts";
import { rotateChurchAccessCode } from "./rotateChurchAccessCodeService.ts";
import { ensureUnaffiliatedChurch } from "./ensureUnaffiliatedChurchService.ts";
import { skipQuiz, submitQuiz } from "./quizSubmission.ts";
import { rebuildPublicChurches } from "./publicDirectoryService.ts";
import {
  SelfSubgroupMembershipError,
  updateSelfSubgroupMembership,
} from "./selfSubgroupMembershipCore.ts";
import {
  getCommunityProgress,
  getReadingCalendar,
} from "./communityProgressService.ts";
import { legacyCommunityProgressMember } from "./communityProgressCore.ts";
import { getNationalRanking } from "./nationalRankingService.ts";
import {
  decideRecordLink,
  getRecordLinkStatus,
  listRecordLinks,
  openLinkedRecord,
  requestRecordLink,
  undoRecordLink,
} from "./recordLinkService.ts";

// preview action은 계속 무쓰기 계산만 수행하고, 실제 읽기·퀴즈 변경은 아래의
// 전용 서비스 transaction 모듈에만 위임한다.
type UserDocument = StoredReadUser & StoredQuizUser & {
  role?: unknown;
  isDeleted?: unknown;
  churchId?: unknown;
  baseChurchId?: unknown;
  primaryOrgId?: unknown;
  departmentId?: unknown;
  extraMemberships?: unknown;
  talentDepartmentId?: unknown;
};

type RosterTalentDocument = TalentMembershipUser & { uid?: unknown };

type JoinRateLimitDocument = {
  count?: unknown;
  resetAt?: unknown;
};

type TalentAdminActionDocument = AdminPurchaseRecord & {
  action?: unknown;
  actorUid?: unknown;
  churchId?: unknown;
  targetUid?: unknown;
  purchaseId?: unknown;
  departmentId?: unknown;
  marketId?: unknown;
  itemName?: unknown;
  price?: unknown;
  legacyWalletKind?: unknown;
  migratedWalletConfirmed?: unknown;
  walletKind?: unknown;
  result?: unknown;
};

const INVALID_JOIN_CODE_MESSAGE = "입장코드가 올바르지 않습니다.";

const loadPreviewTalentRouting = async (
  service: { token: string; projectId: string },
  uid: string,
  user: UserDocument,
  rosterDocuments: Array<{ name: string; data: RosterTalentDocument }>,
) => {
  const directOrgId = user.accountType === "personal"
    ? null
    : normalizeStoredDocumentId(user.baseChurchId) ||
      normalizeStoredDocumentId(user.churchId);
  const parsedRosters = parseRosterTalentWallets(rosterDocuments, uid);
  if (!parsedRosters.ok) {
    throw new PlatformError("CONFLICT", {
      message: "가입 공동체 수를 확인해 주세요.",
    });
  }
  const rosters = parsedRosters.wallets;
  const orgIds = Array.from(
    new Set([
      ...(directOrgId ? [directOrgId] : []),
      ...rosters.map(({ orgId }) => orgId),
    ]),
  );
  // 404 설정 문서만 null(v1 legacy)로 해석한다. 그 외 읽기 오류는 getDocument가
  // 그대로 throw하므로 보상 없는 preview로 조용히 축소되지 않는다.
  const talentShops = await Promise.all(
    orgIds.map((orgId) =>
      getDocument<Record<string, unknown>>(
        service.token,
        service.projectId,
        `churches/${orgId}/settings/talentShop`,
      )
    ),
  );
  const shopByOrgId = new Map(
    orgIds.map((orgId, index) => [orgId, talentShops[index]?.data || null]),
  );
  const resolution = resolveTalentWalletPrograms({
    direct: directOrgId
      ? { user, talentShop: shopByOrgId.get(directOrgId) || null }
      : null,
    rosters: rosters.map(({ orgId, user: rosterUser }) => ({
      user: rosterUser,
      talentShop: shopByOrgId.get(orgId) || null,
    })),
  });
  return {
    directCanEarnTalent: resolution.directCanEarnTalent,
    rosterCanEarnTalent: resolution.rosterCanEarnTalent.some(Boolean),
  };
};

const sha256Hex = async (value: string): Promise<string> => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
};

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(value);

const sanitizeDocId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_");

const getClientIp = (request: Request) => {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const forwardedChain = forwarded.split(",").map((value) => value.trim())
    .filter(Boolean);
  return (
    request.headers.get("cf-connecting-ip") ||
    forwardedChain.at(-1) ||
    request.headers.get("x-real-ip") ||
    "unknown"
  ).slice(0, 128);
};

const rateLimitKey = async (
  request: Request,
  churchId: string,
) => {
  const now = new Date();
  const hour = `${now.toISOString().slice(0, 13)}:00`;
  const salt = Deno.env.get("JOIN_CODE_RATE_LIMIT_SALT") ||
    "bible114-platform-api";
  const scopes = buildJoinRateLimitScopes({
    hour,
    churchId,
    clientId: getClientIp(request),
  });
  return {
    hour,
    scopes: await Promise.all(scopes.map(async (scope) => ({
      ...scope,
      key: (await sha256Hex(`${salt}:${scope.keyInput}`)).slice(0, 40),
    }))),
  };
};

const consumeJoinAttempt = async (
  request: Request,
  service: { token: string; projectId: string },
  churchId: string,
) => {
  const { hour, scopes } = await rateLimitKey(request, churchId);
  const paths = scopes.map(({ key }) =>
    `joinCodeRateLimits/${sanitizeDocId(`${hour}_${key}`)}`
  );
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const transaction = await beginTransaction(
      service.token,
      service.projectId,
    );
    try {
      const existingDocuments = await Promise.all(
        paths.map((path) =>
          getDocument<JoinRateLimitDocument>(
            service.token,
            service.projectId,
            path,
            { transaction },
          )
        ),
      );
      if (
        existingDocuments.some((existing, index) =>
          !canConsumeJoinAttempt(existing?.data.count, scopes[index].limit)
        )
      ) {
        throw new PlatformError("RATE_LIMITED");
      }
      const now = new Date();
      const resetAt = new Date(now);
      resetAt.setMinutes(59, 59, 999);
      await commitWrites(
        service.token,
        service.projectId,
        paths.map((path, index) => {
          const existing = existingDocuments[index];
          return updateWrite(service.projectId, path, {
            churchId,
            scope: scopes[index].scope,
            hour,
            count: Number(existing?.data.count || 0) + 1,
            resetAt,
            updatedAt: now,
          }, { exists: existing ? true : false });
        }),
        { transaction },
      );
      return;
    } catch (error) {
      await rollbackTransaction(service.token, service.projectId, transaction)
        .catch(() => {});
      const retryableContention = error instanceof PlatformError &&
        error.code === "FIRESTORE_WRITE_FAILED" &&
        error.details?.status === 409;
      if (retryableContention && attempt < 2) continue;
      throw error;
    }
  }
};

const getChurchAccessHash = async (
  service: { token: string; projectId: string },
  churchId: string,
  options: { transaction?: string } = {},
) => {
  const [accessDocument, churchDocument] = await Promise.all([
    getDocument<Record<string, unknown>>(
      service.token,
      service.projectId,
      `churches/${churchId}/private/access`,
      options,
    ),
    getDocument<Record<string, unknown>>(
      service.token,
      service.projectId,
      `churches/${churchId}`,
      options,
    ),
  ]);
  if (!churchDocument || churchDocument.data.isDeleted === true) {
    throw new PlatformError("FORBIDDEN", {
      message: INVALID_JOIN_CODE_MESSAGE,
    });
  }
  const privateHash = typeof accessDocument?.data.codeHash === "string"
    ? accessDocument.data.codeHash
    : "";
  const legacyHash = typeof churchDocument.data.churchCodeHash === "string"
    ? churchDocument.data.churchCodeHash
    : "";
  const hash = privateHash || legacyHash;
  if (!hash) {
    throw new PlatformError("FORBIDDEN", {
      message: INVALID_JOIN_CODE_MESSAGE,
    });
  }
  return { hash, church: churchDocument };
};

const resolveJoinCredential = async (
  service: { token: string; projectId: string },
  input: {
    churchId: string;
    entryCode: string;
    joinTicket: string;
    purpose: JoinPurpose;
    uid: string;
    requestId: string;
    transaction: string;
  },
) => {
  if (input.joinTicket) {
    if (!isUuid(input.joinTicket)) throw new PlatformError("BAD_REQUEST");
    const path = `joinTickets/${input.joinTicket}`;
    const ticket = await getDocument<JoinTicketRecord>(
      service.token,
      service.projectId,
      path,
      { transaction: input.transaction },
    );
    const decision = validateJoinTicketUse(ticket?.data || null, {
      churchId: input.churchId,
      purpose: input.purpose,
      uid: input.uid,
      requestId: input.requestId,
      nowMs: Date.now(),
    });
    if (!decision.allowed) {
      throw new PlatformError("FORBIDDEN", {
        message: "입장코드를 다시 확인해주세요.",
      });
    }
    return {
      entryCodeHash: decision.codeHash,
      ticketPath: path,
      consumeTicket: decision.consume,
    };
  }
  return {
    entryCodeHash: await sha256Hex(input.entryCode),
    ticketPath: null,
    consumeTicket: false,
  };
};

const joinValidationError = (error: JoinCommunityValidationError) => {
  switch (error.code) {
    case "USER_UNAVAILABLE":
      return new PlatformError("FORBIDDEN");
    case "CHURCH_UNAVAILABLE":
    case "UNSUPPORTED_CHURCH":
      return new PlatformError("NOT_FOUND", {
        message: "참여할 공동체를 찾을 수 없습니다.",
      });
    case "BASE_CHURCH":
      return new PlatformError("CONFLICT", {
        message: "현재 주 소속은 추가할 수 없습니다.",
      });
    case "INVALID_ENTRY_CODE":
      return new PlatformError("FORBIDDEN", {
        message: "공동체 입장코드가 틀렸습니다.",
      });
    case "MEMBERSHIP_LIMIT":
      return new PlatformError("CONFLICT", {
        message: "공동체는 최대 3개까지 추가할 수 있습니다.",
      });
    case "INVALID_DEPARTMENT":
    case "INVALID_SUBGROUP":
      return new PlatformError("BAD_REQUEST", {
        message: "공동체의 부서와 소그룹을 다시 선택해주세요.",
      });
  }
};

const memberSignupValidationError = (error: MemberSignupValidationError) => {
  switch (error.code) {
    case "CHURCH_UNAVAILABLE":
      return new PlatformError("NOT_FOUND", {
        message: "가입할 공동체를 찾을 수 없습니다.",
      });
    case "INVALID_ENTRY_CODE":
      return new PlatformError("FORBIDDEN", {
        message: "교회 입장코드가 틀렸습니다.",
      });
    case "INVALID_PROFILE":
      return new PlatformError("BAD_REQUEST", {
        message: "가입자 정보를 다시 확인해주세요.",
      });
    case "INVALID_CONSENT":
      return new PlatformError("BAD_REQUEST", {
        message: "가입 동의 정보를 다시 확인해주세요.",
      });
    case "USER_CONFLICT":
    case "ROSTER_CONFLICT":
      return new PlatformError("CONFLICT", {
        message: "기존 가입 정보와 충돌합니다. 관리자에게 문의해주세요.",
      });
    case "STATS_REBUILD_REQUIRED":
      return new PlatformError("CONFLICT", {
        message: "회원 통계 원장을 먼저 전수 재계산해 주세요.",
      });
  }
};

const personalSignupValidationError = (
  error: PersonalSignupValidationError,
) => {
  switch (error.code) {
    case "CHURCH_UNAVAILABLE":
      return new PlatformError("NOT_FOUND", {
        message: "가입할 공동체를 찾을 수 없습니다.",
      });
    case "INVALID_ENTRY_CODE":
      return new PlatformError("FORBIDDEN", {
        message: "공동체 입장코드가 틀렸습니다.",
      });
    case "INVALID_DEPARTMENT":
    case "INVALID_SUBGROUP":
    case "INVALID_PROFILE":
    case "INVALID_CONSENT":
      return new PlatformError("BAD_REQUEST", {
        message: "가입 정보를 다시 확인해주세요.",
      });
    case "USER_CONFLICT":
    case "ROSTER_CONFLICT":
      return new PlatformError("CONFLICT", {
        message: "기존 가입 정보와 충돌합니다. 다시 로그인해주세요.",
      });
  }
};

const purchaseValidationError = (error: PurchaseValidationError) => {
  switch (error.code) {
    case "USER_UNAVAILABLE":
    case "MEMBERSHIP_REQUIRED":
      return new PlatformError("FORBIDDEN");
    case "MARKET_UNAVAILABLE":
    case "INVALID_DEPARTMENT":
    case "ITEM_UNAVAILABLE":
      return new PlatformError("BAD_REQUEST", {
        message: "현재 구매할 수 없는 상품입니다.",
      });
    case "INSUFFICIENT_TALENT":
      return new PlatformError("CONFLICT", { message: "달란트가 부족합니다." });
    case "INVALID_WALLET":
      return new PlatformError("CONFLICT", {
        message: "현재 달란트 잔액을 확인할 수 없습니다.",
      });
  }
};

const adminPurchaseValidationError = (
  error: AdminPurchaseValidationError,
) => {
  switch (error.code) {
    case "TARGET_UNAVAILABLE":
    case "PURCHASE_UNAVAILABLE":
      return new PlatformError("NOT_FOUND", {
        message: "교인 또는 구매 정보를 찾을 수 없습니다.",
      });
    case "INVALID_DEPARTMENT":
    case "MARKET_UNAVAILABLE":
    case "INVALID_ITEM":
      return new PlatformError("BAD_REQUEST", {
        message: "창구 판매 정보를 다시 확인해주세요.",
      });
    case "INSUFFICIENT_TALENT":
      return new PlatformError("CONFLICT", {
        message: "달란트가 부족합니다.",
      });
    case "PURCHASE_ALREADY_PROCESSED":
      return new PlatformError("CONFLICT", {
        message: "이미 처리된 구매입니다. 목록을 새로 확인해주세요.",
      });
    case "REFUND_MIGRATION_CONFIRM_REQUIRED":
      return new PlatformError("REFUND_MIGRATION_CONFIRM_REQUIRED");
    case "REFUND_WALLET_UNRESOLVED":
    case "INVALID_WALLET":
    case "INVALID_PURCHASE_PRICE":
      return new PlatformError("CONFLICT", {
        message: "환불할 지갑을 안전하게 확인할 수 없습니다.",
      });
    case "PURCHASE_REPLAY_CONFLICT":
      return new PlatformError("CONFLICT", {
        message: "완료된 관리자 작업의 저장 상태가 일치하지 않습니다.",
      });
  }
};

const readJsonBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch (error) {
    throw new PlatformError("BAD_REQUEST", { cause: error });
  }
};

const requestError = (error: PlatformApiRequestError): PlatformError => {
  if (error.code === "INVALID_ACTION") {
    return new PlatformError("BAD_REQUEST", {
      message: "지원하지 않는 작업입니다.",
    });
  }
  return new PlatformError("BAD_REQUEST");
};

Deno.serve(async (request) => {
  const corsResult = handleCors(request);
  if (corsResult instanceof Response) return corsResult;
  const origin = corsResult;
  const startedAt = Date.now();
  let observedAction = "unparsed";

  // 운영 지표에는 작업명·결과·지연만 남긴다. uid, requestId, payload,
  // 조직/지갑/정답 정보는 로그에 포함하지 않는다.
  const jsonResponse = (
    responseOrigin: string,
    status: number,
    body: Record<string, unknown>,
  ) => {
    const action = typeof body.action === "string"
      ? body.action
      : observedAction;
    const pending = body.pending === true;
    const replay = body.alreadyCompleted === true ||
      body.alreadyJoined === true;
    console.info(
      "platform-api action",
      JSON.stringify({
        action,
        outcome: pending ? "pending" : replay ? "replay" : "success",
        status,
        replay,
        pending,
        latencyMs: Math.max(0, Date.now() - startedAt),
      }),
    );
    return baseJsonResponse(responseOrigin, status, body);
  };

  try {
    let parsed;
    try {
      parsed = parsePlatformApiRequest(await readJsonBody(request));
    } catch (error) {
      if (error instanceof PlatformApiRequestError) throw requestError(error);
      throw error;
    }
    observedAction = parsed.action;

    if (parsed.action === "issueJoinTicket") {
      const service = await getServiceAccessToken();
      await consumeJoinAttempt(
        request,
        service,
        parsed.churchId,
      );
      const { hash, church } = await getChurchAccessHash(
        service,
        parsed.churchId,
      );
      if (hash !== await sha256Hex(parsed.entryCode)) {
        throw new PlatformError("FORBIDDEN", {
          message: INVALID_JOIN_CODE_MESSAGE,
        });
      }
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
      const ticketId = parsed.requestId;
      await commitWrites(service.token, service.projectId, [
        updateWrite(service.projectId, `joinTickets/${ticketId}`, {
          churchId: parsed.churchId,
          purpose: parsed.purpose,
          codeHash: hash,
          issuedAt: now,
          expiresAt,
          usedAt: null,
          usedBy: null,
          usedRequestId: null,
        }, { exists: false }),
      ]);
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        joinTicket: ticketId,
        expiresAt: expiresAt.toISOString(),
        church: {
          id: parsed.churchId,
          name: typeof church.data.name === "string" ? church.data.name : "",
          departments: Array.isArray(church.data.departments)
            ? church.data.departments
            : (Array.isArray(church.data.communities)
              ? church.data.communities
              : []),
        },
      });
    }

    if (parsed.action === "resolveDailyVideo") {
      const idToken = getBearerToken(request);
      const [, service] = await Promise.all([
        verifyFirebaseIdToken(idToken, { allowAnonymous: true }),
        getServiceAccessToken(),
      ]);
      const result = await resolveDailyVideo(
        service,
        parsed.requestId,
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    const idToken = getBearerToken(request);
    const [verifiedUser, service] = await Promise.all([
      verifyFirebaseIdToken(idToken, { allowAnonymous: false }),
      getServiceAccessToken(),
    ]);
    const { uid } = verifiedUser;

    // 예전 기록 연결. 가입 전에도 요청할 수 있어 users 문서 검사보다 먼저 처리한다.
    // 권한과 일치 여부는 서비스가 transaction 안에서 다시 확인한다.
    if (
      parsed.action === "requestRecordLink" ||
      parsed.action === "getRecordLinkStatus" ||
      parsed.action === "openLinkedRecord" ||
      parsed.action === "listRecordLinks" ||
      parsed.action === "decideRecordLink" ||
      parsed.action === "undoRecordLink"
    ) {
      const result = parsed.action === "requestRecordLink"
        ? await requestRecordLink(service, verifiedUser, parsed)
        : parsed.action === "getRecordLinkStatus"
        ? await getRecordLinkStatus(service, verifiedUser)
        : parsed.action === "openLinkedRecord"
        ? await openLinkedRecord(service, verifiedUser)
        : parsed.action === "listRecordLinks"
        ? await listRecordLinks(service, verifiedUser, parsed)
        : parsed.action === "decideRecordLink"
        ? await decideRecordLink(service, verifiedUser, parsed)
        : await undoRecordLink(service, verifiedUser, parsed);
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        result,
      });
    }

    if (
      parsed.action === "setCoAdmin" || parsed.action === "listChurchAdmins"
    ) {
      const result = parsed.action === "setCoAdmin"
        ? await setCoAdmin(service, verifiedUser, {
          requestId: parsed.requestId,
          churchId: parsed.churchId,
          memberUid: parsed.memberUid,
          enabled: parsed.enabled,
        })
        : await listChurchAdmins(service, verifiedUser, {
          churchId: parsed.churchId,
        });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        result,
      });
    }

    if (parsed.action === "getCommunityProgress") {
      const result = await getCommunityProgress(
        service,
        uid,
        parsed.orgId,
        getServiceDateKst(),
      );
      const members = parsed.projectionVersion === 2
        ? result.members
        : result.members.map(legacyCommunityProgressMember);
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
        members,
      });
    }

    if (parsed.action === "getNationalRanking") {
      const result = parsed.race === true
        ? await getNationalRanking(service, verifiedUser, undefined, {
          race: true,
        })
        : await getNationalRanking(service, verifiedUser);
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "getReadingCalendar") {
      const result = await getReadingCalendar(
        service,
        uid,
        parsed.year,
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        year: parsed.year,
        ...result,
      });
    }

    // 최초 교회 교인 가입은 users 문서가 아직 없으므로
    // 기존 사용자 조회·삭제 검사보다 먼저 처리한다.
    if (parsed.action === "completeMemberSignup") {
      if (parsed.entryCode) {
        await consumeJoinAttempt(
          request,
          service,
          parsed.churchId,
        );
      }
      const tokenEmail = typeof verifiedUser.claims.email === "string"
        ? verifiedUser.claims.email
        : "";
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const userPath = `users/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const consentPath = `${userPath}/private/consent`;
        // 기본 교회 소속은 users.churchId가 원장이고 roster는 추가
        // 공동체 소속 원장이다. 여기서 기본 roster까지 만들면
        // 현재 온보딩의 부서 선택과 탈퇴 UI에 중복 소속으로 노출된다.
        // 다만 새 users가 없는데 동일 기본 roster만 남은 충돌은 거부한다.
        const rosterPath = `${churchPath}/roster/${uid}`;
        const statsPath = "settings/platformStats";
        const [
          existingUser,
          churchDocument,
          accessDocument,
          consentDocument,
          credentialDocument,
          existingRoster,
          statsDocument,
        ] = await Promise.all([
          getDocument<MemberSignupUser>(
            service.token,
            service.projectId,
            userPath,
            { transaction },
          ),
          getDocument<MemberSignupChurch>(
            service.token,
            service.projectId,
            churchPath,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            `${churchPath}/private/access`,
            { transaction },
          ),
          getDocument<MemberSignupConsent>(
            service.token,
            service.projectId,
            consentPath,
            { transaction },
          ),
          getDocument<MemberSignupCredentials>(
            service.token,
            service.projectId,
            `${userPath}/private/auth`,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            rosterPath,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            statsPath,
            { transaction },
          ),
        ]);

        if (existingUser?.data.recordLinkedAway === true) {
          throw new PlatformError("CONFLICT", {
            message:
              "예전 기록에 연결된 계정이에요. 처음 화면에서 다시 로그인해 주세요.",
          });
        }
        const credential = parsed.churchId === "unaffiliated_v1"
          ? { entryCodeHash: "", ticketPath: null, consumeTicket: false }
          : await resolveJoinCredential(service, {
            churchId: parsed.churchId,
            entryCode: parsed.entryCode,
            joinTicket: parsed.joinTicket,
            purpose: "memberSignup",
            uid,
            requestId: parsed.requestId,
            transaction,
          });
        const churchData = churchDocument?.data
          ? {
            ...churchDocument.data,
            churchCodeHash: typeof accessDocument?.data.codeHash === "string"
              ? accessDocument.data.codeHash
              : churchDocument.data.churchCodeHash,
          }
          : null;
        const now = new Date();
        const calendarDate = getCalendarDateKst();
        let decision;
        let reactivation: ReturnType<typeof buildMemberReactivation> | null;
        try {
          decision = validateMemberSignup({
            uid,
            email: tokenEmail,
            signInProvider: verifiedUser.signInProvider,
            churchId: parsed.churchId,
            entryCodeHash: credential.entryCodeHash,
            name: parsed.name,
            birthdate: parsed.birthdate,
            guestProgress: parsed.guestProgress,
            calendarDate,
            now,
            church: churchData,
            consent: consentDocument?.data || null,
            credentials: credentialDocument?.data || null,
            existingUser: existingUser?.data || null,
            existingRoster: existingRoster?.data || null,
          });
          reactivation = decision.status === "reactivate" && existingUser
            ? buildMemberReactivation({
              existingUser: existingUser.data,
              consentSummary: decision.profile.consentSummary,
              now,
            })
            : null;
        } catch (error) {
          if (error instanceof MemberSignupValidationError) {
            throw memberSignupValidationError(error);
          }
          throw error;
        }

        if (decision.status === "alreadyCompleted") {
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            created: false,
            user: existingUser?.data,
          });
        }

        const { guestProgress, ...safeProfile } = decision.profile;
        const newUserData = {
          ...safeProfile,
          password: null,
          role: "member",
          churchId: parsed.churchId,
          extraMemberships: [],
          startDate: getLegacyCalendarDateStringKst(now),
          currentDay: guestProgress.currentDay,
          streak: guestProgress.streak,
          score: 0,
          talent: 0,
          talentMigrated: true,
          readCount: 1,
          lastReadDate: guestProgress.lastReadDate,
          dailyAdvanceDate: null,
          dailyAdvanceCount: 0,
          gender: "male",
          planId: guestProgress.planId,
          departmentId: null,
          departmentName: null,
          subgroupId: null,
          subgroupName: null,
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          platformStatsReaderCounted: true,
          createdAt: now,
          updatedAt: now,
        };
        const userData = reactivation?.responseUser || newUserData;
        const writes = [
          updateWrite(
            service.projectId,
            userPath,
            reactivation?.patch || newUserData,
            {
              ...(reactivation ? { updateMask: reactivation.updateMask } : {}),
              exists: decision.status === "reactivate" ? true : false,
            },
          ),
          updateWrite(
            service.projectId,
            statsPath,
            nextPlatformStatsAfterSignup(statsDocument?.data || null, {
              readerDelta: reactivation?.readerDelta ?? 1,
              churchDelta: 0,
              now,
            }),
            {
              updateMask: ["total_readers", "total_churches", "updatedAt"],
              exists: Boolean(statsDocument),
            },
          ),
        ];
        if (credential.ticketPath && credential.consumeTicket) {
          writes.push(updateWrite(service.projectId, credential.ticketPath, {
            usedAt: now,
            usedBy: uid,
            usedRequestId: parsed.requestId,
          }, {
            updateMask: ["usedAt", "usedBy", "usedRequestId"],
            exists: true,
          }));
        }
        await commitWrites(
          service.token,
          service.projectId,
          writes,
          { transaction },
        );
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          created: decision.status === "create",
          reactivated: decision.status === "reactivate",
          user: {
            ...userData,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          },
        });
      } catch (error) {
        await rollbackTransaction(
          service.token,
          service.projectId,
          transaction,
        ).catch(() => {});
        throw error;
      }
    }

    // 개인 계정의 최초 users 문서와 선택 공동체 roster를 서버가 원자적으로 만든다.
    // Auth만 생성되고 응답이 끊긴 경우 같은 요청을 다시 보내도 기존 결과를 복구한다.
    if (parsed.action === "completePersonalSignup") {
      if (
        parsed.entryCode && parsed.churchId &&
        parsed.churchId !== "unaffiliated_v1"
      ) {
        await consumeJoinAttempt(
          request,
          service,
          parsed.churchId,
        );
      }
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const userPath = `users/${uid}`;
        const consentPath = `${userPath}/private/consent`;
        const churchPath = parsed.churchId ? `churches/${parsed.churchId}` : "";
        const rosterPath = churchPath ? `${churchPath}/roster/${uid}` : "";
        const statsPath = "settings/platformStats";
        const [
          existingUser,
          consentDocument,
          churchDocument,
          accessDocument,
          existingRoster,
          statsDocument,
        ] = await Promise.all([
          getDocument<PersonalSignupUser>(
            service.token,
            service.projectId,
            userPath,
            { transaction },
          ),
          getDocument<PersonalSignupConsent>(
            service.token,
            service.projectId,
            consentPath,
            { transaction },
          ),
          churchPath && parsed.churchId !== "unaffiliated_v1"
            ? getDocument<PersonalSignupChurch>(
              service.token,
              service.projectId,
              churchPath,
              { transaction },
            )
            : Promise.resolve(null),
          churchPath && parsed.churchId !== "unaffiliated_v1"
            ? getDocument<Record<string, unknown>>(
              service.token,
              service.projectId,
              `${churchPath}/private/access`,
              { transaction },
            )
            : Promise.resolve(null),
          rosterPath
            ? getDocument<Record<string, unknown>>(
              service.token,
              service.projectId,
              rosterPath,
              { transaction },
            )
            : Promise.resolve(null),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            statsPath,
            { transaction },
          ),
        ]);
        if (existingUser?.data.recordLinkedAway === true) {
          throw new PlatformError("CONFLICT", {
            message:
              "예전 기록에 연결된 계정이에요. 처음 화면에서 다시 로그인해 주세요.",
          });
        }
        const tokenEmail = typeof verifiedUser.claims.email === "string"
          ? verifiedUser.claims.email
          : null;
        const credential =
          parsed.churchId && parsed.churchId !== "unaffiliated_v1"
            ? await resolveJoinCredential(service, {
              churchId: parsed.churchId,
              entryCode: parsed.entryCode,
              joinTicket: parsed.joinTicket,
              purpose: "personalSignup",
              uid,
              requestId: parsed.requestId,
              transaction,
            })
            : { entryCodeHash: "", ticketPath: null, consumeTicket: false };
        const churchData = churchDocument?.data
          ? {
            ...churchDocument.data,
            churchCodeHash: typeof accessDocument?.data.codeHash === "string"
              ? accessDocument.data.codeHash
              : churchDocument.data.churchCodeHash,
          }
          : null;
        const now = new Date();
        const calendarDate = getCalendarDateKst();
        let decision;
        try {
          decision = validatePersonalSignup({
            uid,
            email: tokenEmail,
            signInProvider: verifiedUser.signInProvider,
            authProvider: parsed.authProvider,
            name: parsed.name,
            birthdate: parsed.birthdate,
            guestProgress: parsed.guestProgress,
            calendarDate,
            now,
            churchId: parsed.churchId,
            entryCodeHash: credential.entryCodeHash,
            departmentId: parsed.departmentId,
            subgroupId: parsed.subgroupId,
            church: churchData,
            consent: consentDocument?.data || null,
            existingUser: existingUser?.data || null,
            existingRoster: existingRoster?.data || null,
          });
        } catch (error) {
          if (error instanceof PersonalSignupValidationError) {
            throw personalSignupValidationError(error);
          }
          throw error;
        }

        if (decision.status === "alreadyCompleted") {
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            created: false,
            user: existingUser?.data,
            membership: existingRoster?.data || null,
          });
        }

        const progress = decision.guestProgress;
        const churchName = parsed.churchId === "unaffiliated_v1"
          ? "성경 읽는 사람들"
          : (typeof churchDocument?.data.name === "string"
            ? churchDocument.data.name.trim()
            : null);
        const userData = {
          uid,
          name: parsed.name,
          email: decision.email,
          birthdate: parsed.birthdate,
          password: null,
          role: "member",
          accountType: "personal",
          churchId: null,
          churchName: null,
          primaryOrgId: parsed.churchId || null,
          extraMemberships: [],
          authProvider: parsed.authProvider,
          authProviders: [parsed.authProvider],
          startDate: getLegacyCalendarDateStringKst(now),
          currentDay: progress.currentDay,
          streak: progress.streak,
          score: 0,
          talent: 0,
          talentMigrated: true,
          readCount: 1,
          lastReadDate: progress.lastReadDate,
          dailyAdvanceDate: null,
          dailyAdvanceCount: 0,
          gender: "male",
          planId: progress.planId,
          departmentId: null,
          departmentName: null,
          subgroupId: null,
          subgroupName: null,
          consentSummary: decision.consentSummary,
          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          platformStatsReaderCounted: true,
          createdAt: now,
          updatedAt: now,
        };
        const membership = decision.membership && rosterPath
          ? {
            uid,
            name: parsed.name,
            score: 0,
            talent: 0,
            currentDay: progress.currentDay,
            planId: progress.planId,
            fixtureType: null,
            streak: progress.streak,
            readCount: 1,
            lastReadDate: progress.lastReadDate,
            ...decision.membership,
            extraMemberships: [],
            joinedAt: now,
            updatedAt: now,
          }
          : null;
        const writes = [
          updateWrite(service.projectId, userPath, userData, { exists: false }),
          updateWrite(
            service.projectId,
            statsPath,
            nextPlatformStatsAfterSignup(statsDocument?.data || null, {
              readerDelta: 1,
              churchDelta: 0,
              now,
            }),
            {
              updateMask: ["total_readers", "total_churches", "updatedAt"],
              exists: Boolean(statsDocument),
            },
          ),
        ];
        if (membership && rosterPath) {
          writes.push(
            updateWrite(service.projectId, rosterPath, membership, {
              exists: false,
            }),
          );
        }
        if (credential.ticketPath && credential.consumeTicket) {
          writes.push(updateWrite(service.projectId, credential.ticketPath, {
            usedAt: now,
            usedBy: uid,
            usedRequestId: parsed.requestId,
          }, {
            updateMask: ["usedAt", "usedBy", "usedRequestId"],
            exists: true,
          }));
        }
        await commitWrites(service.token, service.projectId, writes, {
          transaction,
        });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          created: true,
          user: {
            ...userData,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          },
          membership: membership
            ? {
              ...membership,
              joinedAt: now.toISOString(),
              updatedAt: now.toISOString(),
            }
            : null,
          churchName,
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "syncAchievements") {
      const result = await syncAchievements(service, verifiedUser, {
        requestId: parsed.requestId,
        trigger: parsed.trigger,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "completeMemberOnboarding") {
      const result = await completeMemberOnboarding(service, verifiedUser, {
        requestId: parsed.requestId,
        orgId: parsed.orgId,
        planId: parsed.planId,
        departmentId: parsed.departmentId,
        subgroupId: parsed.subgroupId,
      });
      // 서비스/ledger 내부 schema2는 정규화 currentDay를 보유하지만 공개 응답은
      // 기존 schema1 키를 유지한다. 이렇게 해야 Edge를 먼저 배포해도 캐시된 구 웹이
      // strict exact-key 검증에서 실패하지 않는다. 새 웹은 source-server users 값을
      // 선택 plan의 총일수로 다시 계산해 검증한다.
      const { currentDay: _verifiedCurrentDay, ...compatibleResult } =
        result.result;
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
        result: compatibleResult,
      });
    }

    if (parsed.action === "joinSoloCommunity") {
      const result = await joinSoloCommunity(service, verifiedUser, {
        requestId: parsed.requestId,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    // 교회 관리자 최초 가입은 users 문서가 아직 없으므로 공통 사용자 조회보다
    // 먼저 처리한다. uid/email/provider는 클라이언트 입력이 아니라 검증된 ID token
    // claim에서만 가져온다.
    if (parsed.action === "completeChurchAdminSignup") {
      const result = await completeChurchAdminSignup(
        service,
        churchAdminSignupIdentityFromVerifiedUser({
          uid: verifiedUser.uid,
          signInProvider: verifiedUser.signInProvider,
          claims: verifiedUser.claims,
        }),
        {
          requestId: parsed.requestId,
          name: parsed.name,
          churchName: parsed.churchName,
          pastorName: parsed.pastorName,
          denomination: parsed.denomination,
          entryCode: parsed.entryCode,
          departments: parsed.departments,
          password: parsed.password,
          contactEmail: parsed.contactEmail,
          consent: parsed.consent,
        },
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "rotateChurchAccessCode") {
      const result = await rotateChurchAccessCode(service, verifiedUser, {
        requestId: parsed.requestId,
        churchId: parsed.churchId,
        entryCode: parsed.entryCode,
        expectedVersion: parsed.expectedVersion,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "ensureUnaffiliatedChurch") {
      const result = await ensureUnaffiliatedChurch(
        service,
        verifiedUser,
        { requestId: parsed.requestId },
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "adminSetChurchVisibility") {
      const result = await adminSetChurchVisibility(service, verifiedUser, {
        requestId: parsed.requestId,
        churchId: parsed.churchId,
        hidden: parsed.hidden,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "adminRenameChurch") {
      const result = await adminRenameChurch(service, verifiedUser, {
        requestId: parsed.requestId,
        churchId: parsed.churchId,
        name: parsed.name,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "adminSetChurchLifecycle") {
      const result = await adminSetChurchLifecycle(service, verifiedUser, {
        requestId: parsed.requestId,
        churchId: parsed.churchId,
        active: parsed.active,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        result,
      });
    }

    if (parsed.action === "setMemberActiveState") {
      const result = await setMemberActiveState(service, verifiedUser, {
        requestId: parsed.requestId,
        memberUid: parsed.memberUid,
        active: parsed.active,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        result,
      });
    }

    if (parsed.action === "rebuildPlatformStats") {
      const result = await rebuildPlatformStats(service, verifiedUser, {
        dryRun: parsed.dryRun,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        result,
      });
    }

    if (parsed.action === "convertToPersonalAccount") {
      const tokenEmail = typeof verifiedUser.claims.email === "string"
        ? verifiedUser.claims.email
        : "";
      const result = await convertToPersonalAccount(
        service,
        {
          uid: verifiedUser.uid,
          anonymous: verifiedUser.anonymous,
          tokenEmail,
        },
        { requestId: parsed.requestId },
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "migratePersonalTalentWallet") {
      const result = await migratePersonalTalentWallet(service, verifiedUser, {
        requestId: parsed.requestId,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "normalizeLegacyReadingPosition") {
      const result = await normalizeLegacyReadingPosition(
        service,
        verifiedUser,
        { requestId: parsed.requestId },
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    const userDocument = await getDocument<UserDocument>(
      service.token,
      service.projectId,
      `users/${uid}`,
    );
    if (!userDocument) throw new PlatformError("NOT_FOUND");
    if (userDocument.data.isDeleted === true) {
      throw new PlatformError("FORBIDDEN");
    }

    if (parsed.action === "updateSelfSubgroupMembership") {
      if (userDocument.data.role !== "member") {
        throw new PlatformError("FORBIDDEN");
      }
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const userPath = `users/${uid}`;
        const rosterPath = `churches/${parsed.churchId}/roster/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const [freshUser, churchDocument, rosterDocument] = await Promise.all([
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            userPath,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            churchPath,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            rosterPath,
            { transaction },
          ),
        ]);
        if (
          !freshUser || freshUser.data.isDeleted === true || !churchDocument
        ) {
          throw new PlatformError("NOT_FOUND");
        }
        const isPrimaryChurchDocument =
          freshUser.data.accountType !== "personal" &&
          freshUser.data.churchId === parsed.churchId;
        const targetPath = isPrimaryChurchDocument ? userPath : rosterPath;
        const membershipDocument = isPrimaryChurchDocument
          ? freshUser.data
          : rosterDocument?.data;
        if (
          !membershipDocument ||
          membershipDocument.uid && membershipDocument.uid !== uid
        ) {
          throw new PlatformError("FORBIDDEN", {
            message: "현재 참여 중인 교회의 소그룹만 변경할 수 있습니다.",
          });
        }
        let decision;
        try {
          decision = updateSelfSubgroupMembership({
            operation: parsed.operation,
            departmentId: parsed.departmentId,
            subgroupId: parsed.subgroupId,
            church: churchDocument.data,
            membershipDocument,
          });
        } catch (error) {
          if (!(error instanceof SelfSubgroupMembershipError)) throw error;
          const messages: Record<string, string> = {
            CHURCH_INACTIVE:
              "현재 운영 중인 교회에서만 소그룹을 변경할 수 있습니다.",
            INVALID_MEMBERSHIP: "교회의 부서·소그룹 정보를 다시 확인해주세요.",
            PRIMARY_MEMBERSHIP: "주 소속 소그룹은 여기서 탈퇴할 수 없습니다.",
            TOO_MANY_MEMBERSHIPS:
              "추가 소그룹은 최대 3개까지 참여할 수 있습니다.",
          };
          throw new PlatformError("CONFLICT", {
            message: messages[error.code] ||
              "소그룹 소속을 변경할 수 없습니다.",
          });
        }
        const changed = decision.status === "added" ||
          decision.status === "removed";
        const now = new Date();
        if (changed) {
          await commitWrites(service.token, service.projectId, [
            updateWrite(service.projectId, targetPath, {
              extraMemberships: decision.extraMemberships,
              updatedAt: now,
            }, {
              updateMask: ["extraMemberships", "updatedAt"],
              exists: true,
            }),
          ], { transaction });
        } else {
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
        }
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          status: decision.status,
          churchId: parsed.churchId,
          extraMemberships: decision.extraMemberships,
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "completeRead") {
      const result = await completeReadTransaction(service, verifiedUser, {
        requestId: parsed.requestId,
        cycle: parsed.cycle,
        day: parsed.day,
        readingEpoch: parsed.readingEpoch,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "restartReading") {
      const result = await restartReading(service, verifiedUser, {
        requestId: parsed.requestId,
        cycle: parsed.cycle,
        day: parsed.day,
        readingEpoch: parsed.readingEpoch,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "moveReadingDate") {
      const result = await moveReadingDate(service, verifiedUser, {
        cycle: parsed.cycle,
        day: parsed.day,
        readingEpoch: parsed.readingEpoch,
        dateOffset: parsed.dateOffset,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "submitQuiz") {
      const result = await submitQuiz(service, {
        uid,
        requestId: parsed.requestId,
        progressKey: parsed.progressKey,
        quizKey: parsed.quizKey,
        selectedIndex: parsed.selectedIndex,
        attemptSlot: parsed.attemptSlot,
      });
      return jsonResponse(origin, 200, result);
    }

    if (parsed.action === "skipQuiz") {
      const result = await skipQuiz(service, {
        uid,
        requestId: parsed.requestId,
        progressKey: parsed.progressKey,
        quizKey: parsed.quizKey,
      });
      return jsonResponse(origin, 200, result);
    }

    const role = normalizeRole(userDocument.data.role);

    if (parsed.action === "rebuildPublicChurches") {
      requireRole(userDocument.data, ["platformAdmin", "superAdmin"]);
      const result = await rebuildPublicChurches(service, {
        requestId: parsed.requestId,
        dryRun: parsed.dryRun,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "adminPreviewDailyVideo") {
      requireRole(userDocument.data, ["platformAdmin", "superAdmin"]);
      const result = await adminPreviewDailyVideo(service, {
        adultPlaylistId: parsed.adultPlaylistId,
        kidsPlaylistId: parsed.kidsPlaylistId,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        ...result,
      });
    }

    if (parsed.action === "adminCounterSale") {
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const actorPath = `users/${uid}`;
        const targetUserPath = `users/${parsed.memberUid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const rosterPath = `${churchPath}/roster/${parsed.memberUid}`;
        const shopPath = `${churchPath}/settings/talentShop`;
        const purchasePath =
          `${churchPath}/talentPurchases/${parsed.requestId}`;
        const ledgerPath =
          `${churchPath}/talentAdminActions/${parsed.requestId}`;
        const [
          freshActor,
          targetUser,
          targetRoster,
          talentShop,
          existingPurchase,
          existingLedger,
        ] = await Promise.all([
          getDocument<UserDocument>(
            service.token,
            service.projectId,
            actorPath,
            { transaction },
          ),
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            targetUserPath,
            { transaction },
          ),
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            rosterPath,
            { transaction },
          ),
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            shopPath,
            { transaction },
          ),
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            purchasePath,
            { transaction },
          ),
          getDocument<TalentAdminActionDocument>(
            service.token,
            service.projectId,
            ledgerPath,
            { transaction },
          ),
        ]);
        requireOrganizationAdmin(
          freshActor?.data || null,
          parsed.churchId,
        );
        requireNotSelfTarget(freshActor?.data || null, uid, parsed.memberUid);
        const expectedLedger = {
          action: parsed.action,
          actorUid: uid,
          churchId: parsed.churchId,
          targetUid: parsed.memberUid,
          departmentId: parsed.departmentId,
          marketId: parsed.marketId,
          itemName: parsed.itemName,
          price: parsed.price,
        };
        if (existingLedger) {
          let replayResult;
          try {
            replayResult = validateAdminPurchaseReplay({
              action: parsed.action,
              requestId: parsed.requestId,
              churchId: parsed.churchId,
              expectedLedger,
              ledger: existingLedger.data,
              purchase: existingPurchase?.data || null,
              user: targetUser?.data || null,
              roster: targetRoster?.data || null,
            });
          } catch (error) {
            if (error instanceof AdminPurchaseValidationError) {
              throw adminPurchaseValidationError(error);
            }
            throw error;
          }
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            ...replayResult,
          });
        }
        if (existingPurchase) {
          throw new PlatformError("CONFLICT", {
            message: "같은 요청 번호의 구매 기록이 이미 존재합니다.",
          });
        }

        let decision;
        try {
          decision = validateAdminCounterSale({
            churchId: parsed.churchId,
            memberUid: parsed.memberUid,
            departmentId: parsed.departmentId,
            marketId: parsed.marketId,
            itemName: parsed.itemName,
            price: parsed.price,
            user: targetUser?.data || null,
            roster: targetRoster?.data || null,
            talentShop: talentShop?.data || null,
          });
        } catch (error) {
          if (error instanceof AdminPurchaseValidationError) {
            throw adminPurchaseValidationError(error);
          }
          throw error;
        }
        const now = new Date();
        const walletPath = decision.walletKind === "roster"
          ? rosterPath
          : targetUserPath;
        const purchase = {
          schemaVersion: 2,
          uid: parsed.memberUid,
          memberName: decision.memberName,
          departmentId: decision.departmentId,
          departmentName: decision.departmentName,
          marketId: decision.marketId,
          walletKind: decision.walletKind,
          walletOrgId: parsed.churchId,
          walletBalanceAfter: decision.nextTalent,
          itemId: "manual",
          itemName: decision.itemName,
          price: decision.price,
          status: "delivered",
          sourceAction: parsed.action,
          requestId: parsed.requestId,
          createdAt: now,
          createdBy: uid,
          deliveredAt: now,
          deliveredBy: uid,
        };
        const purchaseResponse = {
          ...purchase,
          id: parsed.requestId,
          createdAt: now.toISOString(),
          deliveredAt: now.toISOString(),
        };
        const result = {
          nextTalent: decision.nextTalent,
          walletKind: decision.walletKind,
          purchase: purchaseResponse,
        };
        await commitWrites(service.token, service.projectId, [
          updateWrite(service.projectId, walletPath, {
            talent: decision.nextTalent,
            updatedAt: now,
          }, {
            updateMask: ["talent", "updatedAt"],
            exists: true,
          }),
          updateWrite(service.projectId, purchasePath, purchase, {
            exists: false,
          }),
          updateWrite(service.projectId, ledgerPath, {
            ...expectedLedger,
            actorRole: normalizeRole(freshActor?.data.role),
            targetType: "memberWallet",
            purchaseId: parsed.requestId,
            walletKind: decision.walletKind,
            balanceBefore: decision.nextTalent + decision.price,
            balanceAfter: decision.nextTalent,
            result,
            at: now,
          }, { exists: false }),
        ], { transaction });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          ...result,
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "adminDeliverPurchase") {
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const actorPath = `users/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const purchasePath =
          `${churchPath}/talentPurchases/${parsed.purchaseId}`;
        const ledgerPath =
          `${churchPath}/talentAdminActions/${parsed.requestId}`;
        const [freshActor, purchaseDocument, existingLedger] = await Promise
          .all([
            getDocument<UserDocument>(
              service.token,
              service.projectId,
              actorPath,
              { transaction },
            ),
            getDocument<AdminPurchaseRecord>(
              service.token,
              service.projectId,
              purchasePath,
              { transaction },
            ),
            getDocument<TalentAdminActionDocument>(
              service.token,
              service.projectId,
              ledgerPath,
              { transaction },
            ),
          ]);
        requireOrganizationAdmin(
          freshActor?.data || null,
          parsed.churchId,
        );
        requireNotSelfTarget(
          freshActor?.data || null,
          uid,
          purchaseDocument?.data.uid,
        );
        const expectedLedger = {
          action: parsed.action,
          actorUid: uid,
          churchId: parsed.churchId,
          purchaseId: parsed.purchaseId,
        };
        if (existingLedger) {
          let replay;
          try {
            replay = validateAdminPurchaseReplay({
              action: parsed.action,
              requestId: parsed.requestId,
              churchId: parsed.churchId,
              expectedLedger,
              ledger: existingLedger.data,
              purchase: purchaseDocument?.data || null,
              user: null,
              roster: null,
            });
          } catch (error) {
            if (error instanceof AdminPurchaseValidationError) {
              throw adminPurchaseValidationError(error);
            }
            throw error;
          }
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            ...replay,
          });
        }
        try {
          validateAdminPurchaseDelivery(purchaseDocument?.data || null);
        } catch (error) {
          if (error instanceof AdminPurchaseValidationError) {
            throw adminPurchaseValidationError(error);
          }
          throw error;
        }
        const now = new Date();
        const result = {
          purchase: {
            id: parsed.purchaseId,
            status: "delivered",
            deliveredAt: now.toISOString(),
            deliveredBy: uid,
            adminActionRequestId: parsed.requestId,
          },
        };
        await commitWrites(service.token, service.projectId, [
          updateWrite(service.projectId, purchasePath, {
            status: "delivered",
            deliveredAt: now,
            deliveredBy: uid,
            adminActionRequestId: parsed.requestId,
          }, {
            updateMask: [
              "status",
              "deliveredAt",
              "deliveredBy",
              "adminActionRequestId",
            ],
            exists: true,
          }),
          updateWrite(service.projectId, ledgerPath, {
            ...expectedLedger,
            actorRole: normalizeRole(freshActor?.data.role),
            targetType: "talentPurchase",
            targetUid: purchaseDocument?.data.uid || null,
            result,
            at: now,
          }, { exists: false }),
        ], { transaction });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          ...result,
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "adminRefundPurchase") {
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const actorPath = `users/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const purchasePath =
          `${churchPath}/talentPurchases/${parsed.purchaseId}`;
        const ledgerPath =
          `${churchPath}/talentAdminActions/${parsed.requestId}`;
        const [freshActor, purchaseDocument, existingLedger] = await Promise
          .all([
            getDocument<UserDocument>(
              service.token,
              service.projectId,
              actorPath,
              { transaction },
            ),
            getDocument<AdminPurchaseRecord>(
              service.token,
              service.projectId,
              purchasePath,
              { transaction },
            ),
            getDocument<TalentAdminActionDocument>(
              service.token,
              service.projectId,
              ledgerPath,
              { transaction },
            ),
          ]);
        requireOrganizationAdmin(
          freshActor?.data || null,
          parsed.churchId,
        );
        requireNotSelfTarget(
          freshActor?.data || null,
          uid,
          purchaseDocument?.data.uid,
        );
        const expectedLedger = {
          action: parsed.action,
          actorUid: uid,
          churchId: parsed.churchId,
          purchaseId: parsed.purchaseId,
          legacyWalletKind: parsed.legacyWalletKind,
          migratedWalletConfirmed: parsed.migratedWalletConfirmed,
        };
        if (existingLedger) {
          const replayTargetUid = typeof existingLedger?.data.targetUid ===
              "string"
            ? existingLedger.data.targetUid.trim()
            : "";
          const replayWalletKind = existingLedger?.data.walletKind;
          if (
            !replayTargetUid || replayTargetUid.length > 128 ||
            replayTargetUid.includes("/") ||
            /[\u0000-\u001f\u007f]/.test(replayTargetUid) ||
            (replayWalletKind !== "user" && replayWalletKind !== "roster")
          ) {
            throw adminPurchaseValidationError(
              new AdminPurchaseValidationError("PURCHASE_REPLAY_CONFLICT"),
            );
          }
          const [replayUser, replayRoster] = await Promise.all([
            getDocument<AdminPurchaseRecord>(
              service.token,
              service.projectId,
              `users/${replayTargetUid}`,
              { transaction },
            ),
            getDocument<AdminPurchaseRecord>(
              service.token,
              service.projectId,
              `${churchPath}/roster/${replayTargetUid}`,
              { transaction },
            ),
          ]);
          let replayResult;
          try {
            replayResult = validateAdminPurchaseReplay({
              action: parsed.action,
              requestId: parsed.requestId,
              churchId: parsed.churchId,
              expectedLedger,
              ledger: existingLedger.data,
              purchase: purchaseDocument?.data || null,
              user: replayUser?.data || null,
              roster: replayRoster?.data || null,
            });
          } catch (error) {
            if (error instanceof AdminPurchaseValidationError) {
              throw adminPurchaseValidationError(error);
            }
            throw error;
          }
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            ...replayResult,
          });
        }

        const purchase = purchaseDocument?.data || null;
        try {
          validateAdminPurchaseDelivery(purchase);
          resolveAdminRefundWalletKind(
            purchase!,
            parsed.churchId,
            parsed.legacyWalletKind,
          );
        } catch (error) {
          if (error instanceof AdminPurchaseValidationError) {
            throw adminPurchaseValidationError(error);
          }
          throw error;
        }
        const purchaseUid = typeof purchase?.uid === "string"
          ? purchase.uid.trim()
          : "";
        if (
          !purchaseUid || purchaseUid.length > 128 ||
          purchaseUid.includes("/") || /[\u0000-\u001f\u007f]/.test(purchaseUid)
        ) {
          throw adminPurchaseValidationError(
            new AdminPurchaseValidationError("PURCHASE_UNAVAILABLE"),
          );
        }
        const userPath = `users/${purchaseUid}`;
        const rosterPath = `${churchPath}/roster/${purchaseUid}`;
        const [refundUser, refundRoster] = await Promise.all([
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            userPath,
            { transaction },
          ),
          getDocument<AdminPurchaseRecord>(
            service.token,
            service.projectId,
            rosterPath,
            { transaction },
          ),
        ]);
        let decision;
        try {
          decision = validateAdminPurchaseRefund({
            purchase,
            churchId: parsed.churchId,
            memberUid: purchaseUid,
            legacyWalletKind: parsed.legacyWalletKind,
            user: refundUser?.data || null,
            roster: refundRoster?.data || null,
            migratedWalletConfirmed: parsed.migratedWalletConfirmed,
          });
        } catch (error) {
          if (error instanceof AdminPurchaseValidationError) {
            throw adminPurchaseValidationError(error);
          }
          throw error;
        }
        const walletPath = decision.walletKind === "roster"
          ? rosterPath
          : userPath;
        const now = new Date();
        const result = {
          nextTalent: decision.nextTalent,
          walletKind: decision.walletKind,
          purchase: {
            id: parsed.purchaseId,
            uid: purchaseUid,
            status: "cancelled",
            deliveredAt: now.toISOString(),
            deliveredBy: uid,
            adminActionRequestId: parsed.requestId,
          },
        };
        await commitWrites(service.token, service.projectId, [
          updateWrite(service.projectId, walletPath, {
            talent: decision.nextTalent,
            updatedAt: now,
          }, {
            updateMask: ["talent", "updatedAt"],
            exists: true,
          }),
          updateWrite(service.projectId, purchasePath, {
            status: "cancelled",
            deliveredAt: now,
            deliveredBy: uid,
            adminActionRequestId: parsed.requestId,
          }, {
            updateMask: [
              "status",
              "deliveredAt",
              "deliveredBy",
              "adminActionRequestId",
            ],
            exists: true,
          }),
          updateWrite(service.projectId, ledgerPath, {
            ...expectedLedger,
            actorRole: normalizeRole(freshActor?.data.role),
            targetType: "talentPurchase",
            targetUid: purchaseUid,
            walletKind: decision.walletKind,
            refundAmount: decision.refundAmount,
            balanceBefore: decision.nextTalent - decision.refundAmount,
            balanceAfter: decision.nextTalent,
            result,
            at: now,
          }, { exists: false }),
        ], { transaction });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          ...result,
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "purchaseItem") {
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const userPath = `users/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const rosterPath = `${churchPath}/roster/${uid}`;
        const shopPath = `${churchPath}/settings/talentShop`;
        const purchasePath =
          `${churchPath}/talentPurchases/${parsed.requestId}`;
        const [freshUser, roster, talentShop, existingPurchase] = await Promise
          .all([
            getDocument<PurchaseRecord>(
              service.token,
              service.projectId,
              userPath,
              { transaction },
            ),
            getDocument<PurchaseRecord>(
              service.token,
              service.projectId,
              rosterPath,
              { transaction },
            ),
            getDocument<PurchaseRecord>(
              service.token,
              service.projectId,
              shopPath,
              { transaction },
            ),
            getDocument<PurchaseRecord>(
              service.token,
              service.projectId,
              purchasePath,
              { transaction },
            ),
          ]);
        if (existingPurchase) {
          const existingWalletKind = existingPurchase.data.walletKind;
          const boundToRequest = existingPurchase.data.uid === uid &&
            existingPurchase.data.itemId === parsed.itemId &&
            existingPurchase.data.departmentId === parsed.departmentId &&
            existingPurchase.data.marketId === parsed.marketId &&
            existingPurchase.data.walletOrgId === parsed.churchId &&
            ["user", "roster"].includes(String(existingWalletKind));
          if (!boundToRequest) {
            throw new PlatformError("CONFLICT");
          }
          const latestWallet = existingWalletKind === "roster"
            ? roster?.data
            : freshUser?.data;
          const latestTalent = latestWallet?.talent ?? 0;
          if (
            !latestWallet || typeof latestTalent !== "number" ||
            !Number.isSafeInteger(latestTalent) || latestTalent < 0 ||
            latestTalent > 1_000_000_000
          ) {
            throw new PlatformError("CONFLICT", {
              message: "현재 달란트 잔액을 확인할 수 없습니다.",
            });
          }
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyCompleted: true,
            nextTalent: latestTalent,
            walletKind: existingWalletKind,
            purchase: {
              id: parsed.requestId,
              itemId: existingPurchase.data.itemId,
              itemName: existingPurchase.data.itemName,
              price: existingPurchase.data.price,
              status: existingPurchase.data.status,
              createdAt: existingPurchase.data.createdAt,
              departmentId: existingPurchase.data.departmentId,
              departmentName: existingPurchase.data.departmentName,
              marketId: existingPurchase.data.marketId,
              schemaVersion: 2,
            },
          });
        }
        if (!freshUser) throw new PlatformError("NOT_FOUND");
        let decision;
        try {
          decision = validatePurchase({
            uid,
            churchId: parsed.churchId,
            itemId: parsed.itemId,
            departmentId: parsed.departmentId,
            marketId: parsed.marketId,
            user: freshUser.data,
            roster: roster?.data || null,
            talentShop: talentShop?.data || null,
          });
        } catch (error) {
          if (error instanceof PurchaseValidationError) {
            throw purchaseValidationError(error);
          }
          throw error;
        }
        const now = new Date();
        const walletPath = decision.walletKind === "roster"
          ? rosterPath
          : userPath;
        const purchase = {
          uid,
          memberName: String(
            roster?.data.name || freshUser.data.name || "회원",
          ),
          itemId: decision.item.id,
          itemName: decision.item.name,
          price: decision.item.price,
          status: "pending",
          createdAt: now,
          schemaVersion: 2,
          departmentId: decision.departmentId,
          departmentName: decision.departmentName,
          marketId: decision.marketId,
          walletKind: decision.walletKind,
          walletOrgId: parsed.churchId,
          walletBalanceAfter: decision.nextTalent,
          requestId: parsed.requestId,
        };
        const walletUpdate = decision.walletKind === "roster"
          ? { talent: decision.nextTalent, updatedAt: now }
          : { talent: decision.nextTalent };
        await commitWrites(service.token, service.projectId, [
          updateWrite(service.projectId, walletPath, walletUpdate, {
            updateMask: Object.keys(walletUpdate),
            exists: true,
          }),
          updateWrite(service.projectId, purchasePath, purchase, {
            exists: false,
          }),
        ], { transaction });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyCompleted: false,
          nextTalent: decision.nextTalent,
          walletKind: decision.walletKind,
          purchase: {
            id: parsed.requestId,
            itemId: purchase.itemId,
            itemName: purchase.itemName,
            price: purchase.price,
            status: purchase.status,
            createdAt: now.toISOString(),
            schemaVersion: 2,
            departmentId: purchase.departmentId,
            departmentName: purchase.departmentName,
            marketId: purchase.marketId,
          },
        });
      } catch (error) {
        await rollbackTransaction(service.token, service.projectId, transaction)
          .catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "joinCommunity") {
      if (parsed.entryCode) {
        await consumeJoinAttempt(
          request,
          service,
          parsed.churchId,
        );
      }
      const transaction = await beginTransaction(
        service.token,
        service.projectId,
      );
      try {
        const userPath = `users/${uid}`;
        const churchPath = `churches/${parsed.churchId}`;
        const rosterPath = `${churchPath}/roster/${uid}`;
        const [
          transactionUser,
          churchDocument,
          accessDocument,
          existingRoster,
          rosterDocuments,
        ] = await Promise.all([
          getDocument<JoinCommunityUser>(
            service.token,
            service.projectId,
            userPath,
            { transaction },
          ),
          getDocument<JoinCommunityChurch>(
            service.token,
            service.projectId,
            churchPath,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            `${churchPath}/private/access`,
            { transaction },
          ),
          getDocument<Record<string, unknown>>(
            service.token,
            service.projectId,
            rosterPath,
            { transaction },
          ),
          runCollectionGroupQuery<Record<string, unknown>>(
            service.token,
            service.projectId,
            "roster",
            "uid",
            uid,
            { limit: 4, transaction },
          ),
        ]);
        if (!transactionUser) throw new PlatformError("NOT_FOUND");
        if (!churchDocument) {
          throw new PlatformError("NOT_FOUND", {
            message: "참여할 공동체를 찾을 수 없습니다.",
          });
        }

        const credential = await resolveJoinCredential(service, {
          churchId: parsed.churchId,
          entryCode: parsed.entryCode,
          joinTicket: parsed.joinTicket,
          purpose: "joinCommunity",
          uid,
          requestId: parsed.requestId,
          transaction,
        });
        const churchData = {
          ...churchDocument.data,
          churchCodeHash: typeof accessDocument?.data.codeHash === "string"
            ? accessDocument.data.codeHash
            : churchDocument.data.churchCodeHash,
        };
        let decision;
        try {
          decision = validateJoinCommunity({
            uid,
            churchId: parsed.churchId,
            entryCodeHash: credential.entryCodeHash,
            departmentId: parsed.departmentId,
            subgroupId: parsed.subgroupId,
            rosterCount: rosterDocuments.length,
            existingRoster: existingRoster?.data || null,
            user: transactionUser.data,
            church: churchData,
          });
        } catch (error) {
          if (error instanceof JoinCommunityValidationError) {
            throw joinValidationError(error);
          }
          throw error;
        }

        if (decision.status === "alreadyJoined") {
          await rollbackTransaction(
            service.token,
            service.projectId,
            transaction,
          ).catch(() => {});
          return jsonResponse(origin, 200, {
            ok: true,
            action: parsed.action,
            requestId: parsed.requestId,
            alreadyJoined: true,
            primaryOrgId: transactionUser.data.primaryOrgId || null,
            membership: decision.membership,
          });
        }

        const now = new Date();
        const membership = {
          ...decision.membership,
          joinedAt: now,
          updatedAt: now,
        };
        const writes = [
          updateWrite(service.projectId, rosterPath, membership, {
            exists: false,
          }),
        ];
        if (credential.ticketPath && credential.consumeTicket) {
          writes.push(updateWrite(service.projectId, credential.ticketPath, {
            usedAt: now,
            usedBy: uid,
            usedRequestId: parsed.requestId,
          }, {
            updateMask: ["usedAt", "usedBy", "usedRequestId"],
            exists: true,
          }));
        }
        if (decision.shouldAssignPrimary) {
          writes.push(updateWrite(service.projectId, userPath, {
            primaryOrgId: parsed.churchId,
            updatedAt: now,
          }, {
            updateMask: ["primaryOrgId", "updatedAt"],
            exists: true,
          }));
        }
        await commitWrites(service.token, service.projectId, writes, {
          transaction,
        });
        return jsonResponse(origin, 200, {
          ok: true,
          action: parsed.action,
          requestId: parsed.requestId,
          alreadyJoined: false,
          primaryOrgId: decision.shouldAssignPrimary
            ? parsed.churchId
            : (transactionUser.data.primaryOrgId || null),
          membership: {
            ...decision.membership,
            joinedAt: now.toISOString(),
            updatedAt: now.toISOString(),
          },
        });
      } catch (error) {
        await rollbackTransaction(
          service.token,
          service.projectId,
          transaction,
        ).catch(() => {});
        throw error;
      }
    }

    if (parsed.action === "previewReadCompletion") {
      const todayLegacy = getLegacyCalendarDateStringKst();
      const rosterDocuments = await runCollectionGroupQuery(
        service.token,
        service.projectId,
        "roster",
        "uid",
        uid,
        { limit: 4 },
      );
      if (rosterDocuments.length >= 4) {
        throw new PlatformError("CONFLICT", {
          message: "가입 공동체 수를 확인해 주세요.",
        });
      }
      const talentRouting = await loadPreviewTalentRouting(
        service,
        uid,
        userDocument.data,
        rosterDocuments,
      );
      const result = calculateReadCompletion(
        userDocument.data,
        { cycle: parsed.cycle, day: parsed.day },
        todayLegacy,
        talentRouting,
      );
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        calendarDate: todayLegacy,
        result,
      });
    }

    if (parsed.action === "previewQuizSubmission") {
      const todayLegacy = getLegacyCalendarDateStringKst();
      const rosterDocuments = await runCollectionGroupQuery<
        RosterTalentDocument
      >(
        service.token,
        service.projectId,
        "roster",
        "uid",
        uid,
        { limit: 4 },
      );
      if (rosterDocuments.length >= 4) {
        throw new PlatformError("CONFLICT", {
          message: "가입 공동체 수를 확인해 주세요.",
        });
      }
      const talentRouting = await loadPreviewTalentRouting(
        service,
        uid,
        userDocument.data,
        rosterDocuments,
      );
      const questions = quizAnswerIndex.questions as Record<
        string,
        QuizIndexRecord | undefined
      >;
      const result = validateQuizSubmission({
        user: userDocument.data,
        progressKey: parsed.progressKey,
        quizKey: parsed.quizKey,
        selectedIndex: parsed.selectedIndex,
        todayLegacy,
        indexRecord: questions[parsed.quizKey],
        talentRouting,
      });
      return jsonResponse(origin, 200, {
        ok: true,
        action: parsed.action,
        requestId: parsed.requestId,
        calendarDate: todayLegacy,
        result,
      });
    }

    return jsonResponse(origin, 200, {
      ok: true,
      action: parsed.action,
      requestId: parsed.requestId,
      uid,
      role,
      serviceDate: getServiceDateKst(),
    });
  } catch (error) {
    // 요청 본문이나 토큰 같은 민감값은 로그에 남기지 않는다.
    const label = error instanceof PlatformError ? error.code : "INTERNAL";
    console.error(
      "platform-api action",
      JSON.stringify({
        action: observedAction,
        outcome: "failure",
        code: label,
        latencyMs: Math.max(0, Date.now() - startedAt),
      }),
    );
    return platformErrorResponse(origin, error);
  }
});
