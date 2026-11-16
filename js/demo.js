/* ============================================================================
 * TRDLsim webport - js/demo.js
 *
 * Translation of DEMO.OPP (demo1: the game's frame loop). Written by AI via
 * opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: DEMO.OPP (tomvand's OPL); TRDLsim.opp:231 calls demo1 as the last
 * statement of PROC TRDLsim.
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - event/IO
 * contracts (GETEVENTA32, IOYIELD) are the ones documented in
 * js/runtime/events.js, translated from OpoLua's behaviour.
 * The port keeps TRDLsim() returning (the harness awaits it) and starts the
 * loop from startuserinput() instead - same body, different caller. Calls
 * whose modules are not ported yet stay as comments, like the original's
 * own commented-out lines.
 * License: MIT (c) tomvand
 * ========================================================================== */

async function demo1() {
  // LOCAL k%, <train*>t@, <circuit*>c@, <signal*>s@, <timetable*>ttb@ -
  // declared but never used in DEMO.OPP either.
  let k, t, c, s, ttb;

  //	trainmgrinit:
  // tmgrinit: - trainmgr2.opp not ported yet (train manager setup)

  GETEVENTA32(v => evstatus = v, ev);
  do {
    framerate();
    updatefailure(failuredevice);               // failure.opp
    //		updateconsole:(0) // Doet niks?
    await userinput();
    gUSE(panel_window);
    updatejunctions();
    updatesignals();
    // updatetimetables: - timetable.opp not ported yet
    //		updatetrain:(t@(1))
    //		updatetrain:(t@(2))
    //		trainmgrupdate:
    // tmgrupdate: - trainmgr2.opp not ported yet
    // updatetrains: - TRAIN.OPP not ported yet
    clock();
  } while (true);   // UNTIL 0
}
