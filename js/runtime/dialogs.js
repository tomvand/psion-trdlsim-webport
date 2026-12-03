/* ============================================================================
 * TRDLsim webport - js/runtime/dialogs.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * OPL dialog MODEL layer: d* constructors, DIALOG run loop, writebacks,
 * result codes, button matching and dismiss-time validation. Rendering,
 * focus, pen routing, the choice popup and the frame pump live in
 * dlgview.js (EPOC32 canvas view). OpoLua is the reference for behaviour,
 * translated rather than copied:
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT)
 * Pinned semantics:
 * - writebacks run only when DIALOG result > 0 (dialog.lua:2725)
 * - Esc -> result 0 (dialog.lua:2414); negative button keys and 27 also
 *   become 0 in Dialog (fns.lua:795-799)
 * - Button:getResultCode (dialog.lua:2127): sign * ((abs(key) & 0xFF) with
 *   A-Y uppercased to lower, Z excluded - OpoLua quirk)
 * - key order (dialog.lua:2376-2451): button shortcuts first, then the
 *   focussed item, then Esc, Up/Down focus wrap, then Enter - which only
 *   acts when the dialog has NO buttons (result = focus+1, +1 with a title
 *   bar, 1 without focus)
 * - dismiss validation (dialog.lua:2434 canDismiss): dTIME runs
 *   canLoseFocus per item (part check then whole range, dialog.lua:1093);
 *   a failed check clamps value+text and prints via gIPRINT(text,
 *   KBusyTopRight); over-len dEDIT rejects while typing
 *   (dvCanUpdate in dlgview.js), not at dismiss
 * Divergences (documented): no nested DIALOG; dTIME is a 24-hour HH:MM
 * port of OpoLua's part editor (the seconds/duration/no-hours flags have
 * no call site in this game); no file chooser item (the panel picker is a
 * dCHOICE over dlgCollectFiles, parser.js).
 *
 * By-ref pattern matches events.js: JS primitives are passed by value, the
 * setter closure is the by-ref (translator emits `dEDIT(txt, v => txt = v,
 * "Number", 15)` for OPL `dEDIT txt$,"Number",15`).
 *
 * Headless (node harness): dlgview draws into canvas windows (no DOM);
 * tests drive dlgActive.def.items + dlgPress/dlgFinish/dlgHandleKey.
 *
 * License: MIT (c) tomvand
 * ========================================================================== */

// OPL dialog flags (OpoLua const.lua) - KDlgButRight is read by dvLayout
// (side button column); the KD* item flags are stored on the items.
const KTrue = -1;
const KFalse = 0;
const KDlgButRight = 1;
const KDTextAllowSelection = 0x400;
const KDTextLineBelow = 0x200;
const KDTextSeparator = 0x800;
const KDTimeWithSeconds = 1;
const KDTimeDuration = 2;
const KDTimeNoHours = 4;
const KDTime24Hour = 8;

// gIPRINT corner for validation messages (const.lua KBusyTopRight)
const KBusyTopRight = 2;

// dlgDialog: dialog under construction (dINIT..DIALOG). dlgActive: running
// dialog {def, resolve, msg, ...} | null. var (not let) so events.js can
// `typeof dlgActive` safely before this file's initialisers run.
var dlgDialog = null;
var dlgActive = null;

function dlgRequireDialog() {
  if (!dlgDialog) throw new OplError(KOplStructure);
}

// OpoLua Button:getResultCode (dialog.lua:2127) - includes the Z quirk.
function dlgResultCode(key) {
  const sign = key < 0 ? -1 : 1;
  let code = (sign * key) & 0xFF;
  if (code >= 0x41 && code < 0x5A) code += 0x20;
  return code * sign;
}

function dlgGetShortcut(key) {
  return (key < 0 ? -key : key) & 0xFF;
}

// ----------------------------------------------------------------------------
// d* constructors (translator contract - OPL argument order, setter closure
// for the writeback variable). Every call except dINIT requires a dialog.
// ----------------------------------------------------------------------------

function dINIT(title, flags) {
  dlgDialog = {
    title: arguments.length >= 1 && title != null ? String(title) : "",
    flags: arguments.length >= 2 ? flags : 0,
    items: [],
    buttons: null,
    // dPOSITION never occurs in this game: centred (dialog.lua:2633-2647)
    xpos: 0,
    ypos: 0,
  };
}

function dTEXT(prompt, value, flags) {
  dlgRequireDialog();
  flags = flags || 0;
  const p = prompt === "" || prompt == null ? null : String(prompt);
  const val = value == null ? "" : value;
  if (p == null && val === "" && (flags & KDTextSeparator) !== 0) {
    dlgDialog.items.push({ type: "separator" });
    return;
  }
  dlgDialog.items.push({
    type: "text",
    prompt: p,
    value: val,
    align: flags & 3,                       // 0=left 1=right 2=center
    lineBelow: (flags & KDTextLineBelow) !== 0,
    selectable: (flags & KDTextAllowSelection) !== 0,
  });
}

