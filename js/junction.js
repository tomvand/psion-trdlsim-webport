/* ============================================================================
 * TRDLsim webport - js/junction.js
 *
 * Translation of JUNCTION.OPP / JUNCTION.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: JUNCTION.OPP, JUNCTION.OPH (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT junction -> class junction; connect_name/connect keep OPL 1-based
 * slots (connect_name$(3,255) -> ["","","",""]). OPL ALLOC treated as
 * zero-filled (workingdir% never assigned by createjunction).
 * License: MIT (c) tomvand
 * ========================================================================== */

class junction {
  constructor() {
    this.type = TYPE_JUNCTION;
    this.name = "";
    this.state = STATE_FREE;
    this.numtrains = 0;
    this.length = 0;
    this.speedlim = 0;
    this.lockedbysignal = null;   // addr van signal
    this.lockedbytrain = 0;       // true, false
    this.connect_name = ["", "", "", ""];
    this.connect = [null, null, null, null];
    this.basedir = 0;
    this.dir = 0;
    this.tgt_dir = 0;
    this.dirspeed = 0;
    this.x = 0;
    this.y = 0;
    this.sprite = 0;
    this.defaultdir = DIR_NONE;
    this.pair_name = "";
    this.pair = null;             // gekoppelde wissel
    this.pair_asym = 0;           // is 1 als asymmetrisch
    this.slip_name = "";
    this.slip = null;
    this.slip_alt = null;
    this.workingdir = 0;
    this.trainlist = [];
  }
}

function createjunction(name, base_name, nor_name, alt_name, basedir, len, lim, dir, speed, x, y, sprite, pair) {
  const addr = new junction();
  addr.name = name;
  addr.connect_name[JN_DIR_BASE] = base_name;
  addr.connect_name[JN_DIR_NOR] = nor_name;
  addr.connect_name[JN_DIR_ALT] = alt_name;
  addr.basedir = basedir;
  addr.length = len;
  addr.speedlim = lim;
  addr.dir = dir;
  addr.tgt_dir = dir;
  addr.dirspeed = speed;
  addr.x = x;
  addr.y = y;
  addr.sprite = sprite;
  addr.pair_name = pair;
  addr.trainlist = createlist();
  junctionlist = addptrlist(junctionlist, addr);
  return addr;
}

function getjunctionbyname(tgtname) {
  let i = 0;
  const num = junctionlist.length;
  while (i < num) {
    const jn = junctionlist[i];
    if (UPPER$(jn.name) === UPPER$(tgtname)) return jn;
    i += 1;
  }
  return null;
}

function drawjunction(jn, busy) {
  gUSE(panel_window);
  gAT(TILE_WIDTH * jn.x, TILE_HEIGHT * jn.y);
  if (busy === 0) {
    gCOPY(bmp_junction, TILE_WIDTH * jn.sprite, TILE_HEIGHT * jn.state, TILE_WIDTH, TILE_HEIGHT, 3);
  } else {
    gCOPY(bmp_junction, TILE_WIDTH * jn.sprite, TILE_HEIGHT * STATE_BLOCKED, TILE_WIDTH, TILE_HEIGHT, 3);
  }
}

function activatejunction(jn) {
  activejnlist = addptrlist(activejnlist, jn);
}

function deactivatejunction(jn) {
  let i = 0;
  let num = activejnlist.length;
  while (i < num) {
    if (activejnlist[i] === jn) {
      activejnlist = removeptrfromlist(activejnlist, i);
      i -= 1;
      num -= 1;
    }
    i += 1;
  }
}

function updatejunctions() {
  let i = 0;
  let num = activejnlist.length;
  while (i < num) {
    const jn = activejnlist[i];
    const tgt = jn.tgt_dir;
    if (jn.dir < tgt) {
      jn.dir = jn.dir + jn.dirspeed * delta;
      if (jn.dir > tgt) {
        jn.dir = jn.tgt_dir;
      }
    } else if (jn.dir > tgt) {
      jn.dir = jn.dir - jn.dirspeed * delta;
      if (jn.dir < tgt) {
        jn.dir = jn.tgt_dir;
      }
    }
    if (jn.dir === jn.tgt_dir) {
      drawjunction(jn, 0);
      deactivatejunction(jn);
      i -= 1;
      num -= 1;
    }
    i += 1;
  }
}

function cansetjunctiondir(jn, tgt) {
  if (jn.tgt_dir === tgt) {
    return 1;
  }
  let can = 1;
  if (jn.lockedbysignal !== null || jn.lockedbytrain !== 0) {
    can = 0;
  }
  if (jn.pair !== null) {
    const pair = jn.pair;
    if (pair.lockedbysignal !== null || pair.lockedbytrain !== 0) {
      can = 0;
    }
  }
  return can;
}

function setjunctiondir(jn, tgt) {
  if (jn.tgt_dir === tgt) {
    return;
  }
  jn.tgt_dir = tgt;
  activatejunction(jn);
  drawjunction(jn, 1);
  if (jn.pair !== null) {
    let pair_tgt;
    if (jn.pair_asym === 0) {
      pair_tgt = tgt;
    } else if (tgt === JN_DIR_NOR) {
      pair_tgt = JN_DIR_ALT;
    } else {
      pair_tgt = JN_DIR_NOR;
    }
    const pair = jn.pair;
    pair.tgt_dir = pair_tgt;
    activatejunction(pair);
    drawjunction(pair, 1);
  }
}
