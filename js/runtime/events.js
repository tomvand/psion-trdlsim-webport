/* ============================================================================
 * TRDLsim webport - js/runtime/events.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * Event runtime: OPL input keywords + the frame pump.
 * Reference for OPL/EPOC input semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 *
 * Model (pinned from OpoLua core/src/{opl,ops}.lua + qt/oplruntime.cpp):
 *
 *   - The EPOC input model has ONE outstanding input request per program.
 *     Arming a new request (GETEVENTA32, GET's KEYA, PAUSE's key wait)
 *     cancels the previous one: its status is set to KErrIOCancelled (-48)
 *     WITHOUT being signalled and without touching its event buffer. The
 *     game's own `IF evstatus%<>-46` then treats -48 as "completed" and
 *     re-processes the stale ev&() contents once (a real quirk of the
 *     original - reproduced here because the single-slot rule is).
 *
 *   - Request lifecycle: at arm time the status word is synchronously set
 *     to KErrFilePending (-46), then the queue is checked immediately -
 *     a waiting event completes the request before the arm returns.
 *     Completion writes the 7-word event into the array and sets the
 *     status to 0. IOYIELD pumps a frame and re-checks.
 *
 *   - Event words are 1-BASED: ev&(1)=type/keycode, (2)=timestamp(µs),
 *     (3)=scancode / window id, (4)=key modifiers / pointer type,
 *     (5)=key repeat / pointer modifiers, (6)(7)=x / y, (8)(9)=screen x/y.
 *     For pen events (6)(7) are window-relative AT DELIVERY: they are
 *     recomputed from (8)(9) when the word leaves the queue, because the
 *     window may have been scrolled (scrollpanel) since the DOM event and
 *     the game's math compares both ends of a gesture in one frame.
 *     Key events: keypress = plain keycode (Ctrl-P = 16); keydown/keyup are
 *     0x406/0x407 (bit 0x400 set -> NOT keypress). Pointer: 0x408 pen with
 *     type 0=down 1=up 6=drag, preceded by 0x409 pendown. `(code AND &400)`
 *     is how the game tells keypresses apart (TRDLsim.opp:633).
 *
 *   - keyfilter requests (GET, PAUSE) scan the queue, DISCARDING non-key
 *     events until a keypress is found; consume=false (PAUSE) completes
 *     without removing the key event (Qt consume flag).
 *
 *   - GET/KEY/PAUSE return char codes via keycodeToCharacterCode (identity
 *     for ASCII <256; arrows map to 256-263 per OpoLua init.lua).
 *
 *   - IOYIELD in OpoLua is a non-blocking checkCompletions(); here it also
 *     awaits one animation frame, because a browser event loop that never
 *     yields would never receive DOM input or paint. The demo loop's
 *     pacing is wall-clock invariant anyway (framerate.opp computes
 *     delta = timerate / loops-per-second), so this changes no game
 *     behaviour - it is the port's frame pump and the flush point for the
 *     auto-flush graphics model (flushGraphics lives in gfx.js).
 *
 *   - Blocking keywords (GET, PAUSE, IOYIELD, IOWAITSTAT) are async JS;
 *     the translator awaits them (see opl.js contract).
 *
 *   - Scancodes use the Series 5 (non-SIBO) table from oplfns.c; an
 *     unmapped keycode yields scan -1 and produces NO event at all (Qt).
 *
 *   - Pointer events are CAPTURED: the whole gesture goes to the window
 *     that received the pen-down, with that window's LIVE origin (so the
 *     window may move mid-gesture, e.g. scrollpanel during a drag) and
 *     coordinates may fall outside its bounds until the pen-up. Both
 *     OpoLua backends behave this way (Qt relies on its implicit press
 *     grab; iOS UIKit delivers touchesMoved/Ended to the touchesBegan
 *     view, CanvasView reports its own id), matching the EPOC window
 *     server. A down outside every window starts no gesture.
 *
 *   - Web extensions (no Psion equivalent): a PC keyboard has no Fn key,
 *     so e.altKey is mapped to the fn modifier and Fn-<digit> (goto view,
 *     TRDLsim.opp:641) stays reachable as Alt-<digit>; wheel scrolling
 *     lives in startuserinput (trdlsim.js).
 * License: MIT (c) tomvand
 * ========================================================================== */

