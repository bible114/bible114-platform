import { PlatformError } from "../_shared/errors.ts";
import { updateWrite } from "../_shared/firestore.ts";
import { parsePlatformApiRequest } from "./core.ts";
import {
  buildNationalRace,
  buildNationalRaceMe,
  buildNationalRanking,
  isMissingFromTop,
  maskName,
  rankFromDayCounts,
  yearReadingUnits,
} from "./nationalRankingCore.ts";
import {
  getNationalRanking,
  type NationalRankingDependencies,
} from "./nationalRankingService.ts";

const same = (actual: unknown, expected: unknown) => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${a} !== ${b}`);
};
const reader = (name: string, currentDay: number, extra = {}) => ({
  name,
  currentDay,
  readingYear: 2027,
  yearCompletedRounds: 0,
  planId: "1year_revised",
  primaryOrgId: "a",
  ...extra,
});
const churches = [
  { id: "a", data: { name: "가교회" } },
  { id: "x", data: { name: "닫은교회", isDeleted: true } },
  { id: "unaffiliated_v1", data: { name: "혼자", isVirtual: true } },
];

Deno.test("올해 읽은 것만 세고 접속 안 한 회원의 지난해 진도는 뺀다", () => {
  same(yearReadingUnits(reader("홍길동", 2), 2027), 3);
  same(yearReadingUnits(reader("홍길동", 200, { readingYear: 2026 }), 2027), 0);
  same(yearReadingUnits({ currentDay: 200, readCount: 5 }, 2027), 0);
  same(
    yearReadingUnits(reader("홍길동", 5, { planId: "nt_new" }), 2027),
    4,
  );
  same(
    yearReadingUnits(
      reader("홍길동", 11, { planId: "readable_new", yearCompletedRounds: 1 }),
      2027,
    ),
    210,
  );
});

Deno.test("순위는 읽은 날 수로, 같으면 같은 순위. 가린 이름만 나온다", () => {
  const entries = buildNationalRanking({
    users: [
      reader("홍길동✓", 3),
      reader("김철수", 2),
      reader("이영희", 2),
      reader("박작년", 300, { readingYear: 2026 }),
      reader("정안읽", 1),
      reader("신약이", 3, { planId: "nt_new" }),
      reader("신약삼", 4, { planId: "nt_new" }),
      reader("숨긴이", 9, { hideFromPublicRanking: true }),
      reader("지운이", 9, { isDeleted: true }),
      reader("혼자이", 9, {
        primaryOrgId: "unaffiliated_v1",
        excludeFromPublicStats: true,
      }),
      reader("닫힌이", 9, { primaryOrgId: "x" }),
      reader("운영자", 9, { role: "superAdmin" }),
    ],
    churches,
    sungseo: {
      year: 2027,
      entries: [
        { maskedName: "최＊시", units: 6 },
        { maskedName: "가리지않음", units: 99 },
      ],
    },
  }, 2027);
  same(entries.map((e) => [e.rank, e.churchName, e.maskedName, e.days]), [
    [1, "가교회", "홍＊동", 2],
    [1, "성서교회", "최＊시", 2],
    [3, "가교회", "김＊수", 1],
    [3, "가교회", "신＊삼", 1],
    [3, "가교회", "이＊희", 1],
  ]);
  same(maskName("홍길"), "홍＊");
  same(
    buildNationalRanking({
      users: [],
      churches,
      sungseo: { year: 2026, entries: [{ maskedName: "최＊시", units: 900 }] },
    }, 2027),
    [],
  );
});

const harness = (stats: Record<string, unknown>) => {
  const commits: unknown[] = [];
  let lists = 0;
  const dependencies = {
    getDocument: (_t: string, _p: string, path: string) =>
      Promise.resolve(
        path === "settings/platformStats" ? { name: path, data: stats } : null,
      ),
    listCollectionDocuments: (_t: string, _p: string, path: string) => {
      lists += 1;
      return Promise.resolve(
        path === "users"
          ? [{ name: "p/users/u", data: reader("홍길동", 2) }]
          : churches.map(({ id, data }) => ({
            name: `p/churches/${id}`,
            data,
          })),
      );
    },
    commitWrites: (_t: string, _p: string, writes: unknown[]) => {
      commits.push(...writes);
      return Promise.resolve();
    },
    updateWrite,
    now: () => new Date("2026-12-31T15:30:00Z"), // 한국 1월 1일 0시 30분
  } as unknown as NationalRankingDependencies;
  return { dependencies, commits, lists: () => lists };
};
const service = { token: "t", projectId: "p" };
const member = { uid: "u", anonymous: false };

Deno.test("지난해 순위가 저장돼 있으면 새해 기준으로 다시 만들고 순위 칸만 쓴다", async () => {
  const h = harness({
    total_readers: 318,
    national_ranking_schema_version: 2,
    national_ranking: [{ rank: 1 }],
    national_ranking_updated_at: "2026-12-31T15:29:00Z",
  });
  const result = await getNationalRanking(service, member, h.dependencies);
  same([result.year, result.entries.length, result.entries[0].days], [
    2027,
    1,
    1,
  ]);
  const write = h.commits[0] as { updateMask: { fieldPaths: string[] } };
  same(
    write.updateMask.fieldPaths.every((f) => f.startsWith("national_ranking")),
    true,
  );
});

Deno.test("10분 안에는 저장된 순위를 주고, 손님은 거절한다", async () => {
  const entries = [{
    rank: 1,
    churchName: "가교회",
    maskedName: "홍＊동",
    days: 1,
  }];
  const h = harness({
    national_ranking_schema_version: 3,
    national_ranking_year: 2027,
    national_ranking: entries,
    national_ranking_leaders: [],
    national_ranking_total: 1,
    national_ranking_day_counts: [{ days: 1, count: 1 }],
    national_ranking_updated_at: "2026-12-31T15:25:00Z",
  });
  same(
    (await getNationalRanking(service, member, h.dependencies)).entries,
    entries,
  );
  same([h.lists(), h.commits.length], [0, 0]);
  const error = await getNationalRanking(
    service,
    { uid: "g", anonymous: true },
    h.dependencies,
  ).then(() => null, (e) => e);
  same(error instanceof PlatformError && error.code, "FORBIDDEN");
});

Deno.test("교회 없는 개인회원은 '개인회원'으로 나오고, 닫힌·숨긴 교회 교인은 개인회원으로 바뀌지 않는다", () => {
  const race = buildNationalRace({
    users: [
      reader("혼자일", 9, { accountType: "personal", primaryOrgId: "" }),
      reader("혼자둘", 8, {
        accountType: "personal",
        primaryOrgId: "unaffiliated_v1",
      }),
      reader("혼자셋", 7, { accountType: "personal", primaryOrgId: null }),
      reader("닫힌이", 9, { primaryOrgId: "x" }),
      reader("숨긴곳", 9, { primaryOrgId: "h" }),
      reader("이름없", 9, { primaryOrgId: "n" }),
      reader("없는곳", 9, { primaryOrgId: "gone" }),
      reader("옛회원", 9, { primaryOrgId: "", churchId: "" }),
      reader("개인숨", 9, {
        accountType: "personal",
        primaryOrgId: "",
        hideFromPublicRanking: true,
      }),
    ],
    churches: [
      ...churches,
      { id: "h", data: { name: "숨긴교회", hiddenFromDirectory: true } },
      { id: "n", data: { name: "  " } },
    ],
    sungseo: null,
  }, 2027);
  same(race.entries.map((e) => [e.rank, e.churchName, e.maskedName, e.days]), [
    [1, "개인회원", "혼＊일", 8],
    [2, "개인회원", "혼＊둘", 7],
    [3, "개인회원", "혼＊셋", 6],
  ]);
  same(race.total, 3);
});

Deno.test("50위 밖 교회 선두·전체 인원·날수별 인원, 50위 밖 나도 진짜 등수", () => {
  const users = [
    ...Array.from({ length: 60 }, (_, i) => reader(`가나다${i}`, 100 - i)),
    reader("나선두", 20, { primaryOrgId: "b" }),
    reader("나둘째", 19, { primaryOrgId: "b" }),
    reader("혼자일", 30, { accountType: "personal", primaryOrgId: "" }),
    reader("안읽음", 1),
  ];
  const race = buildNationalRace({
    users,
    churches: [...churches, { id: "b", data: { name: "나교회" } }],
    sungseo: null,
  }, 2027);
  same(race.entries.length, 50);
  same(race.total, 63);
  // 가교회는 50위 안에 있어 빠지고, 나교회·개인회원은 맨 앞 한 분만
  same(race.leaders.map((e) => [e.rank, e.churchName, e.maskedName, e.days]), [
    [61, "개인회원", "혼＊일", 29],
    [62, "나교회", "나＊두", 19],
  ]);
  same(rankFromDayCounts(race.dayCounts, 18), 63);
  const me = buildNationalRaceMe(
    reader("나둘째", 19, { primaryOrgId: "b" }),
    { id: "b", data: { name: "나교회" } },
    race.dayCounts,
    2027,
  );
  same(me, { rank: 63, churchName: "나교회", maskedName: "나＊째", days: 18 });
  same(
    buildNationalRaceMe(reader("안읽음", 1), churches[0], race.dayCounts, 2027),
    null,
  );
  same(
    buildNationalRaceMe(
      reader("운영자", 9, { role: "platformAdmin" }),
      churches[0],
      race.dayCounts,
      2027,
    ),
    null,
  );
  same(
    buildNationalRaceMe(
      reader("닫힌이", 9, { primaryOrgId: "x" }),
      churches[1],
      race.dayCounts,
      2027,
    ),
    null,
  );
});

const raceHarness = (stats: Record<string, unknown>) => {
  const reads: string[] = [];
  const commits: unknown[] = [];
  let lists = 0;
  const users = [
    { name: "p/users/u", data: reader("홍길동", 3) },
    { name: "p/users/v", data: reader("김철수", 5) },
  ];
  const dependencies = {
    getDocument: (_t: string, _p: string, path: string) => {
      reads.push(path);
      if (path === "settings/platformStats") {
        return Promise.resolve({ name: path, data: stats });
      }
      if (path === "users/u") {
        return Promise.resolve({ name: path, data: reader("홍길동", 7) });
      }
      if (path === "churches/a") {
        return Promise.resolve({ name: path, data: churches[0].data });
      }
      return Promise.resolve(null);
    },
    listCollectionDocuments: (_t: string, _p: string, path: string) => {
      lists += 1;
      return Promise.resolve(
        path === "users" ? users : churches.map(({ id, data }) => ({
          name: `p/churches/${id}`,
          data,
        })),
      );
    },
    commitWrites: (_t: string, _p: string, writes: unknown[]) => {
      commits.push(...writes);
      return Promise.resolve();
    },
    updateWrite,
    now: () => new Date("2026-12-31T15:30:00Z"),
  } as unknown as NationalRankingDependencies;
  return { dependencies, commits, reads, lists: () => lists };
};
const freshStats = {
  national_ranking_schema_version: 3,
  national_ranking_year: 2027,
  national_ranking: [{
    rank: 1,
    churchName: "가교회",
    maskedName: "김＊수",
    days: 4,
  }, { rank: 2, churchName: "가교회", maskedName: "홍＊동", days: 2 }],
  national_ranking_leaders: [],
  national_ranking_total: 2,
  national_ranking_day_counts: [{ days: 4, count: 1 }, { days: 2, count: 1 }],
  national_ranking_updated_at: "2026-12-31T15:25:00Z",
};

Deno.test("표시 없는 옛 요청은 응답 키가 예전과 똑같고 본인 기록을 읽지 않는다", async () => {
  const h = raceHarness(freshStats);
  const result = await getNationalRanking(service, member, h.dependencies);
  same(Object.keys(result).sort(), ["entries", "updatedAt", "year"]);
  same(h.reads, ["settings/platformStats"]);
});

Deno.test("레이스 요청: 저장된 사본을 쓸 때 본인은 users/{uid} 한 건으로 정확한 날수와 진짜 등수", async () => {
  const mine = [{
    rank: 1,
    churchName: "가교회",
    maskedName: "홍＊동",
    days: 6,
  }];
  const h = raceHarness({ ...freshStats, national_ranking: mine });
  const result = await getNationalRanking(service, member, h.dependencies, {
    race: true,
  });
  same(Object.keys(result).sort(), [
    "entries",
    "leaders",
    "me",
    "total",
    "updatedAt",
    "year",
  ]);
  // 본인은 지금 6일 → 4일 한 분만 앞서지 않으므로 1등
  same(result.me, {
    rank: 1,
    churchName: "가교회",
    maskedName: "홍＊동",
    days: 6,
  });
  same([h.lists(), h.commits.length], [0, 0]);
  same(h.reads, ["settings/platformStats", "users/u", "churches/a"]);
});

Deno.test("사본을 만든 뒤에 읽어 명단에 내가 없으면 한 번만 새로 센다(어제의 나와 둘로 보이지 않게)", async () => {
  const h = raceHarness(freshStats);
  const result = await getNationalRanking(service, member, h.dependencies, {
    race: true,
  });
  same([h.lists(), h.commits.length], [2, 1]);
  const mineRows = result.entries.filter((e) =>
    e.maskedName === result.me?.maskedName && e.days === result.me?.days
  );
  same(mineRows.length, 1);
});
Deno.test("50명이 꽉 차고 내가 마지막 분과 같거나 적으면 새로 세지 않는다", () => {
  const entries = Array.from({ length: 50 }, (_, i) => ({
    rank: i + 1,
    churchName: "가교회",
    maskedName: "김＊수",
    days: 100 - i,
  }));
  const me = { rank: 50, churchName: "나교회", maskedName: "홍＊동", days: 51 };
  same(isMissingFromTop(me, entries), false);
  same(isMissingFromTop({ ...me, days: 52 }, entries), true);
});

Deno.test("예전 모양 사본(새 칸 없음)은 새로 세고 새 칸을 함께 저장하되 나는 저장하지 않는다", async () => {
  const { national_ranking_day_counts: _a, ...oldShape } = freshStats;
  const h = raceHarness(oldShape);
  const result = await getNationalRanking(service, member, h.dependencies, {
    race: true,
  });
  same(h.lists(), 2);
  same(result.total, 2);
  same(result.me, {
    rank: 2,
    churchName: "가교회",
    maskedName: "홍＊동",
    days: 2,
  });
  const write = h.commits[0] as {
    update: { fields: Record<string, unknown> };
    updateMask: { fieldPaths: string[] };
  };
  same(write.updateMask.fieldPaths.sort(), [
    "national_ranking",
    "national_ranking_date",
    "national_ranking_day_counts",
    "national_ranking_leaders",
    "national_ranking_publication_status",
    "national_ranking_schema_version",
    "national_ranking_total",
    "national_ranking_updated_at",
    "national_ranking_year",
  ]);
  same(JSON.stringify(write).includes('"me"'), false);
});

const RID = "123e4567-e89b-42d3-a456-426614174000";
Deno.test("요청 표시는 race:true만 받고, 표시가 없으면 예전 요청 그대로", () => {
  same(
    parsePlatformApiRequest({ action: "getNationalRanking", requestId: RID }),
    { action: "getNationalRanking", requestId: RID },
  );
  same(
    parsePlatformApiRequest({
      action: "getNationalRanking",
      requestId: RID,
      race: true,
    }),
    { action: "getNationalRanking", requestId: RID, race: true },
  );
  for (const race of [false, "true", 1]) {
    let failed = false;
    try {
      parsePlatformApiRequest({
        action: "getNationalRanking",
        requestId: RID,
        race,
      });
    } catch {
      failed = true;
    }
    same(failed, true);
  }
});
