// FF777 (frenchfries777.com). 같은 계정으로 게임·허브·도구가 모두 로그인된다(Supabase 로그인).
// 로그인 창은 games/ff-auth.js 가 만든다: #ffaModal 안의 input[name=username], input[name=password], 제출 단추.
// 이 계정은 모든 Taloric 사용자가 같이 쓰므로 읽기 위주로만 쓴다: 글자 쓰기·보내기·삭제처럼 바꾸는 요청(POST 등)은 막혀 있고,
// 아래 readPost 에 적은 주소만 예외다(로그인 상태를 새로 고치는 토큰 갱신). 로그아웃 요청은 막는다.
export default {
  id: 'ff777',
  label: 'FF777',
  hosts: ['frenchfries777.com'],
  start: 'https://frenchfries777.com/',
  login: {
    url: 'https://frenchfries777.com/log-in/',
    steps: [
      { fill: '#ffaModal input[name=username]', as: 'user' },
      { fill: '#ffaModal input[name=password]', as: 'pass' },
      { click: '#ffaModal button[type=submit]' }
    ],
    ok: { eval: '!!(window.FFAuth && FFAuth.user && FFAuth.user())' },
    // 틀린 아이디·비밀번호: 로그인 창 아래 안내 칸에 글이 뜨고 제출 단추가 다시 눌리는 상태. 2단계 인증 확인 창이 뜨면 otp
    bad: '!!(function(){var m=document.querySelector("#ffaModal .m"),g=document.querySelector("#ffaModal .go");return m&&m.textContent.trim()&&g&&!g.disabled;})()',
    otp: '#ffMfaGate'
  },
  // 브라우저 없이 로그인이 통하는지 확인하는 데 쓰는 값(games/ff-auth.js 의 공개 값과 같다)
  check: { url: 'https://kebsbuvuutilitwlvxzv.supabase.co', key: 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf', domains: ['frenchfries777.com', 'arenaclash.local', 'dumbduck.local'] },
  // 관리자가 「연결」만 누르면 서버가 이 사이트에 Taloric 전용 계정을 직접 만든다(아이디·비밀번호를 사람이 만들거나 기억할 필요 없음)
  create: { prefix: 'tlc', display: 'Taloric' },
  readPost: ['^https://[a-z0-9-]+\\.supabase\\.co/auth/v1/token\\?grant_type=refresh_token'],
  deny: ['/auth/v1/logout']
};