// Event type ids (opldefs.h EventId) and pointer types.
const KEvType = {
  foregrounded: 0x401, backgrounded: 0x402, switchon: 0x403, command: 0x404,
  keydown: 0x406, keyup: 0x407, pen: 0x408, pendown: 0x409, penup: 0x40A,
};
const KPointerType = { down: 0, up: 1, drag: 6 };
// OPL keyboard modifier bits (opldefs.h OplModifier) for key events.
const KModOpl = { shift: 2, control: 4, psion: 8, capsLock: 16, fn: 32 };
// EPOC TEventModifiers for pointer events (oplModifiersToTEventModifiers).
const TEventMod = { shift: 0x500, control: 0xA0, capsLock: 0x4000, fn: 0x2800, doubleClick: 0x80000 };

const KEvAType = 1, KEvAKMod = 4, KEvNotKeyMask = 0x400;

// ----------------------------------------------------------------------------
// Queue + single outstanding input request
// ----------------------------------------------------------------------------
const evQueue = [];          // pending events; each is a 16-slot array (1-based)
let evRequest = null;        // { sink, ev, consume, keyfilter } | null
let evKmod = 0;              // modifiers of the last delivered keypress (KEYMOD)

// keypress = type with bit 0x400 clear (keyfilters only ever hand keypresses
// to GET/PAUSE - keydown/keyup/pen carry 0x400 and are discarded while
// scanning). Words are 1-BASED: the type lives in w[1].
function isKeyWords(w) { return (w[1] & KEvNotKeyMask) === 0; }

function evNewWords() { return new Array(16).fill(0); }

function evCopyInto(dst, src) {
  for (let i = 1; i <= 9; i++) dst[i] = src[i];
}

function evPush(words) {
  // Coalesce consecutive pen-moves of one gesture: the game consumes a
  // single event per userinput call (one frame), so a queue backlog would
  // replay old drag positions for seconds after the pen stopped. OpoLua's
  // backends deliver pointer moves the same way - Qt coalesces queued
  // mouse moves, iOS hands over one coalesced touch sample per frame -
  // only the newest position survives.
  if (words[1] === KEvType.pen && words[4] === KPointerType.drag && evQueue.length) {
    const tail = evQueue[evQueue.length - 1];
    if (tail[1] === KEvType.pen && tail[4] === KPointerType.drag &&
        tail[3] === words[3]) {
      evQueue[evQueue.length - 1] = words;
      evTryComplete();
      return;
    }
  }
  evQueue.push(words);
  evTryComplete();
}

// Arm the single input slot (GETEVENTA32/KEYA/PAUSE key wait).
// sink(value) writes the status variable (closure over the translated OPL
// variable - JS primitives are passed by value, the closure is the by-ref).
function evArm(sink, ev, consume, keyfilter) {
  if (evRequest) {              // duplicate request: former -> -48, not signalled
    evRequest.sink(KErrIOCancelled);
    evRequest = null;
  }
  sink(KErrFilePending);
  evRequest = { sink, ev, consume, keyfilter };
  evTryComplete();
}

// Cancel a specific pending request (PAUSE sleep winning the race, tests).
function evCancelReq(sink) {
  if (evRequest && evRequest.sink === sink) {
    evRequest.sink(KErrIOCancelled);
    evRequest = null;
  }
}

function evTryComplete() {
  const r = evRequest;
  if (!r) return;
  if (r.keyfilter) {
    while (evQueue.length && !isKeyWords(evQueue[0])) evQueue.shift();  // discard non-keys
    if (!evQueue.length) return;
    const w = evQueue[0];
    if (r.consume) evQueue.shift();
    evRequest = null;
    evCopyInto(r.ev, w);
    evKmod = w[4];
    r.sink(0);
  } else {
    if (!evQueue.length) return;
    const w = evQueue.shift();
    evRequest = null;
    evCopyInto(r.ev, w);
    // Pen coords are window-relative AT DELIVERY, recomputed from the
    // stored screen coords: the window may have moved since the DOM event
    // fired (scrollpanel/wheel draining earlier queued events), and the
    // game's drag math (pointerx - ev(6), TRDLsim.opp:657) only adds up
    // when both events of a gesture are relative to the same origin.
    if (r.ev[1] === KEvType.pen) {
      const ctx = contexts.get(r.ev[3]);
      if (ctx) {
        r.ev[6] = r.ev[8] - ctx.x;
        r.ev[7] = r.ev[9] - ctx.y;
      }
    }
    r.sink(0);
  }
}

