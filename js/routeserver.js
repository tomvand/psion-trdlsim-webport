/* ============================================================================
 * TRDLsim webport - js/routeserver.js
 *
 * Translation of routeserver.opp (route search/set/cancel, automatic
 * routes). Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Source: routeserver.opp (tomvand's OPL).
 * Reference for OPL list/ONERR/string semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 *
 * Notes / DIVERGENCEs (agreed with tomvand):
 * - routeserver.opp:162 pair check: original reads
 *     IF tmp2%=1 AND (PEEKW(dir@+2+2*i%)<>tmp% AND pair@->pair_asym%=0)
 *        OR (PEEKW(dir@+2+2*i%)=tmp% AND pair@->pair_asym%=1)
 *   OPO AND/OR share precedence (OpoLua compiler.lua precedences: AND=1,
 *   OR=1, left-assoc), so this parses as
 *     ((tmp2%=1 AND (...) AND (...)) OR (dir[i%]=tmp% AND asym=1))
 *   and always EVALUATES dir[i%] / pair@->pair_asym% (OPO And/Or are
 *   non-short-circuit stack ops). When the pair was not found, i%=num%
 *   (OOB) and pair@=NULL: heap/zero-page garbage on EPOC32, null deref in
 *   JS. Ported with the parentheses the parallel slip check at :197 uses
 *   (author intent: pair-in-route gate around both alternatives); flagged
 *   in case the original behaviour was intended after all.
 * - cancelroute end-signal slot: :599 `tmp%=searchdir% // FIX?` (walk 1,
 *   commented-out oppositedir at :604) vs :669 `tmp%=oppositedir(searchdir%)`
 *   (walk 2). Ported as-is, flagged for the bugfix pass.
 * - cancelroute intermediates (reinstated per tomvand decision 2026-11-18):
 *   the 2026-11-16 refusal is gone; walk2 reinstates the block commented
 *   out at routeserver.opp:681-694 - intermediates follow the start
 *   signal's path (timer-aware when the start takes the cancel timer,
 *   immediate release otherwise).
 * - cancelroute mode reset (tomvand decision F1, 2026-12-14): BOTH cancel
 *   paths now return every involved signal to SIG_MODE_NOR. The source's
 *   immediate path (routeserver.opp:645-649 start, the active lines of
 *   :690-694 walk2) leaves mode untouched - stale AUTO after an instant
 *   cancel, which our plain-set resetautoroute then reported as
 *   "Automatic working disabled!" (A -> C -> plain). The timer path
 *   already reset the start (:643) and A has applied AUTO unconditionally
 *   since 2026-11-20, so nothing depends on the stale mode; cancel is now
 *   consistent with its own timer branch.
 * - setautoroute's "Ambiguous set/reset" guard (:790-796) removed, and A/N
 *   turned into explicit set-modes (tomvand decisions 2026-11-16 and
 *   2026-11-20) instead of the source's toggle on the start signal's current
 *   mode (routeserver.opp:735). `setroute <start> <end> A` always enables
 *   automatic working on the corridor's signals (never downgrades AUTO ->
 *   NOR). `<from> <to>` and `<from> <to> N` are always identical (tomvand
 *   2026-11-20, the default mode is spelled "N" too at :57/:62): both first
 *   resetautoroute the corridor - involved AUTO signals return to NOR with
 *   the source's "Automatic working disabled!" report (:906) when any
 *   changed - then run the usual manual route search, so a plain set takes
 *   an already-active automatic route over manually. A keeps the source's
 *   "Automatic working enabled!" report (:904) even when the corridor is
 *   already fully AUTO.
 * - :134 `searchdir%=oppositedir:(searchdir%)  // TESTJE! Lijkt te werken!`
 *   kept as-is (agreed).
 * - isrouteavailable/activateroute LOCAL dir% renamed `walkdir` (JS drops
 *   OPL suffixes, so dir% would collide with the dir@ parameter).
 * - setroute's route$ parameter is `route`; the route@ pointer list is
 *   `routelist` (same collision, list renamed like signallist etc.).
 * - PEEKW of a possibly-null pointer: type reads guarded where OPL can
 *   reach null (word@0 = neither type, getnextcircuit convention).
 *   cancelroute/setautoroute walk2 read obj.type unguarded: their source
 *   has no IF obj@=NULL either and the preceding successful walk guarantees
 *   a non-null path (route lock ownership / walk1 parity).
 * - OPL LOCAL zero-fill: result% in the corridor walk (findautoroutecorridor)
 *   starts at 0.
 * - FREEALLOC omitted (lists are JS arrays); dead locals/allocs of the
 *   original omitted (bestavoid%/bestroute@/bestdir@/avoid%/workingdir%/
 *   dirname$/dbg$/dbgobj@/tmpdir%); commented-out blocks omitted (pair
 *   forcing :255-291, debug printmessages, PAUSE).
 * - DIRCHANGE flips (tomvand decision 2026-12-16, sites match
 *   routeserver.opp for the Psion backport): searchdir/t.dir now flip on
 *   crossing the mirrored edge (edgeismirror in circuit.js, RANDDIRCHANGE
 *   comments), not on entry to a dirchange circuit; works when the next
 *   object is a junction too.
 * License: MIT (c) tomvand
 * ========================================================================== */