function dCHOICE(value, variable, prompt, commaList) {
  dlgRequireDialog();
  const choices = String(commaList).split(",").filter(c => c !== "");
  if (choices.indexOf("...") >= 0) {
    throw new Error("Cannot specify more options after '...'");
  }
  const index = Math.min(Math.max(value, 1), choices.length);
  dlgDialog.items.push({
    type: "choice",
    prompt: prompt == null ? null : String(prompt),
    choices: choices,
    index: index,
    variable: variable,
  });
}

function dEDIT(value, variable, prompt, len) {
  dlgRequireDialog();
  dlgDialog.items.push({
    type: "edit",
    value: value == null ? "" : String(value),
    variable: variable,
    prompt: prompt == null ? null : String(prompt),
    len: len === undefined ? 255 : len,
  });
}

function dTIME(value, variable, prompt, timeFlags, min, max) {
  dlgRequireDialog();
  if (!(max >= min)) throw new OplError(KErrInvalidArgs);
  dlgDialog.items.push({
    type: "time",
    value: value,
    variable: variable,
    prompt: prompt == null ? null : String(prompt),
    timeFlags: timeFlags,
    min: min,
    max: max,
  });
}

function dCHECKBOX(value, variable, prompt) {
  dlgRequireDialog();
  dlgDialog.items.push({
    type: "checkbox",
    value: value,
    variable: variable,
    prompt: prompt == null ? null : String(prompt),
  });
}

function dBUTTONS() {
  dlgRequireDialog();
  if (dlgDialog.buttons) throw new OplError(KOplStructure);
  if (arguments.length % 2 !== 0) throw new Error("dBUTTONS: odd number of arguments");
  const buttons = [];
  for (let i = 0; i < arguments.length; i += 2) {
    buttons.push({ text: String(arguments[i]), key: arguments[i + 1] });
  }
  dlgDialog.buttons = buttons;
}

// ----------------------------------------------------------------------------
// DIALOG / run loop
// ----------------------------------------------------------------------------

async function DIALOG() {
  if (dlgActive) throw new OplError(KOplStructure);   // no nested DIALOG
  if (!dlgDialog) throw new OplError(KOplStructure);
  const def = dlgDialog;
  dlgDialog = null;                                   // consume (fns.lua:791-792)
  const r = await dlgRun(def);
  if (r < 0 || r === 27) return 0;                    // fns.lua:795-799
  return r;
}

// Opens the EPOC view synchronously (dvOpen may throw, e.g. an empty
// dCHOICE list - the promise then rejects like OpoLua's DIALOG).
function dlgRun(def) {
  return new Promise((resolve, reject) => {
    const a = {
      def: def,
      resolve: resolve,
      msg: null,
      saved: null,
      L: null,
      win: null,
      focus: -1,
      titlePressed: false,
      dragging: null,
      capture: null,
      popup: null,
    };
    dlgActive = a;
    try {
      dvOpen(a);
    } catch (e) {
      dlgActive = null;
      if (a.win != null) dvClose(a);
      reject(e);
    }
  });
}

function dlgFinish(result) {
  const a = dlgActive;
  if (!a) return;
  dlgActive = null;                    // stops the frame pump on its next tick
  if (a.popup) {
    dvPopupDestroy(a.popup);           // defensive: Esc/pen close the popup first
    a.popup = null;
  }
  if (a.win != null) dvClose(a);
  if (result > 0) {
    for (const item of a.def.items) {
      if (typeof item.variable !== "function") continue;
      if (item.type === "choice") {
        item.variable(item.index);
      } else if (item.type === "time") {
        let v = item.value;
        if (!(item.timeFlags & KDTimeWithSeconds)) v = Math.floor(v / 60) * 60;
        item.variable(v);
      } else if (item.type === "checkbox") {
        item.variable(item.value);                     // KTrue/KFalse
      } else {
        item.variable(item.value);                     // edit
      }
    }
  }
  a.resolve(result);
}

function dlgPress(button) {
  const a = dlgActive;
  if (!a) return;
  const code = dlgResultCode(button.key);
  if (code <= 0) {
    dlgFinish(code);                                   // OpoLua: <=0 skips canDismiss
    return;
  }
  // canDismiss (dialog.lua:2434): a failed check leaves the dialog open;
  // dlgValidate has already printed the message via gIPRINT.
  if (dlgValidate()) dlgFinish(code);
}

// Dismiss-time validation (DialogWindow:canDismiss -> item:canLoseFocus,
// dialog.lua:2434-2441): every item must agree to leave; a failed check
// leaves the dialog open with the message already printed via gIPRINT.
function dlgValidate() {
  const a = dlgActive;
  if (!a) return true;
  a.msg = null;
  for (const item of a.def.items) {
    if (!dlgItemCanLoseFocus(item, a)) return false;
  }
  return true;
}

