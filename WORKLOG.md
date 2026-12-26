# 작업 일지

> 이 문서는 Claude(Opus 4.7)가 수정한 내역을 날짜별로 기록합니다.
> 문제가 생기면 아래 "되돌리는 법" 섹션을 보고 git으로 복구하세요.

---

## 2026-05-01 — 멀티 교회 신 포맷(`{id, name}`) 호환 버그 수정

### 배경

REFACTOR_PLAN.md Step 0~7 완료 후, 신규 교회가 가입하는 흐름에서
`subgroups: [{ id: "sub_xxx", name: "1구역" }]` 객체 포맷이 도입됨.
그러나 여러 컴포넌트/유틸이 여전히 subgroups를 **문자열 배열**로 가정해서
신 포맷 교회에서 통계/관리/소그룹 변경/순위 표시가 깨지는 상황.
레거시(기존) 교회는 문자열 그대로라 영향 없음.

### 발견·수정한 버그 (총 10건)

| # | 위치 | 증상 | 수정 |
|---|---|---|---|
| 1 | `src/App.jsx:143` 인증 useEffect | 페이지 새로고침 시 churchAdmin이 `departmentId/subgroupId` 없다고 `plan_type_select`로 강제 이동 | `role === 'churchAdmin'` 분기 추가, 바로 dashboard로 |
| 2 | `src/utils/statsUtils.js:4` `calculateSubgroupStats` | 신 포맷에서 `subgroupName`에 `{id,name}` 객체가 통째로 들어가 멤버 매칭이 항상 실패 | `getSubId/getSubName` 헬퍼 도입, 키는 id 기준, 매칭은 id 또는 name 둘 다 |
| 3 | `src/components/ChurchAdminView.jsx:170` `saveOrg` | `s.trim()`을 객체에 호출 → TypeError → "조직 저장" 버튼이 신 포맷에서 동작 안 함 | `getSubName(s).trim()` + id 보존(없으면 새로 발급) |
| 4 | `src/components/ChurchAdminView.jsx:191` `subgroupGroups` | `${comm.id}__${sub}` 인터폴레이션 시 객체가 `[object Object]` | `getSubId/getSubName` 적용, 멤버 필터에 id/name 둘 다 매칭 |
| 5 | `src/components/ChurchAdminView.jsx:257` 소그룹 변경 드롭다운 | `<option key={s} value={s}>{s}</option>`에서 `s`가 객체 → `[object Object]` | id를 value로, name을 표시로 |
| 6 | `src/hooks/useBibleContent.js:200~214` `fetchNotionData` | `cacheKey` 가 try 블록 스코프라 두 번째 try(localStorage 저장)에서 ReferenceError, 침묵 catch에 묻힘 | `cacheKey` 선언을 try 밖으로 끌어올림 |
| 7 | `src/components/modals/SubgroupChangeModal.jsx` | 하드코딩된 `DEFAULT_DEPARTMENTS`만 보여줌 + 매칭이 신 포맷 미지원 | `churchCommunities` prop 받아 실제 교회 데이터 사용, id/name 둘 다 매칭 |
| 8 | `src/components/modals/RankingModal.jsx` | 필터 바 하드코딩 + `g.name === subgroupId` + `m.subgroupId === selectedSubgroupDetail`(이름과 id 비교) | `churchCommunities` 사용, 부서 필터 id 기준, `selectedSubgroupDetail`을 `{id, name}` 객체로 전환 (레거시 문자열 fallback 유지) |
| 9 | `src/components/dashboard/SubgroupRankingCard.jsx:28` & `DashboardHeader.jsx:97` | "(우리팀)" 표시가 이름 비교만 함 → 신 포맷에서 강조 안 보임 | `subgroupId` 비교도 추가 |
| 10 | `ChurchAdminView` 멤버 행 + 조직 미리보기 | `m.subgroupId` 노출 시 내부 ID(`sub_xyz`) 그대로 표시, 미리보기에서 객체로 빈 칩 | `subgroupName` 우선 표시, 없으면 orgComms에서 lookup |

### 변경된 파일 (총 10개)

```
src/App.jsx
src/utils/statsUtils.js
src/components/ChurchAdminView.jsx
src/hooks/useBibleContent.js
src/hooks/useDepartment.js                      (주석 보강만)
src/components/modals/SubgroupChangeModal.jsx
src/components/modals/RankingModal.jsx
src/components/dashboard/SubgroupRankingCard.jsx
src/components/dashboard/DashboardHeader.jsx
src/components/DashboardView.jsx                (churchCommunities prop 전달)
```

