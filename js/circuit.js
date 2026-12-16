/* ============================================================================
 * TRDLsim webport - js/circuit.js
 *
 * Translation of CIRCUIT.OPP / CIRCUIT.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: CIRCUIT.OPP, CIRCUIT.OPH (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCTs -> classes. connect_name/connect/signal keep the OPL 1-based
 * index slots (slot 0 unused): connect_name$(2,255) -> ["","",""].
 * OPL ALLOC memory is treated as zero-filled (workingdir% is never assigned
 * by createcircuit/createjunction in the sources). NULL -> null.
 * DIVERGENCE (documented): getnextcircuit checks cur===null before reading
 * type (OPL PEEKW before the NULL check = read at address 0); the
 * unknown-type debug block (gAT/gPRINT/GET) is gIPRINT + return null
 * (unreachable for parsed panels).
 * Latent source bugs kept: releasecircuitbysignal's junction branch reads
 * the unassigned LOCAL c@ (OPL UB) - the lockedbydirlock term is dropped
 * here with a comment; the pair_asym%=TRUE link check (TRDLsim.opp:351)
 * never fires (parser stores 1), latent bug kept - the dirchange link
 * checks were repaired to =1 by the DIRCHANGE fix (RANDDIRCHANGE in
 * trdlsim.js). edgeismirror below is the topology helper for that fix
 * (CIRCUIT.OPP pendant).
 * License: MIT (c) tomvand
 * ========================================================================== */

class circuit {
  constructor(name, up_name, dn_name, len, lim) {
    this.type = TYPE_CIRCUIT;
    this.name = name;
    this.state = STATE_FREE;
    this.numtrains = 0;
    this.length = len;
    this.speedlim = lim;
    this.lockedbysignal = null;   // addr van signal
    this.lockedbytrain = 0;       // true, false
    this.lockedbydirlock = 0;     // true, false
    this.elementlist = [];
    this.connect_name = ["", up_name, dn_name];
    this.connect = [null, null, null];
    this.signal = [null, null, null];
    this.workingdir = 0;
    this.platform = null;
    this.dirlock_name = "";
    this.dirlock = null;
    this.trainlist = [];
    this.dirchange = 0;           // 1 als richting van trein gekeerd moet worden
  }
}

class platform {
  constructor(locname, platfname, subname, subdir) {
    this.locname = locname;
    this.platfname = platfname;
    this.subname = subname;
    this.subdir = subdir;         // kant waar sub ophoud maar perron niet
  }
}

class dirlock {
  constructor(name) {
    this.name = name;
    this.locklist = [];
    this.lockdir = DIR_NONE;      // Up, Dn, None
  }
}

function createcircuit(name, up_name, dn_name, len, lim) {
  const addr = new circuit(name, up_name, dn_name, len, lim);
  addr.elementlist = createlist();
  addr.trainlist = createlist();
  circuitlist = addptrlist(circuitlist, addr);
  return addr;
}

function createplatform(locname, platfname, subname, subdir, c) {
  const addr = new platform(locname, platfname, subname, subdir);
  c.platform = addr;
}

function createdirlock(name) {
  const addr = new dirlock(name);
  addr.locklist = createlist();
  dirlocklist = addptrlist(dirlocklist, addr);
  return addr;
}

function getcircuitbyname(tgtname) {
  let i = 0;
  const num = circuitlist.length;
  while (i < num) {
    const circ = circuitlist[i];
    if (UPPER$(circ.name) === UPPER$(tgtname)) return circ;
    i += 1;
  }
  return null;
}

function getdirlockbyname(name) {
  let i = 0;
  const num = dirlocklist.length;
  while (i < num) {
    const dl = dirlocklist[i];
    if (UPPER$(dl.name) === UPPER$(name)) return dl;
    i += 1;
  }
  return null;
}

function linkallcircuits() {
  let i = 0;
  gIPRINT("WARNING: Using obsolete function 'linkallcircuits'");
  const num = circuitlist.length;
  while (i < num) {
    const cur = circuitlist[i];
    cur.connect[DIR_UP] = getcircuitbyname(cur.connect_name[DIR_UP]);
    cur.connect[DIR_DN] = getcircuitbyname(cur.connect_name[DIR_DN]);
    i += 1;
  }
}

