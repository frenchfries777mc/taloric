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
    ok: { eval: '!!(window.FFAuth && FFAuth.user && FFAuth.user())' }
  },
  readPost: ['^https://[a-z0-9-]+\\.supabase\\.co/auth/v1/token\\?grant_type=refresh_token'],
  deny: ['/auth/v1/logout']
};
