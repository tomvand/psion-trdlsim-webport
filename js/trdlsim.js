/* ============================================================================
 * TRDLsim webport - js/trdlsim.js
 *
 * Translation of TRDLsim.opp (#DEFINE constants, GLOBAL declarations, PROC
 * TRDLsim, oppositedir, linkallobjects, userinput). Written by AI via
 * opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: TRDLsim.opp (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * All #DEFINEs become const, all GLOBALs become let (zero-init like OPL
 * ALLOC/GLOBAL). console@ -> oplconsole, telephone@ instance -> opltelephone
 * (see console.js/telephone.js headers). viewpresets%(20) -> Array(21)
 * (1-based slots, VIEW writes num*2+1/num*2+2). ev&(16) -> evNewWords()
 * (1-based words, events.js). TRUE=-1/FALSE=0 (parser stores 1 for
 * dirchange%/pair_asym%; the dirchange link checks now compare =1 per the
 * DIRCHANGE fix - the pair_asym%=TRUE link check (TRDLsim.opp:351) still
 * never fires, latent bug kept). SETBACKLIGHTBEHAVIOR/SETAUTOSWITCHOFFBEHAVIOR are EPOC no-ops
 * here (defined below, called like the source). createtrainmanager is
 * called from PROC TRDLsim (trainmgr2.opp); demo1 (DEMO.OPP) is ported
 * but armed by startuserinput after TRDLsim returns, because the harness
 * awaits TRDLsim itself.
 * linkallobjects is async (errors -> await GET).
 * License: MIT (c) tomvand
 * ========================================================================== */

// --- #DEFINE constants (TRDLsim.opp:1-121) ---
const TRUE = -1;
const FALSE = 0;

const TYPE_NONE = 0;
const TYPE_CIRCUIT = 1;
const TYPE_JUNCTION = 2;
const TYPE_SIGNAL = 3;

const STATE_FREE = 0;
const STATE_RESERVED = 1;
const STATE_BLOCKED = 2;

const DIR_UP = 1;
const DIR_DN = 2;
const DIR_NONE = 0;
const DIR_BOTH = -1;

const JN_DIR_BASE = 1;
const JN_DIR_NOR = 2;
const JN_DIR_ALT = 3;

const SIG_TYPE_MAN = 0;
const SIG_TYPE_AUTO = 1;
const SIG_TYPE_BUFFER = 2;
const SIG_TYPE_PORTAL = 3;
const SIG_TYPE_UNPROTECTED = 4;

const SIG_MODE_NOR = 0;
const SIG_MODE_AUTO = 1;
const SIG_MODE_SHUNT = 2;

const SIG_STATE_OFF = 0;
const SIG_STATE_ACTIVE = 1;
const SIG_STATE_CANCEL = 2;

const ACTY_PASS = 0;
const ACTY_STOP = 1;
const ACTY_REVERSE = 2;
const ACTY_REVERSE_WAIT = 3;
const ACTY_ARRIVE = 4;
const ACTY_DEPART = 5;
const ACTY_SPLIT = 6;
const ACTY_SPLIT_WAIT = 7;
const ACTY_CHANGE = 8;
const ACTY_LEAVE = 9;
const ACTY_JOIN = 10;
const ACTY_JOIN_WAIT = 11;
const ACTY_JOIN_PASSIVE = 12;    // Om twijfel te voorkomen wie wie koppelt...
const ACTY_WAIT_FOR_INSTRUCTIONS = 13;
const ACTY_SETROUTE = 14;

const TIME_MIN_WAIT = 30;        // Seconds
const TIME_DEPART = 30;         // Seconds
const TIME_NONE = -1;
const TIME_REVERSE = 120;       // Seconds
const TIME_SPLIT = 120;         // Seconds
const TIME_JOIN = 120;          // Seconds
const TIME_CHANGE = 30;         // Seconds
const TIME_TTB_REMAIN = 180;    // Seconds
const TIME_SIG_CANCEL = 120;    // Seconds
const TIME_SIG_CANCEL_SHUNT = 30; // Seconds

