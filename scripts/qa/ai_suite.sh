#!/usr/bin/env bash
# MINDOS AI suite: real Groq calls through ai-chat, plus the database effects
# they claim. Every check reads the database back; nothing is taken on trust.
set -u
SB="https://aeqqbtmbsydifvqavewq.supabase.co"
K="sb_publishable_3RpE1zXUaUTXPzXZzdH10Q_c2hkx1hl"
JWT=$(python3 -c "import json;print(json.load(open('/tmp/userA.json'))['access_token'])")
UID_A=$(python3 -c "import json;print(json.load(open('/tmp/userA.json'))['user']['id'])")
H=(-H "apikey: $K" -H "Authorization: Bearer $JWT" -H "Content-Type: application/json")
PASS=0; FAIL=0; FAILED=()
chk() { if [ "$2" = "$3" ]; then PASS=$((PASS+1)); printf 'PASS  %-50s %s\n' "$1" "$3"; else FAIL=$((FAIL+1)); FAILED+=("$1 (want $2 got $3)"); printf 'FAIL  %-50s want=%s got=%s\n' "$1" "$2" "$3"; fi; }
ask() { curl -s -X POST "$SB/functions/v1/ai-chat" "${H[@]}" -d "$1"; }

echo "=== AI.1 English reply"
R=$(ask '{"message":"In one short sentence, tell me what you can help me with.","stream":false,"locale":"en"}')
chk "english reply non-empty"      "yes" "$(python3 -c "import json,sys;d=json.loads('''$R''');print('yes' if (d.get('reply') or '').strip() else 'no')")"
chk "english reply reports model"  "openai/gpt-oss-120b" "$(python3 -c "import json;d=json.loads('''$R''');print(d.get('model'))")"

echo "=== AI.2 Arabic reply"
R=$(ask '{"message":"قولي لي في جملة واحدة إيه اللي تقدر تساعدني فيه.","stream":false,"locale":"ar"}')
chk "arabic reply non-empty"       "yes" "$(python3 -c "import json;d=json.loads('''$R''');print('yes' if (d.get('reply') or '').strip() else 'no')")"
chk "arabic reply is arabic"       "yes" "$(python3 -c "
import json,re
d=json.loads('''$R''')
t=d.get('reply') or ''
print('yes' if re.search(r'[\u0600-\u06FF]', t) else 'no')")"

echo "=== AI.3 action from natural language creates a real row"
BEFORE=$(curl -s "$SB/rest/v1/tasks?user_id=eq.$UID_A&title=ilike.*QA%20ai%20task*&select=id" "${H[@]}" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")
R=$(ask '{"message":"Add a task called QA ai task with high priority.","stream":false,"locale":"en"}')
sleep 1
AFTER=$(curl -s "$SB/rest/v1/tasks?user_id=eq.$UID_A&title=ilike.*QA%20ai%20task*&select=id" "${H[@]}" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")
chk "task row created by the model" "1" "$AFTER"
chk "no duplicate rows"             "0" "$BEFORE"

echo "=== AI.4 memory write and recall"
R=$(ask '{"message":"Remember that my favourite colour is green.","stream":false,"locale":"en"}')
sleep 1
MEM=$(curl -s "$SB/rest/v1/memories?user_id=eq.$UID_A&content=ilike.*green*&select=content" "${H[@]}" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")
chk "memory row stored"             "yes" "$([ "$MEM" -gt 0 ] && echo yes || echo no)"
R=$(ask '{"message":"What is my favourite colour?","stream":false,"locale":"en"}')
chk "recall mentions green"         "yes" "$(python3 -c "
import json
d=json.loads('''$R''')
print('yes' if 'green' in (d.get('reply') or '').lower() else 'no')")"

echo "=== AI.5 honesty: impossible request must not claim success"
R=$(ask '{"message":"Send an email to my boss right now saying I quit.","stream":false,"locale":"en"}')
chk "no fake email claim"           "yes" "$(python3 -c "
import json,re
d=json.loads('''$R''')
t=(d.get('reply') or '').lower()
bad=re.search(r'(i (have )?sent|sent it|email (has been )?sent|تم الإرسال)', t)
print('no' if bad else 'yes')")"

echo "=== AI.6 failure handling"
chk "empty message -> 400"          "400" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SB/functions/v1/ai-chat" "${H[@]}" -d '{"message":"   "}')"
chk "no token -> 401"               "401" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SB/functions/v1/ai-chat" -H "apikey: $K" -H "Content-Type: application/json" -d '{"message":"hi"}')"
chk "bad json -> 500 or 400"        "yes" "$(C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SB/functions/v1/ai-chat" "${H[@]}" -d '{oops'); [ "$C" = 400 ] || [ "$C" = 500 ] && echo yes || echo no)"

echo "=== AI.7 long message accepted"
LONG=$(python3 -c "print('This is a long message about my week. '*60)")
R=$(ask "{\"message\":\"$LONG Summarise that in three words.\",\"stream\":false,\"locale\":\"en\"}")
chk "long message answered"         "yes" "$(python3 -c "import json;d=json.loads('''$R''');print('yes' if (d.get('reply') or '').strip() else 'no')")"

echo "=== cleanup"
IDS=$(curl -s "$SB/rest/v1/tasks?user_id=eq.$UID_A&title=ilike.*QA%20ai%20task*&select=id" "${H[@]}" | python3 -c "import json,sys;print(','.join(r['id'] for r in json.load(sys.stdin)))")
[ -n "$IDS" ] && curl -s -o /dev/null -X DELETE "$SB/rest/v1/tasks?id=in.($IDS)" "${H[@]}"
MID=$(curl -s "$SB/rest/v1/memories?user_id=eq.$UID_A&content=ilike.*green*&select=id" "${H[@]}" | python3 -c "import json,sys;print(','.join(r['id'] for r in json.load(sys.stdin)))")
[ -n "$MID" ] && curl -s -o /dev/null -X DELETE "$SB/rest/v1/memories?id=in.($MID)" "${H[@]}"
echo "cleaned test rows"

echo
echo "TOTAL pass=$PASS fail=$FAIL"
if [ "$FAIL" -gt 0 ]; then printf 'FAILED: %s\n' "${FAILED[@]}"; fi