// ----------------------------------------------------------------------------
// Frame pump: flush + await one frame + check for completions
// ----------------------------------------------------------------------------
const evPerfNow = (typeof performance !== "undefined" && performance.now)
  ? () => performance.now() : () => Date.now();
const evRaf = (typeof requestAnimationFrame === "function")
  ? cb => requestAnimationFrame(cb)
  : cb => setTimeout(() => cb(evPerfNow()), 16);

async function IOYIELD() {
  evTryComplete();               // events queued since the last await
  flushGraphics();                // auto-flush model (gfx.js)
  await new Promise(r => evRaf(r));
  evTryComplete();               // events that arrived during the frame wait
}

// IOWAITSTAT: wait for the outstanding input request. The game only calls
// it when its status is not -46/-48, in which case the loop exits at once;
// if it IS -46 then that pending request is the single slot's one.
async function IOWAITSTAT() {
  while (evRequest) await IOYIELD();
}

// GETEVENTA32(stat, ev): arm; status written synchronously (-46, or 0 when
// a queued event completes it before the call returns). Translator emits
// `GETEVENTA32(v => evstatus = v, ev)` - closure over the status variable.
function GETEVENTA32(sink, ev) {
  evArm(sink, ev, true, false);
}

// TESTEVENT: queue non-empty (OpoLua flushes only when there is nothing to
// hand out, because a pending event means GETEVENT will flush instead).
function TESTEVENT() {
  if (evQueue.length) return true;
  flushGraphics();
  return false;
}

// keycodeToCharacterCode (OpoLua init.lua): identity below 256, special
// codes for the cursor/navigation keycodes.
const evCharCodeMap = {
  4098: 262, 4099: 263, 4100: 260, 4101: 261,
  4103: 259, 4104: 258, 4105: 256, 4106: 257, 4150: 290,
};
function evCharcode(code) {
  if (evCharCodeMap[code] !== undefined) return evCharCodeMap[code];
  return code < 256 ? code : code;
}

// GET: blocking key read (OpoLua KEYA: consume=true, keyfilter=true, own
// status variable). Cancels any outstanding game request (single slot) -
// exactly what the original does when e.g. an error prompt's GET runs
// between the loop's arm and its next IOYIELD.
async function GET() {
  let stat = -46;
  const ev = evNewWords();
  evArm(v => stat = v, ev, true, true);
  while (stat === -46) await IOYIELD();
  return evCharcode(ev[1]);
}

// KEY: non-blocking poll. OpoLua's KEY() walks queued events consuming
// them until it finds a keypress (and, through GETEVENTA32's arm, cancels
// any outstanding request); returns 0 when the queue is empty. TRDLsim
// never calls KEY - kept for language completeness.
function KEY() {
  if (!evQueue.length) { flushGraphics(); return 0; }
  if (evRequest) { evRequest.sink(KErrIOCancelled); evRequest = null; }
  while (evQueue.length) {
    const w = evQueue.shift();
    if (isKeyWords(w)) { evKmod = w[4]; return evCharcode(w[1]); }
  }
  return 0;
}

function KEYMOD() { return evKmod; }

// PAUSE(n): period = n*50ms (OpoLua ops/Opl PAUSE).
//   n > 0 : sleep period ms, no key request (input slot untouched, so the
//           game's own request may complete during the pause).
//   n = 0 : wait for a key event (consume=false: the event stays queued and
//           is re-delivered to the next request - original behaviour).
//   n < 0 : sleep |period| ms OR until a key arrives, whichever first.
async function PAUSE(n) {
  const period = n * 50;
  let sleepPending = period !== 0;
  let keyPending = period <= 0;
  const deadline = sleepPending ? evPerfNow() + Math.abs(period) : 0;
  let keyStat = -46;
  const keySink = v => keyStat = v;
  if (keyPending) evArm(keySink, evNewWords(), false, true);
  for (;;) {
    if (sleepPending && evPerfNow() >= deadline) sleepPending = false;
    if (keyPending && keyStat !== -46) keyPending = false;
    if (period < 0) { if (!sleepPending || !keyPending) break; }
    else if (!sleepPending && !keyPending) break;
    await IOYIELD();
  }
  if (keyPending) evCancelReq(keySink);   // sleep expired first -> cancel the wait
}

