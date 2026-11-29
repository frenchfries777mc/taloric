'use strict';
// 캐릭터 상태 그림(검색 중·생각 중·코드 실행 중·소리 재생 중) 4프레임씩. test/character-states-mockup 시안에서 만든 16x16 도트를 글자로 옮긴 것이다.
// 글자: G 초록, K 라임, L 검정, B 진한 초록, R 분홍, 나머지는 COL 에 있는 색. . 은 비어 있음. TICKS 는 한 프레임이 머무는 틱 수(sprite.js 의 한 틱 = 140ms), STILL 은 모션 줄이기일 때 보여 줄 프레임.
(function (root) {
  var DATA = {
    COL: {"Y": "#3d4a42", "C": "#54c7b5", "M": "#91dda1", "N": "#78d7ff", "V": "#9b6a3a", "O": "#467e96", "Q": "#f5b301", "S": "#4cb0a9", "D": "#8f6bff", "T": "#ff8a3d", "W": "#2b3a8f", "X": "#e88fb0", "Z": "#c0392b", "H": "#7fd1e8"},
    TICKS: {"search": 2, "think": 3, "code": 2, "sound": 2, "morning": 5, "night": 6, "ding": 3, "guide": 10, "quiz": 10, "sum": 10},
    STILL: {"search": 1, "think": 1, "code": 3, "sound": 1, "morning": 1, "night": 0, "ding": 0, "guide": 0, "quiz": 0, "sum": 0},
    FRAMES: {
      search: [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "G.YYY.KKKKKKKKKG", "GYCCMYLLLLLKGGGG", ".YNCMY....LKG...", ".YNCMY....LKG...", "..YYYVB...LKG...", "...GKLV...LKG...", "GGGGKLLVLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKK.YYY.KKKKKKG", "GGGGYOOOYLLKGGGG", "...GYONNY.LKG...", "...GYONNY.LKG...", "...G.YYYV.LKG...", "...GKL...VLKG...", "GGGGKLLLLLVKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKK.YYY.KKKG", "GGGGKLLYOOOYGGGG", "...GKL.YNNOYG...", "...GKL.YNNOYG...", "...GKL..YYYVG...", "...GKL....LKV...", "GGGGKLLLLLLKGVGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG.Q.", "...GGG....GGGQQQ", "...LKG....GKL.Q.", "GGLGLGGGGGGLGLGG", "GGKK.YYY.KKKKKKG", "GGGGYOOOYLLKGGGG", "...GYONNY.LKG...", "...GYOSNYBLKG...", "...G.YYYV.LKG...", "...GKL...VLKG...", "GGGGKLLLLLVKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      think: [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK.Q..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLBBBBLKG...", "...GKLBBBBLKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["..GGG....GGG....", "..GGG....GGG..Q.", ".L..G....GKLLQ..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLB...LKG...", "...GKLBB..LKG...", "...GKL.BB.LKG...", "...GKL..BBLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["..GGG....GGG...Q", "..GGG....GGG..Q.", ".LLKG....GKL.Q..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG..Q", "...GGG....GGG.Q.", "....KG....GK.Q..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL...BLKG...", "...GKL..BBLKG...", "...GKL.BB.LKG...", "...GKLBB..LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      code: [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLLLLKG...", "...GKLLLLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGKYYYGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLKKLKG...", "...GKLLLLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGYYKYGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLKKLKG...", "...GKLKKLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGYKYYGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKLKKLKG...", "...GKLKKLLLKG...", "...GKLKKKLLKG...", "...GKLKLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGYYYKGKG...", "...GGGLLLLGGG..."],
      ],
      sound: [
        ["..............DD", "...GGG....GGG.D.", "...GGG....GGGDD.", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG.DD", "...GKLB..BLKG.D.", "...GKL.BB.LKGDD.", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        [".DD.............", ".D.GGG....GGG...", "DD.GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", ".DDGKL....LKG...", ".D.GKLB..BLKG...", "DD.GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      morning: [
        ["...GGG....GGG.Q.", "...GGG....GGGQTQ", "....KG....GK..Q.", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGGQ.Q", "G..GGG....GGG.Q.", "G..LKG....GKLQ.Q", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      night: [
        ["DD.GGG...QGGG.QQ", ".D.GGG.WW.GGGQ..", ".DD.KGWWWWGK..QQ", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL.BB.LKG...", "...GKL..B.LKG...", "...GKL.B..LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["DD.GGGQ...GGG.QQ", ".D.GGG.WW.GGGQ..", ".DD.KGWWWWGK..QQ", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      ding: [
        [".Q.GGG....GGGGG.", "QQQGGG....GGG.GG", "QQQLKG....GKLLGG", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL..B.LKG...", "...GKL..B.LKG...", "...GKL....LKG...", "...GKL..B.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        [".Q.GGG....GGG.GG", "QQQGGG....GGG.GG", "QQQLKG....GKLLGG", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL..B.LKG...", "...GKL..B.LKG...", "...GKL....LKG...", "...GKL..B.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      guide: [
        ["...GGG....GGG...", "...GGG.XX.GGG...", "..LLKGXXXXGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "VXXGKL....LKG...", "VXXGKLB..BLKG...", "V..GKL.BB.LKG...", "V..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG.XX.GGG...", "..LLKGXXXXGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "VX.GKL....LKG...", "VXXGKLB..BLKG...", "V.XGKL.BB.LKG...", "V..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      quiz: [
        ["...GGG....GGG...", "...GGGLLLLGGG...", "..LLKG.LLKGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG..Z", "...GKLB..BLKG..V", "...GKL.BB.LKG.V.", "...GKL....LKGV..", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGGLLLLGGG...", "..LLKGKLL.GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGZ", "...GKL....LKG..V", "...GKLB..BLKG.V.", "...GKL.BB.LKGV..", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      sum: [
        ["...GGG..H.GGG...", "...GGG.H..GGG...", "..LLKGV...GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "HHHGKL....LKG...", "HHHGKLB..BLKG...", "HHHGKL.BB.LKG...", "HHHGKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG.HH.GGG...", "...GGGV...GGG...", "..LLKG....GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "HHHGKL....LKG...", "H..GKLB..BLKG...", "H..GKL.BB.LKG...", "H..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
    }
  };
  if (typeof module === 'object' && module.exports) module.exports = DATA; else root.TaloricSpriteFrames = DATA;
})(typeof window !== 'undefined' ? window : this);
