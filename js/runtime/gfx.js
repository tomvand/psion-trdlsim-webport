/* ============================================================================
 * TRDLsim webport - js/runtime/gfx.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * EPOC32 graphics runtime: window system + the g* primitives used by TRDLsim.
 * Extracted from the Phase 0 renderer spike (dev.html), which was verified
 * headless (see tmp/spikeharness/run.js) against the real panel
 * scene.  Semantics are pinned from OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - the
 *   EPOC32-faithful reimplementation, behaviour translated not copied;
 *   the important decisions:
 *
 *   - gPRINT uses baseline coords: text top = y - font.ascent.
 *   - gPRINTB fills [pos.x, pos.y-ascent-top, width, top+texth+bottom] with
 *     the background colour (KgModeClear) then draws text; pos unchanged.
 *     align: 1=right, 2=left, 3=centre (align 0/undefined behaves as left).
 *     NOTE: these gPRINTB align constants differ from the game's own
 *     TEXT_ALIGN_* constants (1=left) - the sources pass literal numbers.
 *   - gCOPY modes: 0=set(OR) 1=clear(AND NOT) 2=invert(XOR) 3=replace.
 *     TRDLsim only ever passes mode 3 (verified across all sources); other
 *     modes are quarantined with a throw.
 *   - gAT/gMOVE move the drawing position; gCOPY draws at the position and
 *     does NOT advance it (only gPRINT advances pos.x by text width).
 *   - gBORDER/gXBORDER 9-slice: inset = min(min(w,h)/3, 11) (Border.swift),
 *     pattern files named "%05X" of btype; interior transparent.
 *     gBORDER 0 -> 00000.png (thin frame); gIPRINT box uses
 *     gXBORDER(2,0x94) -> 20094.png.
 *   - gORDER(id,pos): pos is a rank, 1=topmost (KgRankForeground),
 *     32767=background; after removing the window from the z-order it is
 *     reinserted at index (n - pos) with n = length after reinsertion.
 *   - Bold = double strike (glyph drawn at x and x+1, advance chw+1).
 *     Mono (style 16) = all glyphs advance by width of 'O'.
 *     DoubleHeight (style 8) = each glyph row drawn twice.
 *     Italic (style 32) = OpoLua's Lua path does not shear glyphs; native
 *     backends may. 1px top-half shear here is an approximation.
 *   - Text glyph source rect: (ch%32)*maxwidth, (ch/32)*charh in the atlas;
 *     font PNGs are 1-bit (0=black glyph, 1=white bg) -> alpha mask, glyph
 *     pixels drawn in the current colour, background pixels transparent.
 *   - New windows/bitmap contexts erase to the window background: white on
 *     EPOC, retinted to #a1a395 by the color palette (user 2026-11-22).
 *     The faithful/modern variant switch (applyPortVariant, trdlsim.js)
 *     swaps PAL between the retinted palette and the EPOC white/black one.
 *   - Default/window font: KFontArialNormal15; gFONT 4 -> KFontCourierNormal8
 *     (FontAliases); iprint/busy windows use KFontArialNormal15.
 *   - drawInfoPrint (gIPRINT/BUSY box): winHeight=23, cornerInset=5,
 *     inset=6; corners 0=TL 1=BL 2=TR 3=BR; black fill + gXBORDER(2,0x94)
 *     + white Arial15 at (6, 4+ascent) with gPRINTCLIP to w-12.
 *   - Compositing: windows are offscreen buffers; flushGraphics() paints the
 *     z-order onto the screen canvas once per frame (auto-flush model -
 *     gUPDATE is a no-op; the frame pump in events.js calls flushGraphics).
 *
 * Drawing is clipped to the window rect (canvas clip) and is integer pixel,
 * nearest-neighbour, source-over (EPOC has no filters; sprite/border pixels
 * are opaque or binary-alpha, so over == the device result).
 *
 * OPL procedure names are kept verbatim (gCOPY, gPRINT, gIPRINT, ...);
 * OPL case-insensitivity: sources write these in lower/mixed case.
 * License: MIT (c) tomvand
 * ========================================================================== */

// Virtual screen size. The Series 5 screen is 640x240 (layout math exact);
// Modern dynamic viewport (user 2026-12-01, vibe/todo.md item 2) makes the
// #screen canvas element leading: setViewportSize grows/shrinks SCREEN_W/H
// (and the canvas backing) to the element's CSS box with
// scale = min(2, cssW/640, cssH/240) - at >=1280px CSS width the pixels
// stay 200% and the world grows, below that the world stays 640 wide and
// the scale drops; the height term keeps the world >=640x240 so a short
// window lowers the scale instead of scrolling. Faithful keeps the fixed
// 640x240 (applyPortVariant never enables dynamicViewport there).
let SCREEN_W = 640, SCREEN_H = 240;
let dynamicViewport = false;          // Modern: canvas element leads the size

// setViewportSize(cssW, cssH): size the world to the canvas CSS box.
// Re-anchors the console/telephone/score/clock overlays (position-only
// gSETWIN - their buffers keep their content, gfx.js gSETWIN) and
// re-clamps the panel scroll; a panel not bigger than the visible slice
// pins that axis at 0 (a grown viewport can outgrow the panel - Tilburg
// is 1676x200 - and the plain clamp would slide it off-screen). Headless
// never lands here with a different size: the harness rect is exactly
// 2x640x240, so syncViewportToCanvas computes 640x240 and returns early.
function setViewportSize(cssW, cssH) {
  const scale = Math.min(2, cssW / 640, cssH / 240);
  const w = Math.max(640, Math.round(cssW / scale));
  const h = Math.max(240, Math.round(cssH / scale));
  if (w === SCREEN_W && h === SCREEN_H) return;
  SCREEN_W = w;
  SCREEN_H = h;
  const scr = document.getElementById("screen");
  if (scr) { scr.width = w; scr.height = h; }   // backing resize clears (browser + harness)
  reanchorOverlays();                           // console.js (no-op before it ran)
  if (panel_window) scrollpanel(0, 0);          // view.js: re-clamp view + berths
}

// syncViewportToCanvas: measure the #screen element - its layout box is
// leading, so future top-row divs (console/telephone as DOM) shrink it and
// the world follows. Modern only; browser/harness provide the rect.
function syncViewportToCanvas() {
  if (!dynamicViewport) return;
  const scr = document.getElementById("screen");
  if (!scr || typeof scr.getBoundingClientRect !== "function") return;
  const r = scr.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  setViewportSize(r.width, r.height);
}

