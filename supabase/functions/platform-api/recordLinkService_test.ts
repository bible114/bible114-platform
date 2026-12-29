import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { PlatformError } from "../_shared/errors.ts";
import {
  beginTransaction,
  commitWrites,
  decodeFirestoreFields,
  encodeFirestoreFields,
  type FirestoreDocument,
  type FirestoreValue,
  type FirestoreWrite,
  getDocument,
  listCollectionDocuments,
  rollbackTransaction,
  runCollectionGroupQuery,
  runCollectionQuery,
  runRootCollectionQuery,
} from "../_shared/firestore.ts";
import {
  decideRecordLink,
  getRecordLinkStatus,
  listRecordLinks,
  openLinkedRecord,
  type RecordLinkDependencies,
  type RecordLinkIdentity,
  requestRecordLink,
  undoRecordLink,
} from "./recordLinkService.ts";
import {
  isLinkBirthdate,
  matchLegacyCandidates,
  mergeUserRecords,
  recordLinkId,
} from "./recordLinkCore.ts";
import { parsePlatformApiRequest } from "./core.ts";
import { setMemberActiveState } from "./memberLifecycleService.ts";

// 같은 시나리오를 메모리 저장소와 실제 Firestore 에뮬레이터에서 모두 돌린다.
// FIRESTORE_EMULATOR_HOST가 없으면 메모리 저장소만 쓴다.
const EMULATOR = Deno.permissions.querySync({
    name: "env",
    variable: "FIRESTORE_EMULATOR_HOST",
  }).state === "granted"
  ? Deno.env.get("FIRESTORE_EMULATOR_HOST") || ""
  : "";
const PROJECT = "demo-record-link";
const SERVICE = { token: "owner", projectId: PROJECT };
const PREFIX = `projects/${PROJECT}/databases/(default)/documents/`;
type Data = Record<string, unknown>;
type Fields = Record<string, FirestoreValue>;

let clock = new Date("2026-12-29T03:00:00.000Z");
const SOURCE = "google-new";
const LEGACY = "legacy-1";
const google = (uid = SOURCE): RecordLinkIdentity => ({
  uid,
  anonymous: false,
  signInProvider: "google.com",
  claims: { name: "새 이름", email: "someone@example.com" },
});
const password = (uid: string): RecordLinkIdentity => ({
  uid,
  anonymous: false,
  signInProvider: "password",
  claims: {},
});

const legacyUser = (overrides: Data = {}): Data => ({
  name: "홍길동",
  birthdate: "19700102",
  password: null,
  role: "member",
  churchId: "c1",
  churchName: "가나교회",
  departmentId: "d1",
  departmentName: "장년부",
  isDeleted: false,
  currentDay: 200,
  readCount: 3,
  planId: "1year_revised",
  score: 1000,
  talent: 500,
  talentMigrated: true,
  streak: 20,
  maxStreak: 90,
  lastReadDate: "Mon Jul 20 2026",
  recentReadDates: ["Sun Jul 19 2026", "Mon Jul 20 2026"],
  achievements: ["first_read", "day_100"],
  platformStatsReaderCounted: true,
  extraMemberships: [],
  ...overrides,
});
const sourceUser = (overrides: Data = {}): Data => ({
  uid: SOURCE,
  name: "길동",
  birthdate: "19700102",
  role: "member",
  accountType: "personal",
  churchId: null,
  primaryOrgId: "c1",
  authProvider: "google.com",
  authProviders: ["google.com"],
  isDeleted: false,
  currentDay: 40,
  readCount: 1,
  planId: "1year_revised",
  score: 120,
  talent: 0,
  talentMigrated: true,
  streak: 12,
  lastReadDate: "Mon Dec 28 2026",
  recentReadDates: ["Mon Dec 28 2026"],
  dailyAdvanceDate: "Mon Dec 28 2026",
  dailyAdvanceCount: 1,
  achievements: ["first_read", "streak_7"],
  platformStatsReaderCounted: true,
  ...overrides,
});
const baseSeed = (): Record<string, Data> => ({
  "churches/c1": { name: "가나교회", isDeleted: false },
  "churches/c2": { name: "다라교회", isDeleted: false },
  "churches/unaffiliated_v1": { name: "성경 읽는 사람들", isVirtual: true },
  "settings/platformStats": { total_readers: 10, total_churches: 2 },
  "users/admin1": {
    name: "가관리",
    role: "churchAdmin",
    churchId: "c1",
    isDeleted: false,
  },
  "users/admin2": {
    name: "다관리",
    role: "churchAdmin",
    churchId: "c2",
    isDeleted: false,
  },
  "users/platform": { name: "운영자", role: "superAdmin", isDeleted: false },
  "users/plain": legacyUser({ name: "일반인", birthdate: "19800101" }),
  [`users/${LEGACY}`]: legacyUser(),
  [`users/${LEGACY}/history/old`]: {
    date: "Mon Jul 20 2026",
    day: 199,
    ts: new Date("2026-07-20T00:00:00Z"),
  },
  [`users/${LEGACY}/memoBuckets/2026_07_3`]: {
    schemaVersion: 2,
    entries: {
      "3_198_a": {
        texts: ["예전 묵상"],
        date: "2026-07-20T00:00:00.000Z",
        round: 3,
        day: 198,
      },
    },
  },
  [`users/${LEGACY}/calendarYears/2026`]: {
    dates: ["2026-07-20"],
    backfilledAt: new Date("2026-07-21T00:00:00Z"),
  },
  [`users/${SOURCE}`]: sourceUser(),
  [`users/${SOURCE}/history/new`]: {
    uid: SOURCE,
    date: "Mon Dec 28 2026",
    day: 39,
    ts: new Date("2026-12-28T00:00:00Z"),
  },
  [`users/${SOURCE}/memoBuckets/2026_12_4`]: {
    schemaVersion: 2,
    entries: {
      "1_38_b": {
        texts: ["새 묵상"],
        date: "2026-12-28T00:00:00.000Z",
        round: 1,
        day: 38,
      },
    },
  },
  [`churches/c1/roster/${SOURCE}`]: {
    uid: SOURCE,
    name: "길동",
    talent: 70,
    currentDay: 40,
    readCount: 1,
    extraMemberships: [],
  },
});

