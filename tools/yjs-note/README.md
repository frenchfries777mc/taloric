Notepia 메모(Yjs)를 글로 바꾸는 코드(`entry.js`)를 Yjs 와 함께 한 파일로 묶은 것이 `worker/knowledge/vendor/yjs-note.js` 예요.
다시 만들려면 빈 폴더에서 `npm i yjs@13.6.33 esbuild@0.28.2` 를 하고 `entry.js` 를 두고 `npx esbuild entry.js --bundle --minify --format=esm --outfile=yjs-note.js` 를 돌려 그 파일을 덮어써요.
