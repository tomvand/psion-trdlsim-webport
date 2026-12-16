#!/usr/bin/env node
/* ============================================================================
 * TRDLsim webport - tools/panelcheck.js
 *
 * Headless panel validator + preview (vibe/todo.md O2). Loads the built page
 * (dist/index.html), runs its runtime, then parses and links ONE .pnl panel
 * without any dialogs, printing every parser/link diagnostic with its source
 * line number. Optionally writes the rendered panel bitmap as a PNG.
 *
 * Usage (paths resolve against the current directory; the panel must live
 * inside the repo; dist/index.html must exist - run python3 build.py first):
 *   node tools/panelcheck.js PANEL/Tilburg/Tilburg.pnl
 *   node tools/panelcheck.js PANEL/Tilburg/Tilburg.pnl --png tmp/tilburg.png
 *
 * Exit codes: 0 = no problems, 1 = problems/crash/PNG failure,
 *             2 = usage/IO (missing dist, bad panel path, bad flags).
 *
 * How it works:
 *   - sets globalThis.__panelcheck BEFORE evaluating the page bundle, so
 *     js/smoke.js skips the harness suite and the browser boot and
 *     __spikeDone resolves immediately with {mode:"panelcheck"};
 *   - extracts every inline <script> of dist/index.html and runs them in ONE
 *     shared scope via vm.runInThisContext (browser shims from
 *     tools/pageshim.js, shared with tmp/spikeharness/run.js);
 *   - replaces PRINT with a recorder (every parse/link diagnostic goes
 *     through it) and GET with an instant resolve (error prompts need no
 *     keypress headless);
 *   - mirrors TRDLsim()'s pre-openpanel state: loadAssets, fresh lists and
 *     devices, the panel window + background (trdlsim.js), then
 *     applyPortVariant(1) = Modern, the panel picker's default;
 *   - injects the panel's directory (.pnl/.sub/.ttb, latin1 like build.py)
 *     into the page's embedded virtual filesystem (EMBEDDED_FS/fsCase/fsDirs,
 *     js/runtime/fs.js) under its repo-relative backslash key;
 *   - runs parsepanel_v02 or parsepanel_v01 (version from the first line,
 *     like openpanel) then linkallobjects; source line numbers arrive via
 *     the globalThis.__pcLine hook (js/parser.js). Blank lines are not
 *     counted - faithful to the original's line_number% (PARSER.OPP), and
 *     no shipped panel contains one.
 *
 * Report: PROBLEM-class messages (Invalid/Warning/not found/conflict/
 * Parse error/There were errors/...) plus their indented 'command args'
 * detail lines and, after "Parse error!", the offending line + ERR$/ERRX$;
 * ordinary chatter (comments, "Loading panel...", "Linking...") is dropped.
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * No external projects used for this file; the emulated runtime it drives
 * translates OPL semantics from OpoLua (MIT):
 *   https://github.com/inseven/opolua/blob/main/LICENSE
 * License: MIT (c) tomvand (provisional)
 * ========================================================================== */
"use strict";

const fs = require("fs");
const vm = require("vm");
const path = require("path");
const { installGlobals, extractScripts, encodePNG } = require("./pageshim.js");

const ROOT = path.resolve(__dirname, "..");
const GAME_ROOT = "D:\\programmas\\TRDLsim\\";   // fs.js: drive + FS_ROOT prefix
const FS_SUFFIXES = new Set([".pnl", ".sub", ".ttb"]);
const PAGE_PATH = path.join(ROOT, "dist", "index.html");

// Report selection over the captured PRINT stream (js/parser.js diagnostics,
// js/trdlsim.js linkallobjects). No /g: .test must stay stateless.
const PROBLEM = /Invalid:|Warning:|not found|conflict|Parse error|There were errors|not a valid|Error opening|^ERROR /;
const CONTEXT = /^\s+'/;                         // the 'command args' detail line
const NO_LINE = /^There were errors/;            // end-of-file/link summary: no location
const PARSE_ERR_TAIL = 3;                        // offending line + ERR$ + ERRX$

// TRDLsim()'s pre-openpanel state (trdlsim.js), minus RANDOMIZE/clock: the
// lists, devices and panel window parse + link touch. One vm script so the
// assignments hit the page's global-lexical lets.
const PREAMBLE = [
  "sigsperframe = 1;",
  "alarm_nr = 900001;",
  "circuitlist = createlist();",
  "junctionlist = createlist();",
  "activejnlist = createlist();",
  "signallist = createlist();",
  "berthlist = createlist();",
  "trainlist = createlist();",
  "ttblist = createlist();",
  "dirlocklist = createlist();",
  "stocklist = createlist();",
  "failuredevice = createfailuredevice();",
  "scoredevice = createscore();",
  "trainmanager = createtrainmanager();",
  "panel_window = gCREATE(0, 0, 640, 240, 1, 1);",
  "gCOLORBACKGROUND(...PAL.rasterBg);",
  "gCOLOR(...PAL.rasterBg);",
  "gAT(0, 0);",
  "gFILL(SCREEN_W, SCREEN_H);",
].join("\n");

