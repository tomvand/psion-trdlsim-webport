/* ============================================================================
 * TRDLsim webport - js/stock.js
 *
 * Translation of stock.opp / stock.oph (rolling stock database).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Sources: stock.opp, stock.oph (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT stock/consist -> classes (ALLOC(SIZEOF) zero-fill -> constructor);
 * list fields are JS arrays (PEEKW -> .length, PEEKL at 2+4*i -> [i]).
 * getstockbyname uses plain `=` (stock.opp:25, unlike the UPPER$ wrappers
 * in getsignalbyname/getcircuitbyname) -> case-sensitive ===.
 * loadstock: the ADDR(txt$)+1 / POKEB length-prefix dance is absorbed by
 * text-mode IOREAD (fs.js header) - the callback receives the line content;
 * VAL has no ONERR in the source, so a malformed line throws (faithful).
 * No IOCLOSE after the read loop: the source leaks the handle (kept,
 * bugfix-list item, same pattern as initialisepanel).
 * License: MIT (c) tomvand
 * ========================================================================== */

class stock {
  constructor() {
    this.name = "";
    this.length = 0;
    this.weight = 0;
    this.power = 0;
    this.maxte = 0;
    this.maxspeed = 0;
  }
}

class consist {
  constructor() {
    this.numlist = null;
    this.stocklist = null;
    this.length = 0;
    this.weight = 0;
    this.power = 0;
    this.maxte = 0;
    this.maxspeed = 0;
  }
}

function createstock(name, length, weight, maxspeed, power, maxte) {
  const addr = new stock();
  addr.name = name;
  addr.length = length;
  addr.weight = weight;
  addr.power = power;
  addr.maxte = maxte;
  addr.maxspeed = maxspeed;

  stocklist = addptrlist(stocklist, addr);

  return addr;
}

function getstockbyname(name) {
  let i = 0;
  const num = stocklist.length;
  while (i < num) {
    const s = stocklist[i];
    if (s.name === name) {
      return s;
    }
    i += 1;
  }

  return null;
}

function createconsist() {
  const addr = new consist();
  addr.numlist = createlist();
  addr.stocklist = createlist();
  addr.length = 0;
  addr.weight = 0;
  addr.power = 0;
  addr.maxte = 0;
  addr.maxspeed = 999;

  return addr;
}

function addstocktoconsist(c, s, num) {
  c.numlist = addptrlist(c.numlist, num);
  c.stocklist = addptrlist(c.stocklist, s);

  c.length = c.length + num * s.length;
  c.weight = c.weight + num * s.weight;
  c.power = c.power + num * s.power;
  c.maxte = c.maxte + num * s.maxte;

  if (s.maxspeed < c.maxspeed) {
    c.maxspeed = s.maxspeed;
  }
}

function loadstock() {
  let fttb, ret;
  let txt = "";
  let name, length, weight, maxspeed, power, maxte;

  // Open stock.ttb
  ret = IOOPEN(v => { fttb = v; }, ttDir + "\\stock.ttb", 0x0020 | 0x0400);
  if (ret < 0) {
    gIPRINT("stock.ttb not found");
    return;
  }

  // Read entries
  while (true) {
    ret = IOREAD(fttb, v => { txt = v; }, 255);
    if (ret === -36) {
      break;
    } else if (ret < 0) {
      gIPRINT("Kan stock.ttb niet verder lezen! (" + NUM$(ret, 4) + ")");
      break;
    }
    while (LEFT$(txt, 1) === " " || LEFT$(txt, 1) === CHR$(9)) {
      txt = RIGHT$(txt, LEN(txt) - 1);
    }
    while (RIGHT$(txt, 1) === " " || RIGHT$(txt, 1) === CHR$(9)) {
      txt = LEFT$(txt, LEN(txt) - 1);
    }
    // Parse entry
    // Name,length,weight,maxspeed,power,maxte
    let r = getnextargument(txt);
    name = r.arg; txt = r.txt;
    r = getnextargument(txt);
    length = VAL(r.arg); txt = r.txt;
    r = getnextargument(txt);
    weight = VAL(r.arg); txt = r.txt;
    r = getnextargument(txt);
    maxspeed = INT(VAL(r.arg)); txt = r.txt;
    r = getnextargument(txt);
    power = VAL(r.arg); txt = r.txt;
    r = getnextargument(txt);
    maxte = VAL(r.arg); txt = r.txt;

    // Create stock
    createstock(name, length, weight, maxspeed, power, maxte);
  }
  // Source leaks fttb here (latent bug, kept)
}
