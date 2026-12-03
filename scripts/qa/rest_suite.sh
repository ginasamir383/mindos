#!/usr/bin/env bash
# MINDOS REST + RLS + validation suite. Real requests, real tokens, no mocks.
# Usage: bash rest_suite.sh   (expects /tmp/userA.json from the password grant)
set -u
SB="https://aeqqbtmbsydifvqavewq.supabase.co"
K="sb_publishable_3RpE1zXUaUTXPzXZzdH10Q_c2hkx1hl"
JWT=$(python3 -c "import json;print(json.load(open('/tmp/userA.json'))['access_token'])")
UID_A=$(python3 -c "import json;print(json.load(open('/tmp/userA.json'))['user']['id'])")
H=(-H "apikey: $K" -H "Authorization: Bearer $JWT" -H "Content-Type: application/json")
PASS=0; FAIL=0; FAILED=()
chk() { # name expected actual
  if [ "$2" = "$3" ]; then PASS=$((PASS+1)); printf 'PASS  %-52s %s\n' "$1" "$3";
  else FAIL=$((FAIL+1)); FAILED+=("$1 (want $2 got $3)"); printf 'FAIL  %-52s want=%s got=%s\n' "$1" "$2" "$3"; fi
}
code() { curl -s -o /tmp/qa_body.json -w "%{http_code}" "$@"; }

echo "=== A. auth"
chk "signup rejects bad email"        400 "$(code -X POST "$SB/auth/v1/signup" -H "apikey: $K" -H "Content-Type: application/json" -d '{"email":"not-an-email","password":"MindosTest!2026"}')"
chk "signup rejects short password"   422 "$(code -X POST "$SB/auth/v1/signup" -H "apikey: $K" -H "Content-Type: application/json" -d '{"email":"ginasamir383+qa2@gmail.com","password":"short"}')"
chk "login wrong password rejected"   400 "$(code -X POST "$SB/auth/v1/token?grant_type=password" -H "apikey: $K" -H "Content-Type: application/json" -d '{"email":"ginasamir383+mindos.test@gmail.com","password":"wrong-password"}')"
chk "login ok"                        200 "$(code -X POST "$SB/auth/v1/token?grant_type=password" -H "apikey: $K" -H "Content-Type: application/json" -d '{"email":"ginasamir383+mindos.test@gmail.com","password":"MindosTest!2026"}')"
chk "me with token"                   200 "$(code "$SB/auth/v1/user" "${H[@]}")"
chk "me without token"                401 "$(code "$SB/auth/v1/user" -H "apikey: $K")"
chk "refresh token works"             200 "$(RT=$(python3 -c "import json;print(json.load(open('/tmp/userA.json'))['refresh_token'])"); code -X POST "$SB/auth/v1/token?grant_type=refresh_token" -H "apikey: $K" -H "Content-Type: application/json" -d "{\"refresh_token\":\"$RT\"}")"

echo "=== B. RLS isolation (single account, forged rows)"
chk "cannot read another user's tasks" 0 "$(curl -s "$SB/rest/v1/tasks?user_id=eq.00000000-0000-0000-0000-000000000001&select=id" "${H[@]}" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")"
chk "cannot insert a row for another user" 403 "$(code -X POST "$SB/rest/v1/tasks" "${H[@]}" -H "Prefer: return=representation" -d '{"user_id":"00000000-0000-0000-0000-000000000001","title":"qa forged row"}')"
chk "anon key cannot read tasks"      401 "$(code "$SB/rest/v1/tasks?select=id" -H "apikey: $K")"
chk "app_secrets is not reachable"    403 "$(code "$SB/rest/v1/app_secrets?select=key" "${H[@]}")"

