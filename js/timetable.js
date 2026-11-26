/* ============================================================================
 * TRDLsim webport - js/timetable.js
 *
 * Translation of timetable.opp / timetable.oph (timetable lines + display).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Sources: timetable.opp, timetable.oph (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT timetable -> class (ALLOC zero-fill -> constructor); the
 * arg/time/act lists are JS arrays (PEEK$(x@->list@+2+256*i) -> list[i], strides
 * 256/4/2 collapse to [i]); FREEALLOC omitted (GC).
 * parsename: PEEK$(str@)/POKE$ by-ref -> takes and returns the string; the
 * callers write the result back (assigntimetablestrings assigns
 * ttb.argNlist[i] = parsename(...); console NAME assigns to its local).
 * ttloadline/ttloadreplaceline take the line text directly (the source's
 * PEEK$(txtaddr@) is absorbed). Local `time&` shadows the global clock and
 * is declared local.
 * removetimetable/updatetimetables are async: the source's error path runs
 * a DIALOG. ONERR -> try/catch + onerrCatch (OplError only); the handler is
 * cleared in a finally (EPOC scopes it to the proc). The ADDR dTEXT shows
 * String(ttb) - no address space in JS (same as console GEN$ paths).
 * readtimetable is async (GET + STOP on open failure). No shipped .ttb has
 * a TIMETABLE header (the loader's caller, TRAINMGR.OPP, is excluded from
 * the build) - it returns NULL on the shipped files. The read loop does not
 * check IOREAD's return like the search loop does (the source POKEBs ret
 * even on EOF); with callback I/O txt keeps its previous value, so a
 * truncated file would loop - unreachable with shipped data, kept literal.
 * Latent bug kept (bugfix list): console.opp's NAME test string uses
 * "$M3,2$" but the M command parses ";" - LEFT$(txt,-1) throws.
 * License: MIT (c) tomvand
 * ========================================================================== */

class timetable {
  constructor() {
    this.name = "";
    this.arg1list = null;
    this.arg2list = null;
    this.arg3list = null;
    this.arg4list = null;
    this.arg5list = null;
    this.timelist = null;
    this.actlist = null;
    this.removetime = 0;       // Tijd tot ttb verwijderd moet worden of 0
    this.offset = 0;
    this.delay = 0;
  }
}

function createtimetable(name) {
  const addr = new timetable();
  addr.name = name;
  addr.arg1list = createlist();
  addr.arg2list = createlist();
  addr.arg3list = createlist();
  addr.arg4list = createlist();
  addr.arg5list = createlist();
  addr.timelist = createlist();
  addr.actlist = createlist();
  addr.removetime = 0;
  addr.offset = 0;
  addr.delay = 0;

  ttblist = addptrlist(ttblist, addr);

  return addr;
}

async function removetimetable(ttb) {
  let i, num;
  //	printmessage("/Removing timetable...")
  //	printmessage("/Name:"+ttb.name+" ("+NUM$(ttb,10)+")")

  oplOnerr = () => {};                    // ONERR removettberror::
  try {
    if (ttb === null) {
      gIPRINT("ERROR Can't remove NULL timetable!");
      return;
    }

    //	printmessage("/Deallocating memory...")

    // Verwijder timetable (FREEALLOC - JS GC)

    //	printmessage("/Removing timetable...")

    // Verwijder uit lijst
    i = 0;
    num = ttblist.length;
    while (i < num) {
      if (ttblist[i] === ttb) {
        ttblist = removeptrfromlist(ttblist, i);
        //			printmessage("/Removed successfully :)")
        return;
      }
      i += 1;
    }
    gIPRINT("ERROR Removing timetable");
    // fall through into removettberror::
  } catch (e) {
    if (!onerrCatch(e)) throw e;
    // removettberror::
  } finally {
    oplOnerr = null;                      // ONERR scope ends with the proc
  }
  // removettberror::
  dINIT("Remove timetable error");
  dTEXT("", "Error removing timetable!");
  dTEXT("Name", ttb.name);
  dTEXT("ADDR", String(ttb));             // no address space in JS
  await DIALOG();
}

