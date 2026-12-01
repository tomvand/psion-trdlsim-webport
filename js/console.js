/* ============================================================================
 * TRDLsim webport - js/console.js
 *
 * Translation of CONSOLE.OPP / CONSOLE.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: CONSOLE.OPP, CONSOLE.OPH (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT s_console -> class s_console (temp$(5,255)/tempnum%(5) keep OPL
 * 1-based slots). The global console@ is renamed `oplconsole` (a top-level
 * `console` would shadow the harness/browser console - see AGENTS.md).
 * NAMING: global telephone@ instance is `opltelephone` (PROC telephone in
 * telephone.opp takes the plain name - same clash pattern as console@).
 * `@(interpreter$):(msg)` -> OPL_PROCS[interpreter](msg) (registered below).
 * GEN$(pointer) debug lines (RES/STATE/JSTATE/ASPECT) print String(obj)
 * instead of an EPOC address - no address space in JS; debug-only paths.
 * The P/L temp branches null-check their lookups (903a is Tilburg-only).
 * processmessage is async (QUIT awaits GET); updateconsole awaits it and
 * the @(interpreter) path on Enter (CONSOLE.OPP:56-67).
 * License: MIT (c) tomvand
 * ========================================================================== */

class s_console {
  constructor() {
    this.curmsg = "";
    this.interpreter = "";        // functie om verdere info te verwerken
    this.temp = ["", "", "", "", "", ""];   // temp$(5,255), 1-based
    this.tempnum = [0, 0, 0, 0, 0, 0];      // tempnum%(5), 1-based
  }
}

async function initialiseconsole() {
  // Overlay anchors are the virtual-screen edges (Modern viewport grows
  // SCREEN_W/H, gfx.js setViewportSize; reanchorOverlays mirrors these).
  telephone_window = gCREATE(SCREEN_W - 128, SCREEN_H - 40, 128, 28, 1);
  gBORDER(0);
  gFONT(4);
  gAT(2, 9);
  gSTYLE(1);
  gPRINTB("TELEPHONE", 124, 3, 0);
  gSTYLE(0);
  gAT(2, 17);
  gPRINTB("0 Calls waiting", 124, 3, 0);
  gAT(2, 25);
  gPRINTB("<Place call>", 124, 3, 0);
  opltelephone = new s_telephone();
  opltelephone.callerlist = createlist();
  opltelephone.functionlist = createlist();

  clock_window = gCREATE(SCREEN_W - 82, SCREEN_H - 12, 82, 12, 1);
  gBORDER(0);
  gFONT(4);

  //score window
  score_window = gCREATE(SCREEN_W - 128, SCREEN_H - 12, 46, 12, 1);
  gBORDER(0);
  gFONT(4);
  drawscore(scoredevice);

  console_window = gCREATE(0, SCREEN_H - 4 - CONSOLE_HEIGHT * 8, CONSOLE_WIDTH * 6 + 4, CONSOLE_HEIGHT * 8 + 4, 1);
  gBORDER(0);
  oplconsole = new s_console();
  oplconsole.curmsg = "";
  gAT(0, CONSOLE_HEIGHT * 8 - 6);
  gLINEBY(CONSOLE_WIDTH * 8 + 4, 0);
  gAT(2, CONSOLE_HEIGHT * 8 + 2);
  gFONT(4);
  gPRINT("USR>_");

  console_message_window = gCREATE(2, SCREEN_H - 1 - CONSOLE_HEIGHT * 8, CONSOLE_WIDTH * 6, CONSOLE_HEIGHT * 8 - 9, 1, 1);
  gFONT(4);
}

// reanchorOverlays: reposition the fixed chrome windows to the current
// virtual-screen edges after a Modern viewport resize (gfx.js
// setViewportSize). Position-only gSETWIN keeps the drawn content; the
// formulas mirror initialiseconsole. Runs before initialiseconsole during
// applyPortVariant too - the id guards skip creation that has not happened.
function reanchorOverlays() {
  if (telephone_window) {
    gUSE(telephone_window);
    gSETWIN(SCREEN_W - 128, SCREEN_H - 40);
  }
  if (clock_window) {
    gUSE(clock_window);
    gSETWIN(SCREEN_W - 82, SCREEN_H - 12);
  }
  if (score_window) {
    gUSE(score_window);
    gSETWIN(SCREEN_W - 128, SCREEN_H - 12);
  }
  if (console_window) {
    gUSE(console_window);
    gSETWIN(0, SCREEN_H - 4 - CONSOLE_HEIGHT * 8);
  }
  if (console_message_window) {
    gUSE(console_message_window);
    gSETWIN(2, SCREEN_H - 1 - CONSOLE_HEIGHT * 8);
  }
}

