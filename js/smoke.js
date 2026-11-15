/* ============================================================================
 * TRDLsim webport - js/smoke.js
 *
 * Phase 1 end-to-end smoke test for the runtime layers (assets, language
 * builtins, graphics, virtual filesystem, events/frame pump). Replaced by
 * the ported game modules in Phase 2 - the manifest entry and this file
 * then go away together.
 *
 * Everything runs inside one async IIFE (no top-level identifiers - the
 * build concatenates every JS file into ONE script scope, so top-level
 * names in this file could collide with the runtime). The resolved value of
 * globalThis.__spikeDone is a flat result object:
 *   { ..., fails: [ "name: got ... want ..." ], ok: bool }  or
 *   { error: "..." } if anything threw (the harness prints it and fails).
 *
 * Runs headless (node harness) only - pixel counts are only asserted with
 * lower bounds, never exact values. In a real browser (dlgHasDOM() true)
 * the suite is skipped and the game itself is started instead, so opening
 * index.html shows the panel picker rather than the Phase-1 test render.
 * ========================================================================== */
globalThis.__spikeDone = (async () => {
  const res = {};
  const fails = [];
  const chk = (name, got, want) => {
    if (got !== want) fails.push(name + ": got " + JSON.stringify(got) + " want " + JSON.stringify(want));
  };
  const ge = (name, got, min) => {
    if (!(got >= min)) fails.push(name + ": got " + JSON.stringify(got) + " want >= " + min);
  };
  const nonWhite = id => {
    const d = id.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255 || d[i + 3] !== 255) n++;
    }
    return n;
  };
  const keyEv = key => ({
    key, code: "Key" + key, repeat: false,
    ctrlKey: false, altKey: false, shiftKey: false,
    getModifierState: () => false,
    preventDefault() {},
  });

  try {
    // Browser entry: skip the harness suite, boot the game (real DOM
    // dialogs). The node harness shims createElement so dlgHasDOM() is false.
    if (dlgHasDOM()) {
      await loadAssets();
      try {
        await TRDLsim();              // file + timetable dialogs, then parse
      } catch (e) {
        if (!(e instanceof OplStop)) throw e;   // Cancel -> STOP, leave as-is
      }
      flushGraphics();
      res.mode = "browser";
      res.ok = true;
      return res;
    }

    // ---------------------------------------------------------------- assets
    await loadAssets();
    res.assets = "ok";

    // ------------------------------------------------- language builtins
    chk("LEN", LEN("abc"), 3);
    chk("CHR$", CHR$(65), "A");
    chk("ASC", ASC("A"), 65);
    chk("ASC empty", ASC(""), 0);
    chk("LEFT$", LEFT$("ABCDEF", 3), "ABC");
    chk("RIGHT$", RIGHT$("ABCDEF", 3), "DEF");
    chk("MID$", MID$("ABCDEF", 2, 3), "BCD");
    chk("UPPER$", UPPER$("aBc"), "ABC");
    chk("REPT$", REPT$("ab", 3), "ababab");
    chk("LOC", LOC("The Quick", "QUI"), 5);
    chk("LOC absent", LOC("abc", "z"), 0);
    chk("VAL", VAL("42"), 42);
    chk("VAL hex", VAL("0x1F"), 31);
    try {
      VAL("abc");
      chk("VAL throw", "no throw", "OplError");
    } catch (e) {
      chk("VAL throw", e instanceof OplError ? e.code : String(e), KErrInvalidArgs);
    }
    chk("FIX$", FIX$(3.14159, 2, 6), "3.14");
    chk("FIX$ overflow", FIX$(1234.5, 2, 4), "****");
    chk("FIX$ pad", FIX$(12.3456, 2, -8), "   12.35");
    chk("GEN$", GEN$(1.5, 6), "1.5");
    chk("GEN$ sci", GEN$(0.00001234, 10), "1.234e-05");
    chk("NUM$", NUM$(2.5, 4), "3");
    chk("NUM$ neg", NUM$(-2.5, 4), "-3");
    chk("NUM$ overflow", NUM$(12345, 3), "***");
    chk("NUM$ pad", NUM$(7.4, -4), "   7");
    chk("DAYNAME$ mon", DAYNAME$(1), "Mon");
    chk("DAYNAME$ sun", DAYNAME$(7), "Sun");
    chk("INT", INT(-2.7), -2);
    chk("ERR$", ERR$(KErrNotExists), "KErrNotExists");
    chk("ERR$ eof", ERR$(KErrEof), "KErrEof");
    RANDOMIZE(42);
    const r1 = RND();
    RANDOMIZE(42);
    chk("RND deterministic", RND() === r1, true);
    ge("RND range", r1 >= 0 && r1 < 1, true);

    // ONERR machinery
    let jumped = false;
    oplOnerr = () => { jumped = true; };
    let caught = false;
    try { throw new OplError(KErrNotExists); } catch (e) { caught = onerrCatch(e); }
    chk("onerrCatch", [caught, jumped, oplErr, oplOnerr === null].join(","), "true,true,-33,true");
    try { STOP(); chk("STOP", "no throw", "OplStop"); } catch (e) { chk("STOP", e instanceof OplStop, true); }

    // async builtin (silent where there is no audio)
    const tBeep = evPerfNow();
    await BEEP(5, 10);
    ge("BEEP waited", Math.round(evPerfNow() - tBeep), 8);

    // ------------------------------------------------------------- graphics
    const win = gCREATE(10, 20, 240, 70, true, 0);
    gUSE(win);
    gBORDER(0);                                // CONSOLE.OPP style full-window frame
    gFONT(4);
    gCOLOR(0, 0, 0);
    gAT(4, 40);
    gPRINT("SMOKE 123");
    ge("gPRINT advanced x", gX() > 4, true);
    chk("gPRINT kept y", gY(), 40);
    const tw = gTWIDTH("HELLO").w;
    let twSum = 0;
    for (const ch of "HELLO") twSum += COURIER8.widths[ch.charCodeAt(0)];
    chk("gTWIDTH", tw, twSum);
    chk("gWIDTH", gWIDTH(), 240);
    chk("gHEIGHT", gHEIGHT(), 70);
    chk("gORIGINX", gORIGINX(), 10);
    chk("gORIGINY", gORIGINY(), 20);
    gAT(60, 62);
    gPRINTB("CTR", 120, 3);                    // clear box + centre align
    const sig = gLOADBIT("signal", 0);         // makes the bitmap current
    gUSE(win);
    gAT(200, 10);
    gCOPY(sig, 0, 0, 8, 32, 3);                // sprite blit at the pen position
    const winCtx = contexts.get(win).c;
    ge("window ink", nonWhite(winCtx.getImageData(0, 0, 240, 70)), 100);
    ge("glyph ink", nonWhite(winCtx.getImageData(4, 33, 6, 7)), 1);        // 'S' of SMOKE
    ge("printB ink", nonWhite(winCtx.getImageData(90, 55, 60, 8)), 1);     // centred CTR
    ge("sprite ink", nonWhite(winCtx.getImageData(200, 10, 8, 32)), 1);
    gIPRINT("Smoke info", 0);
    ge("iprint ink", nonWhite(contexts.get(infowin.id).c.getImageData(0, 0, infowin.w, infowin.h)), 500);
    BUSY("Loading...", 1);
    ge("busy ink", nonWhite(contexts.get(busywin.id).c.getImageData(0, 0, busywin.w, busywin.h)), 500);
    BUSY(null);                                // BUSY OFF
    chk("busy closed", busywin, null);
    gVISIBLE(false);
    chk("gVISIBLE off", contexts.get(win).visible, false);
    gVISIBLE(true);

    // ------------------------------------------------- virtual filesystem
    const P = "D:\\programmas\\TRDLsim\\PANEL\\";
    const textMode = 0x0000 | 0x0020 | 0x0400;   // open + text + share (game's mode)
    let h = 0, txt = "", r = 0;

    r = IOOPEN(v => h = v, P + "DenHaagHS\\DenHaag.pnl", textMode);
    chk("open pnl", r, KErrNone);
    const pnlLines = [];
    for (;;) {
      r = IOREAD(h, v => txt = v, 255);
      if (r < 0) break;
      pnlLines.push(txt);
    }
    chk("pnl eof", r, KErrEof);
    chk("pnl line count", pnlLines.length, 11);          // 10 CRLF + unterminated tail
    chk("pnl first", pnlLines[0], "TRDLsim v0.2");
    chk("pnl second", pnlLines[1], "SIZE 160,30");
    chk("pnl last (tail divergence)", pnlLines[10], "INCLUDE Laa");
    chk("pnl version gate", UPPER$(pnlLines[0]) === "TRDLSIM V0.2", true);
    chk("close pnl", IOCLOSE(h), KErrNone);
    chk("close twice", IOCLOSE(h), KErrInvalidArgs);
    chk("read closed", IOREAD(h, v => txt = v, 255), KErrInvalidArgs);

    const stock = P + "DenHaagHS\\Timetable\\Empty\\stock.ttb";
    r = IOOPEN(v => h = v, stock, textMode);
    chk("open stock", r, KErrNone);
    r = IOREAD(h, v => txt = v, 255);
    chk("stock line1", txt, "VIRMIV,100,160,140,1350,60");
    r = IOREAD(h, v => txt = v, 255);
    chk("stock line2 (unterminated tail)", txt, "VIRMVI,150,240,140,1350,60");
    r = IOREAD(h, v => txt = v, 255);                     // past the tail
    chk("stock eof after tail", r, KErrEof);
    IOCLOSE(h);

    r = IOOPEN(v => h = v, stock, textMode);
    r = IOREAD(h, v => txt = v, 5);                     // over maxLen
    chk("record err", r, KErrRecord);
    chk("record data", txt, "VIRMI");                   // truncated line written
    IOCLOSE(h);

    r = IOOPEN(v => h = v, stock, 0x0000 | 0x0400);      // binary (no text flag)
    chk("open binary", r, KErrNone);
    r = IOREAD(h, v => txt = v, 4);
    chk("bin chunk1", [r, txt].join(","), "4,VIRM");
    r = IOREAD(h, v => txt = v, 4);
    chk("bin chunk2", [r, txt].join(","), "4,IV,1");
    IOCLOSE(h);

    r = IOOPEN(v => h = v, P + "Tilburg\\timetable\\DRGL 2011\\nope.ttb", textMode);
    chk("missing file", r, KErrNotExists);
    chk("missing handle", h, -1);

    // DIR$: the game passes PanelDir$+"timetable\" (lowercase - the real
    // dirs are Timetable for DenHaag*/Tombroek) - lookups are case-insensitive
    // and the entries keep the prefix AS PASSED + real-case child.
    const ttHS = P + "DenHaagHS\\timetable\\";
    res.dirHS = DIR$(ttHS);
    chk("dirHS", res.dirHS, ttHS + "Empty");
    chk("dirHS pop", DIR$(""), "");
    chk("dirHS strip", RIGHT$(res.dirHS, LEN(res.dirHS) - LEN(ttHS)), "Empty");
    const ttOud = P + "DenHaagOud\\timetable\\";
    chk("dirOud (empty dir on disk)", DIR$(ttOud), ttOud + "Empty");
    const ttTom = P + "Tombroek\\timetable\\";
    chk("dirTom (empty dir on disk)", DIR$(ttTom), ttTom + "Empty");
    const ttTil = P + "Tilburg\\timetable\\";
    res.dirTil = DIR$(ttTil);
    chk("dirTil", res.dirTil, ttTil + "DRGL 2011");
    chk("dirTil pop", DIR$(""), "");

    const ttGlob = ttTil + "DRGL 2011\\";
    res.globFirst = DIR$(ttGlob + "*.ttb");
    chk("glob first", res.globFirst, ttGlob + "13600.ttb");
    let globN = 1;
    for (let g = DIR$(""); g !== ""; g = DIR$("")) globN++;
    chk("glob count", globN, 13);
    let last = DIR$(ttGlob + "*.ttb");
    for (let g = DIR$(""); g !== ""; g = DIR$("")) last = g;
    chk("glob last", last, ttGlob + "init.ttb");
    res.globLast = last;
    chk("glob case-insens", DIR$(ttGlob + "INIT.TTB"), ttGlob + "init.ttb");
    chk("glob none", DIR$(ttGlob + "*.xyz"), "");

    chk("EXIST file", EXIST(P + "Tilburg\\Tilburg.pnl"), true);
    chk("EXIST dir", EXIST(P + "Tilburg\\timetable"), true);
    chk("EXIST missing", EXIST(P + "Tilburg\\nope.pnl"), false);

    // --------------------------------------------------------------- events
    // 1) GETEVENTA32 arm: status set to -46 synchronously, buffer untouched
    let st = 0;
    const ev1 = evNewWords();
    GETEVENTA32(v => st = v, ev1);
    chk("arm pending", st, KErrFilePending);
    chk("arm no event", ev1[1], 0);

    // 2) a DOM key press arrives: keydown first (bit 0x400 set -> the game
    //    tells it from keypresses with `(ev&(1) AND &400)=0`)
    evOnKeydown(keyEv("A"));
    chk("keydown delivered", st, KErrNone);
    chk("keydown type", ev1[1], KEvType.keydown);
    chk("keydown scan", ev1[3], 65);

    // 3) re-arm: the queued keypress completes the request
    GETEVENTA32(v => st = v, ev1);
    chk("keypress delivered", ev1[1], 65);
    chk("keypress scan", ev1[3], 65);
    chk("keypress mods", ev1[4], 0);

    // 4) single-slot model: arming GET cancels the outstanding request with
    //    -48 (never signalled, ev&() untouched = the game's stale-reprocess quirk)
    let st2 = 0;
    GETEVENTA32(v => st2 = v, ev1);
    chk("second arm pending", st2, KErrFilePending);
    const getting = GET();                       // cancels st2's request (-48)
    chk("stale cancel", st2, KErrIOCancelled);
    chk("stale ev untouched", ev1[1], 65);
    evOnKeydown(keyEv("B"));
    chk("GET char", await getting, 66);
    chk("stale stays", st2, KErrIOCancelled);

    // 5) PAUSE(0): waits for a key, non-consuming (the key stays queued)
    evOnKeydown(keyEv("C"));
    await PAUSE(0);
    chk("PAUSE(0) key kept", KEY(), 67);

    // 6) TESTEVENT / KEY drain
    chk("TESTEVENT empty", TESTEVENT(), false);
    evOnKeydown(keyEv("F"));
    chk("TESTEVENT queued", TESTEVENT(), true);
    chk("KEY", KEY(), 70);
    chk("KEY empty", KEY(), 0);

    // 7) IOWAITSTAT blocking wait: completes when the timer's key arrives
    let stW = 0;
    const evW = evNewWords();
    GETEVENTA32(v => stW = v, evW);
    const tWait = evPerfNow();
    setTimeout(() => evOnKeydown(keyEv("E")), 20);
    await IOWAITSTAT();
    ge("IOWAITSTAT waited", Math.round(evPerfNow() - tWait), 15);
    chk("wait status", stW, KErrNone);
    chk("wait type", evW[1], KEvType.keydown);
    chk("wait drain key", KEY(), 69);

    // 8) pointer events: window-relative coords, topmost-window hit test
    const scrEl = document.getElementById("screen");
    const rect = scrEl.getBoundingClientRect();
    const cli = (sx, sy) => ({
      clientX: rect.left + sx * rect.width / SCREEN_W,
      clientY: rect.top + sy * rect.height / SCREEN_H,
      shiftKey: false, ctrlKey: false, altKey: false,
      getModifierState: () => false,
    });
    evEmitPen(cli(60, 40), KPointerType.down);           // inside win (10,20,240,70)
    let stP = 0;
    const evP = evNewWords();
    GETEVENTA32(v => stP = v, evP);
    chk("pendown type", evP[1], KEvType.pendown);
    chk("pendown win", evP[3], win);
    GETEVENTA32(v => stP = v, evP);
    chk("pen type", evP[1], KEvType.pen);
    chk("pen win", evP[3], win);
    chk("pen pointer down", evP[4], KPointerType.down);
    chk("pen mods", evP[5], 0);
    chk("pen x", evP[6], 50);                            // window-relative
    chk("pen y", evP[7], 20);
    chk("pen screen x", evP[8], 60);
    chk("pen screen y", evP[9], 40);
    evEmitPen(cli(500, 150), KPointerType.down);         // outside every window
    chk("outside = no event", evQueue.length, 0);
    chk("no pending request", evRequest, null);

    // 9) frame pump
    const tY = evPerfNow();
    await IOYIELD();
    ge("IOYIELD frame", Math.round(evPerfNow() - tY), 5);

    // ---------------------------------------------------------- dialogs
    // d* without dINIT -> KOplStructure
    try {
      dTEXT("", "x");
      chk("dTEXT no dINIT", "no throw", "OplError");
    } catch (e) {
      chk("dTEXT no dINIT", e instanceof OplError ? e.code : String(e), KOplStructure);
    }
    try {
      await DIALOG();
      chk("DIALOG no dINIT", "no throw", "OplError");
    } catch (e) {
      chk("DIALOG no dINIT", e instanceof OplError ? e.code : String(e), KOplStructure);
    }

    // dFILE -> 4 panels, OK writeback, Cancel no writeback
    let fileVal = "D:\\programmas\\TRDLsim\\PANEL\\*.pnl";
    let fileSet = null;
    dINIT("Load panel...", 8);
    dFILE(fileVal, v => { fileSet = v; }, "File,Folder,Disk", 8 + 128);
    dBUTTONS("OK", 13 + 512, "Cancel", -27);
    const pDlg1 = DIALOG();
    chk("dlg active", dlgActive !== null, true);
    chk("dlg title", dlgActive.def.title, "Load panel...");
    chk("dlg items", dlgActive.def.items.length, 1);
    chk("dlg buttons", dlgActive.def.buttons.length, 2);
    const fileItem = dlgActive.def.items[0];
    chk("file paths", fileItem.paths.length, 4);
    chk("file rel0", fileItem.paths[0].slice(fileItem.dir.length), "DenHaagHS\\DenHaag.pnl");
    chk("file rel1", fileItem.paths[1].slice(fileItem.dir.length), "DenHaagOud\\DenHaag.pnl");
    chk("file rel2", fileItem.paths[2].slice(fileItem.dir.length), "Tilburg\\Tilburg.pnl");
    chk("file rel3", fileItem.paths[3].slice(fileItem.dir.length), "Tombroek\\Tombroek.pnl");
    chk("file init idx", fileItem.index, 1);
    chk("file init val", fileItem.value, fileItem.paths[0]);
    // select Tilburg, press OK -> result 13 + writeback
    fileItem.index = 3;
    fileItem.value = fileItem.paths[2];
    dlgPress(dlgActive.def.buttons[0]);
    chk("dlg OK result", await pDlg1, 13);
    chk("dlg writeback", fileSet, "D:\\programmas\\TRDLsim\\PANEL\\Tilburg\\Tilburg.pnl");
    chk("dlg closed", dlgActive, null);

    // Cancel: result 0, no writeback
    let cbVal = 0;
    dINIT("cb");
    dCHECKBOX(cbVal, v => { cbVal = v; }, "Yes?");
    dBUTTONS("OK", 13, "Cancel", -27);
    const pDlg2 = DIALOG();
    dlgActive.def.items[0].value = KTrue;
    dlgPress(dlgActive.def.buttons[1]);
    chk("cancel result", await pDlg2, 0);
    chk("cancel no writeback", cbVal, 0);

    // Esc key -> 0
    dINIT("esc");
    dBUTTONS("OK", 13);
    const pDlg3 = DIALOG();
    dlgHandleKey(27, 0, false);
    chk("esc result", await pDlg3, 0);

    // dTIME clamp max, message, floor-to-minute writeback
    let tVal = Math.round(11.5 * 3600);
    dINIT("t");
    dTIME(tVal, v => { tVal = v; }, "Start time", 8, 0, 86399);
    dBUTTONS("OK", 13);
    const pDlg4 = DIALOG();
    chk("time init", tVal, 41400);
    dlgActive.def.items[0].value = 99999;
    dlgPress(dlgActive.def.buttons[0]);
    chk("time still open", dlgActive !== null, true);
    chk("time msg", dlgActive.msg, "Maximum allowed time is 23:59");
    chk("time clamped", dlgActive.def.items[0].value, 86399);
    dlgPress(dlgActive.def.buttons[0]);
    chk("time OK", await pDlg4, 13);
    chk("time writeback floor", tVal, 86340);           // 86399 // 60 * 60

    // dTIME clamp min
    dINIT("t2");
    dTIME(0, () => {}, "Start", 8, 60, 86399);
    dBUTTONS("OK", 13);
    const pDlg4b = DIALOG();
    dlgActive.def.items[0].value = -5;
    dlgPress(dlgActive.def.buttons[0]);
    chk("time min msg", dlgActive.msg, "Minimum allowed time is 00:01");
    chk("time min clamped", dlgActive.def.items[0].value, 60);
    dlgFinish(0);
    await pDlg4b;

    // dEDIT writeback
    let edVal = "12";
    dINIT("e");
    dEDIT(edVal, v => { edVal = v; }, "Number", 15);
    dBUTTONS("OK", 13);
    const pDlg5 = DIALOG();
    dlgActive.def.items[0].value = "99";
    dlgPress(dlgActive.def.buttons[0]);
    chk("edit result", await pDlg5, 13);
    chk("edit writeback", edVal, "99");

    // dCHOICE init clamp + writeback
    let chVal = 2;
    dINIT("c");
    dCHOICE(chVal, v => { chVal = v; }, "Day", "Mon,Tue,Wed");
    dBUTTONS("OK", 13);
    const pDlg6 = DIALOG();
    chk("choice index init", dlgActive.def.items[0].index, 2);
    dlgActive.def.items[0].index = 3;
    dlgPress(dlgActive.def.buttons[0]);
    chk("choice result", await pDlg6, 13);
    chk("choice writeback", chVal, 3);

    // dTEXT separator conversion (prompt "" -> null + Separator flag)
    dINIT("s");
    dTEXT("", "", KDTextSeparator);
    chk("separator item", dlgDialog.items[0].type, "separator");
    dlgDialog = null;

    // double dBUTTONS -> KOplStructure
    dINIT("b");
    dBUTTONS("OK", 13);
    try {
      dBUTTONS("X", 1);
      chk("double buttons", "no throw", "OplError");
    } catch (e) {
      chk("double buttons", e instanceof OplError ? e.code : String(e), KOplStructure);
    }
    dlgDialog = null;

    // letter button shortcut (%a -> 97) via dlgHandleKey
    dINIT("lt");
    dBUTTONS("Answer...", 97 + 256 + 512, "Exit", -(27 + 256 + 512));
    const pDlg7 = DIALOG();
    dlgHandleKey(97, 0, false);                         // plain 'a'
    chk("letter button", await pDlg7, 97);              // %a
    chk("letter writeback n/a", dlgActive, null);

    // Enter activates OK button (13+256+512)
    dINIT("en");
    dBUTTONS("OK", 13 + 256 + 512, "Cancel", -(27 + 256 + 512));
    const pDlg8 = DIALOG();
    dlgHandleKey(13, 0, false);
    chk("enter OK", await pDlg8, 13);

    // no-buttons + Enter -> 1
    dINIT("nb");
    dTEXT("", "Error");
    const pDlg9 = DIALOG();
    dlgHandleKey(13, 0, false);
    chk("no-btn enter", await pDlg9, 1);

    // keys during dialog stay out of evQueue; after close they queue again
    dINIT("guard");
    dBUTTONS("OK", 13);
    const pDlg10 = DIALOG();
    const eq0 = evQueue.length;
    evOnKeydown(keyEv("Q"));
    chk("guard keydown", evQueue.length, eq0);
    evOnKeyup(keyEv("Q"));
    chk("guard keyup", evQueue.length, eq0);
    dlgFinish(0);
    await pDlg10;
    const eq1 = evQueue.length;
    evOnKeydown(keyEv("W"));
    chk("post-dlg keydown queued", evQueue.length > eq1, true);
    while (evQueue.length) evQueue.shift();

    // ------------------------------------------- Phase 2b: initial panel look
    // Clean Phase-1 leftovers so the composite is the game's, not the smoke's.
    gCLOSE(win);
    gIPRINT("");                                  // hide the info box

    const pSim = TRDLsim();                       // suspends at the file DIALOG
    chk("phase2b dlg1", dlgActive !== null, true);
    const fItem = dlgActive.def.items[0];
    fItem.index = 3;                              // Tilburg (paths[2])
    fItem.value = fItem.paths[2];
    dlgPress(dlgActive.def.buttons[0]);           // OK -> 13 + writeback
    for (let t = 0; t < 20 && dlgActive === null; t++) await Promise.resolve();
    chk("phase2b dlg2", dlgActive !== null, true);
    if (dlgActive) {
      // timetable choice (1 item), day=Monday, start=11:30 - all defaults
      dlgPress(dlgActive.def.buttons[0]);         // OK
    }
    await pSim;

    chk("circuits", circuitlist.length, 372);
    chk("junctions", junctionlist.length, 105);
    chk("signals", signallist.length, 244);
    chk("dirlocks", dirlocklist.length >= 23, true);
    chk("circuit DI1", getcircuitbyname("DI1") !== null, true);
    chk("junction 1A", getjunctionbyname("1A") !== null, true);
    const sigUp = getsignalbyname("DI1_up");
    chk("signal DI1_up", sigUp !== null, true);
    chk("signal linked", sigUp !== null && sigUp.link !== null, true);
    const pctx = contexts.get(panel_window);
    chk("panel w", pctx.w, 419 * 4);              // SIZE 419,25
    chk("panel h", pctx.h, 25 * 8);
    chk("ttDir", ttDir.indexOf("DRGL 2011") >= 0, true);
    chk("time", time, Math.round(11.5 * 3600));
    chk("dayofwk", dayofwk, 1);
    chk("viewx", viewx, 0);
    chk("viewpresets 3", viewpresets[3], 47);     // VIEW 1,11,1 + OFFSET 36,10
    chk("viewpresets 4", viewpresets[4], 11);
    chk("busy off", busywin, null);
    chk("console init", oplconsole !== null, true);
    chk("console curmsg", oplconsole.curmsg, "");
    chk("scoredevice", scoredevice !== null, true);
    let elSum = 0;
    for (const circ of circuitlist) elSum += circ.elementlist.length;
    ge("elementlist sum", elSum, 1600);           // 1635 E lines in Tilburg.pnl

    // ------------------------------------------------------- screen composite
    flushGraphics();
    res.screenNonWhite = nonWhite(scrEl.getContext("2d").getImageData(0, 0, SCREEN_W, SCREEN_H));
    ge("screen ink", res.screenNonWhite, 500);
    res.fails = fails;
    res.ok = fails.length === 0;
    return res;
  } catch (e) {
    res.fails = fails;
    res.error = String((e && e.stack) || e);
    res.ok = false;
    return res;
  }
})();