function setroute(route) {
  // Verwerk info
  let i, num, pos;
  let tmp, tmp2, tmpobj;
  let obj = null, c = null, jn = null, pair = null, s = null, slip = null;
  const arg = new Array(5).fill("");       // arg$(4,255), 1-based
  let start = "", dwangStr = "", end = "", mode = "";
  // Zoek route
  let expanding;
  let tegenseinen = null;
  let endsig = null, searchdir = 0;
  let numsig, isig;
  let dwang;
  let routelist = null, dir = null;

  // Lees routeinformatie
  let txt = route;
  i = 1;
  while (i <= 4) {
    pos = LOC(txt, " ");
    if (pos === 0) {
      pos = LEN(txt) + 1;
    }
    arg[i] = LEFT$(txt, pos - 1);
    if (pos > LEN(txt)) {
      i += 1;
      break;
    }
    txt = RIGHT$(txt, LEN(txt) - pos);
    i += 1;
  }

  // Verwerk info
  start = UPPER$(arg[1]);
  if (i === 5) {
    end = UPPER$(arg[2]);
    dwangStr = UPPER$(arg[3]);
    mode = UPPER$(arg[4]);
  } else if (i === 4) {
    if (LOC(MODE_STRING, arg[3]) !== 0) {
      end = UPPER$(arg[2]);
      mode = UPPER$(LEFT$(arg[3], 1));
      dwangStr = "";
    } else {
      end = UPPER$(arg[2]);
      dwangStr = UPPER$(arg[3]);
      mode = "N";
    }
  } else {
    end = UPPER$(arg[2]);
    dwangStr = "";
    mode = "N";
  }

  if (mode === "C") {
    // Cancel route
    cancelroute(start, end);
    return;
  } else if (mode === "A") {
    // Automatic route on
    setautoroute(start, end);
    return;
  } else if (mode === "N") {
    // N - with or without the typed token, always identical (tomvand
    // 2026-11-20): reset automatic working on the corridor first, then
    // fall through to the manual route search below.
    resetautoroute(start, end);
  }

  // Zoek mogelijke route
  // Zoek mogelijke 1e tegenseinen
  tegenseinen = createlist();
  num = signallist.length;
  i = 0;
  while (i < num) {
    s = signallist[i];
    if (s.route === end) {
      if (s.route_unprotected === 0 || (s.route_unprotected === 1 && mode === "R")) {
        tegenseinen = addptrlist(tegenseinen, s);
      }
    }
    i = i + 1;
  }
  if (tegenseinen.length === 0) {
    printmessage("Track " + end + " not found!");
    return SIMERR_NOTAVAILABLE;
  }

  // Voor elk tegensein...
  isig = 0;
  numsig = tegenseinen.length;
  while (isig < numsig) {
    endsig = tegenseinen[isig];

    // Stel opties in
    expanding = 1;
    if (dwangStr === "") {
      dwang = -1;
    } else {
      // ONERR invaliddwang::
      oplOnerr = () => {};
      try {
        dwang = VAL(dwangStr);
        oplOnerr = null;                     // ONERR OFF
      } catch (e) {
        if (!onerrCatch(e)) throw e;
        // invaliddwang::
        printmessage("#" + dwangStr + " is not a valid route number!");
        return SIMERR_NOTAVAILABLE;
      }
    }

    routelist = createlist();
    dir = createlist();
    routelist = addptrlist(routelist, endsig.link);
    dir = addintlist(dir, DIR_NONE);         // was ptr...
    obj = endsig.link;
    searchdir = endsig.dir;
    searchdir = oppositedir(searchdir);      // TESTJE! Lijkt te werken! (routeserver.opp:134)

    // Zoek een route naar start
    while (routelist.length > 0) {
      if (expanding === 1) {
        // Zoek volgend object
        if (obj.type === TYPE_JUNCTION) {
          jn = obj;

          tmp = dir[dir.length - 1];

          // Controleer pair
          pair = jn.pair;
          tmp2 = 0;
          num = routelist.length;
          i = 0;
          while (i < num && pair !== null) {
            tmpobj = routelist[i];
            if (tmpobj === pair) {
              tmp2 = 1;                       // Pair zit in route
              break;
            }
            i += 1;
          }
          // DIVERGENCE: parenthesized (routeserver.opp:162, see header)
          if (tmp2 === 1 && ((dir[i] !== tmp && pair.pair_asym === 0) ||
              (dir[i] === tmp && pair.pair_asym === 1))) {
            obj = null;
            routelist = addptrlist(routelist, null);
            dir = addintlist(dir, DIR_NONE);
            expanding = 0;
            continue;
          }

          // Controleer singleslip
          slip = jn.slip;
          tmp2 = 0;
          num = routelist.length;
          i = 0;
          while (i < num && slip !== null) {
            tmpobj = routelist[i];
            if (tmpobj === slip) {
              tmp2 = 1;                       // SLIP zit in route
              break;
            }
            i += 1;
          }
          if (tmp2 === 0) {
            // Geen slip, zoek slip_alt
            slip = jn.slip_alt;
            num = routelist.length;
            i = 0;
            while (i < num && slip !== null) {
              tmpobj = routelist[i];
              if (tmpobj === slip) {
                tmp2 = 2;                     // SLIP_ALT zit in route
                break;
              }
              i += 1;
            }
          }
          if ((tmp2 === 1 && tmp === JN_DIR_ALT && dir[i] === JN_DIR_NOR) ||
              (tmp2 === 2 && tmp === JN_DIR_NOR && dir[i] === JN_DIR_ALT)) {
            obj = null;
            routelist = addptrlist(routelist, null);
            dir = addintlist(dir, DIR_NONE);
            expanding = 0;
            continue;
          }

          if (jn.basedir === searchdir) {
            tmp = JN_DIR_BASE;
          }

          obj = jn.connect[tmp];
        } else if (obj.type === TYPE_CIRCUIT) {
          c = obj;
          obj = c.connect[searchdir];
        }
        // RANDDIRCHANGE: draai searchdir als de net gestapte rand de
        // gespiegelde rand is - voor elk volgend objecttype, niet alleen
        // circuits (spiegelrand kan op een wissel liggen). Zie edgeismirror.
        tmp = routelist.length - 1;
        if (tmp >= 0) {
          tmpobj = routelist[tmp];
          if (obj !== null && edgeismirror(tmpobj, obj)) {
            searchdir = oppositedir(searchdir);
          }
        }
        routelist = addptrlist(routelist, obj);
        dir = addintlist(dir, DIR_NONE);
        // Evalueer gevonden object
        if (obj === null) {
          expanding = 0;
        } else if (obj.type === TYPE_JUNCTION) {
          jn = obj;
          tmp = dir.length - 1;
          if (jn.basedir === searchdir) {
            dir[tmp] = DIR_NONE;
            // Bepaal richting
            tmp2 = routelist.length - 2;
            tmpobj = routelist[tmp2];
            if (tmpobj === jn.connect[JN_DIR_NOR]) {
              dir[tmp] = JN_DIR_NOR;
            } else if (tmpobj === jn.connect[JN_DIR_ALT]) {
              dir[tmp] = JN_DIR_ALT;
            }
          } else {
            dir[tmp] = JN_DIR_NOR;
          }
        } else if (obj.type === TYPE_CIRCUIT) {
          c = obj;
          // RANDDIRCHANGE: de draai gebeurt al bij het stappen
          // (edgeismirror hierboven), niet meer bij het evalueren
          tmp = oppositedir(searchdir);
          if (c.signal[tmp] !== null) {
            s = c.signal[tmp];
            if (!(s.route_through === 1 && mode === "N")) {
              expanding = 0;
            }
            if (s.route === start) {
              // Als dwang <= 0, kijk of beschikbaar. Als groter, verminder
              // dwang en skip route.
              if (dwang > 0) {
                dwang -= 1;
                expanding = 0;
                continue;
              }
              // Kijk of route beschikbaar
              if (isrouteavailable(routelist, dir, searchdir, mode) !== ERR_OK) {
                if (dwang === 0) {
                  break;
                } else {
                  expanding = 0;
                  continue;
                }
              }
              activateroute(routelist, dir, searchdir, mode);
              isig = numsig;                  // FIX om tweede while te 'breaken'...
              break;
            }
          }
        }
      } else {
        // Verlaat huidig object
        tmp = routelist.length - 1;
        // RANDDIRCHANGE: vorig route-object bepaalt of de draai bij het
        // betreden ongedaan gemaakt moet worden - dezelfde rand als bij het
        // toevoegen. Vooruit voor het verwijderen.
        tmpobj = tmp > 0 ? routelist[tmp - 1] : null;
        routelist = removeptrfromlist(routelist, tmp);
        dir = removeintfromlist(dir, tmp);
        if (obj === null) {
          // ignore
        } else if (edgeismirror(tmpobj, obj)) {
          searchdir = oppositedir(searchdir);
        } else if (obj.type === TYPE_JUNCTION) {
          jn = obj;
        }
        // Evalueer vorig object
        tmp = routelist.length - 1;
        if (tmp > -1) {
          obj = routelist[tmp];
          if (obj !== null && obj.type === TYPE_JUNCTION) {
            jn = obj;
            if (jn.basedir !== searchdir && dir[tmp] === JN_DIR_NOR) {
              expanding = 1;
              dir[tmp] = JN_DIR_ALT;
            }
          }
        }
      } // Wel/niet expanding
    }

    isig = isig + 1;
  }

  return ERR_OK;
}

