/* ============================================================================
 * TRDLsim webport - js/train.js
 *
 * Translation of TRAIN.OPP / TRAIN.OPH. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: TRAIN.OPP, TRAIN.OPH (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT train -> class train; circuit/pos lists are JS arrays (PEEKL/PEEKF
 * at 2+stride*i -> [i], PEEKW(list) -> list.length). FREEALLOC omitted (GC).
 * Integer NULL (sigspeed%) -> 0 (`sigspeed !== 0`); pointer NULL -> null.
 * updatetrain/updatetrains are async (await removetimetable in ACTY_CHANGE,
 * telephone_train_placecall/cancelcall in the wrong-way and red-signal
 * paths). splittrain stays sync (tmgrloadpretrain/removepretrain are sync
 * IO). The trainmgr2.opp forward calls (ACTY_CHANGE / splittrain pretrain
 * loads) and the telephone.opp forward calls (placecall/cancelcall) are
 * live now that both modules are ported.
 * DIVERGENCE (null derefs): OPL AND/OR do not short-circuit, so a null
 * s@ would read garbage at address 0 (OpoLua models address 0 as zeroed
 * memory). Per the circuit.js precedent this port null-checks first:
 *   - signal-watch :398/:404: guards equal the zero-read outcome (aspect
 *     0 = SIG_ASPECT_RED makes the first IF fail and the ELSEIF false when
 *     s is null, same as the explicit null check);
 *   - platform aspect :248: zero-read would treat a missing signal as RED
 *     and open the sub-platform clause - here `s !== null && aspect ===
 *     RED` keeps it closed ("no signal is not red").
 *   - new-circuit signal :456: junction has no signal slot (OPL reads
 *     garbage; discarded by the ELSE which clears s) - JS picks null.
 * Latent source bugs kept with comments: splittrain's DO/UNTIL stride-4
 * read on the float list (JS [i] indexes correctly, hiding it) and the
 * non-short-circuit OOB when no split point exists (unreachable with
 * shipped data); ACTY_CHANGE reads pt@->ttb@ when tmgrloadpretrain may
 * return NULL. The updatetrain dirchange entry-flip was replaced by the
 * edgeismirror edge-crossing flip (DIRCHANGE fix, RANDDIRCHANGE below).
 * updatedelay: INT(time-ttime) then divide-long = Lua floor division
 * (ops.lua DivideInt); JS Math.floor(INT(...) / 60).
 * License: MIT (c) tomvand
 * ========================================================================== */

class train {
  constructor() {
    this.name = "";
    this.dir = 0;
    this.length = 0;
    this.circuitaddrlist = null;
    this.circuitposlist = null;
    this.sigspeed = 0;            // integer NULL -> 0
    this.timetable = null;
    this.speed = 0;
    this.waittime = 0;
    this.timered = 0;
    this.canpasssignal = 0;
  }
}

function createtrain(name, dir, length) {
  const t = new train();
  t.circuitaddrlist = createlist();
  t.circuitposlist = createlist();
  t.name = name;
  t.dir = dir;
  t.length = length;
  t.sigspeed = 0;
  t.timetable = null;
  t.waittime = 0;
  t.speed = 0;
  t.timered = 0;
  t.canpasssignal = 0;
  // toevoegen aan trainlist VERPLAATST NAAR ENTERTRAIN
  return t;
}

function removetrain(t) {
  let i, num, ptr;

  // Maak circuits leeg (indien nodig)
  num = t.circuitaddrlist.length;
  i = 0;
  while (i < num) {
    ptr = t.circuitaddrlist[i];
    leavecircuit(ptr, t);
    i += 1;
  }

  // Verwijder lijsten (FREEALLOC -> GC)

  // Verwijder uit trainlist
  num = trainlist.length;
  i = 0;
  while (i < num) {
    if (trainlist[i] === t) {
      trainlist = removeptrfromlist(trainlist, i);
      i -= 1;
    }
    i += 1;
  }

  // Invalidate timetable
  if (t.timetable !== null) {
    invalidatetimetable(t.timetable);
  }

  // Verwijder trein (FREEALLOC -> GC)
}

