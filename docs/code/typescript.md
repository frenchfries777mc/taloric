# Taloric 코딩 자료: 타입스크립트와 자바스크립트

## 타입스크립트가 무엇이고 왜 쓰나
타입스크립트(TypeScript)는 자바스크립트에 정적 타입을 더한 언어로, 마이크로소프트가 만들었어요. 타입스크립트 코드는 컴파일(`tsc`)이나 변환(esbuild, swc, Vite)을 거쳐 일반 자바스크립트로 바뀌어 실행되고, 타입 정보는 실행 때 모두 사라져요. 오타, 없는 속성 접근, 잘못된 인자를 코드를 돌리기 전에 편집기에서 잡아주고 자동완성이 강력해져요. 최신 Node.js는 일부 타입스크립트 파일을 변환 없이 직접 실행하는 기능도 있어요. 타입 검사가 통과해도 외부에서 들어오는 데이터(API 응답)는 실제로 맞는지 별도로 검증해야 해요.

## 기본 타입과 타입 표기
`let n: number = 1; let s: string = "a"; let ok: boolean = true; let arr: number[] = [1]; let t: [string, number] = ["a", 1];`처럼 변수 뒤에 `: 타입`을 적어요. 값으로 추론되는 경우(`let n = 1`)는 안 적어도 돼요. 특수 타입: `any`(검사 포기), `unknown`(받을 순 있지만 확인 전엔 못 씀), `void`(반환값 없음), `never`(절대 일어나지 않음), `null`, `undefined`예요. 함수는 `function add(a: number, b: number): number`로 매개변수와 반환 타입을 적어요. 선택 매개변수는 `b?: number`예요.

## interface와 type의 차이
둘 다 객체 모양을 설명해요. `interface User { id: number; name: string }`, `type User = { id: number; name: string }`. interface는 같은 이름으로 여러 번 선언하면 합쳐지고(선언 병합) `extends`로 확장해요. type은 유니온(`A | B`), 교차(`A & B`), 튜플, 원시 타입 별칭처럼 더 다양한 것을 표현할 수 있어요. 객체 모양과 클래스 구현 계약엔 interface, 유니온이나 계산된 타입엔 type을 쓰는 게 흔한 기준이지만, 팀 규칙을 하나로 통일하는 게 더 중요해요.

## 유니온 타입과 타입 좁히기
`let id: string | number`는 둘 중 하나라는 뜻이에요. 쓰기 전에 조건으로 좁혀요(narrowing): `typeof id === "string"`, `Array.isArray(x)`, `x instanceof Date`, `"name" in obj`, `x != null`. 판별 유니온은 공통 속성(태그)으로 구분해요: `type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number; h: number }`에서 `switch (s.kind)`로 나누면 각 분기에서 타입이 정확히 좁혀져요. 모든 경우를 다뤘는지 확인하려고 마지막에 `never` 변수에 대입하는 패턴을 써요.

## any와 unknown과 as 단언
`any`는 타입 검사를 꺼버리고 어디서나 전염돼서 가급적 피해요. `unknown`은 무엇이든 담을 수 있지만 쓰기 전에 `typeof`나 검증으로 좁혀야 해서 안전해요. `value as Type`(타입 단언)은 컴파일러에게 "내가 더 잘 안다"고 말하는 것이라 실제 검사가 일어나지 않아요. `!`(non-null 단언 `x!.y`)도 마찬가지로 런타임에 null이면 그대로 터져요. 외부 JSON은 `unknown`으로 받고 zod 같은 검증 라이브러리나 직접 만든 타입 가드 함수(`function isUser(x: unknown): x is User`)로 확인하는 게 정석이에요.

## 제네릭 기초
제네릭은 타입을 매개변수처럼 받는 기능이에요. `function first<T>(arr: T[]): T | undefined { return arr[0]; }`에서 `first<number>([1])`처럼 쓰거나 추론에 맡겨요. 제약은 `<T extends { id: number }>`, 기본값은 `<T = string>`이에요. 자주 만나는 제네릭: `Array<T>`, `Promise<T>`, `Map<K, V>`, `Record<K, V>`. `interface Box<T> { value: T }`처럼 타입 선언에도 써요. 제네릭 매개변수 이름은 관례로 T, U, K, V를 써요.

