# Taloric 코딩 자료: 풀이 예시 (SQL과 자바스크립트)

## 풀이 예시: 부서별 평균 월급이 400 이상인 부서만 (HAVING)
문제: emp 테이블(id, name, dept, salary, boss)에서 부서별 평균 월급이 400 이상인 부서와 평균을 평균 내림차순으로 조회해요. 평균은 정수로 반올림하지 않고 그대로 두고 컬럼 이름은 dept, avg_salary 로 해요.
조건 먼저 정리해요:
1) 그룹으로 묶은 뒤의 조건이라 WHERE 가 아니라 HAVING 이에요
2) 평균 월급 내림차순
3) 조건은 "이상"(400 포함)
풀이: GROUP BY dept 로 묶고 HAVING AVG(salary) >= 400 으로 걸러요. 정렬은 ORDER BY avg_salary DESC 예요.
```sql
SELECT dept, AVG(salary) AS avg_salary
FROM emp
GROUP BY dept
HAVING AVG(salary) >= 400
ORDER BY avg_salary DESC;
```
엣지 케이스 확인: 평균이 정확히 400 인 부서도 포함돼요. WHERE 에 집계 함수를 쓰면 오류가 나요.

## 풀이 예시: 월급이 부서에서 가장 높은 사람 (동점이면 모두)
문제: emp 에서 각 부서의 최고 월급을 받는 직원의 name, dept, salary 를 dept, name 순으로 조회해요. 최고 월급이 같은 사람이 여럿이면 모두 나와야 해요.
조건 먼저 정리해요:
1) 부서마다 최고 월급자를 찾아요
2) 동점자는 전부 포함
3) 정렬은 dept 오름차순, name 오름차순
풀이: 서브쿼리로 부서별 최고 월급을 구하고 emp 와 (부서, 월급) 이 같은 행을 가져와요. 집계된 컬럼을 그냥 SELECT 에 섞으면 동점자를 놓쳐요.
```sql
SELECT e.name, e.dept, e.salary
FROM emp e
JOIN (SELECT dept, MAX(salary) AS m FROM emp GROUP BY dept) t
  ON e.dept = t.dept AND e.salary = t.m
ORDER BY e.dept, e.name;
```
엣지 케이스 확인: ops 부서는 park 과 choi 가 둘 다 300 이라 두 사람 모두 나와요.

## 풀이 예시: 주문이 한 번도 없는 직원 (LEFT JOIN 과 IS NULL)
문제: emp 와 ord(id, emp_id, amount, day) 가 있을 때 주문이 한 건도 없는 직원의 name 을 이름순으로 조회해요.
조건 먼저 정리해요:
1) 주문이 없는 직원이므로 직원 쪽을 기준으로 LEFT JOIN
2) 주문 쪽 키가 NULL 인 행만
3) 주문 테이블에만 있는 직원 번호(예: 9)는 결과와 상관없어요
풀이: emp LEFT JOIN ord ON emp.id = ord.emp_id 로 붙이고 WHERE ord.id IS NULL 로 걸러요.
```sql
SELECT e.name
FROM emp e
LEFT JOIN ord o ON e.id = o.emp_id
WHERE o.id IS NULL
ORDER BY e.name;
```
엣지 케이스 확인: ord 에 emp_id 9 처럼 직원이 없는 주문은 결과에 영향이 없어요.

## 풀이 예시: 직원과 상사 이름을 함께 (자기 자신 JOIN, 상사 없는 사람 포함)
문제: emp 의 boss 는 상사의 id 예요. 직원 name 과 상사 name 을 직원 id 순으로 조회하되 상사가 없는 직원도 나와야 해요(상사 이름은 NULL).
조건 먼저 정리해요:
1) 같은 테이블을 두 번 쓰는 셀프 조인이에요
2) 상사 없는 직원도 포함이라 LEFT JOIN
3) 컬럼 이름은 name, boss_name
풀이: emp e LEFT JOIN emp b ON e.boss = b.id 로 붙여요. INNER JOIN 이면 상사 없는 kim 이 사라져요.
```sql
SELECT e.name, b.name AS boss_name
FROM emp e
LEFT JOIN emp b ON e.boss = b.id
ORDER BY e.id;
```
엣지 케이스 확인: boss 가 NULL 인 kim 은 boss_name 이 NULL 로 나와요.