const contention = () =>
  new PlatformError("FIRESTORE_WRITE_FAILED", { details: { status: 409 } });

const memoryStore = () => {
  const store = new Map<string, { fields: Fields; version: number }>();
  const reads = new Map<string, Map<string, number>>();
  let version = 1;
  let transactions = 0;
  const toDocument = <T>(path: string): FirestoreDocument<T> | null => {
    const found = store.get(path);
    return found
      ? {
        name: PREFIX + path,
        fields: structuredClone(found.fields),
        data: decodeFirestoreFields(found.fields) as T,
      }
      : null;
  };
  const track = (transaction: string | undefined, path: string) => {
    if (transaction) {
      reads.get(transaction)?.set(path, store.get(path)?.version ?? 0);
    }
  };
  const query = <T>(
    match: (path: string) => boolean,
    transaction?: string,
  ) =>
    [...store.keys()].filter(match).sort().map((path) => {
      track(transaction, path);
      return toDocument<T>(path)!;
    });
  return {
    seed: async (documents: Record<string, Data>) => {
      for (const [path, data] of Object.entries(documents)) {
        store.set(path, {
          fields: encodeFirestoreFields(data),
          version: version++,
        });
      }
    },
    dump: async () =>
      Object.fromEntries(
        [...store].map(([path, { fields }]) => [path, fields]),
      ),
    dependencies: {
      beginTransaction: async () => {
        const id = `tx-${++transactions}`;
        reads.set(id, new Map());
        return id;
      },
      rollbackTransaction: async () => {},
      getDocument: async <T>(
        _t: string,
        _p: string,
        path: string,
        options: { transaction?: string } = {},
      ) => {
        track(options.transaction, path);
        return toDocument<T>(path);
      },
      listCollectionDocuments: async <T>(
        _t: string,
        _p: string,
        collection: string,
        options: { transaction?: string } = {},
      ) =>
        query<T>(
          (path) =>
            path.startsWith(`${collection}/`) &&
            path.split("/").length === collection.split("/").length + 1,
          options.transaction,
        ),
      runRootCollectionQuery: async <T>(
        _t: string,
        _p: string,
        collection: string,
        field: string,
        value: unknown,
        options: { transaction?: string } = {},
      ) =>
        query<T>(
          (path) =>
            path.split("/").length === 2 &&
            path.startsWith(`${collection}/`) &&
            decodeFirestoreFields(store.get(path)!.fields)[field] === value,
          options.transaction,
        ),
      runCollectionQuery: async <T>(
        _t: string,
        _p: string,
        parent: string,
        collection: string,
        field: string,
        value: unknown,
        options: { transaction?: string } = {},
      ) =>
        query<T>(
          (path) =>
            path.startsWith(`${parent}/${collection}/`) &&
            decodeFirestoreFields(store.get(path)!.fields)[field] === value,
          options.transaction,
        ),
      runCollectionGroupQuery: async <T>(
        _t: string,
        _p: string,
        collection: string,
        field: string,
        value: unknown,
        options: { transaction?: string } = {},
      ) =>
        query<T>(
          (path) =>
            path.split("/").at(-2) === collection &&
            decodeFirestoreFields(store.get(path)!.fields)[field] === value,
          options.transaction,
        ),
      commitWrites: async (
        _t: string,
        _p: string,
        writes: FirestoreWrite[],
        options: { transaction?: string } = {},
      ) => {
        for (const [path, seen] of reads.get(options.transaction || "") ?? []) {
          if ((store.get(path)?.version ?? 0) !== seen) throw contention();
        }
        const next = new Map(store);
        for (const raw of writes) {
          const write = raw as {
            delete?: string;
            update?: { name: string; fields: Fields };
            updateMask?: { fieldPaths: string[] };
            currentDocument?: { exists?: boolean };
          };
          const path = (write.delete ?? write.update!.name).slice(
            PREFIX.length,
          );
          const exists = write.currentDocument?.exists;
          if (exists !== undefined && exists !== next.has(path)) {
            throw contention();
          }
          if (write.delete) {
            next.delete(path);
            continue;
          }
          const fields = write.updateMask
            ? { ...(next.get(path)?.fields ?? {}) }
            : { ...write.update!.fields };
          for (const field of write.updateMask?.fieldPaths ?? []) {
            if (write.update!.fields[field]) {
              fields[field] = write.update!.fields[field];
            } else delete fields[field];
          }
          next.set(path, { fields, version: version++ });
        }
        store.clear();
        for (const [path, value] of next) store.set(path, value);
        return {};
      },
    },
  };
};