function entertrain(t, c) {
  let dir, length;
  if (c.state === STATE_BLOCKED ||
      (c.state === STATE_RESERVED && c.workingdir !== t.dir)) {
    gIPRINT("Bad spawn");
    return;
  }
  // Plaats trein
  entercircuit(c, t);
  c.workingdir = t.dir;
  t.circuitaddrlist = insertptrlist(t.circuitaddrlist, c, 0);
  length = c.length;
  t.circuitposlist = insertfloatlist(t.circuitposlist, length, 0);
  // Berth instellen moet door aanroepende functie worden gedaan!
  // Voeg toe aan lijst actieve treinen
  trainlist = addptrlist(trainlist, t);
  t.speed = c.speedlim;
}

function placetrain(t, c, dist) {
  // Plaatst trein op een circuit.
  // dist is afstand vanaf neus trein tot einde circuit.
  let cur, len, pos, dir;

  dir = oppositedir(t.dir);

  // Eerste circuit
  cur = c;
  entercircuit(cur, t);
  t.circuitaddrlist = addptrlist(t.circuitaddrlist, c);
  t.circuitposlist = addfloatlist(t.circuitposlist, dist);
  len = cur.length - dist;
  cur = getnextcircuit(cur, dir, null);

  // Verdere circuits
  while (cur !== null && len < t.length) {
    entercircuit(cur, t);
    t.circuitaddrlist = addptrlist(t.circuitaddrlist, cur);
    t.circuitposlist = addfloatlist(t.circuitposlist, -len);
    len += cur.length;
    cur = getnextcircuit(cur, dir, null);
  }

  trainlist = addptrlist(trainlist, t);
}

