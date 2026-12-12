# Taloric 코딩 자료: Git

## Git 기본 흐름: 작업 폴더, 스테이징, 커밋
Git은 파일 변경 이력을 저장하는 분산 버전 관리 도구예요. 파일은 세 영역을 거쳐요: 작업 폴더(고치는 곳) → 스테이징 영역(index, 다음 커밋에 넣을 것 골라 둔 곳) → 저장소(커밋으로 기록). 기본 흐름: `git status`로 상태 보기 → `git add 파일`(모두는 `git add -A`) → `git commit -m "메시지"` → `git push`. `git diff`는 아직 add 안 한 변경, `git diff --staged`는 add 한 변경, `git log --oneline --graph`는 이력을 한 줄로 보여줘요. `git init`은 새 저장소 만들기, `git clone URL`은 원격 저장소 복사예요.

## 브랜치 만들기와 전환
브랜치는 커밋을 가리키는 움직이는 이름표예요. `git branch`는 목록, `git switch -c 새이름`(옛 방식 `git checkout -b`)은 만들면서 이동, `git switch 이름`은 이동, `git branch -d 이름`은 합쳐진 브랜치 삭제(`-D`는 강제)예요. 기본 브랜치는 main(예전엔 master)이에요. 기능마다 브랜치를 따서 작업하고 합치는 방식이 흔해요. 이동하기 전에 변경을 커밋하거나 `git stash`로 치워야 하고, 이동하면 작업 폴더 파일이 그 브랜치 상태로 바뀌어요.

## merge와 rebase의 차이
`git merge 브랜치`는 두 갈래를 합치며 보통 합치기 커밋(merge commit)을 만들어 이력에 갈래가 그대로 남아요. `git rebase main`은 내 커밋들을 main 끝 뒤로 옮겨서 다시 적용해 이력이 한 줄로 깔끔해지지만 커밋 해시가 새로 생겨요(이력을 다시 씀). 이미 다른 사람과 공유한 브랜치를 rebase해서 강제 push하면 남의 작업이 꼬이니 금물이고, 내 개인 브랜치를 정리할 때 쓰는 게 안전해요. `git merge --squash`는 여러 커밋을 하나로 모아 합치는 방식이에요. PR을 squash merge하면 main 이력이 PR당 커밋 하나가 돼요.

## 충돌 해결
같은 부분을 서로 다르게 고친 채 merge나 rebase하면 충돌(conflict)이 나요. `git status`로 충돌 파일을 확인하고 파일을 열면 `<<<<<<< HEAD`(내 쪽), `=======`, `>>>>>>> 브랜치`(들어오는 쪽) 표시가 있어요. 원하는 결과로 고치고 표시를 모두 지운 뒤 `git add 파일` → merge는 `git commit`, rebase는 `git rebase --continue`로 이어가요. 중간에 포기하려면 `git merge --abort`나 `git rebase --abort`예요. 한쪽을 통째로 고르려면 `git checkout --ours 파일` 또는 `--theirs 파일`이에요(rebase에선 ours/theirs 의미가 뒤집혀요).

## reset의 세 가지 모드
`git reset 커밋`은 현재 브랜치가 가리키는 커밋을 옮겨요. `--soft`는 커밋만 취소하고 변경은 스테이징에 남기고, `--mixed`(기본)는 커밋과 스테이징을 취소하되 파일은 작업 폴더에 남기고, `--hard`는 파일까지 모두 그 커밋 상태로 되돌려 작업 중인 변경이 사라져요. `git reset --hard`는 되돌리기 어려우니 신중해야 해요. 마지막 커밋 취소만 하려면 `git reset --soft HEAD~1`(HEAD~1은 한 커밋 전)이에요. 이미 push한 커밋은 reset 대신 revert를 써요.

## revert로 안전하게 되돌리기
`git revert 커밋`은 그 커밋의 변경을 거꾸로 적용하는 새 커밋을 만들어요. 이력을 지우지 않아서 이미 공유한 브랜치에서도 안전해요. merge 커밋을 되돌릴 땐 `git revert -m 1 커밋`처럼 어느 부모 쪽을 유지할지 정해야 해요. 요약: 아직 push 안 한 내 커밋은 reset, 이미 공유된 커밋은 revert예요. 파일 하나만 이전 상태로 되돌리려면 `git restore --source=커밋 파일`(옛 방식 `git checkout 커밋 -- 파일`)을 써요. 아직 add 안 한 변경 취소는 `git restore 파일`, add 취소는 `git restore --staged 파일`이에요.

## stash로 작업 임시 보관
작업 중인 변경을 커밋하기 애매할 때 `git stash`(추적 안 하는 새 파일까지는 `-u`)로 치워두면 작업 폴더가 깨끗해져요. `git stash list`는 목록, `git stash pop`은 꺼내서 적용하고 목록에서 삭제, `git stash apply`는 적용만, `git stash drop`은 삭제예요. 이름 붙이기는 `git stash push -m "설명"`이에요. 급한 다른 브랜치 작업을 하러 갈 때 편하지만 오래 쌓아두면 잊기 쉬워요.

