import { PlatformError } from "../_shared/errors.ts";
import {
  decodeFirestoreFields,
  type FirestoreDocument,
  type FirestoreValue,
  type FirestoreWrite,
} from "../_shared/firestore.ts";
import { parsePlatformApiRequest } from "./core.ts";
import { resolveReadingDate } from "./moveReadingDateCore.ts";
import {
  moveReadingDate,
  type MoveReadingDateInput,
} from "./moveReadingDateService.ts";
import { calculateReadCompletion } from "./readCore.ts";
import type { RestartReadingDependencies } from "./restartReadingService.ts";

const PROJECT_ID = "test-project";
const SERVICE = { token: "service-token", projectId: PROJECT_ID };
const UID = "user-1";
const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174000";
const TODAY = "Tue Jul 14 2026";
const YESTERDAY = "Mon Jul 13 2026";
const NOW = new Date("2026-07-14T12:00:00.000Z");
const DOCUMENT_PREFIX = `projects/${PROJECT_ID}/databases/(default)/documents/`;

type Data = Record<string, unknown>;

const assert = (condition: unknown, message = "assertion failed") => {
  if (!condition) throw new Error(message);
};

const assertEquals = (actual: unknown, expected: unknown, message = "") => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message ? `${message}: ` : ""}expected ${
        JSON.stringify(expected)
      }, got ${JSON.stringify(actual)}`,
    );
  }
};

const clone = <T>(value: T): T => structuredClone(value);
const documentName = (path: string) => `${DOCUMENT_PREFIX}${path}`;
const pathFromName = (name: string): string => {
  assert(name.startsWith(DOCUMENT_PREFIX), `unexpected document name: ${name}`);
  return name.slice(DOCUMENT_PREFIX.length).split("/").map(decodeURIComponent)
    .join("/");
};

const baseUser = (overrides: Data = {}): Data => ({
  uid: UID,
  name: "민감한 이름",
  password: "plain-support-password",
  currentDay: 10,
  readCount: 2,
  readingEpoch: 4,
  score: 120,
  talent: 99,
  streak: 8,
  maxStreak: 12,
  startDate: "Wed Jul 01 2026",
  lastReadDate: TODAY,
  dailyAdvanceDate: TODAY,
  dailyAdvanceCount: 2,
  recentReadDates: [YESTERDAY, TODAY],
  achievements: ["first_read", "streak_7"],
  dayOffset: 17,
  secretShopUnlocked: true,
  quizDate: TODAY,
  quizAttempts: 1,
  quizSolved: true,
  quizSkipped: false,
  quizKey: "quiz-10",
  quizProgress: {
    e4_r2_d10: {
      attempts: 1,
      solved: true,
      skipped: false,
      quizKey: "quiz-10",
      reward: 10,
      updatedDate: TODAY,
    },
  },
  quizRewardDate: TODAY,
  quizRewardAmount: 10,
  memos: { 10: "보존할 묵상" },
  ...overrides,
});

const input = (
  overrides: Partial<MoveReadingDateInput> = {},
): MoveReadingDateInput => ({
  cycle: 2,
  day: 10,
  readingEpoch: 4,
  dateOffset: 0,
  ...overrides,
});

type UpdateWrite = {
  update: { name: string; fields: Record<string, FirestoreValue> };
  updateMask?: { fieldPaths: string[] };
  currentDocument?: { exists?: boolean };
};

const createHarness = (initial: Record<string, Data> = {}) => {
  const state = new Map(
    Object.entries(initial).map(([path, data]) => [path, clone(data)]),
  );
  const queries: Array<{
    collectionId: string;
    field: string;
    value: unknown;
    limit?: number;
    transaction?: string;
  }> = [];
  const commits: Array<{ paths: string[]; transaction?: string }> = [];
  let transactionCount = 0;
  let rollbackCount = 0;
  let applyThenConflictOnce = false;
  let commitConflictsBeforeApply = 0;

  const asDocument = <T>(path: string, data: Data): FirestoreDocument<T> => ({
    name: documentName(path),
    fields: {},
    data: clone(data) as T,
  });

  const begin = () => Promise.resolve(`tx-${++transactionCount}`);
  const read = <T>(
    _token: string,
    _projectId: string,
    path: string,
  ): Promise<FirestoreDocument<T> | null> => {
    const data = state.get(path);
    return Promise.resolve(data ? asDocument<T>(path, data) : null);
  };
  const query = <T>(
    _token: string,
    _projectId: string,
    collectionId: string,
    field: string,
    value: unknown,
    options: { limit?: number; transaction?: string } = {},
  ): Promise<FirestoreDocument<T>[]> => {
    queries.push({ collectionId, field, value, ...options });
    return Promise.resolve(
      Array.from(state.entries()).flatMap(([path, data]) => {
        const isRoster = /(?:^|\/)roster\/[^/]+$/.test(path);
        return isRoster && data[field] === value
          ? [asDocument<T>(path, data)]
          : [];
      }).slice(0, options.limit ?? 100),
    );
  };
  const rollback = () => {
    rollbackCount += 1;
    return Promise.resolve();
  };
  const commit = (
    _token: string,
    _projectId: string,
    writes: FirestoreWrite[],
    options: { transaction?: string } = {},
  ) => {
    if (commitConflictsBeforeApply > 0) {
      commitConflictsBeforeApply -= 1;
      throw new PlatformError("FIRESTORE_WRITE_FAILED", {
        details: { status: 409 },
      });
    }
    const next = new Map(
      Array.from(state.entries()).map(([path, data]) => [path, clone(data)]),
    );
    const paths: string[] = [];
    for (const rawWrite of writes) {
      const write = rawWrite as UpdateWrite;
      assert(write.update, "only update writes are expected");
      const path = pathFromName(write.update.name);
      paths.push(path);
      const exists = next.has(path);
      if (write.currentDocument?.exists === true && !exists) {
        throw new PlatformError("FIRESTORE_WRITE_FAILED", {
          details: { status: 409 },
        });
      }
      if (write.currentDocument?.exists === false && exists) {
        throw new PlatformError("FIRESTORE_WRITE_FAILED", {
          details: { status: 409 },
        });
      }
      const decoded = decodeFirestoreFields(write.update.fields);
      if (!write.updateMask) {
        next.set(path, decoded);
        continue;
      }
      const merged = { ...(next.get(path) || {}) };
      for (const fieldPath of write.updateMask.fieldPaths) {
        merged[fieldPath] = decoded[fieldPath];
      }
      next.set(path, merged);
    }
    commits.push({ paths, transaction: options.transaction });
    state.clear();
    next.forEach((data, path) => state.set(path, data));
    if (applyThenConflictOnce) {
      applyThenConflictOnce = false;
      throw new PlatformError("FIRESTORE_WRITE_FAILED", {
        details: { status: 409 },
      });
    }
    return Promise.resolve({});
  };

  const dependencies = {
    beginTransaction: begin,
    commitWrites: commit,
    getDocument: read,
    rollbackTransaction: rollback,
    runCollectionGroupQuery: query,
    now: () => new Date(NOW),
    getTodayLegacy: () => TODAY,
  } as unknown as Partial<RestartReadingDependencies>;

  return {
    state,
    queries,
    commits,
    dependencies,
    get transactionCount() {
      return transactionCount;
    },
    get rollbackCount() {
      return rollbackCount;
    },
    conflictAfterAppliedCommit() {
      applyThenConflictOnce = true;
    },
    conflictBeforeCommit(count: number) {
      commitConflictsBeforeApply = count;
    },
  };
};

const move = (
  harness: ReturnType<typeof createHarness>,
  request = input(),
) =>
  moveReadingDate(
    SERVICE,
    { uid: UID, anonymous: false },
    request,
    harness.dependencies,
  );
const rosterPath = `churches/org-a/roster/${UID}`;
const setup = (overrides: Data = {}) =>
  createHarness({
    [`users/${UID}`]: baseUser({ dayOffset: 0, ...overrides }),
    [rosterPath]: {
      uid: UID,
      currentDay: 10,
      readCount: 2,
      score: 120,
      talent: 7,
      streak: 8,
      lastReadDate: TODAY,
    },
  });

Deno.test("독 중간에 1월 1일로 옮기면 Day 1이 되고 점수·독수·읽은 날짜는 남는다", async () => {
  const harness = setup({ currentDay: 325 });
  const before = clone(harness.state.get(`users/${UID}`)!);
  const response = await move(harness, input({ day: 325 }));
  assertEquals(response, {
    status: "moved",
    position: { cycle: 2, day: 1, readingEpoch: 5 },
    dayOffset: 0,
  });
  const user = harness.state.get(`users/${UID}`)!;
  assertEquals([user.currentDay, user.dayOffset], [1, 0]);
  for (
    const key of [
      "readCount",
      "score",
      "talent",
      "streak",
      "lastReadDate",
      "dailyAdvanceDate",
      "dailyAdvanceCount",
      "achievements",
      "memos",
      "quizProgress",
      "quizRewardDate",
      "quizRewardAmount",
    ]
  ) assertEquals(user[key], before[key], key);
  const roster = harness.state.get(rosterPath)!;
  assertEquals(
    [roster.currentDay, roster.readCount, roster.score, roster.talent],
    [1, 2, 120, 7],
  );
  assertEquals(harness.commits.length, 1);
});

Deno.test("Day 1에서는 시작 날짜만 정한다", async () => {
  const harness = setup({ currentDay: 1 });
  const response = await move(harness, input({ day: 1, dateOffset: 189 }));
  assertEquals(response.position, { cycle: 2, day: 1, readingEpoch: 4 });
  const user = harness.state.get(`users/${UID}`)!;
  assertEquals([user.dayOffset, user.quizSolved], [189, true]);
});

Deno.test("다른 화면에서 진행이 바뀌었으면 쓰지 않는다", async () => {
  const harness = setup();
  const response = await move(harness, input({ day: 9 }));
  assertEquals(response.status, "positionMismatch");
  assertEquals(harness.commits.length, 0);
});

Deno.test("충돌은 다시 시도하고, 익명·탈퇴 회원은 막는다", async () => {
  const harness = setup();
  harness.conflictBeforeCommit(1);
  assertEquals((await move(harness)).status, "moved");
  let blocked = 0;
  await move(setup({ isDeleted: true })).catch(() => blocked += 1);
  await moveReadingDate(
    SERVICE,
    { uid: UID, anonymous: true },
    input(),
    setup().dependencies,
  ).catch(() => blocked += 1);
  assertEquals(blocked, 2);
});

Deno.test("옮긴 뒤 계시록 끝(12/31)을 읽으면 독수가 오른다", () => {
  const moved = resolveReadingDate(325, 0, 0);
  const user = { ...baseUser(), ...moved, currentDay: 365, readCount: 5 };
  const result = calculateReadCompletion(user, { cycle: 5, day: 365 }, TODAY);
  assert(result.status === "ready" && result.summary.completedRound);
  assertEquals((365 + moved.dayOffset - 1) % 365, 364);
});

Deno.test("60일 계획도 60일 안에서 옮긴다", async () => {
  const harness = setup({ currentDay: 20, planId: "readable_revised" });
  const response = await move(harness, input({ day: 20, dateOffset: 29 }));
  assertEquals(response.position.day, 30);
});

Deno.test("요청은 위치와 날짜만 정확히 받는다", () => {
  const base = {
    action: "moveReadingDate",
    requestId: REQUEST_ID,
    cycle: 2,
    day: 10,
    readingEpoch: 4,
    dateOffset: 364,
  };
  const parsed = parsePlatformApiRequest(base);
  assert(parsed.action === "moveReadingDate" && parsed.dateOffset === 364);
  for (
    const bad of [
      { dateOffset: 365 },
      { dateOffset: -1 },
      { dateOffset: undefined },
      { dateOffset: "3" },
      { currentDay: 365 },
      { readingEpoch: undefined },
    ]
  ) {
    let failed = false;
    try {
      parsePlatformApiRequest({ ...base, ...bad });
    } catch {
      failed = true;
    }
    assert(failed, JSON.stringify(bad));
  }
});
