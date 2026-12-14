# 채팅 답 품질 스트레스 시험

실제 사이트 화면(`https://taloric.frenchfries777.com/`)에 질문을 넣고 답과 거친 길(요청 종류)을 기록한다. 틀린 답, 엉뚱한 자료, 말투 깨짐, 안 써도 될 때 쓰는 도구를 찾는 용도.

- `candidates.js`: 서버를 부르지 않는 무료 검사. 평범한 질문이 기능 후보로 잡히는지 본다. `node tools/stress/candidates.js`
- `live.js <시나리오.json> [주소] [출력]`: 실제 화면에 질문을 던진다. 시나리오 모양은 파일 머리 주석.
- `mk1.js`, `mk2.js`: 시나리오 파일(`live-1.json`, `live-2.json`)을 만든다. `live-2a/2b` 는 2를 둘로 나눈 것.
- `.github/workflows/stress-live.yml`: `tools/stress/RUN` 에 적힌 시나리오를 Actions 에서 돈다(이 브랜치에 push 하면 시작).

주의: 질문은 로그인 안 한 사람 몫을 쓴다. ff-ai 는 IP 하나가 하루에 $0.5, 로그인 안 한 사람 전체가 하루 몫의 30%까지라서 한 번에 70턴 안팎이면 "오늘 쓸 수 있는 양을 다 썼어요"가 나온다(UTC 자정에 리셋). 한 번에 70턴 안쪽으로 나눠 돌린다.
