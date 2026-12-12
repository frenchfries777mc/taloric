# Taloric 코딩 자료: 리눅스와 셸 명령

## 기본 파일 명령
`pwd`(현재 위치), `ls -la`(숨김 포함 자세히), `cd 폴더`(`cd ..` 위로, `cd -` 직전 위치, `cd ~` 홈), `mkdir -p a/b/c`(중첩 폴더), `cp -r 원본 대상`(폴더 복사), `mv 원본 대상`(이동·이름 변경), `rm 파일`, `rm -r 폴더`, `touch 파일`(빈 파일·시간 갱신), `cat 파일`, `less 파일`(페이지로 보기, q로 종료), `head -n 20`, `tail -n 20`, `tail -f 로그`(실시간 따라 보기)예요. `rm -rf`는 휴지통 없이 바로 지우니 경로를 두 번 확인해요(특히 변수가 포함될 때). `*`(모든 글자), `?`(한 글자) 같은 와일드카드는 셸이 펼쳐줘요.

## 파일 권한과 chmod, chown
`ls -l`의 `-rwxr-xr--`는 종류 1글자 + 소유자·그룹·기타 각 rwx(읽기 4, 쓰기 2, 실행 1)예요. `chmod 755 파일`은 소유자 rwx, 그룹·기타 r-x이고, `644`는 소유자 rw-, 나머지 r--예요. `chmod +x script.sh`는 실행 권한을 줘요. `chown 사용자:그룹 파일`은 소유자 변경이에요. 폴더는 실행(x) 권한이 있어야 안으로 들어갈 수 있어요. `chmod 777`은 누구나 쓸 수 있어 위험해서 피해요. 비밀 키 파일(`~/.ssh/id_rsa`)은 `600`이어야 ssh가 받아줘요. 관리자 권한은 `sudo 명령`으로 잠깐 빌려요.

## 파이프, 리다이렉션, 종료 코드
`명령 > 파일`은 출력을 파일에 덮어쓰고 `>>`는 이어 붙여요. `2> 파일`은 오류만, `2>&1`은 오류를 출력에 합쳐요. `명령1 | 명령2`는 앞의 출력을 뒤의 입력으로 넘겨요(예: `ps aux | grep node | wc -l`). `명령 < 파일`은 파일을 입력으로 줘요. `&&`는 앞이 성공하면 다음 실행, `||`는 실패하면 실행, `;`는 무조건 이어서 실행해요. `$?`는 직전 명령의 종료 코드로 0이 성공이에요. `> /dev/null 2>&1`은 출력을 모두 버려요.

## grep으로 검색하기
`grep "단어" 파일`, `-r`(폴더 안 재귀), `-i`(대소문자 무시), `-n`(줄 번호), `-v`(일치하지 않는 줄), `-c`(개수), `-l`(파일 이름만), `-E`(확장 정규식), `-A 3 -B 3`(앞뒤 줄 포함)이에요. 예: `grep -rn "TODO" src/`. `ripgrep(rg)`는 더 빠르고 .gitignore를 존중해요. 파이프와 함께 `journalctl | grep -i error`처럼 로그 걸러내기에 많이 써요. 한글 검색은 로케일이 UTF-8이면 그대로 돼요.

## find로 파일 찾기
`find . -name "*.log"`(이름), `-type f|d`(파일/폴더), `-mtime -1`(하루 이내 수정), `-size +100M`(100MB 초과), `-maxdepth 2`(깊이 제한)이에요. 찾은 것에 명령 실행: `find . -name "*.tmp" -delete`나 `find . -name "*.js" -exec wc -l {} +`예요. `-delete`와 `-exec rm`은 먼저 `-print`로 목록을 확인해요. 이름만 빠르게 찾는 `locate`도 있어요. 명령 위치는 `which 명령`, 설명은 `man 명령`이나 `명령 --help`예요.

## sed, awk, cut, sort, uniq
`sed 's/옛/새/g' 파일`은 치환(`-i`는 파일을 직접 수정), `awk '{print $1, $3}' 파일`은 공백 기준 열 뽑기(`-F,`는 쉼표 구분), `cut -d, -f2`는 구분자로 열 자르기, `sort`와 `sort -n`(숫자), `uniq -c`(연속 중복 세기, 먼저 sort 필요), `wc -l`(줄 수), `tr 'a-z' 'A-Z'`(문자 바꾸기), `xargs`(입력을 인자로 변환)예요. 접속 로그에서 많이 나온 주소 찾기: `awk '{print $1}' access.log | sort | uniq -c | sort -rn | head`. `jq`는 JSON을 터미널에서 다루는 도구예요.

## 프로세스 확인과 종료
`ps aux`(전체 프로세스), `ps aux | grep 이름`, `top`이나 `htop`(실시간 사용량), `pgrep 이름`, `kill PID`(정상 종료 요청 SIGTERM), `kill -9 PID`(강제 종료 SIGKILL, 정리 없이 죽음), `pkill 이름`이에요. 포트 사용 확인은 `ss -ltnp`(또는 `lsof -i :3000`)예요. 명령 뒤에 `&`를 붙이면 백그라운드 실행, `nohup 명령 &`는 터미널을 닫아도 계속 실행, `jobs`와 `fg`로 되돌려요. 장기 실행 서비스는 nohup보다 systemd나 tmux/screen, 컨테이너로 관리해요.