// attachViewportObserver: live resize tracking for the canvas element
// (browser only - headless has neither ResizeObserver nor window). The
// variant is chosen once, so a single attach ever happens; the boolean
// also covers the "no API here" case without retrying.
let viewportObserver = false;
function attachViewportObserver() {
  if (viewportObserver) return;
  viewportObserver = true;
  if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
  const scr = document.getElementById("screen");
  if (!scr) return;
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => syncViewportToCanvas()).observe(scr);
  } else if (typeof window === "object" && typeof window.addEventListener === "function") {
    window.addEventListener("resize", syncViewportToCanvas);
  }
}

// ============================================================================
// Port variant palette (tomvand 2026-11-28, vibe/todo.md): "modern" (default)
// = the color rasters + retinted greys; "faithful" = the original 4-level
// EPOC grayscale rasters on a white screen with EPOC ink. Chosen once in the
// panel chooser (openpanel) via applyPortVariant (trdlsim.js); no switching
// during play. PAL holds the drawing colours every g* site reads, so the
// variant is one pointer swap; dialogs.js derives its DOM chrome from PAL.
// ============================================================================
let portVariant = "modern";
const PAL_MODERN = {
  white: [161, 163, 149],      // #a1a395
  lightGrey: [137, 139, 126],  // #898b7e
  darkGrey: [98, 100, 87],     // #626457
  black: [4, 4, 4],            // #040404
  weak: [98, 100, 87],         // console "~" messages (retint of 64,64,64)
  rasterBg: [4, 4, 4],         // panel canvas: blends the color rasters
  screen: "rgb(4,4,4)",        // flushGraphics fill outside the windows
};
const PAL_FAITHFUL = {
  white: [255, 255, 255],
  lightGrey: [170, 170, 170],
  // tomvand 2026-11-28: ALL faithful dark greys are #888888, a deliberate
  // deviation from the sources (CONSOLE.OPP:325's 64,64,64 weak ink, the
  // 85,85,85 level baked into the grayscale MBM PNGs, and the palette's
  // own darkGrey): on the real LCD (different gamma) black and dark grey
  // were clearly distinct on white, while here 85/64 read too close to
  // black - and the grey carries meaning (weak "~" messages, track
  // detail). Assets are regenerated to match (85 -> 136).
  darkGrey: [136, 136, 136],
  black: [0, 0, 0],
  weak: [136, 136, 136],        // was 64,64,64 per CONSOLE.OPP:325 (see above)
  rasterBg: [255, 255, 255],   // grayscale rasters have white backgrounds
  screen: "rgb(255,255,255)",
};
let PAL = PAL_MODERN;
function setPortVariant(v) {
  portVariant = v === "faithful" ? "faithful" : "modern";
  PAL = portVariant === "faithful" ? PAL_FAITHFUL : PAL_MODERN;
}

// ============================================================================
// Asset loading (ASSET_B64 / COURIER_W / ARIAL_W come from build.py's
// js/generated/assets.js, concatenated before this file)
// ============================================================================
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = e => reject(new Error("failed to load " + (img.src || src)));
    img.src = src;
    if (img.complete && img.naturalWidth) resolve(img);   // sync decode (headless)
  });
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function copyToCanvas(img) {
  const c = makeCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  return c;
}

// Color assets (user decision, vibe/todo.md 2026-11-20): assets/color/*.png
// supersede the 4-level EPOC originals (which stay in assets/ as backup) and
// the old dark-grey level lift (postponed.md item 1) is dropped - the color
// rasters carry the intended levels directly, so no runtime tint of 0x55 is
// needed any more. PNG bytes still ship untouched (provenance).

function makeFont(name, charh, ascent, maxwidth, widthsCsv, mask) {
  return {
    name, charh, ascent, maxwidth,
    widths: widthsCsv.split(",").map(Number),
    mask,                       // canvas: white glyph pixels (alpha), rest transparent
    tint: new Map(),            // colour key -> tinted atlas canvas
  };
}

// 1-bit font atlas -> alpha mask (glyph px opaque white, bg transparent)
function buildFontMask(img) {
  const c = copyToCanvas(img);
  const ctx = c.getContext("2d");
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const grey = d[i];               // PNG bd1: 0=black glyph, 1=white bg
    d[i] = 255; d[i + 1] = 255; d[i + 2] = 255;
    d[i + 3] = grey < 128 ? 255 : 0;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

const BITMAPS = new Map();   // name -> canvas (gLOADBIT drawables)
const BORDERS = new Map();   // btype -> canvas (gBORDER/gXBORDER patterns)
let COURIER8 = null, ARIAL15 = null;    // game fonts
let ARIAL11 = null, BOLD11 = null, EIKSYM15 = null;   // dialog fonts

async function loadAssets() {
  const gameKeys = ["element", "junction", "signal", "symbol", "text4x8"];
  const keys = [...gameKeys, ...gameKeys.map(k => k + "_f"),   // faithful set
    "font_courier8", "font_arial15", "font_arial11", "font_bold11", "font_eiksym15",
    "border_thin", "border_info", "border_20084", "border_20042", "border_20054"];
  const imgs = await Promise.all(keys.map(k => loadImage(ASSET_B64[k])));
  const byKey = {};
  keys.forEach((k, i) => { byKey[k] = imgs[i]; });
  for (const k of gameKeys) BITMAPS.set(k, copyToCanvas(byKey[k]));
  for (const k of gameKeys) BITMAPS.set(k + "_f", copyToCanvas(byKey[k + "_f"]));
  const fc = byKey.font_courier8, fa = byKey.font_arial15, fa11 = byKey.font_arial11,
        fb11 = byKey.font_bold11, fek = byKey.font_eiksym15,
        bt = byKey.border_thin, bi = byKey.border_info, b84 = byKey.border_20084,
        b42 = byKey.border_20042, b54 = byKey.border_20054;
  // metrics = (name, charh, ascent, maxwidth) from assets/external/font_*.json (descent
  // = charh - ascent; FON descent is not exported to the JSON - see gINFO)
  COURIER8 = makeFont("KFontCourierNormal8", 8, 7, 6, COURIER_W, buildFontMask(fc));
  COURIER8.uid = 0x10000261;
  ARIAL15 = makeFont("KFontArialNormal15", 15, 12, 17, ARIAL_W, buildFontMask(fa));
  ARIAL15.uid = 0x100001F5;
  ARIAL11 = makeFont("KFontArialNormal11", 11, 9, 13, ARIAL11_W, buildFontMask(fa11));
  ARIAL11.uid = 0x100001F3;
  BOLD11 = makeFont("KFontArialBold11", 11, 9, 13, BOLD11_W, buildFontMask(fb11));
  BOLD11.uid = 0x100001F0;
  EIKSYM15 = makeFont("KFontEiksym15", 15, 12, 16, EIKSYM_W, buildFontMask(fek));
  EIKSYM15.uid = 0x100000CD;
  BORDERS.set(0, copyToCanvas(bt));           // 00000.png
  BORDERS.set(0x20094, copyToCanvas(bi));     // 20094.png (gIPRINT box)
  BORDERS.set(0x20084, copyToCanvas(b84));    // gBUTTON state 0 (up)
  BORDERS.set(0x20042, copyToCanvas(b42));    // gBUTTON state 1 (pressed)
  BORDERS.set(0x20054, copyToCanvas(b54));    // gBUTTON state 2 (pressed/pushed)
  for (const pat of BORDERS.values()) buildOutsideMask(pat);
}

// Round-frame corner cutouts (user report 2026-11-22): the border PNGs are
// transparent OUTSIDE the frame curve, so the window fill used to show
// through as a few rogue pixels at each window-rect corner. Flood-fill the
// pattern from its edge through alpha-0 pixels: everything reachable without
// crossing an opaque frame pixel lies outside the frame; draw9slice clears
// those destination pixels to transparent so the panel shows through the
// cutout (border_thin: exactly 3 px per corner, 12 total; the other
// patterns are opaque at the edge and get an all-zero mask).
function buildOutsideMask(pat) {
  const w = pat.width, h = pat.height;
  const d = pat.getContext("2d").getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  let any = false;
  const stack = [];
  const push = (x, y) => {
    const i = y * w + x;
    if (!mask[i] && d[i * 4 + 3] === 0) { mask[i] = 1; any = true; stack.push(i); }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x + 1 < w) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < h) push(x, y + 1);
  }
  pat.outside = { data: mask, any };
}

