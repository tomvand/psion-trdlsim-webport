/* ============================================================================
 * TRDLsim webport - tools/pageshim.js
 *
 * Shared headless page-runner infrastructure for the Node tools: browser
 * globals (document/Image/rAF), Canvas 2D shim, PNG encode/decode and
 * inline <script> extraction. Extracted verbatim from
 * tmp/spikeharness/run.js so the test harness and tools/panelcheck.js
 * share one copy (tmp/ is disposable; this file is tracked).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Reference for PNG structure/filters and canvas semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * License: MIT (c) tomvand (provisional)
 * ========================================================================== */
"use strict";

const zlib = require("zlib");


// ============================================================================
// CRC32 + PNG encode (out.png only)
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// 8-bit RGBA, filter 0 on every scanline (all our pixels are opaque, but the
// alpha channel is written unmodified anyway).
function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;                                  // filter None
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = rgba[y * stride + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;        // bit depth
  ihdr[9] = 6;        // colour type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;   // compression, filter, interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ============================================================================
// PNG decode - non-interlaced, bit depths 1 and 8, colour types
// 0 (grey), 2 (RGB), 4 (grey+alpha), 6 (RGBA); filters 0-4 per scanline.
// Repo assets: border_*.png = type6/d8, border_thin.png = type4/d8,
// sprites = type2/d8, font_*.png = type0/d1 (verified against assets/*.png).
// ============================================================================
function decodePNG(buf) {
  if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4E ||
      buf[3] !== 0x47 || buf[4] !== 0x0D || buf[5] !== 0x0A || buf[6] !== 0x1A ||
      buf[7] !== 0x0A) {
    throw new Error("decodePNG: not a PNG");
  }
  let off = 8, ihdr = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (off + 8 + len > buf.length) throw new Error("decodePNG: truncated chunk " + type);
    if (type === "IHDR") {
      ihdr = {
        w: data.readUInt32BE(0), h: data.readUInt32BE(4),
        depth: data[8], color: data[9], interlace: data[12],
      };
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }
  if (!ihdr) throw new Error("decodePNG: no IHDR");
  if (ihdr.interlace !== 0) throw new Error("decodePNG: interlaced PNG unsupported");
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[ihdr.color];
  if (channels === undefined) throw new Error("decodePNG: colour type " + ihdr.color + " unsupported");
  if (ihdr.depth !== 8 && !(ihdr.depth === 1 && ihdr.color === 0)) {
    throw new Error("decodePNG: bit depth " + ihdr.depth + " (colour type " + ihdr.color + ") unsupported");
  }
  const bitsPerPixel = ihdr.depth * channels;
  const bpp = Math.ceil(bitsPerPixel / 8);          // filter lookahead (spec)
  const stride = Math.ceil((bitsPerPixel * ihdr.w) / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length !== (stride + 1) * ihdr.h) {
    throw new Error("decodePNG: inflated size " + raw.length + " != " + ((stride + 1) * ihdr.h));
  }

  // --- unfilter ---
  const recon = Buffer.alloc(stride * ihdr.h);
  for (let y = 0; y < ihdr.h; y++) {
    const ft = raw[y * (stride + 1)];
    const rs = (y * (stride + 1)) + 1;
    const ro = y * stride;
    const po = ro - stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[rs + x];
      const a = x >= bpp ? recon[ro + x - bpp] : 0;
      const b = y > 0 ? recon[po + x] : 0;
      const c = (x >= bpp && y > 0) ? recon[po + x - bpp] : 0;
      let r;
      switch (ft) {
        case 0: r = v; break;
        case 1: r = v + a; break;
        case 2: r = v + b; break;
        case 3: r = v + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          r = v + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c));
          break;
        }
        default: throw new Error("decodePNG: filter type " + ft);
      }
      recon[ro + x] = r & 0xFF;
    }
  }

  // --- expand to straight-alpha RGBA8 (same pixels a browser would give) ---
  const { w, h } = ihdr;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = y * stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      switch (ihdr.color) {
        case 0:
          if (ihdr.depth === 1) {
            // bd1 grey: sample 0 -> black glyph, 1 -> white bg, opaque.
            const bit = (recon[row + (x >> 3)] >> (7 - (x & 7))) & 1;
            const g = bit ? 255 : 0;
            out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255;
          } else {
            const g = recon[row + x];
            out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255;
          }
          break;
        case 2: {
          const p = row + x * 3;
          out[o] = recon[p]; out[o + 1] = recon[p + 1]; out[o + 2] = recon[p + 2];
          out[o + 3] = 255;
          break;
        }
        case 4: {
          const p = row + x * 2;
          out[o] = recon[p]; out[o + 1] = recon[p]; out[o + 2] = recon[p];
          out[o + 3] = recon[p + 1];
          break;
        }
        case 6: {
          const p = row + x * 4;
          out[o] = recon[p]; out[o + 1] = recon[p + 1];
          out[o + 2] = recon[p + 2]; out[o + 3] = recon[p + 3];
          break;
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

// ============================================================================
// Canvas 2D shim - implements EXACTLY what js/runtime/gfx.js, js/smoke.js and
// dev.html use: fillStyle "rgb(r,g,b)", globalCompositeOperation
// ("source-over", "difference" for inverted text), imageSmoothingEnabled
// (ignored: always nearest-neighbour), fillRect, drawImage (3-arg and 9-arg,
// clipped to canvas AND source rect clipped to image bounds),
// getImageData (outside pixels = 0,0,0,0), putImageData (+ dirty-rect
// overload), save/restore, createImageData. Anything else throws
// "unsupported canvas op: ...". Bitmaps are RGBA8 straight alpha,
// initialised to transparent black (browsers do the same; new windows are
// explicitly erased to white by gfx.js).
// ============================================================================
function parseColor(s) {
  if (typeof s !== "string") throw new Error("unsupported canvas op: fillStyle = " + s);
  let m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 255 : Math.round(+m[4] * 255)];
  m = /^#([0-9a-fA-F]{6})$/.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  m = /^#([0-9a-fA-F]{3})$/.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return [((n >> 8) & 15) * 17, ((n >> 4) & 15) * 17, (n & 15) * 17, 255];
  }
  throw new Error("unsupported canvas op: fillStyle " + JSON.stringify(s));
}