function isrouteavailable(route, dir, searchdir, mode) {
  // Return ERR_OK if the given route is available or a different
  // error if it is not.
  // Note that route and searchdir starts from the ending signal!
  let result = ERR_OK;
  let walkdir, tgtdir;
  let obj = null, s = null, c = null, jn = null;
  let i;

  // initial setup
  walkdir = oppositedir(searchdir);
  i = route.length - 1;
  c = route[i];
  s = c.signal[walkdir];
  if (s.state === SIG_STATE_ACTIVE) {
    return SIMERR_ALREADYACTIVE;
  }

  i -= 1;
  while (i >= 0 && result === ERR_OK) {
    obj = route[i];
    // RANDDIRCHANGE: draai bij het oversteken van de rand van het vorige
    // route-object (gelijk welk type - de spiegelrand kan op een wissel
    // liggen). Zie edgeismirror.
    if (edgeismirror(route[i + 1], obj)) {
      walkdir = oppositedir(walkdir);
    }
    if (obj.type === TYPE_CIRCUIT) {
      c = obj;
      if (canlockcircuitbysignal(c, walkdir, s) === CANLOCK_NO ||
          (canlockcircuitbysignal(c, walkdir, s) === CANLOCK_SHUNT && mode !== "R")) {
        result = SIMERR_CIRCUITLOCKED;
      }
      if (c.signal[walkdir] !== null) {
        s = c.signal[walkdir];
      }
    } else if (obj.type === TYPE_JUNCTION) {
      jn = obj;
      tgtdir = dir[i];
      if (cansetjunctiondir(jn, tgtdir) === 0) {
        result = SIMERR_JUNCTIONDIRLOCKED;
      }
      if (canlockcircuitbysignal(jn, walkdir, s) === CANLOCK_NO ||
          (canlockcircuitbysignal(jn, walkdir, s) === CANLOCK_SHUNT && mode !== "R")) {
        result = SIMERR_CIRCUITLOCKED;
      }
    }

    i -= 1;
  }

  return result;
}