echo "=== C. CRUD per table"
mk() { # table json -> id
  curl -s -X POST "$SB/rest/v1/$1" "${H[@]}" -H "Prefer: return=representation" -d "$2" | python3 -c "import json,sys
d=json.load(sys.stdin)
print(d[0]['id'] if isinstance(d,list) and d else 'ERR')"
}
TASK=$(mk tasks '{"user_id":"'"$UID_A"'","title":"QA task","status":"todo","priority":"high"}')
chk "create task"                     36 "${#TASK}"
chk "read task back"                  200 "$(code "$SB/rest/v1/tasks?id=eq.$TASK&select=title" "${H[@]}")"
chk "title persisted"                 "QA task" "$(python3 -c "import json;print(json.load(open('/tmp/qa_body.json'))[0]['title'])")"
chk "update task"                     204 "$(code -X PATCH "$SB/rest/v1/tasks?id=eq.$TASK" "${H[@]}" -d '{"status":"done"}')"
chk "update persisted"                "done" "$(curl -s "$SB/rest/v1/tasks?id=eq.$TASK&select=status" "${H[@]}" | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['status'])")"
chk "delete task"                     204 "$(code -X DELETE "$SB/rest/v1/tasks?id=eq.$TASK" "${H[@]}")"
chk "deleted task is gone"            0 "$(curl -s "$SB/rest/v1/tasks?id=eq.$TASK&select=id" "${H[@]}" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")"
GOAL=$(mk goals '{"user_id":"'"$UID_A"'","title":"QA goal","type":"personal","status":"active"}')
chk "create goal"                     36 "${#GOAL}"
chk "goal delete"                     204 "$(code -X DELETE "$SB/rest/v1/goals?id=eq.$GOAL" "${H[@]}")"
PRJ=$(mk projects '{"user_id":"'"$UID_A"'","name":"QA project","status":"active"}')
chk "create project"                  36 "${#PRJ}"
chk "project delete"                  204 "$(code -X DELETE "$SB/rest/v1/projects?id=eq.$PRJ" "${H[@]}")"
EV=$(mk events '{"user_id":"'"$UID_A"'","title":"QA event","start_at":"2026-12-10T09:00:00Z","end_at":"2026-12-10T10:00:00Z"}')
chk "create event"                    36 "${#EV}"
chk "event delete"                    204 "$(code -X DELETE "$SB/rest/v1/events?id=eq.$EV" "${H[@]}")"
TASK2=$(mk tasks '{"user_id":"'"$UID_A"'","title":"QA reminder host","status":"todo"}')
REM=$(mk reminders '{"user_id":"'"$UID_A"'","task_id":"'"$TASK2"'","fire_at":"2026-12-10T09:00:00Z","status":"pending"}')
chk "create reminder"                 36 "${#REM}"
chk "reminder delete"                 204 "$(code -X DELETE "$SB/rest/v1/reminders?id=eq.$REM" "${H[@]}")"
chk "reminder host task delete"       204 "$(code -X DELETE "$SB/rest/v1/tasks?id=eq.$TASK2" "${H[@]}")"
chk "reminder without task/event ok"  201 "$(code -X POST "$SB/rest/v1/reminders" "${H[@]}" -d '{"user_id":"'"$UID_A"'","fire_at":"2026-12-11T09:00:00Z"}')"
chk "reminder bad channel rejected"   400 "$(code -X POST "$SB/rest/v1/reminders" "${H[@]}" -d '{"user_id":"'"$UID_A"'","fire_at":"2026-12-11T09:00:00Z","channel":"telegram"}')"
chk "project bad status rejected"     400 "$(code -X POST "$SB/rest/v1/projects" "${H[@]}" -d '{"user_id":"'"$UID_A"'","name":"QA bad","status":"nonsense"}')"
chk "task bad priority rejected"      400 "$(code -X POST "$SB/rest/v1/tasks" "${H[@]}" -d '{"user_id":"'"$UID_A"'","title":"QA bad","priority":"whatever"}')"

echo "=== D. validation and edge cases"
chk "task without title rejected"     400 "$(code -X POST "$SB/rest/v1/tasks" "${H[@]}" -d '{"user_id":"'"$UID_A"'","status":"todo"}')"
chk "invalid uuid filter -> 400"      400 "$(code "$SB/rest/v1/tasks?id=eq.not-a-uuid&select=id" "${H[@]}")"
chk "unknown column -> 400"           400 "$(code "$SB/rest/v1/tasks?nope=eq.1&select=id" "${H[@]}")"
chk "bad json -> 400"                 400 "$(code -X POST "$SB/rest/v1/tasks" "${H[@]}" -d '{"title":')"
chk "expired/garbage token -> 401"    401 "$(code "$SB/rest/v1/tasks?select=id" -H "apikey: $K" -H "Authorization: Bearer garbage.token.here")"

echo
echo "TOTAL pass=$PASS fail=$FAIL"
if [ "$FAIL" -gt 0 ]; then printf 'FAILED: %s\n' "${FAILED[@]}"; fi
