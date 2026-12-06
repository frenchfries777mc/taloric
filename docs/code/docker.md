# Taloric 코딩 자료: Docker

## Docker 이미지와 컨테이너 개념
Docker는 앱과 실행 환경(라이브러리, 설정)을 하나로 묶어 어디서나 같게 실행하게 해주는 컨테이너 도구예요. 이미지(image)는 읽기 전용 설계도(층층이 쌓인 파일 묶음), 컨테이너(container)는 이미지를 실행한 격리된 프로세스예요. 같은 이미지로 컨테이너를 여러 개 띄울 수 있고, 컨테이너를 지우면 안에서 쓴 데이터도 사라져요(볼륨에 저장하지 않았다면). 가상 머신과 달리 호스트 운영체제의 커널을 공유해서 가볍고 빨라요. 이미지는 Docker Hub 같은 레지스트리에서 `docker pull`로 받아요.

## 자주 쓰는 docker 명령
`docker run -d --name web -p 8080:80 nginx`는 백그라운드(-d)로 실행하고 호스트 8080을 컨테이너 80에 연결해요. `docker ps`(실행 중 목록, `-a`는 모두), `docker logs -f 이름`(로그 따라 보기), `docker exec -it 이름 sh`(컨테이너 안에서 셸 열기), `docker stop`/`start`/`restart`, `docker rm`(컨테이너 삭제), `docker images`, `docker rmi`(이미지 삭제), `docker build -t 이름:태그 .`, `docker inspect`(자세한 정보)예요. `--rm`을 붙이면 종료 때 컨테이너를 자동 삭제해요. 환경변수는 `-e KEY=값`, 파일로는 `--env-file .env`예요.

## Dockerfile 기본 명령어
```
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
```
`FROM`은 바탕 이미지, `WORKDIR`는 작업 폴더, `COPY`는 파일 복사, `RUN`은 빌드 중 명령 실행(이미지 층이 하나 생김), `ENV`는 환경변수, `EXPOSE`는 포트 안내(실제 공개는 `-p`), `CMD`는 기본 실행 명령, `ENTRYPOINT`는 고정 실행 파일(CMD가 그 인자가 됨)이에요. 명령은 `["node","a.js"]`처럼 배열(exec 형식)로 쓰면 종료 신호(SIGTERM)가 앱에 바로 전달돼요.

## 빌드 캐시와 이미지 크기 줄이기
Docker는 Dockerfile의 각 줄을 층으로 캐시하고, 어느 한 줄의 입력이 바뀌면 그 아래 층은 모두 다시 만들어요. 그래서 거의 안 바뀌는 것(`package.json` 복사와 의존성 설치)을 먼저, 자주 바뀌는 소스 복사를 나중에 두면 빌드가 빨라요. `.dockerignore`에 `node_modules`, `.git`, `.env`를 적어서 불필요한 파일과 비밀 값이 이미지에 들어가지 않게 해요. 바탕 이미지는 `-slim`이나 `alpine`처럼 작은 것을 쓰고, `RUN apt-get update && apt-get install -y ... && rm -rf /var/lib/apt/lists/*`처럼 한 줄에서 정리해요(지워도 앞 층에 남으니까요).

## 멀티스테이지 빌드
빌드에 필요한 도구(컴파일러, 개발 의존성)를 최종 이미지에 안 넣는 방법이에요.
```
FROM node:22 AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
```
앞 단계에서 빌드하고 뒷 단계로 결과물만 `COPY --from`으로 가져가서 이미지가 훨씬 작고 안전해져요. Go나 Rust처럼 실행 파일 하나가 나오는 언어는 최종 이미지를 아주 작은 것(`scratch`, distroless)으로 써요.

## 볼륨과 바인드 마운트
컨테이너 안의 데이터는 컨테이너가 지워지면 사라져서, 남겨야 할 데이터(DB 파일, 업로드)는 볼륨에 둬요. 이름 있는 볼륨: `docker run -v pgdata:/var/lib/postgresql/data postgres`는 Docker가 관리하는 저장소고, 바인드 마운트 `-v $(pwd):/app`은 호스트 폴더를 그대로 연결해서 개발 중 코드 수정을 바로 반영해요. 읽기 전용은 `:ro`를 붙여요. 볼륨 목록은 `docker volume ls`, 삭제는 `docker volume rm`이에요(데이터 삭제이니 주의). 리눅스에서 바인드 마운트의 파일 소유자(UID) 문제로 권한 오류가 나기도 해요.

## 포트 매핑과 네트워크
`-p 호스트포트:컨테이너포트`로 외부에서 접근할 수 있게 해요(`-p 127.0.0.1:8080:80`처럼 쓰면 내 컴퓨터에서만 접근). 컨테이너 안에서 서버는 `0.0.0.0`에 바인딩해야 밖에서 보여요(`localhost`만 열면 접속이 안 돼요). 같은 사용자 정의 네트워크에 있는 컨테이너끼리는 컨테이너 이름이 곧 호스트 이름이에요(`postgres://db:5432`). 컨테이너 안에서 `localhost`는 그 컨테이너 자신을 가리키므로, 호스트 PC의 서비스는 `host.docker.internal`(맥·윈도우)로 접근해요. `docker network create`, `docker network ls`로 관리해요.

## docker compose로 여러 컨테이너 실행
`compose.yaml`(또는 docker-compose.yml)에 서비스를 적어 한 번에 올려요.
```
services:
  web:
    build: .
    ports: ["3000:3000"]
    environment:
      DATABASE_URL: postgres://app:pw@db:5432/app
    depends_on: [db]
  db:
    image: postgres:16
    volumes: ["pgdata:/var/lib/postgresql/data"]
volumes:
  pgdata:
```
`docker compose up -d`(실행), `docker compose logs -f web`, `docker compose down`(내리기, `-v`를 붙이면 볼륨도 삭제), `docker compose build`, `docker compose ps`예요. `depends_on`은 시작 순서일 뿐 DB가 준비됐다는 보장이 아니라서 `healthcheck`와 `condition: service_healthy`를 같이 써요.

## 컨테이너 문제 해결
컨테이너가 바로 종료되면 `docker logs 이름`으로 오류를 보고, `docker ps -a`의 종료 코드(137은 강제 종료·메모리 초과(OOM), 1은 앱 오류)를 확인해요. 안에서 확인하려면 `docker exec -it 이름 sh`(bash가 없는 이미지도 많아요). 포트가 이미 사용 중이라는 오류는 `ss -ltnp`로 점유한 프로세스를 찾아요. 이미지에서 파일이 안 보이면 `.dockerignore`나 `COPY` 경로를 확인해요. 메모리 제한은 `--memory 512m`, CPU는 `--cpus 1`이에요. 컨테이너에는 프로세스 하나(PID 1)만 있고 그것이 죽으면 컨테이너도 끝나요.

## 디스크 정리와 보안 기본
`docker system df`로 사용량을 보고 `docker system prune`(안 쓰는 컨테이너·네트워크·매달린 이미지 정리), `docker image prune -a`(안 쓰는 이미지 모두), `docker volume prune`(데이터 삭제 주의)으로 정리해요. 보안 기본: 컨테이너 안에서 root로 돌리지 말고 `USER node`처럼 일반 사용자로 바꾸고, 비밀 값(API 키, 비밀번호)을 이미지에 굽지 말고 실행 때 환경변수나 시크릿으로 넣어요. 이미지는 공식·신뢰할 만한 것을 쓰고 태그를 `latest` 대신 버전으로 고정해요. `--privileged`와 `/var/run/docker.sock` 마운트는 호스트 전체 권한과 같아서 피해요.
