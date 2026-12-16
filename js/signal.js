/* ============================================================================
 * TRDLsim webport - js/signal.js
 *
 * Translation of SIGNAL.OPP / SIGNAL.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: SIGNAL.OPP, SIGNAL.OPH (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT signal -> class signal; locklist is a JS array of circuit/junction
 * pointers (list.js). OPL ALLOC zero-fill: aspect stays 0 (=SIG_ASPECT_RED)
 * - never assigned by createsignal, and updatesignal RETURNs before the
 * aspect/draw block for BUFFER/PORTAL/UNPROTECTED (OPL does the same).
 * berthhandle: NULL -> null (window id or null). speed%=NULL -> null (dead
 * field, never read). nextsig/dir/last/temp are function-locals shared
 * across the aspect walk and the berth-passing block exactly as in OPL
 * (LOCAL zero-init, no reset between the two sections).
 * DIRCHANGE (2026-12, matches SIGNAL.OPP for the Psion backport): the
 * dir% flips use edgeismirror (circuit.js) at each aspect-walk step; the
 * RESERVED compare uses the frame-walk dir% (not s.dir); the lock-release
 * walk restarts dir% from the signal before its first step.
 * License: MIT (c) tomvand
 * ========================================================================== */

class signal {
  constructor() {
    this.name = "";
    this.dir = 0;
    this.link_name = "";
    this.link = null;             // gekoppeld circuit
    this.type = 0;                // MAN, AUTO, BUFFER, PORTAL, UNPROTECTED
    this.mode = 0;                // Rijden op zicht?
    this.state = 0;               // OFF, ACTIVE, CANCEL
    this.x = 0;
    this.y = 0;
    this.sprite = 0;
    this.aspect = 0;              // zero-fill: 0 = SIG_ASPECT_RED (OPL ALLOC)
    this.laststate = 0;
    this.lastaspect = 0;
    this.speed = null;            // NULL = geen limiet (dode veld)
    this.berth = "";
    this.berthhandle = null;
    this.lastberth = "";
    this.berthx = 0;
    this.berthy = 0;
    this.berthalign = 0;
    this.berthgroup = "";
    this.berthname = "";
    this.berthapproachname = "";
    this.showname = "";
    this.locklist = null;         // ptrlijst met gelockte circuits
    this.canceltimer = 0;
    this.route = "";
    this.route_through = 0;
    this.route_unprotected = 0;
    this.route_auto = 0;
  }
}

function createsignal(name, dir, block, type, x, y, sprite, berthx, berthy, berthalign) {
  const addr = new signal();
  addr.name = name;
  addr.dir = dir;
  addr.link_name = block;
  addr.link = null;
  addr.type = type;
  addr.mode = SIG_MODE_NOR;
  addr.x = x;
  addr.y = y;
  addr.sprite = sprite;
  addr.berthx = berthx;
  addr.berthy = berthy;
  addr.berthalign = berthalign;
  addr.berth = "";
  addr.berthhandle = null;
  addr.lastberth = "";
  addr.speed = null;              // NULL=geen limiet
  addr.laststate = STATE_FREE;
  addr.lastaspect = SIG_ASPECT_UNDEFINED;
  addr.showname = "";
  addr.canceltimer = 0;
  addr.locklist = null;
  if (type === SIG_TYPE_AUTO) {
    addr.state = SIG_STATE_ACTIVE;
  } else {
    addr.state = SIG_STATE_OFF;
  }
  addr.berthgroup = "";
  addr.berthname = "";
  addr.berthapproachname = "";
  addr.route = "";
  addr.route_through = 0;
  addr.route_unprotected = 0;
  addr.route_auto = 0;
  signallist = addptrlist(signallist, addr);
  return addr;
}