// ----------------------------------------------------------------------------
// OPL keycode -> Series 5 scancode (oplfns.c, non-SIBO branch).
// Returns -1 for keys the S5 keyboard does not have (F-keys etc): the Qt
// backend then emits no event at all.
// ----------------------------------------------------------------------------
function scancodeS5(keycode) {
  if (keycode >= 65 && keycode <= 90) return keycode;          // A-Z
  if (keycode >= 97 && keycode <= 122) return keycode - 32;    // a-z
  if (keycode >= 48 && keycode <= 57) return keycode;          // 0-9
  switch (keycode) {
    case 18: case 19: case 22: case 24: return keycode;        // shifts, ctrl, fn
    case 33: case 95: return 49;                               // ! _   -> 1
    case 34: case 35: case 128: return 50;                     // " # € -> 2
    case 163: case 92: return 51;                              // £ \   -> 3
    case 36: case 64: return 52;                               // $ @   -> 4
    case 37: case 60: return 53;                               // % <   -> 5
    case 94: case 62: return 54;                               // ^ >   -> 6
    case 38: case 91: return 55;                               // & [   -> 7
    case 42: case 93: return 56;                               // * ]   -> 8
    case 40: case 123: return 57;                              // ( {   -> 9
    case 41: case 125: return 48;                              // ) }   -> 0
    case 8: return 1;                                          // backspace
    case 2: case 9: return 2;                                  // capsLock, tab
    case 13: return 3;                                         // enter
    case 27: return 4;                                         // escape
    case 32: return 5;                                         // space
    case 39: case 96: case 58: case 124: return 126;           // ' ~ : |
    case 44: case 47: return 121;                              // , /
    case 46: case 63: return 122;                              // . ?
    case 4103: case 4098: return 14;                           // left, home
    case 4104: case 4099: return 15;                           // right, end
    case 4105: case 4100: return 16;                           // up, pgUp
    case 4106: case 4101: return 17;                           // down, pgDn
    case 4150: case 4155: return 148;                          // menu, dial
    case 10000: case 10001: case 10002: case 10003: case 10004: return keycode;
    case 215: return 89;                                       // multiply -> Y
    case 247: return 85;                                       // divide   -> U
    case 43: return 73;                                        // plus     -> I
    case 45: return 79;                                        // minus    -> O
    case 59: return 76;                                        // ;        -> L
    case 61: return 80;                                        // =        -> P
    default: return -1;
  }
}

// oplModifiedKeycode (oplfns.c): Ctrl+letter -> 1..26 (Ctrl-P = 16),
// Ctrl+digit -> no keypress event at all. The psion key does not exist on
// the Series 5 (Qt clears it), so that branch is omitted.
function evKeypressCode(keycode, mods) {
  const isAlpha = (keycode >= 65 && keycode <= 90) || (keycode >= 97 && keycode <= 122);
  if ((mods & KModOpl.control) && isAlpha) return (keycode & ~0x20) - 65 + 1;
  if ((mods & KModOpl.control) && keycode >= 48 && keycode <= 57) return 0;
  return keycode;
}

// ----------------------------------------------------------------------------
// DOM -> OPL key events
// ----------------------------------------------------------------------------
// OPL keycode from a browser keydown/keyup (oplUnicodeToKeycode + the
// Qt fallbacks): printable ASCII (minus backtick, which OPL rejects),
// £/€, and the named navigation/editing keys; everything else -> 0.
function evKeycodeFromDOM(e) {
  const k = e.key;
  if (k.length === 1) {
    const c = k.charCodeAt(0);
    if (c >= 0x20 && c <= 0x7E && k !== "`") return c;
    if (k === "\u00A3") return 163;   // pound
    if (k === "\u20AC") return 128;   // euro
    return 0;
  }
  switch (k) {
    case "Enter": return 13;
    case "Escape": return 27;
    case "Backspace": return 8;
    case "Tab": return 9;
    case "ArrowLeft": return 4103;
    case "ArrowRight": return 4104;
    case "ArrowUp": return 4105;
    case "ArrowDown": return 4106;
    case "Home": return 4098;
    case "End": return 4099;
    case "PageUp": return 4100;
    case "PageDown": return 4101;
    case "Shift": return e.code === "ShiftRight" ? 19 : 18;
    case "Control": return 22;
    case "CapsLock": return 2;
    case "Fn": return 24;
    default: return 0;                // Alt itself, F-keys, Dead, IME ...
  }
}