### 호환성 정책

- 레거시 string subgroup(`"1구역"`)과 신 포맷 객체(`{id,name}`) 모두 지원
- 통계 키와 저장은 **id 기준**으로 정규화 (단, id 없으면 name으로 fallback)
- 표시는 항상 **사람이 읽는 name**

### 검증 상태

- 직접 변경한 10개 파일 `@babel/parser` 문법 통과 확인
- **빌드/실행 검증 미완료**: `node_modules/.bin/vite`가 0바이트로 깨진 심볼릭
  링크였음 (Google Drive 동기화 부작용). `node_modules` 삭제 후
  `npm install` 진행 중. Google Drive 위에서는 너무 느려서 `/tmp/bible114-build`로
  소스 복사 후 그쪽에서 빌드 시도 중.

### 수동 검증 체크리스트 (사장님이 확인하실 항목)

1. **교회 관리자 새로고침**: 관리자 계정으로 로그인 후 F5 → 대시보드 그대로 유지(통독 플랜 선택으로 안 튕김)
2. **교회 등록 흐름**: 신규 교회 가입 → 조직 구성에서 부서/소그룹 입력 후 "교회 만들기 완료" → 에러 없이 가입 완료
3. **관리자 조직 저장**: ChurchAdmin → 조직 관리 탭에서 "조직 저장하기" 클릭 → 정상 저장 (이전엔 신 포맷에서 TypeError)
4. **소그룹 표시**: ChurchAdmin → 교인 관리, 소그룹 칸에 `sub_xxx` 같은 내부 ID가 아니라 한글 이름("1구역" 등) 표시
5. **소그룹 변경 모달**: 사용자 대시보드에서 소그룹 변경 → 자기 교회의 부서/소그룹이 보이는지 (이전엔 하드코딩된 5부서만)
6. **소그룹 누적 랭킹**: 자기 소그룹에 "(우리팀)" 강조 표시되는지

### 되돌리는 법

전부 한 번에 되돌리기:

```bash
git diff main -- src/App.jsx src/utils/statsUtils.js src/components/ChurchAdminView.jsx \
  src/hooks/useBibleContent.js src/hooks/useDepartment.js \
  src/components/modals/SubgroupChangeModal.jsx src/components/modals/RankingModal.jsx \
  src/components/dashboard/SubgroupRankingCard.jsx src/components/dashboard/DashboardHeader.jsx \
  src/components/DashboardView.jsx
# 변경이 마음에 안 들면:
git checkout -- src/App.jsx src/utils/statsUtils.js src/components/ChurchAdminView.jsx \
  src/hooks/useBibleContent.js src/hooks/useDepartment.js \
  src/components/modals/SubgroupChangeModal.jsx src/components/modals/RankingModal.jsx \
  src/components/dashboard/SubgroupRankingCard.jsx src/components/dashboard/DashboardHeader.jsx \
  src/components/DashboardView.jsx
```

특정 파일만 되돌리려면 그 파일 경로만 남겨서 `git checkout --` 하시면 됩니다.

### 후속 작업 메모

- `getMonthlyContest` (`statsUtils.js:142`)는 dead code (import만 되고 호출 안 됨). 정리 권장.
- `useDepartment.changeSubgroup`과 `useUserBibleActions.handleRead`에서
  `calculateSubgroupStats(allMembers)`를 communities 인자 없이 호출하는데,
  Effect 3가 곧 communities로 다시 계산하므로 transient 문제. 깔끔히 하려면
  hook 시그니처에 communities 추가.
- `users.password` 평문 저장은 사장님 결정으로 유지 중 (어르신 지원).
  보안 컴플라이언스 필요해지면 재검토.

---

## 2026-07-09 ~ 07-12 — 무소속·게스트·관리자 개편·달란트 경제·다중 소속·개인 계정 (Codex 협업 라운드 1~9)

> 상세 설계·체크리스트·리뷰 결과는 전부 **`HANDOFF_CODEX.md`** 에 있다 (Claude 설계·리뷰 / Codex 구현 왕복 문서).
> 다음 세션은 그 문서의 "📮 Codex → Claude 메모"와 최신 "✅ Claude 리뷰 결과"부터 읽을 것.