function updatesignal(s) {
  let aspect, state, nextsig = null, dir;
  let c = null, last = null, temp = null, c2;
  let j;
  let berth;

  // Kijk of tijd bespaard kan worden op MAN seinen
  if (s.type === SIG_TYPE_MAN) {
    if (s.state === SIG_STATE_CANCEL) {
      s.canceltimer = s.canceltimer - delta * signallist.length / sigsperframe;
      c = s.link;
      if (s.canceltimer <= 0 || c.state === STATE_FREE) {
        //				printmessage:("~Cancelling "+s.name+" complete!")
        signalreleaselocks(s);
        s.state = SIG_STATE_OFF;
        s.mode = SIG_MODE_NOR;
      }
    }
    if ((s.state === SIG_STATE_OFF && s.lastaspect === SIG_ASPECT_RED && s.aspect === SIG_ASPECT_RED) ||
        (s.state === SIG_STATE_CANCEL && s.aspect === SIG_ASPECT_RED)) {
      return;
    }
  }

  // Bepaal aspect voor speciale gevallen
  aspect = -1;
  if (s.state !== SIG_STATE_ACTIVE && s.type === SIG_TYPE_MAN) {
    aspect = SIG_ASPECT_RED;
    // Let op: geen return ivm SPADs detecteren!
  } else if (s.type === SIG_TYPE_BUFFER) {
    aspect = SIG_ASPECT_RED;
    return;
  } else if (s.type === SIG_TYPE_PORTAL) {
    s.aspect = SIG_ASPECT_GREEN;
    c = s.link;
    if (s.laststate === STATE_BLOCKED && c.state !== STATE_BLOCKED && s.berthhandle !== null) {
      clearberth(s);
    }
    s.laststate = c.state;
    return;
  } else if (s.type === SIG_TYPE_UNPROTECTED) {
    s.aspect = SIG_ASPECT_SHUNT;
    c = s.link;
    if (s.laststate === STATE_BLOCKED && c.state !== STATE_BLOCKED && s.berthhandle !== null) {
      clearberth(s);
    }
    s.laststate = c.state;
    return;
  }

  // Bepaal ASPECT
  c = s.link;
  temp = c;
  dir = s.dir;
  last = null;
  c = getnextcircuit(temp, dir, last);
  // RANDDIRCHANGE: draai bij het oversteken van de gespiegelde rand
  // (zie edgeismirror), voor elk volgend objecttype
  if (c !== null && edgeismirror(temp, c)) {
    dir = oppositedir(dir);
  }
  last = temp;
  while (aspect === -1) {
    if (c === null) {
      aspect = SIG_ASPECT_RED;
      break;
    } else {
      if (c.type === TYPE_JUNCTION) {
        j = c;
        if (j.tgt_dir !== j.dir) {
          aspect = SIG_ASPECT_RED;
          break;
        }
      }
      state = getcircuitstate(c);
      if (state === STATE_BLOCKED) {
        if (s.mode === SIG_MODE_SHUNT) {
          aspect = SIG_ASPECT_SHUNT;
        } else {
          aspect = SIG_ASPECT_RED;
        }
        break;
      }
      if ((state === STATE_FREE && s.type === SIG_TYPE_MAN)) {
        aspect = SIG_ASPECT_RED;
        break;
      }
      // RANDDIRCHANGE: vergelijk met de looprichting (dir, al in het frame
      // van c na een spiegelrand), niet met de seinrichting - anders RED
      // over een gespiegelde rand terwijl de rijweg vrij is. Voor panels
      // zonder spiegelrand is dir===s.dir, dus gelijk.
      if ((state === STATE_RESERVED && getcircuitworkingdir(c) !== dir)) {
        aspect = SIG_ASPECT_RED;
        break;
      }
      if (c.type === TYPE_CIRCUIT) {
        nextsig = c.signal[dir];
        if (nextsig !== null) {
          if (s.mode === SIG_MODE_SHUNT) {
            aspect = SIG_ASPECT_SHUNT;
          } else if (nextsig.type === SIG_TYPE_BUFFER) {
            aspect = SIG_ASPECT_YELLOW;
            break;
          } else if (nextsig.type === SIG_TYPE_PORTAL) {
            aspect = SIG_ASPECT_GREEN;
            break;
          } else if (nextsig.type === SIG_TYPE_UNPROTECTED) {
            aspect = SIG_ASPECT_RED;
            break;
          } else {
            if (nextsig.aspect === SIG_ASPECT_RED || nextsig.aspect === SIG_ASPECT_SHUNT) {
              aspect = SIG_ASPECT_YELLOW;
              break;
            }
            aspect = SIG_ASPECT_GREEN;
          }
          break;
        }
      }
    }
    temp = c;
    c = getnextcircuit(temp, dir, last);
    // RANDDIRCHANGE: draai bij het oversteken van de gespiegelde rand
    if (c !== null && edgeismirror(temp, c)) {
      dir = oppositedir(dir);
    }
    last = temp;
  }

  // Stel aspect in
  s.aspect = aspect;

  // Teken sein
  if (aspect !== s.lastaspect) {
    gUSE(panel_window);
    gAT(s.x * TILE_WIDTH, s.y * TILE_HEIGHT);
    gCOPY(bmp_signal, s.sprite * TILE_WIDTH, s.aspect * TILE_HEIGHT, TILE_WIDTH, TILE_HEIGHT, 3);
  }

  // Geef berth door als sein is gepasseerd
  // en verwijder locks
  c = s.link;
  c2 = c;
  // RANDDIRCHANGE: dir was de looprichting van de aspectbepaling (mogelijk
  // al over een spiegelrand gedraaid en ver weg); hier opnieuw starten
  // vanaf de seinrichting.
  dir = s.dir;
  c = getnextcircuit(c, dir, null);
  // RANDDIRCHANGE: draai bij het oversteken van de gespiegelde rand
  if (c !== null && edgeismirror(c2, c)) {
    dir = oppositedir(dir);
  }
  if (c !== null) {
    if ((getcircuitstate(c) === STATE_BLOCKED && s.laststate !== STATE_BLOCKED &&
         s.lastaspect !== SIG_ASPECT_RED && c2.state === STATE_BLOCKED)) {
      s.laststate = c.state;
      // Sein springt op rood
      // Release locks als sein handmatig en niet op auto
      if (s.type === SIG_TYPE_MAN) {
        //				printmessage:("~-Manual signal "+s.name+" passed")
        if (s.state === SIG_STATE_ACTIVE) { // AND mode=NOR // changed 02-05-2013
          signalsettrainlocks(s);
          if (s.mode === SIG_MODE_NOR) {
            signalreleaselocks(s);
            s.state = SIG_STATE_OFF;
          }
          //					printmessage:("~-Signal "+s.name+" deactivated")
        } else if (s.state !== SIG_STATE_ACTIVE) {
          printmessage("!SIGNAL " + s.name + " PASSED AT DANGER");
        }
      }
      // Geef berth door
      // nextsig werkt niet, omdat pad is geblokkeerd door
      // eigen trein...
      berth = s.berth;
      // Zoek volgend sein
      while (c !== null && nextsig === null) {
        if (c.type === TYPE_CIRCUIT) {
          nextsig = c.signal[dir];
        }
        temp = c;
        c = getnextcircuit(temp, dir, last);
        // RANDDIRCHANGE: draai bij het oversteken van de gespiegelde rand
        if (c !== null && edgeismirror(temp, c)) {
          dir = oppositedir(dir);
        }
        last = temp;
      }
      clearberth(s);
      if (nextsig !== null) {
        if (berth !== "") {
          setberth(nextsig, berth);
        } else if (c2.workingdir === s.dir) {
          setberth(nextsig, GEN$(alarm_nr, 6));
          PRINT(CHR$(7) + CHR$(7) + CHR$(7));
          printmessage("ALARM NUMBER " + GEN$(alarm_nr, 6) + " GENERATED");
          alarm_nr += 1;
        }
      }
    } else {
      s.laststate = c.state;
    }
  }
  s.lastaspect = aspect;
}

