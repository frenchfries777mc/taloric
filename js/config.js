/* 서버 주소. 바꿀 일이 있으면 여기만 고친다(비밀 값은 없다). */
window.TALORIC_CONFIG = {
  agentUrl: 'https://ff-ai.frenchfries777mc.workers.dev',          // 공용 ff-ai Worker (작업 agent.step)
  backupUrl: 'https://taloric-backup.frenchfries777mc.workers.dev',  // 되돌리기용 백업 Worker (worker/backup)
  knowledgeUrl: ''   // 지식 검색 Worker (worker/knowledge). 올린 뒤 'https://taloric-knowledge.frenchfries777mc.workers.dev' 를 넣으면 켜진다. 비우면 꺼진다
};
