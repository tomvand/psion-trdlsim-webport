/* ============================================================================
 * TRDLsim webport - js/trainmgr2.js
 *
 * Translation of TRAINMGR2.OPP / trainmgr2.oph (train manager: pretrain
 * loading, timetable loading/display and train spawning).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Sources: TRAINMGR2.OPP, trainmgr2.oph (tomvand's OPL). This is the active
 * include (TRDLsim.opp:244); the legacy #INCLUDE "trainmgr.opp" is commented
 * out in the source, so TRAINMGR.OPP (trainmgrinit/trainmgrnext) is not part
 * of the build.
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT trainmanager/pretrain -> classes (ALLOC(SIZEOF) zero-fill ->
 * constructor defaults); list fields are JS arrays (PEEKW -> .length, PEEKL
 * at 2+4*i -> [i]), so the source's pointer arithmetic collapses to
 * pretrainlist[i]. The trainmanager class is spelled `s_trainmanager`: the
 * script is ONE scope, so the STRUCT name would collide with the GLOBAL
 * <trainmanager*>trainmanager@ (js/trdlsim.js) - the value keeps the source
 * name, the type gets the s_ struct prefix (as s_console does). Locals
 * `<pretrain*>t@`/`pretrain@` are named `pt` (a `pretrain` local would
 * shadow the class); `<train*>t@` stays `t`.
 * The ADDR(txt$)+1 / POKEB length-prefix read dance is absorbed by
 * text-mode IOREAD (fs.js header): the callback receives the line content.
 * getnextargument's by-ref pair (pstr@,parg@) -> ({arg, txt} = ...).
 * DIVISION: OPL types `/` per operand (OpoLua compiler.lua:455-456,
 * ops.lua DivideInt/DivideFloat) - int/int is floor division (Lua `//`),
 * int/real and real/real are float; INT() is IntLong (roundTowardsZero) and
 * INTF() is Intf with a Float result, so `a/INTF(b) <> a/b` in the SERIES
 * range check really does detect a non-integral step (float vs floor).
 * `**` is OPL's power operator (decompiler renders PowerOf as `**`).
 * async: tmgrinit/tmgrdisplaytimetable/tmgrloadnexthour/tmgrupdate await
 * removetimetable (timetable.js); PAUSE(0) is async too.
 * DIVERGENCE kept literal: tmgrloadpretrain returns NULL when index.ttb or
 * a FILE target is missing and the callers dereference it (trainmgr2.opp:
 * 592,618) - an EPOC NULL deref panics there, here it throws. Reachable only
 * with a timetable dir that has no index.ttb (DenHaagHS\Timetable\Empty),
 * i.e. only via a manual console timetable request on that panel.
 * Latent source bugs kept (bugfix list): NULL-return paths leak the pretrain
 * and the createtimetable'd ttb (trainmgr2.opp:272,320); the SERIES step
 * check runs after tmp%(3) has been overwritten with the number offset.
 * License: MIT (c) tomvand
 * ========================================================================== */

class s_trainmanager {
  constructor() {
    this.pretrainlist = null;   // createlist: in createtrainmanager
    this.day = 0;               // Want kan ook treinen van volgende dag laden...
    this.hour = 0;              // Laatst geladen uur
    this.currenttrain = 0;      // index van huidige trein
  }
}

class pretrain {
  constructor() {
    this.ttb = null;
    this.dir = DIR_UP;
    this.dayofwk = "12345678";  // Wordt nl niet altijd gebruikt, dus
                                // moet later te checken zijn
    this.name = "UNDEFINED";
    this.timetospawn = 0.0;     // Resterende tijd tot trein wordt
                                // geplaatst. [s]
    this.delay = 0;             // ALLOC zero-fill: createpretrain never sets it
    this.delaydisplayed = 0;
    this.entryloclist = null;
  }
}

function createtrainmanager() {
  const tmgr = new s_trainmanager();

  tmgr.pretrainlist = createlist();

  tmgr.day = 0;
  tmgr.hour = 0;

  return tmgr;
}