## 유틸리티 타입
`Partial<T>`(모든 속성 선택으로), `Required<T>`(모두 필수), `Readonly<T>`(읽기 전용), `Pick<T, "a" | "b">`(일부만 뽑기), `Omit<T, "a">`(일부 빼기), `Record<string, number>`(키-값 객체), `ReturnType<typeof fn>`(함수 반환 타입), `Parameters<typeof fn>`, `NonNullable<T>`(null·undefined 제거), `Awaited<T>`(Promise 벗기기), `Exclude<U, X>`/`Extract<U, X>`(유니온에서 빼기/뽑기)가 있어요. `keyof T`는 키들의 유니온이고 `typeof obj`는 값의 타입을 가져와요. 이것들로 중복 선언 없이 타입을 파생시켜요.

## tsconfig.json 핵심 옵션
`"strict": true`가 가장 중요해요. 켜면 `strictNullChecks`(null·undefined 엄격 검사), `noImplicitAny`(타입을 못 정하면 오류) 등이 같이 켜져요. `target`은 출력 자바스크립트 버전(예: ES2022), `module`과 `moduleResolution`은 모듈 방식(Node면 NodeNext, 번들러면 Bundler), `lib`은 쓸 수 있는 내장 타입, `outDir`은 결과 폴더, `include`는 대상 파일, `paths`는 import 별칭, `skipLibCheck`는 라이브러리 .d.ts 검사 생략이에요. 새 프로젝트는 처음부터 strict를 켜는 게 이후 고생이 적어요.

## enum과 리터럴 유니온
`enum Color { Red, Green }`은 실행 코드를 만들어서 번들에 남고 숫자 enum은 아무 숫자나 대입돼요. 많은 팀이 대신 문자열 리터럴 유니온 `type Color = "red" | "green"`이나 `as const` 객체를 써요: `const Color = { Red: "red", Green: "green" } as const; type Color = typeof Color[keyof typeof Color];`. `as const`는 값을 가장 좁은 리터럴·readonly 타입으로 고정해요. `satisfies` 연산자는 값이 어떤 타입을 만족하는지 확인하면서 추론된 좁은 타입은 유지해요.

## 자바스크립트 == 와 === 의 차이
`===`는 타입이 다르면 바로 false인 엄격 비교, `==`는 타입을 바꿔서 비교해요. `0 == ""`, `"1" == 1`, `null == undefined`가 true라서 혼란이 커요. 그래서 거의 항상 `===`를 쓰고, `x == null`은 null과 undefined를 한 번에 거를 때만 의도적으로 써요. `NaN`은 자기 자신과도 다르니 `Number.isNaN(x)`로 확인해요. 객체와 배열은 값이 아니라 참조로 비교해서 `[] === []`는 false예요. 참 같은(truthy)/거짓 같은(falsy) 값: `false, 0, "", null, undefined, NaN`만 falsy이고 빈 배열 `[]`과 빈 객체 `{}`는 truthy예요.

## var, let, const와 호이스팅
`var`는 함수 범위이고 선언이 끌어올려져(호이스팅) 선언 전에도 undefined로 보여요. `let`과 `const`는 블록 범위이고 선언 전에 쓰면 ReferenceError(TDZ)예요. `const`는 재할당만 막고 객체 내용은 바꿀 수 있어요(`const a = []; a.push(1)`은 가능). 기본은 `const`, 값을 바꿔야 하면 `let`, `var`는 쓰지 않는 게 현대 표준이에요. 반복문에서 `var i`를 쓰고 setTimeout 안에서 i를 쓰면 마지막 값만 보이는 고전적인 버그가 생기고 `let`은 반복마다 새 i를 만들어서 해결돼요.

## this 와 화살표 함수
일반 함수의 `this`는 어떻게 호출했는지에 따라 정해져요(`obj.fn()`이면 obj, 그냥 `fn()`이면 undefined 또는 전역). 메서드를 콜백으로 넘기면 `this`를 잃어버려요(`setTimeout(obj.fn)`). 화살표 함수는 자기 `this`가 없고 바깥 범위의 `this`를 그대로 써서 콜백에서 편해요. 대신 화살표 함수는 생성자나 객체 메서드(`this`가 필요한 곳)로 쓰기에 적합하지 않아요. `fn.bind(obj)`, `fn.call(obj, a)`, `fn.apply(obj, [a])`로 `this`를 직접 정할 수 있어요.