- **라운드 1**: 무소속 성도 가입(가상 교회 `unaffiliated_v1`, 표시명 「성경 읽는 사람들」) + 게스트(익명 인증+localStorage) 읽기 + 진도 이관 + 관리자 교회 이동
- **라운드 2**: 교회 관리자 화면 개편 (대시보드 탭·AdminDataTable·SlideOver·일괄 작업)
- **라운드 3**: 달란트 하루 1회 적립(10+연속≤7) + 매일 성경퀴즈 + 비밀 달란트 상점(7일 해금·opt-in) + 관리자 상점 탭 + 전원 잔액 리셋 버튼
- **라운드 4~5**: 매일 영상 자동화 마무리 + 본문 연동 퀴즈 v2(90일 문항 은행) + 점검 수정(중복 제출 방지·주간 읽기왕·완독 축하 등)
- **라운드 6**: 교회 관리자 Google 로그인/등록/계정 연결
- **라운드 7**: 교회 내 다중 소속(extraMemberships ≤3)
- **라운드 8**: 조직 간 소속 — `churches/{org}/roster/{uid}` 명부, 진도 동기화, 관리자 외부 멤버 경계
- **라운드 9**: 개인 우선 가입(accountType personal, churchId null) + 공동체 온보딩 + 기준 공동체 전환
- **Claude 직접 작업**: 로그인 첫 화면 입구 선택 개편("어떻게 읽으실래요?"), 검색 숨김 토글(테스트 교회), 창구 판매(관리자 대리 차감), A4 인쇄 3종(상품 목록/성도 가입 안내문 QR/관리자 매뉴얼), 이모지 그룹 탭, 관리자 화면 광고 숨김, 자격증명 private/auth 분리 + 교인 랭킹 규칙 수정, talentPurchases 하위 컬렉션 규칙

### 남은 일 (2026-07-12 기준)
1. **firestore.rules 배포 대기**: roster self-update 화이트리스트+joinedAt 불변 (커밋됨, `firebase deploy --only firestore:rules` 사용자 실행 필요)
2. 배포 후 실환경 검증: 개인 가입→온보딩→공동체 추가/탈퇴, 다중 소속 랭킹, Google 관리자 로그인(M8), 창구 판매
3. 퀴즈 문항(상식 113 + 본문 연동 90일치) 신학적 검수 — 사용자 몫
4. 달란트 전원 리셋 버튼 — 상점 실오픈 시 1회 실행
5. 다음 설계 후보: 메모 하위 컬렉션 분리(T35 노출 이슈), roster 4행 경합의 서버 함수 해결, 라운드 10(미정 — 사용자 결정 대기)

---

## 2026-11-25 — Supabase 일시정지 복원·하루 한 번 깨우기 (요리사4)

- Supabase `bible114's Project`(ejqnwajcvkvpcxechwzl)가 DB 무활동으로 자동 일시정지(INACTIVE)되어 카카오 로그인·가입·읽기 완료 저장이 멈춰 있었음. 대장이 11:3x Resume → 11:34 ACTIVE_HEALTHY, 함수 3개 정상 응답. 재발 방지로 맥미니 ijaeam launchd `net.bible114.supabase-keepalive`(매일 09:17, `scripts/supabase-keepalive.sh` 사본 `~/.local/bin/bible114-supabase-keepalive`, 키 `~/.config/bible114/supabase_anon_key`, 실패 시 hermes 텔레그램) 설치. 상세: `operations/Supabase점검_2026-11-25.md`.

## 2026-12-26 — 새번역 가림·신약 일독 개역개정 추가·개역개정 오타 수정 (대장)

- 목사님 지시로 새번역 3종을 고르는 화면에서 숨김(`bible_options.js`의 `hidden: true`, 지우면 다시 열림). 기존 새번역 독자는 그대로 이어 읽음.
- `nt_revised`(신약 일독 개역개정) 추가: 본문 `verses/nt_revised_1~365`, 일정은 `new_testament` 공용. platform-api → firestore.rules → 웹 순서로 배포, 공개 화면 확인.
- 개역개정 오타 4절(고전 14:19·고후 4:8·눅 2:13·13:26)을 문서 11개에서 수정. 규칙: 성경 본문 오타는 반드시 대한성서공회 본문을 확인하고 고친다(12/26 목사님). 백업 `../bible114-verses-개역개정오타-backup-20261226.json`.
- `validate:member-lifecycle`은 이 작업 전부터 실패(GoogleLink 계약 문구 누락).