## amend와 커밋 정리
`git commit --amend`는 마지막 커밋을 고쳐요(메시지 수정, 빼먹은 파일 추가: `git add 파일` 후 `--amend --no-edit`). 이미 push한 커밋을 amend하면 해시가 바뀌어서 강제 push가 필요해요. 여러 커밋을 합치거나 순서 바꾸기는 `git rebase -i HEAD~3`(대화형 rebase)에서 pick, squash, reword, drop 중 선택해요. 공유 전 내 브랜치 정리용이에요. 강제 push는 `git push --force-with-lease`가 남의 새 커밋을 덮어쓰지 않아서 `--force`보다 안전해요.

## 원격 저장소: fetch, pull, push
원격 저장소 이름은 보통 origin이에요. `git remote -v`는 목록, `git remote add origin URL`은 연결, `git fetch`는 원격 변경을 내려받기만(내 브랜치는 그대로), `git pull`은 fetch + merge(`git pull --rebase`는 fetch + rebase), `git push`는 올리기예요. 새 브랜치 첫 push는 `git push -u origin 브랜치`로 추적 연결을 해두면 이후엔 `git push`만 해도 돼요. push가 거절(rejected)되면 원격에 내가 모르는 커밋이 있다는 뜻이라 먼저 pull(또는 fetch 후 merge/rebase)해서 합친 뒤 다시 push해요.

## .gitignore
`.gitignore` 파일에 적은 패턴의 파일은 git이 추적하지 않아요. 예: `node_modules/`, `.env`, `*.log`, `dist/`, `.venv/`, `.DS_Store`. 이미 추적 중인 파일은 .gitignore에 적어도 계속 추적되니 `git rm --cached 파일`로 추적을 끊어야 해요. `!keep.txt`는 예외 지정이에요. 비밀 키(.env, 토큰)가 한 번 커밋에 들어가면 이력에 남아서 나중에 지워도 소용없으니, 이미 올렸다면 그 키를 즉시 폐기하고 새로 발급해야 해요. 전역 무시 목록은 `~/.config/git/ignore`예요.

## reflog로 사라진 커밋 찾기
`git reflog`는 HEAD가 가리켰던 위치의 기록이에요. reset --hard나 브랜치 삭제, 잘못된 rebase로 커밋이 안 보여도 reflog에 해시가 남아 있어서 `git switch -c 복구 해시`나 `git reset --hard 해시`로 되살릴 수 있어요(몇 십 일 이내, 커밋된 것만). 커밋하지 않은 변경은 복구할 수 없어요. 그래서 위험한 작업 전엔 커밋이나 stash를 먼저 하는 게 좋아요.

## cherry-pick과 tag
`git cherry-pick 커밋해시`는 다른 브랜치의 특정 커밋 하나만 현재 브랜치에 복사해서 적용해요(여러 개는 범위나 나열). 핫픽스를 여러 브랜치에 옮길 때 써요. 태그는 특정 커밋에 붙이는 고정 이름표예요: `git tag v1.0.0`(가벼운 태그), `git tag -a v1.0.0 -m "설명"`(주석 태그), push는 `git push origin v1.0.0` 또는 `--tags`예요. 릴리스 버전 표시에 쓰고 보통 시맨틱 버저닝(주.부.패치)을 따라요.

## bisect로 버그 커밋 찾기
`git bisect`는 이진 탐색으로 버그가 생긴 커밋을 찾아요. `git bisect start`, 지금 상태를 `git bisect bad`, 정상이던 옛 커밋을 `git bisect good 해시`로 알려주면 git이 가운데 커밋으로 이동시켜줘요. 그때마다 테스트해서 good/bad를 알려주면 몇 번 안에 범인 커밋을 찾아요(커밋 1000개여도 약 10번). 끝나면 `git bisect reset`으로 원래대로 돌아가요. `git bisect run ./test.sh`로 자동화도 돼요.

## 좋은 커밋 메시지와 PR 흐름
커밋 메시지는 첫 줄에 50자 안팎의 요약(명령형이나 한 일 서술), 한 줄 띄우고 본문에 왜 바꿨는지를 적어요. 커밋은 한 가지 목적만 담아요. Conventional Commits는 `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:` 접두사를 써요. 일반적인 PR 흐름: main에서 브랜치 생성 → 커밋 → push → 풀 리퀘스트 열기 → 리뷰와 CI 통과 → merge(merge commit, squash, rebase 중 선택) → 브랜치 삭제. 큰 PR보다 작은 PR이 리뷰가 빨라요.

## git blame, log 검색, 자주 쓰는 확인 명령
`git blame 파일`은 줄마다 마지막으로 고친 커밋과 사람을, `git log -p 파일`은 파일의 변경 내용을, `git log --author=이름`, `git log -S"문자열"`(그 문자열이 추가·삭제된 커밋 찾기), `git log --since=2.weeks`, `git show 해시`(커밋 내용), `git shortlog -sn`(사람별 커밋 수)이에요. `git config --global user.name "이름"`, `git config --global user.email 메일`은 처음에 한 번 설정해요. `git diff main...branch`는 갈라진 이후 branch의 변경만 보여줘요.
