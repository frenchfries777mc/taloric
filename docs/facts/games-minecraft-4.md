# Taloric 자료: 마인크래프트(마크) 명령어 상세

## 마인크래프트 명령어 좌표와 대상 선택자 자세히
좌표 쓰는 법: 숫자만 쓰면 절대 좌표(x y z)이고, 물결표(~)는 실행 위치 기준 상대 좌표예요. 예: ~ ~1 ~는 자기 위치에서 한 칸 위예요. 캐럿(^)은 바라보는 방향 기준 지역 좌표예요(^ ^ ^1은 앞쪽 한 칸). 한 명령어에서 ~와 ^를 섞어 쓸 수 없어요.
선택자: @p는 가장 가까운 플레이어, @a는 모든 플레이어, @r은 무작위 플레이어, @s는 명령을 실행한 자신, @e는 모든 엔티티예요. 자바 에디션 1.21부터 가장 가까운 엔티티를 고르는 @n도 있어요. 대괄호 안에 조건을 쉼표로 이어요. 자주 쓰는 인자는 type(엔티티 종류), distance(거리, 예: ..10은 10 이하), name(이름), tag(태그), team(팀), limit(최대 수), sort(nearest·furthest·random·arbitrary), level(경험치 레벨 범위), gamemode(게임 모드), scores(점수), nbt(NBT 데이터), x y z와 dx dy dz(상자 범위), x_rotation y_rotation(시선 각도), advancements, predicate예요. 예시: @e[type=zombie,distance=..10,limit=3,sort=nearest]는 10칸 안 가장 가까운 좀비 3마리, @a[gamemode=survival]은 서바이벌인 모든 플레이어, @e[type=!player]는 플레이어가 아닌 모든 엔티티예요. 이 절의 인자 설명은 일반 지식으로 정리했어요.

## 마인크래프트 /execute 명령어 자세히
/execute는 다른 대상, 위치, 조건으로 명령을 실행해요. 서브명령을 이어 쓰고 마지막에 run으로 실행할 명령을 줘요(마인크래프트 위키 기준).
- as: 실행 주체를 바꿔요(위치는 그대로). 예: execute as @e[type=sheep] run kill @s
- at: 실행 위치, 방향, 차원을 대상에 맞춰요. 예: execute as @e[type=sheep] at @s run tp ~ ~1 ~
- positioned: 실행 위치를 좌표나 엔티티 위치로 정해요. 예: execute positioned 0 64 0 run locate structure #village
- rotated: 실행 방향을 정해요. facing: 어떤 점이나 엔티티를 바라보게 해요.
- align: 지정한 축(xyz)의 위치를 정수로 내려요. 예: execute align yxz run spawnpoint @p ~ ~ ~
- anchored: 눈(eyes)이나 발(feet)을 기준으로 삼아요(기본은 발). ^ 좌표와 facing에 영향을 줘요.
- in: 차원을 정해요. 예: execute in minecraft:the_end run locate structure minecraft:end_city
- if / unless: 조건이 맞을 때만(또는 아닐 때만) 실행해요. 조건 종류는 block(블록), entity(엔티티 존재), score(점수 비교), predicate(자바)예요. 예: execute as @a at @s if block ~ ~-1 ~ minecraft:diamond_block run say 다이아 위에 있어요
- store: 마지막 명령의 결과나 성공 여부를 점수, 보스바, 엔티티, 저장소에 저장해요.
- run: 체인 끝에서 명령을 실행해요(한 번만).
자바와 베드락은 /execute 문법이 서로 달라요(예: 블록 검사 조건 표기가 다르고 자바는 #wool 같은 태그를 써요). 버전에 맞는 문법을 확인하세요.

## 마인크래프트 /give, /summon, /fill, /setblock, /clone 문법
- /give <대상> <아이템> [개수]: 자바는 1~2147483647개, 베드락은 /give <대상> <아이템> [개수] [데이터값] [components]이고 1~32767개예요. 예: /give @s minecraft:diamond_sword 1
- 자바 에디션 1.20.5부터 아이템의 마법, 이름 같은 데이터가 중괄호 NBT에서 대괄호 성분(component) 방식으로 바뀌었어요. 예: /give @s diamond_sword[enchantments={sharpness:5}] (1.20.5 이후 일반 지식). 그 전 버전은 /give @s diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:10}]}처럼 썼어요(위키 기준).
- 베드락 성분은 can_place_on, can_destroy, item_lock, keep_on_death 정도만 지원해요. 예: /give @a stick 1 0 {"item_lock":{"mode":"lock_in_inventory"}}은 인벤토리에서 못 버리는 막대기예요.
- /summon <엔티티> [위치]: 엔티티를 소환해요. 예: /summon creeper ~ ~ ~
- /fill <시작> <끝> <블록> [모드]: 영역을 채워요. 모드는 replace(교체, 기본), destroy(부수며 드롭), hollow(겉만 채우고 안은 공기), outline(겉만 채우고 안은 그대로), keep(빈 곳만)예요. 예: /fill ~ ~ ~ ~10 ~5 ~10 stone hollow. 한 번에 채울 수 있는 블록 수에 제한(32768개)이 있어요.
- /setblock <위치> <블록> [모드]: 한 칸을 바꿔요. 모드는 replace, destroy, keep이에요.
- /clone <시작> <끝> <대상> [마스크 모드] [복제 모드]: 영역을 복사해요. 마스크는 replace, masked(공기 제외), filtered(특정 블록만)이고 복제 모드는 normal, force(겹쳐도), move(원본 삭제)예요.
- /tp: /tp @s 0 100 0처럼 좌표로, /tp @s @p처럼 다른 대상에게로 가요. 방향까지 정할 수 있어요.
수치 한도와 일부 모드는 일반 지식이고 버전에 따라 달라질 수 있어요.

