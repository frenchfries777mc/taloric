'use strict';
// 캐릭터 상태 그림(검색 중·생각 중·코드 실행 중·소리 재생 중) 4프레임씩. test/character-states-mockup 시안에서 만든 16x16 도트를 글자로 옮긴 것이다.
// 글자: G 초록, K 라임, L 검정, B 진한 초록, R 분홍, 나머지는 COL 에 있는 색. . 은 비어 있음. TICKS 는 한 프레임이 머무는 틱 수(sprite.js 의 한 틱 = 140ms), STILL 은 모션 줄이기일 때 보여 줄 프레임.
(function (root) {
  var DATA = {
    COL: {"Y": "#e8793a", "C": "#c0392b", "M": "#ffd2a8", "N": "#a8481c", "V": "#3b82f6", "O": "#f5b301", "Q": "#a8c7ff", "S": "#1d4ed8", "D": "#b05ad6", "T": "#2fb5e0", "W": "#ffffff", "X": "#e6c3ff", "Z": "#6d28a8", "H": "#3d4a42", "J": "#54c7b5", "a": "#91dda1", "b": "#78d7ff", "c": "#9b6a3a", "d": "#467e96", "e": "#4cb0a9", "f": "#8f6bff", "g": "#ff8a3d", "h": "#2b3a8f", "i": "#e88fb0", "j": "#7fd1e8"},
    TICKS: {"m-haiku": 3, "m-haiku-t": 3, "m-gemini": 3, "m-gemini-t": 3, "m-gemma": 3, "m-gemma-t": 3, "m-taloric": 3, "m-taloric-t": 3, "search": 2, "think": 3, "code": 2, "sound": 2, "morning": 5, "night": 6, "ding": 3, "celebrate": 3, "guide": 10, "quiz": 10, "sum": 10},
    STILL: {"m-haiku": 0, "m-haiku-t": 0, "m-gemini": 0, "m-gemini-t": 0, "m-gemma": 0, "m-gemma-t": 0, "m-taloric": 0, "m-taloric-t": 0, "search": 1, "think": 1, "code": 3, "sound": 1, "morning": 1, "night": 0, "ding": 0, "celebrate": 1, "guide": 0, "quiz": 0, "sum": 0},
    FRAMES: {
      "m-haiku": [
        ["...YYY....YYY...", "...YYY.CC.YYY...", "..LLMYCCCCYMLL..", "YYLLMYYYYYYMLLYY", "YYMMMMMMMMMMMMMY", "YYYYMLLLLLLMYYYY", "...YML....LMY...", "...YMLN..NLMY...", "...YML.NN.LMY...", "...YML....LMY...", "YYYYMLLLLLLMYYYY", "YYMMMMMMMMMMMMMY", "YYYYMYYYYYYMYYYY", "...YMY....YMY...", "...YMY....YMY...", "...YYY....YYY..."],
      ],
      "m-haiku-t": [
        ["...YYY....YYY...", "...YYY.CC.YYY...", "..LLMYCCCCYMLL..", "YYLLMYYYYYYMLLYY", "YYMMMMMMMMMMMMMY", "YYYYMLLLLLLMYYYY", "...YML....LMY...", "...YMLN..NLMY...", "...YML.NN.LMY...", "...YML....LMY...", "YYYYMLLLLLLMYYYY", "YYMMMMMMMMMMMMMY", "YYYYMYYYYYYMYYYY", "...YMY....YMY...", "...YMY....YMY...", "...YYY....YYY..."],
        ["...YYY....YYY...", "...YYY.CC.YYY...", "..LLMYCCCCYMLL..", "YYLLMYYYYYYMLLYY", "YYMMMMMMMMMMMMMY", "YYYYMLLLLLLMYYYY", "...YML....LMY...", "...YML.NN.LMY...", "...YML.NN.LMY...", "...YML....LMY...", "YYYYMLLLLLLMYYYY", "YYMMMMMMMMMMMMMY", "YYYYMYYYYYYMYYYY", "...YMY....YMY...", "...YMY....YMY...", "...YYY....YYY..."],
      ],
      "m-gemini": [
        ["...VVV.OO.VVV...", "...VVVOOOOVVV...", "..LLQV.OO.VQLL..", "VVLLQVVVVVVQLLVV", "VVQQQQQQQQQQQQQV", "VVVVQLLLLLLQVVVV", "...VQL....LQV...", "...VQLS..SLQV...", "...VQL.SS.LQV...", "...VQL....LQV...", "VVVVQLLLLLLQVVVV", "VVQQQQQQQQQQQQQV", "VVVVQVVVVVVQVVVV", "...VQV....VQV...", "...VQV....VQV...", "...VVV....VVV..."],
      ],
      "m-gemini-t": [
        ["...VVV.OO.VVV...", "...VVVOOOOVVV...", "..LLQV.OO.VQLL..", "VVLLQVVVVVVQLLVV", "VVQQQQQQQQQQQQQV", "VVVVQLLLLLLQVVVV", "...VQL....LQV...", "...VQLS..SLQV...", "...VQL.SS.LQV...", "...VQL....LQV...", "VVVVQLLLLLLQVVVV", "VVQQQQQQQQQQQQQV", "VVVVQVVVVVVQVVVV", "...VQV....VQV...", "...VQV....VQV...", "...VVV....VVV..."],
        ["...VVV.OO.VVV...", "...VVVOOOOVVV...", "..LLQV.OO.VQLL..", "VVLLQVVVVVVQLLVV", "VVQQQQQQQQQQQQQV", "VVVVQLLLLLLQVVVV", "...VQL....LQV...", "...VQL.SS.LQV...", "...VQL.SS.LQV...", "...VQL....LQV...", "VVVVQLLLLLLQVVVV", "VVQQQQQQQQQQQQQV", "VVVVQVVVVVVQVVVV", "...VQV....VQV...", "...VQV....VQV...", "...VVV....VVV..."],
      ],
      "m-gemma": [
        ["...DDD.TT.DDD...", "...DDDTWTTDDD...", "..LLXD.TT.DXLL..", "DDLLXDDDDDDXLLDD", "DDXXXXXXXXXXXXXD", "DDDDXLLLLLLXDDDD", "...DXL....LXD...", "...DXLZ..ZLXD...", "...DXL.ZZ.LXD...", "...DXL....LXD...", "DDDDXLLLLLLXDDDD", "DDXXXXXXXXXXXXXD", "DDDDXDDDDDDXDDDD", "...DXD....DXD...", "...DXD....DXD...", "...DDD....DDD..."],
      ],
      "m-gemma-t": [
        ["...DDD.TT.DDD...", "...DDDTWTTDDD...", "..LLXD.TT.DXLL..", "DDLLXDDDDDDXLLDD", "DDXXXXXXXXXXXXXD", "DDDDXLLLLLLXDDDD", "...DXL....LXD...", "...DXLZ..ZLXD...", "...DXL.ZZ.LXD...", "...DXL....LXD...", "DDDDXLLLLLLXDDDD", "DDXXXXXXXXXXXXXD", "DDDDXDDDDDDXDDDD", "...DXD....DXD...", "...DXD....DXD...", "...DDD....DDD..."],
        ["...DDD.TT.DDD...", "...DDDTWTTDDD...", "..LLXD.TT.DXLL..", "DDLLXDDDDDDXLLDD", "DDXXXXXXXXXXXXXD", "DDDDXLLLLLLXDDDD", "...DXL....LXD...", "...DXL.ZZ.LXD...", "...DXL.ZZ.LXD...", "...DXL....LXD...", "DDDDXLLLLLLXDDDD", "DDXXXXXXXXXXXXXD", "DDDDXDDDDDDXDDDD", "...DXD....DXD...", "...DXD....DXD...", "...DDD....DDD..."],
      ],
      "m-taloric": [
        ["...GGG..K.GGG...", "...GGG.KK.GGG...", "..LLKG..G.GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "m-taloric-t": [
        ["...GGG..K.GGG...", "...GGG.KK.GGG...", "..LLKG..G.GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG..K.GGG...", "...GGG.KK.GGG...", "..LLKG..G.GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "search": [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL....LKG...", "...GKLBBBBLKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLBBBBLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLBBBBLKG...", "...GKLBBBBLKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKLBBBBLKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "think": [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK.O..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLBBBBLKG...", "...GKLBBBBLKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["..GGG....GGG....", "..GGG....GGG..O.", ".L..G....GKLLO..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLB...LKG...", "...GKLBB..LKG...", "...GKL.BB.LKG...", "...GKL..BBLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["..GGG....GGG...O", "..GGG....GGG..O.", ".LLKG....GKL.O..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG..O", "...GGG....GGG.O.", "....KG....GK.O..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL...BLKG...", "...GKL..BBLKG...", "...GKL.BB.LKG...", "...GKLBB..LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "code": [
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLLLLKG...", "...GKLLLLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGKHHHGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLKKLKG...", "...GKLLLLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGHHKHGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKKKLLKG...", "...GKLKLKKLKG...", "...GKLKKLLLKG...", "...GKLLLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGHKHHGKG...", "...GGGLLLLGGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "....KG....GK....", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKLKLKKLKG...", "...GKLKKLLLKG...", "...GKLKKKLLKG...", "...GKLKLLLLKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKGHHHKGKG...", "...GGGLLLLGGG..."],
      ],
      "sound": [
        ["..............ff", "...GGG....GGG.f.", "...GGG....GGGff.", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG.ff", "...GKLB..BLKG.f.", "...GKL.BB.LKGff.", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        [".ff.............", ".f.GGG....GGG...", "ff.GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", ".ffGKL....LKG...", ".f.GKLB..BLKG...", "ff.GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "morning": [
        ["...GGG....GGG.O.", "...GGG....GGGOgO", "....KG....GK..O.", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGGO.O", "G..GGG....GGG.O.", "G..LKG....GKLO.O", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "night": [
        ["ff.GGG...OGGG.OO", ".f.GGG.hh.GGGO..", ".ff.KGhhhhGK..OO", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL.BB.LKG...", "...GKL..B.LKG...", "...GKL.B..LKG...", "...GKL.BB.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["ff.GGGO...GGG.OO", ".f.GGG.hh.GGGO..", ".ff.KGhhhhGK..OO", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKL....LKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "ding": [
        [".O.GGG....GGGGG.", "OOOGGG....GGG.GG", "OOOLKG....GKLLGG", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL..B.LKG...", "...GKL..B.LKG...", "...GKL....LKG...", "...GKL..B.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        [".O.GGG....GGG.GG", "OOOGGG....GGG.GG", "OOOLKG....GKLLGG", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL..B.LKG...", "...GKL..B.LKG...", "...GKL....LKG...", "...GKL..B.LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "celebrate": [
        ["................", "...GGG....GGG...", "...GGG....GGG...", "...LKG....GKL...", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKG...", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GGG....GGG..."],
        [".O.GGGOROOGGG.f.", "G..GGG.OO.GGG..G", "G..LKG.OO.GKL..G", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "g..GKLB..BLKG.O.", "..TGKL.BB.LKG...", "...GKL....LKGg..", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", ".T.GKG.f..GKG.R.", "...GGG....GGG..."],
        ["...GGG...TGGG...", "G..GGGO...GGG..G", "GR.LKG....GKL.gG", "GGLGLGGGGGGLGLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG...", "...GKLB..BLKG...", "...GKL.BB.LKGR..", ".f.GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGT", "O..GKG..g.GKG...", "...GKG....GKG...", ".f.GGG....GGG..."],
      ],
      "guide": [
        ["...GGG....GGG...", "...GGG.ii.GGG...", "..LLKGiiiiGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "ciiGKL....LKG...", "ciiGKLB..BLKG...", "c..GKL.BB.LKG...", "c..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGG.ii.GGG...", "..LLKGiiiiGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "ci.GKL....LKG...", "ciiGKLB..BLKG...", "c.iGKL.BB.LKG...", "c..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "quiz": [
        ["...GGG....GGG...", "...GGGLLLLGGG...", "..LLKG.LLKGKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "...GKL....LKG..C", "...GKLB..BLKG..c", "...GKL.BB.LKG.c.", "...GKL....LKGc..", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG....GGG...", "...GGGLLLLGGG...", "..LLKGKLL.GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGC", "...GKL....LKG..c", "...GKLB..BLKG.c.", "...GKL.BB.LKGc..", "...GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
      "sum": [
        ["...GGG..j.GGG...", "...GGG.j..GGG...", "..LLKGc...GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "jjjGKL....LKG...", "jjjGKLB..BLKG...", "jjjGKL.BB.LKG...", "jjjGKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
        ["...GGG.jj.GGG...", "...GGGc...GGG...", "..LLKG....GKLL..", "GGLLKGGGGGGKLLGG", "GGKKKKKKKKKKKKKG", "GGGGKLLLLLLKGGGG", "jjjGKL....LKG...", "j..GKLB..BLKG...", "j..GKL.BB.LKG...", "j..GKL....LKG...", "GGGGKLLLLLLKGGGG", "GGKKKKKKKKKKKKKG", "GGGGKGGGGGGKGGGG", "...GKG....GKG...", "...GKG....GKG...", "...GGG....GGG..."],
      ],
    }
  };
  if (typeof module === 'object' && module.exports) module.exports = DATA; else root.TaloricSpriteFrames = DATA;
})(typeof window !== 'undefined' ? window : this);