function evDOMMods(e) {
  let m = 0;
  if (e.shiftKey) m |= KModOpl.shift;
  if (e.ctrlKey) m |= KModOpl.control;
  if (e.getModifierState && e.getModifierState("CapsLock")) m |= KModOpl.capsLock;
  // PC keyboards have no Fn: Alt stands in for it (Fn-<digit> = goto view).
  if (e.altKey) m |= KModOpl.fn;
  return m;
}

function evDOMPointerMods(e) {
  let m = 0;
  if (e.shiftKey) m |= TEventMod.shift;
  if (e.ctrlKey) m |= TEventMod.control;
  if (e.getModifierState && e.getModifierState("CapsLock")) m |= TEventMod.capsLock;
  if (e.altKey) m |= TEventMod.fn;
  return m;
}

// Scroll/page keys must never reach the browser while a dialog owns the
// keyboard (page scroll, Tab focus movement).
function evScrollKey(k) {
  return k === 9 || k === 32 || (k >= 256 && k <= 263) || (k >= 4098 && k <= 4106);
}

function evOnKeydown(e) {
  if (typeof dlgActive !== "undefined" && dlgActive) {
    // A dialog owns the keyboard (OpoLua's DIALOG event loop, dialog.lua:
    // 2376): keys go to dlgHandleKey and never into evQueue. Consumed keys
    // are swallowed outright; scroll keys are always swallowed so the page
    // cannot scroll behind the dialog.
    const k = dlgKeycodeFromDOM(e);
    if (k && dlgHandleKey(k, dlgModsFromDOM(e))) {
      e.preventDefault();
      e.stopPropagation();
    } else if (evScrollKey(k)) {
      e.preventDefault();
    }
    return;
  }
  const keycode = evKeycodeFromDOM(e);
  if (!keycode) return;
  const scan = scancodeS5(keycode);
  if (scan < 0) return;
  const mods = evDOMMods(e);
  if (e.ctrlKey || e.altKey) e.preventDefault();   // keep Ctrl-P / Alt-# in-game
  const ts = Math.round(evPerfNow() * 1000);
  if (!e.repeat) {                                 // keydown once per physical press
    const w = evNewWords();
    w[1] = KEvType.keydown; w[2] = ts; w[3] = scan; w[4] = mods;
    evPush(w);
  }
  const press = evKeypressCode(keycode, mods);
  if (press) {
    const w = evNewWords();
    w[1] = press; w[2] = ts; w[3] = scan; w[4] = mods; w[5] = e.repeat ? 1 : 0;
    evPush(w);
  }
}

function evOnKeyup(e) {
  if (typeof dlgActive !== "undefined" && dlgActive) return;  // dialog owns keys
  const keycode = evKeycodeFromDOM(e);
  if (!keycode) return;
  const scan = scancodeS5(keycode);
  if (scan < 0) return;
  const ts = Math.round(evPerfNow() * 1000);
  const w = evNewWords();
  w[1] = KEvType.keyup; w[2] = ts; w[3] = scan; w[4] = evDOMMods(e);
  evPush(w);
}

// ----------------------------------------------------------------------------
// DOM -> OPL pointer events (pen). Coordinates are window-relative with the
// window under the pen reported in ev&(3) (OpoLua CanvasView: touch location
// in the window's own view); the pen position is only delivered for a window
// that contains the point - outside any window there is no event.
// ----------------------------------------------------------------------------
let evPenDown = false, evPenId = null, evPenCanvas = null;

function evScreenPos(e) {
  const rect = evPenCanvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left) * SCREEN_W / rect.width);
  const y = Math.floor((e.clientY - rect.top) * SCREEN_H / rect.height);
  return [x, y];
}

