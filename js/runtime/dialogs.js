/* ============================================================================
 * TRDLsim webport - js/runtime/dialogs.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * Lightweight HTML/JS dialog layer (user decision: not a port of OpoLua's
 * dialog.lua). Native <select>/<input>/buttons over the canvas; fidelity to
 * EPOC32 dialog chrome is deferred. OPL-facing d* / DIALOG semantics are
 * pinned from OpoLua (github.com/inseven/opolua - reference for behaviour):
 *   https://github.com/inseven/opolua/blob/main/LICENSE
 * - writebacks run only when DIALOG result > 0 (dialog.lua:2725)
 * - Esc key -> result 0 (dialog.lua:2391); negative button keys and 27 also
 *   become 0 in Dialog (fns.lua:795-799)
 * - getResultCode: sign * ((abs(key) & 0xFF) with A-Y uppercased to lower,
 *   Z excluded - OpoLua quirk dialog.lua:2132)
 * - dTIME clamps to [min,max] with an inline message (was gIPRINT)
 * - dFILE: radio list of glob matches (no folder/disk panes - only dFILE
 *   site PARSER.OPP:11 needs the panel .pnl files under PANEL; one panel
 *   since the 2026-12-01 prune)
 * Divergences (documented): no nested DIALOG; Enter with no buttons returns
 * 1 (not the focussed-item index); plain letter shortcuts are not stolen
 * from focused inputs; no 12-hour am/pm, NoHours, or Duration layout.
 *
 * By-ref pattern matches events.js: JS primitives are passed by value, the
 * setter closure is the by-ref (translator emits `dEDIT(txt, v => txt = v,
 * "Number", 15)` for OPL `dEDIT txt$,"Number",15`).
 *
 * Headless (node harness): dlgHasDOM() is false - no render, no key
 * listener; tests drive dlgActive.def.items + dlgPress/dlgFinish/
 * dlgHandleKey. DOM mode: overlay on document.body, keydown listener while
 * active (events.js guards keep keys out of evQueue).
 *
 * License: MIT (c) tomvand
 * ========================================================================== */

// OPL dialog flags (OpoLua const.lua) - only KDlgButRight affects layout here
const KTrue = -1;
const KFalse = 0;
const KDlgButRight = 1;
const KDTextAllowSelection = 0x400;
const KDTextLineBelow = 0x200;
const KDTextSeparator = 0x800;
const KDFileEditBox = 0x0001;
const KDFileAllowNullStrings = 0x0020;
const KDFileAllowWildCards = 0x0080;
const KDTimeWithSeconds = 1;
const KDTimeDuration = 2;
const KDTimeNoHours = 4;
const KDTime24Hour = 8;

// DOM dialog chrome (color palette, user 2026-11-22; faithful variant,
// tomvand 2026-11-28): the native white/grey of <select>/<input>/<button>
// maps onto the same window ink/bg/border the g* drawings use - derived
// from PAL (gfx.js) so the faithful variant turns the DOM dialogs EPOC
// white/black too. dlgApplyVariant() rebuilds the strings when the panel
// chooser picks a variant (applyPortVariant, trdlsim.js); until then they
// hold the modern defaults - the panel chooser itself renders before any
// choice and is exempt from faithful chrome (vibe/todo.md 2026-11-28).
// Only referenced from dlgRender, so the headless harness never sees them
// except the DLG_CTL defined-ness assert in the DOM smoke block.
let DLG_CTL, DLG_PANEL, DLG_SHADOW, DLG_TITLE, DLG_SEP,
    DLG_LINE, DLG_FILESET, DLG_MSG;

function dlgHex(rgb) {
  return "#" + rgb.map(v => v.toString(16).padStart(2, "0")).join("");
}

