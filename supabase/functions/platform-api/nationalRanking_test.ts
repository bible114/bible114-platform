import { PlatformError } from "../_shared/errors.ts";
import { updateWrite } from "../_shared/firestore.ts";
import {
  buildNationalRanking,
  maskName,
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
      reader("혼자이", 9, { primaryOrgId: "unaffiliated_v1" }),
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
