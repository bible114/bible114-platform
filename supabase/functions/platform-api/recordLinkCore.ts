import { mergeNtRounds } from "./ntRoundsCore.ts";
import { PlatformError } from "../_shared/errors.ts";
import {
  legacyDateToIso,
  projectCommunityProgressIdentity,
} from "./communityProgressCore.ts";

export type RecordValue = Record<string, unknown>;
export type LinkProvider = "google.com" | "kakao.com";
export type CandidateMatch = "ready" | "none" | "multiple" | "unavailable";

const MAX_TALENT = 1_000_000_000;
const RECENT_DATE_LIMIT = 14;

const conflict = (message: string) =>
  new PlatformError("CONFLICT", { message });

export const isRecord = (value: unknown): value is RecordValue =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const normalizeLinkName = (value: unknown): string =>
  typeof value === "string" ? value.normalize("NFC").replace(/\s+/g, "") : "";

export const isLinkBirthdate = (value: unknown): value is string => {
  const match = typeof value === "string"
    ? /^(\d{4})(\d{2})(\d{2})$/.exec(value)
    : null;
  if (!match) return false;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return Number(match[1]) >= 1900 &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3]);
};

export const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
};

/** 관리자 화면에 새 계정 uid(카카오 번호)를 보이지 않기 위한 문서 번호. */
export const recordLinkId = (uid: string) => sha256Hex(`record-link:${uid}`);

/** 생년월일 원문은 남기지 않고, 승인할 때 다시 맞춰 볼 값만 저장한다. */
export const recordLinkIdentityHash = (
  churchId: string,
  name: unknown,
  birthdate: unknown,
) =>
  sha256Hex(
    JSON.stringify([churchId, normalizeLinkName(name), String(birthdate)]),
  );

export const hasSocialProvider = (user: RecordValue): boolean =>
  [
    user.authProvider,
    ...(Array.isArray(user.authProviders) ? user.authProviders : []),
  ].some((provider) =>
    ["google.com", "kakao.com", "oidc.kakao"].includes(String(provider))
  );

/** 그 계정의 달란트와 소속을 책임지는 교회. 예전 교인 계정과 전환한 개인 계정을 모두 다룬다. */
export const recordHomeChurchId = (user: RecordValue): string | null => {
  const churchId = user.accountType === "personal"
    ? user.primaryOrgId
    : user.churchId;
  return typeof churchId === "string" && churchId ? churchId : null;
};

export const isLinkableLegacyUser = (
  user: RecordValue,
  churchId: string,
): boolean =>
  user.role === "member" && user.isDeleted !== true &&
  recordHomeChurchId(user) === churchId && !hasSocialProvider(user) &&
  !user.recordLinkedAt;

export const matchLegacyCandidates = (
  users: Array<{ uid: string; data: RecordValue }>,
  input: { churchId: string; name: string; sourceUid: string },
): { match: CandidateMatch; legacyUid: string | null } => {
  const sameIdentity = users.filter(({ uid, data }) =>
    uid !== input.sourceUid &&
    normalizeLinkName(data.name) === normalizeLinkName(input.name) &&
    recordHomeChurchId(data) === input.churchId
  );
  const linkable = sameIdentity.filter(({ data }) =>
    isLinkableLegacyUser(data, input.churchId)
  );
  if (linkable.length === 1) {
    return { match: "ready", legacyUid: linkable[0].uid };
  }
  if (linkable.length > 1) return { match: "multiple", legacyUid: null };
  return {
    match: sameIdentity.length > 0 ? "unavailable" : "none",
    legacyUid: null,
  };
};

const count = (value: unknown, field: string, fallback = 0): number => {
  const number = value === undefined || value === null ? fallback : value;
  if (
    typeof number !== "number" || !Number.isSafeInteger(number) || number < 0
  ) {
    throw conflict(
      `기록 상태를 확인할 수 없어 연결하지 않았어요. 플랫폼 운영자에게 알려 주세요. (${field})`,
    );
  }
  return number;
};

export const addTalent = (left: unknown, right: unknown): number => {
  const total = count(left, "talent") + count(right, "talent");
  if (total > MAX_TALENT) {
    throw conflict("달란트 합계가 너무 커서 연결하지 않았어요.");
  }
  return total;
};

const completedRounds = (user: RecordValue): number =>
  Math.max(
    count(user.lifetimeCompletedRounds, "lifetimeCompletedRounds"),
    count(user.yearCompletedRounds, "yearCompletedRounds"),
    count(user.readCount, "readCount", 1) - 1,
    0,
  );

const isoDate = (value: unknown): string => legacyDateToIso(value) ?? "";

const mergeRecentDates = (left: unknown, right: unknown): unknown[] => {
  const byDate = new Map<string, unknown>();
  for (
    const value of [
      ...(Array.isArray(left) ? left : []),
      ...(Array.isArray(right) ? right : []),
    ]
  ) {
    const iso = isoDate(value);
    if (iso && !byDate.has(iso)) byDate.set(iso, value);
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))
    .slice(-RECENT_DATE_LIMIT).map(([, value]) => value);
};

