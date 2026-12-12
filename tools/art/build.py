#!/usr/bin/env python3
"""게임 사진 zip(taloric-shots)에서 답변용 그림을 만든다. 그림 내용은 바꾸지 않고 자르기·배경 지우기·크기 줄이기만 한다.

실행: python3 -I tools/art/build.py <zip 푼 폴더(taloric-shots)> <출력 폴더(assets/art)> [map.csv 경로]
  - 캐릭터·직업: 화면 사진에서 그림 칸만 잘라 128px WebP(배경은 칸의 어두운 색 그대로)
  - 비콘폴 아이템·구조물: 단색 도감 배경과 동그라미를 지워 투명 128px WebP
  - 섬 풍경: 640x360 WebP
  - 결과로 index.json(이름 → 파일 표)과 map.csv(파일, 이름, 별칭, 원본)를 만든다.
"""
import csv, json, os, re, sys, unicodedata
from collections import deque
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
CSV = sys.argv[3] if len(sys.argv) > 3 else os.path.join(OUT, 'map.csv')

# ---- 한글 로마자(받침 소리 변화는 무시한 단순 표기. 파일 이름용) ----
CHO = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h']
JUNG = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i']
JONG = ['','g','kk','gs','n','nj','nh','d','l','lg','lm','lb','ls','lt','lp','lh','m','b','bs','s','ss','ng','j','ch','k','t','p','h']
def roman(s):
    out = []
    for ch in s:
        o = ord(ch)
        if 0xAC00 <= o <= 0xD7A3:
            i = o - 0xAC00
            out.append(CHO[i // 588] + JUNG[(i % 588) // 28] + JONG[i % 28])
        elif ch.isascii() and ch.isalnum():
            out.append(ch.lower())
        else:
            out.append('-')
    t = re.sub(r'-+', '-', ''.join(out)).strip('-')
    return t or 'x'

# ---- 그림 만들기 ----
def square(im, size, fill=(0, 0, 0, 0)):
    w, h = im.size
    s = max(w, h)
    c = Image.new('RGBA', (s, s), fill)
    c.paste(im, ((s - w) // 2, (s - h) // 2))
    return c.resize((size, size), Image.BOX if s > size else Image.NEAREST)

def save(im, path, **kw):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, 'WEBP', method=6, **kw)

def portrait(src, box, dst, size=128):
    im = Image.open(src).convert('RGB').crop(box)
    save(im.resize((size, size), Image.LANCZOS), dst, quality=85)

BG = np.array((217, 211, 191)); RING = np.array((230, 226, 213))
def cut_item(src, dst, tol=10):
    a = np.array(Image.open(src).convert('RGB')).astype(int)
    sub = a[100:540, 340:940]
    m = (np.abs(sub - BG).max(2) <= tol) | (np.abs(sub - RING).max(2) <= tol)
    h, w = m.shape
    seen = np.zeros_like(m); q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if m[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if m[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    keep = ~seen
    # 동그라미 테두리가 남긴 작은 점(몇 픽셀짜리 덩어리)은 지운다. 그림의 별·모서리 표시는 훨씬 커서 남는다
    lab = np.zeros(keep.shape, bool)
    for y0, x0 in zip(*np.nonzero(keep)):
        if lab[y0, x0]: continue
        comp = [(y0, x0)]; lab[y0, x0] = True; i = 0
        while i < len(comp):
            y, x = comp[i]; i += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and keep[yy, xx] and not lab[yy, xx]: lab[yy, xx] = True; comp.append((yy, xx))
        if len(comp) < 40:
            for y, x in comp: keep[y, x] = False
    rgba = np.dstack([sub.astype('uint8'), np.where(keep, 255, 0).astype('uint8')])
    im = Image.fromarray(rgba, 'RGBA')
    bb = im.getchannel('A').getbbox()
    if not bb: return False
    save(square(im.crop(bb), 192), dst, lossless=True)
    return True

def scene(src, dst):
    save(Image.open(src).convert('RGB').resize((640, 360), Image.LANCZOS), dst, quality=72)

# ---- 목록 만들기 ----
ONE_OK = {'칸', '펠'}   # 한 글자여도 넣는 이름(스틱시움 캐릭터)
entries = []   # dict(game, kind, id, name, aliases, file, src, scene)
used = {}
def add(game, kind, id_, name, src, dst_rel, aliases=(), is_scene=False, solo=False):
    key = (game, name)
    if key in used: return False
    if len(name.replace(' ', '')) < 2 and name not in ONE_OK: return False   # 한 글자 이름("금", "돌", "말")은 일반 낱말과 겹쳐서 뺀다
    used[key] = 1
    entries.append(dict(game=game, kind=kind, id=id_, name=name, aliases=list(aliases), file=dst_rel, src=os.path.relpath(src, SRC), scene=is_scene))
    return True

def idx_lines(path):
    return open(path, encoding='utf-8').read().splitlines()

def run():
    n = 0
    # 스움아레나 캐릭터(코드 id 그대로)
    G = 'seumarena'
    for line in idx_lines(f'{SRC}/{G}/_index.md'):
        m = re.match(r'- (\d+-char-([a-z]+))\.png: 캐릭터 화면: (.+)$', line.strip())
        if not m: continue
        f, cid, name = m.groups()
        rel = f'{G}/characters/{cid}.webp'; src = f'{SRC}/{G}/{f}.png'
        if add(G, 'characters', cid, name.strip(), src, rel): portrait(src, (333, 140, 491, 298), f'{OUT}/{rel}'); n += 1
    # 스틱시움 캐릭터(필요 목록의 id 로 맞춤)
    G = 'stickseum'; REN = {'kan': 'khan', 'shade': 'neon', 'kadas': 'kardas', 'cleon': 'creon', 'tell': 'wilhelm'}
    for line in idx_lines(f'{SRC}/{G}/_index.md'):
        m = re.match(r'- (\d+-char-([a-z]+))\.png : 캐릭터 (.+?) \(', line.strip())
        if not m: continue
        f, cid, name = m.groups(); cid = REN.get(cid, cid)
        rel = f'{G}/characters/{cid}.webp'; src = f'{SRC}/{G}/{f}.png'
        if add(G, 'characters', cid, name.strip(), src, rel): portrait(src, (340, 127, 469, 256), f'{OUT}/{rel}'); n += 1
    # 텀블크라운 직업(모델만 보이는 깨끗한 컷)
    G = 'tumblecrown'
    for line in idx_lines(f'{SRC}/{G}/_index.md'):
        m = re.match(r'\| (\d+-role-([a-z]+))\.png \| 직업 사진 - (.+?):', line.strip())
        if not m: continue
        f, cid, name = m.groups()
        rel = f'{G}/classes/{cid}.webp'; src = f'{SRC}/{G}/{f}.png'
        if add(G, 'classes', cid, name.strip(), src, rel): portrait(src, (460, 140, 820, 500), f'{OUT}/{rel}', 256); n += 1
    # 비콘폴 아이템(별 개수만 다른 것은 가장 낮은 것 하나) 과 구조물
    G = 'beaconfall'; ids = set()
    def uid(base):
        i = base; k = 2
        while i in ids: i = f'{base}-{k}'; k += 1
        ids.add(i); return i
    for f in sorted(os.listdir(f'{SRC}/{G}/items')):
        if not f.endswith('.png'): continue
        raw = f[:-4]; name = re.sub(r'\s*★+$', '', raw).strip(); stars = raw.count('★')
        if stars > 1: continue
        cid = uid(roman(name)); rel = f'{G}/items/{cid}.webp'; src = f'{SRC}/{G}/items/{f}'
        if (G, name) in used: ids.discard(cid); continue
        if len(name.replace(' ', '')) >= 2 and cut_item(src, f'{OUT}/{rel}'): add(G, 'items', cid, name, src, rel); n += 1
        else: ids.discard(cid)
    for f in sorted(os.listdir(f'{SRC}/{G}')):
        m = re.match(r'(\d+)-구조물-(.+)\.png$', f)
        if not m: continue
        name = m.group(2).strip()
        if (G, name) in used: continue
        cid = uid(roman(name)); rel = f'{G}/structures/{cid}.webp'; src = f'{SRC}/{G}/{f}'
        if len(name.replace(' ', '')) >= 2 and cut_item(src, f'{OUT}/{rel}'): add(G, 'structures', cid, name, src, rel); n += 1
        else: ids.discard(cid)
    # 섬 풍경(장면 사진)
    for f in sorted(os.listdir(f'{SRC}/{G}')):
        m = re.match(r'(\d+)-섬-(.+)\.png$', f)
        if not m: continue
        name = m.group(2); al = []
        if name.startswith('DeepVoid'):
            if name != 'DeepVoid-1': continue
            name = 'Deep Void'; al = ['딥 보이드', 'DeepVoid']
        cid = roman(name) if name != 'Deep Void' else 'deep-void'
        rel = f'{G}/scenes/{cid}.webp'; src = f'{SRC}/{G}/{f}'
        if add(G, 'scenes', cid, name, src, rel, al, True): scene(src, f'{OUT}/{rel}'); n += 1
    G = 'isleport'
    ISLE = {'goldport': ('황금항', []), 'redport': ('레드포트', []), 'lavender-port': ('라벤더포트', []), 'cotton-port': ('코튼포트', []), 'salt-bay': ('솔트베이', []),
            'spiceport': ('향신항', []), 'coral': ('산호섬', []), 'amber': ('호박 섬', ['호박섬']), 'relic': ('유적 환초', []), 'mine': ('광산섬', []),
            'blue-highlands': ('블루힐스', []), 'pine-forest-village': ('파인우드 마을', ['파인우드']), 'red-ridge-depot': ('레드리지 역참', ['레드리지']), 'volcano': ('화산섬', [])}
    for f in sorted(os.listdir(f'{SRC}/{G}')):
        m = re.match(r'\d+-island-\d+-(.+)\.png$', f)
        if not m or m.group(1) not in ISLE: continue
        cid = m.group(1); name, al = ISLE[cid]; rel = f'{G}/scenes/{cid}.webp'; src = f'{SRC}/{G}/{f}'
        if add(G, 'scenes', cid, name, src, rel, al, True): scene(src, f'{OUT}/{rel}'); n += 1
    # 박스타운 장소(boxtown-screenshots.zip). 사진에 이름이 없어서 장소 이름은 간판·지형·자료(world.js 의 SITES)로 맞춘 것만 넣는다.
    G = 'boxtown'
    BOX = [('ingame-02.png', 'harbor', '항구 마을', ['항구마을']), ('ingame-01.png', 'downtown', '중심가', []),
           ('ingame-04.png', 'dealer', '자동차 판매장', ['박스 자동차', '자동차판매장']), ('ingame-05.png', 'arena', '투기장', ['박스 투기장']),
           ('ingame-06.png', 'prison', '교도소', []), ('ingame-10.png', 'farm', '서쪽 농장', ['농장']),
           ('ingame-09.png', 'lookout', '산 전망대', ['전망대']), ('ingame-08.png', 'lake-town', '호수 마을', ['호수마을']),
           ('lobby.png', 'lobby', '로비', [])]
    for f, cid, name, al in BOX:
        rel = f'{G}/scenes/{cid}.webp'; src = f'{SRC}/{G}/{f}'
        if os.path.exists(src) and add(G, 'scenes', cid, name, src, rel, al, True): scene(src, f'{OUT}/{rel}'); n += 1
    return n

n = run()
games = {}
for e in entries:
    o = {'n': e['name'], 'f': e['file']}
    if e['aliases']: o['a'] = e['aliases']
    if e['scene']: o['s'] = 1
    games.setdefault(e['game'], []).append(o)
json.dump({'v': 1, 'g': games}, open(f'{OUT}/index.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
with open(CSV, 'w', encoding='utf-8-sig', newline='') as fh:
    w = csv.writer(fh); w.writerow(['file', 'game', 'kind', 'id', 'name', 'aliases', 'source'])
    for e in entries: w.writerow([e['file'], e['game'], e['kind'], e['id'], e['name'], '|'.join(e['aliases']), e['src']])
print(n, 'files;', {g: len(v) for g, v in games.items()})