async function updateconsole(key) {
  // Key handling code
  if (key !== 0) {
    gUSE(console_window);
    if (LOC(CONSOLE_KEYS, UPPER$(CHR$(key))) !== 0 && LEN(oplconsole.curmsg) < CONSOLE_WIDTH - 4) {
      oplconsole.curmsg = oplconsole.curmsg + UPPER$(CHR$(key));
    } else if (key === 27) {
      oplconsole.curmsg = "";
    } else if (key === 8 && oplconsole.curmsg !== "") {
      oplconsole.curmsg = LEFT$(oplconsole.curmsg, LEN(oplconsole.curmsg) - 1);
    } else if (key === 13) {
      if (oplconsole.interpreter === "") {
        await processmessage(oplconsole.curmsg);
      } else {
        // Roep externe functie aan
        // @(console@->interpreter$):(console@->curmsg$)
        await OPL_PROCS[oplconsole.interpreter](oplconsole.curmsg);
      }
      gUSE(console_window);
      oplconsole.curmsg = "";
    }
    gAT(2, CONSOLE_HEIGHT * 8 + 2);
    gPRINTB("USR>" + oplconsole.curmsg + "_", CONSOLE_WIDTH * 6);
  }
}

async function processmessage(msg) {
  let string, arg1, arg2, arg3, ptr;
  let pos;
  let circ, sig, j;
  let t, stock, consist;
  if (msg === "") {
    return;
  }
  // Process console message
  if (msg === "QUIT" || msg === "EXIT" || msg === "Q") {
    printmessage("-- simulation ended --");
    printmessage("press any key to close");
    SETBACKLIGHTBEHAVIOR(0);
    await GET();
    STOP();
  } else if (LEFT$(msg, 2) === "J ") {	// TIJDELIJK!!!
    string = RIGHT$(msg, LEN(msg) - 2);
    arg1 = LEFT$(string, LOC(string, " ") - 1);
    string = RIGHT$(string, LEN(string) - LOC(string, " "));
    arg2 = string;
    ptr = getjunctionbyname(arg1);
    if (ptr !== null) {
      setjunctiondir(ptr, LOC("NA", arg2) + 1);
    } else {
      printmessage("Wissel '" + arg1 + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 6) === "ENTER ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 6);
    ptr = getcircuitbyname(string);
    if (ptr !== null) {
      entercircuit(ptr, INT(null));
    } else {
      printmessage("Circuit '" + string + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 6) === "LEAVE ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 6);
    ptr = getcircuitbyname(string);
    if (ptr !== null) {
      leavecircuit(ptr, INT(null));
    } else {
      printmessage("Circuit '" + string + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 4) === "RES ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 4);
    ptr = getcircuitbyname(string);
    if (ptr === null) {
      ptr = getjunctionbyname(LEFT$(string, LEN(string) - 2));
    }
    if (ptr !== null && RIGHT$(string, 1) === "D") {
      //			reservecircuit:(ptr,DIR_DN)
      printmessage(GEN$(ptr, 16) + " '" + string + "' STATE SET RESERVED");
    } else if (ptr !== null && RIGHT$(string, 1) === "U") {
      //			reservecircuit:(ptr,DIR_UP)
      printmessage(GEN$(ptr, 16) + " '" + string + "' STATE SET RESERVED");
    } else {
      printmessage("Bestaat niet");
    }
  } else if (LEFT$(msg, 6) === "STATE ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 6);
    circ = getcircuitbyname(string);
    if (circ !== null) {
      printmessage(GEN$(circ, 16) + " '" + string + "' STATE " + GEN$(circ.state, 10));
    } else {
      printmessage("Circuit '" + string + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 7) === "JSTATE ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 7);
    j = getjunctionbyname(string);
    if (j !== null) {
      printmessage(GEN$(j, 16) + " '" + string + "' STATE " + GEN$(j.state, 10));
    } else {
      printmessage("Junction '" + string + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 7) === "ASPECT ") { // TIJDELIJK
    string = RIGHT$(msg, LEN(msg) - 7);
    sig = getsignalbyname(string);
    if (sig !== null) {
      printmessage(GEN$(sig, 16) + " '" + string + "' ASPECT " + GEN$(sig.aspect, 10) + "/" + NUM$(sig.lastaspect, 3));
    } else {
      printmessage("Sein '" + string + "' bestaat niet!");
    }
  } else if (LEFT$(msg, 2) === "C ") {
    string = RIGHT$(msg, LEN(msg) - 2);
    clearberthbyname(string);
  } else if (LEFT$(msg, 2) === "N ") {
    string = RIGHT$(msg, LEN(msg) - 2);
    if (LOC(string, " ") !== 0) {
      arg1 = LEFT$(string, LOC(string, " ") - 1);
      arg2 = RIGHT$(string, LEN(string) - LEN(arg1) - 1);
      replaceberthbyname(arg1, arg2);
    }
  } else if (LEFT$(msg, 2) === "S ") {
    string = RIGHT$(msg, LEN(msg) - 2);
    if (LOC(string, " ") !== 0) {
      arg1 = LEFT$(string, LOC(string, " ") - 1);
      arg2 = RIGHT$(string, LEN(string) - LEN(arg1) - 1);
      splitberthbyname(arg1, arg2);
    }
  } else if (LEFT$(msg, 2) === "R ") {
    string = RIGHT$(msg, LEN(msg) - 2);
    if (LOC(string, " ") !== 0) {
      arg1 = LEFT$(string, LOC(string, " ") - 1);
      arg2 = RIGHT$(string, LEN(string) - LEN(arg1) - 1);
      replaceberthbyname(arg1, arg2);
    } else {
      arg2 = string;
    }
    reverseberthbyname(arg2);
  } else if (LEFT$(msg, 1) === "I") {
    // interpose berth
    if (msg === "I") {
      string = "";
      pos = 0;
    } else {
      string = RIGHT$(msg, LEN(msg) - 2);
      pos = LOC(string, " ");
    }
    if (LEN(string) === 0) {
      arg1 = "";
      arg2 = "";
      arg3 = "";
    } else if (pos === 0) {
      arg1 = string;
      arg2 = "";
      arg3 = "";
    } else {
      arg1 = LEFT$(string, pos - 1);
      string = RIGHT$(string, LEN(string) - pos);
      pos = LOC(string, " ");
      if (pos === 0) {
        arg2 = string;
        arg3 = "";
      } else {
        arg2 = LEFT$(string, pos - 1);
        arg3 = RIGHT$(string, LEN(string) - pos);
      }
    }
    printmessage("~Interpose [" + arg1 + "][" + arg2 + "][" + arg3 + "]");
    oplconsole.temp[1] = arg1;
    oplconsole.temp[2] = arg2;
    oplconsole.temp[3] = arg3;
    if (arg1 === "") {
      printmessage("Please enter the new train number:");
      oplconsole.interpreter = "interpose_train";
    } else if (arg2 === "") {
      printmessage("Please enter the interpose location:");
      oplconsole.interpreter = "interpose_group";
    } else if (arg3 === "") {
      showberthgroup(arg2);
      printmessage("Please select the interpose signal:");
      oplconsole.interpreter = "interpose_berth";
    } else {
      sig = getsignalbyberthname(arg2, arg3);
      if (sig !== null) {
        setberth(sig, arg1);
      } else {
        printmessage("Signal not found");
      }
    }
  } else if (msg === "P") { // Tijdelijk
    // 903a is a Tilburg circuit; null-guard so DenHaagHS (or any panel
    // without it) does not crash (source would UB on the null circuit).
    circ = getcircuitbyname("903a");
    if (circ !== null) {
      t = createtrain("TEST", DIR_DN, 200);
      placetrain(t, circ, 20);
      ptr = circ.signal[DIR_DN];
      if (ptr !== null) setberth(ptr, t.name);
      printmessage(GEN$(t.circuitaddrlist.length, 3) + ", " + GEN$(t.circuitposlist[0], 6));
    }
  } else if (msg === "L") { // Tijdelijk
    t = gettrainbyname("TEST");
    if (t !== null) changetrainlength(t, 500);
  } else if (msg === "NAME") { // Tijdelijk
    string = "$L2$LA$R2$N$M3,2$$x2,+4$";
    // parsename returns the rewritten string (no flat memory for POKE$);
    // the string's "$M3,2$" should use ";" - LEFT$(txt,-1) throws
    // (latent bug kept, console.opp:241-243).
    string = parsename(string, "na01me");
    printmessage(string);
  } else if (msg === "PING") { // Tijdelijk
    printmessage("/Press enter...");
    oplconsole.interpreter = "ping";
  } else if (msg === "TELEPHONE") { // Tijdelijk
    await telephone();
  } else if (LEFT$(msg, 9) === "SHOWNAME ") {
    string = RIGHT$(msg, LEN(msg) - 9);
    sig = getsignalbyname(string);
    if (sig !== null) {
      showberthname(sig, sig.name);
    }
  } else if (LEFT$(msg, 9) === "HIDENAME ") {
    string = RIGHT$(msg, LEN(msg) - 9);
    sig = getsignalbyname(string);
    if (sig !== null) {
      hideberthname(sig);
    }
  } else if (LEFT$(msg, 10) === "SHOWGROUP ") {
    string = RIGHT$(msg, LEN(msg) - 10);
    showberthgroup(string);
  } else if (LEFT$(msg, 10) === "HIDEGROUP ") {
    string = RIGHT$(msg, LEN(msg) - 10);
    hideberthgroup(string);
  } else if (LEFT$(msg, 8) === "COMPARE ") {
    string = RIGHT$(msg, LEN(msg) - 8);
    arg1 = LEFT$(string, LOC(string, " ") - 1);
    arg2 = RIGHT$(string, LEN(string) - LEN(arg1) - 1);
    printmessage("/Compare " + arg1 + " to " + arg2);
    if (tmgrcomparename(arg1, arg2)) {
      printmessage("/Match!");
    } else {
      printmessage("/No match");
    }
  } else if (LEFT$(msg, 4) === "TTB ") {
    string = RIGHT$(msg, LEN(msg) - 4);
    ptr = gettimetablebyname(string);
    if (ptr !== null) {
      showtimetable(ptr);
    } else {
      printmessage("Not found.");
    }
  } else if (LEFT$(msg, 4) === "DAY ") {
    string = RIGHT$(msg, LEN(msg) - 4);
    string = tmgrtimetabledaystring(string);
    printmessage(string);
  } else if (LEFT$(msg, 6) === "STOCK ") {
    string = RIGHT$(msg, LEN(msg) - 6);
    stock = getstockbyname(string);
    if (stock === null) {
      printmessage("Unknown stock: " + string);
    } else {
      printmessage("Length: " + FIX$(stock.length, 2, 7));
    }
  } else if (msg === "CONSIST") {
    consist = createconsist();
    stock = getstockbyname("VIRMIV");
    addstocktoconsist(consist, stock, 1);
    stock = getstockbyname("VIRMVI");
    addstocktoconsist(consist, stock, 1);
    printmessage("Length: " + FIX$(consist.length, 2, 7));
  } else {
    if (LOC(msg, " ") === 0) {
      // display timetable (trainmgr2.opp; async - PAUSE waits for a key)
      await tmgrdisplaytimetable(msg);
    } else {
      // set route
      setroute(msg);
    }
  }
}

function printmessage(msg) {
  // place message in console
  gUSE(console_message_window);
  gSCROLL(0, -8);
  gAT(0, gHEIGHT() - 1);

  // Toon tekst
  if (LEFT$(msg, 1) === "~") {
    // Zwakke boodschap
    gCOLOR(...PAL.weak);                   // "~" weak message (variant palette)
    gPRINT(RIGHT$(msg, LEN(msg) - 1));
    gCOLOR(...PAL.black);                  // reset ink (variant palette)
  } else if (LEFT$(msg, 1) === "#") {
    PRINT(CHR$(7));
    gPRINT(RIGHT$(msg, LEN(msg) - 1));
  } else if (LEFT$(msg, 1) === "/") {
    gSTYLE(32);
    gPRINT(RIGHT$(msg, LEN(msg) - 1));
    gSTYLE(0);
  } else if (LEFT$(msg, 1) === "!") {
    PRINT(CHR$(7) + CHR$(7) + CHR$(7));
    gSTYLE(1);
    gPRINT(RIGHT$(msg, LEN(msg) - 1));
    gSTYLE(0);
  } else {
    // Standaard boodschap
    gPRINT(msg);
  }

  gUPDATE();
}

function ping(msg) {
  printmessage("!PONG!");
  oplconsole.interpreter = "";
}

function interpose_train(msg) {
  if (msg === "") {
    printmessage("Interpose cancelled");
    oplconsole.interpreter = "";
  } else {
    oplconsole.temp[1] = msg;
    oplconsole.interpreter = "interpose_group";
    printmessage("Please enter the interpose location:");
  }
}

function interpose_group(msg) {
  if (msg === "") {
    printmessage("Interpose cancelled");
    oplconsole.interpreter = "";
  } else {
    oplconsole.temp[2] = msg;
    oplconsole.interpreter = "interpose_berth";
    printmessage("Please select the interpose signal:");
    showberthgroup(msg);
  }
}

function interpose_berth(msg) {
  let s;
  hideberthgroup(oplconsole.temp[2]);
  if (msg === "") {
    printmessage("Interpose cancelled");
  }
  oplconsole.interpreter = "";
  s = getsignalbyberthname(oplconsole.temp[2], msg);
  if (s !== null) {
    setberth(s, oplconsole.temp[1]);
  } else {
    printmessage("Signal not found");
  }
}

// `@(console@->interpreter$):(msg)` target table (opl.js OPL_PROCS).
OPL_PROCS["ping"] = ping;
OPL_PROCS["interpose_train"] = interpose_train;
OPL_PROCS["interpose_group"] = interpose_group;
OPL_PROCS["interpose_berth"] = interpose_berth;
