# Taloric 코딩 자료: Node.js와 npm

## Node.js가 무엇인가
Node.js는 크롬의 V8 자바스크립트 엔진으로 브라우저 밖(서버, 도구, 스크립트)에서 자바스크립트를 실행하는 런타임이에요. 비동기 입출력과 이벤트 루프 기반이라 동시 접속이 많은 서버에 잘 맞고, 한 프로세스에서 자바스크립트는 한 스레드로 돌아가요. 짝수 번호 버전이 LTS(장기 지원)로 나와서 서비스에는 LTS를 쓰는 게 안전해요. `node file.js`로 실행하고, `node -v`로 버전을 확인해요. 같은 계열의 런타임으로 Deno, Bun이 있어요.

## package.json과 npm 명령
`npm init -y`로 package.json을 만들고, `npm install express`는 dependencies에, `npm install -D vitest`는 devDependencies(개발용)에 넣어요. `npm install`만 치면 package.json대로 설치하고 `package-lock.json`이 정확한 버전을 고정해요(깃에 올려요). `npm run build`는 `scripts`에 적은 명령 실행(`start`와 `test`는 `npm start`, `npm test`로 줄여 써요). `npx 도구`는 설치 없이 실행해요. `npm ci`는 lock 파일 그대로 깨끗하게 설치해서 CI에 알맞아요. 버전 기호: `^1.2.3`은 1.x 최신까지, `~1.2.3`은 1.2.x까지 허용해요. `node_modules`는 깃에 올리지 않아요.

## CommonJS와 ES 모듈
Node에서 모듈 방식은 두 가지예요. CommonJS는 `const fs = require("fs"); module.exports = fn`이고, ES 모듈은 `import fs from "node:fs"; export default fn`이에요. package.json에 `"type": "module"`을 쓰거나 파일 확장자를 `.mjs`로 하면 ESM이 돼요. ESM에서는 `__dirname`이 없어서 `import.meta.url`과 `fileURLToPath`로 구하고(최근 버전은 `import.meta.dirname`도 있어요), 최상위 `await`를 쓸 수 있어요. 내장 모듈은 `node:` 접두사를 붙여 가져오는 것이 권장돼요(`node:fs`, `node:path`).

## fs 파일 다루기
`import { readFile, writeFile } from "node:fs/promises"`로 프로미스 기반을 써요. `const text = await readFile("a.txt", "utf8")`, `await writeFile("b.txt", text)`, 폴더 만들기 `mkdir(dir, { recursive: true })`, 목록 `readdir`, 삭제 `rm(path, { recursive: true, force: true })`, 존재 확인은 `access`나 `stat`이에요. `readFileSync` 같은 동기 함수는 서버 요청 처리 중에 쓰면 전체를 막아요(시작 시 설정 읽기엔 괜찮아요). 큰 파일은 `createReadStream`으로 조금씩 읽어요. 경로는 `path.join(__dirname, "x")`로 합쳐서 운영체제 차이를 피해요.

## 환경변수와 process
`process.env.PORT`로 환경변수를 읽고 값은 항상 문자열이에요. `process.argv`는 명령줄 인자(0번은 node, 1번은 스크립트), `process.exit(1)`은 종료 코드를 정해 종료해요. `.env` 파일은 `node --env-file=.env app.js`(Node 20.6 이상)나 dotenv 패키지로 불러오고 `.env`는 절대 깃에 올리지 않아요(비밀 키가 들어가요). `process.cwd()`는 현재 작업 폴더예요. 처리되지 않은 Promise 거부는 최신 Node에서 프로세스를 종료시켜요.

## 간단한 HTTP 서버
```
import http from "node:http";
http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ ok: true }));
}).listen(3000);
```
실제로는 Express, Fastify, Hono 같은 프레임워크를 많이 써요. Express는 `app.get("/x", (req, res) => res.json({}))`, 본문 파싱은 `app.use(express.json())`, 오류 처리는 인자 4개짜리 미들웨어를 맨 끝에 둬요. 포트는 `process.env.PORT || 3000`처럼 환경변수로 받는 게 배포에 좋아요.

## 스트림과 버퍼
스트림은 큰 데이터를 한꺼번에 메모리에 올리지 않고 조각(chunk)으로 흘려보내는 방법이에요. 종류는 읽기(Readable), 쓰기(Writable), 양쪽(Duplex), 변환(Transform)이에요. `readable.pipe(writable)`이나 `await pipeline(a, b, c)`(`node:stream/promises`)로 연결하면 흐름 조절과 오류 처리를 대신해줘요. Buffer는 바이트 배열이에요(`Buffer.from("가", "utf8")`). 파일 업로드·다운로드, 압축, 로그 처리에 스트림을 써요.

## Node에서 fetch와 타이머
Node 18부터 전역 `fetch`가 내장이라 `const r = await fetch(url); const data = await r.json();`를 바로 써요. fetch는 404나 500이어도 예외를 던지지 않으니 `if (!r.ok) throw new Error(r.status)`로 직접 확인해야 해요. 시간 제한은 `AbortSignal.timeout(5000)`을 `signal`에 넘겨요. `setTimeout`, `setInterval`, `await setTimeout(1000)`(`node:timers/promises`)로 기다려요. 대기가 끝나도 타이머가 살아 있으면 프로세스가 종료되지 않아요.

## 비동기 오류와 흔한 실수
Promise를 반환하는 함수를 `await` 없이 호출하면 오류가 어디서도 잡히지 않아요(떠 있는 Promise). `async` 함수 안의 오류는 반드시 `try/catch`나 `.catch()`로 처리해요. 콜백 방식(`fs.readFile(path, cb)`)의 첫 인자는 오류예요. `JSON.parse`는 잘못된 문자열이면 예외를 던져요. 메모리 누수의 흔한 원인은 지워지지 않는 전역 캐시와 해제 안 한 이벤트 리스너예요. 한 요청이 CPU를 오래 쓰면 모든 요청이 느려져서 worker_threads나 별도 프로세스로 빼요.

## 테스트 도구 선택
Node에는 내장 테스트 러너 `node:test`가 있어요(`node --test`). 가장 널리 쓰이는 도구는 Vitest(빠르고 Jest와 비슷한 문법)와 Jest예요. `describe`, `it`(또는 `test`), `expect(a).toBe(b)`로 쓰고, 비동기는 `await`로 기다려요. 외부 호출은 모킹(`vi.fn()`, `jest.fn()`)으로 대체해요. API 서버는 supertest로 요청을 흉내 내요. 브라우저 화면 테스트는 Playwright를 많이 써요.
