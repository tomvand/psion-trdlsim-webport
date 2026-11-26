/* ============================================================================
 * TRDLsim webport - js/runtime/opl.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * OPL language semantics (non-graphics, non-event, non-file builtins).
 * Every behaviour is pinned from OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - the
 *   EPOC32-faithful reimplementation, behaviour translated not copied;
 *   where OpoLua itself looks wrong for this game the divergence is
 *   called out inline.
 *
 * Translator contract (Phase 2, module by module):
 *   - OPL suffixes are dropped: key% -> key, txt$ -> txt, obj& -> obj.
 *   - OPL arrays are 1-BASED (GETEVENTA32's addr = &ev&(1), verified against
 *     OpoLua examples/Tests/getevent32.txt); JS arrays keep the OPL index
 *     literal in slot i (slot 0 unused) so ev&(1) -> ev[1], a%(3) -> a[3].
 *   - AND/OR on integer types are BITWISE (OpoLua ops.lua AndInt = `left &
 *     right`); on float types they are logical. Both operands always
 *     evaluate (no short circuit) - JS && may NOT be used where a float
 *     side effect/error could be skipped.
 *   - Equality `=` in expressions -> `===`, assignment -> `=` (same
 *     disambiguation OPL itself performs).
 *   - 0-arg functions usable parenless in OPL (GET, KEY, SECOND, ERR ...)
 *     are JS functions: the translator emits GET(), SECOND(), oplErr ...
 *   - Blocking/async builtins (GET, PAUSE, IOYIELD, IOWAITSTAT, BEEP,
 *     DIALOG in the dialogs phase) are async JS functions; every OPL proc
 *     is translated to an async function and every call site awaited, so
 *     the runtime can pump frames while the OPL program is blocked.
 *   - STOP -> throw new OplStop(); the program entry catches it.
 *   - PRINT/PRINT #... write to the device console: no-op on the web.
 *   - `@(proc$):(args)` resolves through OPL_PROCS (registered by the
 *     translator when it emits each PROC).
 *   - ONERR regions: `ONERR label` opens a try region, `ONERR OFF` closes
 *     it (translator); OplError is the only catchable class - ERR is set
 *     and the region jumps to its label via oplOnerr.
 * License: MIT (c) tomvand
 * ========================================================================== */

// ----------------------------------------------------------------------------
// Error codes (OpoLua const.lua / init.lua). Used by ERR/ERR$, IOOPEN/IOREAD
// returns and OplError throws.
// ----------------------------------------------------------------------------
const KErrNone = 0;
const KErrGenFail = -1;
const KErrInvalidArgs = -2;
const KErrNotSupported = -4;
const KErrDivideByZero = -8;
const KErrNoMemory = -10;
const KErrExists = -32;
const KErrNotExists = -33;
const KErrWrite = -34;
const KErrRead = -35;
const KErrEof = -36;
const KErrRecord = -43;
const KErrReadOnly = -44;
const KErrFilePending = -46;
const KErrIOCancelled = -48;
const KErrSyntax = -77;
const KErrIllegal = -96;
const KErrNumArg = -97;
const KErrUndef = -98;
const KErrNotReady = -62;
const KStopErr = -999;              // OpoLua made this one up (init.lua)
const KOplStructure = -85;          // const.lua structure fault (dBUTTONS/DIALOG state)

// ERR$(code) text = the error NAME, OpoLua style (fns.ErrStr pushes
// Errors[err]); the only game use is `PRINT ERR$(ERR)` (device console, not
// visible), so names rather than prose messages are the faithful output.
const ERR_NAMES = (() => {
  const n = {
    [KErrNone]: "KErrNone", [KErrGenFail]: "KErrGenFail",
    [KErrInvalidArgs]: "KErrInvalidArgs", [KErrNotSupported]: "KErrNotSupported",
    [KErrDivideByZero]: "KErrDivideByZero", [KErrNoMemory]: "KErrNoMemory",
    [KErrExists]: "KErrExists", [KErrNotExists]: "KErrNotExists",
    [KErrWrite]: "KErrWrite", [KErrRead]: "KErrRead", [KErrEof]: "KErrEof",
    [KErrRecord]: "KErrRecord", [KErrReadOnly]: "KErrReadOnly",
    [KErrFilePending]: "KErrFilePending", [KErrIOCancelled]: "KErrIOCancelled",
    [KErrSyntax]: "KErrSyntax", [KErrIllegal]: "KErrIllegal",
    [KErrNumArg]: "KErrNumArg", [KErrUndef]: "KErrUndef",
    [KErrNotReady]: "KErrNotReady", [KStopErr]: "KStopErr",
    [-3]: "KErrOs", [-5]: "KErrUnderflow", [-6]: "KErrOverflow",
    [-7]: "KErrOutOfRange", [-9]: "KErrInUse", [-14]: "KErrAlreadyOpen",
    [-15]: "KErrNotOpen", [-37]: "KErrFull", [-38]: "KErrName",
    [-39]: "KErrAccess", [-40]: "KErrLocked", [-42]: "KErrDir",
    [-45]: "KErrInvalidIO", [-47]: "KErrVolume", [-85]: "KOplStructure",
    [-97]: "KErrNumArg",
  };
  return n;
})();

