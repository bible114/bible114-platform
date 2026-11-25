#!/bin/zsh
# bible114 Supabase 깨우기 (2026-11-25, 요리사4)
# 무료 Supabase 프로젝트는 데이터베이스 활동이 며칠 없으면 자동 일시정지된다.
# 이 사이트는 Edge Function만 쓰고 DB는 안 써서 11월에 멈췄었다(operations/Supabase점검_2026-11-25.md).
# 하루 한 번 DB 안에서 실행되는 읽기 요청(pg_graphql `{__typename}` + PostgREST 루트)을 보낸다. 쓰기 없음.
# 설치: 맥미니 ijaeam 칸 ~/.local/bin/bible114-supabase-keepalive, launchd net.bible114.supabase-keepalive(매일 09:17).
# 키: ~/.config/bible114/supabase_anon_key (권한 600, 저장소에 넣지 않음). 실패하면 hermes send(알림 한 통로)로 텔레그램.
set -u
URL="https://ejqnwajcvkvpcxechwzl.supabase.co"
KEY_FILE="$HOME/.config/bible114/supabase_anon_key"
LOG="$HOME/Library/Logs/bible114-supabase-keepalive.log"
HERMES="$HOME/.local/bin/hermes"
now() { date '+%Y-%m-%d %H:%M:%S'; }

notify_fail() {
  local msg="[bible114] ⚠️ Supabase 깨우기 실패 — $1
카카오 로그인·읽기 완료 저장이 멈췄을 수 있어요. supabase.com에서 bible114's Project가 Paused인지 확인해 주세요(Paused면 Resume)."
  echo "$(now) FAIL $1" >> "$LOG"
  [ -x "$HERMES" ] && "$HERMES" send -t telegram "$msg" >> "$LOG" 2>&1
}

if [ ! -s "$KEY_FILE" ]; then notify_fail "키 파일 없음($KEY_FILE)"; exit 1; fi
KEY="$(cat "$KEY_FILE")"

# /graphql/v1 은 PostgREST가 DB 안의 함수 graphql_public.graphql()을 실행해서 답한다.
# 이 프로젝트는 pg_graphql 확장이 꺼져 있어 그 함수가 "pg_graphql extension is not enabled." 글을
# 돌려주는데, 이 글도 DB 안에서 함수가 실행돼야 나오므로 DB에 닿았다는 증거로 본다(쓰기 없음).
attempt() {
  local code body
  body=$(/usr/bin/curl -s -m 30 -w '\n%{http_code}' -X POST "$URL/graphql/v1" \
    -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    -d '{"query":"{ __typename }"}')
  code="${body##*$'\n'}"
  body="${body%$'\n'*}"
  if [ "$code" = 200 ] && { [[ "$body" == *'"__typename"'* ]] || [[ "$body" == *'pg_graphql extension is not enabled'* ]]; }; then
    LAST="graphql=200 DB함수 응답"
    return 0
  fi
  LAST="graphql=$code ${body[1,160]}"
  return 1
}

LAST=""
for n in 1 2 3; do
  if attempt; then echo "$(now) OK $LAST (시도 $n)" >> "$LOG"; exit 0; fi
  [ "$n" -lt 3 ] && sleep 300
done
# DNS가 안 풀리면(일시정지 때 생김) 그 사실을 함께 적는다.
if ! /usr/bin/dig +short "${URL#https://}" | /usr/bin/grep -q .; then LAST="$LAST / DNS 안 풀림(일시정지 의심)"; fi
notify_fail "$LAST"
exit 1