const emulatorStore = () => {
  const base = `http://${EMULATOR}`;
  // 에뮬레이터 밖으로 나가는 요청은 막는다. 운영 서버에는 절대 닿지 않는다.
  const fetcher =
    (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.host !== "firestore.googleapis.com") {
        throw new Error(`blocked: ${url.host}`);
      }
      const transaction = url.searchParams.get("transaction");
      if (!transaction) {
        return await fetch(`${base}${url.pathname}${url.search}`, init);
      }
      // 에뮬레이터는 GET 주소의 transaction을 처리하지 못한다. 같은 뜻의 POST로 바꿔 보낸다.
      const segments = decodeURIComponent(url.pathname)
        .split("/documents/")[1].split("/");
      const post = async (path: string, body: Data) => {
        const response = await fetch(
          `${base}/v1/${PREFIX.slice(0, -1)}${path}`,
          {
            method: "POST",
            headers: init?.headers,
            body: JSON.stringify({ ...body, transaction }),
          },
        );
        return { response, rows: await response.json() };
      };
      if (segments.length % 2 === 0) {
        const { response, rows } = await post(":batchGet", {
          documents: [PREFIX + segments.join("/")],
        });
        if (!response.ok) {
          return Response.json(rows, { status: response.status });
        }
        const found = rows.find((row: Data) => row.found)?.found;
        return Response.json(found ?? {}, { status: found ? 200 : 404 });
      }
      const parent = segments.slice(0, -1).map(encodeURIComponent).join("/");
      const { response, rows } = await post(
        `${parent ? `/${parent}` : ""}:runQuery`,
        { structuredQuery: { from: [{ collectionId: segments.at(-1) }] } },
      );
      if (!response.ok) return Response.json(rows, { status: response.status });
      return Response.json({
        documents: rows.flatMap((row: Data) =>
          row.document ? [row.document] : []
        ),
      });
    }) as typeof fetch;
  // deno-lint-ignore no-explicit-any
  const bind = (fn: any, optionIndex: number) => (...args: any[]) => {
    args[optionIndex] = { ...(args[optionIndex] ?? {}), fetcher };
    return fn(...args);
  };
  return {
    seed: async (documents: Record<string, Data>) => {
      await fetch(
        `${base}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
        { method: "DELETE" },
      ).then((response) => response.body?.cancel());
      await commitWrites(
        "owner",
        PROJECT,
        Object.entries(documents).map(([path, data]) => ({
          update: { name: PREFIX + path, fields: encodeFirestoreFields(data) },
        })),
        { fetcher },
      );
    },
    dump: async () => {
      const all: Record<string, Fields> = {};
      const walk = async (parent: string): Promise<void> => {
        const response = await fetcher(
          `https://firestore.googleapis.com/v1/${PREFIX.slice(0, -1)}${
            parent ? `/${parent}` : ""
          }:listCollectionIds`,
          {
            method: "POST",
            headers: { Authorization: "Bearer owner" },
            body: "{}",
          },
        );
        const { collectionIds = [] } = await response.json();
        for (const id of collectionIds) {
          const collection = parent ? `${parent}/${id}` : id;
          const list = await fetcher(
            `https://firestore.googleapis.com/v1/${PREFIX}${collection}?pageSize=300&showMissing=true`,
            { headers: { Authorization: "Bearer owner" } },
          );
          const { documents = [] } = await list.json();
          for (const document of documents) {
            const path = document.name.slice(PREFIX.length);
            if (document.createTime) all[path] = document.fields ?? {};
            await walk(path);
          }
        }
      };
      await walk("");
      return all;
    },
    dependencies: {
      beginTransaction: bind(beginTransaction, 2),
      rollbackTransaction: (t: string, p: string, tx: string) =>
        rollbackTransaction(t, p, tx, fetcher),
      getDocument: bind(getDocument, 3),
      listCollectionDocuments: bind(listCollectionDocuments, 3),
      runRootCollectionQuery: bind(runRootCollectionQuery, 5),
      runCollectionQuery: bind(runCollectionQuery, 6),
      runCollectionGroupQuery: bind(runCollectionGroupQuery, 5),
      commitWrites: bind(commitWrites, 3),
    },
  };
};