// Port of the compositing formula: for blend function B,
//   co = as*(1-ab)*Cs + as*ab*B(Cb,Cs) + (1-as)*ab*Cb,  ao = as + ab*(1-as).
// source-over: B = Cb; difference: B = |Cb - Cs| (opaque dst + opaque white
// src under "difference" = NOT dst, which is what gfx.js drawText expects).
function blendPixel(dst, di, sr, sg, sb, sa, op, ga) {
  const as = (sa / 255) * ga;                    // source alpha 0..1
  if (as <= 0) return;
  const ab = dst[di + 3] / 255;
  const ao = as + ab * (1 - as);
  if (ao <= 0) { dst[di + 3] = 0; return; }
  const cs0 = sr / 255, cs1 = sg / 255, cs2 = sb / 255;
  const cb0 = dst[di] / 255, cb1 = dst[di + 1] / 255, cb2 = dst[di + 2] / 255;
  let b0, b1, b2;
  if (op === "source-over") {
    if (as === 1) { dst[di] = sr; dst[di + 1] = sg; dst[di + 2] = sb; dst[di + 3] = 255; return; }
    b0 = cb0; b1 = cb1; b2 = cb2;
  } else if (op === "difference") {
    b0 = Math.abs(cb0 - cs0); b1 = Math.abs(cb1 - cs1); b2 = Math.abs(cb2 - cs2);
  } else {
    throw new Error("unsupported canvas op: globalCompositeOperation " + JSON.stringify(op));
  }
  dst[di] = (as * (1 - ab) * cs0 + as * ab * b0 + (1 - as) * ab * cb0) / ao * 255;
  dst[di + 1] = (as * (1 - ab) * cs1 + as * ab * b1 + (1 - as) * ab * cb1) / ao * 255;
  dst[di + 2] = (as * (1 - ab) * cs2 + as * ab * b2 + (1 - as) * ab * cb2) / ao * 255;
  dst[di + 3] = ao * 255;
}

function srcPixels(img) {
  if (!img || !(img._buf instanceof Uint8ClampedArray) ||
      !(img.width > 0) || !(img.height > 0)) {
    throw new Error("drawImage: source is not a canvas/Image with pixels");
  }
  return { buf: img._buf, w: img.width | 0, h: img.height | 0 };
}

