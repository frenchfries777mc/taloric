/* 서버 주소. 바꿀 일이 있으면 여기만 고친다(비밀 값은 없다). */
window.TALORIC_CONFIG = {
  agentUrl: 'https://ff-ai.frenchfries777mc.workers.dev',          // 공용 ff-ai Worker (작업 agent.step)
  backupUrl: 'https://taloric-backup.frenchfries777mc.workers.dev',  // 되돌리기용 백업 Worker (worker/backup)
  knowledgeUrl: 'https://taloric-knowledge.frenchfries777mc.workers.dev',  // 지식 검색 Worker (worker/knowledge). 비우면 꺼진다(채팅은 시제품 답으로 돌아간다)
  // "내 브라우저에서 실행"(실험). enabled 가 false 면 설정에 스위치가 나오지 않는다. id 를 비우면 기기 힘에 맞춰 고른다.
  localModel: { enabled: false, id: '' }
};