const setup = async (
  overrides: Record<string, Data | null> = {},
  makeStore: () => ReturnType<typeof memoryStore>,
) => {
  clock = new Date("2026-12-29T03:00:00.000Z");
  const store = makeStore();
  const documents = Object.fromEntries(
    Object.entries({ ...baseSeed(), ...overrides }).filter(([, data]) => data),
  ) as Record<string, Data>;
  await store.seed(documents);
  const revoked: string[] = [];
  const auth: Record<string, { disabled: boolean; providers: string[] }> = {};
  const dependencies = {
    ...store.dependencies,
    now: () => new Date(clock),
    createFirebaseCustomToken: async (uid: string, claims: Data) =>
      JSON.stringify({ uid, claims }),
    lookupAuthProviders: async (_service: unknown, uid: string) =>
      auth[uid] ?? { disabled: false, providers: ["password"] },
    revokeAuthSessions: async (_service: unknown, uid: string) => {
      revoked.push(uid);
    },
  } as unknown as RecordLinkDependencies;
  let sequence = 0;
  const id = () =>
    `123e4567-e89b-42d3-a456-${String(++sequence).padStart(12, "0")}`;
  const read = async (path: string) => {
    const fields = (await store.dump())[path];
    return fields ? decodeFirestoreFields(fields) as Data : null;
  };
  return {
    store,
    dependencies,
    revoked,
    auth,
    read,
    ask: (input: Data = {}, identity = google()) =>
      requestRecordLink(SERVICE, identity, {
        requestId: id(),
        churchId: "c1",
        name: "홍길동",
        birthdate: "19700102",
        ...input,
      }, dependencies),
    list: (uid = "admin1", churchId = "c1") =>
      listRecordLinks(SERVICE, password(uid), { churchId }, dependencies),
    decide: async (
      uid = "admin1",
      input: Data = {},
      deps: Partial<RecordLinkDependencies> = {},
    ) =>
      decideRecordLink(SERVICE, password(uid), {
        linkId: await recordLinkId(SOURCE),
        revision: 1,
        decision: "approve",
        confirmed: true,
        ...input,
      }, { ...dependencies, ...deps }),
    undo: async (
      uid = "admin1",
      deps: Partial<RecordLinkDependencies> = {},
    ) =>
      undoRecordLink(SERVICE, password(uid), {
        linkId: await recordLinkId(SOURCE),
        revision: 1,
        confirmed: true,
      }, { ...dependencies, ...deps }),
  };
};
type Setup = Awaited<ReturnType<typeof setup>>;

const rejectsWith = async (run: () => Promise<unknown>, code: string) => {
  const error = await assertRejects(run, PlatformError);
  assertEquals(error.code, code);
  return error;
};
const unchanged = async (context: Setup, run: () => Promise<unknown>) => {
  const before = await context.store.dump();
  await run();
  assertEquals(await context.store.dump(), before);
};

const scenarios: Record<
  string,
  (
    make: (overrides?: Record<string, Data | null>) => Promise<Setup>,
  ) => Promise<void>
