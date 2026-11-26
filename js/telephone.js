/* ============================================================================
 * TRDLsim webport - js/telephone.js
 *
 * Translation of telephone.oph / telephone.opp. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: telephone.oph, telephone.opp (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT s_telephone -> class s_telephone. NAMING: the global telephone@
 * instance is `opltelephone` (a top-level `telephone` would clash with PROC
 * telephone - same pattern as console@/oplconsole). PROCs keep their OPL
 * names. `@(txt$):(t@)` -> OPL_PROCS[txt](t) (registered below).
 * telephone_train_placecall is async (BEEP blocks); cancelcall stays sync
 * (no BEEP - await on a non-promise is a no-op for the train.js callers).
 * Latent source bugs kept with comments (bugfix-list candidates):
 *   - edit_timetable NULL ttb: createtimetable's return is discarded, so
 *     assigntimetable gets NULL -> TypeError at assigntimetablestrings
 *     (timetable.js:142) and the new ttb leaks in ttblist;
 *   - setline Esc on the command dialog: command stays 0 -> no dINIT ->
 *     dBUTTONS throws KOplStructure;
 *   - setline OK-dialog result unchecked: Esc still saves (writebacks
 *     skipped -> TIME_NONE / empty args);
 *   - empty-timetable Replace/Insert with choice=0 -> line -1 (OPL
 *     ADJUSTALLOC negative = heap corruption; JS arr[-1] sets a phantom
 *     property / splice(-1,0,x) inserts at len-1 - comment, not tested).
 * FREEALLOC msglist -> no-op (GC). Dutch comments from the source kept.
 * License: MIT (c) tomvand
 * ========================================================================== */

class s_telephone {
  constructor() {
    this.callerlist = [];      // ptrlijst met adres oproepende trein
    this.functionlist = [];    // strlijst met naam functie voor oproep
  }
}

// PROC telephone (telephone.opp:1-19)
async function telephone() {
  let k = 0;

  BUSY("Paused");

  do {
    dINIT("Telephone");
    dBUTTONS("Answer...", 97 + 256 + 512, "Call...", 99 + 256 + 512,
             "Exit", -(27 + 256 + 512));
    k = await DIALOG();

    if (k === 97) {                     // %a
      await telephone_answer();
    } else if (k === 99) {              // %c
      await telephone_call();
    }
  } while (k !== 0);

  BUSY(null);                           // BUSY OFF
}

// PROC telephone_call (telephone.opp:21-131)
async function telephone_call() {
  let i, num, choice = 0, k, k2;
  let message;
  let t, ttb;
  let msglist, txt;
  let list = "";

  num = trainlist.length;
  i = 0;
  list = "";
  while (i < num) {
    t = trainlist[i];
    list = list + t.name + ",";
    i += 1;
  }
  if (list !== "") {
    list = LEFT$(list, LEN(list) - 1);
  }

  do {
    dINIT("Place call...");
    if (list !== "") {
      dCHOICE(choice, v => choice = v, "Call", list);
      dBUTTONS("Call", 13 + 256 + 512, "Exit", -(27 + 256 + 512));
    } else {
      dCHOICE(choice, v => choice = v, "Call", "No trains available");
      dBUTTONS("Exit", -(27 + 256 + 512));
    }
    k = await DIALOG();

    if (k !== 0) {
      // Bel trein
      do {
        await BEEP(20, 1000);
        await PAUSE(30);
      } while (!(RND() > 0.6));
      await BEEP(5, 10);

      t = trainlist[choice - 1];
      ttb = t.timetable;

      // Maak log
      txt = t.name;
      msglist = createlist();
      msglist = addstringlist(msglist, txt + ": Hello, this is train " + txt);

      do {
        // Toon opties
        dINIT("Place call...");
        num = msglist.length;
        i = 0;
        while (i < num) {
          txt = msglist[i];
          dTEXT("", txt);
          i += 1;
        }
        message = 1;
        dCHOICE(message, v => message = v, "",
                 "Edit timetable...,Abandon join,Change train number...");
        dBUTTONS("Send", 13 + 256 + 512, "End", -(27 + 256 + 512));
        k2 = await DIALOG();

        if (k2 !== 0) {
          if (message === 1) {
            // Edit timetable
            await telephone_edit_timetable(t);
            msglist = addstringlist(msglist, "> Edit timetable...");
            msglist = addstringlist(msglist,
                t.name + ": OK, changed the active timetable.");
          } else if (message === 2) {
            // Abandon join
            // Zoek voor JOIN activity
            num = ttb.actlist.length;
            i = 0;
            while (i < num) {
              if (ttb.actlist[i] === ACTY_JOIN_PASSIVE ||
                  ttb.actlist[i] === ACTY_JOIN) {
                break;
              }
              i += 1;
            }
            if (i !== num) {
              if (ttb.actlist[i] === ACTY_JOIN_PASSIVE) {
                ttclearline(ttb, i);
                msglist = addstringlist(msglist, "> Abandon join");
                msglist = addstringlist(msglist,
                    t.name + ": Ok, train " + t.name +
                    " will not join as planned");
              } else if (ttb.actlist[i] === ACTY_JOIN) {
                ttb.actlist[i] = ACTY_ARRIVE;     // POKEW
                msglist = addstringlist(msglist, "> Abandon join");
                msglist = addstringlist(msglist,
                    t.name + ": Ok, train " + t.name +
                    " will continue without joining");
              } else {
                gIPRINT("ERROR finding join activity");
              }
            } else {
              msglist = addstringlist(msglist,
                  t.name + ": No join activity planned!!");
            }
          } else if (message === 3) {
            // Change train number
            txt = t.name;
            dINIT("Change train number...");
            dEDIT(txt, v => txt = v, "Number", 15);
            dBUTTONS("OK", 13 + 256 + 512, "Cancel", -(27 + 256 + 512));
            if ((await DIALOG()) !== 0) {
              t.name = txt;
              ttb.name = txt;
              // source prints the NEW name twice (assignment already ran)
              msglist = addstringlist(msglist,
                  t.name + ": OK, changing number to " + t.name);
            }
          } //messages
        } //k2<>0
      } while (k2 !== 0);   // Loop tot gesprek goed is of cancel
      // FREEALLOC msglist -> GC
    } //k<>0
  } while (k !== 0);
}

