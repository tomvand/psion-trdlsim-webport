/* ============================================================================
 * TRDLsim webport - js/element.js
 *
 * Translation of ELEMENT.OPP / ELEMENT.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: ELEMENT.OPP, ELEMENT.OPH (tomvand's OPL).
 * Reference for OPL/g* semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT element -> class element; element lists are JS arrays (list.js).
 * License: MIT (c) tomvand
 * ========================================================================== */

class element {
  constructor(x, y, sprite) {
    this.x = x;
    this.y = y;
    this.sprite = sprite;
  }
}

function addelementtocircuit(circ, x, y, sprite) {
  circ.elementlist.push(new element(x, y, sprite));
}

function circuitupdateelements(circ) {
  let i = 0;
  gUSE(panel_window);
  const num = circ.elementlist.length;
  while (i < num) {
    const el = circ.elementlist[i];
    gAT(TILE_WIDTH * el.x, TILE_HEIGHT * el.y);
    gCOPY(bmp_element, TILE_WIDTH * el.sprite, TILE_HEIGHT * circ.state, TILE_WIDTH, TILE_HEIGHT, 3);
    i += 1;
  }
}

function drawtext4x8(text, x, y, align, style) {
  let i = 0;
  const num = LEN(text);
  if (align === TEXT_ALIGN_LEFT) {
    gAT(x * TILE_WIDTH, y * TILE_HEIGHT);
  } else if (align === TEXT_ALIGN_RIGHT) {
    gAT((x - num + 1) * TILE_WIDTH, y * TILE_HEIGHT);
  } else {
    gAT((x - num / 2.0 + 0.5) * TILE_WIDTH, y * TILE_HEIGHT);
  }
  while (i < num) {
    gCOPY(bmp_text4x8, (ASC(MID$(text, i + 1, 1)) - 32) * TILE_WIDTH, style * TILE_HEIGHT,
          TILE_WIDTH, TILE_HEIGHT, 3);
    gMOVE(TILE_WIDTH, 0);
    i += 1;
  }
}

function drawsymbol(x, y, symbol) {
  gAT(x * TILE_WIDTH, y * TILE_HEIGHT);
  gCOPY(bmp_symbol, symbol * TILE_WIDTH, 0, TILE_WIDTH, TILE_HEIGHT, 3);
}