async function tmgrinit() {
  let i, num;
  let pt;

  // Start trainmanager
  trainmanager.hour = INT(time / 3600) - 1;
  trainmanager.day = dayofwk;

  // Laad materieel
  loadstock();

  // Laad dit uur en het volgende uur
  await tmgrloadnexthour();
  await tmgrloadnexthour();

  // Verwijder treinen die te laat zijn
  num = trainmanager.pretrainlist.length;
  i = 0;
  while (i < num) {
    // Selecteer pretrain
    pt = trainmanager.pretrainlist[i];
    // Kijk of pretrain al binnen is
    if (pt.timetospawn < 0) {
      await removetimetable(pt.ttb);
      removepretrain(pt);
      trainmanager.pretrainlist = removeptrfromlist(trainmanager.pretrainlist, i);
      i -= 1;
      num -= 1;
    }
    i += 1;
  }
}

function createpretrain() {
  const t = new pretrain();

  t.dir = DIR_UP;
  t.ttb = null;
  t.dayofwk = "12345678";
  t.name = "UNDEFINED";
  t.timetospawn = 0.0;

  t.delaydisplayed = 0;

  t.entryloclist = createlist();

  return t;
}

function removepretrain(t) {
  // FREEALLOC t@ -> JS GC (pretrain owns no OS handle)
}

async function tmgrdisplaytimetable(naam) {
  let pt, ttb, customttb;
  let txt = "";
  let line, x, y, width;
  let i, num;
  let delay;
  let gwindow;

  // Lees evt vertraging
  ttb = gettimetablebyname(naam);
  if (ttb !== null) {
    delay = ttb.delay;
  } else {
    delay = 0;
  }

  // Laad pretrain
  pt = tmgrloadpretrain(naam);
  ttb = pt.ttb;

  // Kijk of aangepaste timetable is geladen. Zo ja,
  // gebruik die.
  customttb = gettimetablebyname(naam + "*");
  if (customttb !== null) {
    printmessage("~aangepaste ttb gevonden");
    ttb = customttb;
    pt.dayofwk = "12345678";   // om dagen weg te halen
  }

  if (ttb !== null) {
    gwindow = gCREATE(0, 0, SCREEN_W, SCREEN_H, 0);
    gFONT(4);

    // Render timetable
    gAT(2, 10);
    txt = tmgrtimetabledaystring(pt.dayofwk);
    if (delay > 0) {
      txt = txt + " (+" + NUM$(delay, 5) + ")";
    } else if (delay < 0) {
      txt = txt + " (" + NUM$(delay, 5) + ")";
    }
    gPRINT(ttb.name + " " + txt);
    width = LEN(ttb.name + " " + txt);

    line = 3;
    i = 0;
    num = ttb.timelist.length;
    while (num > 0 && i < num) {
      // Bepaal positie
      x = Math.floor(line / TTB_HEIGHT);        // INT(line%/TTB_HEIGHT)
      y = line - x * TTB_HEIGHT;
      x = x * TTB_COLUMNWIDTH;
      // Print regel
      txt = ttreadline(ttb, i);
      if (txt !== "") {
        if (LEN(txt) > TTB_COLUMNWIDTH) {
          txt = LEFT$(txt, TTB_COLUMNWIDTH);
        }
        if (LEN(txt) > width) {
          width = LEN(txt);
        }
        if (x > 0) {
          width = TTB_COLUMNWIDTH;
        }
        gAT(2 + 6 * x, 2 + 8 * y);
        gPRINT(txt);
        line += 1;
      }
      i += 1;
    }

    // Maak zichtbaar
    x = Math.floor((line - 1) / TTB_HEIGHT) + 1; // Breedte
    if (line > TTB_HEIGHT) {
      y = TTB_HEIGHT;
    } else {
      y = line - 1;
    }
    // centre on the virtual screen (318/118 = 640/2-2, 240/2-2; the
    // Modern viewport grows SCREEN_W/H - gfx.js setViewportSize)
    gSETWIN(SCREEN_W / 2 - 2 - 3 * x * width, SCREEN_H / 2 - 2 - 4 * y, 6 * x * width + 4, 8 * y + 6);
    gBORDER(0);
    gVISIBLE(true);

    await PAUSE(0);

    gCLOSE(gwindow);
  }

  // Verwijder pretrain
  await removetimetable(pt.ttb);
  removepretrain(pt);
}