function signalreleaselocks(s) {
  if (s.locklist === null) {
    printmessage("~locklist=NULL");
    return;
  }
  const num = s.locklist.length;
  let i = 0;
  while (i < num) {
    const ptr = s.locklist[i];
    releasecircuitbysignal(ptr);
    i += 1;
  }
  s.locklist = null;
}

function signalsettrainlocks(s) {
  if (s.locklist === null) {
    return;
  }
  const num = s.locklist.length;
  let i = 0;
  while (i < num) {
    const ptr = s.locklist[i];
    lockcircuitbytrain(ptr);
    i += 1;
  }
}

function updatesignals() {
  // Gebruik overbodige framerate voor seinen
  const numsigs = signallist.length;
  let i = 0;
  while (i < sigsperframe) {
    cur_sig += 1;
    if (cur_sig >= numsigs) {
      cur_sig = 0;
    }
    const cursig = signallist[cur_sig];
    updatesignal(cursig);
    i += 1;
  }
}

function getsignalbyname(tgtname) {
  let i = 0;
  const num = signallist.length;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.name) === UPPER$(tgtname)) {
      return s;
    }
    i += 1;
  }
  return null;
}

function getsignalbyberthname(group, name) {
  let i = 0;
  const num = signallist.length;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(name) === UPPER$(s.berthname) && UPPER$(group) === UPPER$(s.berthgroup)) {
      return s;
    }
    i += 1;
  }
  return null;
}