function setcircuitstate(circ, state) {
  circ.state = state;
  circuitupdateelements(circ);
}

function entercircuit(circ, t) {
  const type = circ.type;
  if (type === TYPE_CIRCUIT) {
    const c = circ;
    c.numtrains = c.numtrains + 1;
    setcircuitstate(c, STATE_BLOCKED);
    c.trainlist = addptrlist(c.trainlist, t);
    if (c.dirlock !== null) {
      dirlockenter(c);
    }
  } else if (type === TYPE_JUNCTION) {
    const j = circ;
    j.numtrains = j.numtrains + 1;
    j.state = STATE_BLOCKED;
    drawjunction(j, 0);
    j.trainlist = addptrlist(j.trainlist, t);
  } else {
    gIPRINT("ERROR: Entering circuit of unknown type!");
  }
}

function leavecircuit(circ, t) {
  let isreversing = 0;
  const type = circ.type;
  if (type === TYPE_CIRCUIT) {
    const c = circ;
    c.numtrains = c.numtrains - 1;
    if (c.numtrains <= 0) {
      c.lockedbytrain = 0;
      if (c.lockedbysignal === null && c.lockedbydirlock === 0) {
        setcircuitstate(c, STATE_FREE);
      } else {
        setcircuitstate(c, STATE_RESERVED);
        if (c.dirlock !== null) {
          dirlockleave(c);
        }
      }
      if (c.numtrains < 0) {
        c.numtrains = 0;
        gIPRINT("ERROR: Leaving circuit '" + c.name + "' which is already empty!");
      }
      // Kijk of trein keert
      const ptr = getnextcircuit(c, c.workingdir, null);
      if (ptr !== null) {
        if (getcircuitstate(ptr) !== STATE_BLOCKED) {
          isreversing = 1;
        }
      }
    }
    // Verwijder trein uit lijst
    let i = 0;
    const num = c.trainlist.length;
    while (i < num) {
      if (c.trainlist[i] === t) {
        c.trainlist = removeptrfromlist(c.trainlist, i);
        break;
      }
      i += 1;
    }
  } else if (type === TYPE_JUNCTION) {
    const j = circ;
    j.numtrains = j.numtrains - 1;
    if (j.numtrains <= 0) {
      j.lockedbytrain = 0;
      if (j.lockedbysignal === null) {
        j.state = STATE_FREE;
      } else {
        j.state = STATE_RESERVED;
      }
      drawjunction(j, 0);
      if (j.numtrains < 0) {
        j.numtrains = 0;
        gIPRINT("ERROR: Leaving junction '" + j.name + "' which is already empty!");
      }
      // Kijk of trein keert
      const ptr = getnextcircuit(j, j.workingdir, null);
      if (ptr !== null) {
        if (getcircuitstate(ptr) !== STATE_BLOCKED) {
          isreversing = 1;
        }
      }
    }
    // Verwijder trein uit lijst
    let i = 0;
    const num = j.trainlist.length;
    while (i < num) {
      if (j.trainlist[i] === t) {
        j.trainlist = removeptrfromlist(j.trainlist, i);
        break;
      }
      i += 1;
    }
  } else {
    gIPRINT("ERROR: Leaving circuit of unknown type!");
  }

  // Unlock verdere rijweg als trein keert
  if (isreversing === 1) {
    let ptr = circ;
    while (true) {
      if (ptr === null) {
        break;
      } else if (ptr.type === TYPE_CIRCUIT) {
        const c = ptr;
        c.lockedbytrain = 0;
        if (c.lockedbysignal === null && c.lockedbydirlock === 0) {
          setcircuitstate(c, STATE_FREE);
        } else {
          setcircuitstate(c, STATE_RESERVED);
          if (c.dirlock !== null) {
            dirlockleave(c);
          }
        }
        const dir = c.workingdir;
        if (c.signal[dir] !== null) {
          break;
        }
        ptr = getnextcircuit(c, c.workingdir, null);
      } else if (ptr.type === TYPE_JUNCTION) {
        const j = ptr;
        j.lockedbytrain = 0;
        if (j.lockedbysignal === null) {
          j.state = STATE_FREE;
        } else {
          j.state = STATE_RESERVED;
        }
        drawjunction(j, 0);
        ptr = getnextcircuit(j, j.workingdir, null);
      } else {
        gIPRINT("UNLOCKING UNKNOWN TYPE!");
        break;
      }
    }
  }
}