// OPL catchable error. Everything the ONERR machinery may catch carries a
// numeric OPL code; genuine JS failures (type errors, our own bugs) are NOT
// wrapped and must propagate.
class OplError extends Error {
  constructor(code) { super(ERR_NAMES[code] || ("OPL error " + code)); this.code = code; }
}

// STOP: terminates the program, not an ONERR-catchable error.
class OplStop extends Error {}

// ERR state: set by the ONERR catch path, read by the ERR() builtin and
// `ERR$` argument (translator: OPL `ERR` -> `oplErr`).
let oplErr = 0;
let oplOnerr = null;   // translated `ONERR label` installs a jump function here

function ERR$(code) {
  return ERR_NAMES[code] !== undefined ? ERR_NAMES[code] : ("Unknown error " + code);
}

// ERRX$: extended error text (OpoLua fns.ErrxStr). The only game use is
// PARSER.OPP's `PRINT ERRX$` in parseerr - the error name (or "" when the
// code is unknown/none) is sufficient there; no richer detail is modelled.
function ERRX$() {
  return ERR_NAMES[oplErr] !== undefined ? ERR_NAMES[oplErr] : "";
}

// Translator helper: emitted inside every ONERR-protected try/catch.
// Returns true when the error was consumed (and the label jump performed).
function onerrCatch(e) {
  if (e instanceof OplError) {
    oplErr = e.code;
    if (oplOnerr) { const jump = oplOnerr; oplOnerr = null; jump(); return true; }
  }
  return false;
}

// ----------------------------------------------------------------------------
// Strings (OpoLua fns.lua; arg assert codes match, e.g. LEFT$ of a negative
// count raises KErrInvalidArgs)
// ----------------------------------------------------------------------------
function LEN(s) { return s.length; }

function CHR$(n) { return String.fromCharCode(n & 0xFF); }        // ChrStr: n & 0xFF
function ASC(s) { return s.length === 0 ? 0 : s.charCodeAt(0); }  // fns.Asc: "" -> 0

function LEFT$(s, n) {
  if (n < 0) throw new OplError(KErrInvalidArgs);
  return s.slice(0, n);
}
function RIGHT$(s, n) {
  if (n < 0) throw new OplError(KErrInvalidArgs);
  if (n === 0) return "";
  return s.slice(-n);
}
function MID$(s, offset, n) {
  if (offset < 1) throw new OplError(KErrInvalidArgs);
  if (n < 0) throw new OplError(KErrInvalidArgs);
  return s.slice(offset - 1, offset - 1 + n);
}
function UPPER$(s) { return s.toUpperCase(); }
function LOWER$(s) { return s.toLowerCase(); }
function REPT$(s, n) {
  if (n < 0) throw new OplError(KErrInvalidArgs);
  return s.repeat(n);
}

// LOC(source, search): case-insensitive plain search, 1-based, 0 = absent
// (fns.Loc lowercases both sides, string.find plain).
function LOC(source, search) {
  const i = source.toLowerCase().indexOf(search.toLowerCase());
  return i < 0 ? 0 : i + 1;
}

// VAL: OpoLua raises KErrInvalidArgs when the string is not a number (the
// game wraps its VAL calls in ONERR for exactly that). Accepts Lua
// tonumber-style syntax: optional space/sign, decimal or hex, exponent;
// surrounding whitespace ok; anything else throws.
function VAL(s) {
  const t = s.trim();
  if (t !== "" && /^[+-]?(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)$/.test(t)) {
    const v = Number(t);
    if (!Number.isNaN(v)) return v;
  }
  throw new OplError(KErrInvalidArgs);
}

// ----------------------------------------------------------------------------
// Number formatting (OpoLua fns.lua: FixStr/GenStr/NumStr)
// ----------------------------------------------------------------------------
function roundToNearest(v) {                       // half away from zero
  let i = Math.trunc(v);
  if (Math.abs(v - i) >= 0.5) i += i < 0 ? -1 : 1;
  return i;
}