function activateroute(route, dir, searchdir, mode) {
  // Note that route and searchdir starts from the ending signal!
  let walkdir, tgtdir;
  let obj = null, s = null, c = null, jn = null;
  let tmpsig = null;
  let i;

  // initial setup
  walkdir = oppositedir(searchdir);
  i = route.length - 1;
  c = route[i];
  s = c.signal[walkdir];

  s.state = SIG_STATE_ACTIVE;
  s.locklist = createlist();
  if (mode === "R") {
    s.mode = SIG_MODE_SHUNT;
  } else {
    s.mode = SIG_MODE_NOR;
  }

  i -= 1;
  while (i >= 0) {
    obj = route[i];
    // RANDDIRCHANGE: draai bij het oversteken van de rand van het vorige
    // route-object (gelijk welk type). Zie edgeismirror.
    if (edgeismirror(route[i + 1], obj)) {
      walkdir = oppositedir(walkdir);
    }
    if (obj.type === TYPE_CIRCUIT) {
      c = obj;
      lockcircuitbysignal(c, walkdir, s);
      s.locklist = addptrlist(s.locklist, c);
      if (c.signal[walkdir] !== null && i > 0) {
        updatesignal(s);
        tmpsig = c.signal[walkdir];
        if (tmpsig.type === SIG_TYPE_MAN) {
          s = tmpsig;
          s.state = SIG_STATE_ACTIVE;
          s.locklist = createlist();
          if (mode === "R") {
            s.mode = SIG_MODE_SHUNT;
          } else {
            s.mode = SIG_MODE_NOR;
          }
        }
      }
    } else if (obj.type === TYPE_JUNCTION) {
      jn = obj;
      tgtdir = dir[i];
      setjunctiondir(jn, tgtdir);
      lockcircuitbysignal(jn, walkdir, s);
      s.locklist = addptrlist(s.locklist, jn);
    }

    i -= 1;
  }
  updatesignal(s);
}

