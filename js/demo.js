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
 * loop from startuserinput() instead - same body, different caller. Every
 * awaited call in the body is ported now (tmgrinit/tmgrupdate from
 * trainmgr2.opp, updatetimetables from timetable.opp, updatetrains from
 * TRAIN.OPP); lines the original itself left commented stay commented.
 * License: MIT (c) tomvand
 * ========================================================================== */

async function demo1() {
  // LOCAL k%, <train*>t@, <circuit*>c@, <signal*>s@, <timetable*>ttb@ -
  // declared but never used in DEMO.OPP either.
  let k, t, c, s, ttb;

  // tmgrinit (trainmgr2.opp) - async: removetimetable in the cleanup loop
  await tmgrinit();

  GETEVENTA32(v => evstatus = v, ev);
  do {
    framerate();
    updatefailure(failuredevice);               // failure.opp
    //		updateconsole:(0) // Doet niks?
    await userinput();
    gUSE(panel_window);
    updatejunctions();
    updatesignals();
    await updatetimetables();
    //		updatetrain:(t@(1))
    //		updatetrain:(t@(2))
    //		trainmgrupdate:
    await tmgrupdate();          // trainmgr2.opp (async: hour load)
    await updatetrains();
    clock();
  } while (true);   // UNTIL 0
}