function dlgApplyVariant() {
  const white = dlgHex(PAL.white), black = dlgHex(PAL.black),
        dark = dlgHex(PAL.darkGrey), light = dlgHex(PAL.lightGrey),
        rgbaBlack = "rgba(" + PAL.black.join(",") + ",";
  DLG_CTL = "background:" + white + ";color:" + black +
            ";border:1px solid " + dark + ";";
  DLG_PANEL = "background:" + white + ";color:" + black +
              ";border:2px solid " + dark + ";";
  DLG_SHADOW = "box-shadow:4px 4px 0 " + rgbaBlack + "0.5);";
  DLG_TITLE = "border-bottom:1px solid " + light + ";";
  DLG_SEP = "border-top:1px solid " + light + ";";
  DLG_LINE = "1px solid " + light;
  DLG_FILESET = "margin:0;padding:4px;border:1px solid " + dark +
                ";color:" + black + ";";
  // Error text: the port's validation messages; EPOC had no red, so the
  // faithful variant prints them in black.
  DLG_MSG = (portVariant === "faithful" ? "color:#000000;" : "color:#a00;") +
            "min-height:1.2em;margin-bottom:4px;font-size:12px;";
}
dlgApplyVariant();

// dlgDialog: dialog under construction (dINIT..DIALOG). dlgActive: running
// dialog {def, resolve, msg, ...} | null. var (not let) so events.js can
// `typeof dlgActive` safely before this file's initialisers run.
var dlgDialog = null;
var dlgActive = null;
var dlgRadioSeq = 0;

function dlgHasDOM() {
  try { return !!document.createElement("div").style; } catch (_e) { return false; }
}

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