function getnextcircuit(cur, dir, last) {
  // DIVERGENCE: null check first (OPL reads PEEKW(cur@) before `cur@=NULL`).
  if (cur === null || (dir !== DIR_UP && dir !== DIR_DN)) {
    return null;
  }
  const type = cur.type;
  if (type === TYPE_CIRCUIT) {
    return cur.connect[dir];
  } else if (type === TYPE_JUNCTION) {
    // DIVERGENCE (user decision 2026-11-18, tomvand): follow the commanded
    // tgt_dir instead of the animated position (dir) like the OPL original
    // (CIRCUIT.OPP:268,275 uses j@->dir). All callers - route walks, aspect
    // checks, trains - resolve through the target, so e.g. cancelroute works
    // the instant a route is set instead of silently no-oping until the
    // points finish moving.
    if (cur.basedir === dir) {
      const jndir = INT(cur.tgt_dir + 0.5);
      if (last !== null && cur.connect[jndir] !== last) {
        return null;
      } else {
        return cur.connect[JN_DIR_BASE];
      }
    } else {
      const jndir = INT(cur.tgt_dir + 0.5);
      return cur.connect[jndir];
    }
  } else {
    // OPL: gAT/gPRINT debug dump + blocking GET - unreachable for panels
    // this port loads; gIPRINT + null keeps the failure visible.
    gIPRINT("ERROR: Current circuit is of unknown type!");
    return null;
  }
}

// Bepaal of de rand tussen a en b de ene gespiegelde (DIRCHANGE-)rand van a
// is. Pure topologie: kijkt alleen naar de slotindeling van de connect-velden
// en de wisselbeenformule, NIET naar dirchange% - de link pass
// (linkallobjects in trdlsim.js) bepaalt of een spiegelrand is toegestaan.
// Returned 1 als de rand gespiegeld is, 0 anders. Zie edgeismirror in
// CIRCUIT.OPP (letterlijke pendant).
function edgeismirror(a, b) {
  if (a === null || b === null) return 0;
  const type = a.type;
  const btype = b.type;
  let c = null, c2 = null, j = null;
  if (type === TYPE_JUNCTION && btype === TYPE_CIRCUIT) {
    c = b; j = a;                       // verwissel: circuit als eerste
  } else if (type === TYPE_CIRCUIT && btype === TYPE_CIRCUIT) {
    c = a; c2 = b;
  } else if (type === TYPE_CIRCUIT && btype === TYPE_JUNCTION) {
    c = a; j = b;
  } else {
    return 0;
  }
  if (c2 !== null) {
    // Circuit<->circuit: gespiegeld als beide kanten hetzelfde slot
    // gebruiken (normaal: tegenoverliggende slots).
    let slot = 0;
    for (let i = DIR_UP; i <= DIR_DN; i += 1) {
      if (c.connect[i] === c2) slot = i;
    }
    if (slot === 0) return 0;
    for (let i = DIR_UP; i <= DIR_DN; i += 1) {
      if (c2.connect[i] === c) return i === slot ? 1 : 0;
    }
    return 0;
  }
  // Circuit<->wissel: zoek het been dat naar het circuit wijst
  let leg = 0;
  for (let i = JN_DIR_BASE; i <= JN_DIR_ALT; i += 1) {
    if (j.connect[i] === c) leg = i;
  }
  if (leg === 0) return 0;
  const expected = leg === JN_DIR_BASE ? oppositedir(j.basedir) : j.basedir;
  let slot = 0;
  for (let i = DIR_UP; i <= DIR_DN; i += 1) {
    if (c.connect[i] === j) slot = i;
  }
  if (slot === 0 || slot === expected) return 0;
  return 1;
}

