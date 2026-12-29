#!/bin/bash
# 실행: bash oracle/llm/sync.test.sh   — 가짜 GitHub·Hugging Face·systemctl 로 sync.sh 의 받기·적용·되돌리기·모델 두 개를 시험한다(진짜 서버는 안 건드림)
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; T=$(mktemp -d); PIDS=""; trap 'kill $PIDS 2>/dev/null; rm -r "$T"' EXIT
mkdir -p "$T/srv/h/health" "$T/bin" "$T/dir" "$T/units" "$T/srv/o/m" "$T/srv/o/n"
echo ok > "$T/srv/h/health/index.html"; echo fake > "$T/srv/o/m/a.gguf"; echo fake2 > "$T/srv/o/n/b.gguf"
cat > "$T/bin/systemctl" <<SC
#!/bin/bash
echo "\$*" >> $T/sc.log
[ "\$1" = is-active ] && exit 1
exit 0
SC
chmod +x "$T/bin/systemctl"; export PATH="$T/bin:$PATH"
printf '[Unit]\nDescription=x\n[Service]\nExecStart=/bin/bash -c "cat /opt/taloric-llm/run.args"\n' > "$T/units/taloric-llm.service"
for p in 8793 8794; do python3 -m http.server $p --bind 127.0.0.1 --directory "$T/srv/h" >/dev/null 2>&1 & PIDS="$PIDS $!"; done
python3 -m http.server 8795 --bind 127.0.0.1 --directory "$T/srv" >/dev/null 2>&1 & PIDS="$PIDS $!"; sleep 1
fail=0; ok() { if [ "$1" = 0 ]; then echo "ok  $2"; else echo "FAIL $2"; fail=1; fi; }
run() { LLM_DIR="$T/dir" LLM_UNITDIR="$T/units" LLM_RAW=http://127.0.0.1:8795/o/active.json LLM_HF=http://127.0.0.1:8795 LLM_TRIES=2 bash "$HERE/sync.sh" 2>&1; }
cat > "$T/srv/o/active.json" <<J
{"base":{"repo":"x/m","file":"a.gguf"},"lora":null,"ctx":4096,"threads":2,"chat":{"base":{"repo":"x/n","file":"b.gguf"},"lora":null,"ctx":2048,"threads":2}}
J
mkdir -p "$T/srv/x/m/resolve/main" "$T/srv/x/n/resolve/main"; cp "$T/srv/o/m/a.gguf" "$T/srv/x/m/resolve/main/a.gguf"; cp "$T/srv/o/n/b.gguf" "$T/srv/x/n/resolve/main/b.gguf"
out=$(run); echo "$out" | grep -q "code 적용 완료" ; ok $? "코드 모델 적용"
echo "$out" | grep -q "chat 적용 완료"; ok $? "대화 모델 적용"
grep -q -- "--port 8793" "$T/dir/run.args" && grep -q -- "--port 8794" "$T/dir/run.chat.args"; ok $? "포트가 나뉜다"
[ -f "$T/units/taloric-llm-chat.service" ] && grep -q run.chat.args "$T/units/taloric-llm-chat.service" && [ -f "$T/units/taloric-llm.slice" ]; ok $? "대화용 서비스 파일과 공통 상한이 만들어진다"
n1=$(grep -c "restart" "$T/sc.log"); : > "$T/sc.log"
printf '#!/bin/bash\n[ "$1" = is-active ] && exit 0\nexit 0\n' > "$T/bin/systemctl"
run >/dev/null; ! grep -q restart "$T/sc.log"; ok $? "바뀐 게 없으면 다시 켜지 않는다"
sed -i 's#"x/n"#"../n"#; s#x/n#../n#' "$T/srv/o/active.json"; out=$(run); echo "$out" | grep -q "모양이 틀려요"; ok $? "이상한 이름은 거절"
cat > "$T/srv/o/active.json" <<J
{"base":{"repo":"x/m","file":"a.gguf"},"lora":{"repo":"x/m","file":"a.gguf","scale":0.8},"ctx":4096,"threads":2}
J
run >/dev/null; grep -q -- "--lora-scaled $T/dir/models/x__m__a.gguf 0.8" "$T/dir/run.args"; ok $? "어댑터가 붙는다"
cat > "$T/srv/o/active.json" <<J
{"base":{"repo":"x/m","file":"a.gguf"},"lora":null,"ctx":4096,"threads":4,"cpu":400}
J
run >/dev/null; grep -q "CPUQuota=400%" "$T/units/taloric-llm.slice" && grep -q -- "-t 4" "$T/dir/run.args"; ok $? "코어 상한 400%와 스레드 4가 적용된다"
exit $fail