const SIG_ASPECT_UNDEFINED = -1;
const SIG_ASPECT_RED = 0;
const SIG_ASPECT_YELLOW = 1;
const SIG_ASPECT_GREEN = 2;
const SIG_ASPECT_SHUNT = 3;

const SPEED_CAUTION = 40;

const NUM_TRAINS_PRELOAD = 5;

const MODE_STRING = "NCRA";

const CANLOCK_YES = 2;
const CANLOCK_SHUNT = 1;
const CANLOCK_NO = 0;

const BMP_ELEMENT_PATH = "D:\\programmas\\TRDLsim\\res\\element.mbm";
const BMP_JUNCTION_PATH = "D:\\programmas\\TRDLsim\\res\\junction.mbm";
const BMP_TEXT4x8_PATH = "D:\\programmas\\TRDLsim\\res\\text4x8.mbm";
const BMP_SYMBOL_PATH = "D:\\programmas\\TRDLsim\\res\\symbol.mbm";
const BMP_SIGNAL_PATH = "D:\\programmas\\TRDLsim\\res\\signal.mbm";
const TILE_WIDTH = 4;
const TILE_HEIGHT = 8;

const SCREEN_WIDTH = 160;        // Chars
const SCREEN_HEIGHT = 30;        // Chars

const DELAY_DISP_THRESHOLD = 3;
const EARLY_DISP_THRESHOLD = 2;

const CONSOLE_WIDTH = 40;        // chars
const CONSOLE_HEIGHT = 6;        // chars

const TTB_HEIGHT = 20;
const TTB_COLUMNWIDTH = 40;

const CONSOLE_KEYS = "1234567890QWERTYUIOPASDFGHJKLZXCVBNM ._#";

const TEXT_ALIGN_LEFT = 1;
const TEXT_ALIGN_CENTER = 2;
const TEXT_ALIGN_RIGHT = 3;

const TEXT_STYLE_NORMAL = 0;
const TEXT_STYLE_INVERTED = 1;

const ERR_OK = 0;
const ERR_UNKNOWN = -1;
const ERR_UNKNOWNCIRCUIT = -2;
const ERR_UNKNOWNJUNCTION = -3;
const ERR_UNKNOWNSIGNAL = -4;
const ERR_ALREADYAUTO = -5;
const ERR_INVALID = -6;
const SIMERR_NOTAVAILABLE = 1;
const SIMERR_JUNCTIONDIRLOCKED = 2;
const SIMERR_CIRCUITLOCKED = 3;
const SIMERR_ALREADYACTIVE = 4;

// --- GLOBALs (TRDLsim.opp:139-174), zero-init like OPL ---
// f_lastms: timestamp of the previous framerate() call (null = none yet) -
// js/framerate.js measures the frame gap instead of averaging f_cycles.
let f_lasttime = 0, f_cycles = 0, delta = 0, f_lastms = null;
let sigsperframe = 0;
let circuitlist = null, junctionlist = null, activejnlist = null;
let trainlist = null, cur_train = 0;
let signallist = null, cur_sig = 0, alarm_nr = 0;
let berthlist = null;
let ttblist = null;
let dirlocklist = null;
let stocklist = null;
let bmp_element = 0, bmp_junction = 0, bmp_text4x8 = 0;
let bmp_symbol = 0, bmp_signal = 0;
let viewx = 0, viewy = 0;
let viewpresets = new Array(21).fill(0);   // viewpresets%(20), 1-based
let panel_window = 0;
let console_window = 0, oplconsole = null;
let console_message_window = 0;
let clock_window = 0, telephone_window = 0;
let score_window = 0;
let opltelephone = null;          // s_telephone instance (global telephone@)
let fRoute = "", PanelDir = "";
let time = 0, timerate = 0, flashtimer = 0;
let dayofwk = 0;
let evstatus = 0, ev = null;      // ev = evNewWords() in TRDLsim
let pointerx = 0, pointery = 0;
let failuredevice = null;
let scoredevice = null;
let ttDir = "";
let trainmanager = null;

