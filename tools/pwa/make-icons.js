'use strict';
// 설치 아이콘(assets/pwa/*.png)을 새 로고 모양(> 와 o')으로 다시 그린다.
// 실행: node tools/pwa/make-icons.js   (playwright 의 chromium 이 있어야 한다)
// 모양은 assets/logo-dark-720.png 의 > 와 o' 를 잰 값이다. 로고가 바뀌면 아래 숫자만 고치면 된다.
const fs = require('fs');
const path = require('path');

const BG = '#0e1a12', GREEN = '#22b14c', LIME = '#b5e61d';
// 표시 영역: 로고 글자 사이 빈 칸을 빼고 > 와 o' 를 붙인 그림 (가로 23~202.5, 세로 23~126)
const MARK = (
  '<polygon fill="' + LIME + '" points="23,48.5 77,74.5 77,89.5 23,115.5 23,100.7 63.5,82 23,63.3"/>' +
  '<circle cx="136.5" cy="88.5" r="30" fill="none" stroke="' + GREEN + '" stroke-width="16"/>' +
  '<line x1="170.5" y1="55" x2="195.5" y2="30" stroke="' + LIME + '" stroke-width="14" stroke-linecap="round"/>'
);
const MARK_W = 179.5, MARK_H = 103, MARK_X = 23, MARK_Y = 23;

function svg(size, kind) {
  // kind: 'any' = 둥근 네모 + 초록 테두리(모서리는 투명), 'maskable' = 꽉 찬 바탕(OS가 모양을 자름)
  const s = (kind === 'maskable' ? 0.62 : 0.77) * size / MARK_W;
  const tx = size / 2 - (MARK_X + MARK_W / 2) * s, ty = size / 2 - (MARK_Y + MARK_H / 2) * s;
  let bg;
  if (kind === 'maskable') bg = '<rect width="' + size + '" height="' + size + '" fill="' + BG + '"/>';
  else {
    const b = size * 0.04, r = size * 0.2;
    bg = '<rect x="' + b / 2 + '" y="' + b / 2 + '" width="' + (size - b) + '" height="' + (size - b) + '" rx="' + r + '" fill="' + BG + '" stroke="' + GREEN + '" stroke-width="' + b + '"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' + bg +
    '<g transform="translate(' + tx.toFixed(2) + ' ' + ty.toFixed(2) + ') scale(' + s.toFixed(4) + ')">' + MARK + '</g></svg>';
}

const OUT = path.join(__dirname, '..', '..', 'assets', 'pwa');
const JOBS = [['icon-192.png', 192, 'any'], ['icon-512.png', 512, 'any'], ['icon-maskable-512.png', 512, 'maskable']];

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  for (const [name, size, kind] of JOBS) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent('<style>html,body{margin:0;background:transparent}</style>' + svg(size, kind));
    await page.screenshot({ path: path.join(OUT, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(name);
  }
  fs.writeFileSync(path.join(OUT, 'icon.svg'), svg(512, 'any'));
  await browser.close();
})();