// ============================================================================
// Window / drawable system
// ============================================================================
const css = c => "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";

let nextId = 1;
const contexts = new Map();   // id -> context
let zorder = [];              // bottom -> top (windows only)
let cur = null;               // current graphics context (gUSE)

function newContext(x, y, w, h, isWindow) {
  const id = nextId++;
  const ctx = {
    id, isWindow, x, y, w, h,
    canvas: makeCanvas(w, h),
    visible: true,
    font: ARIAL15,            // EPOC screen default: KFontArialNormal15
    style: 0,
    gmode: 0,                 // KgModeSet (OpoLua newGraphicsContext: mode/tmode 0)
    tmode: 0,                 // KtModeSet
    displayMode: 0,           // gCREATE mode bits (gINFO().displayMode)
    color: [...PAL.black],      // ink: variant palette (see PAL above)
    bgcolor: [...PAL.white],    // window bg: EPOC white / retinted #a1a395
    pos: { x: 0, y: 0 },
  };
  ctx.c = ctx.canvas.getContext("2d");
  ctx.c.imageSmoothingEnabled = false;
  ctx.c.fillStyle = css(ctx.bgcolor);
  ctx.c.fillRect(0, 0, w, h);   // EPOC erases new windows to background
  contexts.set(id, ctx);
  return ctx;
}

function needCtx(id) {
  const ctx = contexts.get(id);
  if (!ctx) throw new Error("invalid window/bitmap handle: " + id);
  return ctx;
}
function useCtx() {
  if (!cur) throw new Error("no current graphics context (gUSE?)");
  return cur;
}

function gCREATE(x, y, w, h, visible, flags) {
  // flags = colour-mode bits (KgCreate*Mode) + KgCreateHasShadow (0x10).
  // DIVERGENCE: OpoLua's own backends never read the shadow bit (verified in
  // qt/oplruntime.cpp + swift: no KgCreateHasShadow handling), so dialogs
  // render without a drop shadow here too.
  // (w/h are clamped to >=1 like OpoLua does; TRDLsim never passes 0.)
  const ctx = newContext(x | 0, y | 0, Math.max(1, w | 0), Math.max(1, h | 0), true);
  ctx.displayMode = (flags | 0) & 0xF;
  ctx.visible = !!visible;
  zorder.push(ctx);          // creating a window puts it on top
  gUSE(ctx.id);              // gCREATE makes the new window current
  raisePriorityWins();       // ...but info/busy prints stay above it (EPOC)
  return ctx.id;
}

// gLOADBIT(path,index): in the game the MBMs are pre-extracted to PNG;
// index 0 for all five (single-image MBMs). The game passes the #DEFINE'd
// device paths ("D:\...\res\element.mbm"): a direct asset-key hit is tried
// first, then the basename minus extension ("element").
function gLOADBIT(path, index) {
  let key = path;
  if (!BITMAPS.has(key)) {
    const m = /([^\\/]+)\.[^.\\/]+$/.exec(path);
    key = m ? m[1] : path;
  }
  const bmp = BITMAPS.get(key);
  if (!bmp) throw new Error("gLOADBIT: unknown bitmap " + path);
  const ctx = newContext(0, 0, bmp.width, bmp.height, false);
  ctx.canvas = bmp;          // share the loaded bitmap canvas
  ctx.c = bmp.getContext("2d");
  ctx.visible = false;
  cur = ctx;                 // OpoLua: gLOADBIT leaves the bitmap current
  return ctx.id;
}

function gUSE(id) { cur = needCtx(id); }
function gIDENTITY() { return useCtx().id; }
function gX() { return useCtx().pos.x; }
function gY() { return useCtx().pos.y; }
function gWIDTH() { return useCtx().w; }
function gHEIGHT() { return useCtx().h; }
function gORIGINX() { const c = useCtx(); if (!c.isWindow) throw new Error("gORIGINX: not a window"); return c.x; }
function gORIGINY() { const c = useCtx(); if (!c.isWindow) throw new Error("gORIGINY: not a window"); return c.y; }

function gVISIBLE(show) {
  const c = useCtx();
  if (!c.isWindow) throw new Error("gVISIBLE: not a window");
  c.visible = !!show;
  if (c.visible) raisePriorityWins();
}

function gCLOSE(id) {
  const ctx = needCtx(id);
  const i = zorder.indexOf(ctx);
  if (i >= 0) zorder.splice(i, 1);
  contexts.delete(id);
  if (cur === ctx) cur = null;   // closed context can't stay current
  if (gfxCursor && gfxCursor.id === id) gfxCursor = null;  // OpoLua: window's cursor dies with it
}

