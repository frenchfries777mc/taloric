# Taloric 코딩 자료: SQL 기초와 심화

## SELECT 문 기본 문법과 실행 순서
`SELECT 컬럼 FROM 테이블 WHERE 조건 GROUP BY 컬럼 HAVING 집계조건 ORDER BY 컬럼 LIMIT n`처럼 써요. 하지만 실제 처리 순서는 FROM(JOIN) → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT예요. 그래서 WHERE에서는 SELECT에서 붙인 별칭을 쓸 수 없고 ORDER BY에서는 쓸 수 있어요(대부분의 DB). `SELECT *`는 편하지만 필요한 컬럼만 적는 게 빠르고 안전해요. `SELECT DISTINCT 컬럼`은 중복을 제거하고, `AS`로 별칭을 붙여요.

## WHERE 조건 연산자
비교 `=, <>(또는 !=), <, >, <=, >=`, 논리 `AND, OR, NOT`, 범위 `BETWEEN 1 AND 10`(양 끝 포함), 목록 `IN ('a','b')`, 패턴 `LIKE '김%'`(%는 임의 길이, _는 한 글자), NULL 확인 `IS NULL`/`IS NOT NULL`이에요. AND가 OR보다 먼저 계산되니 섞을 땐 괄호를 써요. `LIKE '%단어%'`처럼 앞에 %가 있으면 일반 인덱스를 못 써서 느려요. 대소문자 구분 없는 검색은 PostgreSQL에서 `ILIKE`를 써요. 문자열은 작은따옴표, 식별자는 큰따옴표(PostgreSQL)나 백틱(MySQL)이에요.

## NULL의 함정
NULL은 "값이 없음/모름"이라서 `= NULL`은 항상 참이 아니에요. 반드시 `IS NULL`을 써야 해요. NULL이 낀 비교와 계산은 NULL이 되고(`1 + NULL`은 NULL, `NULL = NULL`도 NULL) WHERE는 참인 행만 남겨요. `COUNT(*)`는 행 수, `COUNT(컬럼)`은 NULL이 아닌 값만 세요. `SUM`, `AVG`는 NULL을 건너뛰어요. 대체값은 `COALESCE(a, 0)`이에요. `NOT IN (서브쿼리)`는 서브쿼리 결과에 NULL이 하나라도 있으면 아무 행도 안 나오는 함정이 있어서 `NOT EXISTS`가 안전해요.

## JOIN 종류
`INNER JOIN`은 양쪽에 모두 짝이 있는 행만, `LEFT JOIN`은 왼쪽 테이블 행을 모두 남기고 짝이 없으면 오른쪽 컬럼이 NULL, `RIGHT JOIN`은 반대, `FULL OUTER JOIN`은 양쪽 모두, `CROSS JOIN`은 모든 조합(곱집합)이에요. `SELECT u.name, o.total FROM users u LEFT JOIN orders o ON o.user_id = u.id`처럼 ON에 연결 조건을 써요. LEFT JOIN 후 오른쪽 테이블 컬럼을 WHERE에서 조건으로 걸면 INNER JOIN처럼 바뀌니, 오른쪽 조건은 ON에 쓰세요. "주문 없는 사용자"는 LEFT JOIN 후 `WHERE o.id IS NULL`이에요.

## GROUP BY, HAVING, 집계 함수
집계 함수는 `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`예요. `SELECT dept, COUNT(*), AVG(salary) FROM emp GROUP BY dept`처럼 그룹별로 계산해요. GROUP BY에 없는 일반 컬럼을 SELECT에 쓰면 오류(MySQL은 설정에 따라 허용)예요. WHERE는 그룹 만들기 전 행을 거르고 HAVING은 집계 결과를 걸러요: `HAVING COUNT(*) >= 5`. `COUNT(DISTINCT 컬럼)`은 중복 없는 개수예요. PostgreSQL의 `FILTER (WHERE ...)`나 `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`로 조건부 집계를 해요.