async function updatetrain(t) {
  let speed, ptr, dist, circ;
  let s, dir, i, num;
  let next, nextsig;
  let ttb;
  let ttime, acty, arg1, arg2, arg3, arg4, arg5;
  let newttb;
  let p;
  let positie;
  let wtemp;                    // Voor tijdelijk gebruik bij acts
  let tlist, other, closetotrain; // Is true als gekoppeld kan worden
  let traindist;
  let pt;

  // Kijk of trein uberhaupt nog in beeld is
  // Denk eraan dat deze functie alleen wordt aangeroepen
  // als een trein ooit geactiveerd/geplaatst is!
  num = t.circuitaddrlist.length;
  if (num < 1) {
    removetrain(t);
    return;
  }

  // Bepaal snelheid
  ptr = t.circuitposlist;
  dist = INT(ptr[0]);           // Afstand voorste deel tot grens circuit
  ptr = t.circuitaddrlist;
  circ = ptr[0];                // Adres voorste circuit
  s = null;                     // LOCAL zero-init; assigned below for circuits
  dir = 0;
  if (circ.type === TYPE_CIRCUIT) {
    speed = circ.speedlim;
    dir = t.dir;
    s = circ.signal[dir];
  } else {
    speed = circ.speedlim;      // junction speedlim (PEEKW OFFSETOF)
  }
  if (t.sigspeed !== 0 && t.sigspeed < speed) {
    speed = t.sigspeed;
  }

  // Kijk of trein dicht bij andere trein staat
  closetotrain = FALSE;
  tlist = getcircuittrainlist(circ);
  num = tlist.length;
  i = 0;
  while (num > 1 && i < num) {
    other = tlist[i];
    if (other === t || other === null) {
      i += 1;
      continue;
    }
    // Kijk of afstand tot trein klein is
    if (other.dir === t.dir) {
      // Neus - achter afstand
      wtemp = other.circuitposlist.length - 1;
      traindist = t.circuitposlist[0] - (other.circuitposlist[wtemp] + other.length);
      if (traindist < 5 && traindist > -5) {
        closetotrain = TRUE;
        speed = 0;
        break;
      }
    } else {
      // Neus - neus afstand
      ptr = other.circuitaddrlist[0];
      traindist = t.circuitposlist[0] - (getcircuitlength(ptr) - other.circuitposlist[0]);
      if (traindist < 5 && traindist > -5) {
        closetotrain = TRUE;
        speed = 0;
        break;
      }
    }
    i += 1;
  }

  // Kijk naar timetable
  ttb = t.timetable;
  if (ttb !== null) {
    if (ttb.actlist.length > 0) {
      // Er is een timetable, kijk naar eerstvolgende line
      acty = ttb.actlist[0];
      ttime = ttb.timelist[0];
      arg1 = ttb.arg1list[0];
      arg2 = ttb.arg2list[0];
      arg3 = ttb.arg3list[0];
      arg4 = ttb.arg4list[0];
      arg5 = ttb.arg5list[0];
      // Controleer dat trein niet de verkeerde kant op wordt gestuurd
      if (acty === ACTY_ARRIVE || acty === ACTY_STOP ||
          acty === ACTY_PASS || acty === ACTY_LEAVE) {
        if (circ.type === TYPE_CIRCUIT) {
          if (circ.name !== "" && LOC(" " + arg5 + " ", " " + circ.name + " ") !== 0) {
            // Verkeerd spoor
            if (dist < 20) {
              speed = 0;
              await telephone_train_placecall(t, "traincall_wrongway");
              ttinsertline(t.timetable, 0, INT(TIME_NONE), ACTY_WAIT_FOR_INSTRUCTIONS, "", "", "", "", "");
              acty = ACTY_WAIT_FOR_INSTRUCTIONS;
            } else {
              speed = SPEED_CAUTION;
            }
          }
        }
      }
      // Verwerk timetable
      if (acty === ACTY_DEPART) {
        // Laat trein wachten tot vertrektijd
        // Zoek volgend sein
        next = circ;
        dir = t.dir;
        nextsig = null;
        while (next !== null) {
          if (next.type === TYPE_CIRCUIT) {
            nextsig = next.signal[dir];
            if (nextsig !== null) {
              break;
            }
          }
          next = getnextcircuit(next, dir, null);
        }
        // Bepaal of trein mag vertrekken
        if (nextsig !== null) {
          if (nextsig.aspect !== SIG_ASPECT_RED && ttime < time && t.waittime <= 0) {
            // LET OP moet nog gefixt worden met nachtgrens!
            updatedelay(ttb);
            ttclearline(ttb, 0);
          } else {
            speed = 0;
            if (nextsig.aspect === SIG_ASPECT_RED && ttime < time &&
                t.waittime <= 0 && t.timered === 0) {
              t.timered = 120;
            }
          }
        }
      } else if (acty === ACTY_ARRIVE || acty === ACTY_STOP) {
        // Controleer dat trein aankomt
        if (circ.type === TYPE_CIRCUIT) {         // AND dist<20
          p = circ.platform;
          if (p !== null) {
            // Klopt (sub)perron? Veel geneste IFs ivm lengte condition.
            // DIVERGENCE: OPL reads s@->aspect with non-short-circuit AND;
            // null s would be a zero-read (= RED, opening the clause).
            // Here a missing signal is not red (see header).
            if (UPPER$(p.locname) === UPPER$(arg1) &&
                ((p.subname === "") || (UPPER$(arg3) === UPPER$(p.subname)) ||
                 ((p.subdir === DIR_BOTH || p.subdir === t.dir) &&
                   s !== null && s.aspect === SIG_ASPECT_RED) ||
                 (p.subdir !== t.dir && p.subdir !== DIR_BOTH))) {
              if (LOC(" " + UPPER$(arg4) + " ", " " + UPPER$(p.platfname + p.subname) + " ") !== 0 ||
                  arg4 === "") {
                // Aankomst
                if (speed > SPEED_CAUTION) {
                  speed = SPEED_CAUTION;
                }
                if (acty === ACTY_ARRIVE && dist < 20) {
                  t.waittime = TIME_MIN_WAIT;
                  updatedelay(ttb);
                  ttclearline(ttb, 0);
                } else if (acty === ACTY_STOP && dist < 20) {
                  t.waittime = TIME_MIN_WAIT;
                  ttb.actlist[0] = ACTY_DEPART;
                }
              }
            }
          }
        }
      } else if (acty === ACTY_PASS) {
        // Controleer dat trein passeert
        if (circ.type === TYPE_CIRCUIT) {         // AND dist<20
          p = circ.platform;
          if (p !== null) {
            if (p.locname === arg1) {
              // Trein passeert locatie
              updatedelay(ttb);
              ttclearline(ttb, 0);
            }
          }
        }
      } else if (acty === ACTY_REVERSE) {
        speed = 0;
        reversetrain(t);
        ttb.actlist[0] = ACTY_REVERSE_WAIT;
        t.waittime = t.waittime + TIME_REVERSE;
      } else if (acty === ACTY_REVERSE_WAIT) {
        speed = 0;
        if (t.waittime <= 0) {
          ttclearline(ttb, 0);
        }
      } else if (acty === ACTY_CHANGE) {
        speed = 0;
        // Laad pretrain met nieuwe ttb (trainmgr2.opp)
        pt = tmgrloadpretrain(arg1);
        // Sla chg commando op in ttb met oude naam als ttb is gewijzigd
        if (RIGHT$(ttb.name, 1) === "*") {
          newttb = createtimetable(ttb.name);
          ttaddline(newttb, ttime, acty, arg1, arg2, arg3, arg4, arg5);
          invalidatetimetable(newttb);
        }
        // Verwijder huidige timetable
        await removetimetable(t.timetable);
        // Neem ttb van pretrain over
        t.timetable = pt.ttb;
        t.name = arg1;
        removepretrain(pt);
        // Update trein
        t.name = arg1;
        t.waittime = t.waittime + TIME_CHANGE;
        if (LOC(arg2, "R") !== 0) {
          // Trein moet ook keren
          reversetrain(t);
          t.waittime = t.waittime + TIME_REVERSE;
        }
      } else if (acty === ACTY_SPLIT) {
        speed = 0;
        wtemp = VAL(arg1);
        splittrain(t, wtemp, arg2);
        ttb.actlist[0] = ACTY_SPLIT_WAIT;
        t.waittime = t.waittime + TIME_SPLIT;
      } else if (acty === ACTY_SPLIT_WAIT) {
        speed = 0;
        if (t.waittime <= 0) {
          ttclearline(ttb, 0);
        }
      } else if (acty === ACTY_LEAVE) {
        // Kijk of trein via goeie circuit (arg2) rijdt
        if (UPPER$(circ.name) === arg2) {
          ttclearline(ttb, 0);
        }
      } else if (acty === ACTY_JOIN) {
        if (closetotrain === TRUE) {
          // Koppel treinen
          // Kijk of trein doorgaat als andere trein
          if (arg1 !== "") {
            if (UPPER$(arg5) === "R" || UPPER$(arg5) === "REAR") {
              // Gebruik timetable van andere trein
              invalidatetimetable(t.timetable);
              t.timetable = other.timetable;
              ttb = t.timetable;
              t.name = other.name;
              other.timetable = null;   // anders wordt de ttb verwijderd
            }
          }
          jointrains(t, other);
          t.waittime = t.waittime + TIME_JOIN;
          ttb.actlist[0] = ACTY_JOIN_WAIT;
        }
      } else if (acty === ACTY_JOIN_WAIT) {
        speed = 0;
        if (t.waittime <= 0) {
          ttclearline(ttb, 0);
        }
      } else if (acty === ACTY_JOIN_PASSIVE) {
        speed = 0;
      } else if (acty === ACTY_WAIT_FOR_INSTRUCTIONS) {
        speed = 0;
      } else if (acty === ACTY_SETROUTE) {
        // Zoek volgend sein
        next = circ;
        dir = t.dir;
        nextsig = null;
        while (next !== null) {
          if (next.type === TYPE_CIRCUIT) {
            nextsig = next.signal[dir];
            if (nextsig !== null) {
              break;
            }
          }
          next = getnextcircuit(next, dir, null);
        }
        if (nextsig !== null) {
          // Set a route from the next signal to the desired track
          printmessage(t.name + ": " + nextsig.route + " " + arg1 + " R");
          if (setroute(nextsig.route + " " + arg1 + " R") === ERR_OK) {
            printmessage("Route set successfully by train!");
          } else {
            printmessage("Train cannot set route!");
          }
          ttclearline(ttb, 0);
        } else {
          gIPRINT("Cannot set route, no next signal!");
        }
      } else {
        ttclearline(ttb, 0);
      } // Activities
    } // geen lege ttb
  } else {
    // geen timetable
    speed = 0;
  } // ttb aanwezig

  // Controleer minimum wachttijd
  if (t.waittime > 0) {
    t.waittime = t.waittime - delta * trainlist.length;
    speed = 0;
  }

  // Kijk naar sein
  // DIVERGENCE notes in header: null checks match the OPL zero-read
  // outcome for this chain (aspect 0 = RED).
  if (s !== null && s.aspect === SIG_ASPECT_RED && dist < 20 &&
      speed !== 0 && t.canpasssignal === 0) {
    // Trein moet wachten vanwege sein
    speed = 0;
    if (t.timered === 0) {
      t.timered = 120;
    }
  } else if (s !== null && s.aspect !== SIG_ASPECT_RED) {
    if (t.timered === -1) {
      await telephone_train_cancelcall(t);
    }
    t.timered = 0;
  } else if (t.canpasssignal !== 0) {
    // Trein rijdt (met toestemming) door rood
    t.sigspeed = SPEED_CAUTION;
    t.timered = 0;
  }

  // Bel als trein te lang moet wachten
  if (t.timered > 0) {
    t.timered = t.timered - delta * timerate * trainlist.length;
    if (t.timered <= 0) {
      // Staat (te) lang te wachten
      t.timered = -1;
      await telephone_train_placecall(t, "traincall_red_signal");
    }
  }

  // Bereken nieuwe snelheid
  if (speed > t.speed) {
    t.speed = t.speed + 0.75 * delta * timerate * trainlist.length;
  } else if (speed < t.speed) {
    t.speed = speed;
  }

  // Verplaats trein
  num = t.circuitposlist.length;
  i = 0;
  while (i < num) {
    positie = t.circuitposlist[i];
    positie = positie - t.speed / 3.6 * delta * trainlist.length;
    if (i === num - 1 && positie < -t.length) {
      // trein verlaat circuit
      circ = t.circuitaddrlist[i];
      leavecircuit(circ, t);
      t.circuitposlist = removefloatfromlist(t.circuitposlist, i);
      t.circuitaddrlist = removeptrfromlist(t.circuitaddrlist, i);
      num -= 1;
    } else {
      t.circuitposlist[i] = positie;
      i += 1;
    }
  }

  // Kijk of trein nieuw circuit binnenrijdt
  if (t.circuitposlist[0] < 0) {
    // Nieuw circuit - kijk eerst naar sein
    circ = t.circuitaddrlist[0];
    // DIVERGENCE: junction has no signal slot (OPL reads garbage, discarded
    // by the ELSE below) - pick null here (see header).
    s = circ.type === TYPE_CIRCUIT ? circ.signal[dir] : null;
    if (s !== null && circ.type === TYPE_CIRCUIT) {
      if (s.aspect === SIG_ASPECT_YELLOW || s.aspect === SIG_ASPECT_SHUNT) {
        t.sigspeed = SPEED_CAUTION;
      } else {
        t.sigspeed = 0;
      }
    } else {
      s = null;                 // ivm updatecode verderop
    }
    t.canpasssignal = 0;        // Geldt maar voor 1 sein!
    // circuits: IF ipv WHILE zodat maar 1 circuit per update binnen wordt
    // gereden
    positie = -t.circuitposlist[0];
    dist = 0;
    if (dist < positie) {
      // Voeg nieuw circuit toe
      // RANDDIRCHANGE: onthoud het object waarvandaan gestapt wordt
      const steppedFrom = circ;
      circ = getnextcircuit(circ, t.dir, null);
      if (circ !== null) {
        // RANDDIRCHANGE: draai bij het oversteken van de gespiegelde rand
        // (zie edgeismirror) - ook als het volgende object een wissel is;
        // vóór het wegschrijven van workingdir hieronder
        if (edgeismirror(steppedFrom, circ)) {
          t.dir = oppositedir(t.dir);
        }
        if (circ.type === TYPE_CIRCUIT) {
          dist += circ.length;
        } else {
          dist += circ.length;  // junction length
        }
        t.circuitaddrlist = insertptrlist(t.circuitaddrlist, circ, 0);
        t.circuitposlist = insertfloatlist(t.circuitposlist, dist - positie, 0);
        if (circ.type === TYPE_CIRCUIT) {
          if (circ.state === STATE_FREE) {
            // ivm alarmnummer als trein achter andere rijdt
            circ.workingdir = t.dir;
          }
        }
        entercircuit(circ, t);
      }
    }
    if (s !== null) {           // Sein gepasseerd
      updatesignal(s);          // ivm betrouwbaarheid berths
    }
  }
}