## 풀이 예시: 월급 순위 매기기 (동점은 같은 순위, 다음 순위는 건너뜀 vs 안 건너뜀)
문제: emp 의 직원을 월급 내림차순으로 순위를 매겨요. 동점이면 같은 순위이고 다음 순위는 건너뛰지 않아요(1,2,2,3). name, rank 를 순위, name 순으로 조회해요.
조건 먼저 정리해요:
1) 동점자는 같은 순위
2) 건너뛰지 않는 순위는 DENSE_RANK 예요(RANK 는 1,2,2,4)
3) 월급 내림차순
풀이: DENSE_RANK() OVER (ORDER BY salary DESC) 를 써요. 순위 매김은 윈도 함수라서 서브쿼리 없이 SELECT 에 바로 넣어요.
```sql
SELECT name, DENSE_RANK() OVER (ORDER BY salary DESC) AS rank
FROM emp
ORDER BY rank, name;
```
엣지 케이스 확인: 월급 300 이 둘(park, choi)이라 둘 다 4 위예요(kim 1, lee 2, jung 3, choi 4, park 4).

## 풀이 예시: 날짜별 매출 합계와 누적 합계 (윈도 함수)
문제: ord(id, emp_id, amount, day) 에서 day 별 amount 합계 total 과 날짜순 누적 합계 running 을 날짜순으로 조회해요.
조건 먼저 정리해요:
1) 날짜별로 먼저 묶어요
2) 누적 합계는 날짜 오름차순으로 더해 가요
3) 컬럼 이름은 day, total, running
풀이: 날짜별 합계를 서브쿼리로 만들고 SUM(total) OVER (ORDER BY day) 로 누적해요.
```sql
SELECT day, total, SUM(total) OVER (ORDER BY day) AS running
FROM (SELECT day, SUM(amount) AS total FROM ord GROUP BY day)
ORDER BY day;
```
엣지 케이스 확인: 같은 날 주문이 여러 건이어도 한 줄로 합쳐요(2024-01-02 는 50+70).

## 풀이 예시: 두 번째로 높은 월급 (없으면 NULL)
문제: emp 에서 서로 다른 월급 중 두 번째로 높은 값을 second 라는 이름으로 한 줄 조회해요. 서로 다른 월급이 하나뿐이면 NULL 이 나와야 해요.
조건 먼저 정리해요:
1) "두 번째"는 중복을 하나로 본 뒤예요
2) 결과가 없을 때 빈 결과가 아니라 NULL 한 줄
3) LIMIT/OFFSET 만 쓰면 없을 때 빈 결과가 돼요
풀이: 서브쿼리로 DISTINCT 월급을 내림차순 정렬해 OFFSET 1 LIMIT 1 로 고르고, 바깥 SELECT 로 감싸면 행이 없을 때 NULL 이 돼요.
```sql
SELECT (SELECT DISTINCT salary FROM emp ORDER BY salary DESC LIMIT 1 OFFSET 1) AS second;
```
엣지 케이스 확인: 스칼라 서브쿼리는 행이 없으면 NULL 을 돌려줘요. 300 이 두 명이어도 DISTINCT 라서 한 값으로 세요.

## 풀이 예시: 중복된 값을 가진 행 찾기 (GROUP BY 와 HAVING COUNT)
문제: emp 에서 같은 월급을 받는 직원이 둘 이상인 월급 값과 그 인원수를 월급 기준으로 조회해요. 컬럼 이름은 salary, cnt.
조건 먼저 정리해요:
1) 인원이 2명 이상인 월급만
2) 월급 오름차순
3) 집계 결과에 조건을 걸므로 HAVING
풀이: GROUP BY salary 로 묶고 HAVING COUNT(*) >= 2 로 걸러요.
```sql
SELECT salary, COUNT(*) AS cnt
FROM emp
GROUP BY salary
HAVING COUNT(*) >= 2
ORDER BY salary;
```
엣지 케이스 확인: 월급 300 만 둘이라 [300, 2] 한 줄이에요.