## 서브쿼리와 CTE(WITH)
서브쿼리는 쿼리 안의 쿼리예요: `WHERE price > (SELECT AVG(price) FROM items)`. `EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id)`는 존재 여부 확인에 효율적이에요. CTE는 `WITH recent AS (SELECT ... ) SELECT ... FROM recent`처럼 쿼리에 이름을 붙여 읽기 쉽게 해요. 재귀 CTE(`WITH RECURSIVE`)는 트리나 계층 구조(조직도, 댓글 대댓글)를 따라가는 데 써요. 복잡한 쿼리는 CTE로 단계를 나누면 디버깅이 쉬워요.

## 윈도우 함수
윈도우 함수는 행을 합치지 않고 각 행에 그룹 계산 결과를 붙여요. `ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC)`는 부서별 순번, `RANK()`는 동점이면 같은 순위(다음 순위는 건너뜀), `DENSE_RANK()`는 건너뛰지 않음, `LAG(col)`/`LEAD(col)`은 이전/다음 행 값, `SUM(x) OVER (ORDER BY day)`는 누적 합계예요. "부서별 상위 3명"은 `ROW_NUMBER()`를 서브쿼리나 CTE로 감싼 뒤 `WHERE rn <= 3`로 걸러요. 윈도우 함수는 WHERE에서 바로 쓸 수 없어요.

## INSERT, UPDATE, DELETE와 UPSERT
`INSERT INTO t (a, b) VALUES (1, 'x'), (2, 'y')`, `UPDATE t SET b = 'z' WHERE id = 1`, `DELETE FROM t WHERE id = 1`이에요. UPDATE와 DELETE에서 WHERE를 빼면 전체 행이 바뀌니 먼저 같은 WHERE로 SELECT해서 확인하고 트랜잭션 안에서 실행하는 습관이 좋아요. 지우되 구조는 남기는 `TRUNCATE`는 훨씬 빠르지만 되돌리기 어려워요. 있으면 갱신하고 없으면 넣기(UPSERT)는 PostgreSQL `INSERT ... ON CONFLICT (id) DO UPDATE SET ...`, MySQL `ON DUPLICATE KEY UPDATE`, 표준 `MERGE`예요. PostgreSQL은 `RETURNING *`으로 바뀐 행을 바로 받아요.

## 트랜잭션과 ACID
트랜잭션은 여러 SQL을 하나의 작업 단위로 묶어 전부 성공하거나 전부 취소되게 해요. `BEGIN; UPDATE ...; UPDATE ...; COMMIT;`, 취소는 `ROLLBACK`이에요. ACID는 원자성(Atomicity), 일관성(Consistency), 격리성(Isolation), 지속성(Durability)이에요. 계좌 이체처럼 출금과 입금이 함께 성공해야 하는 작업에 필수예요. 트랜잭션을 길게 열어두면 락이 오래 잡혀서 다른 요청이 막히니 짧게 유지해요.

## 트랜잭션 격리 수준
격리 수준이 낮을수록 빠르지만 이상 현상이 생겨요. Read Uncommitted는 커밋 안 된 값도 읽어요(더티 리드). Read Committed(PostgreSQL 기본)는 커밋된 값만 읽지만 같은 쿼리를 다시 하면 결과가 달라질 수 있어요(반복 불가능 읽기). Repeatable Read(MySQL InnoDB 기본)는 트랜잭션 내내 같은 스냅샷을 봐요(팬텀 리드는 DB마다 달라요). Serializable은 순서대로 실행한 것과 같은 결과를 보장하지만 충돌 시 재시도가 필요해요. 재고 차감 같은 경쟁 상황은 `SELECT ... FOR UPDATE`로 행을 잠그거나 `UPDATE stock SET n = n - 1 WHERE n > 0`처럼 한 문장으로 원자적으로 처리해요.

## 인덱스 기본
인덱스는 책의 색인처럼 검색을 빠르게 하는 별도 구조(대개 B-tree)예요. `CREATE INDEX idx_user_email ON users(email)`. WHERE, JOIN, ORDER BY에 자주 쓰는 컬럼에 만들어요. 대가는 INSERT/UPDATE가 느려지고 저장 공간이 늘어난다는 점이라 무조건 많이 만들면 안 돼요. 여러 컬럼 인덱스는 순서가 중요해서 `(a, b)` 인덱스는 a로 찾기와 a+b로 찾기에는 쓰이지만 b만으로는 못 써요(왼쪽부터). 컬럼에 함수를 씌우거나(`WHERE LOWER(email) = ...`), 타입이 다르거나, 앞이 %인 LIKE면 인덱스를 못 타요. `UNIQUE` 인덱스는 중복을 막아요. 데이터가 적거나 값 종류가 적은 컬럼(성별 등)은 효과가 적어요.