## 클로저
함수가 만들어진 곳의 변수를 함수가 끝난 뒤에도 기억하는 것이 클로저예요. `function counter() { let n = 0; return () => ++n; }`에서 `const c = counter(); c(); c();`는 1, 2를 돌려주고 `n`은 바깥에서 직접 건드릴 수 없어요. 이벤트 핸들러, 콜백, 데이터 은닉, 함수 만들어내는 함수에 쓰여요. 클로저가 큰 객체를 붙잡고 있으면 메모리가 해제되지 않을 수 있어요. 반복문 안에서 만든 콜백이 변수를 공유하는 문제는 `let`이나 즉시 실행 함수로 풀어요.

## Promise와 async/await
Promise는 나중에 끝날 작업의 결과예요. 상태는 대기(pending), 이행(fulfilled), 거부(rejected)예요. `fetch(url).then(r => r.json()).catch(...)`를 `async`/`await`로 쓰면 `const r = await fetch(url); const data = await r.json();`처럼 동기 코드처럼 읽혀요. 오류는 `try { ... } catch (e) { ... }`로 잡아요. 서로 상관없는 작업은 `await Promise.all([a(), b()])`로 동시에 돌려야 빨라요(`await a(); await b();`는 차례로 돌아서 느려요). `Promise.allSettled`는 일부가 실패해도 모두 끝나길 기다리고, `Promise.race`는 가장 먼저 끝난 것, `Promise.any`는 가장 먼저 성공한 것을 써요. `forEach` 안의 `await`는 기다려주지 않으니 `for...of`를 써요.

## 이벤트 루프와 비동기 순서
자바스크립트는 한 번에 하나의 호출 스택에서만 코드를 실행하고, 비동기 작업은 이벤트 루프가 나눠서 돌려요. 동기 코드가 모두 끝나면 마이크로태스크 큐(Promise의 `.then`, `await` 이후, `queueMicrotask`)를 먼저 비우고, 그다음 매크로태스크(`setTimeout`, `setInterval`, I/O, 클릭 이벤트)를 하나씩 처리해요. 그래서 `setTimeout(f, 0)`보다 `Promise.resolve().then(g)`가 먼저 실행돼요. 무거운 동기 계산은 화면과 이벤트를 막으니 Web Worker나 작업 나누기를 써요.

## 구조분해, 전개, 옵셔널 체이닝
`const { a, b: renamed, c = 1 } = obj;`, `const [x, , z, ...rest] = arr;`로 값을 풀어요. 전개 연산자 `...`는 `[...a, ...b]`, `{ ...obj, name: "새" }`처럼 복사하고 합쳐요(얕은 복사). 옵셔널 체이닝 `user?.address?.city`는 중간이 null이나 undefined면 오류 대신 undefined를 돌려줘요. `a ?? "기본"`(널 병합)은 null·undefined일 때만 기본값을 쓰고, `a || "기본"`은 0이나 빈 문자열에도 기본값을 써서 달라요. 깊은 복사는 `structuredClone(obj)`가 가장 간단해요.

## 배열 메서드 map, filter, reduce
`arr.map(x => x*2)`는 새 배열로 변환, `filter(x => x > 0)`는 조건을 만족하는 것만, `reduce((acc, x) => acc + x, 0)`은 하나의 값으로 합치기, `find`는 첫 번째 일치 원소, `some`/`every`는 하나라도/모두 만족하는지, `includes`는 포함 여부, `flat`/`flatMap`은 한 겹 펼치기예요. `sort()`는 기본이 문자열 순서라서 숫자는 `arr.sort((a, b) => a - b)`로 해야 하고 원본을 바꿔요(`toSorted()`는 복사본). `forEach`는 값을 반환하지 않고 중간에 멈출 수 없어요.

## ES 모듈 import export
`export const a = 1; export default function f() {}`로 내보내고, `import f, { a } from "./x.js"`로 가져와요. 브라우저에선 `<script type="module">`을 써요. 상대 경로는 `./`로 시작하고 Node의 ESM에선 확장자 `.js`를 적어야 해요. 동적 import는 `const m = await import("./x.js")`예요. `require()`와 `module.exports`는 구형 CommonJS 방식이에요. 순환 import는 아직 초기화 안 된 값을 읽는 버그를 만들 수 있어요.