// EPOC backlight/power-management behaviours: no-ops on the web (the
// source calls these in TRDLsim and QUIT; nothing to drive here).
function SETBACKLIGHTBEHAVIOR(v) {}
function SETAUTOSWITCHOFFBEHAVIOR(v) {}

function oppositedir(dir) {
  if (dir === DIR_UP) {
    return DIR_DN;
  } else {
    return DIR_UP;
  }
}

async function linkallobjects() {
  let c = null, c2 = null;
  let jn = null, jn2 = null;
  let s = null;
  let dl = null;
  let dir;
  let i, num;
  let j, num2;
  let errors;

  errors = 0;

  // Link junctions to junctions and circuits
  PRINT("Linking junctions...");
  num = junctionlist.length;
  i = 0;
  while (i < num) {
    jn = junctionlist[i];
    // Base, nor, alt
    j = 1;
    while (j <= 3) {
      if (jn.connect_name[j] !== "" && jn.connect[j] === null) {
        // Connect to junction or circuit
        jn2 = getjunctionbyname(jn.connect_name[j]);
        if (jn2 !== null) {
          // Connect to junction
          jn.connect[j] = jn2;
          if (j === JN_DIR_BASE) {
            dir = oppositedir(jn.basedir);
          } else {
            dir = jn.basedir;
          }
          if (dir === jn2.basedir) {
            dir = JN_DIR_BASE;
          } else if (jn2.connect_name[JN_DIR_NOR] === jn.name) {
            dir = JN_DIR_NOR;
          } else {
            dir = JN_DIR_ALT;
          }
          if (jn2.connect_name[dir] === jn.name) {
            jn2.connect[dir] = jn;
          } else {
            PRINT("Connection conflict: " + jn.name + " <-> " + jn2.name);
            errors += 1;
          }
          j += 1;
          continue;
        }
        c2 = getcircuitbyname(jn.connect_name[j]);
        if (c2 !== null) {
          // Connect to circuit c2
          jn.connect[j] = c2;
          if (j === JN_DIR_BASE) {
            dir = oppositedir(jn.basedir);
          } else {
            dir = jn.basedir;
          }
          if (c2.connect_name[dir] === jn.name) {
            c2.connect[dir] = jn;
          } else {
            // RANDDIRCHANGE: de formule faalt - alleen bij een
            // DIRCHANGE-circuit mag de naam in de tegengestelde slot staan
            // (gespiegelde rand, zie edgeismirror).
            dir = oppositedir(dir);
            if (c2.dirchange === 1 && c2.connect_name[dir] === jn.name) {
              c2.connect[dir] = jn;
            } else {
              PRINT("Connection conflict: " + jn.name + " <-> " + c2.name);
              errors += 1;
            }
          }
          j += 1;
          continue;
        }
        PRINT(jn.connect_name[j] + " not found!");
        errors += 1;
      }
      j += 1;
    }
    // Connect pair
    if (jn.pair_name !== "" && jn.pair === null) {
      jn2 = getjunctionbyname(jn.pair_name);
      if (jn2 !== null) {
        jn.pair = jn2;
        if (jn2.pair_name === jn.name) {
          jn2.pair = jn;
          if (jn.pair_asym === TRUE) {
            jn2.dir = JN_DIR_ALT;
            jn2.tgt_dir = JN_DIR_ALT;
          }
        } else {
          PRINT("Pair conflict: " + jn.name + " <-> " + jn2.name);
          errors += 1;
        }
      } else {
        PRINT(jn.pair_name + " not found!");
        errors += 1;
      }
    }
    // Connect singleslip
    if (jn.slip_name !== "" && jn.slip === null) {
      jn2 = getjunctionbyname(jn.slip_name);
      if (jn2 !== null) {
        jn.slip = jn2;
        jn2.slip_alt = jn;
      } else {
        PRINT(jn.slip_name + " not found!");
        errors += 1;
      }
    }

    drawjunction(jn, 0);
    i += 1;
  }


  // Link circuits to circuits
  PRINT("Linking circuits...");
  num = circuitlist.length;
  i = 0;
  while (i < num) {
    c = circuitlist[i];
    j = 1;
    while (j <= 2) {
      if (c.connect_name[j] !== "" && c.connect[j] === null) {
        c2 = getcircuitbyname(c.connect_name[j]);
        if (c2 !== null) {
          c.connect[j] = c2;
          dir = oppositedir(j);
          if (c2.connect_name[dir] === c.name) {
            c2.connect[dir] = c;
          } else {
            // RANDDIRCHANGE: geen tegenoverliggende naam - de rand is
            // gespiegeld (beide kanten gebruiken hetzelfde slot, zie
            // edgeismirror). Alleen toegestaan als een van beide circuits
            // DIRCHANGE draagt.
            if ((c.dirchange === 1 || c2.dirchange === 1) &&
                c2.connect_name[j] === c.name) {
              c2.connect[j] = c;
            } else {
              PRINT("Connection conflict: " + c.name + " <-> " + c2.name);
              errors += 1;
            }
          }
        } else {
          PRINT(c.connect_name[j] + " not found!");
          errors += 1;
        }
      }
      j += 1;
    }
    // Connect dirlock
    if (c.dirlock_name !== "" && c.dirlock === null) {
      dl = getdirlockbyname(c.dirlock_name);
      if (dl === null) {
        dl = createdirlock(c.dirlock_name);
      }
      c.dirlock = dl;
      dl.locklist = addptrlist(dl.locklist, c);
    }

    circuitupdateelements(c);
    i += 1;
  }


  // Linking signals
  PRINT("Linking signals...");
  num = signallist.length;
  i = 0;
  while (i < num) {
    s = signallist[i];
    dir = s.dir;
    c = getcircuitbyname(s.link_name);
    if (c !== null) {
      if (c.signal[dir] === null) {
        c.signal[dir] = s;
        s.link = c;
      } else {
        PRINT("Signal conflict: " + s.name + " <-> " + c.name);
        errors += 1;
      }
    } else {
      PRINT(s.link_name + " not found!");
      errors += 1;
    }
    i += 1;
  }
  i = 0;
  while (i < num) {
    s = signallist[i];
    updatesignal(s);
    i += 1;
  }


  BUSY(null);

  if (errors > 0) {
    PRINT("There were errors.");
    PRINT("Press any key to continue...");
    // Panel is still gVISIBLE(false) here (openpanel flips it after we
    // return) and PRINT has no on-screen window yet - show the prompt
    // in the info box so the GET() wait is not a blank screen.
    gIPRINT("There were errors - press any key", 3);
    await GET();
    gIPRINT("");
  }
}