function tmgrtimetabledaystring(dayofwk) {
  const day = [0, 0, 0, 0, 0, 0, 0, 0, 0];   // LOCAL day%(8), 1-based use
  let i;
  let txt = "";

  // Kijk welke dagen trein rijdt
  i = 1;
  while (i < 9) {
    if (LOC(dayofwk, NUM$(i, 2)) !== 0) {
      day[i] = 1;
    } else {
      day[i] = 0;
    }
    i += 1;
  }

  // Bepaal string
  txt = "";
  if (day[1] + day[2] + day[3] + day[4] + day[5] < 3) {
    // Dagen apart noemen
    if (day[1]) txt = txt + "Ma";
    if (day[2]) txt = txt + "Di";
    if (day[3]) txt = txt + "Wo";
    if (day[4]) txt = txt + "Do";
    if (day[5]) txt = txt + "Vr";
    if (day[6]) txt = txt + "Za";
    if (day[7]) txt = txt + "Zo";
    if (day[8]) txt = txt + "F";
  } else {
    // Geef aan welke dagen niet
    if (day[1] === 0) txt = txt + "NMa";
    if (day[2] === 0) txt = txt + "NDi";
    if (day[3] === 0) txt = txt + "NWo";
    if (day[4] === 0) txt = txt + "NDo";
    if (day[5] === 0) txt = txt + "NVr";
    if (day[6] === 0) txt = txt + "NZa";
    if (day[7] === 0) {
      if (day[8]) {
        txt = txt + "NZo";
      } else {
        txt = txt + "NZf";
      }
    } else {
      if (day[8] === 0) {
        txt = txt + "NF";
      }
    }
  }

  return txt;
}