async function updatetrains() {
  let t;
  if (trainlist.length === 0) {
    return;
  }
  if (cur_train >= trainlist.length) {
    cur_train = 0;
  }
  t = trainlist[cur_train];
  await updatetrain(t);
  cur_train += 1;
}

function reversetrain(t) {
  let newaddrlist, newposlist;
  let c, i;

  // Keer geladen circuits om
  newaddrlist = createlist();
  newposlist = createlist();
  i = t.circuitaddrlist.length - 1;
  while (i >= 0) {
    c = t.circuitaddrlist[i];
    newaddrlist = addptrlist(newaddrlist, c);
    newposlist = addfloatlist(newposlist, c.length - t.circuitposlist[i] - t.length);
    i -= 1;
  }

  // Update trein
  t.dir = oppositedir(t.dir);
  t.circuitaddrlist = newaddrlist;
  t.circuitposlist = newposlist;
}

function gettrainbyname(name) {
  let num, i, t;
  num = trainlist.length;
  i = 0;
  while (i < num) {
    t = trainlist[i];
    if (UPPER$(t.name) === UPPER$(name)) {
      return t;
    }
    i += 1;
  }
  return null;
}

function changetrainlength(t, len) {
  let i, remain, c;

  // Kijk eerst of trein korter of langer wordt
  if (len < t.length) {
    // Trein wordt korter
    t.length = len;
    i = t.circuitposlist.length - 1;
    while (i >= 0) {
      // Verwijder circuits als deze vrijkomen
      if (-t.circuitposlist[i] > len) {
        leavecircuit(t.circuitaddrlist[i], t);
        t.circuitaddrlist = removeptrfromlist(t.circuitaddrlist, i);
        t.circuitposlist = removefloatfromlist(t.circuitposlist, i);
      } else {
        break;
      }
      i -= 1;
    }
  } else {
    // Trein wordt langer
    t.length = len;
    i = t.circuitaddrlist.length - 1;
    c = t.circuitaddrlist[i];
    remain = len + t.circuitposlist[i] - getcircuitlength(c);
    while (remain > 0) {
      c = getnextcircuit(c, oppositedir(t.dir), null);
      if (c === null) {
        break;
      }
      entercircuit(c, t);
      t.circuitaddrlist = addptrlist(t.circuitaddrlist, c);
      t.circuitposlist = addfloatlist(t.circuitposlist, remain - len);
      remain = remain - getcircuitlength(c);
    }
  }
}

