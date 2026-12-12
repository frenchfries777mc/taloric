# Taloric 코딩 자료: HTML과 CSS 핵심

## CSS 박스 모델과 box-sizing
모든 요소는 내용(content), 안쪽 여백(padding), 테두리(border), 바깥 여백(margin)으로 이뤄진 상자예요. 기본값 `box-sizing: content-box`에서는 `width`가 내용 너비만이라 padding과 border를 더하면 실제 크기가 커져서 레이아웃이 어긋나요. 그래서 대부분 `*, *::before, *::after { box-sizing: border-box; }`를 써서 `width`에 padding과 border를 포함시켜요. 위아래로 붙은 블록의 margin은 겹쳐서 큰 쪽만 적용돼요(마진 병합). 요소 크기를 개발자 도구의 박스 모델 그림으로 확인해요.

## CSS 선택자와 우선순위
선택자: 태그 `p`, 클래스 `.card`, 아이디 `#main`, 자손 `.a .b`, 자식 `.a > .b`, 인접 형제 `.a + .b`, 속성 `[type="text"]`, 가상 클래스 `:hover`, `:focus-visible`, `:nth-child(2n)`, `:not(.x)`, `:has(img)`, 가상 요소 `::before`이에요. 충돌하면 구체성(specificity)이 높은 규칙이 이겨요: 인라인 스타일 > 아이디 > 클래스·속성·가상 클래스 > 태그. 같으면 나중에 쓴 것이 이겨요. `!important`는 모두 이기지만 유지보수를 어렵게 하니 마지막 수단이에요. 선택자를 깊게 중첩하기보다 클래스 한두 개로 짧게 쓰는 게 좋아요.

## Flexbox 정렬
부모에 `display: flex`를 주면 자식이 한 줄로 배치돼요. 주축 방향은 `flex-direction: row|column`, 주축 정렬은 `justify-content: center|space-between|flex-end`, 교차축 정렬은 `align-items: center|stretch`, 줄바꿈은 `flex-wrap: wrap`, 간격은 `gap: 12px`예요. 자식에는 `flex: 1`(남는 공간을 나눠 가짐), `flex-shrink: 0`(줄어들지 않음), `margin-left: auto`(오른쪽 끝으로 밀기)를 써요. 가운데 정렬 정석: `display: flex; justify-content: center; align-items: center;`. 한 방향(행 또는 열) 배치에 Flexbox, 두 방향(행과 열) 격자에는 Grid가 알맞아요. 자식이 넘칠 때는 `min-width: 0`이 필요한 경우가 많아요.

## CSS Grid 격자 배치
`display: grid`와 `grid-template-columns: repeat(3, 1fr)`로 3열 균등 격자를 만들고 `gap`으로 간격을 줘요. 반응형 카드 목록 한 줄 공식: `grid-template-columns: repeat(auto-fill, minmax(220px, 1fr))`는 화면 너비에 맞춰 열 개수가 자동으로 바뀌어요. `grid-column: span 2`는 두 칸 차지, `grid-template-areas`로 영역 이름을 붙여 레이아웃을 그릴 수 있어요. `fr`은 남는 공간의 비율 단위예요. 헤더·사이드바·본문 같은 페이지 전체 틀에 편해요.

## position과 z-index
`static`(기본), `relative`(원래 자리 기준으로 이동하고 자리 유지, 자식 absolute의 기준이 됨), `absolute`(가장 가까운 position 있는 조상 기준), `fixed`(화면 기준으로 고정), `sticky`(스크롤 중 지정 위치에 달라붙음: `position: sticky; top: 0`)예요. `z-index`는 겹침 순서인데 position이 static이 아닐 때만 동작하고, 새 쌓임 맥락(stacking context)을 만드는 부모(transform, opacity < 1, position+z-index 등) 안에서만 비교돼요. 그래서 z-index를 9999로 올려도 안 될 때는 부모의 쌓임 맥락을 의심해요. `sticky`가 안 먹으면 조상에 `overflow: hidden`이 있는지 봐요.