// DIRCHANGE topology check (run in page scope after linkallobjects): every
// mirrored edge must be covered by DIRCHANGE on the circuit, and every
// DIRCHANGE circuit must own exactly such an edge. Pure topology via
// edgeismirror (js/circuit.js); warning 1 is name-based so it also fires
// when the link pass rejected the edge (no backlink written).
const DIRCHANGE_WARNINGS = `
(function () {
  const seen = new Set();
  const num = circuitlist.length;
  for (let i = 0; i < num; i += 1) {
    const c = circuitlist[i];
    if (c.type !== TYPE_CIRCUIT) continue;
    for (let j = DIR_UP; j <= DIR_DN; j += 1) {
      const name = c.connect_name[j];
      if (name === "") continue;
      const c2 = getcircuitbyname(name);
      if (c2 === null || c2 === c) continue;
      if (c2.connect_name[j] !== c.name) continue;   // not the same slot
      if (c.dirchange === 1 || c2.dirchange === 1) continue;
      const key = c.name < c2.name ? c.name + "|" + c2.name
                                   : c2.name + "|" + c.name;
      if (seen.has(key)) continue;
      seen.add(key);
      PRINT("Warning: " + c.name + " <-> " + c2.name +
            " use the same connect slot on both sides but neither has DIRCHANGE");
    }
  }
  for (let i = 0; i < num; i += 1) {
    const c = circuitlist[i];
    if (c.type !== TYPE_CIRCUIT || c.dirchange !== 1) continue;
    let mirror = 0;
    for (let j = DIR_UP; j <= DIR_DN && !mirror; j += 1) {
      const n = c.connect[j];
      if (n !== null && edgeismirror(c, n)) mirror = 1;
    }
    for (let k = 0; k < junctionlist.length && !mirror; k += 1) {
      if (edgeismirror(c, junctionlist[k])) mirror = 1;
    }
    if (!mirror) {
      PRINT("Warning: " + c.name + " has DIRCHANGE but no mirrored edge");
    }
  }
})();
`;

function die(code, msg) {
  if (msg) console.error("panelcheck: " + msg);
  if (code === 2) console.error("usage: node tools/panelcheck.js <panel.pnl> [--png out.png]");
  process.exit(code);
}

// Repo-relative dir of rel as a backslash key prefix ("" at the repo root).
function keyDirOf(rel) {
  const cut = rel.lastIndexOf(path.sep);
  const dir = cut >= 0 ? rel.slice(0, cut) : "";
  return dir ? dir.split(path.sep).join("\\") + "\\" : "";
}

// Everything the panel's directory contributes to the virtual FS (INCLUDE
// reads .sub next to the .pnl; .ttb rides along for future timetable checks).
function collectPanelFiles(dirAbs, keyDir, out) {
  for (const name of fs.readdirSync(dirAbs)) {
    const abs = path.join(dirAbs, name);
    if (fs.statSync(abs).isDirectory()) {
      collectPanelFiles(abs, keyDir + name + "\\", out);
    } else if (FS_SUFFIXES.has(path.extname(name).toLowerCase())) {
      out.push({ key: keyDir + name, data: fs.readFileSync(abs, "latin1") });
    }
  }
}