// PROC telephone_answer (telephone.opp:133-167)
async function telephone_answer() {
  let i, num, choice = 0, list = "";
  let t, k = 0, txt;

  do {
    num = opltelephone.callerlist.length;
    if (num === 0) {
      dINIT("Answer call...");
      dCHOICE(choice, v => choice = v, "Calls", "No calls waiting");
      dBUTTONS("Answer", 13 + 256 + 512, "Exit", -(27 + 256 + 512));
      await DIALOG();                   // result discarded
      return;
    }

    i = 0;
    list = "";
    while (i < num) {
      t = opltelephone.callerlist[i];
      list = list + t.name + ",";
      i += 1;
    }
    list = LEFT$(list, LEN(list) - 1);
    dINIT("Answer call...");
    dCHOICE(choice, v => choice = v, "Call", list);
    dBUTTONS("Answer", 13 + 256 + 512, "Exit", -(27 + 256 + 512));
    k = await DIALOG();

    if (k !== 0) {
      // Answer call 'choice%'
      txt = opltelephone.functionlist[choice - 1];
      t = opltelephone.callerlist[choice - 1];
      await OPL_PROCS[txt](t);          // @(txt$):(t@)
    }
  } while (k !== 0);
}

// PROC telephone_edit_timetable (telephone.opp:169-236)
async function telephone_edit_timetable(t) {
  let ttb;
  let i, num;
  let k, choice = 0;
  let txt;
  let lines = "";

  // Selecteer timetable
  ttb = t.timetable;
  if (ttb === null) {
    // Latent source bug: createtimetable's return is discarded, so
    // assigntimetable still gets NULL -> TypeError at :142 + ttblist leak.
    createtimetable(t.name);
    assigntimetable(t, ttb);
  }

  // Voeg sterretje toe ivm wijziging
  if (RIGHT$(ttb.name, 1) !== "*") {
    ttb.name = ttb.name + "*";
  }

  do {
    BUSY("LOAD DIALOG");
    dINIT("Edit timetable...", 1 + 16);
    dTEXT("", "Timetable " + ttb.name + ":");
    num = ttb.actlist.length;
    i = 0;
    lines = "";
    while (i < num && i < 9) {
      txt = ttreadline(ttb, i);
      dTEXT("", txt);
      lines = lines + txt + ",";
      i += 1;
    }
    if (i !== num) {
      dTEXT("", "...");
    }
    if (lines !== "") {
      lines = LEFT$(lines, LEN(lines) - 1);
      dCHOICE(choice, v => choice = v, "Select line", lines);
    }
    dBUTTONS("Ready", 13 + 256 + 512, "Add line...", 97 + 256 + 512,
             "Remove line", 8 + 256 + 512, "Insert line...", 105 + 256 + 512,
             "Replace line...", 114 + 256 + 512, "Clear all", 99 + 256 + 512);
    BUSY("DIALOG");
    k = await DIALOG();

    if (k === 99) {                     // %c Clear timetable
      i = ttb.actlist.length;
      while (i > 0) {
        i -= 1;
        ttclearline(ttb, i);
      }
    } else if (k === 97) {              // %a Add line
      ttaddline(ttb, 0, 0, "", "", "", "", "");
      await telephone_timetable_setline(ttb, ttb.actlist.length - 1);
    } else if (k === 114) {             // %r Replace line
      // empty ttb: no dCHOICE -> choice stays 0 -> line -1 (latent, see
      // header - OPL would corrupt the heap here)
      await telephone_timetable_setline(ttb, choice - 1);
    } else if (k === 105) {             // %i Insert line
      ttinsertline(ttb, choice - 1, 0, 0, "", "", "", "", "");
      await telephone_timetable_setline(ttb, choice - 1);
    } else if (k === 8 && lines !== "") { // Remove line
      ttclearline(ttb, choice - 1);
    } //welke knop (invoegen, wissen etc)
  } while (k !== 0 && k !== 13);
  // busywin stays "DIALOG" - telephone()'s final BUSY OFF closes it
}