function cancelroute(start, end) {
  let i, num;
  let obj = null, c = null, jn = null, s = null;
  let tmp = 0, tmpsig = null;
  let startsignallist = null;
  let searchdir = 0, result;

  // Zoek startseinen
  startsignallist = createlist();
  num = signallist.length;
  i = 0;
  while (i < num) {
    s = signallist[i];
    if (s.route === start) {
      startsignallist = addptrlist(startsignallist, s);
    }
    i += 1;
  }
  if (startsignallist.length === 0) {
    printmessage("Track " + start + " not found!");
    return SIMERR_NOTAVAILABLE;
  }

  // For each start signal
  num = startsignallist.length;
  i = 0;
  while (i < num) {
    // Check signal
    s = startsignallist[i];
    i += 1;
    if (s.state !== SIG_STATE_ACTIVE) {
      continue;
    }
    // Check route from signal
    c = s.link;
    searchdir = s.dir;
    tmpobj = c;
    obj = getnextcircuit(c, searchdir, null);
    result = ERR_OK;
    while (true) {
      if (obj === null) {
        result = SIMERR_NOTAVAILABLE;
        break;
      }
      // RANDDIRCHANGE: draai bij het oversteken van de rand vanaf het
      // vorige object (zie edgeismirror), vóór de controles hieronder
      if (edgeismirror(tmpobj, obj)) {
        searchdir = oppositedir(searchdir);
      }
      if (obj.type === TYPE_CIRCUIT) {
        c = obj;
        if (c.lockedbysignal !== s) {
          // IF NOT(c@->state%=STATE_RESERVED OR c@->lockedbysignal@=s@)
          //   //niet veilig!
          result = SIMERR_NOTAVAILABLE;
          break;
        }
        // tmp%=oppositedir:(searchdir%)
        tmp = searchdir;                      // FIX? (routeserver.opp:599, as-is)
        if (c.signal[tmp] !== null) {
          tmpsig = c.signal[tmp];
          if (tmpsig.route === end) {
            result = ERR_OK;
            break;
          } else if (tmpsig.route_through !== 1) {
            result = SIMERR_NOTAVAILABLE;
            break;
          }
        }
        if (c.signal[searchdir] !== null) {
          tmpsig = c.signal[searchdir];
          if (tmpsig.type === SIG_TYPE_MAN) { // Beter zo?
            s = c.signal[searchdir];
          }
        }
      } else if (obj.type === TYPE_JUNCTION) {
        jn = obj;
        if (jn.lockedbysignal !== s) {
          result = SIMERR_NOTAVAILABLE;
          break;
        }
      }
      tmpobj = obj;
      obj = getnextcircuit(obj, searchdir, null);
    }
    if (result !== ERR_OK) {
      continue;
    }
    // Intermediates no longer refuse the cancel (tomvand decision
    // 2026-11-18, superseding 2026-11-16): walk2 below reinstates the
    // timer-aware block of routeserver.opp:681-694.
    // De gevraagde route is gevonden en is actief
    // Cancel de route
    s = startsignallist[i - 1];               // Let op de -1! zie begin loop
    c = s.link;
    // Kijk of de timer gestart moet worden
    if (s.aspect !== SIG_ASPECT_RED && c.state !== STATE_FREE) {
      result = 1;
      s.state = SIG_STATE_CANCEL;
      if (s.mode === SIG_MODE_SHUNT) {
        s.canceltimer = TIME_SIG_CANCEL_SHUNT;
      } else {
        s.canceltimer = TIME_SIG_CANCEL;
      }
      s.mode = SIG_MODE_NOR;
    } else {
      result = 0;
      signalreleaselocks(s);
      s.state = SIG_STATE_OFF;
      s.mode = SIG_MODE_NOR;            // F1 (2026-12-14): source :645-649
                                        // leaves mode AUTO; see header
    }
    updatesignal(s);
    // Zoek en cancel alle seinen in route
    searchdir = s.dir;
    tmpobj = c;
    obj = c.connect[searchdir];
    while (true) {
      if (obj === null) {
        break;
      }
      // RANDDIRCHANGE: draai bij het oversteken van de rand vanaf het
      // vorige object (zie edgeismirror), vóór de afhandeling hieronder
      if (edgeismirror(tmpobj, obj)) {
        searchdir = oppositedir(searchdir);
      }
      if (obj.type === TYPE_CIRCUIT) {
        c = obj;
        // Kijk of dit het laatste circuit is
        tmp = oppositedir(searchdir);         // routeserver.opp:669 (as-is)
        if (c.signal[tmp] !== null) {
          tmpsig = c.signal[tmp];
          if (tmpsig.route === end) {
            // Tegensein gevonden! Stop met zoeken
            break;
          }
        }
        // Kijk of er een sein in dit circuit zit
        // Reinstated per tomvand decision 2026-11-18 (routeserver.opp:681-694,
        // commented out upstream): when the start signal took the cancel
        // timer (result=1), intermediates follow it - SIG_STATE_CANCEL +
        // timer + mode NOR, locks held until expiry - instead of being
        // released OFF with their old mode.
        if (c.signal[searchdir] !== null) {
          s = c.signal[searchdir];
          if (result === 1) {
            s.state = SIG_STATE_CANCEL;
            if (s.mode === SIG_MODE_SHUNT) {
              s.canceltimer = TIME_SIG_CANCEL_SHUNT;
            } else {
              s.canceltimer = TIME_SIG_CANCEL;
            }
            s.mode = SIG_MODE_NOR;
            updatesignal(s);
          } else {
            signalreleaselocks(s);
            s.state = SIG_STATE_OFF;
            s.mode = SIG_MODE_NOR;      // F1 (2026-12-14): source :690-694
                                        // leaves mode AUTO; see header
            updatesignal(s);
          }
        }
      }
      tmpobj = obj;
      obj = getnextcircuit(obj, searchdir, null);
    } // Cancel route
    break;                                    // Route is gecanceld
  } // Try each start signal
}