function getcircuitstate(circ) {
  const type = circ.type;
  if (type === TYPE_CIRCUIT) {
    return circ.state;
  } else if (type === TYPE_JUNCTION) {
    if (circ.dir === circ.tgt_dir) {
      return circ.state;
    } else {
      return STATE_BLOCKED;
    }
  } else {
    gIPRINT("ERROR: Reading state of unknown circuit type!");
  }
}

function getcircuittrainlist(ptr) {
  if (ptr.type === TYPE_CIRCUIT) {
    return ptr.trainlist;
  } else if (ptr.type === TYPE_JUNCTION) {
    return ptr.trainlist;
  } else {
    return null;
  }
}

function getcircuitworkingdir(circ) {
  const type = circ.type;
  if (type === TYPE_CIRCUIT) {
    return circ.workingdir;
  } else if (type === TYPE_JUNCTION) {
    return circ.workingdir;
  } else {
    gIPRINT("ERROR: Reading dir of unknown circuit type!");
  }
}

function getcircuitlength(ptr) {
  if (ptr.type === TYPE_CIRCUIT) {
    return ptr.length;
  } else if (ptr.type === TYPE_JUNCTION) {
    return ptr.length;
  } else {
    gIPRINT("Cannot read length of unknown type!");
    return 0;
  }
}

function canlockcircuitbysignal(ptr, dir, s) {
  // Kijkt of het circuit gelockt kan worden in de goeie
  // richting en geeft dit terug als CANLOCK
  if (ptr.type === TYPE_CIRCUIT) {
    const c = ptr;
    if ((c.lockedbysignal === null || c.lockedbysignal === s) &&
        (c.state === STATE_FREE || (c.state !== STATE_FREE && c.workingdir === dir))) {
      return CANLOCK_YES;
    } else if ((c.lockedbysignal === null || c.lockedbysignal === s) &&
               c.state === STATE_BLOCKED) {
      return CANLOCK_SHUNT;
    } else {
      return CANLOCK_NO;
    }
  } else {
    const jn = ptr;
    if ((jn.lockedbysignal === null || jn.lockedbysignal === s) &&
        (jn.state === STATE_FREE || (jn.state !== STATE_FREE && jn.workingdir === dir))) {
      return CANLOCK_YES;
    } else if ((jn.lockedbysignal === null || jn.lockedbysignal === s) &&
               jn.state === STATE_BLOCKED) {
      return CANLOCK_SHUNT;
    } else {
      return CANLOCK_NO;
    }
  }
}

function lockcircuitbysignal(ptr, dir, s) {
  // Lockt een circuit aan een sein. Controleer eerst
  // met canlockcircuitbysignal: of dit kan!
  if (s === null) {
    return ERR_UNKNOWNSIGNAL;
  }
  if (ptr.type === TYPE_CIRCUIT) {
    const c = ptr;
    c.lockedbysignal = s;
    c.workingdir = dir;
    if (c.state === STATE_FREE) {
      setcircuitstate(c, STATE_RESERVED);
    }
    if (c.dirlock !== null) {
      dirlockenter(c);
    }
  } else {
    const jn = ptr;
    jn.lockedbysignal = s;
    jn.workingdir = dir;
    if (jn.state === STATE_FREE) {
      jn.state = STATE_RESERVED;
    }
    if (ptr.dir === ptr.tgt_dir) {
      drawjunction(ptr, FALSE);
    } else {
      drawjunction(ptr, TRUE);
    }
  }
}

function lockcircuitbytrain(ptr) {
  if (ptr.type === TYPE_CIRCUIT) {
    ptr.lockedbytrain = 1;
  } else {
    ptr.lockedbytrain = 1;
  }
}

function lockcircuitbydirlock(c) {
  c.lockedbydirlock = 1;
  if (c.state === STATE_FREE) {
    setcircuitstate(c, STATE_RESERVED);
    dirlockenter(c);
  }
}