async function updatetimetables() {
  let ttb, num, i;
  num = ttblist.length;
  i = 0;
  while (i < num) {
    ttb = ttblist[i];
    if (ttb.removetime !== 0) {
      ttb.removetime = ttb.removetime - delta;
      if (ttb.removetime <= 0) {
        // Verwijder ttb
        await removetimetable(ttb);
        i -= 1;
        num = ttblist.length;
      }
    }
    i += 1;
  }
}

function assigntimetable(t, ttb) {
  t.timetable = ttb;
  assigntimetablestrings(t.name, ttb);
}

function assigntimetablestrings(name, ttb) {
  let i, num;

  // Parse nieuwe treinnummers
  num = ttb.actlist.length;
  i = 0;
  while (i < num) {
    if (ttb.actlist[i] === ACTY_SPLIT) {
      ttb.arg2list[i] = parsename(ttb.arg2list[i], name);
    } else if (ttb.actlist[i] === ACTY_CHANGE) {
      ttb.arg1list[i] = parsename(ttb.arg1list[i], name);
    } else if (ttb.actlist[i] === ACTY_JOIN_PASSIVE) {
      ttb.arg1list[i] = parsename(ttb.arg1list[i], name);
    } else if (ttb.actlist[i] === ACTY_JOIN) {
      ttb.arg4list[i] = parsename(ttb.arg4list[i], name);
    }
    i += 1;
  }
}

function ttaddline(t, time, act, arg1, arg2, arg3, arg4, arg5) {
  t.arg1list = addstringlist(t.arg1list, arg1);
  t.arg2list = addstringlist(t.arg2list, arg2);
  t.arg3list = addstringlist(t.arg3list, arg3);
  t.arg4list = addstringlist(t.arg4list, arg4);
  t.arg5list = addstringlist(t.arg5list, arg5);
  t.timelist = addptrlist(t.timelist, time);
  t.actlist = addintlist(t.actlist, act);
}

function ttinsertline(t, i, time, act, arg1, arg2, arg3, arg4, arg5) {
  t.arg1list = insertstringlist(t.arg1list, arg1, i);
  t.arg2list = insertstringlist(t.arg2list, arg2, i);
  t.arg3list = insertstringlist(t.arg3list, arg3, i);
  t.arg4list = insertstringlist(t.arg4list, arg4, i);
  t.arg5list = insertstringlist(t.arg5list, arg5, i);
  t.timelist = insertptrlist(t.timelist, time, i);
  t.actlist = insertintlist(t.actlist, act, i);
}

function ttclearline(t, line) {
  t.arg1list = removestringfromlist(t.arg1list, line);
  t.arg2list = removestringfromlist(t.arg2list, line);
  t.arg3list = removestringfromlist(t.arg3list, line);
  t.arg4list = removestringfromlist(t.arg4list, line);
  t.arg5list = removestringfromlist(t.arg5list, line);
  t.timelist = removeptrfromlist(t.timelist, line);
  t.actlist = removeintfromlist(t.actlist, line);
}

