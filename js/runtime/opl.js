/* ============================================================================
 * TRDLsim webport - js/runtime/opl.js
 *
 * OPL language semantics (non-graphics, non-event, non-file builtins).
 * Every behaviour is pinned from OpoLua (github.com/inseven/opolua, the
 * EPOC32-faithful reimplementation); where OpoLua itself looks wrong for
 * this game the divergence is called out inline.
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
// Sound: BEEP pitch, duration
//
// freq = 512000 / (pitch + 1) Hz is pinned from OpoLua ops.Beep. Duration
// unit: OpoLua multiplies by 1/32 (seconds), but every TRDLsim call site
// (telephone.opp: BEEP 20,1000 in the ring cadence, BEEP 5,700, BEEP 5,10)
// only makes sense as milliseconds, so the duration is taken as ms - i.e.
// OpoLua's /32 is treated as its own bug for this port. Like OpoLua the
// call blocks for the tone's duration (async here); headless/no-audio
// contexts simply wait it out silently.
// ----------------------------------------------------------------------------
let oplAudioCtx = null;
async function BEEP(pitch, durationMs) {
  const freq = 512000 / (pitch + 1);
  try {
    if (oplAudioCtx === null) {
      const AC = (typeof AudioContext !== "undefined") ? AudioContext
        : (typeof webkitAudioContext !== "undefined") ? webkitAudioContext : null;
      if (AC) oplAudioCtx = new AC();
    }
    if (oplAudioCtx && oplAudioCtx.state !== "closed") {
      if (oplAudioCtx.state === "suspended") oplAudioCtx.resume().catch(() => {});
      const osc = oplAudioCtx.createOscillator();
      const gain = oplAudioCtx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      gain.gain.value = 0.05;
      osc.connect(gain).connect(oplAudioCtx.destination);
      osc.start();
      setTimeout(() => { try { osc.stop(); } catch (e) {} }, durationMs);
    }
  } catch (e) { /* audio unavailable -> silent */ }
  await new Promise(r => setTimeout(r, durationMs));
}

// ----------------------------------------------------------------------------
// Device console output: the OPL console is not ported as a window, but
// PRINT carries load/link diagnostics the player must be able to see -
// surface them on the browser console (game state never goes through PRINT).
// ----------------------------------------------------------------------------
function PRINT() {
  if (typeof console !== "undefined" && console.log) {
    const parts = [];
    for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
    console.log(parts.join(""));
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