## EXPLAIN으로 쿼리 계획 보기
`EXPLAIN SELECT ...`는 DB가 쿼리를 어떻게 실행할지 보여주고, PostgreSQL의 `EXPLAIN ANALYZE`는 실제로 실행해서 걸린 시간과 행 수를 보여줘요(UPDATE 같은 건 실제로 실행되니 주의). Seq Scan(전체 훑기)이 큰 테이블에서 나오면 인덱스를 의심하고, Index Scan이나 Index Only Scan이면 인덱스를 쓴 거예요. 예상 행 수와 실제 행 수가 크게 다르면 통계가 낡은 거라 `ANALYZE`를 해요. 느린 쿼리는 추측 말고 EXPLAIN부터 보세요.

## 정규화와 키
정규화는 데이터 중복을 줄여 이상 현상을 막는 설계예요. 1정규형은 한 칸에 값 하나, 2정규형은 기본키 일부에만 의존하는 컬럼 제거, 3정규형은 기본키가 아닌 컬럼에 의존하는 컬럼 제거예요. 기본키(PK)는 행을 유일하게 식별(NULL 불가), 외래키(FK)는 다른 테이블의 PK를 참조해서 정합성을 지켜요(`REFERENCES users(id) ON DELETE CASCADE`). 읽기 성능을 위해 일부러 중복을 두는 것을 반정규화라고 해요. 다대다 관계는 연결 테이블(조인 테이블)로 풀어요.

## 페이지네이션과 정렬
`LIMIT 20 OFFSET 40`은 간단하지만 OFFSET이 클수록 앞 행을 모두 읽고 버려서 느려져요. 큰 목록은 마지막으로 본 값 기준으로 이어 받는 키셋(커서) 방식이 좋아요: `WHERE id < :last_id ORDER BY id DESC LIMIT 20`. ORDER BY에 유일한 값이 없으면 같은 값 사이 순서가 매번 다를 수 있으니 `ORDER BY created_at DESC, id DESC`처럼 보조 기준을 넣어요. NULL 정렬 위치는 DB마다 달라서 PostgreSQL은 `NULLS LAST`로 지정해요.

## CASE, UNION, 문자열·날짜 함수
`CASE WHEN score >= 90 THEN 'A' WHEN score >= 80 THEN 'B' ELSE 'C' END`로 조건 분기를 해요. `UNION`은 두 결과를 합치며 중복을 제거하고 `UNION ALL`은 중복을 그대로 둬서 더 빨라요(컬럼 수와 타입이 같아야 해요). 문자열: `CONCAT`/`||`, `SUBSTRING`, `LENGTH`, `TRIM`, `REPLACE`, `UPPER`. 날짜: PostgreSQL `NOW()`, `CURRENT_DATE`, `date_trunc('month', ts)`, `ts + INTERVAL '7 days'`, `EXTRACT(year FROM ts)`예요. 날짜 범위는 `>= '2026-01-01' AND < '2026-02-01'`처럼 끝을 미포함으로 쓰는 게 시간 값이 있어도 안전해요.

## SQL 인젝션 막기
사용자 입력을 문자열로 이어 붙여 SQL을 만들면(`"... WHERE name = '" + input + "'"`) `' OR '1'='1` 같은 입력으로 쿼리가 조작돼요. 해결은 파라미터 바인딩(준비된 문장)이에요: `db.query("SELECT * FROM users WHERE id = $1", [id])`, `?` 자리표시자, ORM의 쿼리 빌더가 이를 써요. 테이블·컬럼 이름처럼 바인딩이 안 되는 부분은 허용 목록(화이트리스트)으로 검사해요. 이스케이프를 직접 구현하지 말고, DB 계정 권한은 최소한으로 줘요.