function gORDER(id, pos) {
  // pos = rank: 1 topmost (KgRankForeground), 32767 background.
  const ctx = needCtx(id);
  if (!ctx.isWindow) throw new Error("gORDER: not a window");
  const i = zorder.indexOf(ctx);
  if (i >= 0) zorder.splice(i, 1);
  const n = zorder.length + 1;   // length after reinsertion
  let j = n - pos;
  if (j < 0) j = 0;
  if (j > zorder.length) j = zorder.length;
  zorder.splice(j, 0, ctx);
}

function gSETWIN(x, y, w, h) {
  const c = useCtx();
  c.x = x; c.y = y;
  if (w !== undefined) {
    const nw = Math.max(1, w | 0), nh = Math.max(1, h | 0);
    if (nw !== c.w || nh !== c.h) {
      // Resize keeps the painted content, clipped to the new bounds. The
      // timetable (trainmgr2.opp) prints its rows first and only then sizes
      // the window to fit, so a fresh buffer here blanked it - user bug
      // 2026-11-19 ("window opens at correct size, but text is not shown").
      // EPOC's window server keeps the overlap on a resize, which is why the
      // original worked with the same draw-then-gSETWIN order.
      const old = c.canvas;
      c.w = nw; c.h = nh;
      c.canvas = makeCanvas(c.w, c.h);
      c.c = c.canvas.getContext("2d");
      c.c.imageSmoothingEnabled = false;
      c.c.fillStyle = css(c.bgcolor);
      c.c.fillRect(0, 0, c.w, c.h);
      if (old) c.c.drawImage(old, 0, 0);
    }
  }
}

// Font id resolution (OpoLua runtime:getFont): KFontDefault -> the device's
// defaultFont (psion-series-5: KFontArialNormal15), small ints ->
// FontAliases (init.lua; only the aliases whose fonts ship in assets/ are
// listed), anything else = the full font UID straight through.
const KFontDefault = 0x9A;
const FONT_ALIASES = {
  4: 0x10000261,              // KFontCourierNormal8 (gFONT 4 in TRDLsim)
  10: 0x100001F3,             // KFontArialNormal11 (dialog button labels)
  12: 0x100001F5,             // KFontArialNormal15
};
function resolveFont(id) {
  if (id === KFontDefault) return ARIAL15;
  if (id === 0x10000261) return COURIER8;
  if (id === 0x100001F5) return ARIAL15;
  if (id === 0x100001F3) return ARIAL11;
  if (id === 0x100001F0) return BOLD11;
  if (id === 0x100000CD) return EIKSYM15;
  if (FONT_ALIASES[id] !== undefined) return resolveFont(FONT_ALIASES[id]);
  throw new Error("gFONT: unsupported font id 0x" + ((id >>> 0).toString(16)));
}

function gFONT(id) {
  // OPL: small ints are FontAliases, KFontDefault (0x9A) is the window font;
  // the dialog engine passes full UIDs (KFontArialBold11, KFontEiksym15, ...).
  useCtx().font = resolveFont(id);
}
function gSTYLE(style) { useCtx().style = style; }
function gGMODE(mode) { useCtx().gmode = mode; }   // unused by TRDLsim
function gTMODE(tmode) { useCtx().tmode = tmode; } // unused by TRDLsim
function gCOLOR(r, g, b) { useCtx().color = [r, g, b]; }
function gCOLORBACKGROUND(r, g, b) { useCtx().bgcolor = [r, g, b]; }
function gAT(x, y) { const c = useCtx(); c.pos.x = x; c.pos.y = y; }
function gMOVE(x, y) { const c = useCtx(); c.pos.x += x; c.pos.y += y; }
function gUPDATE(flag) {
  // Auto-flush model: painting to the screen happens in flushGraphics(),
  // called once per frame by the event pump (events.js).  gUPDATE ON/OFF
  // therefore has no effect here (TRDLsim sets gUPDATE OFF and relies on
  // the system flush during yields/events - same cadence on this port).
}

function fillRectC(c, x, y, w, h, color) {
  if (w <= 0 || h <= 0) return;
  c.c.fillStyle = css(color);
  c.c.fillRect(x, y, w, h);   // canvas clips to the window rect
}

// opl.lua gBOX(width, height): 1px outline of w x h drawn at the current
// position (Qt: drawRect with a 1px pen); the pen does NOT advance.
function gBOX(w, h) {
  const c = useCtx();
  if (w <= 0 || h <= 0) return;
  const x = Math.floor(c.pos.x), y = Math.floor(c.pos.y);
  fillRectC(c, x, y, w, 1, c.color);
  if (h > 1) fillRectC(c, x, y + h - 1, w, 1, c.color);
  if (h > 2) fillRectC(c, x, y + 1, 1, h - 2, c.color);
  if (w > 1 && h > 2) fillRectC(c, x + w - 1, y + 1, 1, h - 2, c.color);
}

function gCLS() {
  const c = useCtx();
  c.pos.x = 0; c.pos.y = 0;
  fillRectC(c, 0, 0, c.w, c.h, c.bgcolor);
}

// kgCopy modes other than 3 do not occur in TRDLsim (all gCOPY calls in the
// sources pass mode 3): quarantined rather than half-implemented.
function gCOPY(id, x, y, w, h, mode) {
  const src = needCtx(id);
  if (mode !== 3) throw new Error("gCOPY mode " + mode + " not implemented (TRDLsim uses 3 only)");
  const c = useCtx();
  const dx = Math.floor(c.pos.x), dy = Math.floor(c.pos.y);
  c.c.drawImage(src.canvas, x, y, w, h, dx, dy, w, h);  // canvas clips the paint
}

function gSCROLL(dx, dy, x, y, w, h) {
  const c = useCtx();
  if (x === undefined) { x = 0; y = 0; w = c.w; h = c.h; }
  // integer pixel scroll; vacated pixels filled with the background colour
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(c.w, x + w), y1 = Math.min(c.h, y + h);
  const cw = x1 - x0, ch = y1 - y0;
  if (cw <= 0 || ch <= 0) return;
  const img = c.c.getImageData(x0, y0, cw, ch);
  const src = new Uint8ClampedArray(img.data);
  const bg = c.bgcolor;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const di = (j * cw + i) * 4;
      const si = (i - dx), sj = (j - dy);
      if (si >= 0 && si < cw && sj >= 0 && sj < ch) {
        const k = (sj * cw + si) * 4;
        img.data[di] = src[k]; img.data[di + 1] = src[k + 1];
        img.data[di + 2] = src[k + 2]; img.data[di + 3] = src[k + 3];
      } else {
        img.data[di] = bg[0]; img.data[di + 1] = bg[1];
        img.data[di + 2] = bg[2]; img.data[di + 3] = 255;
      }
    }
  }
  c.c.putImageData(img, x0, y0);
}