function makeContext(canvas) {
  const ctx = {
    fillStyle: "rgb(0,0,0)",
    strokeStyle: "rgb(0,0,0)",
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    filter: "none",
    lineWidth: 1,
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    shadowBlur: 0, shadowColor: "rgba(0,0,0,0)", shadowOffsetX: 0, shadowOffsetY: 0,

    fillRect(x, y, w, h) {
      const W = canvas.width, H = canvas.height;
      const dst = canvas._buf;
      const [r, g, b, a] = parseColor(ctx.fillStyle);
      if (a === 0 || w <= 0 || h <= 0) return;
      const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(W, Math.floor(x + w)), y1 = Math.min(H, Math.floor(y + h));
      const op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
      for (let yy = y0; yy < y1; yy++) {
        let di = (yy * W + x0) * 4;
        for (let xx = x0; xx < x1; xx++, di += 4) blendPixel(dst, di, r, g, b, a, op, ga);
      }
    },

    // 3-arg: drawImage(img, dx, dy). 9-arg: (img, sx, sy, sw, sh, dx, dy, dw, dh).
    drawImage(img, a1, a2, a3, a4, a5, a6, a7, a8) {
      const s = srcPixels(img);
      let sx, sy, sw, sh, dx, dy, dw, dh;
      if (a3 === undefined) {
        sx = 0; sy = 0; sw = s.w; sh = s.h;
        dx = a1; dy = a2; dw = s.w; dh = s.h;
      } else if (a8 !== undefined) {
        sx = a1; sy = a2; sw = a3; sh = a4;
        dx = a5; dy = a6; dw = a7; dh = a8;
      } else {
        throw new Error("unsupported canvas op: drawImage arity " + (arguments.length));
      }
      if (!(sw > 0) || !(sh > 0) || !(dw > 0) || !(dh > 0)) return;
      // Clip the source rect to the image bounds, shifting/scaling the dest
      // rect proportionally (browser behaviour for out-of-bounds sources).
      if (sx < 0 || sy < 0 || sx + sw > s.w || sy + sh > s.h) {
        const nx = Math.max(0, sx), ny = Math.max(0, sy);
        const nxe = Math.min(s.w, sx + sw), nye = Math.min(s.h, sy + sh);
        const nsw = nxe - nx, nsh = nye - ny;
        if (nsw <= 0 || nsh <= 0) return;
        const kx = dw / sw, ky = dh / sh;
        dx += (nx - sx) * kx; dy += (ny - sy) * ky;
        dw = nsw * kx; dh = nsh * ky;
        sx = nx; sy = ny; sw = nsw; sh = nsh;
      }
      // Clip the dest rect to the canvas.
      const W = canvas.width, H = canvas.height, dst = canvas._buf;
      const px0 = Math.max(0, Math.floor(dx)), py0 = Math.max(0, Math.floor(dy));
      const px1 = Math.min(W, Math.ceil(dx + dw)), py1 = Math.min(H, Math.ceil(dy + dh));
      if (px1 <= px0 || py1 <= py0) return;
      const op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
      // Nearest-neighbour: map the destination pixel centre to a source texel.
      const kx = sw / dw, ky = sh / dh;
      const sxEnd = sx + sw, syEnd = sy + sh;
      for (let Y = py0; Y < py1; Y++) {
        let syy = sy + Math.floor((Y + 0.5 - dy) * ky);
        if (syy < sy) syy = sy; else if (syy >= syEnd) syy = syEnd - 1;
        const srow = syy * s.w;
        let di = (Y * W + px0) * 4;
        for (let X = px0; X < px1; X++, di += 4) {
          let sxx = sx + Math.floor((X + 0.5 - dx) * kx);
          if (sxx < sx) sxx = sx; else if (sxx >= sxEnd) sxx = sxEnd - 1;
          const si = (srow + sxx) * 4;
          const sa = s.buf[si + 3];
          if (sa !== 0) blendPixel(dst, di, s.buf[si], s.buf[si + 1], s.buf[si + 2], sa, op, ga);
        }
      }
    },

    getImageData(x, y, w, h) {
      x = Math.floor(x); y = Math.floor(y);
      w = Math.floor(w); h = Math.floor(h);
      if (w <= 0 || h <= 0) throw new Error("IndexSizeError: getImageData(" + w + "," + h + ")");
      const W = canvas.width, H = canvas.height, src = canvas._buf;
      const data = new Uint8ClampedArray(w * h * 4);   // outside the canvas stays 0,0,0,0
      for (let yy = 0; yy < h; yy++) {
        const sy = y + yy;
        if (sy < 0 || sy >= H) continue;
        for (let xx = 0; xx < w; xx++) {
          const sx = x + xx;
          if (sx < 0 || sx >= W) continue;
          const si = (sy * W + sx) * 4, di = (yy * w + xx) * 4;
          data[di] = src[si]; data[di + 1] = src[si + 1];
          data[di + 2] = src[si + 2]; data[di + 3] = src[si + 3];
        }
      }
      return { width: w, height: h, data };
    },

    putImageData(id, dx, dy, dirtyX, dirtyY, dirtyW, dirtyH) {
      dx = Math.floor(dx); dy = Math.floor(dy);
      let x0 = 0, y0 = 0, x1 = id.width, y1 = id.height;
      if (dirtyX !== undefined) {                    // dirty-rect overload
        x0 = Math.floor(dirtyX); y0 = Math.floor(dirtyY);
        x1 = x0 + Math.floor(dirtyW); y1 = y0 + Math.floor(dirtyH);
        x0 = Math.max(0, x0); y0 = Math.max(0, y0);
        x1 = Math.min(id.width, x1); y1 = Math.min(id.height, y1);
      }
      const W = canvas.width, H = canvas.height, dst = canvas._buf;
      // putImageData REPLACES pixels (no blending, gco/globalAlpha ignored)
      // and is clipped to the canvas.
      for (let y = y0; y < y1; y++) {
        const ty = dy + y;
        if (ty < 0 || ty >= H) continue;
        for (let x = x0; x < x1; x++) {
          const tx = dx + x;
          if (tx < 0 || tx >= W) continue;
          const si = (y * id.width + x) * 4, di = (ty * W + tx) * 4;
          dst[di] = id.data[si]; dst[di + 1] = id.data[si + 1];
          dst[di + 2] = id.data[si + 2]; dst[di + 3] = id.data[si + 3];
        }
      }
    },

    createImageData(w, h) {
      return { width: Math.floor(w), height: Math.floor(h),
               data: new Uint8ClampedArray(Math.floor(w) * Math.floor(h) * 4) };
    },

    // Trivial state stack (fillStyle/gco/globalAlpha/smoothing).
    save() {
      (ctx._stack || (ctx._stack = [])).push(
        [ctx.fillStyle, ctx.globalCompositeOperation, ctx.globalAlpha, ctx.imageSmoothingEnabled]);
    },
    restore() {
      const s = ctx._stack && ctx._stack.pop();
      if (s) {
        ctx.fillStyle = s[0]; ctx.globalCompositeOperation = s[1];
        ctx.globalAlpha = s[2]; ctx.imageSmoothingEnabled = s[3];
      }
    },
  };
  // Any other method call fails loudly so an unported op is noticed.
  return new Proxy(ctx, {
    get(t, p) {
      if (p in t) return t[p];
      if (typeof p === "symbol" || p === "then") return undefined;
      return function unsupportedCanvasOp() {
        throw new Error("unsupported canvas op: " + String(p));
      };
    },
  });
}

