/* ============================================================================
 * TRDLsim webport - js/view.js
 *
 * Translation of VIEW.OPP (scrollpanel, gotoview). Written by AI via
 * opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: VIEW.OPP (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * scrollpanel keeps the visible SCREEN_Wx(SCREEN_H-4-CONSOLE_HEIGHT*8)
 * slice inside the panel (640x188 on the fixed Series 5 screen; the Modern
 * viewport grows it with the canvas - gfx.js setViewportSize; Faithful
 * runs the original VIEW.OPP clamps verbatim, Modern centres a panel
 * shorter than the slice in it): gSETWIN
 * -viewx,-viewy on panel_window, the berth windows follow via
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

  // Check dat view in beeld blijft. Faithful runs the original VIEW.OPP
  // clamps verbatim - literals and sequential order - so its behaviour
  // is unchanged (the bottom/right clamp may push the view negative for
  // a panel smaller than the slice, exactly like the original; user
  // 2026-12-01). Modern uses allowed view ranges instead: the visible
  // slice is SCREEN_W x (SCREEN_H-4-CONSOLE_HEIGHT*8) - the console
  // strip below it is not part of the slice - and a panel that does not
  // fill the slice gets centred on it vertically (user 2026-12-01; the
  // plain clamp would slide it off-screen. Centre in the SLICE, not the
  // raw canvas: the console strip would otherwise overlap a near-filling
  // panel). The centre offset is a negative viewy, so berths (created
  // coord-view in signal.js) follow via the normal move loop;
  // horizontally the panel stays pinned left.
  if (!dynamicViewport) {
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
  } else {
    const visW = SCREEN_W;
    const visH = SCREEN_H - 4 - CONSOLE_HEIGHT * 8;   // 236-CH*8 at 240px
    const minX = 0;
    const maxX = Math.max(0, gWIDTH() - visW);
    const centred = gHEIGHT() <= visH;
    const minY = centred ? -Math.floor((visH - gHEIGHT()) / 2) : 0;
    const maxY = centred ? minY : gHEIGHT() - visH;
    let nx = viewx + dx;
    let ny = viewy + dy;
    if (nx < minX) nx = minX;
    else if (nx > maxX) nx = maxX;
    if (ny < minY) ny = minY;
    else if (ny > maxY) ny = maxY;
    dx = nx - viewx;
    dy = ny - viewy;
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
    // centre of the visible slice in panel chars (SCREEN_WIDTH/HEIGHT are
    // the fixed 160x30 Series 5 chars; the Modern viewport grows SCREEN_W/H)
    dx = (viewpresets[viewnr * 2 + 1] - SCREEN_W / TILE_WIDTH / 2) * TILE_WIDTH - viewx;
    dy = (viewpresets[viewnr * 2 + 2] - SCREEN_H / TILE_HEIGHT / 2) * TILE_HEIGHT - viewy;
    scrollpanel(dx, dy);
  }
}