function linePlot(x, y) { fillRectC(useCtx(), x, y, 1, 1, useCtx().color); }

function drawLineTo(x1, y1, x2, y2) {
  const c = useCtx();
  if (y1 === y2) {                              // horizontal: inclusive ends
    const a = Math.min(x1, x2), b = Math.max(x1, x2);
    fillRectC(c, a, y1, b - a + 1, 1, c.color);
    return;
  }
  if (x1 === x2) {
    const a = Math.min(y1, y2), b = Math.max(y1, y2);
    fillRectC(c, x1, a, 1, b - a + 1, c.color);
    return;
  }
  let dx = Math.abs(x2 - x1), sx = x1 < x2 ? 1 : -1;
  let dy = -Math.abs(y2 - y1), sy = y1 < y2 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    linePlot(x1, y1);
    if (x1 === x2 && y1 === y2) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x1 += sx; }
    if (e2 <= dx) { err += dx; y1 += sy; }
  }
}

function gLINEBY(dx, dy) {
  const c = useCtx();
  const x = Math.floor(c.pos.x), y = Math.floor(c.pos.y);
  drawLineTo(x, y, x + Math.floor(dx), y + Math.floor(dy));
  c.pos.x += dx; c.pos.y += dy;   // gLINEBY advances the position
}

function gFILL(w, h, mode) {
  // mode: undefined/0 = set (current colour), 1 = clear (background),
  // 2 = invert (dest NOT, pixelwise), 3 = replace.  Modes 0/1 cover the
  // gIPRINT path; mode 2 (KgModeInvert) is used by the dialog engine to
  // highlight focused prompts and text selections.
  const c = useCtx();
  if (mode === 2) {
    const x = Math.floor(c.pos.x), y = Math.floor(c.pos.y);
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(c.w, x + w), y1 = Math.min(c.h, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    const id = c.c.getImageData(x0, y0, x1 - x0, y1 - y0);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] ^= 0xFF; d[i + 1] ^= 0xFF; d[i + 2] ^= 0xFF;   // alpha kept
    }
    c.c.putImageData(id, x0, y0);
    return;
  }
  let color = c.color;
  if (mode === 1) color = c.bgcolor;
  else if (mode === 3) color = c.color;
  fillRectC(c, Math.floor(c.pos.x), Math.floor(c.pos.y), w, h, color);
}

// ============================================================================
// Text
// ============================================================================
function fontMetrics(font, style) {
  const dh = (style & 8) !== 0;
  const k = dh ? 2 : 1;
  return {
    charh: font.charh * k,
    ascent: font.ascent * k,
    descent: (font.charh - font.ascent) * k,   // FON descent (height - ascent)
  };
}

function gTWIDTH(text, fontOrId, style) {
  // OpoLua (gTWIDTH is an opolua extension): fontId/style args; when a font
  // is given, style defaults to 0 (not the context style).
  const explicit = fontOrId !== undefined && fontOrId !== null;
  const font = typeof fontOrId === "number" ? resolveFont(fontOrId)
             : explicit ? fontOrId : useCtx().font;
  if (style === undefined) style = explicit ? 0 : useCtx().style;
  const bold = (style & 1) !== 0, mono = (style & 16) !== 0;
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) & 0xff;
    let chw = font.widths[code] || 0;
    if (mono && chw > 0) chw = font.widths[79];   // width of 'O'
    if (chw > 0) { w += chw; if (bold) w += 1; }
  }
  const m = fontMetrics(font, style);
  return { w, charh: m.charh, ascent: m.ascent, descent: m.descent };
}

function tintedAtlas(font, color) {
  const key = color.join(",");
  let atlas = font.tint.get(key);
  if (!atlas) {
    const c = makeCanvas(font.mask.width, font.mask.height);
    const ctx = c.getContext("2d");
    ctx.drawImage(font.mask, 0, 0);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]) { d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; }
    }
    ctx.putImageData(id, 0, 0);
    atlas = c;
    font.tint.set(key, atlas);
  }
  return atlas;
}

// draw one glyph cell; destRows = charh * yScale (doubleHeight draws every
// source row twice). italic: 1px shear of the top half (approximation).
function blitGlyph(atlas, sx, sy, sw, sh, dx, dy, yScale, italic, fg) {
  const c = useCtx();
  const destRows = sh * yScale;
  for (let dr = 0; dr < destRows; dr++) {
    const srow = sy + Math.floor(dr / yScale);
    const srowGlyph = Math.floor(dr / yScale);
    const shift = italic ? (srowGlyph < sh / 2 ? 1 : 0) : 0;
    c.c.drawImage(atlas, sx, srow, sw, 1, dx + shift, dy + dr, sw, 1);
  }
}

// opl.lua drawText(str, x, y, mode, xflags):
//   - x/y default to the current window position; y is the TOP of the glyph
//     cell (the caller converts from baseline where needed - gPRINT etc).
//   - mode = text mode: 0 KtModeSet (ink in fg colour), 1 KtModeClear (ink
//     in the BACKGROUND colour - erases text), 2 KtModeInvert (invert the
//     dest pixels under the ink), 3 KtModeReplace (identical to set for
//     text: only the ink pixels are painted, cell background untouched -
//     verified against the Qt backend's drawSetPixels).
//   - gSTYLE inverse swaps fg/bg first and overrides the mode to replace.
//   - xflags (gXPRINT styles) never occur in the game or dialogs: quarantined.
function drawText(text, x, y, mode, xflags) {
  const c = useCtx();
  if (x === undefined || x === null) x = c.pos.x;
  if (y === undefined || y === null) y = c.pos.y;
  if (mode === undefined || mode === null) mode = c.tmode;
  if (xflags !== undefined && xflags !== null) throw new Error("drawText xflags not implemented");
  const font = c.font, style = c.style;
  const bold = (style & 1) !== 0, under = (style & 2) !== 0,
        inverse = (style & 4) !== 0, dh = (style & 8) !== 0,
        mono = (style & 16) !== 0, italic = (style & 32) !== 0;
  let fg = c.color, bg = c.bgcolor;
  if (inverse) { const t = fg; fg = bg; bg = t; mode = 3; }
  // ink colour: Clear paints in bg colour; Invert = draw the white glyph
  // mask with 'difference' (|dst - white| = NOT dst under the ink only).
  const invert = (mode === 2);
  const paint = (mode === 1) ? bg : fg;
  const atlas = invert ? tintedAtlas(font, PAL.white) : tintedAtlas(font, paint);
  const y0 = Math.floor(y);
  let cx = Math.floor(x);
  if (invert) c.c.globalCompositeOperation = "difference";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) & 0xff;
    let chw = font.widths[code] || 0;
    if (mono && chw > 0) chw = font.widths[79];
    if (chw > 0) {
      const bmpx = (code % 32) * font.maxwidth;
      const bmpy = ((code / 32) | 0) * font.charh;
      const yS = dh ? 2 : 1;
      blitGlyph(atlas, bmpx, bmpy, chw, font.charh, cx, y0, yS, italic, fg);
      if (bold) { blitGlyph(atlas, bmpx, bmpy, chw, font.charh, cx + 1, y0, yS, italic, fg); cx += 1; }
      cx += chw;
    }
  }
  if (invert) c.c.globalCompositeOperation = "source-over";
  if (under) {
    // drawn 1px below the baseline (OpoLua: y + font.ascent + 1), always in
    // the foreground colour (the gSTYLE-inverted one) regardless of mode
    fillRectC(c, Math.floor(x), y0 + font.ascent + 1, cx - Math.floor(x), 1, fg);
  }
}