// ============================================================================
// Canvas-like element (document.createElement("canvas") + the #screen element)
// ============================================================================
class CanvasShim {
  constructor(w, h) {
    this._w = Math.max(0, Math.floor(w) || 0);
    this._h = Math.max(0, Math.floor(h) || 0);
    this._buf = new Uint8ClampedArray(this._w * this._h * 4);
    this._listeners = Object.create(null);
    this._ctx = null;
    this.id = "";
    this.style = {};                 // CSS declaration stub (only written to)
    this.clientWidth = 0; this.clientHeight = 0;
    this.naturalWidth = 0; this.naturalHeight = 0;  // harmless on canvas
  }
  get width() { return this._w; }
  set width(v) {
    this._w = Math.max(0, Math.floor(Number(v)) || 0);
    this._buf = new Uint8ClampedArray(this._w * this._h * 4);   // resize resets to transparent
  }
  get height() { return this._h; }
  set height(v) {
    this._h = Math.max(0, Math.floor(Number(v)) || 0);
    this._buf = new Uint8ClampedArray(this._w * this._h * 4);
  }
  getContext(kind) {
    if (kind !== "2d") return null;                  // browser: unsupported type -> null
    if (!this._ctx) this._ctx = makeContext(this);
    return this._ctx;
  }
  // Layout box: both pages style #screen {width:1280px;height:480px} for the
  // 640x240 bitmap (2x). smoke.js cli() and events.js evScreenPos() share this
  // element, so only consistency between them is required.
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 1280, bottom: 480, width: 1280, height: 480, x: 0, y: 0 };
  }
  addEventListener(type, fn) {
    (this._listeners[type] || (this._listeners[type] = [])).push(fn);
  }
  removeEventListener(type, fn) {
    const l = this._listeners[type];
    if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  }
  dispatchEvent() { return true; }   // tests inject via evOnKeydown/evEmitPen directly
  focus() {}
  blur() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  hasPointerCapture() { return false; }
}

