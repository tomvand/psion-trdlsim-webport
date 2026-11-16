/* ============================================================================
 * TRDLsim webport - js/framerate.js
 *
 * Translation of framerate.opp (frame pacing + simulation clock). Written by
 * AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: framerate.opp (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - SECOND()
 *   follows the same wall-clock second (0..59) as OpoLua's time source.
 * Called once per demo1 loop iteration (js/demo.js): f_cycles counts the
 * iterations inside one wall-clock SECOND, delta = timerate/f_cycles keeps
 * sim time at real speed (timerate = 2x), the day-of-week wrap implements
 * the OPL 7->1 / 8->8 rules and flashtimer drives the shared 2s blink used
 * by clock() and the signal drawing.
 * License: MIT (c) tomvand
 * ========================================================================== */

function framerate() {
  if (SECOND() !== f_lasttime) {
    f_lasttime = SECOND();
    if (f_cycles > 0) {
      if (f_cycles < 10) {
        //				gIPRINT "WARNING: Low framerate! "+GEN$(f_cycles%,10)+" FPS!"
        f_cycles = 10;
      }
      // Stel aantal sigs per frame bij
      if (f_cycles > 20) {
        sigsperframe += 1;
      } else if (f_cycles < 15 && sigsperframe > 1) {
        sigsperframe -= 1;
      }
      //			 gIPRINT NUM$(f_cycles%,8)+", "+GEN$(sigsperframe%,5)
      delta = timerate / f_cycles;
      f_cycles = 0;
    } else {
      delta = 0.01;
    }
  } else {
    f_cycles += 1;
  }
  time += delta;
  if (time >= 86400) {
    time = 0;
    dayofwk += 1;
    if (dayofwk === 9) {
      dayofwk = 8;
    } else if (dayofwk === 8) {
      dayofwk = 1;
    }
  }
  flashtimer += delta / timerate;
  if (flashtimer > 2.0) {
    flashtimer -= 2.0;
  }
}