function gPRINT(val) {
  const text = String(val);
  const c = useCtx();
  const m = gTWIDTH(text);
  drawText(text, c.pos.x, c.pos.y - m.ascent);
  c.pos.x += m.w;   // only gPRINT advances the position
}

function gPRINTB(text, width, align, top, bottom, margin) {
  if (align === undefined) align = 2;      // KgPrintBLeftAligned
  if (top === undefined) top = 0;
  if (bottom === undefined) bottom = 0;
  if (margin === undefined) margin = 0;
  const c = useCtx();
  const m = gTWIDTH(text);
  // clear the box with the background colour (KgModeClear)
  fillRectC(c, Math.floor(c.pos.x), Math.floor(c.pos.y) - m.ascent - top,
            width, top + m.charh + bottom, c.bgcolor);
  let textX;
  if (align === 1) textX = c.pos.x + width - margin - m.w;        // right
  else if (align === 3) textX = c.pos.x + Math.floor(width / 2) - Math.floor(m.w / 2); // centre
  else textX = c.pos.x + margin;                                   // left
  // DIVERGENCE from OpoLua (which draws at textX even when negative): right-
  // aligned text wider than its window would slide off the left edge and
  // lose its leading characters (the clock line is 84px in an 82px window:
  // ".0x ..." instead of "2.0x ..."). Clamp to the window start so the tail
  // clips instead of the head.
  if (align === 1 && textX < 0) textX = 0;
  drawText(text, textX, c.pos.y - m.ascent);
}

function gPRINTCLIP(text, width) {
  let t = text, m = gTWIDTH(t);
  while (t.length > 0 && m.w > width) { t = t.slice(0, -1); m = gTWIDTH(t); }
  gPRINT(t);
  return t.length;
}

// ============================================================================
// Borders
// ============================================================================
function draw9slice(src, dx, dy, dw, dh) {
  const c = useCtx();
  const s = Math.min(Math.floor(Math.min(dw, dh) / 3), 11);   // Border.swift
  const pw = src.width, ph = src.height;
  const blit = (sx, sy, sw, sh, tx, ty, tw, th) => {
    if (sw <= 0 || sh <= 0 || tw <= 0 || th <= 0) return;
    c.c.drawImage(src, sx, sy, sw, sh, tx, ty, tw, th);
  };
  blit(0, 0, s, s, dx, dy, s, s);
  blit(pw - s, 0, s, s, dx + dw - s, dy, s, s);
  blit(0, ph - s, s, s, dx, dy + dh - s, s, s);
  blit(pw - s, ph - s, s, s, dx + dw - s, dy + dh - s, s, s);
  blit(s, 0, pw - 2 * s, s, dx + s, dy, dw - 2 * s, s);
  blit(s, ph - s, pw - 2 * s, s, dx + s, dy + dh - s, dw - 2 * s, s);
  blit(0, s, s, ph - 2 * s, dx, dy + s, s, dh - 2 * s);
  blit(pw - s, s, s, ph - 2 * s, dx + dw - s, dy + s, s, dh - 2 * s);
  blit(s, s, pw - 2 * s, ph - 2 * s, dx + s, dy + s, dw - 2 * s, dh - 2 * s);
  // Round-frame cutouts: clear the destination pixels the pattern marks as
  // outside the frame (buildOutsideMask) - the straight edges carry the
  // frame at the pattern edge, so only the 4 corner pieces ever match.
  const outside = src.outside;
  if (outside && outside.any) {
    const clearCorner = (sx, sy, tx, ty) => {
      const id = c.c.getImageData(tx, ty, s, s);
      const d = id.data;
      let hit = false;
      for (let yy = 0; yy < s; yy++) {
        for (let xx = 0; xx < s; xx++) {
          if (outside.data[(sy + yy) * pw + (sx + xx)]) {
            d[(yy * s + xx) * 4 + 3] = 0;
            hit = true;
          }
        }
      }
      if (hit) c.c.putImageData(id, tx, ty);
    };
    clearCorner(0, 0, dx, dy);
    clearCorner(pw - s, 0, dx + dw - s, dy);
    clearCorner(0, ph - s, dx, dy + dh - s);
    clearCorner(pw - s, ph - s, dx + dw - s, dy + dh - s);
  }
}

function gBORDER(flags, w, h) { gXBORDER(0, flags, w, h); }

function gXBORDER(type, flags, w, h) {
  const c = useCtx();
  let x = 0, y = 0;
  if (w === undefined) { w = c.w; h = c.h; } else { x = c.pos.x; y = c.pos.y; }
  if (type === 0) {
    flags = flags & ~0x400;              // KBordLosePixel: no effect (OpoLua)
    if (flags & 0x100) {                 // KBordGapAllRound: inset 1px
      flags &= ~0x100;
      x += 1; y += 1; w -= 2; h -= 2;
    }
  }
  // pattern key = "%05X" of (type<<16)|flags (Border.swift): 00000.png for
  // gBORDER 0, 20094.png for the gIPRINT box, 20084/20042/20054 for
  // gBUTTON states - only the ones the game/dialogs use are embedded.
  const pat = BORDERS.get((type << 16) | (flags & 0xFFFF));
  if (!pat) throw new Error("gXBORDER: unsupported btype " + ((type << 16) | flags).toString(16));
  draw9slice(pat, x, y, w, h);
}