function setberth(s, string) {
  let hWnd, align;
  let x, y, w;
  let i, num, txt;
  let ttb, delay;

  if (s.showname === "") {
    txt = string;
  } else {
    txt = "[" + s.showname + "]";
  }

  if (s.showname === "" && s.berthapproachname !== "") {
    delay = "";
    ttb = gettimetablebyname(txt);
    if (ttb !== null) {
      if (ttb.delay > 0) {
        delay = " (+" + NUM$(ttb.delay, 5) + ")";
      } else if (ttb.delay < 0) {
        delay = " (" + NUM$(ttb.delay, 5) + ")";
      }
    }
    printmessage("#" + s.berthapproachname + ": train " + txt + " approaching" + delay);
  }

  hWnd = s.berthhandle;
  align = s.berthalign;
  if (hWnd !== null) {
    gCLOSE(hWnd);
    num = berthlist.length;
    i = num - 1;
    while (i >= 0) {
      if (berthlist[i] === hWnd) {
        berthlist = removeintfromlist(berthlist, i);
      }
      i -= 1;
    }
  }
  w = LEN(txt) * 4;
  y = s.berthy * 8;
  if (align === TEXT_ALIGN_RIGHT) {
    x = s.berthx * 4 - w + 4;
  } else {
    x = s.berthx * 4;
  }
  hWnd = gCREATE(x - viewx, y - viewy, w, 8, 1);
  berthlist = addintlist(berthlist, hWnd);
  s.berth = string;
  if (s.berth === "") {
    drawtext4x8(txt, 0, 0, TEXT_ALIGN_LEFT, TEXT_STYLE_NORMAL);
  } else {
    drawtext4x8(txt, 0, 0, TEXT_ALIGN_LEFT, TEXT_STYLE_INVERTED);
  }
  s.berthhandle = hWnd;
  gORDER(console_window, 2);
  gORDER(console_message_window, 1);
  gUSE(panel_window);
}

