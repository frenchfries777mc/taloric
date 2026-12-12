# Taloric 코딩 자료: 자바

## 자바 실행 구조: JDK, JRE, JVM
자바 소스(.java)는 `javac`로 바이트코드(.class)로 컴파일되고, JVM(자바 가상 머신)이 이를 실행해서 운영체제와 상관없이 같은 코드가 돌아요("한 번 작성하면 어디서나 실행"). JDK는 개발 도구(javac, jar 등)와 JRE를 모두 포함한 개발 키트이고, JRE는 실행 환경이에요(최근엔 JDK만 배포하는 게 일반적). 실행은 `javac Main.java` 후 `java Main`, 또는 `java Main.java`(단일 파일 바로 실행)예요. LTS 버전(8, 11, 17, 21, 25 등)을 서비스에 많이 써요. 진입점은 `public static void main(String[] args)`예요.

## 기본 자료형과 참조형
기본형(primitive) 8개: `byte, short, int, long, float, double, char, boolean`이고 정수 기본은 `int`(약 ±21억), 큰 수는 `long`(숫자 뒤 `L`)이에요. 그 외는 모두 참조형(객체)이에요: `String`, 배열, 클래스. 기본형은 값이 변수에 직접 들어가고 참조형은 객체의 주소가 들어가요. 컬렉션에는 기본형 대신 래퍼 클래스(`Integer`, `Long`, `Double`)를 써요(오토박싱). `Integer` 두 개를 `==`로 비교하면 값이 아니라 참조를 비교해서 -128~127 밖에서는 false일 수 있으니 `equals`를 써요. 정수 나눗셈은 소수점이 버려지고(`7/2`는 3) `int` 연산은 넘치면 조용히 음수로 돌아가요(오버플로).

## String의 특징
`String`은 불변(immutable)이라 한 번 만들면 바꿀 수 없고, `+`로 이어 붙이면 매번 새 객체가 생겨요. 반복문 안에서 많이 이어 붙일 땐 `StringBuilder`를 써요(`append`, `toString`). 문자열 내용 비교는 `s1.equals(s2)`이고 `==`는 같은 객체인지를 비교해서 틀린 결과가 나올 수 있어요. 자주 쓰는 메서드: `length()`, `charAt(i)`, `substring(a, b)`, `indexOf`, `split(",")`, `trim()`/`strip()`, `toUpperCase()`, `String.join`, `String.format("%d명", n)`. 자바 15 이상은 텍스트 블록 `"""..."""`을 써요.

## 클래스, 객체, 상속, 인터페이스
`class Dog extends Animal implements Pet { ... }`처럼 클래스는 하나만 상속(`extends`)하고 인터페이스는 여럿을 구현(`implements`)해요. 접근 제어자: `public`(어디서나), `protected`(같은 패키지와 자식), 기본(같은 패키지), `private`(클래스 안). 필드는 보통 `private`으로 감추고 getter/setter로 접근해요(캡슐화). 오버라이딩(`@Override`)은 부모 메서드를 자식이 다시 정의하고 오버로딩은 같은 이름에 매개변수가 다른 메서드예요. 추상 클래스는 일부만 구현된 클래스이고 인터페이스는 기본적으로 구현 규약이에요(기본 메서드 `default`도 가능). 자바 16 이상의 `record`는 불변 데이터 클래스를 한 줄로 만들어요: `record Point(int x, int y) {}`.

## equals와 hashCode
두 객체가 같은지 비교하려고 `equals`를 재정의하면 `hashCode`도 반드시 같이 재정의해야 해요. 규칙은 "equals가 true인 두 객체는 hashCode가 같아야 한다"예요. 안 그러면 `HashMap`의 키나 `HashSet`의 원소로 쓸 때 같은 값인데도 못 찾는 버그가 생겨요. 구현은 `Objects.equals(a, b)`와 `Objects.hash(필드...)`나 IDE 자동 생성, `record`를 써요. 키로 쓰는 객체의 필드를 맵에 넣은 뒤 바꾸면 해시 위치가 틀어져서 찾을 수 없게 되니 키는 불변으로 둬요.

## 컬렉션 프레임워크
`List`(순서 있고 중복 허용: `ArrayList` 접근 빠름, `LinkedList` 삽입 삭제), `Set`(중복 없음: `HashSet` 순서 없음, `LinkedHashSet` 삽입 순서, `TreeSet` 정렬), `Map`(키-값: `HashMap`, `LinkedHashMap`, `TreeMap` 키 정렬), `Queue`/`Deque`(`ArrayDeque`, `PriorityQueue`)가 기본이에요. 변수 타입은 인터페이스로 선언해요(`List<String> a = new ArrayList<>();`). 불변 컬렉션은 `List.of(1, 2)`, `Map.of(k, v)`예요. 순회 중 `list.remove`를 하면 `ConcurrentModificationException`이 나서 `Iterator.remove`나 `removeIf`를 써요. 여러 스레드가 함께 쓰면 `ConcurrentHashMap` 같은 동시성 컬렉션을 써요.