## 마인크래프트 점수판·팀·태그 명령어
- /scoreboard objectives add <이름> <조건> [표시 이름]: 점수 목표를 만들어요. 조건은 dummy(수동), health, deathCount, playerKillCount 같은 자동 기록 조건이 있어요(자바). 베드락은 dummy를 써요. 예: /scoreboard objectives add kills dummy "처치 수"
- /scoreboard objectives setdisplay sidebar kills: 화면 오른쪽에 점수판을 보여요. 슬롯은 list, sidebar, belowName 등이에요.
- /scoreboard players set|add|remove <대상> <목표> <점수>: 점수를 정하고 더하고 빼요. 예: /scoreboard players add @p kills 1
- /scoreboard players operation <대상> <목표> <연산> <원본> <원본 목표>: 점수끼리 계산해요(+=, -=, *=, /=, %=, =, <, >, ><).
- /scoreboard players enable: 플레이어가 /trigger 명령을 쓸 수 있게 해요.
- /team: 1.13 버전에서 /scoreboard에서 분리된 팀 명령어예요. 팀을 만들고(team add), 사람을 넣고(team join), 색과 친선 사격 여부를 정해요.
- /tag <대상> add|remove|list <태그>: 엔티티에 이름표(태그)를 붙여 선택자 @e[tag=...]로 골라요.
세부 문법은 일반 지식을 함께 썼어요.

## 마인크래프트 화면 메시지·데이터 명령어
- /title <대상> title|subtitle|actionbar <JSON 텍스트>: 화면 가운데 제목, 부제목, 액션바 글자를 보여요. /title <대상> times 로 나타나는 시간을 정해요.
- /tellraw <대상> <JSON 텍스트>: 색, 클릭, 마우스 올림 효과가 있는 메시지를 보내요.
- /bossbar add|set: 화면 위 보스바를 만들고 값, 색을 바꿔요.
- /data get|merge|modify|remove: 엔티티, 블록 엔티티, 저장소의 NBT를 읽고 고쳐요. 예: /data get entity @s Health
- /effect give <대상> <효과> [초] [단계] [입자 숨김]: 효과를 줘요. /effect clear로 지워요.
- /particle, /playsound, /stopsound: 입자와 소리를 다뤄요.
- /function: 데이터 팩에 든 함수 파일(여러 명령어 묶음)을 실행해요.
- 명령 블록: 크리에이티브 모드에서 /give @s command_block으로 얻어요. 충격(impulse), 연쇄(chain), 반복(repeat) 종류가 있고 레드스톤 신호나 항상 켜짐으로 명령을 반복 실행해요. 서버 설정 enable-command-block=true가 필요해요(서버).

## 마인크래프트 명령어: 자바와 베드락 차이
- 권한: 자바는 월드를 만들 때 치트 허용, LAN에 열 때 치트 허용, 서버는 /op 권한이 필요해요. 베드락도 월드 설정에서 치트를 켜야 해요. 베드락은 치트를 켜면 업적(트로피)이 비활성화돼요.
- 게임 모드: 자바는 /gamemode survival 같은 이름을 쓰고 베드락은 이름과 숫자(0 서바이벌, 1 크리에이티브, 2 어드벤처)를 둘 다 쓰는 경우가 많아요(일반 지식).
- /give: 자바는 1.20.5부터 성분(component) 문법, 베드락은 /give <대상> <아이템> [개수] [데이터값] [성분]이에요.
- 데이터 명령어: /data, /item, /loot, /place 같은 명령어는 자바 중심이고 베드락은 일부 없거나 달라요.
- /scoreboard: 자바는 조건(criterion)이 여러 가지이고, 베드락 /scoreboard objectives add는 dummy만 써요(위키 기준).
- /execute 문법과 선택자 인자 일부(nbt 등)가 달라요.
- 도움말은 게임 안에서 /help <명령어>로 볼 수 있어요.