// ============================================================================
// Colour helpers (opl.lua darkGrey/lightGrey/black/white - g* colour preset
// calls used by the dialog engine and gBUTTON).  Retinted to the color
// palette (user decision, vibe/todo.md 2026-11-20): the EPOC greys read as
// the browser equivalents below on the dark screen; the faithful variant
// goes back to the 4-level EPOC greys (PAL_faithful).
function darkGrey() { gCOLOR(...PAL.darkGrey); }
function lightGrey() { gCOLOR(...PAL.lightGrey); }
function black() { gCOLOR(...PAL.black); }
function white() { gCOLOR(...PAL.white); }

// ============================================================================
// gBUTTON (opl.lua gBUTTON, Series 5 path only - TRDLsim targets the S5 and
// opl.lua forces type = KButtS5 on non-Series-3 devices anyway)
// ============================================================================
// state: 0 = up, 1 = pressed, 2 = pushed.  No bitmap buttons occur in the
// dialogs (bmpId is undefined -> layout = KButtTextTop -> centred text);
// bmp/mask drawing is quarantined.
function gBUTTON(text, type, width, height, state, bmpId, maskId, layout) {
  if (bmpId !== undefined && bmpId !== null) throw new Error("gBUTTON bitmap not implemented");
  const s = saveGraphicsState();
  // Lua text:gmatch("[^\n]*") line split: gmatch only skips an empty match
  // that ends where the previous match ended, which yields exactly the same
  // sequence as split("\n") for every input ("" -> [""], "A\n" -> ["A", ""]).
  const lines = String(text).split("\n");
  let textw = 0, texth = 0, lineh = 0, descent = 0;
  for (const line of lines) {
    const m = gTWIDTH(line);
    textw = Math.max(textw, m.w);
    texth += m.charh;
    descent = m.descent;
    lineh = m.charh;
  }
  gCOLORBACKGROUND(...PAL.white);           // window bg (variant palette)
  lightGrey();                       // S5 button face colour (0x80 range)
  if (state === 0) {
    gXBORDER(2, 0x84, width, height);
    gMOVE(3, 3);
    gFILL(width - 6, height - 6);
  } else if (state === 1) {
    gXBORDER(2, 0x42, width, height);
    gMOVE(2, 2);
    white();
    gFILL(width - 4, height - 4);
  } else if (state === 2) {
    gXBORDER(2, 0x54, width, height);
    gMOVE(3, 3);
    gFILL(width - 5, height - 5);
  }
  let textX = s.pos.x + 4 + state;
  // no bitmap -> KButtTextTop -> every line centred (see opl.lua; the initial
  // textX above only matters when a bitmap shifts the text right)
  const textY = s.pos.y + Math.floor((height - texth + descent) / 2) + state;
  black();
  let ty = textY;
  for (const line of lines) {
    const linew = gTWIDTH(line).w;
    textX = s.pos.x + state + Math.floor((width - linew) / 2);
    drawText(line, textX, ty, 0);
    ty += lineh;
  }
  restoreGraphicsState(s);
}

// ============================================================================
// Graphics state save/restore (OpoLua Runtime:saveGraphicsState/restore)
// ============================================================================
function saveGraphicsState() {
  const c = useCtx();
  return {
    id: c.id, gmode: c.gmode, tmode: c.tmode,
    color: c.color, bgcolor: c.bgcolor,
    pos: { x: c.pos.x, y: c.pos.y },
    font: c.font, style: c.style,
    // no sprites / autoFlush on this port (gUPDATE is a no-op)
  };
}
function restoreGraphicsState(s) {
  const c = needCtx(s.id);
  c.gmode = s.gmode; c.tmode = s.tmode;
  c.color = s.color; c.bgcolor = s.bgcolor;
  c.pos = { x: s.pos.x, y: s.pos.y };
  c.font = s.font; c.style = s.style;
  cur = c;
}

