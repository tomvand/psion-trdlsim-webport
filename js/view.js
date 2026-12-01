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
 * viewport grows it with the canvas - gfx.js setViewportSize): gSETWIN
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

  // Check dat view in beeld blijft (visible slice = the virtual screen;
  // the console strip below it is not part of the slice). A panel not
  // bigger than the slice pins that axis at 0: the Modern viewport can
  // outgrow the panel (Tilburg is 1676x200), where the plain right/bottom
  // clamp would compute a negative view and slide the panel off-screen.
  const visW = SCREEN_W;
  const visH = SCREEN_H - 4 - CONSOLE_HEIGHT * 8;   // 236-CH*8 at 240px
  if (viewx + dx < 0) {
    dx = -viewx;
  }
  if (viewy + dy < 0) {
    dy = -viewy;
  }
  if (gWIDTH() <= visW) {
    dx = -viewx;
  } else if (viewx + visW + dx > gWIDTH()) {
    dx = gWIDTH() - viewx - visW;
  }
  if (gHEIGHT() <= visH) {
    dy = -viewy;
  } else if (viewy + visH + dy > gHEIGHT()) {
    dy = gHEIGHT() - viewy - visH;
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