// PROC telephone_timetable_setline (telephone.opp:238-357)
async function telephone_timetable_setline(ttb, line) {
  let command = 0;
  let arg1 = "", arg2 = "", arg3 = "", arg4 = "", arg5 = "";
  let tmp = [0, 0, 0, 0, 0, 0];         // tmp%(5), 1-based slots
  let time = "....", ttbtime = 0, acty = 0;

  arg1 = "";
  arg2 = "";
  arg3 = "";
  arg4 = "";
  arg5 = "";
  time = "....";

  dINIT("Timetable line...");
  dCHOICE(command, v => command = v, "Command",
           "Pass,Stop,Arrive,Depart,Change,Reverse,Split,Join," +
           "Join (passive),Leave,Wait for instructions,Set route");
  dBUTTONS("Next...", 13 + 256 + 512);
  await DIALOG();                       // result discarded (command writeback
                                        // only when >0; Esc -> stays 0 ->
                                        // no dINIT below -> KOplStructure)

  // Laat opties zien ahv command%
  if (command === 1 || command === 2 || command === 3 || command === 4) {
    // Pass, stop, arrive, depart
    if (command === 1) {
      acty = ACTY_PASS;
      dINIT("Pass...");
    } else if (command === 2) {
      acty = ACTY_STOP;
      dINIT("Stop...");
    } else if (command === 3) {
      acty = ACTY_ARRIVE;
      dINIT("Arrive...");
    } else {
      acty = ACTY_DEPART;
      dINIT("Depart...");
    }
    dEDIT(time, v => time = v, "Time", 4);
    if (command !== 4) {
      dEDIT(arg1, v => arg1 = v, "Location", 30);
    } else {
      dEDIT(arg1, v => arg1 = v, "[Location]", 30);
    }
    dEDIT(arg2, v => arg2 = v, "[Platform]", 30);
    dEDIT(arg3, v => arg3 = v, "[Subplatf.]", 30);
  } else if (command === 5) {
    // Change
    acty = ACTY_CHANGE;
    dINIT("Change...");
    dEDIT(arg1, v => arg1 = v, "Name", 30);
    dCHECKBOX(tmp[1], v => tmp[1] = v, "Reverse?");
  } else if (command === 6) {
    // Reverse
    acty = ACTY_REVERSE;
    dINIT("Reverse...");
    dTEXT("", "No further parameters");
  } else if (command === 7) {
    // Split
    acty = ACTY_SPLIT;
    dINIT("Split...");
    dEDIT(arg1, v => arg1 = v, "Front length", 5);
    dEDIT(arg2, v => arg2 = v, "[Rear name]", 30);
  } else if (command === 8) {
    // Join
    acty = ACTY_JOIN;
    dINIT("Join...");
    dEDIT(arg1, v => arg1 = v, "[Location]", 30);
    dEDIT(arg2, v => arg2 = v, "[Platform]", 30);
    dEDIT(arg3, v => arg3 = v, "[Subplatf.]", 30);
    dEDIT(arg4, v => arg4 = v, "[Join with]", 30);
    dCHECKBOX(tmp[1], v => tmp[1] = v, "Join rear?");
  } else if (command === 9) {
    // Join passive
    acty = ACTY_JOIN_PASSIVE;
    dINIT("Join (passive)...");
    dEDIT(arg1, v => arg1 = v, "[Joined by]", 30);
  } else if (command === 10) {
    acty = ACTY_LEAVE;
    dINIT("Leave...");
    dEDIT(arg1, v => arg1 = v, "Heading to", 30);
    dEDIT(arg2, v => arg2 = v, "[Circuit]", 30);
  } else if (command === 11) {
    acty = ACTY_WAIT_FOR_INSTRUCTIONS;
    dINIT("Wait for instructions...");
    dTEXT("", "No further parameters");
  } else if (command === 12) {
    acty = ACTY_SETROUTE;
    dINIT("Set route...");
    dEDIT(arg1, v => arg1 = v, "Destination", 30);
  }
  dBUTTONS("OK", 13 + 256 + 512);
  await DIALOG();                       // result unchecked: Esc still saves

  // Bepaal tijd - ONERR invalid_time:: / GOTO time_done::
  oplOnerr = () => {};
  try {
    ttbtime = INT(3600 * VAL(LEFT$(time, 2)) + 60 * VAL(RIGHT$(time, 2)));
    oplOnerr = null;                    // ONERR OFF
  } catch (e) {
    if (!onerrCatch(e)) throw e;
    // invalid_time::
    ttbtime = TIME_NONE;
  }
  // time_done::

  if (command === 5) {
    if (tmp[1]) {
      arg2 = "R";
    }
  } else if (command === 8) {
    if (tmp[1]) {
      arg5 = "R";
    }
  }

  // Sla op in timetable - direct index writes (line -1 = phantom JS
  // property, latent empty-ttb case - see header)
  ttb.timelist[line] = ttbtime;
  ttb.actlist[line] = acty;
  ttb.arg1list[line] = arg1;
  ttb.arg2list[line] = arg2;
  ttb.arg3list[line] = arg3;
  ttb.arg4list[line] = arg4;
  ttb.arg5list[line] = arg5;
}