## 풀이 예시: 자바스크립트: 배열에서 중복 제거하되 처음 순서 유지
문제: 배열 arr 에서 중복을 없애고 처음 나온 순서를 유지하는 함수 dedupe(arr) 를 만들어요. 값은 숫자나 문자열이에요.
조건 먼저 정리해요:
1) 처음 나온 순서가 유지돼야 해요
2) 1 과 "1" 은 서로 다른 값이에요
3) 원본 배열은 바꾸지 않아요
풀이: Set 은 삽입 순서를 기억하니까 [...new Set(arr)] 로 충분해요. 원본은 그대로예요.
```javascript
function dedupe(arr) {
  return [...new Set(arr)];
}
```
엣지 케이스 확인: 객체나 배열 값은 참조 비교라 같은 모양이어도 중복으로 보지 않아요(이 문제는 원시값만).

## 풀이 예시: 자바스크립트: 배열을 key 로 묶어 객체로 만들기 (groupBy)
문제: 객체 배열 items 를 각 객체의 속성 key 값으로 묶어 { 값: [객체들] } 를 돌려주는 groupBy(items, key). 같은 그룹 안에서는 입력 순서를 유지해요.
조건 먼저 정리해요:
1) 그룹 안의 순서는 입력 순서
2) key 값은 객체의 속성 이름이에요
3) 없는 속성은 "undefined" 그룹이 돼요
풀이: reduce 로 누적 객체를 만들며 그룹 배열이 없으면 만든 뒤 push 해요.
```javascript
function groupBy(items, key) {
  return items.reduce((acc, it) => {
    (acc[it[key]] ||= []).push(it);
    return acc;
  }, {});
}
```
엣지 케이스 확인: 빈 배열이면 {}. 속성 값이 숫자여도 객체 키는 문자열이 돼요.

## 풀이 예시: 자바스크립트: 숫자 배열 정렬 (기본 sort 의 함정)
문제: 숫자 배열 nums 를 오름차순 숫자 순서로 정렬한 새 배열을 돌려주는 sortNums(nums). 원본은 바꾸지 않아요.
조건 먼저 정리해요:
1) 기본 sort() 는 문자열 순서라 [10,9,1] 이 [1,10,9] 가 돼요
2) 새 배열을 돌려주고 원본은 유지
3) 음수도 들어와요
풀이: 복사해서 정렬 함수 (a, b) => a - b 를 줘요. sort 는 원본을 바꾸기 때문에 먼저 [...nums] 로 복사해요.
```javascript
function sortNums(nums) {
  return [...nums].sort((a, b) => a - b);
}
```
엣지 케이스 확인: 정렬 함수 없이 쓰면 [10, 9, 1] 이 [1, 10, 9] 가 돼요.

## 풀이 예시: 자바스크립트: 비동기 함수 여러 개 병렬로 실행하고 모두 기다리기
문제: 값 하나를 받아 Promise 를 돌려주는 함수 task 와 배열 inputs 가 있을 때 모든 입력에 task 를 동시에 실행하고 결과를 입력 순서대로 배열로 돌려주는 async 함수 runAll(inputs, task).
조건 먼저 정리해요:
1) 끝나는 순서가 아니라 입력 순서로 결과가 나와야 해요
2) 하나씩 기다리지 않고 동시에 시작해요
3) 하나라도 실패하면 reject
풀이: inputs.map(task) 로 Promise 들을 한꺼번에 만들고 Promise.all 로 기다려요. for 안에서 await 하면 순서대로 하나씩만 돌아요.
```javascript
async function runAll(inputs, task) {
  return Promise.all(inputs.map((x) => task(x)));
}
```
엣지 케이스 확인: 가장 늦은 작업이 먼저 입력된 경우에도 결과 순서는 입력 순서예요.