// Topmost visible window containing (screen x, y). zorder is the window
// z-order from gfx.js (bottom -> top), so scan it in reverse.
function evHitWindow(x, y) {
  for (let i = zorder.length - 1; i >= 0; i--) {
    const w = zorder[i];
    if (w.visible && x >= w.x && y >= w.y && x < w.x + w.w && y < w.y + w.h) {
      return { id: w.id, wx: x - w.x, wy: y - w.y };
    }
  }
  return null;
}

let evCapWin = null;   // window id holding the current pen gesture (null = none)

function evEmitPen(e, pointerType) {
  const [x, y] = evScreenPos(e);
  let id, wx, wy;
  if (pointerType === KPointerType.down) {
    const hit = evHitWindow(x, y);
    if (!hit) { evCapWin = null; return; }    // no window under the pen -> no event
    evCapWin = hit.id;
    id = hit.id;
    wx = hit.wx;
    wy = hit.wy;
  } else {
    if (evCapWin === null) return;            // pen-up/drag without a captured down
    const ctx = contexts.get(evCapWin);
    if (!ctx) { evCapWin = null; return; }    // window closed mid-gesture
    id = evCapWin;
    wx = x - ctx.x;                           // captured window, live origin
    wy = y - ctx.y;
  }
  if (typeof dlgActive !== "undefined" && dlgActive) {
    // Modal dialog: dlgview routes the pen (dialog + popup take it,
    // foreign windows are swallowed) and nothing reaches evQueue.
    dlgPointer(id, wx, wy, pointerType);
    if (pointerType === KPointerType.up) evCapWin = null;
    return;
  }
  const ts = Math.round(evPerfNow() * 1000);
  if (pointerType === KPointerType.down) {
    const w = evNewWords();
    w[1] = KEvType.pendown; w[2] = ts; w[3] = id;
    evPush(w);
  }
  const p = evNewWords();
  p[1] = KEvType.pen; p[2] = ts; p[3] = id; p[4] = pointerType;
  p[5] = evDOMPointerMods(e); p[6] = wx; p[7] = wy;
  p[8] = x; p[9] = y;
  evPush(p);
  if (pointerType === KPointerType.up) evCapWin = null;
}

// Wire the DOM up (browser only; headless harnesses have no listeners).
// The canvas reference is taken even without listeners: coordinate mapping
// (evEmitPen, driven directly by tests) needs it in both environments.
function evAttachInput() {
  if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
  const canvas = document.getElementById("screen");
  if (!canvas) return;
  evPenCanvas = canvas;
  if (typeof canvas.addEventListener !== "function" ||
      typeof document.addEventListener !== "function") return;

  document.addEventListener("keydown", evOnKeydown, false);
  document.addEventListener("keyup", evOnKeyup, false);

  // Browsers only start audio after a user gesture: prime the AudioContext
  // (opl.js) on the first pointer/key event so BEEP and console BEL tones
  // are audible; one-shot and harmless where there is no audio.
  const primeAudio = () => {
    document.removeEventListener("pointerdown", primeAudio, false);
    document.removeEventListener("keydown", primeAudio, false);
    oplPrimeAudio();
  };
  document.addEventListener("pointerdown", primeAudio, false);
  document.addEventListener("keydown", primeAudio, false);

  canvas.addEventListener("pointerdown", e => {
    if (e.button !== undefined && e.button !== 0) return;
    evPenDown = true; evPenId = e.pointerId;
    if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (_e) {} }
    evEmitPen(e, KPointerType.down);
    e.preventDefault();
  }, false);
  canvas.addEventListener("pointermove", e => {
    if (e.pointerId !== evPenId) return;
    // The event's button state is authoritative: if the pointerup was
    // missed (capture lost, window unfocused mid-drag), heal instead of
    // turning hover moves into drags.
    if (!e.buttons) {
      if (evPenDown) { evPenDown = false; evPenId = null; }
      return;
    }
    if (evPenDown) evEmitPen(e, KPointerType.drag);
  }, false);
  const penUp = e => {
    if (evPenDown && e.pointerId === evPenId) {
      evPenDown = false; evPenId = null;
      evEmitPen(e, KPointerType.up);
    }
  };
  canvas.addEventListener("pointerup", penUp, false);
  canvas.addEventListener("pointercancel", penUp, false);
  canvas.addEventListener("lostpointercapture", penUp, false);
}
evAttachInput();