function tmgrloadpretrain(naam) {
  let ret, fttb;
  let txt = "", command = "", argstr = "";
  let x;
  let skiptoend;
  let pt, ttb;
  let ttoffset;
  const tmpn = [0, 0, 0, 0, 0, 0, 0];   // LOCAL tmp%(6), 1-based slots
  let c;
  let delay;
  let r;

  // Reserveer geheugen voor pretrain
  pt = createpretrain();
  ttb = createtimetable(naam);

  // Beginwaarden
  pt.name = naam;
  ttoffset = 0;

  skiptoend = 0;

  ret = IOOPEN(v => { fttb = v; }, ttDir + "\\index.ttb", 0x0020 | 0x0400);
  if (ret < 0) {
    return null;
  }

  while (true) {                   // DO ... UNTIL 0
    ret = IOREAD(fttb, v => { txt = v; }, 255);
    if (ret === KErrEof) {         // source: ret%=-36
      break;
    } else if (ret < 0) {
      gIPRINT("Kan ttb niet verder lezen! (" + NUM$(ret, 4) + ")");
      break;
    }
    while (LEFT$(txt, 1) === " " || LEFT$(txt, 1) === CHR$(9)) {
      txt = RIGHT$(txt, LEN(txt) - 1);
    }
    while (RIGHT$(txt, 1) === " " || RIGHT$(txt, 1) === CHR$(9)) {
      txt = LEFT$(txt, LEN(txt) - 1);
    }
    // Read command
    x = LOC(txt, " ");
    if (x !== 0) {
      command = UPPER$(LEFT$(txt, x - 1));
      txt = RIGHT$(txt, LEN(txt) - x);
    } else {
      command = txt;
      txt = "";
    }

    // Verwerk commando
    if (skiptoend === 1) {
      if (command === "OR") {
        skiptoend = 0;
        tmpn[1] = LOC(txt, " ");
        command = LEFT$(txt, tmpn[1] - 1);
        txt = RIGHT$(txt, LEN(txt) - tmpn[1]);
      }
    }
    if (skiptoend === 0) {
      if (command === "" || command === "//") {
        // Doe niks

      // Control commando's
      } else if (command === "FILE") {
        IOCLOSE(fttb);
        skiptoend = 0;
        ret = IOOPEN(v => { fttb = v; }, ttDir + "\\" + txt + ".ttb", 0x0020 | 0x0400);
        if (ret < 0) {
          gIPRINT("File " + txt + ".ttb not found!");
          return null;
        }

      // Train commando's
      } else if (command === "ENTRYTIME") {
        // ENTRYTIME time_in_minutes
        pt.timetospawn = (VAL(txt) + ttoffset) * 60 - time;
        // Nachtgrens
        if (trainmanager.day !== dayofwk) {
          pt.timetospawn = pt.timetospawn + 86400;
        }
      } else if (command === "ENTRYLOC") {
        // ENTRYLOC entry_circuit
        c = getcircuitbyname(txt);
        if (c !== null) {
          pt.entryloclist = addptrlist(pt.entryloclist, c);
        } else {
          gIPRINT("Unknown entry location: " + txt);
        }
      } else if (command === "DIR") {
        if (txt === "D" || txt === "DN" || txt === "DOWN") {
          pt.dir = DIR_DN;
        } else {
          pt.dir = DIR_UP;
        }
      } else if (command === "DAYOFWK") {
        pt.dayofwk = txt;

      // Timetable commando's
      } else if (command === "OFFSET") {
        ttoffset = INT(VAL(txt));
      } else if (command === "TTADD") {
        ttloadline(ttb, txt, ttoffset);
      } else if (command === "TTREM") {
        tmpn[1] = INT(VAL(txt));
        BUSY("Verwijder regel");
        ttclearline(ttb, tmpn[1]);
        BUSY(null);                     // BUSY OFF
      } else if (command === "TTREPL") {
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[1] = INT(VAL(argstr));
        BUSY("Vervang regel");
        ttloadreplaceline(ttb, txt, ttoffset, tmpn[1]);
        BUSY(null);                     // BUSY OFF
      } else if (command === "DEBUG") {
        printmessage("DBG:" + txt);
      } else if (command === "FINISH") {
        break;

      } else if (command === "SERIES") {
        // SERIES aantal_volgcijfers,eerste,laatste,tijd_eerste,stapgrootte,staptijd
        // Lees waarden
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[1] = INT(VAL(argstr));     // aantal cijfers
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[2] = INT(VAL(argstr));     // eerste
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[3] = INT(VAL(argstr));     // laatste
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[4] = INT(VAL(argstr));     // tijd_eerste
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[5] = INT(VAL(argstr));     // stapgrootte
        r = getnextargument(txt); argstr = r.arg; txt = r.txt;
        tmpn[6] = INT(VAL(argstr));     // staptijd
        // Kijk of trein binnen range valt
        if (VAL(RIGHT$(naam, tmpn[1])) < tmpn[2] || VAL(RIGHT$(naam, tmpn[1])) > tmpn[3]) {
          skiptoend = 1;
        } else {
          // Kijk of stap klopt (INTF -> Float, so the left side is float
          // division and the right side is DivideInt floor division)
          tmpn[3] = INT(VAL(RIGHT$(naam, tmpn[1]))) - tmpn[2];
          if (tmpn[3] / Math.trunc(tmpn[5]) !== Math.floor(tmpn[3] / tmpn[5])) {
            skiptoend = 1;
          } else {
            ttoffset = INT(tmpn[4] + Math.floor(tmpn[6] / tmpn[5]) * tmpn[3]);
          }
        }

      // Selection commands
      } else if (command === "TRAIN") {
        if (!tmgrcomparename(naam, txt)) {
          skiptoend = 1;
        }
      } else if (command === "EVEN") {
        if (LOC("02468", RIGHT$(naam, 1)) === 0) {
          skiptoend = 1;
        }
      } else if (command === "ODD") {
        if (LOC("13579", RIGHT$(naam, 1)) === 0) {
          skiptoend = 1;
        }
      } else if (command === "DAY") {
        if (LOC(txt, NUM$(trainmanager.day, 3)) === 0) {
          skiptoend = 1;
        }
      } else if (command === "END" || command === "OR") {
        // Negeren
      } else {
        printmessage("/Onbekend commando: '" + command + " " + txt + "'");
      }
    } else {
      if (command === "TRAIN" || command === "EVEN" || command === "ODD" ||
          command === "SERIES" || command === "DAY") {
        skiptoend += 1;
      } else if (command === "END") {
        skiptoend -= 1;
      }
    }
  }

  assigntimetablestrings(naam, ttb);

  // Maak vertraging
  delay = 0.0;
  if (RND() < 0.35) {
    // Vertraging
    delay = 1800.0 * Math.pow(RND(), 8);
  } else if (RND() < 0.15) {
    // Te vroeg
    delay = -300.0 * Math.pow(RND(), 6);
  }
  pt.timetospawn = pt.timetospawn + delay;
  pt.delay = INT(delay);
  ttb.delay = INT(delay / 60);

  // Verwerk gevonden gegevens
  ret = IOCLOSE(fttb);
  pt.ttb = ttb;
  return pt;
}

function tmgrcomparename(naam, string) {
  let istring, numstring;
  let match;
  let testnaam, teststring;

  testnaam = tmgrpreparename(naam);
  teststring = tmgrpreparename(string);

  match = 1;

  istring = 0;
  numstring = LEN(teststring);
  while (istring < numstring) {
    if (MID$(teststring, istring + 1, 1) === "#") {
      istring += 1;
      continue;
    } else {
      if (MID$(teststring, istring + 1, 1) !== MID$(testnaam, istring + 1, 1)) {
        match = 0;
        break;
      }
    }
    istring += 1;
  }

  return match;
}