// findautoroutecorridor: walk1 of the automatic-route corridor
// (routeserver.opp:717-815), shared by setautoroute (A) and
// resetautoroute (N). From a manual start signal carrying route=start
// with route_auto=1, follow the topology to an end signal carrying
// route=end, checking lockability along the way; collects the start
// signal and every intermediate manual signal - the same list walk2/the
// final loop build in the source. Returns {index, signals} with the
// start-signal index, or null when no lockable corridor exists.
function findautoroutecorridor(start, end) {
  let num, i, s = null;
  let obj = null, c = null, jn = null, dir = 0;
  let result = 0;                             // OPL LOCAL zero-fill
  let signals = null, tmpsig = null;

  // Zoek startsein
  num = signallist.length;
  i = 0;
  while (i < num) {
    s = signallist[i];
    // Alleen handmatige seinen
    if (s.type !== SIG_TYPE_MAN) {
      i += 1;
      continue;
    }
    // Handmatig sein gevonden
    if (!(s.route === start && s.route_auto === 1)) {
      i += 1;
      continue;
    }
    // Kijk of opgegeven route mogelijk is
    signals = createlist();
    signals = addptrlist(signals, s);
    dir = s.dir;
    obj = s.link;
    while (true) {
      // Find next object
      if (obj === null) {
        result = 0;
        break;
      }
      // RANDDIRCHANGE: onthoud waarvandaan gestapt wordt
      const steppedFrom = obj;
      if (obj.type === TYPE_JUNCTION) {
        jn = obj;
        if (jn.basedir === dir) {
          obj = jn.connect[JN_DIR_BASE];
        } else {
          obj = jn.connect[JN_DIR_NOR];
        }
      } else {
        c = obj;
        obj = c.connect[dir];
      }
      // RANDDIRCHANGE: draai bij het oversteken van de rand naar het
      // volgende object (zie edgeismirror), vóór het examineren
      if (obj !== null && edgeismirror(steppedFrom, obj)) {
        dir = oppositedir(dir);
      }

      // Examine next object (word@0 = neither type)
      if (obj !== null && obj.type === TYPE_CIRCUIT) {
        c = obj;
        // Kan reserveren
        if (canlockcircuitbysignal(c, dir, s) !== CANLOCK_YES) {
          result = 0;
          break;
        }
        // Sein is eindsein of doorkoppelbaar
        if (c.signal[dir] !== null) {
          tmpsig = c.signal[dir];
          if (tmpsig.route === end) {
            result = 1;
            break;
          } else if (tmpsig.route_through === 0) {
            result = 0;
            break;
          }
          if (tmpsig.type === SIG_TYPE_MAN) {
            // DIVERGENCE (design decision 2026-11-16, tomvand): the
            // "Ambiguous set/reset" guard (routeserver.opp:790-796) is
            // removed - A always applies its intent (all AUTO), N always
            // resets (all NOR), so a mixed corridor self-heals.
            s = tmpsig;
            signals = addptrlist(signals, s);
          }
        }
      } else if (obj !== null && obj.type === TYPE_JUNCTION) {
        jn = obj;
        // Kan reserveren
        if (canlockcircuitbysignal(obj, dir, s) !== CANLOCK_YES) {
          result = 0;
          break;
        }
      }
    }
    if (result === 1) {
      return { index: i, signals: signals };
    }

    i += 1;
  }

  return null;
}