// ----------------------------------------------------------------------------
// Keyboard (events.js routes browser keys here while dlgActive is set;
// headless tests call it directly)
// ----------------------------------------------------------------------------

// Returns true if the key was consumed by the dialog. Order mirrors
// DialogWindow:processEvent (dialog.lua:2376-2451): button shortcuts, the
// focussed item, Esc, Up/Down focus wrap, Enter-without-buttons. The 3rd
// argument is ignored (kept for existing call sites).
function dlgHandleKey(k, mods, typing) {
  const a = dlgActive;
  if (!a) return false;
  // While a choice popup is open its menu loop owns the keyboard
  // (runMenuEventLoop, menu.lua:560): every key goes to dvPopupKey and the
  // dialog itself sees nothing until the popup closes.
  if (a.popup) {
    dvPopupKey(a.popup, k);
    return true;
  }
  const buttons = a.def.buttons || [];
  for (const b of buttons) {
    if (dlgButtonMatches(b, k, mods, typing)) {
      dlgPress(b);
      return true;
    }
  }
  if (dvItemKey(a, k, mods)) return true;
  if (k === 27) {                                      // Esc (dialog.lua:2414)
    dlgFinish(0);
    return true;
  }
  if (mods === 0 && (k === KKeyUpArrow32 || k === KKeyDownArrow32) &&
      a.focus >= 0) {
    dvMoveFocusWrap(a, k === KKeyUpArrow32 ? -1 : 1);
    return true;
  }
  if (k === 13 && !a.def.buttons) {                    // Enter, no buttons
    if (dlgValidate()) {                               // canDismiss
      const ret = a.focus < 0 ? 1 : a.focus + 1 + (a.L.hasTitle ? 1 : 0);
      dlgFinish(ret);
    }
    return true;
  }
  return false;
}

// OpoLua Button:handleKeyPress (dialog.lua:2161).
function dlgButtonMatches(b, k, mods, typing) {
  const shortcut = dlgGetShortcut(b.key);
  if (shortcut < 32) {
    return shortcut === k;                             // any modifiers OK
  }
  const absKey = b.key < 0 ? -b.key : b.key;
  const required = (shortcut === 32 || (absKey & 0x200) !== 0) ? 0 : KModOpl.control;
  let kk = k;
  if ((mods & KModOpl.control) && kk < 32) kk += 0x40; // massage Ctrl-letter
  return mods === required && (kk & ~0x20) === (shortcut & ~0x20);
}

// OPL keycode from a browser keydown: evKeycodeFromDOM's mapping (raw
// unicode - unshifted letters arrive lowercase, like oplUnicodeToKeycode)
// plus Delete and the Ctrl-letter -> 1..26 keypress form the dialogs need
// for Ctrl+<letter> button shortcuts (oplModifiedKeycode, oplfns.c:422).
function dlgKeycodeFromDOM(e) {
  const k = e.key;
  if (k.length === 1) {
    if (e.ctrlKey && !e.altKey) {
      const up = k.toUpperCase();
      if (up >= "A" && up <= "Z") return up.charCodeAt(0) - 64;  // Ctrl-A -> 1
    }
    const c = k.charCodeAt(0);
    if (c >= 0x20 && c <= 0x7E && k !== "`") return c;
    if (k === "\u00A3") return 163;   // pound
    if (k === "\u20AC") return 128;   // euro
    return 0;
  }
  switch (k) {
    case "Enter": return 13;
    case "Escape": return 27;
    case "Backspace":
    case "Delete": return 8;
    case "Tab": return 9;
    case "ArrowLeft": return 4103;
    case "ArrowRight": return 4104;
    case "ArrowUp": return 4105;
    case "ArrowDown": return 4106;
    case "Home": return 4098;
    case "End": return 4099;
    case "PageUp": return 4100;
    case "PageDown": return 4101;
    default: return 0;                // Alt itself, F-keys, Dead, IME ...
  }
}

// Dialog modifier mask (evDOMMods without CapsLock: the browser already
// applies caps to e.key, and OpoLua dialog modifiers never carry it here).
function dlgModsFromDOM(e) {
  let m = 0;
  if (e.shiftKey) m |= KModOpl.shift;
  if (e.ctrlKey) m |= KModOpl.control;
  if (e.altKey) m |= KModOpl.fn;
  return m;
}

// ----------------------------------------------------------------------------
// Time helpers (24-hour HH:MM part editor: DialogItemPartEditor +
// DialogItemEditTime, dialog.lua; flags 8 = KDTime24Hour only)
// ----------------------------------------------------------------------------