function tmgrpreparename(naam) {
  let result;

  result = naam;

  if (LEN(naam) < 6) {
    result = REPT$("_", 6 - LEN(naam)) + naam;
  } else if (LEN(naam) > 6) {
    result = LEFT$(naam, 6);
  }

  result = UPPER$(result);

  return result;
}

async function tmgrloadnexthour() {
  let wronghour, wrongday;
  let pt;
  let ret, command = "", txt = "", fttb, x;
  const tmpn = [0, 0, 0, 0, 0, 0, 0];   // LOCAL tmp%(6), 1-based slots
  let argstr = "";
  let i, num;
  let r;

  // Bepaal volgend tijdstip
  if (trainmanager.hour === 23) {
    trainmanager.day = trainmanager.day + 1;
    if (trainmanager.day === 8) {
      trainmanager.day = 1;
    } else if (trainmanager.day === 9) {
      trainmanager.day = 8;
    }
    trainmanager.hour = 0;
  } else {
    trainmanager.hour = trainmanager.hour + 1;
  }

  printmessage("~Loading hour " + NUM$(trainmanager.hour, 2));

  // Open generate.ttb
  ret = IOOPEN(v => { fttb = v; }, ttDir + "\\generate.ttb", 0x0020 | 0x0400);
  if (ret < 0) {
    gIPRINT("Generate.ttb not found");
    return;
  }

  // Lees generate.ttb
  wronghour = 1;
  wrongday = 0;
  while (true) {
    ret = IOREAD(fttb, v => { txt = v; }, 255);
    if (ret === KErrEof) {           // source: ret%=-36
      break;
    } else if (ret < 0) {
      gIPRINT("Kan generate.ttb niet verder lezen! (" + NUM$(ret, 4) + ")");
      break;
    }
    while (LEFT$(txt, 1) === " " || LEFT$(txt, 1) === CHR$(9)) {
      txt = RIGHT$(txt, LEN(txt) - 1);
    }
    while (RIGHT$(txt, 1) === " " || RIGHT$(txt, 1) === CHR$(9)) {
      txt = LEFT$(txt, LEN(txt) - 1);
    }
    // Read command
    x = LOC(txt, " ");
    if (x !== 0) {
      command = UPPER$(LEFT$(txt, x - 1));
      txt = RIGHT$(txt, LEN(txt) - x);
    } else {
      command = txt;
      txt = "";
    }

    // Verwerk commando's
    if (command === "SERIES") {
      // SERIES aantal_volgcijfers,eerste,laatste,tijd_eerste,stapgrootte,staptijd
      // Lees waarden
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[1] = INT(VAL(argstr));     // aantal cijfers
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[2] = INT(VAL(argstr));     // eerste
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[3] = INT(VAL(argstr));     // laatste
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[4] = INT(VAL(argstr));     // tijd_eerste
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[5] = INT(VAL(argstr));     // stapgrootte
      r = getnextargument(txt); argstr = r.arg; txt = r.txt;
      tmpn[6] = INT(VAL(argstr));     // staptijd
                                      // txt$: eerste deel naam
      // Bepaal eerste treinnummer binnen range
      i = Math.floor((60 * trainmanager.hour - tmpn[4]) / tmpn[6]) * tmpn[5] + tmpn[2];
      // Bepaal eerste treinnummer buiten range
      num = Math.floor(((60 * trainmanager.hour + 60) - tmpn[4]) / tmpn[6]) * tmpn[5] + tmpn[2];
      // Laad treinen
      while (i < num) {
        if (i >= tmpn[2] && i <= tmpn[3]) {
          // bepaal naam
          argstr = NUM$(i, 10);
          if (LEN(argstr) < tmpn[1]) {
            argstr = REPT$("0", tmpn[1] - LEN(argstr)) + argstr;
          }
          argstr = txt + argstr;
          // Laad trein
          pt = tmgrloadpretrain(argstr);
          if (LOC(pt.dayofwk, NUM$(trainmanager.day, 1)) !== 0) {
            trainmanager.pretrainlist = addptrlist(trainmanager.pretrainlist, pt);
          } else {
            await removetimetable(pt.ttb);
            removepretrain(pt);
          }
        }
        i = i + tmpn[5];
      }
    } else if (command === "HOUR") {
      if (VAL(txt) === trainmanager.hour) {
        wronghour = 0;
      } else {
        wronghour = 1;
      }
    } else if (command === "DAY") {
      if (LOC(txt, NUM$(trainmanager.day, 3)) !== 0) {
        wrongday = 0;
      } else {
        wrongday = 1;
      }
    } else if (command === "TRAIN") {
      if (wronghour === 0 && wrongday === 0) {
        pt = tmgrloadpretrain(txt);
        if (LOC(pt.dayofwk, NUM$(trainmanager.day, 1)) !== 0) {
          trainmanager.pretrainlist = addptrlist(trainmanager.pretrainlist, pt);
        } else {
          await removetimetable(pt.ttb);
          removepretrain(pt);
        }
      }
    }
  }

  // Sluit generate.ttb
  ret = IOCLOSE(fttb);
}

