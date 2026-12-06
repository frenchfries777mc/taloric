# Taloric 코딩 자료: Go, Rust, C/C++, Kotlin 입문

## Go 언어 특징과 기본 문법
Go(고)는 구글이 만든 컴파일 언어로 문법이 단순하고 빌드가 빠르며 고루틴 기반 동시성이 강점이라 서버, 클라우드 도구, CLI에 많이 써요(Docker, Kubernetes가 Go로 만들어졌어요). 실행 파일 하나로 배포돼요. 변수는 `var x int = 1`이나 함수 안에서 짧게 `x := 1`, 함수는 `func add(a, b int) int { return a + b }`이고 여러 값을 반환할 수 있어요. 예외 대신 오류를 값으로 반환해서 `v, err := f(); if err != nil { return err }`로 처리해요. 사용하지 않는 변수나 import는 컴파일 오류예요. `go run main.go`, `go build`, `go test ./...`, `go mod init`(모듈), `gofmt`(자동 정렬)가 기본이에요.

## Go 고루틴과 채널
`go f()`로 함수를 고루틴(아주 가벼운 실행 단위)으로 실행해요. 고루틴끼리 데이터를 주고받는 통로가 채널이에요: `ch := make(chan int); go func(){ ch <- 1 }(); v := <-ch`. "메모리를 공유해서 통신하지 말고 통신으로 메모리를 공유하라"가 Go의 철학이에요. `sync.WaitGroup`으로 고루틴이 끝나길 기다리고, `sync.Mutex`로 공유 데이터를 보호하고, `select`로 여러 채널을 기다리고, `context.Context`로 취소와 시간 제한을 전파해요. 버퍼 없는 채널은 받는 쪽이 없으면 보내는 쪽이 멈춰서 데드락이 날 수 있어요. 고루틴이 끝나지 않고 쌓이면 누수가 생겨요.

## Go 슬라이스, 맵, 구조체, 인터페이스
슬라이스 `[]int{1,2,3}`는 배열 위의 가변 길이 뷰이고 `append(s, 4)`로 늘려요(결과를 다시 받아야 해요). 슬라이스를 자르면 같은 배열을 공유해서 한쪽 수정이 다른 쪽에 보일 수 있어요. 맵 `map[string]int{}`은 순서가 없고 없는 키를 읽으면 0값이 나와서 `v, ok := m["k"]`로 확인해요. 구조체는 `type User struct { Name string; Age int }`이고 메서드는 `func (u User) Hello() string`처럼 리시버로 붙여요(값을 바꾸려면 포인터 리시버 `*User`). 인터페이스는 메서드 목록만 맞으면 자동으로 구현되는 덕 타이핑이라 `implements`가 없어요. nil 맵에 쓰면 패닉이 나요.

## Rust 소유권과 빌림 (borrow checker)
Rust(러스트)는 가비지 컬렉터 없이 메모리 안전을 컴파일 때 보장하는 시스템 언어예요. 핵심 규칙: ① 값에는 소유자가 하나 ② 소유자가 범위를 벗어나면 값이 해제 ③ 소유권은 이동(move)될 수 있고 이동한 뒤의 변수는 쓸 수 없어요. 소유권을 넘기지 않고 빌리려면 참조 `&x`(읽기, 여러 개 가능)나 `&mut x`(쓰기, 동시에 하나만, 읽기 참조와 동시 불가)를 써요. 이 규칙으로 데이터 경쟁과 해제 후 사용 같은 버그를 컴파일 단계에서 막지만 처음엔 "borrow checker" 오류와 씨름하게 돼요. 변수는 기본이 불변이고 `let mut`으로 가변이에요. 빌드 도구는 `cargo`(`cargo new`, `cargo run`, `cargo build --release`, `cargo test`)예요.

## Rust 오류 처리와 타입
Rust는 예외가 없고 `Result<T, E>`(성공 `Ok(v)` 또는 실패 `Err(e)`)와 `Option<T>`(`Some(v)` 또는 `None`)로 표현해요. `?` 연산자는 오류면 바로 반환해서 `let text = std::fs::read_to_string(path)?;`처럼 간단히 써요. `unwrap()`은 실패하면 패닉이라 예제나 시험용에만 쓰고 실제 코드는 `match`나 `?`, `unwrap_or`로 처리해요. `match`는 모든 경우를 다뤄야 컴파일돼요. 구조체 `struct`, 열거형 `enum`(값을 담을 수 있음), 트레이트 `trait`(인터페이스 같은 것), 제네릭, 수명(lifetime) `'a`가 핵심이고 문자열은 `String`(소유)과 `&str`(빌린 조각)이 달라요.

## C 언어 기본: 포인터와 메모리
C는 하드웨어에 가까운 컴파일 언어로 운영체제, 임베디드, 게임 엔진의 기반이에요. 포인터는 메모리 주소를 담는 변수예요: `int x = 5; int *p = &x; *p = 6;`(`&`는 주소, `*`는 가리키는 값). 배열 이름은 첫 원소의 주소처럼 쓰이고 문자열은 끝에 `'\0'`이 붙은 `char` 배열이에요. 동적 메모리는 `malloc(크기)`로 할당하고 반드시 `free()`로 해제해야 해서, 해제 안 하면 누수, 해제 후 쓰면 위험한 동작, 범위를 넘어 쓰면 버퍼 오버플로(대표 보안 취약점)가 나요. 컴파일은 `gcc main.c -o main -Wall`이고 `valgrind`나 `-fsanitize=address`로 메모리 오류를 찾아요. 배열 범위 검사를 자동으로 해주지 않아요.

## C++ 핵심: 클래스, STL, 스마트 포인터
C++은 C에 객체지향과 템플릿을 더한 언어로 게임, 고성능 계산, 코딩 테스트에 많이 써요. 표준 템플릿 라이브러리(STL): `vector`(동적 배열), `string`, `map`/`unordered_map`, `set`, `queue`, `stack`, `priority_queue`, 알고리즘 `sort`, `find`, `lower_bound`가 있어요. 참조 `int&`로 복사 없이 넘기고, 현대 C++은 `new`/`delete` 대신 스마트 포인터 `unique_ptr`(단독 소유), `shared_ptr`(공유 소유)와 RAII(자원을 객체 수명에 묶어 자동 해제)를 써요. 코딩 테스트에서는 `ios::sync_with_stdio(false); cin.tie(nullptr);`로 입출력을 빠르게 해요. 정의되지 않은 동작(UB)은 컴파일러가 아무 일이나 할 수 있어서 위험해요.

## Kotlin 입문
Kotlin(코틀린)은 JVM에서 도는 현대적인 언어로 안드로이드 공식 언어예요. 자바와 완전히 호환되고 간결해요. `val x = 1`(불변)과 `var y = 2`(가변), 함수 `fun add(a: Int, b: Int) = a + b`, 널 안전성이 핵심이라 `String`은 null이 못 되고 `String?`만 null 가능하며 `s?.length`, `s ?: "기본값"`으로 다뤄요. 데이터 클래스 `data class User(val name: String)`는 `equals`, `toString`, `copy`를 자동 생성해요. 컬렉션 함수 `map`, `filter`, 확장 함수, `when`(강력한 switch), 코루틴(`suspend` 함수와 `launch`)으로 비동기를 쉽게 써요. 스프링 서버 개발에도 많이 써요.