function splittrain(t, len, name) {
  // Het achterste deel wordt afgesplitst en krijgt naam en timetable name$.
  // Het voorste deel krijgt nieuwe lengte len.
  let rear, positie, circ;
  let ttb;
  let i, num;
  let pt;

  // Bepaal positie achterste deel
  // Latent source bug: the UNTIL reads the float list with stride 4
  // (PEEKF +2+4*i, should be +8*i) - JS [i] indexes the right element.
  // Non-short-circuit OPL would also read past the list when no split
  // point exists (UB; here the i>=num term short-circuits, then
  // positie becomes NaN) - unreachable with shipped timetables.
  i = -1;
  num = t.circuitaddrlist.length;
  do {
    i += 1;
    circ = t.circuitaddrlist[i];
  } while (!(i >= num ||
             (t.circuitposlist[i] + len > 0 &&
              t.circuitposlist[i] + len < circ.length)));
  positie = t.circuitposlist[i] + len;

  // Plaats achterste deel
  rear = createtrain(name, t.dir, t.length - len);
  // Laad pretrain met ttb (trainmgr2.opp)
  pt = tmgrloadpretrain(name);
  // Geef ttb aan rear trein
  rear.timetable = pt.ttb;
  // Verwijder pretrain
  removepretrain(pt);

  placetrain(rear, circ, INT(positie));

  // Kort voorste deel in
  changetrainlength(t, t.length - len);
}

function jointrains(t, other) {
  reversetrain(t);

  // Pas lengte van t aan aan totale lengte
  changetrainlength(t, t.length + other.length);

  // Verwijder aangekoppelde trein other
  removetrain(other);

  // Zet trein weer in goed richting
  reversetrain(t);
}

function updatedelay(ttb) {
  let ttime;
  ttime = ttb.timelist[0];
  if (ttime !== TIME_NONE) {
    // OPL: INT(time-ttime&)/60 - IntLong then divide-long = Lua floor
    // division (ops.lua DivideInt); INT is roundTowardsZero.
    ttb.delay = Math.floor(INT(time - ttime) / 60);
  }
}