> = {
  "정상 연결: 예전 진도를 지키고 새 계정 기록을 한 번 더한다": async (make) => {
    const context = await make();
    assertEquals((await context.ask()).status, "pending");
    const { links } = await context.list();
    assertEquals(links.length, 1);
    assertEquals(links[0].match, "ready");
    assertEquals(links[0].legacy?.currentDay, 200);
    assertEquals(links[0].accountEmail, "so***@example.com");
    const listed = JSON.stringify(links);
    for (
      const secret of [
        "19700102",
        "묵상",
        SOURCE,
        LEGACY,
        "someone@example.com",
      ]
    ) {
      assert(!listed.includes(secret), `관리자 목록에 보이면 안 됨: ${secret}`);
    }

    assertEquals(await context.decide(), {
      status: "linked",
      alreadyCompleted: false,
    });
    const legacy = (await context.read(`users/${LEGACY}`))!;
    assertEquals(
      [legacy.currentDay, legacy.readCount, legacy.planId, legacy.churchId],
      [200, 3, "1year_revised", "c1"],
    );
    assertEquals(
      [legacy.score, legacy.talent, legacy.streak, legacy.maxStreak],
      [1120, 570, 12, 90],
    );
    assertEquals(legacy.lastReadDate, "Mon Dec 28 2026");
    assertEquals(legacy.recentReadDates, [
      "Sun Jul 19 2026",
      "Mon Jul 20 2026",
      "Mon Dec 28 2026",
    ]);
    assertEquals(legacy.achievements, ["first_read", "day_100", "streak_7"]);
    assertEquals(legacy.authProviders, ["google.com"]);
    assertEquals(
      (await context.read(`users/${LEGACY}/history/linked_new`))?.uid,
      LEGACY,
    );
    assert(await context.read(`users/${LEGACY}/memoBuckets/linked_2026_12_4`));
    assert(await context.read(`users/${LEGACY}/memoBuckets/2026_07_3`));
    assertEquals(
      (await context.read(`users/${LEGACY}/calendarYears/2026`))?.backfilledAt,
      null,
    );

    const source = (await context.read(`users/${SOURCE}`))!;
    assertEquals([source.isDeleted, source.recordLinkedAway], [true, true]);
    assertEquals([source.score, source.currentDay], [120, 40]);
    assert(await context.read(`users/${SOURCE}/history/new`));
    assert(await context.read(`users/${SOURCE}/memoBuckets/2026_12_4`));
    assertEquals(
      (await context.read(`churches/c1/roster/${SOURCE}`))?.talent,
      70,
    );
    assertEquals(
      (await context.read("settings/platformStats"))?.total_readers,
      9,
    );
    const link = (await context.read(
      `recordLinks/${await recordLinkId(SOURCE)}`,
    ))!;
    assertEquals(
      [link.decidedBy, link.decidedByName, Date.parse(String(link.decidedAt))],
      ["admin1", "가관리", Date.parse("2026-12-29T03:00:00Z")],
    );
    assert(!JSON.stringify(link).includes("19700102"));

    const opened = JSON.parse(
      (await openLinkedRecord(SERVICE, google(), context.dependencies))
        .customToken,
    );
    assertEquals(opened.uid, LEGACY);
    await rejectsWith(
      () => openLinkedRecord(SERVICE, google("other"), context.dependencies),
      "NOT_FOUND",
    );
  },

  "두 번 눌러도, 동시에 눌러도 달란트와 점수는 한 번만 더한다": async (
    make,
  ) => {
    const context = await make();
    await context.ask();
    const results = await Promise.allSettled([
      context.decide(),
      context.decide("platform"),
    ]);
    assert(results.some(({ status }) => status === "fulfilled"));
    assertEquals(await context.decide(), {
      status: "linked",
      alreadyCompleted: true,
    });
    const legacy = (await context.read(`users/${LEGACY}`))!;
    assertEquals([legacy.score, legacy.talent], [1120, 570]);
    assertEquals(
      (await context.read("settings/platformStats"))?.total_readers,
      9,
    );
  },

  "다른 교회 관리자, 일반 성도, 요청한 본인은 보거나 승인할 수 없다": async (
    make,
  ) => {
    const context = await make();
    await context.ask();
    await unchanged(context, async () => {
      for (const uid of ["admin2", "plain", SOURCE, LEGACY, "nobody"]) {
        await rejectsWith(() => context.list(uid), "FORBIDDEN");
        await rejectsWith(() => context.decide(uid), "FORBIDDEN");
        await rejectsWith(
          () => context.decide(uid, { decision: "reject" }),
          "FORBIDDEN",
        );
        await rejectsWith(() => context.undo(uid), "FORBIDDEN");
      }
      // 없는 요청도 같은 오류라 요청이 있는지 짐작할 수 없다.
      await rejectsWith(
        () => context.decide("admin2", { linkId: "0".repeat(64) }),
        "FORBIDDEN",
      );
      await rejectsWith(
        () => context.decide("admin1", { confirmed: false }),
        "BAD_REQUEST",
      );
    });
    assertEquals((await context.decide("platform")).status, "linked");
  },

  "요청 없이는 연결할 수 없고, 바뀐 요청은 다시 확인해야 한다": async (
    make,
  ) => {
    const context = await make();
    await rejectsWith(() => context.decide(), "FORBIDDEN");
    await context.ask();
    await context.ask({ name: "다른이" });
    await rejectsWith(() => context.decide(), "CONFLICT");
    await rejectsWith(
      () => context.decide("admin1", { revision: 2 }),
      "CONFLICT",
    );
  },

  "맞지 않는 정보, 동명이인, 대상이 아닌 계정은 같은 답을 받고 연결되지 않는다":
    async (make) => {
      const cases: Array<
        [string, Record<string, Data | null>, Data, string]
      > = [
        ["이름이 다름", {}, { name: "홍길순" }, "none"],
        ["생년월일이 다름", {}, { birthdate: "19700103" }, "none"],
        ["다른 교회를 고름", {}, { churchId: "c2" }, "none"],
        ["동명이인", { "users/legacy-2": legacyUser() }, {}, "multiple"],
        [
          "교회 관리자 계정",
          { [`users/${LEGACY}`]: legacyUser({ role: "churchAdmin" }) },
          {},
          "unavailable",
        ],
        [
          "이미 카카오 연결",
          { [`users/${LEGACY}`]: legacyUser({ authProviders: ["kakao.com"] }) },
          {},
          "unavailable",
        ],
        [
          "탈퇴 계정",
          { [`users/${LEGACY}`]: legacyUser({ isDeleted: true }) },
          {},
          "unavailable",
        ],
      ];
      for (const [label, overrides, input, match] of cases) {
        const context = await make(overrides);
        const answer = await context.ask(input);
        assertEquals(answer.status, "pending", label);
        assertEquals(Object.keys(answer).sort(), [
          "churchName",
          "requestedAt",
          "status",
        ]);
        const churchId = String(input.churchId ?? "c1");
        const admin = churchId === "c2" ? "admin2" : "admin1";
        const { links } = await context.list(admin, churchId);
        assertEquals([links[0].match, links[0].legacy], [match, null], label);
        await unchanged(
          context,
          () => rejectsWith(() => context.decide(admin), "CONFLICT"),
        );
        assertEquals(
          (await context.decide(admin, { decision: "reject" })).status,
          "rejected",
        );
        assertEquals(
          (await getRecordLinkStatus(SERVICE, google(), context.dependencies))
            .status,
          "rejected",
        );
        await rejectsWith(
          () => openLinkedRecord(SERVICE, google(), context.dependencies),
          "NOT_FOUND",
        );
      }
    },

  "요청 뒤에 상태가 바뀌면 승인 때 다시 걸러 낸다": async (make) => {
    const changes: Array<[string, (context: Setup) => Promise<unknown>]> = [
      [
        "구글이 이미 연결됨",
        async (context) => {
          context.auth[LEGACY] = {
            disabled: false,
            providers: ["password", "google.com"],
          };
        },
      ],
      [
        "로그인 계정이 막힘",
        async (context) => {
          context.auth[LEGACY] = { disabled: true, providers: ["password"] };
        },
      ],
      [
        "카카오가 이미 연결됨",
        (context) =>
          commitSeed(context, { "kakaoLinks/kakao:1": { uid: LEGACY } }),
      ],
      [
        "동명이인이 생김",
        (context) => commitSeed(context, { "users/legacy-2": legacyUser() }),
      ],
      [
        "예전 계정의 교회가 바뀜",
        (context) =>
          commitSeed(context, {
            [`users/${LEGACY}`]: legacyUser({ churchId: "c2" }),
          }),
      ],
      [
        "예전 계정의 생년월일이 바뀜",
        (context) =>
          commitSeed(context, {
            [`users/${LEGACY}`]: legacyUser({ birthdate: "19700109" }),
          }),
      ],
      [
        "아직 받지 않은 상품",
        (context) =>
          commitSeed(context, {
            "churches/c1/talentPurchases/p1": {
              uid: SOURCE,
              status: "pending",
            },
          }),
      ],
    ];
    for (const [label, change] of changes) {
      const context = await make();
      await context.ask();
      await change(context);
      await unchanged(context, async () => {
        const error = await assertRejects(
          () => context.decide(),
          PlatformError,
        );
        assertEquals(error.code, "CONFLICT", label);
      });
    }
  },

  "저장하다 실패하면 아무것도 바뀌지 않고 다시 할 수 있다": async (make) => {
    const context = await make();
    await context.ask();
    await unchanged(context, () =>
      rejectsWith(
        () =>
          context.decide("admin1", {}, {
            commitWrites: () =>
              Promise.reject(
                new PlatformError("FIRESTORE_WRITE_FAILED", {
                  details: { status: 503 },
                }),
              ),
          }),
        "FIRESTORE_WRITE_FAILED",
      ));
    // 여러 쓰기 가운데 하나만 조건에 어긋나도 전체가 취소된다.
    await unchanged(context, async () => {
      await assertRejects(() =>
        context.decide("admin1", {}, {
          commitWrites: ((t, p, writes, options) =>
            context.dependencies.commitWrites(t, p, [
              ...writes,
              {
                update: { name: `${PREFIX}users/absent`, fields: {} },
                currentDocument: { exists: true },
              },
            ], options)) as RecordLinkDependencies["commitWrites"],
        })
      );
    });
    assertEquals((await context.decide()).alreadyCompleted, false);
    assertEquals((await context.read(`users/${LEGACY}`))?.talent, 570);
  },

  "되돌리면 두 계정이 연결 전과 같아지고, 그사이 쓴 묵상은 따로 보관한다":
    async (
      make,
    ) => {
      const context = await make({
        [`users/${LEGACY}`]: legacyUser({
          joinedAt: new Date("2026-01-01T00:00:00Z"),
          rate: 0.5,
        }),
      });
      await context.ask();
      const before = await context.store.dump();
      await context.decide();
      // 연결된 동안 예전 계정으로 읽고 묵상을 썼다.
      clock = new Date("2026-12-30T03:00:00.000Z");
      const bucket = (await context.read(
        `users/${LEGACY}/memoBuckets/2026_07_3`,
      ))!;
      await commitSeed(context, {
        [`users/${LEGACY}/history/after`]: {
          date: "Wed Dec 30 2026",
          ts: new Date("2026-12-30T01:00:00Z"),
        },
        [`users/${LEGACY}/memoBuckets/2026_12_5`]: {
          schemaVersion: 2,
          entries: {
            "3_199_c": {
              texts: ["연결 뒤 묵상"],
              date: "2026-12-30T01:00:00.000Z",
            },
          },
        },
        [`users/${LEGACY}/memoBuckets/2026_07_3`]: bucket,
      });
      const undone = await context.undo();
      assertEquals(
        [undone.status, undone.sessionsRevoked, context.revoked],
        ["undone", true, [LEGACY]],
      );
      const after = await context.store.dump();
      for (const [path, fields] of Object.entries(before)) {
        if (
          path.startsWith("recordLinks/") || path.includes("/calendarYears/") ||
          path === "settings/platformStats"
        ) continue;
        assertEquals(after[path], fields, path);
      }
      assertEquals(
        (await context.read("settings/platformStats"))?.total_readers,
        10,
      );
      const leftovers = Object.keys(after).filter((path) =>
        path.includes("linked_") || path === `users/${LEGACY}/history/after`
      );
      assertEquals(leftovers, []);
      assert(
        !JSON.stringify(
          after[`users/${LEGACY}/memoBuckets/2026_12_5`],
        ).includes("연결 뒤 묵상"),
      );
      const linkPath = `recordLinks/${await recordLinkId(SOURCE)}`;
      assert(
        JSON.stringify(after[`${linkPath}/heldMemos/1_2026_12_5`]).includes(
          "연결 뒤 묵상",
        ),
      );
      assert(after[`${linkPath}/heldHistory/after`]);
      await rejectsWith(
        () => openLinkedRecord(SERVICE, google(), context.dependencies),
        "NOT_FOUND",
      );
      assertEquals((await context.undo()).alreadyCompleted, true);

      // 다시 요청하고 연결할 수 있다.
      await context.ask();
      await context.decide("admin1", { revision: 2 });
      assertEquals((await context.read(`users/${LEGACY}`))?.talent, 570);
    },

  "되돌리기가 위험한 상태면 멈추고, 로그인 끊기에 실패하면 알린다": async (
    make,
  ) => {
    const context = await make();
    await context.ask();
    await context.decide();
    await commitSeed(context, {
      "churches/c1/talentPurchases/p2": {
        uid: LEGACY,
        status: "delivered",
        createdAt: new Date("2026-12-30T00:00:00Z"),
      },
    });
    await unchanged(
      context,
      () => rejectsWith(() => context.undo(), "CONFLICT"),
    );
    await commitSeed(context, {
      "churches/c1/talentPurchases/p2": {
        uid: LEGACY,
        status: "cancelled",
        createdAt: new Date("2026-12-30T00:00:00Z"),
      },
    });
    const legacy = (await context.read(`users/${LEGACY}`))!;
    await commitSeed(context, {
      [`users/${LEGACY}`]: { ...legacy, churchId: "c2" },
    });
    await unchanged(
      context,
      () => rejectsWith(() => context.undo(), "CONFLICT"),
    );
    await commitSeed(context, { [`users/${LEGACY}`]: legacy });
    const failed = await context.undo("admin1", {
      revokeAuthSessions: () => Promise.reject(new Error("offline")),
    });
    assertEquals(failed.sessionsRevoked, false);
    assertEquals((await context.undo()).sessionsRevoked, true);
  },

  "가입 전에도 요청하고, 연결되면 예전 계정이 열린다": async (make) => {
    const context = await make({
      [`users/${SOURCE}`]: null,
      [`users/${SOURCE}/history/new`]: null,
      [`users/${SOURCE}/memoBuckets/2026_12_4`]: null,
      [`churches/c1/roster/${SOURCE}`]: null,
    });
    await context.ask();
    await context.decide();
    const legacy = (await context.read(`users/${LEGACY}`))!;
    assertEquals([legacy.score, legacy.talent, legacy.streak], [1000, 500, 20]);
    assertEquals(
      (await context.read("settings/platformStats"))?.total_readers,
      10,
    );
    assert(
      (await openLinkedRecord(SERVICE, google(), context.dependencies))
        .customToken,
    );
    await context.undo();
    assertEquals(await context.read(`users/${SOURCE}`), null);
  },

  "다른 공동체의 달란트도 잃지 않는다": async (make) => {
    const context = await make({
      [`churches/c2/roster/${SOURCE}`]: {
        uid: SOURCE,
        name: "길동",
        talent: 33,
        departmentId: "x",
        departmentName: "청년",
        extraMemberships: [],
      },
      [`churches/unaffiliated_v1/roster/${SOURCE}`]: {
        uid: SOURCE,
        name: "길동",
        talent: 0,
        extraMemberships: [],
      },
    });
    await context.ask();
    await context.decide();
    const row = (await context.read(`churches/c2/roster/${LEGACY}`))!;
    assertEquals(
      [row.uid, row.name, row.talent, row.departmentName, row.currentDay],
      [LEGACY, "홍길동", 33, "청년", 200],
    );
    assertEquals(
      await context.read(`churches/unaffiliated_v1/roster/${LEGACY}`),
      null,
    );
    await context.undo();
    assertEquals(await context.read(`churches/c2/roster/${LEGACY}`), null);
    assertEquals(
      (await context.read(`churches/c2/roster/${SOURCE}`))?.talent,
      33,
    );
  },

  "개인 계정으로 전환한 예전 성도와 혼자 읽던 성도도 연결한다": async (
    make,
  ) => {
    const personal = await make({
      [`users/${LEGACY}`]: legacyUser({
        accountType: "personal",
        churchId: null,
        primaryOrgId: "c1",
        talent: 0,
      }),
      [`churches/c1/roster/${LEGACY}`]: {
        uid: LEGACY,
        name: "홍길동",
        talent: 500,
        extraMemberships: [],
      },
    });
    await personal.ask();
    await personal.decide();
    const row = (await personal.read(`churches/c1/roster/${LEGACY}`))!;
    assertEquals([row.talent, row.score, row.streak], [570, 1120, 12]);
    assertEquals((await personal.read(`users/${LEGACY}`))?.talent, 0);

    const solo = await make({
      [`users/${LEGACY}`]: legacyUser({ churchId: "unaffiliated_v1" }),
    });
    await solo.ask({ churchId: "unaffiliated_v1" });
    await rejectsWith(() => solo.decide("admin1"), "FORBIDDEN");
    assertEquals((await solo.decide("platform")).status, "linked");
  },

  "하루 다섯 번까지만 요청하고, 같은 요청을 다시 보내면 세지 않는다": async (
    make,
  ) => {
    const context = await make();
    const requestId = "123e4567-e89b-42d3-a456-426614174999";
    await context.ask({ requestId });
    await context.ask({ requestId });
    for (let index = 0; index < 4; index += 1) {
      await context.ask({ name: `아무개${index}` });
    }
    await rejectsWith(() => context.ask(), "RATE_LIMITED");
    clock = new Date("2026-12-30T03:00:00.000Z");
    assertEquals((await context.ask()).status, "pending");
  },

  "카카오·구글 로그인이 아니거나 이미 연결로 들어온 사람은 요청할 수 없다":
    async (make) => {
      const context = await make();
      await unchanged(context, async () => {
        for (
          const identity of [
            password("plain"),
            { ...google(), anonymous: true },
            { ...google(), signInProvider: "custom" },
            {
              ...google(LEGACY),
              signInProvider: "custom",
              claims: {
                bible114_auth_provider: "kakao.com",
                bible114_record_link: true,
              },
            },
          ]
        ) await rejectsWith(() => context.ask({}, identity), "FORBIDDEN");
        await rejectsWith(
          () => context.ask({ birthdate: "19701332" }),
          "BAD_REQUEST",
        );
      });
      const kakao = {
        ...google("kakao:123"),
        signInProvider: "custom",
        claims: { bible114_auth_provider: "kakao.com" },
      };
      assertEquals((await context.ask({}, kakao)).status, "pending");
    },

  "닫힌 새 계정은 교인 복원으로 되살릴 수 없다": async (make) => {
    const context = await make();
    await context.ask();
    await context.decide();
    await rejectsWith(
      () =>
        setMemberActiveState(SERVICE, { uid: "platform", anonymous: false }, {
          requestId: "123e4567-e89b-42d3-a456-426614174000",
          memberUid: SOURCE,
          active: true,
        }, {
          ...context.dependencies,
          updateWrite: () => ({}),
          // deno-lint-ignore no-explicit-any
        } as any),
      "CONFLICT",
    );
  },
};