async function TRDLsim() {
  gUPDATE(false);

  RANDOMIZE(SECOND());

  sigsperframe = 1;
  alarm_nr = 900001;

  circuitlist = createlist();
  junctionlist = createlist();
  activejnlist = createlist();
  signallist = createlist();
  berthlist = createlist();
  trainlist = createlist();
  ttblist = createlist();
  dirlocklist = createlist();
  stocklist = createlist();
  // bitmap loads moved to applyPortVariant (faithful/modern switch, user
  // 2026-11-28): the panel chooser picks the variant after dialog 1, so
  // the MBM PNGs load there in either the modern or the "_f" flavour.

  failuredevice = createfailuredevice();        // failure.opp
  scoredevice = createscore();

  trainmanager = createtrainmanager();    // trainmgr2.opp

  timerate = 2.0;
  time = 16 * 3600.0 + 54 * 60.0;
  dayofwk = 1; // 1 monday, 2 tuesday ... 7 sunday, 8 special

  panel_window = gCREATE(0, 0, 640, 240, 1, 1);
  // game canvas bg = PAL.rasterBg (modern default #040404, faithful
  // white - user 2026-11-28): the color rasters blend into the dark
  // bg, the grayscale ones into white. bgcolor too: the SIZE resize in
  // openpanel grows the canvas and re-fills the new area from bgcolor;
  // applyPortVariant re-fills both with the chosen variant's color.
  gCOLORBACKGROUND(...PAL.rasterBg);
  gCOLOR(...PAL.rasterBg);
  gAT(0, 0);
  gFILL(SCREEN_W, SCREEN_H);
  await openpanel();
  viewx = 0;
  viewy = 0;
  // TRDLsim.opp:212-214 opens the panel with view (0,0) and no snap;
  // Faithful keeps that verbatim, but Modern's short panels would start
  // top-aligned and jump on the first drag - so nudge the view through
  // scrollpanel right after init (user 2026-12-01). Berths do not exist
  // yet (created on demand in showberth/showberthname), so only the
  // panel window moves.
  if (dynamicViewport) {
    scrollpanel(0, 0);
  }

  await initialiseconsole();

  await initialisepanel();      // init.ttb -> setroute (routeserver.opp)

  SETBACKLIGHTBEHAVIOR(1);
  SETAUTOSWITCHOFFBEHAVIOR(0);

  // demo1:  - DEMO.OPP is ported (js/demo.js) but started by
  // startuserinput() after TRDLsim() returns: the harness awaits TRDLsim
  // itself, while OPL falls straight into the never-returning demo1 loop.
}