/**
 * 예전 계정을 바탕으로 새 계정 기록을 더한다.
 * - 진도(계획·DAY·회독)는 예전 계정 그대로 둔다.
 * - 점수는 더하고, 완독 누계는 합친다. 달란트는 지갑별로 따로 더한다.
 * - 연속 읽기와 "오늘 읽음"은 더 최근에 읽은 쪽을 따른다. 같은 날 보상이 두 번 나가지 않는다.
 */
export const mergeUserRecords = (
  legacy: RecordValue,
  source: RecordValue | null,
): RecordValue => {
  if (!source) return {};
  const patch: RecordValue = {
    score: count(legacy.score, "score") + count(source.score, "score"),
    maxStreak: Math.max(
      count(legacy.maxStreak, "maxStreak"),
      count(legacy.streak, "streak"),
      count(source.maxStreak, "maxStreak"),
      count(source.streak, "streak"),
    ),
    recentReadDates: mergeRecentDates(
      legacy.recentReadDates,
      source.recentReadDates,
    ),
  };
  if (!Number.isSafeInteger(patch.score)) {
    throw conflict("점수 합계가 너무 커서 연결하지 않았어요.");
  }

  const legacyLast = isoDate(legacy.lastReadDate);
  const sourceLast = isoDate(source.lastReadDate);
  if (sourceLast > legacyLast) {
    patch.lastReadDate = source.lastReadDate;
    patch.streak = count(source.streak, "streak");
  } else if (sourceLast && sourceLast === legacyLast) {
    patch.streak = Math.max(
      count(legacy.streak, "streak"),
      count(source.streak, "streak"),
    );
  }
  for (
    const [dateField, countField] of [
      ["dailyAdvanceDate", "dailyAdvanceCount"],
      ["weeklyReadKey", "weeklyReadCount"],
      ["quizRewardDate", "quizRewardAmount"],
    ]
  ) {
    const left = isoDate(legacy[dateField]);
    const right = isoDate(source[dateField]);
    if (right > left) {
      patch[dateField] = source[dateField];
      patch[countField] = count(source[countField], countField);
    } else if (right && right === left) {
      patch[countField] = Math.max(
        count(legacy[countField], countField),
        count(source[countField], countField),
      );
    }
  }

  const sourceRounds = completedRounds(source);
  if (sourceRounds > 0) {
    patch.lifetimeCompletedRounds = completedRounds(legacy) + sourceRounds;
    const sameYear = Number.isSafeInteger(legacy.readingYear) &&
      legacy.readingYear === source.readingYear;
    Object.assign(patch, mergeNtRounds(legacy, source, sameYear));
    if (sameYear) {
      patch.yearCompletedRounds =
        count(legacy.yearCompletedRounds, "yearCompletedRounds") +
        count(source.yearCompletedRounds, "yearCompletedRounds");
    }
  }
  const achievements = [
    ...(Array.isArray(legacy.achievements) ? legacy.achievements : []),
    ...(Array.isArray(source.achievements) ? source.achievements : []),
  ];
  if (achievements.length > 0) {
    patch.achievements = [...new Set(achievements)];
  }
  if (source.secretShopUnlocked === true) patch.secretShopUnlocked = true;
  return patch;
};

/** 공동체 명부에 비춰 두는 진도 필드. 읽기 완료가 쓰는 항목과 같다. */
export const rosterProgressPatch = (user: RecordValue): RecordValue => ({
  ...projectCommunityProgressIdentity(user),
  ...Object.fromEntries(
    [
      "currentDay",
      "readCount",
      "readingYear",
      "yearCompletedRounds",
      "lifetimeCompletedRounds",
      "ntRounds",
      "ntRoundsYear",
      "ntRoundsYearBase",
      "score",
      "streak",
      "lastReadDate",
      "recentReadDates",
      "weeklyReadKey",
      "weeklyReadCount",
    ].flatMap((field) =>
      user[field] === undefined ? [] : [[field, user[field]]]
    ),
  ),
});

export const maskEmail = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const [local, domain] = value.split("@");
  if (!local || !domain || domain.endsWith("bible.local")) return null;
  return `${local.slice(0, 2)}***@${domain}`;
};

const summaryNumber = (value: unknown, fallback: number) =>
  Number.isSafeInteger(value) ? Number(value) : fallback;
const summaryText = (value: unknown) =>
  typeof value === "string" && value ? value.slice(0, 120) : null;

/** 관리자에게 보여 줄 요약. 생년월일·연락처·묵상은 넣지 않는다. */
export const recordSummary = (user: RecordValue) => ({
  name: summaryText(user.name) ?? "이름 없음",
  departmentName: summaryText(user.departmentName ?? user.communityName),
  subgroupName: summaryText(user.subgroupName),
  currentDay: summaryNumber(user.currentDay, 1),
  readCount: summaryNumber(user.readCount, 1),
  lastReadDate: summaryText(user.lastReadDate),
});
