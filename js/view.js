/* ============================================================================
 * TRDLsim webport - js/view.js
 *
 * Translation of VIEW.OPP (scrollpanel, gotoview). Written by AI via
 * opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: VIEW.OPP (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * scrollpanel keeps the visible 640x(236-CONSOLE_HEIGHT*8) slice inside the
 * panel: gSETWIN -viewx,-viewy on panel_window, the berth windows follow via
 * gSETWIN gORIGINX-dx,gORIGINY-dy (their positions stay panel-relative,
 * see signal.js where they are created as coord-view). Like the original,
 * the loop leaves the last berth as the current window.
 * License: MIT (c) tomvand
 * ========================================================================== */

function scrollpanel(x, y) {
  let dx, dy;

  gUSE(panel_window);

  dx = x;
  dy = y;

  // Check dat view in beeld blijft
  if (viewx + dx < 0) {
    dx = -viewx;
  }
  if (viewy + dy < 0) {
    dy = -viewy;
  }
  if (viewx + 640 + dx > gWIDTH()) {
    dx = gWIDTH() - viewx - 640;
  }
  if (viewy + (236 - CONSOLE_HEIGHT * 8) + dy > gHEIGHT()) {
    dy = gHEIGHT() - viewy - (236 - CONSOLE_HEIGHT * 8);
  }

  if (dx === 0 && dy === 0) {
    return;
  }

  viewx += dx;
  viewy += dy;

  gSETWIN(-viewx, -viewy);

  // Zorg dat de vensters van de berths meebewegen
  const num = berthlist.length;
  let i = 0;
  while (i < num) {
    gUSE(berthlist[i]);
    gSETWIN(gORIGINX() - dx, gORIGINY() - dy);
    i += 1;
  }
}

function gotoview(viewnr) {
  let dx, dy;

  if (viewpresets[viewnr * 2 + 1] !== 0 || viewpresets[viewnr * 2 + 2] !== 0) {
    gIPRINT("Goto view " + NUM$(viewnr, 5) +
            " @(" + NUM$(viewpresets[viewnr * 2 + 1], 5) +
            "," + NUM$(viewpresets[viewnr * 2 + 2], 5) + ")");
    dx = (viewpresets[viewnr * 2 + 1] - SCREEN_WIDTH / 2) * TILE_WIDTH - viewx;
    dy = (viewpresets[viewnr * 2 + 2] - SCREEN_HEIGHT / 2) * TILE_HEIGHT - viewy;
    scrollpanel(dx, dy);
  }
}