function showberthname(s, txt) {
  let x, y, w, align, i, num, hWnd;
  s.showname = txt;

  hWnd = s.berthhandle;
  align = s.berthalign;
  if (hWnd !== null) {
    gCLOSE(hWnd);
    num = berthlist.length;
    i = num - 1;
    while (i >= 0) {
      if (berthlist[i] === hWnd) {
        berthlist = removeintfromlist(berthlist, i);
      }
      i -= 1;
    }
  }
  w = (LEN(txt) + 2) * 4;
  y = s.berthy * 8;
  if (align === TEXT_ALIGN_RIGHT) {
    x = s.berthx * 4 - w + 4;
  } else {
    x = s.berthx * 4;
  }
  hWnd = gCREATE(x - viewx, y - viewy, w, 8, 1);
  berthlist = addintlist(berthlist, hWnd);
  if (s.berth === "") {
    drawtext4x8("[" + txt + "]", 0, 0, TEXT_ALIGN_LEFT, TEXT_STYLE_NORMAL);
  } else {
    drawtext4x8("[" + txt + "]", 0, 0, TEXT_ALIGN_LEFT, TEXT_STYLE_INVERTED);
  }
  s.berthhandle = hWnd;
  gORDER(console_window, 2);
  gORDER(console_message_window, 1);
  gUSE(panel_window);
}

function hideberthname(s) {
  s.showname = "";
  if (s.berth !== "") {
    setberth(s, s.berth);
  } else {
    clearberth(s);
  }
}

function clearberth(s) {
  let hWnd, num, i;
  if (s.berthhandle !== null) {
    hWnd = s.berthhandle;
    gCLOSE(hWnd);
    num = berthlist.length;
    i = num - 1;
    while (i >= 0) {
      if (berthlist[i] === hWnd) {
        berthlist = removeintfromlist(berthlist, i);
      }
      i -= 1;
    }
    s.berth = "";
    s.berthhandle = null;
  }

  if (s.showname !== "") {
    showberthname(s, s.showname);
  }
}

function clearberthbyname(name) {
  const num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berth) === UPPER$(name)) {
      clearberth(s);
    }
    i += 1;
  }
}

function replaceberthbyname(name, newname) {
  let num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berth) === UPPER$(name)) {
      setberth(s, newname);
    }
    i += 1;
  }

  // Vervang ook naam van trein
  num = trainlist.length;
  i = 0;
  while (i < num) {
    const t = trainlist[i];
    if (UPPER$(t.name) === UPPER$(name)) {
      t.name = newname;
    }
    i += 1;
  }
}

function reverseberthbyname(name) {
  const num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berth) === UPPER$(name)) {
      reverseberth(s);
      break;
    }
    i += 1;
  }
}

function reverseberth(s) {
  let c, dir, opp;
  let last = null, temp;
  c = s.link;
  dir = oppositedir(s.dir);

  last = null;
  while (c !== null) {
    if (c.type === TYPE_CIRCUIT) {
      opp = c.signal[dir];
      if (opp !== null) {
        setberth(opp, s.berth);
        clearberth(s);
        break;
      }
    }
    temp = c;
    c = getnextcircuit(temp, dir, last);
    last = temp;
  }
}

function splitberthbyname(name, newname) {
  const num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berth) === UPPER$(name)) {
      // Zoek berth in andere richting
      let c = s.link;
      let dir = oppositedir(s.dir);
      let last = null;
      while (c !== null) {
        if (c.type === TYPE_CIRCUIT) {
          const opp = c.signal[dir];
          if (opp !== null) {
            setberth(opp, newname);
            break;
          }
        }
        const temp = c;
        c = getnextcircuit(temp, dir, last);
        last = temp;
      }
      break;
    }
    i += 1;
  }
}

function showberthgroup(group) {
  const num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berthgroup) === UPPER$(group) && s.berthname !== "") {
      showberthname(s, s.berthname);
    }
    i += 1;
  }
}

function hideberthgroup(group) {
  const num = signallist.length;
  let i = 0;
  while (i < num) {
    const s = signallist[i];
    if (UPPER$(s.berthgroup) === UPPER$(group) && s.berthname !== "") {
      hideberthname(s);
    }
    i += 1;
  }
}