## 풀이 예시: 자바스크립트: 문자열에서 단어 빈도 세기 (대소문자 무시)
문제: 문장 text 를 공백으로 나눠 소문자로 바꾼 뒤 단어별 개수를 { 단어: 개수 } 객체로 돌려주는 wordFreq(text). 빈 문자열이면 {}.
조건 먼저 정리해요:
1) 대소문자는 구분하지 않아요
2) 공백이 여러 개 이어져도 빈 단어는 세지 않아요
3) 빈 문자열은 {}
풀이: trim 한 뒤 빈 문자열이면 바로 돌려주고, /\s+/ 로 나눠요. split(" ") 만 쓰면 연속 공백에서 빈 단어가 생겨요.
```javascript
function wordFreq(text) {
  const t = text.trim().toLowerCase();
  if (!t) return {};
  const out = {};
  for (const w of t.split(/\s+/)) out[w] = (out[w] || 0) + 1;
  return out;
}
```
엣지 케이스 확인: "".split(/\s+/) 는 [""] 라서 빈 문자열을 따로 처리해야 해요.

## 풀이 예시: 자바스크립트: debounce 함수 만들기
문제: 마지막 호출 후 wait 밀리초 동안 새 호출이 없을 때만 fn 을 한 번 실행하는 함수 debounce(fn, wait) 를 만들어요. 마지막 호출의 인자를 넘겨요.
조건 먼저 정리해요:
1) 연속 호출하면 앞선 예약은 취소돼요
2) 실행은 마지막 호출 인자로 한 번
3) wait 밀리초 뒤에 실행
풀이: 클로저에 타이머 id 를 두고, 호출될 때마다 clearTimeout 한 뒤 setTimeout 으로 다시 예약해요.
```javascript
function debounce(fn, wait) {
  let id;
  return (...args) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...args), wait);
  };
}
```
엣지 케이스 확인: 타이머 id 는 반환 함수 바깥에 있어야 호출 사이에 공유돼요.

## 풀이 예시: 자바스크립트: 객체 깊은 복사 (함수 없는 JSON 형 데이터)
문제: 중첩된 객체/배열(숫자, 문자열, 불리언, null 만 포함)을 완전히 따로 움직이는 복사본으로 만드는 deepCopy(x).
조건 먼저 정리해요:
1) 복사본을 바꿔도 원본이 안 바뀌어야 해요
2) 중첩된 객체와 배열 모두
3) 함수, Date 같은 값은 없다고 가정
풀이: 값이 배열이면 map 으로, 객체면 키마다 재귀로 복사하고, 그 밖의 값은 그대로 돌려줘요. structuredClone 도 쓸 수 있지만 환경에 따라 없을 수 있어요.
```javascript
function deepCopy(x) {
  if (Array.isArray(x)) return x.map(deepCopy);
  if (x && typeof x === "object") {
    const o = {};
    for (const k of Object.keys(x)) o[k] = deepCopy(x[k]);
    return o;
  }
  return x;
}
```
엣지 케이스 확인: null 은 typeof 가 "object" 라서 x && 검사를 먼저 해야 해요.

## 풀이 예시: 자바스크립트: 두 날짜 사이의 일수 (시간대 때문에 틀리지 않게)
문제: "YYYY-MM-DD" 형식 두 문자열 사이의 일수 차이(절댓값)를 돌려주는 daysBetween(a, b). 서머타임이 있는 지역에서도 틀리지 않아야 해요.
조건 먼저 정리해요:
1) 날짜만 비교하고 시각은 쓰지 않아요
2) 로컬 시간대로 파싱하면 서머타임에 하루가 23시간이라 어긋나요
3) 절댓값
풀이: Date.UTC 로 UTC 자정 시각을 만들어 밀리초 차이를 하루(86400000)로 나눠요. UTC 에는 서머타임이 없어요.
```javascript
function daysBetween(a, b) {
  const t = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.abs(t(a) - t(b)) / 86400000;
}
```
엣지 케이스 확인: 월은 0 부터 시작이라 m - 1 을 넣어요. 같은 날이면 0.