## 반응형 디자인과 미디어 쿼리
`<meta name="viewport" content="width=device-width, initial-scale=1">`가 있어야 모바일에서 제대로 보여요. 미디어 쿼리 `@media (max-width: 600px) { ... }`로 화면 크기별 스타일을 바꿔요. 모바일 우선(mobile first)은 기본 스타일을 작은 화면으로 쓰고 `min-width`로 큰 화면을 덮어쓰는 방식이에요. 단위: `px`(고정), `rem`(루트 글자 크기 기준), `em`(부모 기준), `%`, `vw/vh`(화면 비율), `dvh`(모바일 주소창 변화를 반영한 높이)예요. `clamp(1rem, 2vw, 1.5rem)`은 최소·권장·최대를 한 번에 줘요. 이미지는 `max-width: 100%; height: auto`로 넘치지 않게 해요. 다크 모드는 `@media (prefers-color-scheme: dark)`예요.

## CSS 변수와 다크 모드
`:root { --bg: #fff; --text: #111; }`처럼 정의하고 `color: var(--text, #000)`로 써요(두 번째는 기본값). 테마 전환은 `[data-theme="dark"] { --bg: #111; --text: #eee; }`처럼 변수 값만 바꾸면 돼서 편해요. 자바스크립트로 `el.style.setProperty("--x", "10px")`를 바꿀 수도 있어요. 색 대비는 글자와 배경이 WCAG 기준(본문 4.5:1 이상)을 만족해야 읽기 편해요. `color-scheme: light dark`를 주면 기본 폼 컨트롤과 스크롤바도 다크 모드에 맞춰져요.

## 시맨틱 HTML과 접근성
`<div>`만 쓰지 말고 뜻에 맞는 태그를 써요: `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<aside>`, `<footer>`, `<button>`(누르면 동작), `<a href>`(이동), `<h1>`~`<h6>`(제목 계층, 건너뛰지 않기), `<ul>/<ol>`, `<label for>`. 클릭 가능한 걸 `div`로 만들면 키보드 접근과 스크린리더가 안 돼서 `button`을 써요. 이미지는 `alt`로 대체 글을 적고 장식용은 `alt=""`, 폼 입력에는 `<label>`을 연결해요. `aria-label`은 눈에 안 보이는 이름이 필요할 때, 기본 의미가 있는 태그가 있으면 ARIA보다 태그를 우선해요. 포커스 표시(`outline`)를 없애지 말아요.

## 폼과 입력 요소
`<form action="/send" method="post">` 안에 `<input type="text|email|password|number|date|checkbox|radio|file">`, `<textarea>`, `<select>`, `<button type="submit">`을 둬요. 서버로 보낼 값은 `name` 속성이 있어야 전송돼요. `required`, `minlength`, `pattern`으로 브라우저 기본 검증을 하고 서버에서도 반드시 다시 검증해요. `autocomplete="email"`처럼 값을 주면 자동 채우기가 잘 돼요. 자바스크립트로 처리할 땐 `form.addEventListener("submit", (e) => { e.preventDefault(); ... })`로 기본 이동을 막아요. `type="button"`을 안 적은 `<button>`은 폼 안에서 제출 버튼으로 동작해요.

## 이미지 최적화와 로딩 성능
이미지는 `<img src alt width height loading="lazy">`처럼 크기를 적어서 레이아웃이 흔들리지 않게(CLS 방지) 하고, 화면 밖 이미지는 `loading="lazy"`로 늦게 불러와요(첫 화면의 큰 이미지는 제외). 포맷은 사진은 WebP나 AVIF, 단순 도형은 SVG가 작아요. `srcset`과 `sizes`로 화면 크기별 이미지를 내려줘요. 스크립트는 `defer`나 `type="module"`로 HTML 파싱을 막지 않게 하고, 글꼴은 `font-display: swap`을 줘요. 핵심 웹 지표(Core Web Vitals)는 LCP(가장 큰 요소가 뜨는 시간), INP(반응성), CLS(레이아웃 흔들림)예요.

## DOM 다루기 기본
`document.querySelector(".a")`(첫 번째), `querySelectorAll`(모두), `el.textContent = "글"`(안전한 텍스트), `el.innerHTML`(태그 해석, 사용자 입력에는 위험), `el.classList.add/remove/toggle`, `el.setAttribute`, `el.dataset.id`(data-id 속성), `document.createElement`와 `parent.append(child)`로 만들고 붙여요. 이벤트는 `el.addEventListener("click", fn)`이고, 목록처럼 자식이 많거나 나중에 생기는 요소는 부모에 한 번만 달고 `e.target.closest(".item")`으로 구분하는 이벤트 위임이 효율적이에요. `DOMContentLoaded`는 HTML 파싱이 끝났을 때 발생해요.
