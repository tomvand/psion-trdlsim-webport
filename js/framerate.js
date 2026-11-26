/* ============================================================================
 * TRDLsim webport - js/framerate.js
 *
 * Translation of framerate.opp (frame pacing + simulation clock). Written by
 * AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: framerate.opp (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - SECOND()
 *   follows the same wall-clock second (0..59) as OpoLua's time source.
 * Called once per demo1 loop iteration (js/demo.js); the day-of-week wrap
 * implements the OPL 7->1 / 8->8 rules and flashtimer drives the shared 2s
 * blink used by clock() and the signal drawing.
 * DIVERGENCE (documented, tomvand decision 2026-11-20): delta is measured
 * per frame from the wall clock instead of being derived once per second as
 * timerate/f_cycles - see framerate() below.
 * License: MIT (c) tomvand
 * ========================================================================== */

// Frame timestamps need sub-second resolution, which OPL's SECOND() cannot
// give. performance.now() is monotonic (Date.now can step with NTP); the
// Date.now() branch is the fallback for hosts without the timing API.
function framems() {
  return (typeof performance !== "undefined" && performance !== null &&
          typeof performance.now === "function")
    ? performance.now()
    : Date.now();
}

// Longest frame the simulation ever credits with game time: one frame at the
// original's 15 fps floor. A blocking operation (dialog, timetable, PAUSE(0))
// suspends the loop for far longer than this, so on resume the first frame is
// clamped to a normal one and the clock picks up where it left off instead of
// jumping forward by the stall duration.
const FRAME_MAX_S = 1 / 15;

function framerate() {
  // DIVERGENCE (framerate.opp:18-37): the original computed
  //   delta = timerate / f_cycles
  // once per wall-clock SECOND, from the frame count of the second that just
  // ended - an average that only holds while the loop runs at the
  // hardware-limited 15-20 fps. That limit was not incidental: the
  // sigsperframe feedback below is the throttle that produced it (more signal
  // work per frame -> fewer frames per second). The web port is orders of
  // magnitude faster, so (a) the feedback never settles - f_cycles sits at 60
  // and sigsperframe climbs forever - and (b) any stall leaves f_cycles
  // counting only the frames before the stall, which are then applied to the
  // next full-speed second: the speed jump seen after opening a timetable.
  // Measuring the actual frame gap removes both problems: delta is exact at
  // any frame rate, and a stall costs at most one clamped frame.
  const now = framems();
  let dt;
  if (f_lastms === null) {
    dt = 1 / 60;                          // first frame: no gap to measure
  } else {
    dt = (now - f_lastms) / 1000;
    if (dt < 0) dt = 0;                   // clock stepped backwards
  }
  f_lastms = now;
  if (dt > FRAME_MAX_S) dt = FRAME_MAX_S;
  delta = dt * timerate;

  if (SECOND() !== f_lasttime) {
    f_lasttime = SECOND();
    if (f_cycles > 0) {
      // Stel aantal sigs per frame bij (framerate.opp:26-30). Kept as the
      // source's rule, but capped at one update per signal per frame: the
      // original's cap was the machine's frame rate, which JS does not have,
      // so without it this would grow by one every second forever.
      if (f_cycles > 20) {
        sigsperframe += 1;
      } else if (f_cycles < 15 && sigsperframe > 1) {
        sigsperframe -= 1;
      }
      if (signallist.length > 0 && sigsperframe > signallist.length) {
        sigsperframe = signallist.length;
      }
      f_cycles = 0;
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