## 디스크와 메모리 확인
`df -h`는 디스크 파티션별 사용량, `du -sh 폴더`는 폴더 크기, `du -sh * | sort -h`는 큰 폴더 찾기, `free -h`는 메모리, `uptime`은 부하, `lsblk`는 디스크 구성이에요. "No space left on device" 오류는 용량뿐 아니라 inode 부족일 수도 있어서 `df -i`도 확인해요. 흔한 용량 먹보는 로그(`/var/log`), 도커 이미지, 패키지 캐시, `node_modules`예요. 지워진 파일을 프로세스가 열고 있으면 공간이 안 돌아오니 `lsof | grep deleted`로 찾아요.

## SSH 접속과 키 인증
`ssh 사용자@호스트`, 포트는 `-p 2222`, 키는 `-i ~/.ssh/키`예요. 키 만들기는 `ssh-keygen -t ed25519`로 공개키(.pub)와 개인키가 생기고, 공개키를 서버 `~/.ssh/authorized_keys`에 넣으면 비밀번호 없이 접속해요(`ssh-copy-id`). 개인키는 절대 공유·업로드 금지예요. `~/.ssh/config`에 `Host 별칭 / HostName ... / User ... / IdentityFile ...`을 적어 두면 `ssh 별칭`으로 접속해요. 파일 복사는 `scp 파일 사용자@호스트:경로`나 `rsync -avz`, 포트 포워딩은 `ssh -L 8080:localhost:80 호스트`예요. 서버 보안은 비밀번호 로그인 끄기와 root 로그인 막기가 기본이에요.

## 환경변수와 PATH, 셸 설정
`export NAME=값`으로 환경변수를 설정하고 `echo $NAME`으로 봐요(현재 셸에서만 유효). 영구 설정은 `~/.bashrc`나 `~/.zshrc`에 적고 `source ~/.bashrc`로 다시 읽어요. `PATH`는 명령을 찾는 폴더 목록(콜론 구분)이라 `export PATH="$HOME/bin:$PATH"`로 추가해요. 명령 찾을 수 없음(command not found)은 설치가 안 됐거나 PATH에 없어서예요. 한 번만 쓸 때는 `NAME=값 명령`처럼 앞에 붙여요. `alias ll='ls -la'`로 별칭을 만들어요. 비밀 값을 명령줄에 직접 적으면 `history`에 남아요.

## bash 스크립트 기초
```
#!/usr/bin/env bash
set -euo pipefail
name="${1:-세상}"
for f in *.txt; do
  [ -f "$f" ] && echo "$f 처리"
done
if [ "$name" = "세상" ]; then echo "안녕"; fi
```
첫 줄 `#!`는 실행할 해석기, `set -euo pipefail`은 오류가 나면 멈추고 정의 안 된 변수를 막고 파이프 중간 실패도 잡아요. 변수는 `a=1`(= 양옆 공백 금지), 사용은 `"$a"`처럼 항상 따옴표로 감싸야 공백이 든 값이 안전해요. `$1`은 첫 인자, `$@`는 모든 인자, `$(명령)`은 명령 결과 치환이에요. 실행 권한 `chmod +x` 후 `./스크립트.sh`로 돌려요.

## 압축과 다운로드: tar, curl, wget
`tar -czf 결과.tar.gz 폴더`(gzip 압축), `tar -xzf 파일.tar.gz`(풀기), `-C 경로`(그 폴더에 풀기), `tar -tf 파일`(내용만 보기), `zip -r a.zip 폴더`, `unzip a.zip`이에요. 내려받기는 `curl -O URL`이나 `wget URL`, `curl -fsSL URL | bash` 같은 "받자마자 실행"은 출처를 믿을 수 있을 때만 해요. 체크섬 검증은 `sha256sum 파일`이에요. 큰 작업 전엔 압축 전에 `df -h`로 여유 공간을 확인해요.

## systemd와 cron
systemd로 서비스를 관리해요: `sudo systemctl start|stop|restart|status 이름`, 부팅 시 자동 시작 `enable`, 로그는 `journalctl -u 이름 -f`예요. 서비스 파일은 `/etc/systemd/system/이름.service`에 `[Unit]`, `[Service]`(`ExecStart`, `Restart=always`, `User`, `Environment`), `[Install]`을 쓰고 수정 후 `systemctl daemon-reload`를 해요. 정기 작업은 `crontab -e`에서 `분 시 일 월 요일 명령` 5칸으로 적어요(`30 2 * * *`은 매일 02:30, `*/5 * * * *`은 5분마다). cron은 환경변수가 최소라서 명령은 전체 경로로 쓰고 로그를 파일로 남겨요. 서버 시간대(UTC 여부)를 확인해요.

## 패키지 설치: apt, dnf, brew
데비안·우분투는 `sudo apt update && sudo apt install 패키지`, 삭제 `apt remove`, 검색 `apt search`, 업그레이드 `apt upgrade`예요. 페도라·RHEL 계열은 `dnf install`, 맥은 Homebrew `brew install`, 윈도우는 winget이에요. 소스 저장소를 추가해 설치하는 경우 서명 키를 확인해요. 언어별 패키지는 별도 도구(pip, npm, cargo)가 맡아서 시스템 패키지와 섞이지 않게 가상환경이나 버전 관리자(nvm, pyenv)를 써요. 서버에서 `sudo`로 pip나 npm 전역 설치를 남발하면 시스템이 꼬이기 쉬워요.
