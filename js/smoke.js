/* ============================================================================
 * TRDLsim webport - js/smoke.js
 *
 * End-to-end smoke tests for the runtime layers (assets, language
 * builtins, graphics, virtual filesystem, events/frame pump) and the
 * ported game modules (phase 2a-2d+ routeserver/dialog/console/stock/
 * trainmgr2 checks).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * No external projects used for this file.
 *
 * Everything runs inside one async IIFE (no top-level identifiers - the
 * build concatenates every JS file into ONE script scope, so top-level
 * names in this file could collide with the runtime). The resolved value of
 * globalThis.__spikeDone is a flat result object:
 *   { ..., fails: [ "name: got ... want ..." ], ok: bool }  or
 *   { error: "..." } if anything threw (the harness prints it and fails).
 *
 * Runs headless (node harness) only - pixel counts are only asserted with
 * lower bounds, never exact values. In a real browser (the createElement
 * probe below succeeds) the suite is skipped, the game itself is started
 * and its frame pump (demo1 loop + wheel) is armed, so opening index.html
 * shows the panel picker rather than the Phase-1 test render.
 * License: MIT (c) tomvand
 * ========================================================================== */
globalThis.__spikeDone = (async () => {
  const res = {};
  const fails = [];
  // panelcheck (tools/panelcheck.js): the CLI evals this page bundle to
  // drive parsepanel + linkallobjects itself - skip the browser boot and
  // the harness suite. Set globalThis.__panelcheck BEFORE eval'ing.
  if (globalThis.__panelcheck) {
    res.mode = "panelcheck";
    res.ok = true;
    return res;
  }
  // Failure messages must survive circular object graphs (signal.locklist
  // -> circuit.lockedbysignal -> signal ...): the WeakSet replacer marks a
  // repeat as [circular], any remaining throw falls back to String().
  const jstr = v => {
    const seen = new WeakSet();
    try {
      return JSON.stringify(v, (k, x) => {
        if (typeof x === "object" && x !== null) {
          if (seen.has(x)) return "[circular]";
          seen.add(x);
        }
        return x;
      });
    } catch (e) {
      return String(v);
    }
  };
  const chk = (name, got, want) => {
    if (got !== want) fails.push(name + ": got " + jstr(got) + " want " + jstr(want));
  };
  const ge = (name, got, min) => {
    if (!(got >= min)) fails.push(name + ": got " + jstr(got) + " want >= " + min);
  };
  const nonWhite = id => {
    const d = id.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255 || d[i + 3] !== 255) n++;
    }
    return n;
  };
  // window backgrounds are #a1a395 after the color-palette retint, so
  // nonWhite is vacuous on windows - these two count against the bg / an
  // exact ink colour instead (user 2026-11-22).
  const nonBg = (id, r, g, b) => {
    const d = id.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== r || d[i + 1] !== g || d[i + 2] !== b) n++;
    }
    return n;
  };
  const countCol = (id, r, g, b) => {
    const d = id.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === r && d[i + 1] === g && d[i + 2] === b) n++;
    }
    return n;
  };
  const keyEv = key => ({
    key, code: "Key" + key, repeat: false,
    ctrlKey: false, altKey: false, shiftKey: false,
    getModifierState: () => false,
    preventDefault() {},
    stopPropagation() {},
  });

  try {
    // Browser entry: skip the harness suite, boot the game (canvas dialog
    // view) and start its input pump. The node harness shim only creates
    // <canvas> elements, so the probe throws headless and the suite runs.
    let isBrowser = false;
    try {
      document.createElement("div");
      isBrowser = true;
    } catch (_e) {
      isBrowser = false;
    }
    if (isBrowser) {
      await loadAssets();
      let booted = false;
      try {
        await TRDLsim();              // file + timetable dialogs, then parse
        booted = true;
      } catch (e) {
        if (!(e instanceof OplStop)) throw e;   // Cancel -> STOP, leave as-is
      }
      flushGraphics();
      if (booted) startuserinput();   // demo1 frame loop + wheel; fails loudly below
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

    // async builtin (silent where there is no audio). BEEP arg1 is duration
    // in 1/32 s units, arg2 is pitch (OpoLua ops.Beep): BEEP(5,10) waits
    // 5/32 s = 156 ms and would be 46.5 kHz (ultrasonic -> no tone here).
    const tBeep = evPerfNow();
    await BEEP(5, 10);
    ge("BEEP waited", Math.round(evPerfNow() - tBeep), 150);

    // BEL (CHR$(7)) in PRINT: stripped from the logged text, one tone per
    // BEL scheduled by oplTone (spied - no audio in the harness).
    {
      const origTone = oplTone;
      const origLog = console.log;
      const belTones = [];
      const belLogs = [];
      oplTone = (f, ms) => { belTones.push(f + "/" + ms); };
      console.log = s => { belLogs.push(s); };
      try {
        PRINT("A" + CHR$(7) + "B");
        PRINT(CHR$(7) + CHR$(7));
      } finally {
        console.log = origLog;
      }
      await new Promise(r => setTimeout(r, 200));   // 2nd BEL staggers 150 ms
      oplTone = origTone;
      chk("PRINT strips BEL", belLogs.join("|"), "AB|");
      chk("PRINT BEL tones", belTones.join(","), "1000/100,1000/100,1000/100");
    }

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
    // round-frame corner cutout (user 2026-11-22): the 3 px outside the
    // curve must be transparent (panel shows through), the fill inside the
    // curve keeps the #a1a395 window background.
    chk("border corner transparent", winCtx.getImageData(0, 0, 1, 1).data[3], 0);
    chk("border corner fill kept",
      Array.from(winCtx.getImageData(2, 2, 1, 1).data.slice(0, 3)).join(","), "161,163,149");
    ge("window ink", nonBg(winCtx.getImageData(0, 0, 240, 70), 161, 163, 149), 100);
    ge("glyph ink", nonBg(winCtx.getImageData(4, 33, 6, 7), 161, 163, 149), 1);   // 'S' of SMOKE
    ge("printB ink", nonBg(winCtx.getImageData(90, 55, 60, 8), 161, 163, 149), 1); // centred CTR
    ge("sprite ink", nonBg(winCtx.getImageData(200, 10, 8, 32), 161, 163, 149), 1);
    // color assets (user decision, vibe/todo.md 2026-11-20): assets/color/*.png
    // replaced the 4-level EPOC rasters and the dark-grey lift is gone - the
    // raw EPOC 0x55 grey stays inside the color sheets as-is, no raster
    // carries the old lift level (110), and the color-only green + dark
    // element background prove the color sheets are what got embedded.
    const countPx = (c, r, g, b) => {
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i] === r && d[i + 1] === g && d[i + 2] === b) n++;
      return n;
    };
    let raw55 = 0, lifted = 0;
    for (const c of [...BITMAPS.values(), ...BORDERS.values()]) {
      raw55 += countPx(c, 0x55, 0x55, 0x55);
      lifted += countPx(c, 110, 110, 110);
    }
    ge("color raw 0x55 kept", raw55, 1);
    chk("color lift level gone", lifted, 0);
    ge("color element green px", countPx(BITMAPS.get("element"), 0, 135, 0), 1);
    ge("color element dark bg px", countPx(BITMAPS.get("element"), 4, 4, 4), 400);
    gIPRINT("Smoke info", 0);
    ge("iprint ink", countCol(contexts.get(infowin.id).c.getImageData(0, 0, infowin.w, infowin.h), 4, 4, 4), 500);
    // OpoLua's backends auto-hide info prints 2.0s after the call
    // (qt/oplruntime.cpp giprint timer, ios WindowServer.infoPrint).
    await new Promise(r => setTimeout(r, 2100));
    chk("iprint auto-hide", infowin.visible, false);
    gIPRINT("");
    BUSY("Loading...", 1);
    ge("busy ink", countCol(contexts.get(busywin.id).c.getImageData(0, 0, busywin.w, busywin.h), 4, 4, 4), 500);
    chk("busy is window", busywin.isWindow, true);   // composited like OpoLua's gCREATE
    flushGraphics();
    ge("busy on screen", countCol(document.getElementById("screen")
      .getContext("2d").getImageData(5, SCREEN_H - 23 - 5, busywin.w, 23), 4, 4, 4), 500);
    BUSY(null);                                // BUSY OFF
    chk("busy closed", busywin, null);
    gVISIBLE(false);
    chk("gVISIBLE off", contexts.get(win).visible, false);
    gVISIBLE(true);

    // ------------------------------------------------- virtual filesystem
    const P = "D:\\programmas\\TRDLsim\\PANEL\\";
    const textMode = 0x0000 | 0x0020 | 0x0400;   // open + text + share (game's mode)
    let h = 0, txt = "", r = 0;
    res.skipped = [];   // DenHaagHS-only fixtures skipped after the 2026-12-01 prune

    r = IOOPEN(v => h = v, P + "Tilburg\\Tilburg.pnl", textMode);
    chk("open pnl", r, KErrNone);
    const pnlLines = [];
    for (;;) {
      r = IOREAD(h, v => txt = v, 255);
      if (r < 0) break;
      pnlLines.push(txt);
    }
    chk("pnl eof", r, KErrEof);
    chk("pnl line count", pnlLines.length, 7498);       // 7497 CRLF + unterminated tail
    chk("pnl first", pnlLines[0], "TRDLsim v0.2");
    chk("pnl second", pnlLines[1], "!TRDLsim Tilburg");
    chk("pnl last (tail divergence)", pnlLines[7497], "\tE 33,4,1");
    chk("pnl version gate", UPPER$(pnlLines[0]) === "TRDLSIM V0.2", true);
    chk("close pnl", IOCLOSE(h), KErrNone);
    chk("close twice", IOCLOSE(h), KErrInvalidArgs);
    chk("read closed", IOREAD(h, v => txt = v, 255), KErrInvalidArgs);

    const stock = P + "DenHaagHS\\Timetable\\Empty\\stock.ttb";
    if (EXIST(stock)) {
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
    } else {
      res.skipped.push("stock.ttb I/O fixtures (panel pruned 2026-12-01)");
    }

    r = IOOPEN(v => h = v, P + "Tilburg\\timetable\\DRGL 2011\\nope.ttb", textMode);
    chk("missing file", r, KErrNotExists);
    chk("missing handle", h, -1);

    // DIR$: the game passes PanelDir$+"timetable\" - lookups are
    // case-insensitive and the entries keep the prefix AS PASSED + real-case
    // child. PANEL accumulates panels (2026-12-01 prune left Tilburg only;
    // tomvand's WIP Haarlem joined 2026-12-15), so the root listing is
    // enumerated and checked by name instead of assuming one child; the
    // mixed file+dir listing runs on PANEL\Tilburg\ (was: the
    // DenHaag*/Tombroek timetable dirs).
    res.dirRoot = DIR$(P);
    const rootKids = [];
    for (let g = res.dirRoot; g !== ""; g = DIR$("")) rootKids.push(g);
    chk("dir root has Tilburg", rootKids.indexOf(P + "Tilburg") >= 0, true);
    chk("dir root pop end", DIR$(""), "");
    chk("dir root strip", RIGHT$(P + "Tilburg", LEN(P + "Tilburg") - LEN(P)),
        "Tilburg");
    res.dirMixed = DIR$(P + "Tilburg\\");
    chk("dir mixed first", res.dirMixed, P + "Tilburg\\Tilburg.pnl");
    chk("dir mixed pop", DIR$(""), P + "Tilburg\\timetable");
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
    // capture: the whole gesture goes to the window that got the down
    // (both OpoLua backends grab for it), with its live origin, even
    // outside its bounds; pen-up ends the gesture.
    evEmitPen(cli(60, 40), KPointerType.down);
    let stC = 0;
    const evC = evNewWords();
    GETEVENTA32(v => stC = v, evC);                       // pendown word
    chk("cap down win", evC[3], win);
    GETEVENTA32(v => stC = v, evC);                       // pen down word
    chk("cap pen-down win", evC[3], win);
    evEmitPen(cli(500, 150), KPointerType.drag);          // outside win, captured
    GETEVENTA32(v => stC = v, evC);
    chk("cap drag win", evC[3], win);
    chk("cap drag type", evC[4], KPointerType.drag);
    chk("cap drag x", evC[6], 490);                       // 500 - origin 10, outside w
    chk("cap drag y", evC[7], 130);                       // 150 - origin 20, outside h
    evEmitPen(cli(500, 150), KPointerType.up);
    GETEVENTA32(v => stC = v, evC);
    chk("cap up win", evC[3], win);
    chk("cap up type", evC[4], KPointerType.up);
    evEmitPen(cli(100, 100), KPointerType.drag);          // gesture over -> nothing
    chk("gesture over = no event", evQueue.length, 0);
    chk("no pending request", evRequest, null);

    // Pen-moves coalesce like OpoLua's backends (one newest sample reaches
    // the app): userinput drains a single event per frame, so without this
    // a fast drag would replay old positions for seconds afterwards.
    const mkDrag = (x, y) => {
      const w = evNewWords();
      w[1] = KEvType.pen; w[3] = win; w[4] = KPointerType.drag; w[6] = x; w[7] = y;
      return w;
    };
    evPush(mkDrag(10, 10));
    evPush(mkDrag(20, 20));
    chk("moves coalesced", evQueue.length, 1);
    chk("newest position kept", evQueue[0][6], 20);
    const wPd = evNewWords();                    // a down breaks the run
    wPd[1] = KEvType.pen; wPd[3] = win; wPd[4] = KPointerType.down;
    evPush(mkDrag(40, 40));
    evPush(wPd);
    evPush(mkDrag(50, 50));
    chk("down breaks coalescing", evQueue.length, 3);
    while (evQueue.length) evQueue.shift();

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

    // panel picker: dCHOICE over the glob matches (was dFILE - the EPOC
    // file chooser is not ported, parser.js), OK writeback, Cancel no
    // writeback. PANEL accumulates panels (tomvand's WIP Haarlem joined
    // 2026-12-15 and sorts first), so Tilburg is selected by name.
    let fileSet = null;
    const panelGlob = "D:\\programmas\\TRDLsim\\PANEL\\";
    const panelPaths = dlgCollectFiles(panelGlob, "*.pnl");
    const tilbPath = panelGlob + "Tilburg\\Tilburg.pnl";
    const tilbIdx = panelPaths.indexOf(tilbPath);
    ge("glob paths", panelPaths.length, 1);
    chk("glob has Tilburg", tilbIdx >= 0, true);
    dINIT("Load panel...", 8);
    dCHOICE(1, v => { fileSet = panelPaths[v - 1]; }, "File", panelPaths.join(","));
    dBUTTONS("OK", 13 + 512, "Cancel", -27);
    const pDlg1 = DIALOG();
    chk("dlg active", dlgActive !== null, true);
    chk("dlg title", dlgActive.def.title, "Load panel...");
    chk("dlg items", dlgActive.def.items.length, 1);
    chk("dlg buttons", dlgActive.def.buttons.length, 2);
    const fileItem = dlgActive.def.items[0];
    chk("chooser type", fileItem.type, "choice");
    chk("chooser init idx", fileItem.index, 1);
    chk("chooser has Tilburg", fileItem.choices.indexOf(tilbPath) >= 0, true);
    // press OK -> result 13 + writeback (pick Tilburg explicitly: with
    // Haarlem in PANEL the default index 1 is no longer Tilburg)
    fileItem.index = tilbIdx + 1;
    dlgPress(dlgActive.def.buttons[0]);
    chk("dlg OK result", await pDlg1, 13);
    chk("dlg writeback", fileSet, tilbPath);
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

    // dTIME part editor: part clamp on dismiss, then the whole-range
    // clamp, floor-to-minute writeback. The parts are the source of truth
    // (item.text is their composed mirror).
    let tVal = Math.round(11.5 * 3600);
    dINIT("t");
    dTIME(tVal, v => { tVal = v; }, "Start time", 8, 0, 86399);
    dBUTTONS("OK", 13);
    const pDlg4 = DIALOG();
    chk("time init", tVal, 41400);
    chk("time text init", dlgActive.def.items[0].text, "11:30");
    chk("time parts init",
        dlgActive.def.items[0].parts.map(p => p.value).join("|"), "11|30");
    chk("time part selected",
        [dlgActive.def.items[0].anchor, dlgActive.def.items[0].cursorPos]
            .join(","),
        "1,3");
    dlgActive.def.items[0].parts[0].value = "27";     // out-of-range hour
    dlgPress(dlgActive.def.buttons[0]);
    chk("time still open", dlgActive !== null, true);
    chk("time part msg", dlgActive.msg, "Maximum allowed value is 23");
    chk("time clamped text", dlgActive.def.items[0].text, "23:30");
    chk("time clamped", dlgActive.def.items[0].value, 23 * 3600 + 30 * 60);
    chk("time msg printed", infowin !== null && infowin.visible, true);
    gIPRINT("");                                    // OPO auto-hides after 2s
    dlgPress(dlgActive.def.buttons[0]);
    chk("time OK", await pDlg4, 13);
    chk("time writeback", tVal, 84600);

    // dTIME whole-range clamp max: the parts (12:02 = 43320) sit inside
    // their own limits but over the item max 43261 (12:01:01) - the clamp
    // shows "12:01", the second press accepts it and the minute floor
    // makes the writeback 43260.
    let tMax = 0;
    dINIT("t3");
    dTIME(0, v => { tMax = v; }, "Start", 8, 0, 43261);
    dBUTTONS("OK", 13);
    const pDlgMax = DIALOG();
    chk("time max init text", dlgActive.def.items[0].text, "00:00");
    dlgActive.def.items[0].parts[0].value = "12";
    dlgActive.def.items[0].parts[1].value = "02";     // 43320 > 43261
    dlgPress(dlgActive.def.buttons[0]);
    chk("time max still open", dlgActive !== null, true);
    chk("time max msg", dlgActive.msg, "Maximum allowed time is 12:01");
    chk("time max clamped text", dlgActive.def.items[0].text, "12:01");
    chk("time max clamped", dlgActive.def.items[0].value, 43261);
    gIPRINT("");
    dlgPress(dlgActive.def.buttons[0]);
    chk("time max OK", await pDlgMax, 13);
    chk("time max writeback", tMax, 43260);           // floor(43260/60)*60

    // dTIME whole-range clamp min (init "00:00" is already under the 60s min)
    dINIT("t2");
    dTIME(0, () => {}, "Start", 8, 60, 86399);
    dBUTTONS("OK", 13);
    const pDlg4b = DIALOG();
    chk("time min init text", dlgActive.def.items[0].text, "00:00");
    dlgPress(dlgActive.def.buttons[0]);
    chk("time min msg", dlgActive.msg, "Minimum allowed time is 00:01");
    chk("time min clamped", dlgActive.def.items[0].value, 60);
    chk("time min clamped text", dlgActive.def.items[0].text, "00:01");
    gIPRINT("");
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

    // ------------------------- EPOC canvas dialog view (dlgview.js)
    // The dialog renders into its own window (no DOM): check layout,
    // focus, the editor/popup key paths and that the window really has
    // ink. Every item type the game creates is in this dialog.
    {
      dINIT("View...", 8);
      dTEXT("", "Timetable X:");
      dTEXT("", "", KDTextSeparator);
      dCHOICE(2, () => {}, "Command", "Pass,Stop");
      dEDIT("abc", () => {}, "Number", 4);
      dTIME(45240, () => {}, "Start time", 8, 0, 86399);
      dCHECKBOX(0, () => {}, "Reverse?");
      dBUTTONS("OK", 13, "Cancel", -27);
      const pView = DIALOG();
      const a = dlgActive;
      chk("view window", a !== null && contexts.has(a.win), true);
      const vctx = contexts.get(a.win);
      ge("view win w", a.L.w, 1);
      ge("view win h", a.L.h, 1);
      chk("view win fits", a.L.w <= SCREEN_W && a.L.h <= SCREEN_H, true);
      chk("view win centred x", a.L.winX, Math.floor((SCREEN_W - a.L.w) / 2));
      chk("view win centred y", a.L.winY, Math.floor((SCREEN_H - a.L.h) / 2));
      chk("view title", a.L.hasTitle, true);
      chk("view items", a.def.items.length, 6);
      chk("view separator", a.def.items[1].type, "separator");
      chk("view separator h", a.def.items[1].h, 1);
      chk("view focus", a.focus, 2);                 // first focussable = choice
      chk("view prompt width", a.def.items[2].promptWidth > 0, true);
      chk("view choice idx", a.def.items[2].index, 2);
      chk("view time text", a.def.items[4].text, "12:34");
      chk("view edit select",
          a.def.items[3].anchor === 1 && a.def.items[3].cursorPos === 4, true);
      chk("view checkbox", a.def.items[5].index, 1);
      chk("view checkbox marks", a.def.items[5].choices.join("|"), "|.");
      const b0 = a.def.buttons[0], b1 = a.def.buttons[1];
      chk("view button labels", b0.label + "/" + b1.label, "Enter/Esc");
      ge("view button x", b0.x, 1);
      ge("view ink", countCol(
          vctx.c.getImageData(0, 0, vctx.w, vctx.h), 4, 4, 4), 100);
      chk("view pump", dlgPumpOn, true);

      // focus walk: Down -> edit (caret set), Up -> choice (caret cleared)
      dlgHandleKey(4106, 0, false);
      chk("view focus down", a.focus, 3);
      chk("view caret", gfxCursor !== null && gfxCursor.id === a.win, true);
      dlgHandleKey(4105, 0, false);
      chk("view focus up", a.focus, 2);
      chk("view caret cleared", gfxCursor, null);

      // Tab on the choice opens the popup; the popup swallows other keys
      dlgHandleKey(9, 0, false);
      chk("view popup open", a.popup !== null && contexts.has(a.popup.win), true);
      dlgHandleKey(97, 0, false);                   // 'a' must not press a button
      chk("view popup swallows", a.popup !== null, true);
      dlgHandleKey(27, 0, false);                   // Esc closes the popup only
      chk("view popup closed", a.popup, null);

      // editor: typing replaces the initial selection, then the len cap
      dlgHandleKey(4106, 0, false);                 // focus the edit
      dlgHandleKey(53, 0, false);                   // '5' replaces "abc"
      chk("view edit replace", a.def.items[3].value, "5");
      dlgHandleKey(97, 0, false);                   // 'a'
      dlgHandleKey(98, 0, false);                   // 'b'
      dlgHandleKey(99, 0, false);                   // 'c'
      chk("view edit typed", a.def.items[3].value, "5abc");
      dlgHandleKey(120, 0, false);                  // 'x' -> over len (4)
      chk("view edit len reject", a.def.items[3].value, "5abc");
      chk("view edit len msg", infowin !== null && infowin.visible, true);
      gIPRINT("");

      // time part editor: digits type into the selected part with growth
      // advance, non-digits are rejected, Left switches parts and a bad
      // part value blocks focus loss with the OPO message
      dlgHandleKey(4106, 0, false);                 // focus the time item
      const tItem = a.def.items[4];
      chk("view time focus", a.focus, 4);
      chk("view time part1 sel",
          [tItem.anchor, tItem.cursorPos].join(","), "1,3");
      const tInk0 = countCol(vctx.c.getImageData(0, 0, vctx.w, vctx.h),
                             4, 4, 4);
      dlgHandleKey(49, 0, false);                   // '1' replaces "12"
      chk("view time typed", tItem.text, "1:34");
      // typing must repaint (the redraw is what makes characters appear)
      const tInk1 = countCol(vctx.c.getImageData(0, 0, vctx.w, vctx.h),
                             4, 4, 4);
      chk("view time redraw", tInk1 !== tInk0, true);
      dlgHandleKey(52, 0, false);                   // '4' grows hour -> part 2
      chk("view time grow", tItem.text, "14:34");
      chk("view time part2", tItem.currentPart, 2);
      chk("view time part2 sel",
          [tItem.anchor, tItem.cursorPos].join(","), "1,3");
      dlgHandleKey(97, 0, false);                   // 'a' rejected
      chk("view time alpha reject", tItem.text, "14:34");
      dlgHandleKey(4103, 0, false);                 // Left -> back to part 1
      chk("view time left", tItem.currentPart, 1);
      tItem.parts[0].value = "27";                  // out-of-range hour
      dlgHandleKey(4106, 0, false);                 // Down must NOT move focus
      chk("view time focus stuck", a.focus, 4);
      chk("view time stuck msg", a.msg, "Maximum allowed value is 23");
      chk("view time stuck text", tItem.text, "23:34");
      gIPRINT("");

      dlgHandleKey(27, 0, false);                   // Esc -> result 0
      chk("view result", await pView, 0);
      chk("view closed", dlgActive, null);
      chk("view win destroyed", contexts.has(a.win), false);
      for (let t = 0; t < 10 && dlgPumpOn; t++) {
        await new Promise(r => setTimeout(r, 16));
      }
      chk("view pump stopped", dlgPumpOn, false);
    }

    // ------------------------------------------- Phase 2b: initial panel look
    // Clean Phase-1 leftovers so the composite is the game's, not the smoke's.
    gCLOSE(win);
    gIPRINT("");                                  // hide the info box

    const pSim = TRDLsim();                       // suspends at the file DIALOG
    chk("phase2b dlg1", dlgActive !== null, true);
    // dialog1 opens before applyPortVariant: modern chrome (PAL captured
    // into the window at creation, dlgview dvOpen).
    chk("phase2b dlg1 modern bg",
        contexts.get(dlgActive.win).bgcolor.join(","), "161,163,149");
    const fItem = dlgActive.def.items[0];
    chk("phase2b chooser type", fItem.type, "choice");
    ge("phase2b chooser choices", fItem.choices.length, 1);
    fItem.index = tilbIdx + 1;                   // Tilburg by name (Haarlem
                                                 // sorts first in PANEL)
    // faithful/modern chooser (user 2026-11-28): Version choice after the
    // panel choice, Modern (index 1) default - pick Faithful here so
    // openpanel's applyPortVariant must swap everything before dialog2.
    const vItem = dlgActive.def.items[1];
    chk("phase2b version item", vItem && vItem.type, "choice");
    chk("phase2b version default", vItem && vItem.index, 1);
    vItem.index = 2;                              // Faithful
    dlgPress(dlgActive.def.buttons[0]);           // OK -> 13 + writeback
    for (let t = 0; t < 20 && dlgActive === null; t++) await Promise.resolve();
    chk("phase2b dlg2", dlgActive !== null, true);
    if (dlgActive) {
      // applyPortVariant ran between dialog1 and dialog2: faithful state
      // everywhere, then restore Modern - parse and the pixel censuses
      // below expect the color variant.
      chk("phase2b faithful variant", portVariant, "faithful");
      chk("phase2b faithful viewport", dynamicViewport, false);
      chk("phase2b faithful bitmap",
          contexts.get(bmp_element).canvas === BITMAPS.get("element_f"), true);
      chk("phase2b faithful palette", PAL.white.join(","), "255,255,255");
      chk("phase2b faithful dialog bg",
          contexts.get(dlgActive.win).bgcolor.join(","), "255,255,255");
      chk("phase2b faithful panel bg",
          contexts.get(panel_window).bgcolor.join(","), "255,255,255");
      applyPortVariant(1);                        // back to Modern for the run
      chk("phase2b modern variant", portVariant, "modern");
      chk("phase2b modern viewport", dynamicViewport, true);
      chk("phase2b modern bitmap",
          contexts.get(bmp_element).canvas === BITMAPS.get("element"), true);
      chk("phase2b modern palette", PAL.white.join(","), "161,163,149");
      // the open dialog keeps the bg it was created with (chrome is
      // captured at dvOpen; PAL already reads modern for later draws)
      chk("phase2b dialog bg captured at open",
          contexts.get(dlgActive.win).bgcolor.join(","), "255,255,255");
      chk("phase2b modern panel bg",
          contexts.get(panel_window).bgcolor.join(","), "4,4,4");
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

    // ------------------------------- Phase 2b+: scrolling + input (VIEW.OPP)
    // scrollpanel works in panel pixels and clamps the visible 640x188
    // slice; no berths exist at load, so one synthetic window covers the
    // gORIGINX move loop. userinput consumes one event per call (demo1's
    // frame loop re-invokes it; here each call is awaited explicitly).
    chk("origin viewx", viewx, 0);
    chk("origin viewy", viewy, 0);
    const testBerth = gCREATE(10 - viewx, 20 - viewy, 8, 8, 1);
    berthlist = addintlist(berthlist, testBerth);
    scrollpanel(100, 5);
    chk("scroll viewx", viewx, 100);
    chk("scroll viewy", viewy, 5);
    chk("panel moved", pctx.x, -100);
    chk("berth followed", contexts.get(testBerth).x, -90);
    scrollpanel(1e6, 1e6);                        // clamped at the panel edges
    chk("clamp right", viewx + 640, pctx.w);
    chk("clamp bottom", viewy + (236 - CONSOLE_HEIGHT * 8), pctx.h);
    scrollpanel(-viewx, -viewy);
    chk("scroll reset x", viewx, 0);
    chk("scroll reset y", viewy, 0);
    gCLOSE(testBerth);
    berthlist = removeintfromlist(berthlist, 0);
    gUSE(panel_window);

    // ------------------ Modern dynamic viewport (vibe/todo.md item 2)
    // setViewportSize(cssW,cssH) derives scale = min(2, w/640, h/240)
    // from the canvas CSS box (canvas leading, user 2026-12-01): >=1280
    // keeps 200% pixels and grows the world, <1280 pins the world at 640
    // wide, the height term keeps >=640x240. Headless calls the primitive
    // directly (no ResizeObserver); the harness rect is exactly 2x, so
    // applyPortVariant's sync computes 640x240 and returns early - the
    // game itself runs at the fixed size throughout this suite.
    setViewportSize(1600, 900);                 // css >= 1280 -> scale 2
    chk("vp grow world", SCREEN_W + "x" + SCREEN_H, "800x450");
    chk("vp grow backing", scrEl.width + "x" + scrEl.height, "800x450");
    chk("vp telephone", contexts.get(telephone_window).x + "," +
        contexts.get(telephone_window).y, "672,410");
    chk("vp clock", contexts.get(clock_window).x + "," +
        contexts.get(clock_window).y, "718,438");
    chk("vp score", contexts.get(score_window).x + "," +
        contexts.get(score_window).y, "672,438");
    chk("vp console", contexts.get(console_window).y,
        450 - 4 - CONSOLE_HEIGHT * 8);
    chk("vp console msg", contexts.get(console_message_window).y,
        450 - 1 - CONSOLE_HEIGHT * 8);
    // Tilburg panel 1676x200: at 450px tall the visible slice (398) is
    // taller than the panel - the panel is centred in the slice (viewy
    // = -(398-200)/2 = -99, panel top at y=99; user 2026-12-01) instead
    // of the old negative-view bug; horizontal scroll uses the new width.
    chk("vp panel centred", contexts.get(panel_window).y, 99);
    scrollpanel(100, 1e6);
    chk("vp hscroll", viewx, 100);
    chk("vp vpin", viewy, -99);
    scrollpanel(1e6, 0);
    chk("vp hclamp", viewx, 1676 - 800);
    setViewportSize(500, 400);                  // css < 1280 -> world 640 wide
    chk("vp small world", SCREEN_W + "x" + SCREEN_H, "640x512");
    chk("vp small centred", viewy, -130);       // slice 460 -> -(460-200)/2
    setViewportSize(1600, 400);                 // short window -> height term
    chk("vp short world", SCREEN_W + "x" + SCREEN_H, "960x240");
    chk("vp short viewy", viewy, 0);            // slice 188 < panel 200 -> scroll range
    setViewportSize(640, 240);                  // restore the fixed size
    scrollpanel(-viewx, -viewy);
    chk("vp restore world", SCREEN_W + "x" + SCREEN_H, "640x240");
    chk("vp restore backing", scrEl.width + "x" + scrEl.height, "640x240");
    chk("vp restore view", viewx + "," + viewy, "0,0");
    gUSE(panel_window);

    // Faithful vs Modern scroll clamps (user 2026-12-01): Faithful must
    // run the original VIEW.OPP sequential clamps verbatim - a 400x100
    // panel in a 640x188 slice ends up at view (-240,-88), the original
    // negative-view behaviour - while Modern centres a short panel in the
    // slice instead (viewy -(188-100)/2 = -44, x pinned at 0). Swaps
    // panel_window to a throwaway window: the real Tilburg buffer is
    // never resized (gSETWIN shrink would clip its painted content), and
    // no berths exist here so only the panel window moves.
    const savedPanel = panel_window;
    const tmpPanel = gCREATE(0, 0, 400, 100, 0);
    panel_window = tmpPanel;
    dynamicViewport = false;
    scrollpanel(0, 0);
    chk("faithful fits y", viewy, 100 - (236 - CONSOLE_HEIGHT * 8));   // -88
    chk("faithful fits x", viewx, 400 - 640);                          // -240
    scrollpanel(1e6, 1e6);                      // clamped, no movement
    chk("faithful hold", viewx + "," + viewy, "-240,-88");
    dynamicViewport = true;
    scrollpanel(0, 0);
    chk("modern fits y", viewy,
        -Math.floor(((236 - CONSOLE_HEIGHT * 8) - 100) / 2));         // -44
    chk("modern fits x", viewx, 0);
    gCLOSE(tmpPanel);
    panel_window = savedPanel;
    scrollpanel(-viewx, -viewy);                 // back onto the Tilburg panel
    chk("vp refit view", viewx + "," + viewy, "0,0");
    gUSE(panel_window);

    GETEVENTA32(v => evstatus = v, ev);           // demo1 arms before its loop
    const mkPen = (type, x, y) => {
      const w = evNewWords();
      w[1] = KEvType.pen; w[3] = panel_window; w[4] = type;
      w[6] = x; w[7] = y;                       // (8)(9): screen coords drive
      w[8] = x; w[9] = y;                       // the delivery-time recompute
      return w;
    };
    evPush(mkPen(KPointerType.down, 400, 40));
    await userinput();
    chk("pointerx", pointerx, 400);
    chk("pointery", pointery, 40);
    evPush(mkPen(KPointerType.drag, 350, 40));
    await userinput();
    chk("drag scrolled", viewx, 50);              // content follows the pen

    // Pen coords are window-relative AT DELIVERY, not at push time:
    // scrollpanel moved the panel in between (viewx 50), so the stale
    // emit-time values must not survive into ev&().
    const wLate = evNewWords();
    wLate[1] = KEvType.pen; wLate[3] = panel_window; wLate[4] = KPointerType.drag;
    wLate[6] = 999; wLate[7] = -1;                // stale emit-time values
    wLate[8] = 420; wLate[9] = 40;                // screen coords
    evPush(wLate);                                // delivered into the global ev
    chk("delivery recompute x", ev[6], 420 + 50); // screen 420, panel at -50
    chk("delivery recompute y", ev[7], 40);
    GETEVENTA32(v => evstatus = v, ev);           // re-arm for the next event

    const wFn1 = evNewWords();                    // Fn-1 -> gotoview 1
    wFn1[1] = 49; wFn1[3] = 49; wFn1[4] = KModOpl.fn;
    evPush(wFn1);
    await userinput();
    chk("gotoview back", viewx, 0);               // preset (47,11): left of centre
    chk("gotoview prompt", infowin !== null && infowin.visible, true);
    gIPRINT("");

    const wA = evNewWords();                      // keypress -> console
    wA[1] = 65; wA[3] = 65;
    evPush(wA);
    await userinput();
    chk("console A", oplconsole.curmsg, "A");
    const wEsc = evNewWords();
    wEsc[1] = 27; wEsc[3] = 4;
    evPush(wEsc);
    await userinput();
    chk("console cleared", oplconsole.curmsg, "");

    const wZ = evNewWords();                     // 'Z' is inert: no-space
    wZ[1] = 90; wZ[3] = 90;                      // message -> ttb display path
    evPush(wZ);                                  // (trainmgr2.opp, now live)
    await userinput();
    chk("console Z", oplconsole.curmsg, "Z");
    const wEnter = evNewWords();                // Enter: process + clear
    wEnter[1] = 13; wEnter[3] = 13;
    const ttbBase = ttblist.length;              // display proc registers its
    const ctxBase = contexts.size;               // pretrain ttb + window, then
    evPush(wEnter);                              // removes both again
    // tmgrdisplaytimetable ends in PAUSE(0) waiting for a dismiss key; push
    // one up front so headless does not hang. PAUSE(0) is non-consuming, so
    // the key survives into the queue and is drained below.
    const wPause = evNewWords();
    wPause[1] = 32; wPause[3] = 32;
    evPush(wPause);
    await userinput();
    chk("enter clears console", oplconsole.curmsg, "");
    chk("ttb display window closed", contexts.size, ctxBase);
    chk("ttb display ttb removed", ttblist.length, ttbBase);
    // userinput re-armed after Enter and swallowed the non-consuming pause
    // key into `ev` - restore the plain "armed, waiting" slot the next test
    // expects (same re-arm pattern as the drag block above).
    GETEVENTA32(v => evstatus = v, ev);
    chk("ttb display slot rearmed", evstatus, -46);

    const wCtrlP = evNewWords();                  // CTRL-P: BUSY + GET wait
    wCtrlP[1] = 16; wCtrlP[3] = 80; wCtrlP[4] = KModOpl.control;
    evPush(wCtrlP);
    const pPause = userinput();
    for (let t = 0; t < 10 && busywin === null; t++) {
      await new Promise(r => setTimeout(r, 10));
    }
    chk("busy paused", busywin !== null, true);
    evPush(wCtrlP);                               // second Ctrl-P unpauses
    await pPause;
    chk("busy off again", busywin, null);

    // Complete the pending GETEVENTA32 arm so phase2c starts from a clean
    // input slot (the stale arm would otherwise eat its first queued word).
    const wRelease = evNewWords();
    wRelease[1] = KEvType.keyup;
    evPush(wRelease);
    chk("input slot released", evQueue.length, 0);

    // ---------------------------- Phase 2b++: routeserver.opp unit tests
    // setroute dispatch/search/activate/cancel against the loaded Tilburg
    // panel (initialisepanel runs init.ttb: 12 corridors set AUTO).
    // printmessage is captured to assert console output; success paths
    // must stay silent.
    const rsMsgs = [];
    const rsPrint = printmessage;
    printmessage = m => { rsMsgs.push(m); };
    const rsActive = () => signallist.filter(s => s.state === SIG_STATE_ACTIVE).length;
    const rsAuto = () => signallist.filter(s => s.mode === SIG_MODE_AUTO).length;
    const rsAu0 = rsAuto();
    const rsAct0 = rsActive();

    // explicit A/N (tomvand decisions 2026-11-20): A enables automatic
    // working (never disables), N - identical with or without the typed
    // token - resets it first (AUTO -> NOR + report) and then runs the
    // manual route search. Pristine panel: init.ttb's "AI AH A" left the
    // corridor AUTO+ACTIVE.
    chk("rs auto on", setroute("AI AH A"), undefined);
    chk("rs auto on msg", rsMsgs.pop(), "Automatic working enabled!");
    chk("rs auto on au", rsAuto(), rsAu0);
    chk("rs auto on act", rsActive(), rsAct0);

    // explicit N: modes reset + report; the manual search swallows
    // ALREADYACTIVE, so the active route and its states stay put
    // (routeserver.opp:896 only returns modes to NOR)
    chk("rs auto off", setroute("AI AH N"), ERR_OK);
    chk("rs auto off msg", rsMsgs.pop(), "Automatic working disabled!");
    chk("rs auto off au", rsAuto(), rsAu0 - 2);          // sig4 + sig28
    chk("rs auto off act", rsActive(), rsAct0);

    // plain <from> <to> does exactly the same thing (nothing left to
    // reset -> the corridor scan stays silent)
    chk("rs plain off", setroute("AI AH"), ERR_OK);
    chk("rs plain off silent", rsMsgs.length, 0);
    chk("rs plain off au", rsAuto(), rsAu0 - 2);
    chk("rs plain off act", rsActive(), rsAct0);

    // A again: NOR -> AUTO re-enable + report; states already ACTIVE
    chk("rs auto on2", setroute("AI AH A"), undefined);
    chk("rs auto on2 msg", rsMsgs.pop(), "Automatic working enabled!");
    chk("rs auto on2 au", rsAuto(), rsAu0);
    chk("rs auto on2 act", rsActive(), rsAct0);

    // dispatch: unknown destination (no signal carries that route)
    chk("rs unknown end", setroute("NOSUCH NOWHERE"), SIMERR_NOTAVAILABLE);
    chk("rs unknown end msg", rsMsgs.pop(), "Track NOWHERE not found!");

    // invalid dwang: VAL throws -> ONERR label invaliddwang::. The mode-N
    // corridor scan runs first (still AUTO after on2) and reports its
    // reset before the dwang error arrives.
    chk("rs bad dwang", setroute("AI AH ABC"), SIMERR_NOTAVAILABLE);
    chk("rs bad dwang scan", rsMsgs.shift(), "Automatic working disabled!");
    chk("rs bad dwang msg", rsMsgs.pop(), "#ABC is not a valid route number!");

    // mode C dispatch, missing start: cancelroute's own not-found path;
    // its RETURN value is discarded by setroute's bare RETURN
    chk("rs cancel dispatch", setroute("NOSUCH NOWHERE C"), undefined);
    chk("rs cancel dispatch msg", rsMsgs.pop(), "Track NOSUCH not found!");

    // manual search (mode N): same corridor as init.ttb's "AI AH A"
    chk("rs set AI AH", setroute("AI AH"), ERR_OK);
    const sig4 = getsignalbyname("4");            // SIGNAL 4: ROUTE AI, MAN
    chk("rs set silent", rsMsgs.length, 0);
    chk("rs set active", rsActive() >= 2, true);  // end + start signal(s)
    chk("rs sig4 active", sig4.state, SIG_STATE_ACTIVE);

    // second set: endsig already active -> SIMERR_ALREADYACTIVE inside
    // isrouteavailable, swallowed by the dwang=-1 path -> search exhausts
    // -> ERR_OK, nothing re-activated
    const rsSetN = rsActive();
    chk("rs set again", setroute("AI AH"), ERR_OK);
    chk("rs set again active", rsActive(), rsSetN);

    // cancel (mode C) with intermediate signal 28: reinstated per tomvand
    // decision 2026-11-18 (supersedes the 2026-11-16 refusal). Natural
    // path here: start signal 4's link AI5 is free -> immediate release
    // (routeserver.opp:645-649); sig4 + sig28 go OFF with mode reset to
    // NOR (F1, tomvand 2026-12-14 - the source leaves mode AUTO).
    const rs28 = getsignalbyname("28");
    chk("rs sig28", rs28 !== null, true);
    // enable automatic working so the cancel assertions below see a real
    // AUTO -> NOR transition (the plain/N tests reset them to NOR); the
    // corridor tgt is still NOR from init - no activateroute has run yet
    // - so A's walk succeeds
    chk("rs pre-cancel A", setroute("AI AH A"), undefined);
    chk("rs pre-cancel A msg", rsMsgs.pop(), "Automatic working enabled!");
    const rsActA = rsActive();
    chk("rs cancel inter", setroute("AI AH C"), undefined);
    chk("rs cancel inter silent", rsMsgs.length, 0);
    chk("rs cancel start off", sig4.state, SIG_STATE_OFF);
    chk("rs cancel start nor", sig4.mode, SIG_MODE_NOR);
    chk("rs cancel 28 off", rs28.state, SIG_STATE_OFF);
    chk("rs cancel 28 nor", rs28.mode, SIG_MODE_NOR);
    chk("rs cancel act", rsActive(), rsActA - 2);        // sig4 + sig28
    chk("rs cancel locks null",
        sig4.locklist === null && rs28.locklist === null, true);
    chk("rs cancel AI6", getcircuitbyname("AI6").state, STATE_FREE);
    chk("rs cancel 934.4", getcircuitbyname("934.4").state, STATE_FREE);

    // timer arm: re-set the route, then reserve the start signal's link
    // the way a waiting train / its dirlock would -> cancel takes the
    // 120 s timer path and intermediate 28 follows it
    // (routeserver.opp:681-694, reinstated). Plain set: the corridor scan
    // stays silent (the F1 cancel already returned the modes to NOR), then
    // the manual search re-activates the cancelled route.
    chk("rs reset AI AH", setroute("AI AH"), ERR_OK);
    chk("rs reset silent", rsMsgs.length, 0);
    chk("rs reset start", sig4.state, SIG_STATE_ACTIVE);
    chk("rs reset 28", rs28.state, SIG_STATE_ACTIVE);
    const ccAI5 = getcircuitbyname("AI5");
    chk("rs AI5 exists", ccAI5 !== null, true);
    chk("rs AI5 free", ccAI5.state, STATE_FREE);
    lockcircuitbydirlock(ccAI5);
    chk("rs AI5 locked", ccAI5.state, STATE_RESERVED);
    updatesignal(sig4);                             // frame-loop refresh
    const rsActB = rsActive();
    chk("rs cancel timer", setroute("AI AH C"), undefined);
    chk("rs cancel timer silent", rsMsgs.length, 0);
    chk("rs timer start", sig4.state, SIG_STATE_CANCEL);
    chk("rs timer start mode", sig4.mode, SIG_MODE_NOR);
    chk("rs timer start tick",
        sig4.canceltimer > 0 && sig4.canceltimer <= TIME_SIG_CANCEL, true);
    chk("rs timer 28", rs28.state, SIG_STATE_CANCEL);
    chk("rs timer 28 mode", rs28.mode, SIG_MODE_NOR);
    chk("rs timer 28 tick",
        rs28.canceltimer > 0 && rs28.canceltimer <= TIME_SIG_CANCEL, true);
    chk("rs timer act", rsActive(), rsActB - 2);
    chk("rs timer held", getcircuitbyname("AI6").state, STATE_RESERVED);
    chk("rs timer held 934.4", getcircuitbyname("934.4").state,
        STATE_RESERVED);
    // expiry: one fat frame empties both timers (updatesignal decrements
    // by delta * signallist.length / sigsperframe)
    const dB = delta;
    delta = 1000;
    updatesignal(sig4);
    updatesignal(rs28);
    delta = dB;
    chk("rs expired start", sig4.state, SIG_STATE_OFF);
    chk("rs expired 28", rs28.state, SIG_STATE_OFF);
    chk("rs expired free", getcircuitbyname("AI6").state, STATE_FREE);
    chk("rs expired 934.4", getcircuitbyname("934.4").state, STATE_FREE);
    chk("rs expired silent", rsMsgs.length, 0);
    releasecircuitbydirlock(ccAI5);
    chk("rs AI5 restored", ccAI5.state, STATE_FREE);
    chk("rs AI5 dirlock", ccAI5.lockedbydirlock, 0);

    // user bug 2026-11-19 ("froze without message"): timer-cancel of a route
    // across a junction that had a failure. updatefailure() enters the
    // junction with a NULL train (BLOCKED, null in trainlist) and later
    // leaves it again; replay both around the timer-cancel and pump frames
    // through the expiry. Any throw or non-terminating walk fails here.
    chk("rs failprobe set", setroute("AI AH"), ERR_OK);
    const fpJn = junctionlist.find(j => j.lockedbysignal === sig4) ||
                 junctionlist.find(j => j.lockedbysignal === rs28);
    chk("rs failprobe junction", !!fpJn, true);
    const fpSig = fpJn.lockedbysignal;
    entercircuit(fpJn, null);                    // the failure arrives
    chk("rs failprobe blocked", fpJn.state, STATE_BLOCKED);
    chk("rs failprobe trainlist", fpJn.trainlist.length, 1);
    chk("rs failprobe null train", fpJn.trainlist[0], null);
    lockcircuitbydirlock(ccAI5);                 // -> cancel takes the timer
    updatesignal(sig4);
    chk("rs failprobe cancel", setroute("AI AH C"), undefined);
    chk("rs failprobe silent", rsMsgs.length, 0);
    // frames while both the cancel timer and the failure are running
    const fpDelta = delta;
    delta = 1;
    for (let fp = 0; fp < 60; fp++) {
      updatesignals();
      updatejunctions();
    }
    // the failure clears (updatefailure expiry path)
    leavecircuit(fpJn, null);
    chk("rs failprobe left", fpJn.numtrains, 0);
    chk("rs failprobe left locked", fpJn.lockedbytrain, 0);
    // ...and the cancel timers run out
    delta = 100;
    updatesignal(sig4);
    updatesignal(rs28);
    delta = fpDelta;
    chk("rs failprobe start off", sig4.state, SIG_STATE_OFF);
    chk("rs failprobe 28 off", rs28.state, SIG_STATE_OFF);
    chk("rs failprobe silent2", rsMsgs.length, 0);
    chk("rs failprobe released", fpJn.lockedbysignal, null);
    chk("rs failprobe jn free", fpJn.state, STATE_FREE);
    releasecircuitbydirlock(ccAI5);
    chk("rs failprobe ai5", ccAI5.state, STATE_FREE);
    chk("rs failprobe sig", fpSig === sig4 || fpSig === rs28, true);

    // cancel without intermediates (KH KJ): start released, mode reset to
    // NOR (F1 2026-12-14; the source's immediate path leaves AUTO); A
    // re-enables it again - the original cancel -> re-enable flow, now
    // working. init.ttb's "KH KJ A" was dropped in d0dfc74 (2026-12-15),
    // so the corridor state the assertions need (start ACTIVE + AUTO) is
    // established here instead of relying on the timetable preload.
    chk("rs kh setup", setroute("KH KJ A"), undefined);
    chk("rs kh setup msg", rsMsgs.pop(), "Automatic working enabled!");
    chk("rs kh setup silent", rsMsgs.length, 0);
    const rsAu1 = rsAuto();
    const rsAct1 = rsActive();
    chk("rs cancel simple", setroute("KH KJ C"), undefined);
    chk("rs cancel simple silent", rsMsgs.length, 0);
    chk("rs cancel simple act", rsActive(), rsAct1 - 1); // start only
    chk("rs cancel simple nor", rsAuto(), rsAu1 - 1);    // start mode reset
    chk("rs simple re-enable", setroute("KH KJ A"), undefined);
    chk("rs simple re-enable msg", rsMsgs.pop(),
        "Automatic working enabled!");
    chk("rs simple re-enable act", rsActive(), rsAct1);
    chk("rs simple re-enable au", rsAuto(), rsAu1);

    printmessage = rsPrint;

    // --------------------- DIRCHANGE edgeismirror: fixture corridors
    // Synthetic corridors exercising the DIRCHANGE fix (CIRCUIT.OPP
    // edgeismirror + link/search/activate/cancel/train flips, session plan
    // todo 9): fixture 1 mirrors the F1<->CB1 circuit edge (same slot on
    // both sides), fixture 2 mirrors the J2<->F2 junction edge (circuit
    // slot opposite to the wisselbeen formula). Names/routes (ZD*, ZA..ZD)
    // do not occur in the Tilburg panel (grep-verified 2026-12-15). All
    // fixtures are spliced out of the panel lists again at the end - tm2 /
    // phase2c / the failure-pick block assert list counts.
    const dcDelta = delta;
    delta = 1;                          // deterministic junction animation
    const dcPrint0 = printmessage;
    const dcMsgs = [];
    printmessage = m => { dcMsgs.push(m); };
    const dcC0 = circuitlist.length;
    const dcJ0 = junctionlist.length;
    const dcS0 = signallist.length;
    const dcT0 = trainlist.length;

    // fixture 1: CA1 - J1 - F1 - CB1, mirror on F1<->CB1 (circuit edge)
    const dcCa1 = createcircuit("ZDCA1", "", "ZDJ1", 100, 40);
    const dcJ1 = createjunction("ZDJ1", "ZDCA1", "ZDF1", "", DIR_UP, 10, 40,
        JN_DIR_NOR, 5, -1, -1, 0, "");
    const dcF1 = createcircuit("ZDF1", "ZDJ1", "ZDCB1", 100, 40);
    dcF1.dirchange = 1;
    const dcCb1 = createcircuit("ZDCB1", "", "ZDF1", 100, 40);
    // fixture 2: CA2 - J2 - F2 - CB2, mirror on J2<->F2 (junction edge)
    const dcCa2 = createcircuit("ZDCA2", "", "ZDJ2", 100, 40);
    const dcJ2 = createjunction("ZDJ2", "ZDCA2", "ZDF2", "", DIR_UP, 10, 40,
        JN_DIR_NOR, 5, -1, -1, 0, "");
    const dcF2 = createcircuit("ZDF2", "ZDCB2", "ZDJ2", 100, 40);
    dcF2.dirchange = 1;
    const dcCb2 = createcircuit("ZDCB2", "", "ZDF2", 100, 40);
    // parser's no-berth recipe (parser.js:485): offscreen xy, no berth
    const dcSig = (name, dir, blk, type, route) => {
      const s = createsignal(name, dir, blk, type, -1, -1, 0, -1, -1,
          TEXT_ALIGN_LEFT);
      s.route = route;
      return s;
    };
    const dcS1a = dcSig("ZDS1A", DIR_DN, "ZDCA1", SIG_TYPE_MAN, "ZA");
    const dcS1b = dcSig("ZDS1B", DIR_UP, "ZDCA1", SIG_TYPE_MAN, "ZA");
    const dcS2a = dcSig("ZDS2A", DIR_UP, "ZDCB1", SIG_TYPE_AUTO, "ZB");
    const dcS2b = dcSig("ZDS2B", DIR_DN, "ZDCB1", SIG_TYPE_MAN, "ZB");
    const dcS3a = dcSig("ZDS3A", DIR_DN, "ZDCA2", SIG_TYPE_MAN, "ZC");
    const dcS3b = dcSig("ZDS3B", DIR_UP, "ZDCA2", SIG_TYPE_MAN, "ZC");
    const dcS4a = dcSig("ZDS4A", DIR_UP, "ZDCB2", SIG_TYPE_AUTO, "ZD");
    const dcS4b = dcSig("ZDS4B", DIR_DN, "ZDCB2", SIG_TYPE_MAN, "ZD");

    // Link regression: unlink the whole panel + fixtures, then re-run the
    // boot-time link pass. The DIRCHANGE acceptance branches (a denied
    // mirror edge must be linked by name in the same slot, iff one side
    // carries dirchange%) have to rebuild every edge without "Connection
    // conflict" / "not found" - both the old opposite-slot-only check and
    // an over-eager mirror acceptance fail here. dirlocks stay linked on
    // purpose: the pass skips non-null dirlock refs, so their locklists
    // are not duplicated.
    for (const c of circuitlist) {
      c.connect[DIR_UP] = null;
      c.connect[DIR_DN] = null;
      c.signal[DIR_UP] = null;
      c.signal[DIR_DN] = null;
    }
    for (const jn of junctionlist) {
      jn.connect[JN_DIR_BASE] = null;
      jn.connect[JN_DIR_NOR] = null;
      jn.connect[JN_DIR_ALT] = null;
      jn.pair = null;
      jn.slip = null;
      jn.slip_alt = null;
    }
    for (const s of signallist) {
      s.link = null;
    }
    const dcPrints = [];
    const dcPrintFn = globalThis.PRINT;
    const dcGetFn = globalThis.GET;
    globalThis.PRINT = m => { dcPrints.push(String(m)); };
    globalThis.GET = async () => {};   // errors>0 prompt must not block
    try {
      await linkallobjects();
    } finally {
      globalThis.PRINT = dcPrintFn;
      globalThis.GET = dcGetFn;
    }
    chk("dc link clean",
        dcPrints.filter(m => /conflict|not found|There were errors/i.test(m))
            .join("; "),
        "");
    chk("dc link ca1 jn", dcCa1.connect[DIR_DN], dcJ1);
    chk("dc link j1 base", dcJ1.connect[JN_DIR_BASE], dcCa1);
    chk("dc link j1 nor", dcJ1.connect[JN_DIR_NOR], dcF1);
    chk("dc link f1 up", dcF1.connect[DIR_UP], dcJ1);
    chk("dc link mirror f1", dcF1.connect[DIR_DN], dcCb1);  // same slot DN
    chk("dc link mirror cb1", dcCb1.connect[DIR_DN], dcF1);
    chk("dc link j2 nor", dcJ2.connect[JN_DIR_NOR], dcF2);
    chk("dc link mirror f2", dcF2.connect[DIR_DN], dcJ2);   // formula DENIED
    chk("dc link f2 up", dcF2.connect[DIR_UP], dcCb2);
    chk("dc link cb2 dn", dcCb2.connect[DIR_DN], dcF2);
    chk("dc link s1a", dcS1a.link, dcCa1);
    chk("dc link ca1 s1a", dcCa1.signal[DIR_DN], dcS1a);
    chk("dc link s4a", dcS4a.link, dcCb2);
    chk("dc link cb2 s4a", dcCb2.signal[DIR_UP], dcS4a);

    // pure-topology mirror checks (post-link: edgeismirror reads the
    // connect slots): both edge shapes, both directions
    chk("dc edge f1 cb1", edgeismirror(dcF1, dcCb1), 1);
    chk("dc edge cb1 f1", edgeismirror(dcCb1, dcF1), 1);
    chk("dc edge ca1 j1", edgeismirror(dcCa1, dcJ1), 0);
    chk("dc edge j1 f1", edgeismirror(dcJ1, dcF1), 0);
    chk("dc edge j1 ca1", edgeismirror(dcJ1, dcCa1), 0);
    chk("dc edge j2 f2", edgeismirror(dcJ2, dcF2), 1);
    chk("dc edge f2 j2", edgeismirror(dcF2, dcJ2), 1);
    chk("dc edge f2 cb2", edgeismirror(dcF2, dcCb2), 0);
    chk("dc edge cb2 f2", edgeismirror(dcCb2, dcF2), 0);

    // ---- fixture 1 forward: ZA -> ZB over the F1<->CB1 mirror edge.
    // J1 starts mid-swing (dir=ALT): the aspect walk must report RED
    // until updatejunctions() snaps dir onto tgt (DIVERGENCE: walks follow
    // tgt_dir, the aspect check still compares dir vs tgt_dir).
    dcJ1.dir = JN_DIR_ALT;
    dcJ1.tgt_dir = JN_DIR_ALT;
    chk("dc f1 fwd set", setroute("ZA ZB"), ERR_OK);
    chk("dc f1 fwd silent", dcMsgs.length, 0);
    chk("dc f1 fwd start", dcS1a.state, SIG_STATE_ACTIVE);
    chk("dc f1 fwd start mode", dcS1a.mode, SIG_MODE_NOR);
    chk("dc f1 fwd j1 tgt", dcJ1.tgt_dir, JN_DIR_NOR);
    chk("dc f1 fwd j1 dir", dcJ1.dir, JN_DIR_ALT);          // still swinging
    chk("dc f1 fwd j1 active", activejnlist.indexOf(dcJ1) >= 0, true);
    chk("dc f1 fwd j1 lock", dcJ1.lockedbysignal, dcS1a);
    chk("dc f1 fwd f1 wd", dcF1.workingdir, DIR_DN);
    chk("dc f1 fwd f1 lock", dcF1.lockedbysignal, dcS1a);
    chk("dc f1 fwd cb1 wd", dcCb1.workingdir, DIR_UP);      // flipped edge
    chk("dc f1 fwd cb1 lock", dcCb1.lockedbysignal, dcS1a);
    chk("dc f1 fwd ca1 free", dcCa1.state, STATE_FREE);     // start circuit
    chk("dc f1 fwd aspect swing", dcS1a.aspect, SIG_ASPECT_RED);
    updatejunctions();                       // delta 1, dirspeed 5 -> snap
    chk("dc f1 fwd j1 dir pump", dcJ1.dir, JN_DIR_NOR);
    chk("dc f1 fwd j1 inactive", activejnlist.indexOf(dcJ1), -1);
    updatesignal(dcS1a);
    chk("dc f1 fwd aspect", dcS1a.aspect, SIG_ASPECT_YELLOW); // S2a RED
    chk("dc f1 fwd cancel", setroute("ZA ZB C"), undefined);
    chk("dc f1 fwd cancel off", dcS1a.state, SIG_STATE_OFF);
    chk("dc f1 fwd cancel mode", dcS1a.mode, SIG_MODE_NOR);
    chk("dc f1 fwd cancel j1", dcJ1.state + dcJ1.lockedbysignal, STATE_FREE);
    chk("dc f1 fwd cancel f1", dcF1.state + dcF1.lockedbysignal, STATE_FREE);
    chk("dc f1 fwd cancel cb1",
        dcCb1.state + dcCb1.lockedbysignal, STATE_FREE);
    chk("dc f1 fwd cancel tgt", dcJ1.tgt_dir, JN_DIR_NOR);  // not reset
    chk("dc f1 fwd cancel s2a", dcS2a.state, SIG_STATE_ACTIVE); // AUTO kept
    chk("dc f1 fwd cancel msgs", dcMsgs.length, 0);

    // ---- fixture 1 reverse: ZB -> ZA (start on CB1, flip on CB1->F1)
    chk("dc f1 rev set", setroute("ZB ZA"), ERR_OK);
    chk("dc f1 rev silent", dcMsgs.length, 0);
    chk("dc f1 rev start", dcS2b.state, SIG_STATE_ACTIVE);
    chk("dc f1 rev ca1 wd", dcCa1.workingdir, DIR_UP);
    chk("dc f1 rev j1 wd", dcJ1.workingdir, DIR_UP);
    chk("dc f1 rev f1 wd", dcF1.workingdir, DIR_UP);
    chk("dc f1 rev cb1 free", dcCb1.state, STATE_FREE);     // start circuit
    updatesignal(dcS2b);
    chk("dc f1 rev aspect", dcS2b.aspect, SIG_ASPECT_YELLOW); // S1b RED
    chk("dc f1 rev cancel", setroute("ZB ZA C"), undefined);
    chk("dc f1 rev cancel off", dcS2b.state, SIG_STATE_OFF);
    chk("dc f1 rev free",
        dcCa1.state + dcJ1.state + dcF1.state + dcCb1.state, 0);
    chk("dc f1 rev msgs", dcMsgs.length, 0);

    // ---- fixture 1 A then N over the active route: setautoroute walk2
    // and findautoroutecorridor walk1 both cross the F1<->CB1 mirror edge
    // (the N report only appears if the corridor walk survives it).
    dcS1a.route_auto = 1;
    chk("dc f1 a set", setroute("ZA ZB A"), undefined);
    chk("dc f1 a msg", dcMsgs.pop(), "Automatic working enabled!");
    chk("dc f1 a start", dcS1a.state, SIG_STATE_ACTIVE);
    chk("dc f1 a mode", dcS1a.mode, SIG_MODE_AUTO);
    chk("dc f1 a f1 lock", dcF1.lockedbysignal, dcS1a);
    chk("dc f1 a cb1 wd", dcCb1.workingdir, DIR_UP);
    chk("dc f1 n reset", setroute("ZA ZB"), ERR_OK);        // ALREADYACTIVE
    chk("dc f1 n msg", dcMsgs.pop(), "Automatic working disabled!");
    chk("dc f1 n mode", dcS1a.mode, SIG_MODE_NOR);          // F1: modes only
    chk("dc f1 n still", dcS1a.state, SIG_STATE_ACTIVE);
    chk("dc f1 n held", dcF1.state, STATE_RESERVED);         // locks intact
    chk("dc f1 n cancel", setroute("ZA ZB C"), undefined);
    chk("dc f1 n cancel off", dcS1a.state, SIG_STATE_OFF);
    chk("dc f1 a free",
        dcCa1.state + dcJ1.state + dcF1.state + dcCb1.state, 0);
    chk("dc f1 a msgs", dcMsgs.length, 0);
    dcS1a.route_auto = 0;

    // ---- fixture 1 trains: one forced circuit entry per updatetrain
    // (circuitposlist[0] = -1 at speed 0 = null timetable). The flip must
    // fire exactly at the F1<->CB1 crossing, not on entry to F1 (the
    // pre-fix behaviour flipped on entry to every DIRCHANGE circuit).
    const dcStep = async t => {
      t.circuitposlist[0] = -1;
      await updatetrain(t);
      return t.circuitaddrlist.map(c => c.name).join(",");
    };
    // leavecircuit's unlock-chain walk follows workingdir until a signal;
    // these signal-less fixture chains would cycle forever (real panel
    // chains always end at a signal) - park at DIR_NONE, the same trick
    // as the C3 test (cc230.workingdir = 0).
    const dcPark = objs => { for (const o of objs) o.workingdir = DIR_NONE; };
    const dcF1objs = [dcCa1, dcJ1, dcF1, dcCb1];
    const dcF2objs = [dcCa2, dcJ2, dcF2, dcCb2];

    const dcT1 = createtrain("ZDTR1", DIR_DN, 100);
    chk("dc t1 ca1 free", dcCa1.state, STATE_FREE);
    entertrain(dcT1, dcCa1);
    chk("dc t1 list", trainlist.indexOf(dcT1) >= 0, true);
    chk("dc t1 c0", dcT1.circuitaddrlist.map(c => c.name).join(","),
        "ZDCA1");
    chk("dc t1 c1", await dcStep(dcT1), "ZDJ1,ZDCA1");
    chk("dc t1 c1 dir", dcT1.dir, DIR_DN);                  // no flip yet
    chk("dc t1 c2", await dcStep(dcT1), "ZDF1,ZDJ1,ZDCA1");
    chk("dc t1 c2 dir", dcT1.dir, DIR_DN);                  // no flip yet
    chk("dc t1 c3", await dcStep(dcT1), "ZDCB1,ZDF1,ZDJ1,ZDCA1");
    chk("dc t1 c3 dir", dcT1.dir, DIR_UP);                  // mirror flip
    chk("dc t1 c4", await dcStep(dcT1), "ZDCB1,ZDF1,ZDJ1,ZDCA1");
    chk("dc t1 c4 dir", dcT1.dir, DIR_UP);                  // dead end
    dcPark(dcF1objs);
    removetrain(dcT1);
    chk("dc t1 gone", trainlist.indexOf(dcT1), -1);
    chk("dc t1 free",
        dcCa1.state + dcJ1.state + dcF1.state + dcCb1.state, 0);

    const dcT2 = createtrain("ZDTR2", DIR_DN, 100);
    chk("dc t2 cb1 free", dcCb1.state, STATE_FREE);
    entertrain(dcT2, dcCb1);
    chk("dc t2 c1", await dcStep(dcT2), "ZDF1,ZDCB1");
    chk("dc t2 c1 dir", dcT2.dir, DIR_UP);                  // mirror flip
    chk("dc t2 c2", await dcStep(dcT2), "ZDJ1,ZDF1,ZDCB1");
    chk("dc t2 c2 dir", dcT2.dir, DIR_UP);
    chk("dc t2 c3", await dcStep(dcT2), "ZDCA1,ZDJ1,ZDF1,ZDCB1");
    chk("dc t2 c3 dir", dcT2.dir, DIR_UP);
    chk("dc t2 c4", await dcStep(dcT2), "ZDCA1,ZDJ1,ZDF1,ZDCB1");
    dcPark(dcF1objs);
    removetrain(dcT2);
    chk("dc t2 gone", trainlist.indexOf(dcT2), -1);
    chk("dc t2 free",
        dcCa1.state + dcJ1.state + dcF1.state + dcCb1.state, 0);

    // ---- fixture 2 forward: ZC -> ZD over the J2<->F2 junction mirror
    dcJ2.dir = JN_DIR_ALT;
    dcJ2.tgt_dir = JN_DIR_ALT;
    chk("dc f2 fwd set", setroute("ZC ZD"), ERR_OK);
    chk("dc f2 fwd silent", dcMsgs.length, 0);
    chk("dc f2 fwd start", dcS3a.state, SIG_STATE_ACTIVE);
    chk("dc f2 fwd j2 tgt", dcJ2.tgt_dir, JN_DIR_NOR);
    chk("dc f2 fwd j2 dir", dcJ2.dir, JN_DIR_ALT);
    chk("dc f2 fwd j2 active", activejnlist.indexOf(dcJ2) >= 0, true);
    chk("dc f2 fwd j2 wd", dcJ2.workingdir, DIR_DN);
    chk("dc f2 fwd f2 wd", dcF2.workingdir, DIR_UP);        // flipped edge
    chk("dc f2 fwd cb2 wd", dcCb2.workingdir, DIR_UP);
    chk("dc f2 fwd ca2 free", dcCa2.state, STATE_FREE);
    chk("dc f2 fwd aspect swing", dcS3a.aspect, SIG_ASPECT_RED);
    updatejunctions();
    chk("dc f2 fwd j2 dir pump", dcJ2.dir, JN_DIR_NOR);
    chk("dc f2 fwd j2 inactive", activejnlist.indexOf(dcJ2), -1);
    updatesignal(dcS3a);
    chk("dc f2 fwd aspect", dcS3a.aspect, SIG_ASPECT_YELLOW); // S4a RED
    chk("dc f2 fwd cancel", setroute("ZC ZD C"), undefined);
    chk("dc f2 fwd cancel off", dcS3a.state, SIG_STATE_OFF);
    chk("dc f2 fwd cancel msgs", dcMsgs.length, 0);

    // ---- fixture 2 reverse: ZD -> ZC (start on CB2, flip on F2->J2)
    chk("dc f2 rev set", setroute("ZD ZC"), ERR_OK);
    chk("dc f2 rev silent", dcMsgs.length, 0);
    chk("dc f2 rev start", dcS4b.state, SIG_STATE_ACTIVE);
    chk("dc f2 rev f2 wd", dcF2.workingdir, DIR_DN);
    chk("dc f2 rev j2 wd", dcJ2.workingdir, DIR_UP);        // flipped edge
    chk("dc f2 rev ca2 wd", dcCa2.workingdir, DIR_UP);
    updatesignal(dcS4b);
    chk("dc f2 rev aspect", dcS4b.aspect, SIG_ASPECT_YELLOW); // S3b RED
    chk("dc f2 rev cancel", setroute("ZD ZC C"), undefined);
    chk("dc f2 rev cancel off", dcS4b.state, SIG_STATE_OFF);
    chk("dc f2 rev free",
        dcCa2.state + dcJ2.state + dcF2.state + dcCb2.state, 0);
    chk("dc f2 rev msgs", dcMsgs.length, 0);

    // ---- fixture 2 A then N: setautoroute walk2 / corridor walk1 cross
    // the J2<->F2 junction mirror (dir flips to UP before locking F2).
    dcS3a.route_auto = 1;
    chk("dc f2 a set", setroute("ZC ZD A"), undefined);
    chk("dc f2 a msg", dcMsgs.pop(), "Automatic working enabled!");
    chk("dc f2 a mode", dcS3a.mode, SIG_MODE_AUTO);
    chk("dc f2 a f2 wd", dcF2.workingdir, DIR_UP);
    chk("dc f2 a cb2 wd", dcCb2.workingdir, DIR_UP);
    chk("dc f2 n reset", setroute("ZC ZD"), ERR_OK);
    chk("dc f2 n msg", dcMsgs.pop(), "Automatic working disabled!");
    chk("dc f2 n mode", dcS3a.mode, SIG_MODE_NOR);
    chk("dc f2 n held", dcF2.state, STATE_RESERVED);
    chk("dc f2 n cancel", setroute("ZC ZD C"), undefined);
    chk("dc f2 n cancel off", dcS3a.state, SIG_STATE_OFF);
    chk("dc f2 a free",
        dcCa2.state + dcJ2.state + dcF2.state + dcCb2.state, 0);
    chk("dc f2 a msgs", dcMsgs.length, 0);
    dcS3a.route_auto = 0;

    // ---- fixture 2 trains: flip on the junction edge both ways
    const dcT3 = createtrain("ZDTR3", DIR_DN, 100);
    chk("dc t3 ca2 free", dcCa2.state, STATE_FREE);
    entertrain(dcT3, dcCa2);
    chk("dc t3 c1", await dcStep(dcT3), "ZDJ2,ZDCA2");
    chk("dc t3 c1 dir", dcT3.dir, DIR_DN);                  // no flip yet
    chk("dc t3 c2", await dcStep(dcT3), "ZDF2,ZDJ2,ZDCA2");
    chk("dc t3 c2 dir", dcT3.dir, DIR_UP);                  // mirror flip
    chk("dc t3 c3", await dcStep(dcT3), "ZDCB2,ZDF2,ZDJ2,ZDCA2");
    chk("dc t3 c3 dir", dcT3.dir, DIR_UP);
    chk("dc t3 c4", await dcStep(dcT3), "ZDCB2,ZDF2,ZDJ2,ZDCA2");
    dcPark(dcF2objs);
    removetrain(dcT3);
    chk("dc t3 gone", trainlist.indexOf(dcT3), -1);
    chk("dc t3 free",
        dcCa2.state + dcJ2.state + dcF2.state + dcCb2.state, 0);

    const dcT4 = createtrain("ZDTR4", DIR_DN, 100);
    chk("dc t4 cb2 free", dcCb2.state, STATE_FREE);
    entertrain(dcT4, dcCb2);
    chk("dc t4 c1", await dcStep(dcT4), "ZDF2,ZDCB2");
    chk("dc t4 c1 dir", dcT4.dir, DIR_DN);                  // normal edge
    chk("dc t4 c2", await dcStep(dcT4), "ZDJ2,ZDF2,ZDCB2");
    chk("dc t4 c2 dir", dcT4.dir, DIR_UP);                  // mirror flip
    chk("dc t4 c3", await dcStep(dcT4), "ZDCA2,ZDJ2,ZDF2,ZDCB2");
    chk("dc t4 c3 dir", dcT4.dir, DIR_UP);
    chk("dc t4 c4", await dcStep(dcT4), "ZDCA2,ZDJ2,ZDF2,ZDCB2");
    dcPark(dcF2objs);
    removetrain(dcT4);
    chk("dc t4 gone", trainlist.indexOf(dcT4), -1);
    chk("dc t4 free",
        dcCa2.state + dcJ2.state + dcF2.state + dcCb2.state, 0);

    // ---- splice the fixtures back out (list counts restored for tm2
    // and phase2c); both junctions must be out of activejnlist already.
    const dcCut = (list, objs) => {
      for (const o of objs) {
        const i = list.indexOf(o);
        if (i >= 0) list.splice(i, 1);
      }
    };
    dcCut(circuitlist, dcF1objs.concat(dcF2objs));
    dcCut(junctionlist, [dcJ1, dcJ2]);
    dcCut(signallist, [dcS1a, dcS1b, dcS2a, dcS2b,
                       dcS3a, dcS3b, dcS4a, dcS4b]);
    dcCut(activejnlist, [dcJ1, dcJ2]);                      // defensive
    chk("dc splice circuit", circuitlist.length, dcC0);
    chk("dc splice junction", junctionlist.length, dcJ0);
    chk("dc splice signal", signallist.length, dcS0);
    chk("dc splice train", trainlist.length, dcT0);
    chk("dc msgs final", dcMsgs.length, 0);
    printmessage = dcPrint0;
    delta = dcDelta;

    // ------------------------------ trainmgr2.opp: pretrain load + spawn
    // Runs on the Tilburg panel: index.ttb / 800.ttb / cargo-dbs-im.ttb are
    // the fixtures and ttDir still points at DRGL 2011. Self-contained -
    // manager, ttblist, delta and printmessage are restored below (phase 2c
    // re-creates the lists and the manager anyway).
    const tm2TmSaved = trainmanager;
    const tm2TtbSaved = ttblist.slice();
    const tm2Delta = delta;
    const tm2Print = printmessage;
    const tm2Msgs = [];
    printmessage = m => { tm2Msgs.push(m); };
    chk("tm2 tt dir", ttDir.indexOf("DRGL 2011") >= 0, true);
    chk("tm2 time", time, 41400);                  // 11:30, the dialog default
    chk("tm2 dayofwk", dayofwk, 1);

    trainmanager = createtrainmanager();
    chk("tm2 mgr day", trainmanager.day, 0);
    chk("tm2 mgr hour", trainmanager.hour, 0);
    chk("tm2 mgr pretrains", trainmanager.pretrainlist.length, 0);
    chk("tm2 mgr current", trainmanager.currenttrain, 0);
    // tmgrinit's prologue (trainmgr2.opp:85-86): day from dayofwk, hour one
    // ahead of the clock so tmgrupdate's "load next hour" check stays quiet.
    trainmanager.day = dayofwk;
    trainmanager.hour = INT(time / 3600) + 1;

    const tm2Pt = createpretrain();
    chk("tm2 pre dir", tm2Pt.dir, DIR_UP);
    chk("tm2 pre day", tm2Pt.dayofwk, "12345678");
    chk("tm2 pre name", tm2Pt.name, "UNDEFINED");
    chk("tm2 pre spawn", tm2Pt.timetospawn, 0);
    chk("tm2 pre delay", tm2Pt.delay, 0);
    chk("tm2 pre entries", tm2Pt.entryloclist.length, 0);

    // name preparation + wildcard compare (trainmgr2.opp:479-521)
    chk("tm2 prep short", tmgrpreparename("800"), "___800");
    chk("tm2 prep long", tmgrpreparename("12345678"), "123456");
    chk("tm2 prep case", tmgrpreparename("ab7"), "___AB7");
    chk("tm2 cmp wild", tmgrcomparename("857", "8##"), 1);
    chk("tm2 cmp wild miss", tmgrcomparename("80##", "8##"), 0);
    chk("tm2 cmp hash", tmgrcomparename("43579", "#43579"), 1);
    chk("tm2 cmp exact", tmgrcomparename("857", "857"), 1);
    chk("tm2 cmp differ", tmgrcomparename("857", "858"), 0);

    // day string (trainmgr2.opp:225-275): >=3 weekdays -> "N.." list
    chk("tm2 day nf", tmgrtimetabledaystring("1234567"), "NF");
    chk("tm2 day all", tmgrtimetabledaystring("12345678"), "");
    chk("tm2 day mon", tmgrtimetabledaystring("1"), "Ma");
    chk("tm2 day nwed", tmgrtimetabledaystring("123"), "NDoNVrNZaNZf");
    chk("tm2 day fri", tmgrtimetabledaystring("8"), "F");

    // index.ttb TRAIN 8## -> FILE 800 (SERIES 2,23,85,450,2,30 matches 857)
    const tm2P857 = tmgrloadpretrain("857");
    chk("tm2 857 loaded", tm2P857 !== null, true);
    chk("tm2 857 name", tm2P857.name, "857");
    chk("tm2 857 dir", tm2P857.dir, DIR_UP);
    chk("tm2 857 day", tm2P857.dayofwk, "12345678");
    chk("tm2 857 ttb name", tm2P857.ttb.name, "857");
    chk("tm2 857 lines", tm2P857.ttb.timelist.length, 2);
    chk("tm2 857 entries", tm2P857.entryloclist.length, 2);
    chk("tm2 857 entry0", tm2P857.entryloclist[0].name, "BE1");
    chk("tm2 857 entry1", tm2P857.entryloclist[1].name, "CE1");
    // (13 + 960) * 60 - 41400 = 16980, plus the random delay [-300, 1800)
    chk("tm2 857 spawn lo", tm2P857.timetospawn >= 16680, true);
    chk("tm2 857 spawn hi", tm2P857.timetospawn < 18780, true);
    chk("tm2 857 ttb delay", tm2P857.ttb.delay, Math.trunc(tm2P857.delay / 60));

    // index.ttb TRAIN #43579 -> FILE CARGO-DBS-IM (fsCase: cargo-dbs-im.ttb)
    const tm2P43 = tmgrloadpretrain("43579");
    chk("tm2 43579 loaded", tm2P43 !== null, true);
    chk("tm2 43579 dir", tm2P43.dir, DIR_UP);
    chk("tm2 43579 day", tm2P43.dayofwk, "23456");
    chk("tm2 43579 lines", tm2P43.ttb.timelist.length, 1);
    chk("tm2 43579 entries", tm2P43.entryloclist.length, 2);
    chk("tm2 43579 entry0", tm2P43.entryloclist[0].name, "AI1");
    // (8 + 60) * 60 - 41400 = -37320 (same day: no +86400), + delay
    chk("tm2 43579 spawn lo", tm2P43.timetospawn >= -37620, true);
    chk("tm2 43579 spawn hi", tm2P43.timetospawn < -35520, true);

    // no matching TRAIN -> empty pretrain, index.ttb closed again
    const tm2Pnx = tmgrloadpretrain("NOSUCHTRAIN");
    chk("tm2 nomatch loaded", tm2Pnx !== null, true);
    chk("tm2 nomatch name", tm2Pnx.name, "NOSUCHTRAIN");
    chk("tm2 nomatch lines", tm2Pnx.ttb.timelist.length, 0);
    chk("tm2 nomatch entries", tm2Pnx.entryloclist.length, 0);

    await removetimetable(tm2P857.ttb);
    await removetimetable(tm2P43.ttb);
    await removetimetable(tm2Pnx.ttb);
    removepretrain(tm2P857);
    removepretrain(tm2P43);
    removepretrain(tm2Pnx);
    chk("tm2 ttblist back", ttblist.length, tm2TtbSaved.length);

    // live spawn: tmgrupdate ticks a synthetic pretrain to -1 and
    // tmgrspawncurrenttrain places it on the (single) entry circuit
    const tm2Trains0 = trainlist.length;
    const tm2Circ = circuitlist.find(c =>
        c.type === TYPE_CIRCUIT &&
        (c.state === STATE_FREE || (c.state === STATE_RESERVED && c.workingdir === DIR_UP)) &&
        c.signal[DIR_UP] !== null && c.signal[DIR_UP].berth === "" &&
        (c.signal[DIR_DN] === null || c.signal[DIR_DN].berth === ""));
    chk("tm2 spawn circuit", tm2Circ !== null, true);
    const tm2State0 = tm2Circ.state;
    const tm2Num0 = tm2Circ.numtrains;
    const tm2Sp = createpretrain();
    tm2Sp.name = "SPWN";
    tm2Sp.dir = DIR_UP;
    tm2Sp.timetospawn = -1;
    tm2Sp.ttb = createtimetable("SPWN");
    tm2Sp.entryloclist = addptrlist(createlist(), tm2Circ);
    trainmanager.pretrainlist = addptrlist(trainmanager.pretrainlist, tm2Sp);
    delta = 0;
    await tmgrupdate();
    chk("tm2 spawn trains", trainlist.length, tm2Trains0 + 1);
    const tm2T = trainlist[trainlist.length - 1];
    chk("tm2 spawn name", tm2T.name, "SPWN");
    chk("tm2 spawn dir", tm2T.dir, DIR_UP);
    chk("tm2 spawn ttb", tm2T.timetable, tm2Sp.ttb);
    chk("tm2 spawn blocked", tm2Circ.state, STATE_BLOCKED);
    chk("tm2 spawn berth", tm2Circ.signal[DIR_UP].berth, "SPWN");
    chk("tm2 spawn pretrains", trainmanager.pretrainlist.length, 0);
    chk("tm2 spawn current", trainmanager.currenttrain, -1); // 0 -> wrap -> -1
    // setberth's approach branch fires for signals with a BERTHAPPROACH name
    chk("tm2 spawn approach", tm2Msgs.length, 1);
    chk("tm2 spawn approach txt",
        tm2Msgs[0].endsWith(": train SPWN approaching"), true);

    // undo: berth window, train, circuit state, timetable
    clearberth(tm2Circ.signal[DIR_UP]);
    removetrain(tm2T);
    chk("tm2 spawn state back", tm2Circ.state, tm2State0);
    chk("tm2 spawn numtrains back", tm2Circ.numtrains, tm2Num0);
    // leavecircuit does not reset workingdir (trainmgr2 keeps the direction)
    chk("tm2 spawn workingdir", tm2Circ.workingdir, DIR_UP);
    chk("tm2 spawn trains back", trainlist.length, tm2Trains0);
    chk("tm2 spawn berth cleared", tm2Circ.signal[DIR_UP].berth, "");
    await removetimetable(tm2Sp.ttb);
    removepretrain(tm2Sp);

    printmessage = tm2Print;
    delta = tm2Delta;
    trainmanager = tm2TmSaved;
    ttblist = tm2TtbSaved;
    chk("tm2 messages", tm2Msgs.length, 1);   // only the approach line
    gUSE(panel_window);

    // The2026-12-01 panel prune left only Tilburg: the DenHaagHS reload,
    // its INCLUDE chains and stock.opp need that panel back in PANEL/.
    const hasDenHaag = EXIST(P + "DenHaagHS\\DenHaag.pnl");
    if (hasDenHaag) {
      // ------------------------------------- Phase 2c: DenHaagHS (INCLUDE)
      // Original data references TBD_* stubs -> linkallobjects reports errors
      // and awaits GET(); pre-queue a key so headless does not hang. Browser
      // shows the gIPRINT prompt and waits for a real keypress.
      const pSim2 = TRDLsim();
      chk("phase2c dlg1", dlgActive !== null, true);
      const fItem2 = dlgActive.def.items[0];
      chk("phase2c chooser type", fItem2.type, "choice");
      const dhIdx = fItem2.choices
        .findIndex(c => c.toUpperCase().indexOf("DENHAAGHS") >= 0);
      fItem2.index = dhIdx >= 0 ? dhIdx + 1 : 1;     // DenHaagHS by name
      dlgPress(dlgActive.def.buttons[0]);
      for (let t = 0; t < 20 && dlgActive === null; t++) await Promise.resolve();
      chk("phase2c dlg2", dlgActive !== null, true);
      if (dlgActive) dlgPress(dlgActive.def.buttons[0]);   // timetable OK (Empty)
      evOnKeydown(keyEv(" "));                       // satisfies link GET
      await pSim2;

      chk("denhaag circuits", circuitlist.length, 196);
      chk("denhaag junctions", junctionlist.length, 90);
      chk("denhaag signals", signallist.length, 122);
      chk("denhaag panel w", contexts.get(panel_window).w, 160 * 4);
      chk("denhaag panel h", contexts.get(panel_window).h, 30 * 8);
      chk("denhaag busy", busywin, null);
      chk("denhaag info off", infowin === null || infowin.visible === false, true);
      chk("denhaag circuit GvND1", getcircuitbyname("GvND1") !== null, true);
      chk("denhaag junction 251B", getjunctionbyname("251B") !== null, true);

      // ------------------------------------- stock.opp: loadstock + lookups
      // ttDir is DenHaagHS\Timetable\Empty (its only day dir); stock.ttb holds
      // VIRMIV + VIRMVI (second line unterminated - text IOREAD returns it as
      // the final record). Nothing has called loadstock yet (tmgrinit runs
      // inside demo1 at the very end), so the list starts empty.
      chk("stock empty before", stocklist.length, 0);
      loadstock();
      chk("stock loaded", stocklist.length, 2);
      const virmiv = getstockbyname("VIRMIV");
      chk("stock virmiv", virmiv !== null, true);
      chk("stock virmiv len", virmiv.length, 100);
      chk("stock virmiv weight", virmiv.weight, 160);
      chk("stock virmiv maxspeed", virmiv.maxspeed, 140);
      chk("stock virmiv power", virmiv.power, 1350);
      chk("stock virmiv maxte", virmiv.maxte, 60);
      const virmvi = getstockbyname("VIRMVI");
      chk("stock virmvi", virmvi !== null, true);
      chk("stock virmvi len", virmvi.length, 150);
      chk("stock unknown", getstockbyname("NOPE"), null);
      chk("stock case-sensitive", getstockbyname("virmiv"), null);  // plain `=`

      // console STOCK/CONSIST (CONSOLE.OPP; uncallable until stock.js landed)
      const stMsgs = [];
      const stPrint = printmessage;
      printmessage = m => { stMsgs.push(m); };
      await processmessage("STOCK VIRMIV");
      chk("console stock", stMsgs.pop(), "Length: 100.00");
      await processmessage("STOCK NOPE");
      chk("console stock unknown", stMsgs.pop(), "Unknown stock: NOPE");
      await processmessage("CONSIST");
      chk("console consist", stMsgs.pop(), "Length: 250.00");
      printmessage = stPrint;

      // addstocktoconsist aggregation (sums + min maxspeed)
      const stConsist = createconsist();
      chk("consist init maxspeed", stConsist.maxspeed, 999);
      chk("consist init length", stConsist.length, 0);
      addstocktoconsist(stConsist, virmiv, 2);
      addstocktoconsist(stConsist, virmvi, 1);
      chk("consist length", stConsist.length, 350);
      chk("consist weight", stConsist.weight, 560);
      chk("consist power", stConsist.power, 4050);
      chk("consist maxte", stConsist.maxte, 180);
      chk("consist maxspeed", stConsist.maxspeed, 140);
      chk("consist numlist", stConsist.numlist.join(","), "2,1");
      chk("consist stocklist", stConsist.stocklist.length, 2);
    } else {
      res.skipped.push(
        "phase 2c DenHaagHS reload + stock.opp (panel pruned 2026-12-01)");
    }

    // --------------------------- timetable.opp: structures, lines, display
    // ttblist starts empty (tmgrinit runs inside demo1; init.ttb has no ttb
    // commands, and the trainmgr2 block restored its snapshot)
    chk("ttblist empty", ttblist.length, 0);
    const ttb1 = createtimetable("800X");
    chk("ttb created", ttb1 !== null, true);
    chk("ttb name", ttb1.name, "800X");
    chk("ttb in list", ttblist.indexOf(ttb1) !== -1, true);
    chk("ttb delay", ttb1.delay, 0);
    chk("ttb removetime", ttb1.removetime, 0);

    ttaddline(ttb1, 8 * 3600 + 5 * 60, ACTY_STOP, "Btl", "4", "x", "", "");
    ttaddline(ttb1, TIME_NONE, ACTY_DEPART, "Btl", "", "", "", "");
    ttaddline(ttb1, 15 * 3600 + 30 * 60, ACTY_PASS, "Gz", "", "", "", "");
    chk("ttb lines", ttb1.timelist.length, 3);
    chk("ttb time0", ttb1.timelist[0], 29100);
    chk("ttb time none", ttb1.timelist[1], TIME_NONE);
    chk("ttb act0", ttb1.actlist[0], ACTY_STOP);
    chk("ttb arg10", ttb1.arg1list[0], "Btl");
    chk("ttb arg30", ttb1.arg3list[0], "x");

    ttinsertline(ttb1, 0, 7 * 3600, ACTY_ARRIVE, "Tb", "1", "", "", "");
    chk("ttb ins len", ttb1.timelist.length, 4);
    chk("ttb ins time", ttb1.timelist[0], 25200);
    chk("ttb ins shifted", ttb1.arg1list[1], "Btl");
    ttclearline(ttb1, 1);                             // weg: de 8:05 STOP
    chk("ttb clr len", ttb1.timelist.length, 3);
    chk("ttb clr act", ttb1.actlist[1], ACTY_DEPART);
    chk("ttfind", ttfindlocation(ttb1, "tb"), 0);     // UPPER$ compare
    chk("ttfind none", ttfindlocation(ttb1, "NOPE"), -1);

    // ttreadline: one line per activity branch
    const ttbR = createtimetable("FMT");
    ttaddline(ttbR, 8 * 3600 + 5 * 60, ACTY_STOP, "Btl", "4", "", "", "");
    ttaddline(ttbR, TIME_NONE, ACTY_DEPART, "Btl", "", "", "", "");
    ttaddline(ttbR, 15 * 3600 + 30 * 60, ACTY_PASS, "Gz", "", "", "", "");
    ttaddline(ttbR, 12 * 3600, ACTY_ARRIVE, "Tb", "2", "", "", "");
    ttaddline(ttbR, 0, ACTY_REVERSE, "Tbu", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_REVERSE_WAIT, "Tbu", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_CHANGE, "52", "R", "", "", "");
    ttaddline(ttbR, 0, ACTY_SPLIT, "52", "5209", "", "", "");
    ttaddline(ttbR, 0, ACTY_SPLIT_WAIT, "52", "5210", "", "", "");
    ttaddline(ttbR, 0, ACTY_LEAVE, "Ehv", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_JOIN, "Btl", "4", "1", "5209", "R");
    ttaddline(ttbR, 0, ACTY_JOIN_WAIT, "Btl", "4", "1", "5210", "");
    ttaddline(ttbR, 0, ACTY_JOIN_PASSIVE, "", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_JOIN_PASSIVE, "5210", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_WAIT_FOR_INSTRUCTIONS, "", "", "", "", "");
    ttaddline(ttbR, 0, ACTY_SETROUTE, "AI AH", "", "", "", "");
    ttaddline(ttbR, 0, 999, "X", "Y", "Z", "", "");   // unknown -> "? "
    chk("fmt stop", ttreadline(ttbR, 0), "08:05 + Btl 4 ");
    chk("fmt depart none", ttreadline(ttbR, 1), "  :   D Btl  ");
    chk("fmt pass", ttreadline(ttbR, 2), "15:30 - Gz  ");
    chk("fmt arrive", ttreadline(ttbR, 3), "12:00 A Tb 2 ");
    chk("fmt rev", ttreadline(ttbR, 4), "00:00 REV Tbu  ");
    chk("fmt rev wait", ttreadline(ttbR, 5), "00:00 REV Tbu  ");
    chk("fmt change rev", ttreadline(ttbR, 6), "00:00 CHG 52 (REV)");
    chk("fmt split", ttreadline(ttbR, 7), "00:00 DIV 5209");
    chk("fmt split wait", ttreadline(ttbR, 8), "00:00 DIV 5210");
    chk("fmt leave", ttreadline(ttbR, 9), "00:00 To Ehv");
    chk("fmt join rear", ttreadline(ttbR, 10), "00:00 JR 5209 at Btl 4 1");
    chk("fmt join front", ttreadline(ttbR, 11), "00:00 JF 5210 at Btl 4 1");
    chk("fmt jp empty", ttreadline(ttbR, 12), "00:00 JOIN");
    chk("fmt jp name", ttreadline(ttbR, 13), "00:00 J 5210");
    chk("fmt wait", ttreadline(ttbR, 14), "00:00 Wait for instructions");
    chk("fmt setroute", ttreadline(ttbR, 15), "00:00 -> AI AH");
    chk("fmt unknown", ttreadline(ttbR, 16), "00:00 ? X Y Z");

    // showtimetable + console TTB (CONSOLE.OPP branch)
    const ttbS = createtimetable("SHOW");
    for (let li = 0; li < 5; li++) {
      ttaddline(ttbS, (8 + li) * 3600, ACTY_PASS, "L" + li, "", "", "", "");
    }
    const ttMsgs = [];
    const ttPrint = printmessage;
    printmessage = m => { ttMsgs.push(m); };
    showtimetable(ttbS);
    chk("show head", ttMsgs[0], "Timetable SHOW: ");
    chk("show n", ttMsgs.length, 5);                  // header + 3 + "..."
    chk("show l0", ttMsgs[1], "08:00 - L0  ");
    chk("show dots", ttMsgs[4], "...");
    ttMsgs.length = 0;
    await processmessage("TTB SHOW");
    chk("console ttb", ttMsgs[0], "Timetable SHOW: ");
    ttMsgs.length = 0;
    await processmessage("TTB NOPE");
    chk("console ttb miss", ttMsgs[0], "Not found.");
    ttbS.delay = 30;
    ttMsgs.length = 0;
    showtimetable(ttbS);
    chk("show delay+", ttMsgs[0], "Timetable SHOW: +30");
    ttbS.delay = -30;
    ttMsgs.length = 0;
    showtimetable(ttbS);
    chk("show delay-", ttMsgs[0], "Timetable SHOW: -30");
    printmessage = ttPrint;
    chk("ttb byname", gettimetablebyname("SHOW"), ttbS);
    chk("ttb byname miss", gettimetablebyname("NOPE"), null);
    chk("ttb byname case", gettimetablebyname("show"), null);  // plain `=`

    // parsename (return-value adaptation of PEEK$/POKE$ by-ref)
    chk("pn L+R", parsename("$L2$$R2$", "523610"), "5210");
    chk("pn L only", parsename("$L3$", "abc123"), "abc");
    chk("pn M", parsename("$M3;2$", "abcdef"), "cd");
    chk("pn real data", parsename("52$R2$$x2;-1$", "523610"), "5209");
    let pnThrew = null;
    try { parsename("$L2$LA$R2$N$M3,2$$x2,+4$", "na01me"); } catch (e) { pnThrew = e; }
    chk("pn console str throws", pnThrew instanceof OplError ? pnThrew.code : String(pnThrew),
        KErrInvalidArgs);                          // "," should be ";" (kept)

    // assigntimetablestrings writes parsename results back into the lists
    const ttbA = createtimetable("ASGN");
    ttaddline(ttbA, 0, ACTY_SPLIT, "", "52$R2$$x2;-1$", "", "", "");
    ttaddline(ttbA, 0, ACTY_CHANGE, "52$R2$$x2;-1$", "", "", "", "");
    ttaddline(ttbA, 0, ACTY_JOIN, "", "", "", "52$R2$$x2;-1$", "");
    ttaddline(ttbA, 0, ACTY_JOIN_PASSIVE, "$L2$$R2$", "", "", "", "");
    assigntimetablestrings("523610", ttbA);
    chk("asgn split", ttbA.arg2list[0], "5209");
    chk("asgn change", ttbA.arg1list[1], "5209");
    chk("asgn join", ttbA.arg4list[2], "5209");
    chk("asgn jp", ttbA.arg1list[3], "5210");
    const stubT = { name: "T523610", timetable: null };
    assigntimetable(stubT, ttbA);
    chk("assign ttb", stubT.timetable, ttbA);

    // ttloadreplaceline (TTREPL path): parse + clear + insert, caller does
    // BUSY OFF (trainmgr2.opp:362-365) - test clears the busy box here
    const ttbL = createtimetable("REPL");
    ttaddline(ttbL, 8 * 3600, ACTY_STOP, "Old", "", "", "", "");
    ttaddline(ttbL, 9 * 3600, ACTY_PASS, "Keep", "", "", "", "");
    ttloadreplaceline(ttbL, "16,+,New,2", 0, 0);
    chk("repl time", ttbL.timelist[0], 16 * 60);
    chk("repl act", ttbL.actlist[0], ACTY_STOP);
    chk("repl arg1", ttbL.arg1list[0], "New");
    chk("repl arg2", ttbL.arg2list[0], "2");
    chk("repl len", ttbL.timelist.length, 2);
    chk("repl kept", ttbL.arg1list[1], "Keep");
    BUSY(null);

    // readtimetable: open failure -> PRINT + GET + STOP; no TIMETABLE
    // header in any shipped file -> NULL (search loop hits EOF)
    evOnKeydown(keyEv(" "));                        // satisfies the GET
    let rtErr = null;
    try { await readtimetable("no-such", "X", 0); } catch (e) { rtErr = e; }
    chk("readttb openfail", rtErr instanceof OplStop, true);
    // stock.ttb went with the pruned panels; init.ttb exists on Tilburg -
    // either file has no "TIMETABLE NOSUCH" line, so the search hits EOF
    // and returns null (the original asserted this on stock.ttb).
    const rtFile = EXIST(ttDir + "\\stock.ttb") ? "stock" : "init";
    chk("readttb nomatch", await readtimetable(rtFile, "NOSUCH", 0), null);

    // updatetimetables countdown + removal; removetimetable null/error paths
    const ttbU = createtimetable("U1");
    invalidatetimetable(ttbU);
    chk("ttb invalidate", ttbU.removetime, TIME_TTB_REMAIN);
    delta = 10;
    await updatetimetables();
    chk("ttb countdown", ttbU.removetime, TIME_TTB_REMAIN - 10);
    chk("ttb still there", ttblist.indexOf(ttbU) !== -1, true);
    delta = 1000;
    await updatetimetables();
    chk("ttb expired", ttblist.indexOf(ttbU), -1);
    removetimetable(null);                          // gIPRINT, no dialog
    const ttbD = createtimetable("D1");
    await removetimetable(ttbD);                    // found -> removed
    chk("ttb rm once", ttblist.indexOf(ttbD), -1);
    const pRm = removetimetable(ttbD);              // not found -> DIALOG
    chk("ttb rm dialog", dlgActive !== null, true);
    if (dlgActive) dlgHandleKey(13, 0, false);      // no buttons -> 1
    await pRm;
    chk("ttb rm dialog closed", dlgActive, null);
    gIPRINT("");                                    // hide the error info box

// Console Enter driver (CONSOLE.OPP processmessage path): typed one
// char at a time. Lives outside the DenHaagHS guard below because the
// telephone block reuses it.
    const typeMsg = async (s) => {
      for (let ci = 0; ci < s.length; ci++) await updateconsole(s.charCodeAt(ci));
      await updateconsole(13);                    // Enter -> processmessage
    };

    if (hasDenHaag) {
      // --------------------------- train: TRAIN.OPP structure + placement
      // DenHaagHS has no init.ttb: every circuit starts FREE, trainlist is
      // empty. Chains used below (Gv.sub): 901.1 <-> 901.2 <-> 232AT <->
      // 237A (dirlock group 901 covers 901.x only), 230T (no dirlock),
      // GvND1 (dirlock ND, self only, LIM 80).
      chk("trainlist start", trainlist.length, 0);
      delta = 0.01; timerate = 2.0; time = 12 * 3600; cur_train = 0;
      let nUpd = 0;
      const cc9011 = getcircuitbyname("901.1");
      const cc9012 = getcircuitbyname("901.2");
      const cc232 = getcircuitbyname("232AT");
      const cc237 = getjunctionbyname("237A");
      const cc230 = getcircuitbyname("230T");
      const ccnd = getcircuitbyname("GvND1");
      const cc239 = getjunctionbyname("239");
      const cc235b = getjunctionbyname("235B");
      const cc234t = getcircuitbyname("234T");
      const ccA234 = getcircuitbyname("A234T");
      chk("chain 901.1", cc9011 !== null, true);
      chk("chain 901.2", cc9012 !== null, true);
      chk("chain 232AT", cc232 !== null, true);
      chk("chain 237A", cc237 !== null, true);
      chk("chain 230T", cc230 !== null, true);
      chk("chain GvND1", ccnd !== null, true);
      chk("chain 239", cc239 !== null, true);
      chk("chain 235B", cc235b !== null, true);
      chk("chain 234T", cc234t !== null, true);
      chk("chain A234T", ccA234 !== null, true);
      const sg9012dn = cc9012.signal[DIR_DN];       // 901.2Dn AUTO
      const sg9011p = cc9011.signal[DIR_DN];        // 901.1Portal
      const sgnd = ccnd.signal[DIR_DN];             // GvND1Dn AUTO
      chk("sig 901.2Dn", sg9012dn !== null, true);
      chk("sig 901.1Portal", sg9011p !== null, true);
      chk("sig 901.1 no UP", cc9011.signal[DIR_UP], null);
      chk("sig GvND1Dn", sgnd !== null, true);

      const tmMsgs = [];
      const tmPrint = printmessage;
      printmessage = m => { tmMsgs.push(m); };
      const tmIp = gIPRINT;
      const tmIps = [];
      gIPRINT = (txt, corner) => {
        if (txt !== "") tmIps.push(txt);
        return tmIp(txt, corner);
      };

      // createtrain: fields initialised, NOT yet in trainlist (entertrain)
      const tstA = createtrain("AbC", DIR_DN, 200);
      chk("ct name", tstA.name, "AbC");
      chk("ct dir", tstA.dir, DIR_DN);
      chk("ct length", tstA.length, 200);
      chk("ct lists", tstA.circuitaddrlist.length + tstA.circuitposlist.length, 0);
      chk("ct sigspeed", tstA.sigspeed, 0);
      chk("ct ttb", tstA.timetable, null);
      chk("ct zeroed", tstA.speed + tstA.waittime + tstA.timered +
          tstA.canpasssignal, 0);
      chk("ct not listed", trainlist.indexOf(tstA), -1);

      // entertrain: FREE circuit -> occupy, pos = circuit length, speed lim
      entertrain(tstA, cc230);
      chk("enter listed", trainlist.indexOf(tstA) !== -1, true);
      chk("enter pos", tstA.circuitposlist[0], cc230.length);
      chk("enter speed", tstA.speed, cc230.speedlim);
      chk("enter blocked", cc230.state, STATE_BLOCKED);
      chk("enter numtrains", cc230.numtrains, 1);
      chk("enter workingdir", cc230.workingdir, DIR_DN);

      // bad spawn: BLOCKED circuit -> gIPRINT + return, list untouched
      const tstB = createtrain("BAD", DIR_DN, 100);
      const nBad = trainlist.length;
      entertrain(tstB, cc230);
      chk("bad spawn msg", tmIps.pop(), "Bad spawn");
      chk("bad spawn list", trainlist.length, nBad);
      chk("bad spawn absent", trainlist.indexOf(tstB), -1);

      // gettrainbyname: case-insensitive via UPPER$, miss -> null
      chk("byname hit", gettrainbyname("abc"), tstA);
      chk("byname case", gettrainbyname("ABC"), tstA);
      chk("byname miss", gettrainbyname("NOPE"), null);

      // removetrain: leaves circuits + trainlist, invalidates timetable
      const ttbT1 = createtimetable("RMV");
      tstA.timetable = ttbT1;
      removetrain(tstA);
      chk("rm listed", trainlist.indexOf(tstA), -1);
      chk("rm free", cc230.state, STATE_FREE);
      chk("rm numtrains", cc230.numtrains, 0);
      chk("rm ttb", ttbT1.removetime, TIME_TTB_REMAIN);

      // placetrain: dist = nose-to-end; body walks getnext(oppositedir)
      // while it does not fit: 901.2 (510) + 232AT (80) + 237A (10) = 500
      const tstC = createtrain("SPAN", DIR_DN, 500);
      placetrain(tstC, cc9012, 100);
      chk("span circuits", tstC.circuitaddrlist.map(c => c.name).join(","),
          "901.2,232AT,237A");
      chk("span pos0", tstC.circuitposlist[0], 100);
      chk("span pos1", tstC.circuitposlist[1], -410);
      chk("span pos2", tstC.circuitposlist[2], -490);
      chk("span listed", trainlist.indexOf(tstC) !== -1, true);
      chk("span dirlock 901.1", cc9011.lockedbydirlock !== 0, true);
      removetrain(tstC);
      chk("span free 901.2", cc9012.state, STATE_FREE);
      chk("span free 901.1", cc9011.state, STATE_FREE);
      chk("span unlock 901.1", cc9011.lockedbydirlock, 0);
      chk("span free 232AT", cc232.state, STATE_FREE);
      chk("span free 237A", cc237.state, STATE_FREE);
      chk("span empty", trainlist.length, 0);

      // --------------------------- train: C2-C9 length/reverse/speed/timetable
      // /setroute/closetotrain/round-robin (TRAIN.OPP updatetrain et al).
      // Bare block: const names below must not collide with the outer try
      // scope (sig232, typeMsg, ...). delta=1 makes the arithmetic exact
      // (accel 1.5n, waittime -n, timered -2n, movement speed/3.6 per tick);
      // restore delta=0.01 at the end. Spies above stay active. Always
      // placetrain (no workingdir -> leavecircuit skips the isreversing
      // unlock walk) except the explicit entertrain RESERVED test.
      {
        delta = 1;
        const c4sv = sg9012dn.aspect;          // restored in C9
        const c9list = [];                     // every ttb created below
        const mkTtb = name => {
          const tb = createtimetable(name);
          c9list.push(tb);
          return tb;
        };

        // C2: changetrainlength shorten/lengthen + reversetrain
        const c2t = createtrain("C2", DIR_DN, 500);
        placetrain(c2t, cc9012, 100);          // 901.2,232AT,237A (span above)
        changetrainlength(c2t, 100);            // drop 237A + 232AT
        chk("c2 short list", c2t.circuitaddrlist.map(c => c.name).join(","), "901.2");
        chk("c2 short pos", c2t.circuitposlist[0], 100);
        chk("c2 short 232", cc232.state, STATE_FREE);
        chk("c2 short 237", cc237.state, STATE_FREE);
        changetrainlength(c2t, 450);            // re-add 232AT
        chk("c2 long list", c2t.circuitaddrlist.map(c => c.name).join(","),
            "901.2,232AT");
        chk("c2 long pos1", c2t.circuitposlist[1], -410);
        chk("c2 long blocked", cc232.state, STATE_BLOCKED);
        chk("c2 long nt", cc232.numtrains, 1);
        removetrain(c2t);
        chk("c2 rm 901.2", cc9012.state, STATE_FREE);
        chk("c2 rm 232", cc232.state, STATE_FREE);
        chk("c2 rm unlock", cc9011.lockedbydirlock, 0);
        const c2r = createtrain("C2R", DIR_DN, 500);
        placetrain(c2r, cc9012, 100);
        reversetrain(c2r);
        chk("c2 rev dir", c2r.dir, DIR_UP);
        chk("c2 rev list", c2r.circuitaddrlist.map(c => c.name).join(","),
            "237A,232AT,901.2");
        chk("c2 rev pos", c2r.circuitposlist.join(","), "0,-10,-90");
        removetrain(c2r);
        chk("c2 rev free", cc9012.state + cc232.state + cc237.state + cc9011.state, 0);

        // C3: no-ttb / empty-ttb speed + waittime countdown + decel snap
        const c3t = createtrain("C3", DIR_DN, 100);
        entertrain(c3t, cc230);                // pos = LEN 55, speed 40
        await updatetrain(c3t);                // no timetable -> speed 0
        chk("c3 nottb speed", c3t.speed, 0);
        chk("c3 nottb pos", c3t.circuitposlist[0], 55);
        c3t.timetable = mkTtb("C3E");           // empty: keep speedlim target
        await updatetrain(c3t);
        chk("c3 empty accel", c3t.speed, 1.5);
        chk("c3 empty moved", c3t.circuitposlist[0] < 55, true);
        c3t.waittime = TIME_MIN_WAIT;
        await updatetrain(c3t);
        chk("c3 wait tick", c3t.waittime, TIME_MIN_WAIT - 1);
        chk("c3 wait speed", c3t.speed, 0);
        c3t.waittime = 0;
        c3t.speed = 100;
        await updatetrain(c3t);                // snap down to 230T LIM 40
        chk("c3 decel", c3t.speed, 40);
        cc230.workingdir = 0;                  // skip isreversing on remove
        removetrain(c3t);
        chk("c3 free", cc230.state, STATE_FREE);
        const c3z = createtrain("C3Z", DIR_DN, 100);
        trainlist = addptrlist(trainlist, c3z);
        await updatetrain(c3z);                // empty list -> auto-remove
        chk("c3 empty gone", trainlist.indexOf(c3z), -1);

        // C4: red watch timered, green release, boundary cross sigspeed,
        // ARRIVE delay+clear, STOP -> DEPART flip
        const c4t = createtrain("C4", DIR_DN, 100);
        c4t.timetable = mkTtb("C4B");           // empty: speedlim target
        placetrain(c4t, cc9012, 10);            // dist 10 < 20
        sg9012dn.aspect = SIG_ASPECT_RED;
        await updatetrain(c4t);
        chk("c4 red speed", c4t.speed, 0);
        chk("c4 red timered", c4t.timered, 118); // 120 - 1*2*1
        chk("c4 red pos", c4t.circuitposlist[0], 10);
        sg9012dn.aspect = SIG_ASPECT_GREEN;
        await updatetrain(c4t);
        chk("c4 green timered", c4t.timered, 0);
        chk("c4 green accel", c4t.speed, 1.5);
        chk("c4 green moved", c4t.circuitposlist[0] < 10, true);
        removetrain(c4t);
        // cross: preset pos<0 + YELLOW -> sigspeed 40, enter 901.1.
        // No timetable on purpose: with an empty ttb the speed target is
        // speedlim and the train would accel 1.5 and move pos before the
        // cross, so the new pos would not be exactly LEN-1 = 299.
        const c4x = createtrain("C4X", DIR_DN, 100);
        placetrain(c4x, cc9012, 10);
        c4x.circuitposlist[0] = -1;
        c4x.canpasssignal = 1;
        sg9012dn.aspect = SIG_ASPECT_YELLOW;
        await updatetrain(c4x);                 // movement then cross
        chk("c4 cross sigspeed", c4x.sigspeed, 40);
        chk("c4 cross canpass", c4x.canpasssignal, 0);
        chk("c4 cross front", c4x.circuitaddrlist[0].name, "901.1");
        chk("c4 cross pos", c4x.circuitposlist[0], 299); // 300 - 1
        chk("c4 cross len", c4x.circuitaddrlist.length, 2);
        // second cross: GREEN portal on 901.1 -> sigspeed 0, no next circuit
        c4x.circuitposlist[0] = -1;
        c4x.canpasssignal = 1;
        sg9011p.aspect = SIG_ASPECT_GREEN;
        await updatetrain(c4x);
        chk("c4 cross2 sigspeed", c4x.sigspeed, 0);
        chk("c4 cross2 front", c4x.circuitaddrlist[0].name, "901.1");
        chk("c4 cross2 len", c4x.circuitaddrlist.length, 2);
        removetrain(c4x);
        chk("c4 free", cc9011.state + cc9012.state, 0);
        chk("c4 unlock", cc9011.lockedbydirlock, 0);
        chk("c4 nt", cc9011.numtrains + cc9012.numtrains, 0);
        // ARRIVE: platform match, dist<20 -> waittime + delay + clear
        const c4a = createtrain("C4A", DIR_DN, 100);
        const c4at = mkTtb("C4AT");
        ttaddline(c4at, 11 * 3600, ACTY_ARRIVE, "Gv noord", "", "", "", "");
        c4a.timetable = c4at;
        placetrain(c4a, cc9012, 10);
        await updatetrain(c4a);
        chk("c4 arrive wait", c4a.waittime, TIME_MIN_WAIT - 1);
        chk("c4 arrive clear", c4at.actlist.length, 0);
        chk("c4 arrive delay", c4at.delay, 60);  // (43200-39600)/60
        removetrain(c4a);
        // STOP: platform match -> flip head to DEPART, keep line
        const c4s = createtrain("C4S", DIR_DN, 100);
        const c4st = mkTtb("C4ST");
        ttaddline(c4st, 11 * 3600, ACTY_STOP, "Gv noord", "", "", "", "");
        c4s.timetable = c4st;
        placetrain(c4s, cc9012, 10);
        await updatetrain(c4s);
        chk("c4 stop wait", c4s.waittime, TIME_MIN_WAIT - 1);
        chk("c4 stop flip", c4st.actlist[0], ACTY_DEPART);
        chk("c4 stop len", c4st.actlist.length, 1);
        chk("c4 stop delay", c4st.delay, 0);
        removetrain(c4s);

        // C5: DEPART gate (ok/not-yet/red), PASS, wrong-way vs control
        const c5d = createtrain("C5D", DIR_DN, 100);
        const c5b = mkTtb("C5B");
        ttaddline(c5b, 40000, ACTY_DEPART, "", "", "", "", "");
        c5d.timetable = c5b;
        placetrain(c5d, cc9012, 100);
        sg9012dn.aspect = SIG_ASPECT_GREEN;
        c5d.speed = 40;
        await updatetrain(c5d);
        chk("c5 dep clear", c5b.actlist.length, 0);
        chk("c5 dep delay", c5b.delay, 53);     // floor((43200-40000)/60)
        chk("c5 dep speed", c5d.speed, 40);
        removetrain(c5d);                       // n=1 for the checks below
        // not-yet: ttime > time -> hold, keep line
        const c5n = createtrain("C5N", DIR_DN, 100);
        const c5nt = mkTtb("C5NT");
        ttaddline(c5nt, 13 * 3600, ACTY_DEPART, "", "", "", "", "");
        c5n.timetable = c5nt;
        placetrain(c5n, cc9012, 100);
        sg9012dn.aspect = SIG_ASPECT_GREEN;
        await updatetrain(c5n);
        chk("c5 ny speed", c5n.speed, 0);
        chk("c5 ny keep", c5nt.actlist.length, 1);
        chk("c5 ny timered", c5n.timered, 0);
        removetrain(c5n);
        // red: due but signal red -> timered 120, keep line (remove before expiry)
        const c5r = createtrain("C5R", DIR_DN, 100);
        const c5rt = mkTtb("C5RT");
        ttaddline(c5rt, 11 * 3600 + 6 * 60, ACTY_DEPART, "", "", "", "", "");
        c5r.timetable = c5rt;
        placetrain(c5r, cc9012, 100);
        sg9012dn.aspect = SIG_ASPECT_RED;
        await updatetrain(c5r);
        chk("c5 red speed", c5r.speed, 0);
        chk("c5 red timered", c5r.timered, 118);
        chk("c5 red keep", c5rt.actlist.length, 1);
        removetrain(c5r);
        // PASS: platform name -> delay + clear (no dist gate)
        const c5p = createtrain("C5P", DIR_DN, 100);
        const c5pt = mkTtb("C5PT");
        ttaddline(c5pt, 11 * 3600, ACTY_PASS, "Gv noord", "", "", "", "");
        c5p.timetable = c5pt;
        placetrain(c5p, cc9012, 100);
        await updatetrain(c5p);
        chk("c5 pass clear", c5pt.actlist.length, 0);
        chk("c5 pass delay", c5pt.delay, 60);
        removetrain(c5p);
        // wrong-way: arg5 names a different circuit, dist>=20 -> caution only
        const c5w = createtrain("C5W", DIR_DN, 100);
        const c5wt = mkTtb("C5WT");
        ttaddline(c5wt, 11 * 3600, ACTY_ARRIVE, "NOWHERE", "", "", "", "GvND1");
        c5w.timetable = c5wt;
        placetrain(c5w, ccnd, 400);
        c5w.speed = 50;
        await updatetrain(c5w);
        chk("c5 wrong speed", c5w.speed, 40);   // SPEED_CAUTION, no call
        chk("c5 wrong keep", c5wt.actlist.length, 1);
        chk("c5 wrong wait", c5w.waittime, 0);
        // control: arg5 empty -> no wrong-way, accel from speedlim 80
        c5wt.arg5list[0] = "";
        c5w.speed = 50;
        await updatetrain(c5w);
        chk("c5 ctrl speed", c5w.speed, 51.5);  // 50 + 1.5
        removetrain(c5w);
        chk("c5 nd free", ccnd.state, STATE_FREE);
        chk("c5 nd unlock", ccnd.lockedbydirlock, 0);

        // C6: LEAVE gate, REVERSE flip+wait, WF1 hold, JOIN merge, unknown act
        const c6l = createtrain("C6L", DIR_DN, 100);
        const c6b = mkTtb("C6B");
        ttaddline(c6b, 0, ACTY_LEAVE, "", "WRONG", "", "", "");
        c6l.timetable = c6b;
        placetrain(c6l, cc9012, 100);
        await updatetrain(c6l);
        chk("c6 leave keep", c6b.actlist.length, 1);
        c6b.arg2list[0] = "901.2";              // UPPER$(circ.name) match
        await updatetrain(c6l);
        chk("c6 leave clear", c6b.actlist.length, 0);
        removetrain(c6l);
        // REVERSE: flip + TIME_REVERSE wait, then clear when waittime hits 0
        const c6v = createtrain("C6V", DIR_DN, 100);
        const c6rt = mkTtb("C6RT");
        ttaddline(c6rt, 0, ACTY_REVERSE, "", "", "", "", "");
        c6v.timetable = c6rt;
        placetrain(c6v, cc9012, 300);           // pos 300, LEN 100
        await updatetrain(c6v);
        chk("c6 rev dir", c6v.dir, DIR_UP);
        chk("c6 rev pos", c6v.circuitposlist[0], 110); // 510-300-100
        chk("c6 rev act", c6rt.actlist[0], ACTY_REVERSE_WAIT);
        chk("c6 rev wait", c6v.waittime, TIME_REVERSE - 1);
        chk("c6 rev speed", c6v.speed, 0);
        c6v.waittime = 0;
        await updatetrain(c6v);
        chk("c6 rev clear", c6rt.actlist.length, 0);
        removetrain(c6v);
        // WAIT_FOR_INSTRUCTIONS holds speed 0, keeps line
        const c6w = createtrain("C6W", DIR_DN, 100);
        const c6wt = mkTtb("C6WT");
        ttaddline(c6wt, 0, ACTY_WAIT_FOR_INSTRUCTIONS, "", "", "", "", "");
        c6w.timetable = c6wt;
        placetrain(c6w, cc9012, 100);
        await updatetrain(c6w);
        chk("c6 wf1 speed", c6w.speed, 0);
        chk("c6 wf1 keep", c6wt.actlist.length, 1);
        removetrain(c6w);
        // JOIN: closetotrain on 230T -> merge lengths, JOIN_WAIT, drop other
        const c6j = createtrain("C6J", DIR_DN, 10);
        const c6o = createtrain("C6O", DIR_DN, 10);
        const c6jt = mkTtb("C6JT");
        ttaddline(c6jt, 0, ACTY_JOIN, "", "", "", "", "");
        c6j.timetable = c6jt;
        placetrain(c6j, cc230, 42);
        placetrain(c6o, cc230, 30);
        await updatetrain(c6j);
        chk("c6 join len", c6j.length, 20);
        chk("c6 join pos", c6j.circuitposlist[0], 32); // 55-(42-(30+10))+...
        chk("c6 join dir", c6j.dir, DIR_DN);
        chk("c6 join other", trainlist.indexOf(c6o), -1);
        chk("c6 join act", c6jt.actlist[0], ACTY_JOIN_WAIT);
        chk("c6 join wait", c6j.waittime, TIME_JOIN - 1);
        chk("c6 join nt", cc230.numtrains, 1);
        c6j.waittime = 0;
        await updatetrain(c6j);
        chk("c6 join clear", c6jt.actlist.length, 0);
        removetrain(c6j);
        chk("c6 join free", cc230.state, STATE_FREE);
        // unknown acty falls through to ttclearline + speedlim accel
        const c6u = createtrain("C6U", DIR_DN, 100);
        const c6ut = mkTtb("C6UT");
        ttaddline(c6ut, 0, 999, "X", "Y", "Z", "", "");
        c6u.timetable = c6ut;
        placetrain(c6u, cc9012, 100);
        c6u.speed = 30;
        await updatetrain(c6u);
        chk("c6 unk clear", c6ut.actlist.length, 0);
        chk("c6 unk accel", c6u.speed, 31.5);   // 30 + 1.5
        removetrain(c6u);
        // JOIN_PASSIVE: hold speed 0, keep line
        const c6p = createtrain("C6P", DIR_DN, 100);
        const c6pt = mkTtb("C6PT");
        ttaddline(c6pt, 0, ACTY_JOIN_PASSIVE, "", "", "", "", "");
        c6p.timetable = c6pt;
        placetrain(c6p, cc9012, 100);
        await updatetrain(c6p);
        chk("c6 jp speed", c6p.speed, 0);
        chk("c6 jp keep", c6pt.actlist.length, 1);
        removetrain(c6p);

        // C7: ACTY_SETROUTE with no signal ahead. 349T dir UP walks
        // 349B (basedir UP -> BASE 342AT) -> 342AT -> 351A (basedir DN ->
        // tgt NOR -> 342BT) -> 342BT UP = TBD_Gv_Gvmw3 (unlinked -> null);
        // none of those has a signal, so the line is kept and gIPRINTs.
        const cc349t = getcircuitbyname("349T");
        chk("c7 chain 349T", cc349t !== null, true);
        const c7t = createtrain("C7", DIR_UP, 100);
        const c7tt = mkTtb("C7T");
        ttaddline(c7tt, 0, ACTY_SETROUTE, "301", "", "", "", "");
        c7t.timetable = c7tt;
        placetrain(c7t, cc349t, 100);           // body fits on 349T (310)
        await updatetrain(c7t);
        chk("c7 ip", tmIps.pop(), "Cannot set route, no next signal!");
        chk("c7 ips", tmIps.length, 0);
        chk("c7 keep", c7tt.actlist.length, 1);
        chk("c7 silent", tmMsgs.length, 0);
        removetrain(c7t);
        chk("c7 free", cc349t.state, STATE_FREE);
        // unknown end track: nextsig is found (sig232), setroute reports
        // the not-found + cannot-set pair, then the line is cleared
        const c7f = createtrain("C7F", DIR_UP, 100);
        const c7ft = mkTtb("C7F");
        ttaddline(c7ft, 0, ACTY_SETROUTE, "BAD", "", "", "", "");
        c7f.timetable = c7ft;
        placetrain(c7f, cc9012, 300);
        await updatetrain(c7f);
        chk("c7f msgs", tmMsgs.join("|"),
            "C7F: 901 BAD R|Track BAD not found!|Train cannot set route!");
        tmMsgs.length = 0;
        chk("c7f clear", c7ft.actlist.length, 0);
        removetrain(c7f);
        chk("c7f free", cc9012.state, STATE_FREE);

        // C8: closetotrain same-dir/opposite-dir, RESERVED spawn,
        // jointrains geometry, updatedelay floor division
        const c8a = createtrain("C8A", DIR_DN, 10);
        const c8ao = createtrain("C8AO", DIR_DN, 10);
        const c8at = mkTtb("C8AE");             // empty: speedlim target
        c8a.timetable = c8at;
        placetrain(c8a, cc230, 42);
        placetrain(c8ao, cc230, 30);            // gap 42-(30+10)=2 < 5
        c8a.speed = 40;
        await updatetrain(c8a);
        chk("c8 same speed", c8a.speed, 0);
        chk("c8 same pos", c8a.circuitposlist[0], 42);
        removetrain(c8ao);
        c8a.speed = 0;
        await updatetrain(c8a);                 // control: alone -> accel
        chk("c8 alone accel", c8a.speed, 1.5);
        removetrain(c8a);
        chk("c8 same free", cc230.state, STATE_FREE);
        const c8b = createtrain("C8B", DIR_DN, 10);
        const c8bo = createtrain("C8BO", DIR_UP, 10);
        const c8bt = mkTtb("C8BE");             // empty: speedlim target
        c8b.timetable = c8bt;
        placetrain(c8b, cc230, 26);
        placetrain(c8bo, cc230, 30);            // 26-(55-30)=1 < 5
        c8b.speed = 40;
        await updatetrain(c8b);
        chk("c8 opp speed", c8b.speed, 0);
        chk("c8 opp pos", c8b.circuitposlist[0], 26);
        removetrain(c8b);
        removetrain(c8bo);
        chk("c8 opp free", cc230.state, STATE_FREE);
        // RESERVED + other dir -> Bad spawn; matching dir -> spawn. wd is
        // zeroed before remove so leavecircuit skips the isreversing walk
        // (pre-test value was 0, nothing else sets it on 232AT).
        cc232.state = STATE_RESERVED;
        cc232.workingdir = DIR_UP;
        const c8r = createtrain("C8R", DIR_DN, 100);
        const n8r = trainlist.length;
        entertrain(c8r, cc232);
        chk("c8 spawn ip", tmIps.pop(), "Bad spawn");
        chk("c8 spawn ips", tmIps.length, 0);
        chk("c8 spawn list", trainlist.length, n8r);
        chk("c8 spawn reserved", cc232.state, STATE_RESERVED);
        c8r.dir = DIR_UP;
        entertrain(c8r, cc232);
        chk("c8 spawn nt", cc232.numtrains, 1);
        chk("c8 spawn blocked", cc232.state, STATE_BLOCKED);
        cc232.workingdir = 0;
        removetrain(c8r);
        chk("c8 spawn free", cc232.state, STATE_FREE);
        chk("c8 spawn wd", cc232.workingdir, 0);
        // jointrains direct: reverse, lengthen, drop other, reverse back
        const c8j = createtrain("C8J", DIR_DN, 10);
        const c8jo = createtrain("C8JO", DIR_DN, 10);
        placetrain(c8j, cc9012, 20);
        placetrain(c8jo, cc9012, 30);
        jointrains(c8j, c8jo);
        chk("c8 join len", c8j.length, 20);
        chk("c8 join pos", c8j.circuitposlist[0], 10); // 510-480-20
        chk("c8 join dir", c8j.dir, DIR_DN);
        chk("c8 join other", trainlist.indexOf(c8jo), -1);
        chk("c8 join nt", cc9012.numtrains, 1);
        removetrain(c8j);
        chk("c8 join free", cc9012.state, STATE_FREE);
        // updatedelay: INT(time-ttime)/60 as floor division (not trunc)
        const c8dt = mkTtb("C8D");
        ttaddline(c8dt, 39600, ACTY_ARRIVE, "", "", "", "", "");
        updatedelay(c8dt);
        chk("c8 delay 60", c8dt.delay, 60);
        c8dt.timelist[0] = 43140;
        updatedelay(c8dt);
        chk("c8 delay 1", c8dt.delay, 1);
        c8dt.timelist[0] = 43320;
        updatedelay(c8dt);
        chk("c8 delay -2", c8dt.delay, -2);
        c8dt.timelist[0] = 43201;
        updatedelay(c8dt);
        chk("c8 delay floor", c8dt.delay, -1);  // trunc would give 0
        c8dt.delay = 7;
        c8dt.timelist[0] = TIME_NONE;
        updatedelay(c8dt);
        chk("c8 delay none", c8dt.delay, 7);

        // C9: updatetrains round-robin, then restore the pristine state
        // the console chunk below asserts (trains, circuits, spies, delta).
        chk("c9 pre empty", trainlist.length, 0);
        const c9a = createtrain("C9A", DIR_DN, 10);
        const c9b = createtrain("C9B", DIR_DN, 10);
        placetrain(c9a, cc230, 10);
        placetrain(c9b, ccnd, 100);
        chk("c9 listed", trainlist.length, 2);
        cur_train = 0;
        await updatetrains();
        chk("c9 rr0", cur_train, 1);
        await updatetrains();
        chk("c9 rr1", cur_train, 2);
        cur_train = 7;
        await updatetrains();                   // 7 >= 2 -> wrap to 0
        chk("c9 rr wrap", cur_train, 1);
        removetrain(c9a);
        removetrain(c9b);
        chk("c9 empty", trainlist.length, 0);
        cur_train = 3;
        await updatetrains();                   // empty -> early return
        chk("c9 empty keep", cur_train, 3);
        cur_train = 0;
        // delta=1000 sweeps every invalidated ttb (removetime 180), then
        // the never-attached c9list survivors are removed explicitly.
        delta = 1000;
        await updatetimetables();
        delta = 0.01;
        for (let i = 0; i < c9list.length; i++) {
          const tb = c9list[i];
          if (ttblist.indexOf(tb) !== -1) await removetimetable(tb);
        }
        chk("c9 ttbs gone",
            c9list.filter(tb => ttblist.indexOf(tb) !== -1).length, 0);
        chk("c9 ttb pending",
            ttblist.filter(tb => tb.removetime !== 0).length, 0);
        chk("c9 trains", trainlist.length, 0);
        chk("c9 901.1", cc9011.state, STATE_FREE);
        chk("c9 901.2", cc9012.state, STATE_FREE);
        chk("c9 232AT", cc232.state, STATE_FREE);
        chk("c9 230T", cc230.state, STATE_FREE);
        chk("c9 GvND1", ccnd.state, STATE_FREE);
        chk("c9 237A", cc237.state, STATE_FREE);
        chk("c9 unlock901", cc9011.lockedbydirlock, 0);
        chk("c9 unlock nd", ccnd.lockedbydirlock, 0);
        chk("c9 nt", cc9011.numtrains + cc9012.numtrains + cc232.numtrains +
            cc230.numtrains + ccnd.numtrains + cc237.numtrains, 0);
        sg9012dn.aspect = c4sv;                 // block-start aspect back
        chk("c9 aspect", sg9012dn.aspect, c4sv);
        chk("c9 cur_train", cur_train, 0);
        chk("c9 delta", delta, 0.01);
        chk("c9 spies", tmMsgs.length + tmIps.length, 0);
      }

      // ------------------------- console: Enter + route commands (CONSOLE.OPP
      // processmessage fallback: every multi-token message is a route command).
      // Spies above are still active; the route is set and cancelled again so
      // the panel is pristine for the failure oracle below.

      // unknown destination: console fallback -> setroute -> not-found message
      await typeMsg("901 NOWHERE");
      chk("cc not found", tmMsgs.pop(), "Track NOWHERE not found!");
      chk("cc notfound ip", tmIps.length, 0);
      chk("cc msg cleared", oplconsole.curmsg, "");

      // valid route: platform 901 (sig 232, MAN) -> track 301 (sig 306 on
      // A234T); the walk runs 901.2 -> 232AT -> ... -> A234T (see Gv.sub).
      // activateroute locks route[0..len-2] only (routeserver.opp:483): the
      // start signal's own circuit 901.2 is never route-locked (a departing
      // train must not block its own route) and dirlock group 901 stays
      // untouched (no train on the panel). sig234 stays OFF too: the
      // intermediate-signal switch is guarded by i > 0, so A234T ends up
      // locked by sig232 itself.
      const sig232 = getsignalbyname("232");
      const sig306 = getsignalbyname("306");
      const sig234 = getsignalbyname("234");
      chk("cc sig232", sig232 !== null, true);
      chk("cc sig306", sig306 !== null, true);
      chk("cc sig234", sig234 !== null, true);
      const s232p = sig232.state, s306p = sig306.state;   // pristine: MAN OFF
      const s234p = sig234.state;
      chk("cc pristine232", s232p, SIG_STATE_OFF);
      await typeMsg("901 301");
      chk("cc set silent", tmMsgs.length, 0);
      chk("cc set start", sig232.state, SIG_STATE_ACTIVE);
      chk("cc set 901.2 free", cc9012.state, STATE_FREE);
      chk("cc set 901.2 lock", cc9012.lockedbysignal, null);
      chk("cc set 232AT", cc232.state, STATE_RESERVED);
      chk("cc set 232AT lock", cc232.lockedbysignal, sig232);
      chk("cc set 237A", cc237.state, STATE_RESERVED);
      chk("cc set 237A lock", cc237.lockedbysignal, sig232);
      chk("cc set 237A tgt", cc237.tgt_dir, JN_DIR_NOR);
      chk("cc set 235B", cc235b.state, STATE_RESERVED);
      chk("cc set 235B lock", cc235b.lockedbysignal, sig232);
      chk("cc set 235B tgt", cc235b.tgt_dir, JN_DIR_NOR);
      chk("cc set 239", cc239.state, STATE_RESERVED);
      chk("cc set 239 lock", cc239.lockedbysignal, sig232);
      chk("cc set 239 tgt", cc239.tgt_dir, JN_DIR_ALT);
      chk("cc set 234T", cc234t.state, STATE_RESERVED);
      chk("cc set 234T lock", cc234t.lockedbysignal, sig232);
      chk("cc set A234T", ccA234.state, STATE_RESERVED);
      chk("cc set A234T lock", ccA234.lockedbysignal, sig232);
      chk("cc set locklist", sig232.locklist.length, 6);
      chk("cc set locklist head", sig232.locklist[0], cc232);
      chk("cc set 901.1 free", cc9011.state, STATE_FREE);
      chk("cc set 901.1 dirlock", cc9011.lockedbydirlock, 0);
      chk("cc set end untouched", sig306.state, s306p);
      chk("cc set 234 untouched", sig234.state, s234p);

      // Cancel typed the instant the route is set: getnextcircuit now walks
      // junctions by the commanded tgt_dir (js/circuit.js, user decision
      // 2026-11-18; original OPL reads the animated jn.dir - CIRCUIT.OPP:268,
      // 275), so the walk finds 232BT even though point 239 has not started
      // moving. Immediate path: start circuit 901.2 is never route-locked
      // (FREE) -> release, no cancel timer; walk2 stops at A234T via signal
      // 234 (the :669 as-is opposite-dir check). Junction tgt_dirs are NOT
      // reset by cancelroute - intended (turnouts keep the last commanded
      // position until commanded otherwise, user decision 2026-11-18).
      await typeMsg("901 301 C");
      chk("cc cancel silent", tmMsgs.length, 0);
      chk("cc cancel start", sig232.state, SIG_STATE_OFF);
      chk("cc cancel 901.2", cc9012.state, STATE_FREE);
      chk("cc cancel 901.2 lock", cc9012.lockedbysignal, null);
      chk("cc cancel 232AT", cc232.state, STATE_FREE);
      chk("cc cancel 232AT lock", cc232.lockedbysignal, null);
      chk("cc cancel 237A", cc237.state, STATE_FREE);
      chk("cc cancel 237A lock", cc237.lockedbysignal, null);
      chk("cc cancel 235B", cc235b.state, STATE_FREE);
      chk("cc cancel 239", cc239.state, STATE_FREE);
      chk("cc cancel 239 tgt kept", cc239.tgt_dir, JN_DIR_ALT);
      chk("cc cancel 234T", cc234t.state, STATE_FREE);
      chk("cc cancel 234T lock", cc234t.lockedbysignal, null);
      chk("cc cancel A234T", ccA234.state, STATE_FREE);
      chk("cc cancel A234T lock", ccA234.lockedbysignal, null);
      chk("cc cancel 901.1", cc9011.state, STATE_FREE);
      chk("cc cancel dirlock", cc9011.lockedbydirlock, 0);
      chk("cc cancel end", sig306.state, s306p);
      chk("cc cancel 234", sig234.state, s234p);

      // PING: Enter routes through the interpreter table (OPL_PROCS)
      await typeMsg("PING");
      chk("cc ping prompt", tmMsgs.pop(), "/Press enter...");
      chk("cc ping interp", oplconsole.interpreter, "ping");
      await typeMsg("PONG");
      chk("cc ping pong", tmMsgs.pop(), "!PONG!");
      chk("cc ping cleared", oplconsole.interpreter, "");

      // COMPARE header + match line (trainmgr2's tmgrcomparename is live)
      await typeMsg("COMPARE A B");
      chk("cc compare", tmMsgs.pop(), "/No match");
      chk("cc compare head", tmMsgs.pop(), "/Compare A to B");
      chk("cc compare more", tmMsgs.length, 0);
      await typeMsg("COMPARE 857 8##");
      chk("cc compare match", tmMsgs.pop(), "/Match!");
      chk("cc compare match head", tmMsgs.pop(), "/Compare 857 to 8##");
      chk("cc compare match more", tmMsgs.length, 0);

      // DAY renders the day string (tmgrtimetabledaystring)
      await typeMsg("DAY 1");
      chk("cc day", tmMsgs.pop(), "Ma");
      // no space -> display ttb: DenHaagHS has no index.ttb, so
      // tmgrloadpretrain returns NULL and the caller's deref panics - the
      // latent source bug kept literal (trainmgr2.opp:92 / :272).
      let ccDispErr = null;
      const ccTtbBase = ttblist.length;
      try { await typeMsg("NOSUCHTRAIN"); } catch (e) { ccDispErr = e; }
      chk("cc display null deref", ccDispErr instanceof TypeError, true);
      chk("cc display silent", tmMsgs.length, 0);
      // createtimetable already registered the ttb before index.ttb failed to
      // open - the source leaks it on the NULL return too (trainmgr2.opp:291).
      chk("cc display ttb leaked", ttblist.length, ccTtbBase + 1);
      chk("cc display msg kept", oplconsole.curmsg, "NOSUCHTRAIN"); // panic aborts before the clear
      oplconsole.curmsg = "";                        // resume the following tests
      await typeMsg("P");                            // 903a absent on DenHaagHS
      chk("cc p silent", tmMsgs.length + tmIps.length, 0);
      chk("cc p no train", trainlist.length, 0);
      await typeMsg("L");                            // no TEST train
      chk("cc l silent", tmMsgs.length + tmIps.length, 0);

      // release the spies for the phases below
      printmessage = tmPrint;
      gIPRINT = tmIp;
      gIPRINT("");
    } else {
      res.skipped.push(
        "TRAIN/C2-C9/console DenHaagHS chunks (panel pruned 2026-12-01)");
    }

    // ------------------------- telephone.opp: menu/answer/call/edit/setline
    // BEEP/PAUSE stubbed (ring cadence = BEEP 20/32 s = 625ms + PAUSE 30 =
    // 1500ms per iteration of real time) and gIPRINT/gPRINTB spied for the miss / CALLS WAITING
    // paths. waitForDlg polls with a macrotask so every await chain in the
    // ported procs can drain between dialog transitions.
    {
      const origBeep = BEEP;
      const origPause = PAUSE;
      const origIp = gIPRINT;
      const origPb = gPRINTB;
      let beepN = 0;
      const telIps = [];
      const telBs = [];
      BEEP = async () => { beepN += 1; };
      PAUSE = async () => {};
      gIPRINT = (txt, corner) => {
        if (txt !== "") telIps.push(txt);
        return origIp(txt, corner);
      };
      gPRINTB = (...a) => {
        telBs.push(String(a[0]));
        return origPb(...a);
      };
      const waitForDlg = async (title) => {
        for (let w = 0; w < 500; w++) {
          if (dlgActive !== null &&
              (title === undefined || dlgActive.def.title === title)) {
            return dlgActive;
          }
          await new Promise(r => setTimeout(r, 1));
        }
        return null;
      };
      const telTrains = [];
      const telTtbs = [];
      try {
        // D: Call with an empty trainlist -> "No trains available", Exit only
        const pD = telephone();
        const dDMenu = await waitForDlg("Telephone");
        chk("tel menu title", dDMenu !== null && dDMenu.def.title, "Telephone");
        chk("tel busy paused", busywin !== null && busywin.visible, true);
        chk("tel menu btns",
            dDMenu ? dDMenu.def.buttons.map(b => b.text).join(",") : "",
            "Answer...,Call...,Exit");
        if (dDMenu) dlgHandleKey(99, 0, false);          // %c Call
        const dDCall = await waitForDlg("Place call...");
        chk("tel call empty dlg", dDCall !== null, true);
        if (dDCall) {
          chk("tel call empty choice",
              dDCall.def.items[0].choices.join(","), "No trains available");
          chk("tel call empty btns",
              dDCall.def.buttons.map(b => b.text).join(","), "Exit");
          dlgHandleKey(27, 0, false);                    // Exit -> 0
        }
        const dDMenu2 = await waitForDlg("Telephone");
        chk("tel call back to menu", dDMenu2 !== null, true);
        if (dDMenu2) dlgHandleKey(27, 0, false);         // Esc -> exit loop
        await pD;
        chk("tel D busy off", busywin, null);

        // A: placecall / cancelcall unit paths
        const tc1 = createtrain("TC1", DIR_DN, 100);
        const tc2 = createtrain("TC2", DIR_DN, 100);
        telTrains.push(tc1, tc2);
        trainlist = addptrlist(trainlist, tc1);
        trainlist = addptrlist(trainlist, tc2);

        let b0 = beepN;
        await telephone_train_placecall(tc1, "traincall_red_signal");
        chk("pc added", opltelephone.callerlist.length, 1);
        chk("pc fn", opltelephone.functionlist[0], "traincall_red_signal");
        chk("pc beep", beepN, b0 + 1);
        chk("pc printb", telBs.pop(), "1 CALLS WAITING");

        await telephone_train_placecall(tc1, "traincall_wrongway");
        chk("pc dedup", opltelephone.callerlist.length, 1);
        chk("pc update fn", opltelephone.functionlist[0], "traincall_wrongway");
        chk("pc update printb", telBs.pop(), "1 CALLS WAITING");

        await telephone_train_placecall(tc2, "traincall_wrongway");
        chk("pc second", opltelephone.callerlist.length, 2);
        chk("pc printb2", telBs.pop(), "2 CALLS WAITING");

        telephone_train_cancelcall(tc1);
        chk("cc hit", opltelephone.callerlist.length, 1);
        chk("cc hit fn", opltelephone.functionlist[0], "traincall_wrongway");
        chk("cc printb", telBs.pop(), "1 CALLS WAITING");
        chk("cc hit silent", telIps.length, 0);

        telephone_train_cancelcall(tc1);
        chk("cc miss msg", telIps.pop(),
            "TC1 cannot cancel call, not calling!");
        chk("cc miss keep", opltelephone.callerlist.length, 1);

        telephone_train_cancelcall(tc2);
        chk("cc empty", opltelephone.callerlist.length +
            opltelephone.functionlist.length, 0);

        // B: answer with no calls -> dialog discarded, RETURN
        const pB = telephone_answer();
        const dB = await waitForDlg("Answer call...");
        chk("ans empty dlg", dB !== null, true);
        if (dB) {
          chk("ans empty text", dB.def.items[0].choices.join(","),
              "No calls waiting");
          dlgHandleKey(27, 0, false);
        }
        await pB;
        chk("ans empty closed", dlgActive, null);

        // B2: answer dispatches via OPL_PROCS; wrongway cancels the call
        await telephone_train_placecall(tc1, "traincall_wrongway");
        const pB2 = telephone_answer();
        const dB2 = await waitForDlg("Answer call...");
        chk("ans list dlg", dB2 !== null, true);
        if (dB2) {
          chk("ans list", dB2.def.items[0].choices.join(","), "TC1");
          dB2.def.items[0].index = 1;
          dlgPress(dB2.def.buttons[0]);                  // Answer -> 13
        }
        const dB2w = await waitForDlg("Answer call from TC1...");
        chk("ans dispatch", dB2w !== null, true);
        if (dB2w) {
          chk("ans ww text", dB2w.def.items[0].value,
              "TC1: This is train TC1, you sent me the wrong way!.");
          dlgHandleKey(13, 0, false);                    // OK
        }
        const dB2a = await waitForDlg("Answer call...");
        chk("ans ww cancelled", opltelephone.callerlist.length, 0);
        chk("ans loop again", dB2a !== null, true);      // k=13 -> loop
        if (dB2a) {
          chk("ans loop empty", dB2a.def.items[0].choices.join(","),
              "No calls waiting");
          dlgHandleKey(27, 0, false);
        }
        await pB2;

        // C: menu Answer branch -> empty answer -> menu -> Esc
        const pC = telephone();
        const dC = await waitForDlg("Telephone");
        if (dC) dlgHandleKey(97, 0, false);              // %a Answer
        const dCa = await waitForDlg("Answer call...");
        chk("tel C answer", dCa !== null, true);
        if (dCa) dlgHandleKey(27, 0, false);
        const dC2 = await waitForDlg("Telephone");
        chk("tel C back", dC2 !== null, true);           // k=97 -> loop
        if (dC2) dlgHandleKey(27, 0, false);
        await pC;
        chk("tel C busy off", busywin, null);

        // E: full call -> Send (edit) -> Add line -> setline Pass 12:34
        const ttbC = createtimetable("TCB");
        telTtbs.push(ttbC);
        assigntimetable(tc1, ttbC);
        const pE = telephone();
        const dEM = await waitForDlg("Telephone");
        if (dEM) dlgHandleKey(99, 0, false);             // Call
        const dEC = await waitForDlg("Place call...");
        chk("tel E list", dEC !== null && dEC.def.items[0].choices.join(","),
            "TC1,TC2");
        if (dEC) dlgPress(dEC.def.buttons[0]);           // Call (choice 1)
        const dEO = await waitForDlg("Place call...");
        chk("tel E opts", dEO !== null, true);
        if (dEO) {
          chk("tel E greet", dEO.def.items[0].value,
              "TC1: Hello, this is train TC1");
          chk("tel E msgs", dEO.def.items[1].choices.join("|"),
              "Edit timetable...|Abandon join|Change train number...");
          dEO.def.items[1].index = 1;
          dlgPress(dEO.def.buttons[0]);                  // Send
        }
        const dEE = await waitForDlg("Edit timetable...");
        chk("tel E edit", dEE !== null, true);
        if (dEE) {
          chk("tel E title", dEE.def.items[0].value, "Timetable TCB*:");
          chk("tel E empty", dEE.def.items.length, 1);   // no lines -> no choice
          chk("tel E btns", dEE.def.buttons.map(b => b.text).join(","),
              "Ready,Add line...,Remove line,Insert line...,Replace line...,Clear all");
          dlgHandleKey(97, 0, false);                    // %a Add line
        }
        const dECmd = await waitForDlg("Timetable line...");
        chk("tel E cmd", dECmd !== null, true);
        if (dECmd) {
          chk("tel E choices", dECmd.def.items[0].choices.length, 12);
          chk("tel E first", dECmd.def.items[0].choices[0], "Pass");
          dECmd.def.items[0].index = 1;
          dlgPress(dECmd.def.buttons[0]);                // Next
        }
        const dEP = await waitForDlg("Pass...");
        chk("tel E pass", dEP !== null, true);
        if (dEP) {
          chk("tel E edits", dEP.def.items.length, 4);
          dEP.def.items[0].value = "1234";
          dEP.def.items[1].value = "SOMEWHERE";
          dlgPress(dEP.def.buttons[0]);                  // OK
        }
        const dEE2 = await waitForDlg("Edit timetable...");
        chk("tel E after add", dEE2 !== null, true);
        chk("tel E act", ttbC.actlist[0], ACTY_PASS);
        chk("tel E time", ttbC.timelist[0], 45240);      // 12:34
        chk("tel E arg1", ttbC.arg1list[0], "SOMEWHERE");
        if (dEE2) dlgPress(dEE2.def.buttons[0]);         // Ready
        const dEO2 = await waitForDlg("Place call...");
        chk("tel E log grew", dEO2 !== null && dEO2.def.items.length >= 4,
            true);
        if (dEO2) dlgHandleKey(27, 0, false);            // End
        const dEC2 = await waitForDlg("Place call...");
        if (dEC2) dlgHandleKey(27, 0, false);            // Exit
        const dEM2 = await waitForDlg("Telephone");
        if (dEM2) dlgHandleKey(27, 0, false);
        await pE;
        chk("tel E busy off", busywin, null);

        // F: Replace with a bad time -> ONERR -> TIME_NONE (saves anyway)
        const pF = telephone();
        const dFM = await waitForDlg("Telephone");
        if (dFM) dlgHandleKey(99, 0, false);
        const dFC = await waitForDlg("Place call...");
        if (dFC) dlgPress(dFC.def.buttons[0]);
        const dFO = await waitForDlg("Place call...");
        if (dFO) {
          dFO.def.items[1].index = 1;
          dlgPress(dFO.def.buttons[0]);                  // Send -> edit
        }
        const dFE = await waitForDlg("Edit timetable...");
        chk("tel F edit lines", dFE !== null && dFE.def.items.length, 3);
        if (dFE) dlgHandleKey(114, 0, false);            // %r Replace
        const dFCmd = await waitForDlg("Timetable line...");
        if (dFCmd) {
          dFCmd.def.items[0].index = 1;                  // Pass
          dlgPress(dFCmd.def.buttons[0]);
        }
        const dFP = await waitForDlg("Pass...");
        if (dFP) dlgPress(dFP.def.buttons[0]);           // time stays "...."
        const dFE2 = await waitForDlg("Edit timetable...");
        chk("tel F time none", ttbC.timelist[0], TIME_NONE);
        if (dFE2) dlgPress(dFE2.def.buttons[0]);         // Ready
        const dFO2 = await waitForDlg("Place call...");
        if (dFO2) dlgHandleKey(27, 0, false);
        const dFC2 = await waitForDlg("Place call...");
        if (dFC2) dlgHandleKey(27, 0, false);
        const dFM2 = await waitForDlg("Telephone");
        if (dFM2) dlgHandleKey(27, 0, false);
        await pF;

        // G: Clear all, then Remove on the empty list is a no-op (guard)
        const pG = telephone();
        const dGM = await waitForDlg("Telephone");
        if (dGM) dlgHandleKey(99, 0, false);
        const dGC = await waitForDlg("Place call...");
        if (dGC) dlgPress(dGC.def.buttons[0]);
        const dGO = await waitForDlg("Place call...");
        if (dGO) {
          dGO.def.items[1].index = 1;
          dlgPress(dGO.def.buttons[0]);
        }
        const dGE = await waitForDlg("Edit timetable...");
        if (dGE) dlgHandleKey(99, 0, false);             // %c Clear all
        const dGE2 = await waitForDlg("Edit timetable...");
        chk("tel G cleared", ttbC.actlist.length, 0);
        chk("tel G reopen", dGE2 !== null, true);
        if (dGE2) dlgHandleKey(8, 0, false);              // Remove, guarded
        const dGE3 = await waitForDlg("Edit timetable...");
        chk("tel G remove guarded", dGE3 !== null && ttbC.actlist.length, 0);
        if (dGE3) dlgPress(dGE3.def.buttons[0]);         // Ready
        const dGO2 = await waitForDlg("Place call...");
        if (dGO2) dlgHandleKey(27, 0, false);
        const dGC2 = await waitForDlg("Place call...");
        if (dGC2) dlgHandleKey(27, 0, false);
        const dGM2 = await waitForDlg("Telephone");
        if (dGM2) dlgHandleKey(27, 0, false);
        await pG;

        // H (latent): edit_timetable on a NULL timetable -> TypeError at
        // assigntimetablestrings + createtimetable's ttb leaks (kept literal)
        const tcN = createtrain("TNULL", DIR_DN, 100);
        telTrains.push(tcN);
        const ttbLeak0 = ttblist.length;
        let nullErr = null;
        try { await telephone_edit_timetable(tcN); } catch (e) { nullErr = e; }
        chk("tel null deref", nullErr instanceof TypeError, true);
        chk("tel null leak", ttblist.length, ttbLeak0 + 1);
        if (ttblist.length > ttbLeak0) {
          await removetimetable(ttblist[ttblist.length - 1]);
        }
        BUSY(null);                                       // edit left LOAD DIALOG

        // I (latent): Esc on the setline command dialog -> command stays 0
        // -> no dINIT -> dBUTTONS throws KOplStructure
        const ttbS = createtimetable("TSETS");
        telTtbs.push(ttbS);
        let koErr = null;
        const pI = telephone_timetable_setline(ttbS, 0);
        const dI = await waitForDlg("Timetable line...");
        chk("tel I cmd", dI !== null, true);
        if (dI) dlgHandleKey(27, 0, false);              // Esc
        try { await pI; } catch (e) { koErr = e; }
        chk("tel I structure",
            koErr instanceof OplError && koErr.code === KOplStructure, true);

        // J: traincall_wrongway / traincall_red_signal dispatch paths
        await telephone_train_placecall(tc1, "traincall_wrongway");
        const pJ1 = traincall_wrongway(tc1);
        const dJ1 = await waitForDlg("Answer call from TC1...");
        chk("tel J ww", dJ1 !== null, true);
        if (dJ1) dlgHandleKey(13, 0, false);             // OK
        await pJ1;
        chk("tel J ww cancelled", opltelephone.callerlist.length, 0);

        await telephone_train_placecall(tc1, "traincall_red_signal");
        tc1.timered = 0;
        tc1.canpasssignal = 0;
        const pJ2 = traincall_red_signal(tc1);
        const dJ2 = await waitForDlg("Answer call from TC1...");
        chk("tel J rs", dJ2 !== null, true);
        if (dJ2) {
          chk("tel J rs choices", dJ2.def.items[1].choices.length, 4);
          dJ2.def.items[1].index = 4;                    // Pass signal at danger
          dlgPress(dJ2.def.buttons[0]);                  // Answer
        }
        await pJ2;
        chk("tel J rs timered", tc1.timered, 5);
        chk("tel J rs canpass", tc1.canpasssignal, 1);
        chk("tel J rs cancelled", opltelephone.callerlist.length, 0);

        // Cancel keeps the caller -> answer shows it again (2nd dialog)
        await telephone_train_placecall(tc1, "traincall_red_signal");
        tc1.timered = 0;
        tc1.canpasssignal = 0;
        const pJ3 = traincall_red_signal(tc1);
        const dJ3 = await waitForDlg("Answer call from TC1...");
        if (dJ3) dlgHandleKey(27, 0, false);             // Cancel
        await pJ3;
        chk("tel J cancel keeps", opltelephone.callerlist.length, 1);
        chk("tel J cancel timered", tc1.timered, 0);
        const pJ4 = telephone_answer();
        const dJ4 = await waitForDlg("Answer call...");
        chk("tel J answer again", dJ4 !== null &&
            dJ4.def.items[0].choices.join(","), "TC1");
        if (dJ4) dlgHandleKey(27, 0, false);
        await pJ4;
        telephone_train_cancelcall(tc1);
        chk("tel J cleaned", opltelephone.callerlist.length, 0);

        // K: console TELEPHONE command (typeMsg awaits the whole dialog chain)
        const pK = typeMsg("TELEPHONE");
        const dK = await waitForDlg("Telephone");
        chk("tel console", dK !== null, true);
        if (dK) dlgHandleKey(27, 0, false);
        await pK;
        chk("tel console busy", busywin, null);

        // L: userinput pointer-down on the telephone window -> telephone()
        GETEVENTA32(v => evstatus = v, ev);
        const wTel = evNewWords();
        wTel[1] = KEvType.pen;
        wTel[3] = telephone_window;
        wTel[4] = KPointerType.down;
        wTel[8] = 520; wTel[9] = 210;                    // inside 512,200,128,28
        evPush(wTel);
        const pL = userinput();
        const dL = await waitForDlg("Telephone");
        chk("tel pointer", dL !== null, true);
        if (dL) dlgHandleKey(27, 0, false);
        await pL;
        chk("tel pointer busy", busywin, null);
        chk("tel pointer rearmed", evstatus, -46);
      } finally {
        BEEP = origBeep;
        PAUSE = origPause;
        gIPRINT = origIp;
        gPRINTB = origPb;
        if (dlgActive) dlgFinish(0);
        BUSY(null);
        for (const t of telTrains) {
          if (trainlist.indexOf(t) !== -1) removetrain(t);
        }
        for (const tb of telTtbs) {
          if (ttblist.indexOf(tb) !== -1) await removetimetable(tb);
        }
        chk("tel trains clean", trainlist.length, 0);
        chk("tel ttbs clean",
            telTtbs.filter(tb => ttblist.indexOf(tb) !== -1).length, 0);
        chk("tel calls clean",
            opltelephone.callerlist.length + opltelephone.functionlist.length,
            0);
        gUSE(panel_window);
        gIPRINT("");
      }
    }

    // ------------------------------------ Phase 2d: frame loop (framerate,
    // clock, demo1) - see js/framerate.js, js/demo.js, PROC clock in
    // js/trdlsim.js. framerate() measures the real frame gap, so both its
    // clock (SECOND) and its timestamps (framems) are stubbed for the
    // duration and restored afterwards.
    const origSecond = SECOND;
    const origFramems = framems;
    let fakeMs = 0;
    SECOND = () => 42;
    framems = () => fakeMs;
    timerate = 2.0;
    sigsperframe = 1;
    f_lasttime = 0; f_cycles = 0; f_lastms = null; time = 100; flashtimer = 0;
    framerate();                                // first frame: 1/60 s assumed
    chk("fr cold delta", delta, timerate / 60);
    chk("fr cold time", time, 100 + timerate / 60);
    fakeMs = 16;
    framerate();                                // a plain 16 ms frame
    chk("fr frame delta", delta, (16 / 1000) * timerate);
    fakeMs = 1016;
    framerate();                                // 1 s gap = blocking operation
    chk("fr stall delta", delta, (1 / 15) * timerate);
    chk("fr stall not caught up", delta < 1 * timerate, true);
    // sigsperframe feedback (framerate.opp:26-30) - the original's fps
    // throttle, now capped at one update per signal per frame.
    fakeMs = 1032;
    f_lasttime = 0; f_cycles = 25;              // >20 fps -> more sims/frame
    framerate();
    chk("fr sigs up", sigsperframe, 2);
    f_lasttime = 0; f_cycles = 5;               // fewer cycles -> fewer sims
    framerate();
    chk("fr sigs down", sigsperframe, 1);
    sigsperframe = signallist.length;           // cap: never past one/signal
    fakeMs = 1048;
    f_lasttime = 0; f_cycles = 25;
    framerate();
    chk("fr sigs capped", sigsperframe, signallist.length);
    sigsperframe = 1;
    f_lasttime = 0; f_cycles = 0; time = 86400 - 0.005; dayofwk = 7;
    fakeMs = 1064;
    framerate();                                // midnight: Sun -> Mon (1)
    chk("fr day wrap time", time, 0);
    chk("fr day wrap dow", dayofwk, 1);
    time = 86400 - 0.005; dayofwk = 8;          // special day stays special
    f_lasttime = 0; f_cycles = 0;
    fakeMs = 1080;
    framerate();
    chk("fr special dow", dayofwk, 8);
    time = 0; dayofwk = 1;
    flashtimer = 1.9995;                        // 2s blink phase wraps
    f_lasttime = 0; f_cycles = 0;
    fakeMs = 1096;
    framerate();
    chk("fr flash wrap", flashtimer, (1.9995 + (16 / 1000)) - 2);
    SECOND = origSecond;
    framems = origFramems;
    f_lastms = null;                            // next real frame re-measures

    // clock (TRDLsim.opp:590): capture the exact status text.
    const origPrintB = gPRINTB;
    let clockTxt = null;
    gPRINTB = (...a) => { clockTxt = a[0]; return origPrintB(...a); };
    time = 15 * 3600 + 30 * 60 + 45; dayofwk = 3; flashtimer = 1.5;
    clock();
    gPRINTB = origPrintB;
    chk("clock text", clockTxt, "2.0x WE 15:30");
    chk("clock gUSE", gIDENTITY(), panel_window);

    // gPRINTB right-align overflow keeps the string start visible: the box
    // sits far left of a fresh window, so without the clamp nothing at all
    // would be drawn into it (ink = the #040404 default text on the
    // #a1a395 background).
    const clampWin = gCREATE(0, 0, 20, 20, 1);
    gUSE(clampWin);
    gFONT(4);
    gAT(-50, 15);
    gPRINTB("AB", 10, 1, 0);
    ge("printb clamp ink",
      countCol(contexts.get(clampWin).c.getImageData(0, 0, 20, 20), 4, 4, 4), 1);
    gCLOSE(clampWin);
    gUSE(panel_window);

    // gSETWIN keeps the painted content across a resize (user bug
    // 2026-11-19): tmgrdisplaytimetable prints its rows first and sizes the
    // window afterwards, so a fresh buffer blanked the timetable.
    const swWin = gCREATE(0, 0, 20, 20, 1);
    gUSE(swWin);
    gFONT(4);
    gAT(2, 2);
    gPRINT("HELLO");
    gSETWIN(0, 0, 60, 40);
    chk("setwin w", gWIDTH(), 60);
    chk("setwin h", gHEIGHT(), 40);
    ge("setwin keeps ink",
      countCol(contexts.get(swWin).c.getImageData(0, 0, 60, 40), 4, 4, 4), 1);
    gSETWIN(0, 0, 10, 10);                      // shrink clips, never clears
    ge("setwin shrink keeps ink",
      countCol(contexts.get(swWin).c.getImageData(0, 0, 10, 10), 4, 4, 4), 1);
    gCLOSE(swWin);
    gUSE(panel_window);

    // failure (failure.opp): deterministic spawn + expiry via seeded RND.
    // updatefailure calls RND exactly three times: pick test, index, fail
    // time - replay the seed first to predict the results.
    const fdev = createfailuredevice();
    chk("fail chance", fdev.chance_circ_fail, 0.0005);
    chk("fail time cfg", fdev.time_circ_fail, 30);
    chk("fail lists empty", fdev.failedcirclist.length + fdev.failedcirctimelist.length, 0);
    delta = 0.01;
    fdev.chance_circ_fail = 1000;               // RND < 1000*delta: always
    RANDOMIZE(12345);
    RND();                                      // line 40 pick test
    const rIdx = RND();                         // line 44 index
    const rTime = RND();                        // line 55 fail time
    RANDOMIZE(12345);
    updatefailure(fdev);
    const nAll = circuitlist.length + junctionlist.length;
    const expIdx = Math.trunc(rIdx * nAll - 1);
    const expCirc = expIdx < circuitlist.length
      ? circuitlist[expIdx] : junctionlist[expIdx - circuitlist.length];
    chk("fail spawned", fdev.failedcirclist.length, 1);
    chk("fail pick", fdev.failedcirclist[0], expCirc);
    chk("fail failtime", fdev.failedcirctimelist[0], 60 * (rTime + 0.5) * 30);
    chk("fail entered", expCirc.numtrains, 1);
    fdev.chance_circ_fail = 0;                  // no respawn on the expiry tick
    fdev.failedcirctimelist[0] = delta * 0.5;   // due on the next tick
    updatefailure(fdev);
    chk("fail expired", fdev.failedcirclist.length, 0);
    chk("fail times empty", fdev.failedcirctimelist.length, 0);
    chk("fail left", expCirc.numtrains, 0);
    chk("fail state", expCirc.state, STATE_FREE);

    // Framerate independence of the spawn rate (user request 2026-11-25,
    // vibe/todo.md item 5). failure.opp:40 tests `RND < chance*delta`, so a
    // run's spawn count depends only on the TOTAL game time delivered, never
    // on how finely that time is chopped into frames. Same game time at two
    // frame granularities must give the same count. time_circ_fail = 0 makes
    // every failure expire on the next tick, so at most one is ever live and
    // entercircuit/leavecircuit always balance; the wrapper counts real
    // spawns instead of inferring them from list length (a spawn in the same
    // tick as an expiry leaves the length unchanged).
    {
      const frDelta = delta;
      const frEnter = entercircuit;
      let frSpawns = 0;
      entercircuit = (c, t) => { frSpawns += 1; return frEnter(c, t); };
      const frRun = (d, frames) => {
        const f = createfailuredevice();      // real chance 0.0005
        f.time_circ_fail = 0;                 // expire on the next tick
        frSpawns = 0;
        RANDOMIZE(0x5EED);
        delta = d;
        for (let i = 0; i < frames; i++) updatefailure(f);
        f.chance_circ_fail = 0;               // clear the last one, spawn nothing
        delta = 1;
        updatefailure(f);
        return frSpawns;
      };
      const GAME_S = 60000;                   // 0.0005 * 60000 = 30 expected
      let coarse, fine;
      try {
        coarse = frRun(10, GAME_S / 10);      // 6000 fat frames
        fine = frRun(1, GAME_S / 1);          // 60000 thin frames
      } finally {
        entercircuit = frEnter;
        delta = frDelta;
      }
      chk("fail rate coarse", coarse >= 16 && coarse <= 50, true);
      chk("fail rate fine", fine >= 16 && fine <= 50, true);
      chk("fail rate same", Math.abs(coarse - fine) <= 15, true);
    }

    // demo1 (DEMO.OPP) never returns; swap userinput for a frame budget so
    // the harness watches a few iterations (framerate, input, junction,
    // signal and clock passes) and can then leave the loop.
    const demoBudget = new Error("demo1 frame budget");
    const origUserinput = userinput;
    let demoFrames = 0;
    userinput = async () => {
      demoFrames += 1;
      if (demoFrames > 5) throw demoBudget;
      await origUserinput();
    };
    const demoT0 = time;
    const demoDow = dayofwk;
    const demoErr = await demo1().then(() => null, e => e);
    userinput = origUserinput;
    chk("demo1 frames", demoFrames, 6);
    chk("demo1 stopped", demoErr && demoErr.message, demoBudget.message);
    chk("demo1 armed", evstatus, KErrFilePending);
    chk("demo1 panel current", gIDENTITY(), panel_window);
    // tmgrinit (trainmgr2.opp:85-86) ran inside demo1: it is the only code
    // that seeds day/hour from the clock (createtrainmanager leaves 0/0).
    // hour = INT(time/3600)-1, then tmgrloadnexthour bumps it twice - both
    // return early (no generate.ttb on DenHaagHS) but after the bump.
    chk("demo1 tmgrinit day", trainmanager.day, demoDow);
    chk("demo1 tmgrinit hour", trainmanager.hour, Math.trunc(demoT0 / 3600) + 1);

    // ------------------------------------------------------- screen composite
    flushGraphics();
    const scrId = scrEl.getContext("2d").getImageData(0, 0, SCREEN_W, SCREEN_H);
    res.screenNonWhite = nonWhite(scrId);
    ge("screen ink", res.screenNonWhite, 500);
    // nonWhite alone is vacuous on the #040404 canvas - the #a1a395 UI
    // windows composited over the dark screen prove flushGraphics ran.
    ge("screen window bg", countCol(scrId, 161, 163, 149), 500);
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