// Simplified file picker: recursive glob walk, radio list of matches (full
// paths as values, path relative to dir as labels - basenames collide).
function dFILE(value, variable, prompt, flags) {
  dlgRequireDialog();
  if ((flags & KDFileEditBox) !== 0) throw new OplError(KErrInvalidArgs);
  const path = value == null ? "" : String(value);
  const sep = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  const dir = sep >= 0 ? path.slice(0, sep + 1) : "";
  const glob = sep >= 0 ? path.slice(sep + 1) : path;
  const prompts = String(prompt == null ? "" : prompt).split(",").filter(c => c !== "");
  const files = dlgCollectFiles(dir, glob);
  let index = 1;
  if (files.length) {
    const hit = files.findIndex(f => f.toUpperCase() === path.toUpperCase());
    if (hit >= 0) index = hit + 1;          // specific file (no wildcard)
  } else {
    index = 0;
  }
  dlgDialog.items.push({
    type: "file",
    variable: variable,
    prompt: prompts[0] != null ? prompts[0] : String(prompt == null ? "" : prompt),
    flags: flags,
    dir: dir,
    paths: files,
    index: index,
    value: files.length ? files[index - 1] : null,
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

function dlgRun(def) {
  return new Promise(resolve => {
    dlgActive = {
      def: def,
      resolve: resolve,
      msg: null,
      msgEl: null,
      root: null,
      keyHandler: null,
    };
    if (dlgHasDOM()) dlgRender(dlgActive);
  });
}

function dlgFinish(result) {
  const a = dlgActive;
  if (!a) return;
  dlgActive = null;
  if (a.keyHandler) {
    document.removeEventListener("keydown", a.keyHandler, false);
    a.keyHandler = null;
  }
  if (a.root) {
    if (a.root.parentNode) a.root.parentNode.removeChild(a.root);
    a.root = null;
  }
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
      } else if (item.type === "file") {
        if (item.value != null) item.variable(item.value);
        else if (item.flags & KDFileAllowNullStrings) item.variable(item.dir || "");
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
  if (dlgValidate()) {
    dlgFinish(code);
  } else {
    dlgShowMsg();
  }
}

// Sync DOM -> item fields, then range/required checks. Sets a.msg and
// returns false to block dismissal (OpoLua canLoseFocus / canUpdate).
function dlgValidate() {
  const a = dlgActive;
  if (!a) return true;
  a.msg = null;
  for (const item of a.def.items) {
    if (item.type === "edit" && item.inputEl) {
      item.value = item.inputEl.value;
      if (item.len != null && item.value.length > item.len) {
        a.msg = "Maximum number of characters reached";
        return false;
      }
    } else if (item.type === "time" && item.inputEl) {
      const parsed = dlgParseTime(item.inputEl.value);
      item.value = parsed !== null ? parsed : 0;
    } else if (item.type === "choice" && item.inputEl) {
      item.index = item.inputEl.selectedIndex + 1;
    } else if (item.type === "checkbox" && item.inputEl) {
      item.value = item.inputEl.checked ? KTrue : KFalse;
    } else if (item.type === "file" && item.radios) {
      const checked = item.radios.find(r => r.checked);
      if (checked) {
        item.index = Number(checked.getAttribute("data-idx"));
        item.value = item.paths[item.index - 1];
      }
    }

    if (item.type === "time") {
      const t = item.value;
      if (t < item.min) {
        item.value = item.min;
        if (item.inputEl) item.inputEl.value = dlgFormatTime(item.min, item.timeFlags);
        const kind = (item.timeFlags & KDTimeDuration) ? "duration" : "time";
        a.msg = "Minimum allowed " + kind + " is " + dlgFormatTime(item.min, item.timeFlags);
        return false;
      }
      if (t > item.max) {
        item.value = item.max;
        if (item.inputEl) item.inputEl.value = dlgFormatTime(item.max, item.timeFlags);
        const kind = (item.timeFlags & KDTimeDuration) ? "duration" : "time";
        a.msg = "Maximum allowed " + kind + " is " + dlgFormatTime(item.max, item.timeFlags);
        return false;
      }
    }

    if (item.type === "file") {
      if (!item.paths.length && !(item.flags & KDFileAllowNullStrings)) {
        a.msg = "No filename entered";                // dialog.lua:1883
        return false;
      }
      if (!item.value && item.paths.length) {
        item.index = 1;
        item.value = item.paths[0];
      }
    }
  }
  return true;
}

function dlgShowMsg() {
  const a = dlgActive;
  if (a && a.msgEl) a.msgEl.textContent = a.msg || "";
}

// ----------------------------------------------------------------------------
// Keyboard (DOM listener wraps dlgHandleKey so headless tests can drive it)
// ----------------------------------------------------------------------------

function dlgOnKeydown(e) {
  if (!dlgActive) return;
  const k = dlgKeycodeFromDOM(e);
  const mods = dlgModsFromDOM(e);
  const tag = e.target && e.target.tagName;
  const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
  if (dlgHandleKey(k, mods, typing)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

// Returns true if the key was consumed by the dialog.
function dlgHandleKey(k, mods, typing) {
  const a = dlgActive;
  if (!a) return false;
  const buttons = a.def.buttons || [];
  for (const b of buttons) {
    if (dlgButtonMatches(b, k, mods, typing)) {
      dlgPress(b);
      return true;
    }
  }
  if (k === 27) {                                      // Esc (dialog.lua:2391)
    dlgFinish(0);
    return true;
  }
  if (k === 13) {
    if (!buttons.length) {                             // no buttons -> 1
      if (dlgValidate()) dlgFinish(1);
      else dlgShowMsg();
      return true;
    }
    return false;                                      // buttons without Enter: ignore
  }
  return false;
}

// OpoLua Button:handleKeyPress (dialog.lua:2161). typing = divergence: do
// not steal plain letter shortcuts from focused inputs (needed so dEDIT
// accepts text; game letter buttons never coexist with dEDIT anyway).
function dlgButtonMatches(b, k, mods, typing) {
  const shortcut = dlgGetShortcut(b.key);
  if (shortcut < 32) {
    return shortcut === k;                             // any modifiers OK
  }
  if (typing) return false;
  const absKey = b.key < 0 ? -b.key : b.key;
  const required = (shortcut === 32 || (absKey & 0x200) !== 0) ? 0 : KModOpl.control;
  let kk = k;
  if ((mods & KModOpl.control) && kk < 32) kk += 0x40; // massage Ctrl-letter
  return mods === required && (kk & ~0x20) === (shortcut & ~0x20);
}

function dlgKeycodeFromDOM(e) {
  const key = e.key;
  if (key === "Enter") return 13;
  if (key === "Escape") return 27;
  if (key === "Delete" || key === "Backspace") return 8;
  if (key === "Tab") return 9;
  if (key === " " || key === "Spacebar") return 32;
  if (key && key.length === 1) {
    if (e.ctrlKey && !e.altKey) {
      const up = key.toUpperCase();
      if (up >= "A" && up <= "Z") return up.charCodeAt(0) - 64;  // Ctrl-A -> 1
    }
    return key.toUpperCase().charCodeAt(0);
  }
  return 0;
}

function dlgModsFromDOM(e) {
  let m = 0;
  if (e.shiftKey) m |= KModOpl.shift;
  if (e.ctrlKey) m |= KModOpl.control;
  if (e.altKey) m |= KModOpl.fn;
  return m;                                            // no CapsLock (documented)
}

// ----------------------------------------------------------------------------
// Time helpers (HH:MM[:SS] <-> seconds; game uses 24-hour, no seconds)
// ----------------------------------------------------------------------------

function dlgParseTime(str) {
  if (str == null || str === "") return null;
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(str));
  if (!m) return null;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (m[3] !== undefined ? +m[3] : 0);
}

function dlgFormatTime(t, timeFlags) {
  t = Math.max(0, Math.floor(t));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const hh = String(h).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  if (timeFlags & KDTimeWithSeconds) {
    return hh + ":" + mm + ":" + String(s).padStart(2, "0");
  }
  return hh + ":" + mm;
}

// ----------------------------------------------------------------------------
// dFILE: recursive glob walk (lsDir + fsIsDir + fsGlobToRegExp), canon sort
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

// ----------------------------------------------------------------------------
// DOM render (browser only; headless skips - tests poke dlgActive directly)
// ----------------------------------------------------------------------------

function dlgRender(a) {
  const def = a.def;
  const root = document.createElement("div");
  // chrome colors are PAL-derived (dlgApplyVariant above) so the faithful
  // variant turns the DOM dialogs EPOC white/black too (user 2026-11-28);
  // #a00 error red stays modern-only - faithful prints messages black.
  // No darkening scrim behind dialogs (tomvand 2026-11-28): he preferred
  // the page as it looked dimmed by the old scrim, so the page fill was
  // set to that composite colour (build.py #63635e) instead and the root
  // stays transparent - the page/canvas shows through unchanged.
  root.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;" +
    "display:flex;align-items:center;justify-content:center;" +
    "z-index:1000;font:14px sans-serif;";
  const panel = document.createElement("div");
  panel.style.cssText = DLG_PANEL +
    "min-width:300px;max-width:90%;max-height:90%;overflow:auto;padding:10px;" +
    DLG_SHADOW;
  root.appendChild(panel);

  if (def.title) {
    const title = document.createElement("div");
    title.textContent = def.title;
    title.style.cssText = "font-weight:bold;margin-bottom:8px;" +
      DLG_TITLE + "padding-bottom:4px;";
    panel.appendChild(title);
  }

  const itemsEl = document.createElement("div");
  itemsEl.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-bottom:8px;";
  panel.appendChild(itemsEl);

  const radioName = "dlgfile" + (++dlgRadioSeq);

  for (const item of def.items) {
    if (item.type === "separator") {
      const hr = document.createElement("hr");
      hr.style.cssText = "border:none;" + DLG_SEP + "margin:2px 0;";
      itemsEl.appendChild(hr);
      continue;
    }

    if (item.type === "text") {
      const div = document.createElement("div");
      if (item.prompt != null) {
        const p = document.createElement("span");
        p.textContent = item.prompt;
        p.style.cssText = "display:inline-block;min-width:110px;font-weight:bold;";
        const v = document.createElement("span");
        v.textContent = item.value != null ? String(item.value) : "";
        div.appendChild(p);
        div.appendChild(v);
      } else {
        div.textContent = item.value != null ? String(item.value) : "";
        div.style.textAlign = ["left", "right", "center"][item.align] || "left";
      }
      if (item.lineBelow) div.style.borderBottom = DLG_LINE;
      itemsEl.appendChild(div);
      continue;
    }

    if (item.type === "choice") {
      const row = document.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:center;";
      const p = document.createElement("span");
      p.textContent = item.prompt != null ? item.prompt : "";
      p.style.cssText = "min-width:110px;font-weight:bold;";
      const sel = document.createElement("select");
      item.choices.forEach((c, i) => {
        const opt = document.createElement("option");
        opt.value = String(i + 1);
        opt.textContent = c;
        if (i + 1 === item.index) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener("change", () => { item.index = sel.selectedIndex + 1; });
      sel.style.cssText = DLG_CTL;
      item.inputEl = sel;
      row.appendChild(p);
      row.appendChild(sel);
      itemsEl.appendChild(row);
      continue;
    }

    if (item.type === "edit") {
      const row = document.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:center;";
      const p = document.createElement("span");
      p.textContent = item.prompt != null ? item.prompt : "";
      p.style.cssText = "min-width:110px;font-weight:bold;";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.value = item.value;
      if (item.len != null) inp.maxLength = item.len;
      inp.style.cssText = "flex:1;" + DLG_CTL;
      item.inputEl = inp;
      row.appendChild(p);
      row.appendChild(inp);
      itemsEl.appendChild(row);
      continue;
    }

    if (item.type === "time") {
      const row = document.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:center;";
      const p = document.createElement("span");
      p.textContent = item.prompt != null ? item.prompt : "";
      p.style.cssText = "min-width:110px;font-weight:bold;";
      const inp = document.createElement("input");
      inp.type = "time";
      inp.value = dlgFormatTime(item.value, item.timeFlags);
      if (!(item.timeFlags & KDTimeWithSeconds)) inp.step = 60;
      inp.min = dlgFormatTime(item.min, item.timeFlags);
      inp.max = dlgFormatTime(item.max, item.timeFlags);
      inp.style.cssText = DLG_CTL;
      item.inputEl = inp;
      row.appendChild(p);
      row.appendChild(inp);
      itemsEl.appendChild(row);
      continue;
    }

    if (item.type === "checkbox") {
      const row = document.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:center;";
      const inp = document.createElement("input");
      inp.type = "checkbox";
      inp.checked = item.value !== KFalse && item.value != null;
      inp.addEventListener("change", () => {
        item.value = inp.checked ? KTrue : KFalse;
      });
      item.inputEl = inp;
      const p = document.createElement("span");
      p.textContent = item.prompt != null ? item.prompt : "";
      row.appendChild(inp);
      row.appendChild(p);
      itemsEl.appendChild(row);
      continue;
    }

    if (item.type === "file") {
      const fs = document.createElement("fieldset");
      fs.style.cssText = DLG_FILESET;
      const leg = document.createElement("legend");
      leg.textContent = item.prompt || "File";
      fs.appendChild(leg);
      item.radios = [];
      item.paths.forEach((p, i) => {
        const lab = document.createElement("label");
        lab.style.cssText = "display:block;";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = radioName;
        radio.setAttribute("data-idx", String(i + 1));
        if (i + 1 === item.index) radio.checked = true;
        radio.addEventListener("change", () => {
          if (radio.checked) {
            item.index = i + 1;
            item.value = p;
          }
        });
        const txt = document.createElement("span");
        txt.textContent = p.slice(item.dir.length);   // relative under dir
        lab.appendChild(radio);
        lab.appendChild(txt);
        fs.appendChild(lab);
        item.radios.push(radio);
      });
      itemsEl.appendChild(fs);
      continue;
    }
  }

  const msgEl = document.createElement("div");
  msgEl.style.cssText = DLG_MSG;
  a.msgEl = msgEl;
  panel.appendChild(msgEl);

  const btnRow = document.createElement("div");
  btnRow.style.cssText = "display:flex;gap:8px;justify-content:" +
    ((def.flags & KDlgButRight) ? "flex-end" : "flex-start") + ";";
  for (const b of def.buttons || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = b.text;
    btn.style.cssText = DLG_CTL + "font:inherit;cursor:pointer;padding:2px 10px;";
    btn.addEventListener("click", () => dlgPress(b));
    btnRow.appendChild(btn);
  }
  panel.appendChild(btnRow);

  document.body.appendChild(root);
  a.root = root;
  a.keyHandler = dlgOnKeydown;
  document.addEventListener("keydown", dlgOnKeydown, false);
  const first = root.querySelector("input,select,button");
  if (first) first.focus();
}