async function commitSeed(context: Setup, documents: Record<string, Data>) {
  await context.dependencies.commitWrites(
    SERVICE.token,
    PROJECT,
    Object.entries(documents).map(([path, data]) => ({
      update: { name: PREFIX + path, fields: encodeFirestoreFields(data) },
    })),
  );
}

for (const [name, run] of Object.entries(scenarios)) {
  Deno.test(`기록 연결: ${name}`, () =>
    run((overrides) => setup(overrides, memoryStore)));
  if (EMULATOR) {
    Deno.test(`기록 연결(에뮬레이터): ${name}`, () =>
      run((overrides) =>
        setup(overrides, emulatorStore as unknown as typeof memoryStore)
      ));
  }
}

Deno.test("기록 연결: 같은 날 읽은 두 계정은 연속 기록이 줄지 않는다", () => {
  const merged = mergeUserRecords(
    legacyUser({ lastReadDate: "Mon Dec 28 2026", streak: 30 }),
    sourceUser(),
  );
  assertEquals([merged.streak, merged.lastReadDate], [30, undefined]);
  assertEquals(
    mergeUserRecords(
      legacyUser({ lastReadDate: "Tue Dec 29 2026", streak: 5 }),
      sourceUser(),
    ).streak,
    undefined,
  );
  assertEquals(
    mergeUserRecords(legacyUser(), sourceUser({ readCount: 2 }))
      .lifetimeCompletedRounds,
    3,
  );
  assertEquals(mergeUserRecords(legacyUser(), null), {});
});

