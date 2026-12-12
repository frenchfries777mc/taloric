/* 서버 주소. 바꿀 일이 있으면 여기만 고친다(비밀 값은 없다). */
window.TALORIC_CONFIG = {
  agentUrl: 'https://ff-ai.frenchfries777mc.workers.dev',          // 공용 ff-ai Worker (작업 agent.step)
  backupUrl: 'https://taloric-backup.frenchfries777mc.workers.dev',  // 되돌리기용 백업 Worker (worker/backup)
  knowledgeUrl: 'https://taloric-knowledge.frenchfries777mc.workers.dev',  // 지식 검색 Worker (worker/knowledge). 비우면 꺼진다(채팅은 시제품 답으로 돌아간다)
  // 채팅 답을 taloric 라마가 쓴다(knowledgeUrl 의 /answer). 라마가 실패하거나 무료 한도가 차면 자동으로 Haiku(agentUrl)가 답한다. 어느 LoRA 인지는 Worker 변수 CHAT_MODEL(비우면 taloric-v2, haiku 면 이 길이 꺼진다). 여기를 false 로 하면 화면이 처음부터 Haiku 만 쓴다.
  chatLlama: { enabled: true },
  // "내 브라우저에서 실행"(실험). enabled 가 false 면 설정에 스위치가 나오지 않는다. id 를 비우면 기기 힘에 맞춰 고른다.
  localModel: { enabled: false, id: '' },
  // "AI 회의 모드"(여러 AI에게 같은 질문). 켜짐(2026-11-29, 서버 Worker 와 키 준비 뒤). false 로 바꾸면 버튼도 설정도 없다. 켜기 전에 knowledge Worker 에 /panel 이 올라가 있어야 한다(README)
  panel: { enabled: true },
  // 코드 계산(js/runner.js). ff-ai Worker 에 run_code 도구가 올라가 배포된 뒤에 enabled 를 true 로 바꾼다. python 을 false 로 하면 파이썬 스위치가 아예 안 나온다.
  // 사이트 글에서 고른 글을 받아 묻기(js/ask-selection.js, embed/ask-taloric.js). false 로 하면 받는 쪽이 통째로 꺼진다.
  askSelection: { enabled: true },
  codeRunner: { enabled: false, python: true },
  // 게임 곁 AI(js/gamebuddy.js, knowledge Worker 의 /gamebuddy). false 로 하면 입력창 단추가 숨는다. 서버 쪽 비상 끄기는 Worker 변수 GAMEBUDDY=off.
  gamebuddy: { enabled: true },
  // 로그인 창(js/login-ui.js). ffNewTab 을 true 로 바꾸면 Frenchfries777 계정이 새 탭의 frenchfries777.com 로그인 페이지로 간다.
  // games 저장소 ff-auth.js 의 SSO_HOSTS 에 taloric, tlrc 주소가 더해지고 배포된 뒤에 켠다. 그 전에는 로그인 창 안에서 아이디와 비밀번호를 입력한다.
  login: { ffNewTab: false }
};