function canreleasecircuitbysignal(ptr, s) {
  if (ptr.type === TYPE_CIRCUIT) {
    if (ptr.lockedbysignal === s) return 1;
    else return 0;
  } else {
    if (ptr.lockedbysignal === s) return 1;
    else return 0;
  }
}

function releasecircuitbysignal(ptr) {
  // Let op! eerst kijken of wel kan!
  if (ptr.type === TYPE_CIRCUIT) {
    const c = ptr;
    c.lockedbysignal = null;
    if (c.lockedbysignal === null && c.lockedbytrain === 0 && c.lockedbydirlock === 0 &&
        c.state === STATE_RESERVED) {
      setcircuitstate(c, STATE_FREE);
    }
    if (c.dirlock !== null) {
      dirlockleave(c);
    }
  } else {
    const jn = ptr;
    jn.lockedbysignal = null;
    // Source reads unassigned LOCAL c@ here (OPL UB): the lockedbydirlock
    // term is dropped; junctions never set lockedbydirlock anyway.
    if (jn.lockedbysignal === null && jn.lockedbytrain === 0 &&
        jn.state === STATE_RESERVED) {
      jn.state = STATE_FREE;
      if (ptr.dir === ptr.tgt_dir) {
        drawjunction(ptr, FALSE);
      } else {
        drawjunction(ptr, TRUE);
      }
    }
  }
}

function releasecircuitbydirlock(c) {
  c.lockedbydirlock = 0;
  if (c.lockedbysignal === null && c.lockedbytrain === 0) {
    setcircuitstate(c, STATE_FREE);
    let next = getnextcircuit(c, DIR_UP, null);
    if (next !== null) {
      if (next.type === TYPE_CIRCUIT) {
        if (next.dirlock_name === c.dirlock_name && next.lockedbydirlock !== 0) {
          dirlockleave(next);
        }
      }
    }
    next = getnextcircuit(c, DIR_DN, null);
    if (next !== null) {
      if (next.type === TYPE_CIRCUIT) {
        if (next.dirlock_name === c.dirlock_name && next.lockedbydirlock !== 0) {
          dirlockleave(next);
        }
      }
    }
  }
}

function dirlockleave(c) {
  let canrelease = 1;
  if (getcircuitstate(c) === STATE_BLOCKED) {
    canrelease = 0;
  }
  let tmp = getnextcircuit(c, DIR_UP, null);
  if (tmp !== null) {
    if (getcircuitstate(tmp) !== STATE_FREE) {
      if (tmp.type === TYPE_CIRCUIT) {
        if (tmp.workingdir === DIR_DN) canrelease = 0;
      } else {
        if (tmp.workingdir === DIR_DN) canrelease = 0;
      }
    }
  }
  tmp = getnextcircuit(c, DIR_DN, null);
  if (tmp !== null) {
    if (getcircuitstate(tmp) !== STATE_FREE) {
      if (tmp.type === TYPE_CIRCUIT) {
        if (tmp.workingdir === DIR_UP) canrelease = 0;
      } else {
        if (tmp.workingdir === DIR_UP) canrelease = 0;
      }
    }
  }
  if (canrelease === 1) {
    releasecircuitbydirlock(c);
  }
}

function dirlockenter(c) {
  c.lockedbydirlock = TRUE;
  let tmp = getnextcircuit(c, DIR_UP, null);
  if (tmp !== null) {
    if (tmp.type === TYPE_CIRCUIT) {
      if (tmp.dirlock_name === c.dirlock_name && getcircuitstate(tmp) === STATE_FREE) {
        tmp.workingdir = DIR_UP;
        lockcircuitbydirlock(tmp);
      }
    }
  }
  tmp = getnextcircuit(c, DIR_DN, null);
  if (tmp !== null) {
    if (tmp.type === TYPE_CIRCUIT) {
      if (tmp.dirlock_name === c.dirlock_name && getcircuitstate(tmp) === STATE_FREE) {
        tmp.workingdir = DIR_DN;
        lockcircuitbydirlock(tmp);
      }
    }
  }
}