// DialogItemPartEditor:getValueAsString (dialog.lua:778-785): compose the
// display text from the parts (prefix + value) - item.text is a mirror the
// tests and messages read; the parts stay the source of truth.
function dlgTimeCompose(item) {
  let s = "";
  for (const p of item.parts) s += (p.prefix || "") + p.value;
  item.text = s;
}

// DialogItemEditTime:setTime (dialog.lua:1027-1050, 24-hour branch): pad
// each part from seconds. item.value keeps the RAW seconds (OPO's
// updateVariable recomputes getTime() at writeback instead, dialog.lua:
// 1158-1166 - our dlgFinish reads item.value, kept in sync here and in
// dlgValidateCurrentPart/dlgItemCanLoseFocus).
function dlgTimeSetSeconds(item, secs) {
  secs = Math.max(0, Math.floor(secs));
  item.parts[0].value = String(Math.floor(secs / 3600)).padStart(2, "0");
  item.parts[1].value = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
  item.value = secs;
  dlgTimeCompose(item);
}

// DialogItemEditTime:getTime (dialog.lua:1131-1148): seconds from parts.
// OPO's tonumber(nil) on an empty part would crash the nil compare in
// validateCurrentPart - map it to 0 here (quarantine, same as the
// digits-only canUpdate for time parts in dlgview.js).
function dlgTimeGetSeconds(item) {
  const h = parseInt(item.parts[0].value, 10);
  const m = parseInt(item.parts[1].value, 10);
  return (isNaN(h) ? 0 : h) * 3600 + (isNaN(m) ? 0 : m) * 60;
}

// DialogItemPartEditor:validateCurrentPart (dialog.lua:719-740): the part
// being left must parse and sit inside its min/max. Out-of-range clamps
// the part and fails the check (the message carries the RAW number,
// tostring(part.min), not the formatted text); success re-pads with the
// %02d format. Both paths recompose item.text and resync item.value.
function dlgValidateCurrentPart(item, a) {
  const part = item.parts[item.currentPart - 1];
  let n = parseInt(part.value, 10);
  if (isNaN(n)) n = 0;                   // OPO would compare nil and error
  let fail = null;
  if (part.min != null && n < part.min) {
    part.value = String(part.min).padStart(2, "0");
    fail = "Minimum allowed value is " + part.min;
  } else if (part.max != null && n > part.max) {
    part.value = String(part.max).padStart(2, "0");
    fail = "Maximum allowed value is " + part.max;
  } else {
    part.value = String(n).padStart(2, "0");          // string.format %02d
    dlgTimeCompose(item);
    item.value = dlgTimeGetSeconds(item);
    return true;
  }
  if (a) a.msg = fail;
  gIPRINT(fail, KBusyTopRight);
  dlgTimeCompose(item);
  item.value = dlgTimeGetSeconds(item);
  return false;
}

// DialogItemEditTime:canLoseFocus (dialog.lua:1093-1112): the current part
// first (DialogItemPartEditor:canLoseFocus), then the whole value against
// the item's min/max. The clamp runs setTime BEFORE the print, so the
// message shows the POST-clamp composed text (getValueAsString).
function dlgItemCanLoseFocus(item, a) {
  if (item.type !== "time") return true;
  if (!dlgValidateCurrentPart(item, a)) return false;
  const t = dlgTimeGetSeconds(item);
  const kind = (item.timeFlags & KDTimeDuration) ? "duration" : "time";
  let fail = null;
  if (t < item.min) {
    dlgTimeSetSeconds(item, item.min);
    fail = "Minimum allowed " + kind + " is " + item.text;
  } else if (t > item.max) {
    dlgTimeSetSeconds(item, item.max);
    fail = "Maximum allowed " + kind + " is " + item.text;
  } else {
    item.value = t;                     // synced mirror for dlgFinish
    return true;
  }
  if (a) a.msg = fail;
  gIPRINT(fail, KBusyTopRight);
  return false;
}

// ----------------------------------------------------------------------------
// Glob walk for the panel picker (was the dFILE radio list): recursive
// lsDir + fsIsDir + fsGlobToRegExp, canon sort.
// ----------------------------------------------------------------------------

function dlgCollectFiles(dir, glob) {
  const re = fsGlobToRegExp(glob);
  const out = [];
  const walk = d => {
    const entries = lsDir(d);
    if (!entries) return;
    for (const e of entries) {
      if (fsIsDir(e)) {
        walk(e);
      } else {
        const i = Math.max(e.lastIndexOf("\\"), e.lastIndexOf("/"));
        const base = i >= 0 ? e.slice(i + 1) : e;
        if (re.test(base)) out.push(e);
      }
    }
  };
  walk(dir);
  out.sort((a, b) => {
    const A = a.toUpperCase(), B = b.toUpperCase();
    return A < B ? -1 : A > B ? 1 : 0;
  });
  return out;
}