// applyPortVariant(idx): faithful/modern runtime switch (user spec
// 2026-11-28, vibe/todo.md). The panel chooser (openpanel, parser.js)
// calls this once after its dialog closes: idx 1 = Modern (default),
// 2 = Faithful. Swaps the PAL palette (dialog chrome follows it - the
// renderer in dlgview.js reads PAL), reloads the five game bitmaps from
// the matching asset flavour, refills the panel canvas with the variant's
// bg, and marks the body class (modern/faithful - the page chrome itself is
// faithful-themed in EVERY state now - tomvand 2026-11-28, build.py
// CSS; the class also drives the Modern no-scroll layout, assets/
// index.html). Everything before the choice (title, the chooser dialog
// itself) stays modern; no switching during play - later dialogs just
// read PAL. Modern additionally makes the #screen canvas element
// leading (user 2026-12-01): body.modern lays it out full-window and
// the viewport follows its CSS box (gfx.js setViewportSize); Faithful
// keeps the fixed 640x240 + scrolling page.
function applyPortVariant(idx) {
  const faithful = idx === 2;
  setPortVariant(faithful ? "faithful" : "modern");
  // gLOADBIT resolves the MBM device paths to their basenames; the
  // faithful set lives under "<base>_f" keys (build.py PNG_ASSETS).
  const load = (base, path) => gLOADBIT(faithful ? base + "_f" : path, 0);
  bmp_element = load("element", BMP_ELEMENT_PATH);
  bmp_junction = load("junction", BMP_JUNCTION_PATH);
  bmp_text4x8 = load("text4x8", BMP_TEXT4x8_PATH);
  bmp_symbol = load("symbol", BMP_SYMBOL_PATH);
  bmp_signal = load("signal", BMP_SIGNAL_PATH);
  // class first: the Modern layout must be applied before the canvas
  // box is measured (forced reflow by getBoundingClientRect).
  if (typeof document !== "undefined" && document.body) {
    document.body.className = faithful ? "faithful" : "modern";
  }
  if (faithful) {
    dynamicViewport = false;
  } else {
    dynamicViewport = true;
    attachViewportObserver();
    syncViewportToCanvas();
  }
  gUSE(panel_window);
  gCOLORBACKGROUND(...PAL.rasterBg);
  gCOLOR(...PAL.rasterBg);
  gAT(0, 0);
  gFILL(gWIDTH(), gHEIGHT());
}