// ============================================================================
// CURSOR (opl.lua CURSOR -> "cursor" resource + backend invert-flashing rect)
// ============================================================================
// Port: the rect is stored window-relative and rendered by flushGraphics()
// as an inverted rectangle flashing every 500ms (Qt backend timer: exactly
// 500ms; flags bit 2 = KCursorTypeNotFlashing = solid).  CURSOR(true) (the
// OPL screen-text cursor) never occurs in TRDLsim/dialogs: quarantined.
let gfxCursor = null;          // { id, x, y, w, h, flags, setAt } | null
const gfxNow = () =>
  (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();

function CURSOR(id, x, y, w, h, t) {
  if (id === true) throw new Error("CURSOR(true) not implemented");
  if (!id) { gfxCursor = null; return; }
  const c = needCtx(id);
  if (!c.isWindow) throw new Error("CURSOR: cannot call on a bitmap");
  if (t === undefined || t === null) t = 0;
  // OpoLua stores the rect fields as given (opl.lua CURSOR cursor.rect = {h=h}),
  // and the Qt backend reads them with to_int -> lua_tointeger, so an omitted
  // h is 0 there, not NaN here.  Note dialog.lua:1662 does NOT omit h:
  // gTWIDTH is in final argument position there, so Lua expands its four
  // return values (width, height, ascent, descent) into CURSOR's
  // (w, h, t) + one ignored extra -> h=height, t=ascent (ported in dialogs.js).
  if (h === undefined || h === null) h = 0;
  // identical request: backend short-circuits (keeps the flash phase)
  if (gfxCursor && gfxCursor.id === id && gfxCursor.x === x && gfxCursor.y === y &&
      gfxCursor.w === w && gfxCursor.h === h && gfxCursor.flags === t) return;
  gfxCursor = { id, x, y, w, h, flags: t, setAt: gfxNow() };
}

function cursorVisibleNow() {
  if (!gfxCursor) return false;
  if (gfxCursor.flags & 2) return true;                 // KCursorTypeNotFlashing
  return Math.floor((gfxNow() - gfxCursor.setAt) / 500) % 2 === 0;
}

// ============================================================================
// gINFO (opl.lua gINFO): the dialog engine reads fontHeight from it; the
// cursor fields describe the "cursor" resource (null when none).  The odd
// field name cursorVibible is kept verbatim from OpoLua.
// ============================================================================
function gINFO() {
  const c = useCtx();
  const f = c.font;
  const cur = gfxCursor;
  return {
    fontHeight: f.charh,
    fontDescent: f.charh - f.ascent,
    fontAscent: f.ascent,
    fontZeroWidth: f.widths[48],        // width of '0'
    fontMaxWidth: f.maxwidth,
    fontUid: f.uid,
    gmode: c.gmode,
    tmode: c.tmode,
    style: c.style,
    cursorVibible: cur !== null,
    cursorWidth: cur ? cur.w : null,
    cursorHeight: cur ? cur.h : null,
    cursorAscent: cur ? cur.h : null,   // "the ascent is always the height"
    cursorWindow: cur ? cur.id : null,
    cursorX: cur ? cur.x : null,
    cursorY: cur ? (cur.y + cur.h) : null,
    isWindow: c.isWindow,
    cursorFlags: cur ? cur.flags : null,
    displayMode: c.displayMode,
  };
}

// ============================================================================
// Info print / busy boxes (OpoLua drawInfoPrint)
// ============================================================================
// Corner constants: 0=top-left 1=bottom-left 2=top-right 3=bottom-right.
function drawInfoPrint(winId, text, corner) {
  // Draws into winId (sized/repositioned to the box); returns {x,y,w,h}.
  const win = needCtx(winId);
  const prevCur = cur;
  cur = win;
  win.font = ARIAL15;                     // iprintFont = KFontArialNormal15
  win.style = 0;
  const winHeight = 23, cornerInset = 5, inset = 6;
  const m = gTWIDTH(text);
  const w = Math.min(SCREEN_W - 2 * cornerInset, m.w + inset * 2);
  const actualTextWidth = w - 2 * inset;
  let x, y;
  if (corner === 0) { x = cornerInset; y = cornerInset; }
  else if (corner === 1) { x = cornerInset; y = SCREEN_H - winHeight - cornerInset; }
  else if (corner === 2) { x = SCREEN_W - w - cornerInset; y = cornerInset; }
  else { x = SCREEN_W - w - cornerInset; y = SCREEN_H - winHeight - cornerInset; }
  gSETWIN(x, y, w, winHeight);
  gCOLOR(...PAL.black);                    // box fill (variant palette)
  gAT(0, 0);
  gFILL(w, winHeight);                    // filled box
  gXBORDER(2, 0x94);                      // rounded frame pattern
  gCOLOR(...PAL.white);                    // text ink (variant palette)
  gAT(inset, 4 + win.font.ascent);        // texty=4, baseline = 4 + ascent
  gPRINTCLIP(text, actualTextWidth);
  cur = prevCur;
  return { x, y, w, h: winHeight };
}

let infowin = null;
let infoHideTimer = null;

// Priority windows (gIPRINT / BUSY) float above every other window while
// visible: EPOC's window server keeps priority windows last in the z-order,
// so a dialog or popup opened under an active info print must not cover it
// (telephone.opp BUSY("LOAD DIALOG") runs before its dialog opens).
function raisePriorityWins() {
  const raise = w => {
    if (!w || !w.visible) return;
    const i = zorder.indexOf(w);
    if (i >= 0 && i !== zorder.length - 1) {
      zorder.splice(i, 1);
      zorder.push(w);
    }
  };
  raise(infowin);
  raise(busywin);
}

function gIPRINT(text, corner) {
  if (infoHideTimer !== null) { clearTimeout(infoHideTimer); infoHideTimer = null; }
  if (text === "") { if (infowin) infowin.visible = false; return; }
  if (corner === undefined) corner = 3;   // KBusyBottomRight
  if (!infowin) {
    infowin = newContext(0, 0, 1, 1, true);
    infowin.visible = false;
    zorder.push(infowin);                 // created -> top of z-order
  }
  drawInfoPrint(infowin.id, text, corner);
  infowin.visible = true;
  raisePriorityWins();
  // Info prints vanish by themselves: OpoLua's backends auto-hide the
  // window 2.0s after each gIPRINT (qt/oplruntime.cpp giprint timer,
  // ios WindowServer.infoPrint Timer(2.0)) - EPOC behaves the same, so
  // a "press any key" prompt also fades while its GET still waits.
  infoHideTimer = setTimeout(() => {
    infoHideTimer = null;
    if (infowin) infowin.visible = false;
  }, 2000);
}

// BUSY text[,corner[,delay]] / BUSY OFF (OPL special op, compiler BUSY):
// shows the busy note in an info-print-style box; BUSY OFF closes it.
// Port approximation: OpoLua draws an inverted blinking sprite over the box
// (delay arg selects the animation); here the window - created like
// OpoLua's (gCREATE, made visible, composited) - is shown statically: the
// sprite-blink polish is deferred (visual approximation, bugfix pass).
let busywin = null;

function BUSY(text, corner, delay) {
  if (busywin) {
    gCLOSE(busywin.id);
    busywin = null;
    if (text === undefined || text === null) return;   // BUSY OFF
  }
  if (text === undefined || text === null) return;
  if (corner === undefined) corner = 1;   // KBusyBottomLeft
  const prevCur = cur;
  busywin = newContext(0, 0, 1, 1, true); // a window, like OpoLua's gCREATE
  busywin.visible = false;
  zorder.push(busywin);
  drawInfoPrint(busywin.id, text, corner);
  busywin.visible = true;
  raisePriorityWins();
  cur = prevCur;
}

// ============================================================================
// Compositing: paint window z-order onto the screen canvas
// ============================================================================
function flushGraphics() {
  const scr = document.getElementById("screen").getContext("2d");
  scr.imageSmoothingEnabled = false;
  scr.fillStyle = PAL.screen;              // screen bg (variant palette)
  scr.fillRect(0, 0, SCREEN_W, SCREEN_H);
  const curVisible = cursorVisibleNow();
  for (const win of zorder) {
    if (win.visible && win.isWindow) {
      scr.drawImage(win.canvas, win.x, win.y);
      // text cursor: inverted rect drawn into its window (so higher windows
      // occlude it exactly like the backend does), flashing every 500ms
      if (curVisible && gfxCursor.id === win.id) {
        const x = win.x + gfxCursor.x, y = win.y + gfxCursor.y;
        const x0 = Math.max(0, x), y0 = Math.max(0, y);
        const x1 = Math.min(SCREEN_W, x + gfxCursor.w), y1 = Math.min(SCREEN_H, y + gfxCursor.h);
        if (x1 > x0 && y1 > y0) {
          const id = scr.getImageData(x0, y0, x1 - x0, y1 - y0);
          const d = id.data;
          for (let i = 0; i < d.length; i += 4) { d[i] ^= 0xFF; d[i + 1] ^= 0xFF; d[i + 2] ^= 0xFF; }
          scr.putImageData(id, x0, y0);
        }
      }
    }
  }
}