// A (tomvand decision 2026-11-20): explicit set-mode instead of the
// source's toggle on the start signal's current mode (routeserver.opp:735
// computes deactivate% from s@->mode/state). Walk1 finds the corridor,
// walk2 locks it, then the final loop (:892-894) makes every involved
// signal AUTO+ACTIVE unconditionally - "never downgrade" concerns the
// mode only, which is also what makes the cancel -> re-enable flow work
// again (an already-AUTO but OFF start signal gets its route back).
// Report string kept (:904), also when the corridor is fully AUTO.
function setautoroute(start, end) {
  let num, i, s = null;
  let obj = null, c = null, jn = null, dir = 0;
  let signals = null, tmpsig = null;

  const found = findautoroutecorridor(start, end);
  if (found === null) {
    printmessage("Automatic route not available");
    return;
  }
  signals = found.signals;

  // Set automatic route
  // Stap door alle objs, reserveer als dat nog niet is gedaan,
  // zet alle seinen op automatisch
  s = signallist[found.index];
  dir = s.dir;
  obj = s.link;
  if (s.locklist === null) {
    s.locklist = createlist();
  }
  while (true) {
    // Find next object (obj non-null: walk1 succeeded over this path)
    // RANDDIRCHANGE: onthoud waarvandaan gestapt wordt
    const steppedFrom = obj;
    if (obj.type === TYPE_JUNCTION) {
      jn = obj;
      if (jn.basedir === dir) {
        obj = jn.connect[JN_DIR_BASE];
      } else {
        obj = jn.connect[JN_DIR_NOR];
      }
    } else {
      c = obj;
      obj = c.connect[dir];
    }
    // RANDDIRCHANGE: draai bij het oversteken van de rand naar het
    // volgende object (zie edgeismirror), vóór het examineren
    if (obj !== null && edgeismirror(steppedFrom, obj)) {
      dir = oppositedir(dir);
    }

    // Examine next object (word@0 = neither type)
    if (obj !== null && obj.type === TYPE_CIRCUIT) {
      c = obj;
      if (c.lockedbysignal !== s) {
        lockcircuitbysignal(c, dir, s);
        s.locklist = addptrlist(s.locklist, c);
      }
      // Sein is eindsein of doorkoppelbaar
      if (c.signal[dir] !== null) {
        tmpsig = c.signal[dir];
        if (tmpsig.route === end) {
          break;
        }
        if (tmpsig.type === SIG_TYPE_MAN) {
          s = tmpsig;
          if (s.locklist === null) {
            s.locklist = createlist();
          }
        }
      }
    } else if (obj !== null && obj.type === TYPE_JUNCTION) {
      jn = obj;
      if (jn.lockedbysignal !== s) {
        setjunctiondir(jn, JN_DIR_NOR);
        lockcircuitbysignal(jn, dir, s);
        s.locklist = addptrlist(s.locklist, jn);
      }
    }
  }

  num = signals.length;
  i = 0;
  while (i < num) {
    s = signals[i];
    // routeserver.opp:892-894 applied unconditionally: every involved
    // signal becomes AUTO+ACTIVE (mode never downgraded by construction)
    s.state = SIG_STATE_ACTIVE;
    s.mode = SIG_MODE_AUTO;
    updatesignal(s);
    i += 1;
  }

  printmessage("Automatic working enabled!");
}

// N (tomvand decision 2026-11-20): reset automatic working on the
// corridor - walk1 only, no locking (the subsequent manual route search,
// or the already-active route, owns that). Silent when no corridor
// exists; the report (:906) fires only when a mode actually changed.
// States are untouched (routeserver.opp:896-898 only returns modes to
// NOR), so an active automatic route stays set and is taken over by the
// manual search that follows in setroute.
function resetautoroute(start, end) {
  let num, i, s = null;
  let changed = 0;                            // >=1 signal was AUTO

  const found = findautoroutecorridor(start, end);
  if (found === null) {
    return;
  }

  num = found.signals.length;
  i = 0;
  while (i < num) {
    s = found.signals[i];
    if (s.mode === SIG_MODE_AUTO) {
      s.mode = SIG_MODE_NOR;
      changed = 1;
    }
    updatesignal(s);
    i += 1;
  }

  if (changed) {
    printmessage("Automatic working disabled!");
  }
}