## 제네릭과 null 처리
제네릭 `List<String>`은 컴파일 시 타입 안정성을 줘요. 타입 소거(type erasure) 때문에 실행 시에는 타입 정보가 사라져서 `new T()`나 `instanceof List<String>`은 못 써요. `null`을 가진 변수에 메서드를 부르면 `NullPointerException`이 나는데, `Optional<T>`로 값 없음을 표현하고(`Optional.ofNullable(x).orElse("기본")`), `Objects.requireNonNull`로 일찍 검사하고, 빈 컬렉션을 null 대신 돌려주는 습관이 도움돼요. `Optional`은 반환 타입에 쓰고 필드나 매개변수에는 보통 쓰지 않아요.

## 스트림과 람다
람다 `(a, b) -> a + b`와 스트림으로 컬렉션을 선언적으로 처리해요: `names.stream().filter(n -> n.length() > 2).map(String::toUpperCase).sorted().collect(Collectors.toList())`(자바 16부터 `.toList()`). 자주 쓰는 연산: `filter`, `map`, `flatMap`, `sorted`, `distinct`, `limit`, `reduce`, `count`, `anyMatch`, `Collectors.groupingBy`, `joining`. 스트림은 한 번만 소비할 수 있고 최종 연산(collect, forEach 등)이 불려야 실행돼요. 단순 반복에는 일반 for문이 더 빠르고 읽기 쉬운 경우도 많아요. 순차 `stream()` 대신 `parallelStream()`은 항상 빨라지지 않아요.

## 예외 처리
`try { ... } catch (IOException e) { ... } finally { ... }`이에요. 체크 예외(`IOException`처럼 컴파일러가 처리나 `throws` 선언을 강제)와 언체크 예외(`RuntimeException` 계열: `NullPointerException`, `IllegalArgumentException`)가 있어요. 자원은 try-with-resources로 자동 닫아요: `try (var in = Files.newBufferedReader(path)) { ... }`. 예외를 빈 catch로 삼키지 말고 로그를 남기거나 다시 던져요. 원인을 보존하려면 `throw new MyException("메시지", e)`처럼 원인(cause)을 넘겨요. `Error`(OutOfMemoryError 등)는 보통 잡지 않아요.

## 가비지 컬렉션과 메모리
자바는 더 이상 참조되지 않는 객체를 가비지 컬렉터(GC)가 자동으로 회수해요. 메모리는 스택(지역 변수, 메서드 호출)과 힙(객체)으로 나뉘고, 힙은 젊은 세대(Young)와 오래된 세대(Old)로 나눠 관리해요. 메모리 누수는 의도치 않게 참조가 남는 경우(정적 컬렉션에 계속 추가, 해제 안 한 리스너, 닫지 않은 자원)에 생겨요. `OutOfMemoryError`가 나면 힙 크기 `-Xmx2g`와 힙 덤프로 원인을 봐요. GC 종류(G1 기본, ZGC 등)는 지연 시간 요구에 맞춰 선택해요. `System.gc()`로 강제하려 하지 않아요.

## 빌드 도구와 스프링 개요
빌드와 의존성 관리는 Maven(`pom.xml`)이나 Gradle(`build.gradle`)을 써요. Maven 기본 명령: `mvn clean package`(빌드), `mvn test`. 스프링(Spring)은 가장 널리 쓰는 자바 서버 프레임워크이고 스프링 부트(Spring Boot)는 설정을 자동화해서 `@SpringBootApplication` 한 클래스로 서버를 시작해요. 핵심 개념은 의존성 주입(DI): `@Component`, `@Service`, `@Repository`로 객체(빈)를 등록하면 컨테이너가 생성자로 주입해주고, `@RestController`와 `@GetMapping("/users")`로 API를 만들어요. 데이터베이스는 JPA/Hibernate나 MyBatis를 많이 써요.

## 멀티스레드와 동기화
스레드는 `Thread`나 `ExecutorService`(스레드 풀)로 실행해요: `executor.submit(() -> ...)`. 여러 스레드가 같은 변수를 바꾸면 경쟁 상태(race condition)가 생겨서 `synchronized`, `ReentrantLock`, `AtomicInteger` 같은 원자적 클래스, 동시성 컬렉션으로 보호해요. `volatile`은 변수 변경이 다른 스레드에 즉시 보이게 하지만 `count++` 같은 복합 연산의 원자성은 보장하지 않아요. 비동기 결과는 `CompletableFuture`로 연결하고, 자바 21의 가상 스레드(virtual thread)는 입출력 대기가 많은 서버에서 스레드를 아주 싸게 만들어줘요. 데드락은 여러 락을 서로 반대 순서로 잡을 때 생겨요.
