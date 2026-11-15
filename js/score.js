/* ============================================================================
 * TRDLsim webport - js/score.js
 *
 * Translation of score.opp / score.oph. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: score.opp, score.oph (tomvand's OPL).
 * Reference for OPL/g* semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT score -> class score.
 * License: MIT (c) tomvand
 * ========================================================================== */

class score {
  constructor() {
    this.minutessaved = 0;
    this.minuteslost = 0;
    this.maxpossible = 0;
  }
}

function createscore() {
  return new score();
}

function drawscore(sc) {
  let s;
  if (sc.maxpossible !== 0) {
    s = INT(100 * (sc.minutessaved - sc.minuteslost) / sc.maxpossible);
  } else {
    s = 100;
  }
  if (s > 100) s = 100;
  else if (s < 0) s = 0;
  gUSE(score_window);
  gAT(4, gHEIGHT() - 3);
  gFONT(4);
  gPRINTB(NUM$(s, 3) + "%", 30, 1, 1);
}