async function tmgrupdate() {
  let numtrains, pt;
  let tmp;

  // Kijk of volgende uur geladen moet worden
  tmp = trainmanager.hour - INT(time / 3600);
  if (tmp < 0) {
    tmp += 24;                      // ivm nachtgrens
  }
  if (tmp < 1) {
    // Laad het volgende uur
    await tmgrloadnexthour();
  }

  // Bepaal huidige trein
  numtrains = trainmanager.pretrainlist.length;
  if (numtrains === 0) {
    return;
  }

  trainmanager.currenttrain = trainmanager.currenttrain + 1;
  if (trainmanager.currenttrain >= numtrains) {
    trainmanager.currenttrain = 0;
  }

  // Update pretrain
  pt = trainmanager.pretrainlist[trainmanager.currenttrain];
  pt.timetospawn = pt.timetospawn - delta * numtrains;

  // Plaats pretrain indien tijd
  if (pt.timetospawn < 0) {
    tmgrspawncurrenttrain();
  }
  // Geef melding als pretrain vertraagd is
  if (Math.floor(pt.delay / 60) > DELAY_DISP_THRESHOLD && pt.delaydisplayed === 0) {
    if (pt.timetospawn - pt.delay < 0) {
      printmessage("~Train " + pt.name + " is " + NUM$(Math.floor(pt.delay / 60), 5) + " minutes delayed.");
      pt.delaydisplayed = 1;
    }
  }
}

function tmgrspawncurrenttrain() {
  let t, pt;
  let c, s, dir;
  let i, num;
  let tmp;
  let ttb;

  // Selecteer pretrain
  pt = trainmanager.pretrainlist[trainmanager.currenttrain];

  // Kijk of gewenste circuit vrij is
  num = pt.entryloclist.length;
  i = 0;
  while (i < num) {
    c = pt.entryloclist[i];
    // Kijk of trein geplaatst kan worden
    // Blokkeren:
    tmp = oppositedir(pt.dir);
    s = c.signal[tmp];
    if (s !== null) {
      if (s.berth !== "") {
        i += 1;
        continue;
      }
    }
    // BREAK als trein idd geplaatste kan worden
    if (c.state === STATE_FREE || (c.state === STATE_RESERVED && c.workingdir === pt.dir)) {
      break;
    }
    i += 1;
  }
  // Kijk of trein geplaatst kan worden
  // Blokkeren:
  tmp = oppositedir(pt.dir);
  s = c.signal[tmp];
  if (s !== null) {
    if (s.berth !== "") {
      i = num;                      // wordt verderop gezien...
    }
  }
  if (i === num) {
    // Kan niet plaatsen
    pt.timetospawn = 300;
    pt.delay = pt.delay + 300;
    ttb = pt.ttb;
    ttb.delay = ttb.delay + 5;
    printmessage("~Train " + pt.name + " is " + NUM$(Math.floor(pt.delay / 60), 5) + " minutes delayed.");
    return;
  }

  // Plaats trein
  t = createtrain(pt.name, pt.dir, 100);
  assigntimetable(t, pt.ttb);
  ttb = pt.ttb;
  ttb.delay = Math.floor(pt.delay / 60);
  dir = t.dir;
  s = c.signal[dir];
  c.workingdir = t.dir;
  entertrain(t, c);
  if (s !== null) {
    setberth(s, t.name);
  }

  // Verwijder pretrain
  removepretrain(pt);
  trainmanager.pretrainlist = removeptrfromlist(trainmanager.pretrainlist, trainmanager.currenttrain);
  trainmanager.currenttrain = trainmanager.currenttrain - 1;
}