async function main() {
  // --- arguments ---------------------------------------------------------
  const argv = process.argv.slice(2);
  let panelArg = null, pngArg = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--png") {
      if (i + 1 >= argv.length) die(2, "--png needs an output path");
      pngArg = argv[++i];
    } else if (a.startsWith("--")) {
      die(2, "unknown option " + a);
    } else if (panelArg === null) {
      panelArg = a;
    } else {
      die(2, "unexpected argument " + a);
    }
  }
  if (panelArg === null) die(2, null);

  // --- panel path --------------------------------------------------------
  const panelAbs = path.resolve(panelArg);
  let st = null;
  try { st = fs.statSync(panelAbs); } catch (_e) { st = null; }
  if (!st || !st.isFile()) die(2, "no such file: " + panelArg);
  const rel = path.relative(ROOT, panelAbs);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    die(2, "panel must live inside the repo: " + panelAbs);
  }
  if (path.extname(panelAbs).toLowerCase() !== ".pnl") {
    die(2, "not a .pnl file: " + panelArg);
  }
  const key = rel.split(path.sep).join("\\");
  const gameFile = GAME_ROOT + key.slice(0, -4);   // openpanel strips ".pnl" too
  const panelRaw = fs.readFileSync(panelAbs, "latin1");
  const firstLine = (panelRaw.split("\n", 1)[0] || "").replace(/\r$/, "");
  const v02 = firstLine.toUpperCase() === "TRDLSIM V0.2";   // openpanel's test

  // --- page bundle -------------------------------------------------------
  if (!fs.existsSync(PAGE_PATH)) {
    die(2, "dist/index.html not found - run python3 build.py first");
  }
  const html = fs.readFileSync(PAGE_PATH, "utf8");
  globalThis.__panelcheck = true;              // js/smoke.js: skip suite + boot
  installGlobals(html);
  vm.runInThisContext(extractScripts(html), { filename: PAGE_PATH });

  // The smoke IIFE resolves {mode:"panelcheck"} without running anything.
  const done = globalThis.__spikeDone;
  if (done === undefined) throw new Error("page did not define globalThis.__spikeDone");
  const result = await Promise.race([
    Promise.resolve(done),
    new Promise((_res, rej) =>
      setTimeout(() => rej(new Error("__spikeDone pending after 30s")), 30000)),
  ]);
  if (result && result.ok === false) {
    throw new Error(result.error || "page reported failure");
  }

  // --- message capture ---------------------------------------------------
  const msgs = [];
  globalThis.PRINT = function () {
    let text = "";
    for (let i = 0; i < arguments.length; i++) text += String(arguments[i]);
    text = text.replace(/\x07/g, "");           // BEL is non-printing
    if (text.trim() !== "") msgs.push({ line: globalThis.__pcLine | 0, text: text });
  };
  globalThis.GET = () => Promise.resolve();    // error prompts: no keypress
  globalThis.__pcLine = 0;

  // --- boot the parser's world (TRDLsim() without the dialogs) -----------
  await globalThis.loadAssets();
  vm.runInThisContext(PREAMBLE, { filename: "panelcheck:preamble" });
  globalThis.applyPortVariant(1);              // Modern = the picker's default

  // --- inject the panel directory into the embedded virtual FS -----------
  const files = [];
  collectPanelFiles(path.dirname(panelAbs), keyDirOf(rel), files);
  const refs = vm.runInThisContext("({fs: EMBEDDED_FS, case: fsCase, dirs: fsDirs})");
  for (const f of files) {
    refs.fs[f.key] = f.data;                              // on-disk beats embedded
    refs.case.set(f.key.toLowerCase(), f.key);
    const slash = f.key.lastIndexOf("\\");
    if (slash > 0) {
      const d = f.key.slice(0, slash);
      if (!refs.dirs.has(d.toLowerCase())) refs.dirs.set(d.toLowerCase(), d);
    }
  }

  // --- parse + link ------------------------------------------------------
  let stopped = false, crash = null;
  try {
    globalThis.__pcLine = 0;
    if (v02) await globalThis.parsepanel_v02(gameFile);
    else await globalThis.parsepanel_v01(gameFile);
    globalThis.__pcLine = 0;                   // link diagnostics: no source line
    await globalThis.linkallobjects();
    // DIRCHANGE topology warnings: PRINT only, so the report sees them with
    // __pcLine = 0 (no source line).
    vm.runInThisContext(DIRCHANGE_WARNINGS, { filename: "panelcheck:dirchange" });
  } catch (e) {
    // STOP() from parseerr/read-error: the diagnostics are already captured.
    // OplStop is a global-lexical class (globalThis.OplStop is undefined).
    let stopCtor = null;
    try { stopCtor = vm.runInThisContext("OplStop"); } catch (_e) { /* absent */ }
    if ((stopCtor && e instanceof stopCtor) ||
        (e && e.constructor && e.constructor.name === "OplStop")) {
      stopped = true;
    } else {
      crash = e;
    }
  }

  // --- report ------------------------------------------------------------
  console.log("panelcheck: " + key + (v02 ? " (v0.2)" : " (v0.1)"));
  let problems = 0, prevProblem = false, tail = 0;
  for (const m of msgs) {
    const isProblem = PROBLEM.test(m.text);
    const include = isProblem || tail > 0 || (prevProblem && CONTEXT.test(m.text));
    if (m.text === "Parse error!") tail = PARSE_ERR_TAIL;
    else if (tail > 0) tail -= 1;
    prevProblem = isProblem || (prevProblem && CONTEXT.test(m.text));
    if (!include) continue;
    problems += 1;
    const at = m.line > 0 && !NO_LINE.test(m.text) ? "line " + m.line + ": " : "";
    console.log(at + m.text);
  }
  console.log(problems > 0 ? "FAILED - " + problems + " problem message(s)"
                           : "OK - no problems");

  let exitCode = problems > 0 || stopped || crash ? 1 : 0;

  // --- optional preview (also written when the parse failed) -------------
  if (pngArg) {
    try {
      const win = vm.runInThisContext("contexts.get(panel_window)");
      if (!win || !win.canvas) throw new Error("no panel window");
      const png = encodePNG(win.canvas.width, win.canvas.height, win.canvas._buf);
      const outAbs = path.resolve(pngArg);
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      fs.writeFileSync(outAbs, png);
      console.log("wrote " + pngArg + " (" + win.canvas.width + "x" + win.canvas.height + ")");
    } catch (e) {
      console.error("panelcheck: png failed: " + ((e && e.message) || e));
      exitCode = 1;
    }
  }

  if (crash) {
    console.error("panelcheck: crash: " + ((crash && crash.stack) || crash));
    exitCode = 1;
  }
  process.exit(exitCode);
}

main().catch(e => {
  console.error("panelcheck: " + ((e && e.stack) || e));
  process.exit(1);
});
