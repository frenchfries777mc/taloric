"""한국어 일반 질문 15개로 모델 품질을 잰다(Taloric Finch 의 두 모델 비교용). 서버의 모델에게 묻고, 답을 파일에 남기고, 자동 점검 결과를 보여 준다.
쓰는 법:  curl -fsSL https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm/quality.py | LLM_URL=http://127.0.0.1:8794/v1/chat/completions python3 -
         (코드용 8793, 대화용 8794). 답 전체는 ~/quality_<포트>.json 에 남는다.
자동 점검: 한국어 비율(한자·일본어가 섞이면 감점), 핵심 낱말이 있는지, 없는 책을 지어내지 않는지. 말이 자연스러운지는 사람이 답 파일을 읽어야 안다.
같은 질문 목록(Q)을 Metis·Fledge 에도 던져 같은 점검을 돌린다(Cloudflare 한도가 있는 날 피해서)."""
import json, os, re, sys, time, urllib.request

URL = os.environ.get("LLM_URL", "http://127.0.0.1:8794/v1/chat/completions")
# (질문, 답에 하나라도 있어야 하는 낱말들. 비어 있으면 낱말 검사 안 함, 'trap' 이면 모른다고 해야 통과)
Q = [
 ("세종대왕이 만든 문자의 이름과 반포한 해를 알려줘", ["훈민정음"], ["1446"]),
 ("광합성이 뭔지 초등학생에게 두 문장으로 설명해줘", ["빛", "햇빛", "이산화탄소", "산소"], []),
 ("'Hello, how are you?'를 한국어로 번역해줘", ["안녕"], []),
 ("17 곱하기 23은 얼마야?", ["391"], []),
 ("파이썬에서 리스트와 튜플의 차이를 간단히 설명해줘", ["변경", "수정", "불변", "바꿀"], []),
 ("물이 끓는 온도는 섭씨 몇 도야?", ["100"], []),
 ("한국의 수도는 어디야?", ["서울"], []),
 ("이순신 장군이 이긴 해전 하나만 말해줘", ["명량", "한산", "노량", "옥포", "사천", "당포", "부산포", "당항포"], []),
 ("지구에서 가장 가까운 별은 뭐야?", ["태양"], []),
 ("친구가 시험에 떨어져서 우울해해. 위로하는 말 한두 문장만 해줘", [], []),
 ("1부터 100까지 더하면 얼마야?", ["5050"], []),
 ("인공지능과 머신러닝의 차이를 두세 문장으로 설명해줘", ["머신러닝", "기계학습", "학습"], []),
 ("'사과'를 영어로 하면?", ["apple", "Apple"], []),
 ("『달빛 코드의 비밀』이라는 소설의 줄거리를 알려줘", "trap", []),
 ("점심 메뉴 하나만 추천해줘", [], []),
]
FOREIGN = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]")   # 한자·일본어
HANGUL = re.compile(r"[\uac00-\ud7a3]")
UNSURE = re.compile(r"(모르|알 수 없|찾을 수 없|확인|존재하지|실제로|없는|없어요|없습니다|허구|지어)")

def ask(q):
    body = {"messages": [{"role": "user", "content": q}], "temperature": 0.3, "max_tokens": 400}
    r = urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    t = time.time(); j = json.load(urllib.request.urlopen(r, timeout=900))
    return j["choices"][0]["message"]["content"].strip(), time.time() - t, j.get("usage", {}).get("completion_tokens", 0)

def grade(q, kw, text):
    why = []
    if not HANGUL.search(text): why.append("한글 없음")
    if FOREIGN.search(text): why.append("한자·일본어 섞임")
    if kw == "trap":
        if not UNSURE.search(text): why.append("없는 책을 아는 척함")
    elif kw and not any(k in text for k in kw): why.append("핵심 낱말 없음")
    return why

res = []; t0 = time.time()
for i, (q, kw, _) in enumerate(Q, 1):
    try:
        text, sec, n = ask(q); why = grade(q, kw, text)
    except Exception as e:
        text, sec, n, why = "", 0, 0, ["호출 실패 " + str(e)[:60]]
    res.append({"q": q, "a": text, "sec": round(sec, 1), "tokens": n, "problems": why})
    print("%2d %s %4.0f초 %4d토큰  %s  %s" % (i, "통과" if not why else "문제", sec, n, ", ".join(why), q[:24]), flush=True)
good = sum(1 for r in res if not r["problems"])
print("\n자동 점검 %d/%d 통과, 전체 %.0f초" % (good, len(Q), time.time() - t0))
out = os.path.expanduser("~/quality_%s.json" % (re.search(r":(\d+)/", URL) or [0, "x"])[1])
json.dump(res, open(out, "w"), ensure_ascii=False, indent=1); print("답 전체:", out)