// PROC telephone_train_placecall (telephone.opp:359-384) - async (BEEP)
async function telephone_train_placecall(t, fn) {
  let i, num, already = 0;

  num = opltelephone.callerlist.length;
  i = 0;
  already = 0;
  while (i < num) {
    if (opltelephone.callerlist[i] === t) {
      already = 1;
      break;
    }
    i += 1;
  }

  if (already === 0) {
    opltelephone.callerlist = addptrlist(opltelephone.callerlist, t);
    opltelephone.functionlist = addstringlist(opltelephone.functionlist, fn);
  } else {
    opltelephone.functionlist[i] = fn;  // POKE$
  }

  gUSE(telephone_window);
  gAT(2, 17);
  gPRINTB(NUM$(opltelephone.callerlist.length, 2) + " CALLS WAITING",
          124, 3, 0);
  await BEEP(5, 700);
}

// PROC telephone_train_cancelcall (telephone.opp:386-404) - sync (no BEEP)
function telephone_train_cancelcall(t) {
  let i, num;
  num = opltelephone.callerlist.length;
  i = 0;
  while (i < num) {
    if (opltelephone.callerlist[i] === t) {
      opltelephone.functionlist =
          removestringfromlist(opltelephone.functionlist, i);
      opltelephone.callerlist = removeptrfromlist(opltelephone.callerlist, i);
      break;
    }
    i += 1;
  }
  if (i === num) {
    gIPRINT(t.name + " cannot cancel call, not calling!");
  }
  gUSE(telephone_window);
  gAT(2, 17);
  gPRINTB(NUM$(opltelephone.callerlist.length, 2) + " CALLS WAITING",
          124, 3, 0);
}

// PROC traincall_red_signal (telephone.opp:406-428)
async function traincall_red_signal(t) {
  let choice = 0, k;

  dINIT("Answer call from " + t.name + "...");
  dTEXT("", t.name + ": Train " + t.name +
        " is waiting in front of a red signal.");
  dCHOICE(choice, v => choice = v, "Answer",
           "Wait for 2 minutes before calling back," +
           "Wait for 5 minutes before calling back," +
           "Wait for 15 minutes before calling back," +
           "Pass signal at danger");
  dBUTTONS("Answer", 13 + 256 + 512, "Cancel", -(27 + 256 + 512));
  k = await DIALOG();

  if (k !== 0) {
    if (choice === 1) {
      t.timered = 120;
    } else if (choice === 2) {
      t.timered = 300;
    } else if (choice === 3) {
      t.timered = 900;
    } else if (choice === 4) {
      t.timered = 5;                    // maakt niet uit, wordt gereset
      t.canpasssignal = 1;
    }
    telephone_train_cancelcall(t);
  }
  // Cancel (k=0) keeps the caller on the list
}

// PROC traincall_wrongway (telephone.opp:430-439)
async function traincall_wrongway(t) {
  let k;

  dINIT("Answer call from " + t.name + "...");
  dTEXT("", t.name + ": This is train " + t.name +
        ", you sent me the wrong way!.");
  dBUTTONS("OK", 13 + 256 + 512);
  k = await DIALOG();

  telephone_train_cancelcall(t);        // unconditional (k unused)
}

// `@(function$):(t@)` targets for telephone_answer (telephone.opp:164)
OPL_PROCS["traincall_wrongway"] = traincall_wrongway;
OPL_PROCS["traincall_red_signal"] = traincall_red_signal;