// %g with precision 6 (cGfmt): fixed notation for exponents in [-4, 6),
// else scientific with a >=2 digit exponent and no trailing mantissa zeros.
function gFmt(x) {
  if (!Number.isFinite(x)) return String(x);       // unused by the game
  if (x === 0) return 1 / x < 0 ? "-0" : "0";
  const neg = 1 / x < 0, a = Math.abs(x);
  const parts = a.toExponential(5).split("e");
  const expn = parseInt(parts[1], 10);
  let out;
  if (expn < -4 || expn >= 6) {
    const mant = parts[0].replace(/0+$/, "").replace(/\.$/, "");
    out = mant + "e" + (expn >= 0 ? "+" : "-") + String(Math.abs(expn)).padStart(2, "0");
  } else {
    out = a.toPrecision(6).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  }
  return (neg ? "-" : "") + out;
}

// FIX$(value, decimals, width): width<0 = space-pad left; overflow = stars.
function FIX$(v, decimals, width) {
  let result = v.toFixed(decimals);               // string.format("%0.<d>f", v)
  const w = Math.abs(width);
  if (width < 0) result = " ".repeat(Math.max(0, w - result.length)) + result;
  if (result.length > w) result = "*".repeat(w);
  return result;
}

// GEN$(value, width): %g precision 6 + same pad/star rules.
function GEN$(v, width) {
  let result = gFmt(v);
  const w = Math.abs(width);
  if (width < 0) result = " ".repeat(Math.max(0, w - result.length)) + result;
  if (result.length > w) result = "*".repeat(w);
  return result;
}

// NUM$(value, width): round half away from zero; width<0 = space-pad left,
// width>0 = plain (length limit only); overflow = stars (fns.NumStr).
function NUM$(v, width) {
  let result = String(roundToNearest(v));
  const w = Math.abs(width);
  if (width < 0) result = result.padStart(w, " ");
  if (result.length > w) result = "*".repeat(w);
  return result;
}

// DAYNAME$(dayOfWeek): OpoLua computes epoch+86400*(3+d) (1970-01-01 was a
// Thursday, day 1 = Monday) and formats %a -> abbreviated English name.
function DAYNAME$(d) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return days[new Date(Date.UTC(1970, 0, 4 + d)).getUTCDay()];
}

// ----------------------------------------------------------------------------
// Numbers / time
// ----------------------------------------------------------------------------
function INT(v) { return Math.trunc(v); }          // IntLong: roundTowardsZero
function ABS(v) { return Math.abs(v); }