// PROC clock (TRDLsim.opp:590-627): repaint the status window - timerate,
// day name and the blinking HH:MM. Leaves panel_window current again.
function clock() {
  let sec, hr, min, txt;
  sec = INT(time);
  hr = INT(sec / 3600);
  sec -= 3600 * hr;
  min = INT(sec / 60);
  sec -= 60 * min;

  txt = FIX$(timerate, 1, 3) + "x ";

  if (dayofwk < 8) {
    // DIVERGENCE: the real game used the Dutch locale's 2-letter day
    // abbreviations (MA DI WO DO VR ZA ZO) in a 3-char field; DAYNAME$ is
    // English 3-letter (Mon..Sun), so take the first 2 letters + space to
    // keep the fixed 3-char width.
    txt += UPPER$(LEFT$(DAYNAME$(dayofwk), 2)) + " ";
  } else {
    txt += "   ";
  }

  if (hr < 10) {
    txt += "0" + GEN$(hr, 1);
  } else {
    txt += GEN$(hr, 2);
  }
  if (flashtimer > 1.0) {
    txt += ":";
  } else {
    txt += " ";
  }
  if (min < 10) {
    txt += "0" + GEN$(min, 1);
  } else {
    txt += "" + GEN$(min, 2);
  }

  gUSE(clock_window);
  gAT(gWIDTH() - 80, gHEIGHT() - 3);
  gFONT(4);
  gPRINTB(txt, 78, 1, 1);
  gUSE(panel_window);
}

// PROC userinput (TRDLsim.opp:629-668): consume at most one queued event
// per call; demo1's frame loop (js/demo.js) re-invokes it. The
// pause branch waits for the next Ctrl-P like `DO UNTIL GET=16`.
async function userinput() {
  await IOYIELD();
  if (evstatus !== -46) {
    // Gebruik input
    if ((ev[1] & 0x400) === 0) {
      // Keypress
      if (ev[1] === 16) {
        // CTRL-P: Pause
        BUSY("Paused");
        while ((await GET()) !== 16) {
          // DO UNTIL GET=16
        }
        BUSY(null);
      } else if (ev[4] === 32) {
        // Fn-#; Goto view
        if (ev[3] - 48 >= 0 && ev[3] - 48 <= 9) {
          gotoview(ev[3] - 48);
        }
      } else {
        await updateconsole(ev[1]);
      }
    } else if (ev[1] === 0x408 && ev[3] === panel_window) {
      // Pointer
      if (ev[4] === 0) {
        // Pointer down
        pointerx = ev[6];
        pointery = ev[7];
      } else if (ev[4] === 6) {
        // Pointer drag
        scrollpanel(pointerx - ev[6], pointery - ev[7]);
      }
    } else if (ev[1] === 0x408 && ev[3] === telephone_window && ev[4] === 0) {
      // Pointer down in telephone window
      await telephone();
    }

    await IOWAITSTAT();
    GETEVENTA32(v => evstatus = v, ev);
  }
}

// Browser-side input pump: starts demo1 (js/demo.js) - the web counterpart
// of OPL falling into demo1 after PROC TRDLsim. demo1 arms GETEVENTA32
// before its loop (a zero-init evstatus would otherwise look like "event
// ready"). The wheel listener is a web extension (the Psion has no wheel):
// deltaY down scrolls the view right, 32 px per notch (8 text columns);
// scrollpanel clamps and the next IOYIELD paints it.
async function startuserinput() {
  const scr = (typeof document !== "undefined" && document.getElementById)
    ? document.getElementById("screen") : null;
  if (scr && typeof scr.addEventListener === "function") {
    scr.addEventListener("wheel", e => {
      e.preventDefault();
      const d = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (d === 0) return;
      scrollpanel((d > 0 ? 1 : -1) * 32, 0);
    }, { passive: false });
  }
  try {
    await demo1();
  } catch (e) {
    // Not in the source: an error escaping demo1 used to stop the frame loop
    // with nothing on screen (user bug 2026-11-19, "froze without message").
    // Keep the devtools copy and put it on screen, so the next occurrence can
    // be reported verbatim instead of guessed at.
    console.error("input pump stopped:", e);
    try {
      printmessage("!FRAME ERROR: " + ((e && e.message) || e));
    } catch (e2) {
      console.error("error reporting failed:", e2);
    }
  }
}

// ev array needs the 16 OPL slots (1-based) before any event use
// (TRDLsim sets ev&() via GLOBAL zero-init; events use indices 1..9).
ev = evNewWords();
