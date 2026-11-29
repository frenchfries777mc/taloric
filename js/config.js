/* 서버 주소. 바꿀 일이 있으면 여기만 고친다(비밀 값은 없다). */
window.TALORIC_CONFIG = {
  agentUrl: 'https://ff-ai.frenchfries777mc.workers.dev',          // 공용 ff-ai Worker (작업 agent.step)
  backupUrl: 'https://taloric-backup.frenchfries777mc.workers.dev',  // 되돌리기용 백업 Worker (worker/backup)
  knowledgeUrl: 'https://taloric-knowledge.frenchfries777mc.workers.dev'   // 지식 검색 Worker (worker/knowledge). 비우면 꺼진다(채팅은 시제품 답으로 돌아간다)
};