function ttfindlocation(t, loc) {
  let num, txt, i;

  num = t.arg1list.length;
  i = 0;
  while (i < num) {
    txt = t.arg1list[i];
    if (UPPER$(txt) === UPPER$(loc)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

async function readtimetable(ttfile, name, offset) {
  let fTtb, txt = "", ret;
  let t;

  // Open timetable bestand
  ret = IOOPEN(v => { fTtb = v; }, ttDir + "\\" + ttfile + ".ttb", 0x0020 | 0x0400);
  if (ret < 0) {
    PRINT(CHR$(7));
    PRINT("Error opening " + ttfile + ".ttb");
    await GET();
    STOP();
  }

  // Zoek naar goeie timetable
  do {
    ret = IOREAD(fTtb, v => { txt = v; }, 255);
    if (ret < 0) {
      return null;
    }
  } while (UPPER$(txt) !== "TIMETABLE " + UPPER$(name));

  // Gevonden, lees timetable
  t = createtimetable(name);
  ret = IOREAD(fTtb, v => { txt = v; }, 255);
  // The source POKEBs ret without checking: on EOF the callback leaves txt
  // unchanged, so a truncated file would loop - no shipped file reaches
  // this loop (no TIMETABLE headers), kept literal.
  while (UPPER$(txt) !== "END") {
    ttloadline(t, txt, offset);
    ret = IOREAD(fTtb, v => { txt = v; }, 255);
  }

  return t;
}

function ttloadline(t, str, offset) {
  let tmp;
  let time, acty;
  let arg1, arg2, arg3, arg4, arg5;
  let txt, r;

  txt = str;                              // PEEK$(txtaddr@)

  r = getnextargument(txt);
  tmp = r.arg; txt = r.txt;
  if (tmp === "-") {
    time = TIME_NONE;
  } else {
    time = 60 * INT(VAL(tmp) + offset);
  }
  r = getnextargument(txt);
  tmp = r.arg; txt = r.txt;
  if (UPPER$(tmp) === "S" || UPPER$(tmp) === "STOP" || UPPER$(tmp) === "+") {
    acty = ACTY_STOP;
  } else if (UPPER$(tmp) === "R" || UPPER$(tmp) === "REV" || UPPER$(tmp) === "REVERSE") {
    acty = ACTY_REVERSE;
  } else if (UPPER$(tmp) === "A" || UPPER$(tmp) === "ARR" || UPPER$(tmp) === "ARRIVAL" || UPPER$(tmp) === "ARRIVE") {
    acty = ACTY_ARRIVE;
  } else if (UPPER$(tmp) === "D" || UPPER$(tmp) === "DEP" || UPPER$(tmp) === "DEPART" || UPPER$(tmp) === "DEPARTURE") {
    acty = ACTY_DEPART;
  } else if (UPPER$(tmp) === "S" || UPPER$(tmp) === "DIV" || UPPER$(tmp) === "SPLIT") {
    acty = ACTY_SPLIT;                    // "S" dead here (STOP catches it first)
  } else if (UPPER$(tmp) === "N" || UPPER$(tmp) === "CHG" || UPPER$(tmp) === "CHANGE") {
    acty = ACTY_CHANGE;
  } else if (UPPER$(tmp) === "T" || UPPER$(tmp) === "L" || UPPER$(tmp) === "TO" || UPPER$(tmp) === "LEAVE") {
    acty = ACTY_LEAVE;
  } else if (UPPER$(tmp) === "J" || UPPER$(tmp) === "JOIN") {
    acty = ACTY_JOIN;
  } else if (UPPER$(tmp) === "JP") {
    acty = ACTY_JOIN_PASSIVE;
  } else {
    acty = ACTY_PASS;
  }
  arg1 = "";
  arg2 = "";
  arg3 = "";
  arg4 = "";
  arg5 = "";
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg1 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg2 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg3 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg4 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg5 = r.arg; txt = r.txt;
  }
  ttaddline(t, time, acty, arg1, arg2, arg3, arg4, arg5);
}

function ttloadreplaceline(t, str, offset, line) {
  let tmp;
  let time, acty;
  let arg1, arg2, arg3, arg4, arg5;
  let txt, r;

  BUSY("ttloadreplaceline:");

  txt = str;                              // PEEK$(txtaddr@)

  r = getnextargument(txt);
  tmp = r.arg; txt = r.txt;
  if (tmp === "-") {
    time = TIME_NONE;
  } else {
    time = 60 * INT(VAL(tmp) + offset);
  }
  r = getnextargument(txt);
  tmp = r.arg; txt = r.txt;
  if (UPPER$(tmp) === "S" || UPPER$(tmp) === "STOP" || UPPER$(tmp) === "+") {
    acty = ACTY_STOP;
  } else if (UPPER$(tmp) === "R" || UPPER$(tmp) === "REV" || UPPER$(tmp) === "REVERSE") {
    acty = ACTY_REVERSE;
  } else if (UPPER$(tmp) === "A" || UPPER$(tmp) === "ARR" || UPPER$(tmp) === "ARRIVAL" || UPPER$(tmp) === "ARRIVE") {
    acty = ACTY_ARRIVE;
  } else if (UPPER$(tmp) === "D" || UPPER$(tmp) === "DEP" || UPPER$(tmp) === "DEPART" || UPPER$(tmp) === "DEPARTURE") {
    acty = ACTY_DEPART;
  } else if (UPPER$(tmp) === "S" || UPPER$(tmp) === "DIV" || UPPER$(tmp) === "SPLIT") {
    acty = ACTY_SPLIT;                    // "S" dead here (STOP catches it first)
  } else if (UPPER$(tmp) === "N" || UPPER$(tmp) === "CHG" || UPPER$(tmp) === "CHANGE") {
    acty = ACTY_CHANGE;
  } else if (UPPER$(tmp) === "T" || UPPER$(tmp) === "L" || UPPER$(tmp) === "TO" || UPPER$(tmp) === "LEAVE") {
    acty = ACTY_LEAVE;
  } else if (UPPER$(tmp) === "J" || UPPER$(tmp) === "JOIN") {
    acty = ACTY_JOIN;
  } else if (UPPER$(tmp) === "JP") {
    acty = ACTY_JOIN_PASSIVE;
  } else {
    acty = ACTY_PASS;
  }
  arg1 = "";
  arg2 = "";
  arg3 = "";
  arg4 = "";
  arg5 = "";
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg1 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg2 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg3 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg4 = r.arg; txt = r.txt;
  }
  if (LEN(txt) > 0) {
    r = getnextargument(txt);
    arg5 = r.arg; txt = r.txt;
  }
  ttclearline(t, line);
  ttinsertline(t, line, time, acty, arg1, arg2, arg3, arg4, arg5);
}

function showtimetable(ttb) {
  let i, num;
  let txt = "";

  // Lees vertraging
  if (ttb.delay > 0) {
    txt = "+" + NUM$(ttb.delay, 5);
  } else if (ttb.delay < 0) {
    txt = "-" + NUM$(-ttb.delay, 5);
  }

  // Laat ttb zien
  printmessage("Timetable " + ttb.name + ": " + txt);
  i = 0;
  num = ttb.timelist.length;
  while (i < CONSOLE_HEIGHT - 3 && i < num) {
    txt = ttreadline(ttb, i);
    printmessage(txt);
    i += 1;
  }

  if (i < num) {
    printmessage("...");
  }
}

function ttreadline(ttb, i) {
  let txt, sec, min, hr;
  let act;

  // Print tijd
  txt = "";
  sec = INT(ttb.timelist[i]);
  if (sec === TIME_NONE) {
    txt += "  :   ";
  } else {
    hr = INT(sec / 3600);
    sec = sec - 3600 * hr;
    min = INT(sec / 60);
    if (hr < 10) {
      txt += "0" + GEN$(hr, 1) + ":";
    } else {
      txt += GEN$(hr, 2) + ":";
    }
    if (min < 10) {
      txt += "0" + GEN$(min, 1) + " ";
    } else {
      txt += GEN$(min, 2) + " ";
    }
  }
  // Print activiteit
  act = ttb.actlist[i];
  if (act === ACTY_STOP) {
    txt += "+ ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  } else if (act === ACTY_REVERSE || act === ACTY_REVERSE_WAIT) {
    txt += "REV ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  } else if (act === ACTY_ARRIVE) {
    txt += "A ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  } else if (act === ACTY_DEPART) {
    txt += "D ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  } else if (act === ACTY_PASS) {
    txt += "- ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  } else if (act === ACTY_CHANGE) {
    txt += "CHG " + ttb.arg1list[i];
    if (LOC(ttb.arg2list[i], "R") !== 0) {
      txt += " (REV)";
    }
  } else if (act === ACTY_SPLIT || act === ACTY_SPLIT_WAIT) {
    txt += "DIV " + ttb.arg2list[i]; // +" ("+ttb.arg1list[i]+"m)"
  } else if (act === ACTY_LEAVE) {
    txt += "To " + ttb.arg1list[i];
  } else if (act === ACTY_JOIN || act === ACTY_JOIN_WAIT) {
    if (UPPER$(ttb.arg5list[i]) === "R" || UPPER$(ttb.arg5list[i]) === "REAR") {
      txt += "JR " + ttb.arg4list[i] + " at " + ttb.arg1list[i] + " " + ttb.arg2list[i] + " " + ttb.arg3list[i];
    } else {
      txt += "JF " + ttb.arg4list[i] + " at " + ttb.arg1list[i] + " " + ttb.arg2list[i] + " " + ttb.arg3list[i];
    }
  } else if (act === ACTY_JOIN_PASSIVE) {
    if (ttb.arg1list[i] === "") {
      txt += "JOIN";
    } else {
      txt += "J " + ttb.arg1list[i];
    }
  } else if (act === ACTY_WAIT_FOR_INSTRUCTIONS) {
    txt += "Wait for instructions";
  } else if (act === ACTY_SETROUTE) {
    txt += "-> " + ttb.arg1list[i];
  } else {
    txt += "? ";
    // Print locatie
    txt += ttb.arg1list[i] + " ";
    // Print platform
    txt += ttb.arg2list[i] + " ";
    // Print sub
    txt += ttb.arg3list[i];
  }

  return txt;
}

function gettimetablebyname(name) {
  let num, i, ttb;
  num = ttblist.length;
  i = 0;
  while (i < num) {
    ttb = ttblist[i];
    if (ttb.name === name) {
      return ttb;
    }
    i += 1;
  }
  return null;
}

function invalidatetimetable(ttb) {
  ttb.removetime = TIME_TTB_REMAIN;
}

function parsename(str, name) {
  let txt = str, pos, ret = "";
  let x, y, z, temp;

  pos = LOC(txt, "$");
  while (pos !== 0) {
    // Verwerk tekst voor $
    if (pos > 1) {
      ret = ret + LEFT$(txt, pos - 1);
    }
    txt = RIGHT$(txt, LEN(txt) - pos);
    // Verwerk commando
    if (UPPER$(LEFT$(txt, 1)) === "R") {
      txt = RIGHT$(txt, LEN(txt) - 1);
      pos = LOC(txt, "$") - 1;
      x = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);
      ret = ret + RIGHT$(name, x);
    } else if (UPPER$(LEFT$(txt, 1)) === "L") {
      txt = RIGHT$(txt, LEN(txt) - 1);
      pos = LOC(txt, "$") - 1;
      x = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);
      ret = ret + LEFT$(name, x);
    } else if (UPPER$(LEFT$(txt, 1)) === "M") {
      txt = RIGHT$(txt, LEN(txt) - 1);
      pos = LOC(txt, ";") - 1;
      x = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);
      pos = LOC(txt, "$") - 1;
      y = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);
      ret = ret + MID$(name, x, y);
    } else if (UPPER$(LEFT$(txt, 1)) === "X") {
      txt = RIGHT$(txt, LEN(txt) - 1);
      pos = LOC(txt, ";") - 1;
      x = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);
      pos = LOC(txt, "$") - 1;
      y = VAL(LEFT$(txt, pos));
      txt = RIGHT$(txt, LEN(txt) - pos - 1);

      z = VAL(RIGHT$(ret, x)) + y;
      temp = NUM$(z, 10);
      if (LEN(temp) > x) {
        temp = RIGHT$(temp, x);
      } else if (LEN(temp) < x) {
        temp = REPT$("0", x - LEN(temp)) + temp;
      }
      ret = LEFT$(ret, LEN(ret) - x) + temp;
    }
    // Zoek volgend commando
    pos = LOC(txt, "$");
  }
  ret = ret + txt;

  return ret;                             // POKE$ str@,ret$ -> return value
}
