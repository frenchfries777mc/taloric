#!/usr/bin/env python3
"""비콘폴 게임 화면 사진(섬 9, 딥 보이드, 계절 4, 하늘 요새)을 답변용 800x450 WebP 로 줄이고 assets/art/index.json 에 잇는다.

실행: python3 -I tools/art/beaconfall_photos.py <사진 폴더> [assets/art 폴더]
  - 섬·딥 보이드: 이미 있는 지도 그림은 그대로 두고 'p'(사진 파일)만 덧붙인다 → 답에 지도와 사진이 나란히 나온다
  - 계절 4장, 하늘 요새: 사진만 있는 새 장면으로 넣는다
같은 명령을 다시 돌려도 결과가 같다(이미 있는 항목은 갱신만 한다).
"""
import json, os, sys
from PIL import Image

SRC = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'art')
IDX = os.path.join(OUT, 'index.json')

# (원본 파일, 저장 이름, 장면 이름, 별칭)
ISLAND = [  # 이름은 index.json 에 이미 있는 항목과 같아야 한다
    ('island-0-시작섬.png', 'sijagseom', '시작섬'), ('island-1-숲섬.png', 'supseom', '숲섬'),
    ('island-2-사막섬.png', 'samagseom', '사막섬'), ('island-3-화산섬.png', 'hwasanseom', '화산섬'),
    ('island-4-정글섬.png', 'jeonggeulseom', '정글섬'), ('island-5-메사섬.png', 'mesaseom', '메사섬'),
    ('island-6-돌섬.png', 'dolseom', '돌섬'), ('island-7-맹그로브섬.png', 'maenggeurobeuseom', '맹그로브섬'),
    ('island-8-얼음섬.png', 'eoleumseom', '얼음섬'), ('deep-void.png', 'deep-void', 'Deep Void'),
]
NEW = [
    ('season-spring-봄.png', 'season-spring', '봄', ['봄철', '봄 계절']),
    ('season-summer-여름.png', 'season-summer', '여름', ['여름철', '여름 계절']),
    ('season-autumn-가을.png', 'season-autumn', '가을', ['가을철', '가을 계절']),
    ('season-winter-겨울.png', 'season-winter', '겨울', ['겨울철', '겨울 계절']),
    ('sky-fortress-하늘요새.png', 'sky-fortress', '하늘 요새', ['하늘요새']),
]

def shrink(src, dst):
    im = Image.open(os.path.join(SRC, src)).convert('RGB').resize((800, 450), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'WEBP', quality=78, method=6)

d = json.load(open(IDX, encoding='utf-8'))
bf = d['g']['beaconfall']
for src, slug, name in ISLAND:
    e = next((x for x in bf if x.get('s') and x['n'] == name), None)
    if not e: sys.exit('index.json 에 장면이 없음: ' + name)
    e['p'] = 'beaconfall/photos/%s.webp' % slug
    shrink(src, os.path.join(OUT, e['p']))
for src, slug, name, alias in NEW:
    f = 'beaconfall/photos/%s.webp' % slug
    shrink(src, os.path.join(OUT, f))
    e = next((x for x in bf if x.get('s') and x['n'] == name), None)
    if e is None:
        e = {'n': name}; bf.append(e)
    e['f'] = f; e['a'] = alias; e['s'] = 1
    if len(name) == 1: e['w'] = 1   # 한 글자 이름(봄)은 "봄에" 같은 조사도 허용
with open(IDX, 'w', encoding='utf-8') as fh:
    json.dump(d, fh, ensure_ascii=False, separators=(',', ':'))
print('ok', len(ISLAND) + len(NEW))