// ============================================================================
// Image shim - the src setter decodes data:image/png;base64,... SYNCHRONOUSLY
// and fires onload, because gfx.js loadImage() checks
// `img.complete && img.naturalWidth` immediately after assigning src
// ("sync decode (headless)" fast path). onload is assigned before src there,
// so the synchronous callback resolves the promise first; the follow-up check
// resolves it again (a no-op for an already-settled Promise).
// ============================================================================
class ImageShim {
  constructor() {
    this._src = "";
    this.complete = false;
    this.naturalWidth = 0; this.naturalHeight = 0;
    this.width = 0; this.height = 0;
    this.onload = null;
    this.onerror = null;
    this._buf = null;
    this._listeners = Object.create(null);
  }
  get src() { return this._src; }
  set src(v) {
    this._src = String(v);
    this.complete = false;
    this.naturalWidth = this.naturalHeight = this.width = this.height = 0;
    this._buf = null;
    let dec = null, err = null;
    const m = /^data:image\/png;base64,(.*)$/.exec(this._src.replace(/\s/g, ""));
    if (m) {
      try {
        dec = decodePNG(Buffer.from(m[1], "base64"));
      } catch (e) {
        err = e;
      }
    } else {
      err = new Error("unsupported image source: " + this._src.slice(0, 64));
    }
    if (err) {
      this.complete = true;                            // browser: failed load is "complete"
      if (typeof this.onerror === "function") this.onerror(err);
      else throw err;                                  // no handler: fail loudly in the harness
      return;
    }
    this._buf = dec.data;
    this.width = this.naturalWidth = dec.width;
    this.height = this.naturalHeight = dec.height;
    this.complete = true;
    if (typeof this.onload === "function") this.onload();
  }
  addEventListener(type, fn) {
    (this._listeners[type] || (this._listeners[type] = [])).push(fn);
  }
  removeEventListener() {}
  decode() { return Promise.resolve(this); }
}

// ============================================================================
// Browser globals
// ============================================================================
function installGlobals(html) {
  // #screen: parse id/width/height from the markup (both pages ship
  // <canvas id="screen" width="640" height="240">).
  const cm = /<canvas\b([^>]*)>/i.exec(html);
  let sw = 640, sh = 240;
  if (cm) {
    const attrs = cm[1];
    const wm = /\bwidth\s*=\s*["']?(\d+)/i.exec(attrs);
    const hm = /\bheight\s*=\s*["']?(\d+)/i.exec(attrs);
    if (wm) sw = +wm[1];
    if (hm) sh = +hm[1];
  } else {
    throw new Error("run.js: no <canvas> element with id=\"screen\" found in the page");
  }
  const screen = new CanvasShim(sw, sh);
  screen.id = "screen";

  const docListeners = Object.create(null);
  globalThis.document = {
    hidden: false,
    visibilityState: "visible",
    getElementById(id) { return id === "screen" ? screen : null; },
    createElement(tag) {
      if (String(tag).toLowerCase() === "canvas") return new CanvasShim(300, 150);  // browser default size
      throw new Error("unsupported document.createElement(" + JSON.stringify(tag) + ")");
    },
    addEventListener(type, fn) {
      (docListeners[type] || (docListeners[type] = [])).push(fn);
    },
    removeEventListener(type, fn) {
      const l = docListeners[type];
      if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
    },
    dispatchEvent() { return true; },
    body: { appendChild() {}, style: {} },
  };

  globalThis.Image = ImageShim;

  // Frame pump: events.js evRaf uses requestAnimationFrame when present.
  // ~16ms keeps IOYIELD's ">= 5ms" frame assertion honest (a 0ms callback
  // would make the smoke test fail on timing).
  if (typeof globalThis.requestAnimationFrame !== "function") {
    globalThis.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16);
    globalThis.cancelAnimationFrame = id => clearTimeout(id);
  }

  // NOT shimmed (verified unused by dev.html/index.html/js/**): window, self,
  // navigator, localStorage, HTMLElement, PointerEvent, matchMedia,
  // devicePixelRatio, getComputedStyle, fetch, AudioContext - all remaining
  // references live in comments only (BEEP guards AudioContext with typeof).
}

// ============================================================================
// Script extraction + run
// ============================================================================
function extractScripts(html) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const parts = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    if (/\bsrc\s*=/i.test(m[1] || "")) continue;    // external scripts: none in these pages
    parts.push(m[2]);
  }
  if (!parts.length) throw new Error("pageshim: no inline <script> blocks found");
  return parts.join("\n;\n");
}


module.exports = {
  installGlobals, extractScripts, encodePNG, decodePNG,
  CanvasShim, ImageShim, makeContext, parseColor,
};