Deno.test("기록 연결: 이름은 띄어쓰기와 한글 저장 방식이 달라도 같게 본다", () => {
  assertEquals(
    matchLegacyCandidates(
      [{ uid: "a", data: legacyUser({ name: "홍 길동" }) }],
      {
        churchId: "c1",
        name: "홍길동".normalize("NFD"),
        sourceUid: "b",
      },
    ),
    { match: "ready", legacyUid: "a" },
  );
  assertEquals(
    [isLinkBirthdate("20000229"), isLinkBirthdate("20010229")],
    [true, false],
  );
});

Deno.test("기록 연결: 요청 형식을 엄격하게 확인한다", () => {
  const requestId = "123e4567-e89b-42d3-a456-426614174000";
  const linkId = "a".repeat(64);
  const valid = [
    {
      action: "requestRecordLink",
      requestId,
      churchId: "c1",
      name: "홍길동",
      birthdate: "19700102",
    },
    { action: "getRecordLinkStatus", requestId },
    { action: "openLinkedRecord", requestId },
    { action: "listRecordLinks", requestId, churchId: "c1" },
    {
      action: "decideRecordLink",
      requestId,
      linkId,
      revision: 1,
      decision: "approve",
      confirmed: true,
    },
    {
      action: "undoRecordLink",
      requestId,
      linkId,
      revision: 1,
      confirmed: true,
    },
  ];
  for (const body of valid) {
    assertEquals(parsePlatformApiRequest(body), body as never);
    for (
      const extra of [
        { legacyUid: "x" },
        { sourceUid: "x" },
        { churchId: "a/b" },
        { linkId: "../x" },
      ]
    ) {
      let failed = false;
      try {
        parsePlatformApiRequest({ ...body, ...extra });
      } catch {
        failed = true;
      }
      assert(failed, `${body.action} ${JSON.stringify(extra)}`);
    }
  }
});
