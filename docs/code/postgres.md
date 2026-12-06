# Taloric 코딩 자료: PostgreSQL

## PostgreSQL 특징과 psql 기본 명령
PostgreSQL(포스트그레스)은 오픈소스 관계형 데이터베이스로 표준 SQL 준수, JSONB, 배열, 확장(extension), 강한 트랜잭션이 장점이에요. 명령줄 도구 psql 접속은 `psql -h 호스트 -U 사용자 -d DB이름`이고, 안에서 `\l`(DB 목록), `\c DB`(DB 바꾸기), `\dt`(테이블 목록), `\d 테이블`(구조), `\di`(인덱스), `\du`(사용자), `\x`(세로 출력 토글), `\timing`(실행 시간 표시), `\q`(종료)를 써요. 현재 버전은 `SELECT version();`로 확인해요. Supabase도 내부는 PostgreSQL이에요.

## JSONB 사용법
`jsonb`는 JSON을 이진으로 저장해 검색과 인덱싱이 빨라요(`json`은 원문 그대로). `data->'a'`는 JSON 값, `data->>'a'`는 텍스트로 꺼내고, 경로는 `data#>>'{a,b}'`, 포함 검사는 `data @> '{"vip":true}'`, 키 존재는 `data ? 'a'`예요. 수정은 `jsonb_set(data, '{a}', '1')`, 합치기는 `||`예요. `CREATE INDEX ON t USING GIN (data)`로 포함 검색을 빠르게 하고, 특정 키만 자주 찾으면 `CREATE INDEX ON t ((data->>'user_id'))`로 표현식 인덱스를 만들어요. 자주 조건에 쓰는 값은 JSONB 안에 두기보다 별도 컬럼이 낫고, 모양이 자주 바뀌는 부가 정보에 JSONB가 알맞아요.

## 인덱스 종류
기본은 B-tree로 같음·범위·정렬에 쓰여요. Hash는 같음 비교 전용이에요. GIN은 JSONB, 배열, 전문 검색처럼 "여러 값을 담은 컬럼"에 좋고, GiST는 지리·범위 타입과 근접 검색, BRIN은 시간순으로 쌓이는 아주 큰 테이블에서 크기가 작은 대안이에요. pgvector의 HNSW와 IVFFlat은 벡터 유사도 검색용이에요. 일부 행만 색인하는 부분 인덱스(`WHERE active`)와 `CREATE INDEX CONCURRENTLY`(쓰기를 막지 않고 만들기, 트랜잭션 밖에서만)도 알아두면 좋아요.

## VACUUM과 테이블 부풀음
PostgreSQL은 UPDATE와 DELETE를 하면 옛 행 버전을 바로 지우지 않고 남겨두는 MVCC 방식이에요. 이 죽은 행을 정리하는 것이 VACUUM이고 보통 autovacuum이 자동으로 해줘요. 정리해도 파일 크기는 줄지 않고 재사용 공간이 될 뿐이라서, 크기를 실제로 줄이려면 `VACUUM FULL`(테이블 잠금, 시간 오래 걸림)이나 pg_repack이 필요해요. 오래 열려 있는 트랜잭션은 정리를 막아서 부풀음의 흔한 원인이에요. 대량 변경 뒤에는 `ANALYZE`로 통계를 갱신해야 쿼리 계획이 좋아져요. 크기 확인은 `pg_size_pretty(pg_total_relation_size('테이블'))`예요.

## 행 수준 보안 RLS
Row Level Security는 같은 테이블에서도 사용자마다 볼 수 있는 행을 제한해요. `ALTER TABLE t ENABLE ROW LEVEL SECURITY;` 후 정책을 만들어요: `CREATE POLICY own ON t FOR SELECT USING (user_id = auth.uid());`. 정책이 하나도 없으면 일반 사용자는 아무 행도 못 봐요. Supabase에서는 브라우저가 쓰는 공개(anon) 키로 DB에 직접 접근하므로 RLS가 사실상 유일한 보호막이에요. 서비스 롤 키(관리자 키)는 RLS를 우회하니 서버에서만 쓰고 절대 클라이언트에 노출하면 안 돼요.

## timestamptz와 날짜 시간 타입
`timestamp`는 시간대 정보가 없고 `timestamptz`(timestamp with time zone)는 입력 시각을 UTC로 저장하고 보여줄 때 세션 시간대로 바꿔요. 서비스에서는 거의 항상 `timestamptz`를 쓰는 것이 안전해요. 기본값은 `DEFAULT now()`, 한국 시간으로 보기는 `ts AT TIME ZONE 'Asia/Seoul'`이에요. 날짜만은 `date`, 기간은 `interval`이에요. 날짜를 문자열로 저장하면 정렬·계산이 어려워지니 피해요.

## serial과 identity, UUID
자동 증가 기본키는 예전에 `serial`/`bigserial`을 썼고, 표준에 맞는 최신 방식은 `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`예요. 행 수가 많아질 수 있으면 `int`(약 21억 한도) 대신 `bigint`를 써요. UUID는 `gen_random_uuid()`로 만들고 추측이 어렵고 여러 서버에서 충돌 없이 만들 수 있지만 크기가 크고 무작위라 인덱스 지역성이 떨어져요. 시간 순서가 있는 UUID(v7)는 이를 보완해요. 번호를 공개 주소에 그대로 쓰면 개수가 노출될 수 있어요.

## 배열, 전문 검색, 확장
`int[]`, `text[]` 같은 배열 컬럼, `= ANY(arr)`, `arr @> ARRAY[1]`로 검색해요. 전문 검색은 `to_tsvector('simple', text) @@ plainto_tsquery('simple', '검색어')`와 GIN 인덱스예요(한국어는 형태소 분석기가 기본에 없어서 한계가 있어요). 부분 일치는 `pg_trgm` 확장과 GIN 인덱스로 `LIKE '%단어%'`도 빠르게 할 수 있어요. 확장 설치는 `CREATE EXTENSION pgvector;`처럼 하고 `vector` 타입과 `<=>`(코사인 거리) 연산자로 임베딩 유사도 검색을 해요.

## 연결 수 한계와 커넥션 풀
PostgreSQL은 연결 하나마다 프로세스(메모리)를 쓰기 때문에 `max_connections`(기본 100)가 작아서, 서버리스나 요청마다 새 연결을 열면 금방 바닥나요. 해결은 PgBouncer 같은 커넥션 풀러예요. 트랜잭션 풀링 모드에서는 세션 단위 기능(준비된 문장 일부, `SET`, advisory lock)이 깨질 수 있어요. Supabase는 풀러 주소(포트 6543)를 따로 제공해요. 앱 쪽 풀 크기는 DB 한도와 서버 대수를 곱해서 정해요. 연결 상태는 `SELECT * FROM pg_stat_activity;`로 봐요.

## 백업과 마이그레이션
논리 백업은 `pg_dump -Fc DB > 파일`, 복원은 `pg_restore -d DB 파일`이에요. 스키마 변경은 번호가 붙은 마이그레이션 파일로 버전 관리해서 모든 환경에 같은 순서로 적용해요. 운영 중 큰 테이블 변경은 잠금을 조심해요: 컬럼 추가는 기본값 없이 하면 빠르고, 인덱스는 `CONCURRENTLY`, NOT NULL 추가는 먼저 `CHECK ... NOT VALID`로 시작해서 나중에 `VALIDATE`하는 식으로 서비스 중단을 피해요. 배포 전에 복구 연습까지 해둬야 백업이 믿을 만해요.