// RANDOMIZE seeds the RND sequence. The exact EPOC RNG algorithm is not
// documented; OpoLua uses Lua's math.random (itself not EPOC), so no
// observable "correct" cross-implementation sequence exists - a seeded
// mulberry32 keeps runs deterministic after RANDOMIZE, which is all the
// game relies on (RANDOMIZE SECOND at startup).
let oplRandState = 0x2F6E2B1;
function RANDOMIZE(seed) { oplRandState = (seed | 0) ^ 0x9E3779B9; }
function RND() {
  oplRandState = (oplRandState + 0x6D2B79F5) | 0;
  let t = oplRandState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Wall clock, local time (OpoLua: os.date("*t")) - SECOND drives framerate.
function SECOND() { return new Date().getSeconds(); }
function MINUTE() { return new Date().getMinutes(); }
function HOUR() { return new Date().getHours(); }
function DAY() { return new Date().getDate(); }
function MONTH() { return new Date().getMonth() + 1; }
function YEAR() { return new Date().getFullYear(); }

// ----------------------------------------------------------------------------
// Sound: BEEP durationUnits, pitch
//
// OPL: BEEP durationUnits, pitch% - freq = 512000 / (pitch + 1) Hz, and the
// duration is arg1 in units of 1/32 second (OpoLua ops.Beep pops pitch = arg2
// first, then duration = arg1 * 1/32 s; handleStandardOp pushes args in
// source order). Confirmed independently by EPOC's own Welcome script:
// PROC pitch:(frequency) RETURN (512.0/(frequency/1000.0))-1.0 and
// PROC note:(duration, pitch) BEEP duration * 16, pitch - A4 440 Hz needs
// pitch 1162 -> 512000/1163 = 440.2 Hz, so the second BEEP arg is the pitch.
// TRDLsim call sites (telephone.opp): BEEP 20,1000 = 511.5 Hz for 625 ms
// (ring cadence), BEEP 5,10 = 46545 Hz (ultrasonic, inaudible) for 156 ms,
// BEEP 5,700 = 730.4 Hz for 156 ms (placecall alert). Like OpoLua the call
// blocks for the tone's duration (async here); headless/no-audio contexts
// simply wait it out silently. Frequencies above the audible range are not
// scheduled (a browser oscillator at 46 kHz is inaudible anyway).
//
// Browsers only start audio after a user gesture, so oplPrimeAudio (wired
// from evAttachInput) creates/resumes the context on the first pointer or
// key event; tones requested before that are dropped (autoplay policy).
// ----------------------------------------------------------------------------
let oplAudioCtx = null;
function oplAudioCtxGet() {
  if (oplAudioCtx === null) {
    const AC = (typeof AudioContext !== "undefined") ? AudioContext
      : (typeof webkitAudioContext !== "undefined") ? webkitAudioContext : null;
    if (AC) { try { oplAudioCtx = new AC(); } catch (e) { oplAudioCtx = null; } }
  }
  return oplAudioCtx;
}
// One-shot prime on the first real user gesture (see header): creates the
// context (never before a gesture - browsers warn and block autoplay) and
// resumes it. Idempotent, harmless where there is no audio.
function oplPrimeAudio() {
  try {
    const ctx = oplAudioCtxGet();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  } catch (e) { /* audio unavailable -> silent */ }
}
// Fire-and-forget tone used by BEEP and by the console BEL (PRINT CHR$(7)).
// Non-blocking; no-ops without a primed context or outside (0, 20000] Hz
// (BEEP 5,10 -> 46.5 kHz is ultrasonic - a browser oscillator there is
// inaudible, so no node is started).
function oplTone(freq, durationMs) {
  if (!(freq > 0) || freq > 20000) return;
  try {
    const ctx = oplAudioCtx;                     // null until first gesture
    if (!ctx || ctx.state === "closed") return;
    const start = () => {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.value = freq;
        gain.gain.value = 0.05;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        setTimeout(() => { try { osc.stop(); } catch (e) {} }, durationMs);
      } catch (e) { /* audio unavailable -> silent */ }
    };
    if (ctx.state === "running") start();
    else if (ctx.state === "suspended") {        // prime still in flight
      ctx.resume().then(() => { if (ctx.state === "running") start(); }).catch(() => {});
    }
  } catch (e) { /* audio unavailable -> silent */ }
}
async function BEEP(durationUnits, pitch) {
  const freq = 512000 / (pitch + 1);
  const durationMs = (durationUnits / 32) * 1000;
  oplTone(freq, durationMs);
  await new Promise(r => setTimeout(r, durationMs));
}

// ----------------------------------------------------------------------------
// Device console output: the OPL console is not ported as a window, but
// PRINT carries load/link diagnostics the player must be able to see -
// surface them on the browser console (game state never goes through PRINT).
//
// BEL (CHR$(7)): the game's important console alerts (console.js
// printmessage for #/! messages, parser.js diagnostics, signal.js,
// timetable.js) print BEL so the original's console rings an audible
// alert. OpoLua has no tone for it (iohPrint passes \x07 through to the
// host terminal, which beeps), so this port approximates the bell with a
// short 1 kHz blip per BEL, non-blocking (PRINT is synchronous throughout
// the port) and staggered 150 ms so a triple BEL reads as three beeps.
// Silent until the first user gesture primes the AudioContext.
// ----------------------------------------------------------------------------
const OPL_BEL_FREQ = 1000;   // Hz - approximation of the EPOC console bell
const OPL_BEL_MS = 100;      // ms per blip
const OPL_BEL_STAGGER = 150; // ms between consecutive BEL blips
function PRINT() {
  let text = "";
  for (let i = 0; i < arguments.length; i++) text += String(arguments[i]);
  const bels = (text.match(/\x07/g) || []).length;
  text = text.replace(/\x07/g, "");            // BEL is non-printing
  if (typeof console !== "undefined" && console.log) console.log(text);
  for (let i = 0; i < bels; i++) {
    setTimeout(() => oplTone(OPL_BEL_FREQ, OPL_BEL_MS), i * OPL_BEL_STAGGER);
  }
}

// ----------------------------------------------------------------------------
// `@()` dynamic procedure call: OPL_PROCS[name] is filled in by the
// translator for every PROC; `@(console@->interpreter$):(msg)` etc. resolve
// at runtime (CONSOLE.OPP's external interpreter entry point).
// ----------------------------------------------------------------------------
const OPL_PROCS = Object.create(null);

// STOP: program termination (translator may also emit `throw new OplStop()`).
function STOP() { throw new OplStop(); }
