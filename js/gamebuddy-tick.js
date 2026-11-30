/* 게임 곁 AI 의 박자 일꾼. 게임 탭을 보는 동안 Taloric 탭은 뒤에 가려지는데, 가려진 탭의 setInterval 은 브라우저가 느리게 만든다(5분 뒤엔 1분에 한 번까지).
   일꾼(Worker)의 타이머는 그렇게 늦춰지지 않아서 여기서 박자만 세고, 화면 쪽(gamebuddy.js)이 그 박자에 맞춰 장면 변화를 잰다. 장면과 사진은 이 파일에 오지 않는다. */
var timer = null;
onmessage = function (e) {
  var d = e.data || {};
  if (timer) { clearInterval(timer); timer = null; }
  if (d.start) timer = setInterval(function () { postMessage(1); }, Math.max(500, Math.min(10000, Number(d.ms) || 2000)));
};
