/* ============================================================================
 * TRDLsim webport - js/failure.js
 *
 * Translation of failure.opp / failure.oph (random circuit failures).
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 * Sources: failure.opp, failure.oph (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - real->int
 *   assignment truncates towards zero (ops.lua FloatToInt -> fns.lua
 *   roundTowardsZero); lists are JS arrays, so PEEKW(list) is .length,
 *   PEEKL/PEEKF at 2+size*i is [i] and POKEF is an element write.
 * STRUCT failure -> class failure (ALLOC(SIZEOF) zero-fill -> constructor).
 * Latent bug kept faithful on purpose (bugfix pass item, failure.opp:44):
 *   i%=RND*(num%+num2%)-1 truncates to -1 when RND is small enough, which
 *   reads before the list in OPL and yields undefined here.
 * License: MIT (c) tomvand
 * ========================================================================== */

class failure {
  constructor() {
    this.chance_circ_fail = 0;
    this.time_circ_fail = 0;
    this.failedcirclist = null;
    this.failedcirctimelist = null;
  }
}

function createfailuredevice() {
  const addr = new failure();
  addr.chance_circ_fail = 0.0005; // Eens in ongv half uur
  addr.time_circ_fail = 30;
  addr.failedcirclist = createlist();
  addr.failedcirctimelist = createlist();
  return addr;
}

function updatefailure(f) {
  let i, num, num2, failtime;
  let c;
  // Kijk of oude failures verdwijnen
  num = f.failedcirclist.length;
  i = 0;
  while (i < num) {
    failtime = f.failedcirctimelist[i];
    failtime = failtime - delta;
    if (failtime < 0) {
      c = f.failedcirclist[i];
      //			printmessage:(NUM$(c,10))
      //			printmessage:(c->name$)
      leavecircuit(c, null);
      f.failedcirclist = removeptrfromlist(f.failedcirclist, i);
      f.failedcirctimelist = removefloatfromlist(f.failedcirctimelist, i);
      i -= 1;
      num -= 1;
      //			printmessage:("Removed failure")
    } else {
      f.failedcirctimelist[i] = failtime;
    }
    i += 1;
  }


  // Maak nieuwe failures
  if (RND() < (f.chance_circ_fail) * delta) {
    // Cicuit failure
    num = circuitlist.length;
    num2 = junctionlist.length;
    i = Math.trunc(RND() * (num + num2) - 1);
    if (i < num) {
      c = circuitlist[i];
      //			printmessage:("DEBUG: Circ fail "+c->name$)
    } else {
      i = i - num;
      c = junctionlist[i];
      //			printmessage:("DEBUG: JCirc fail "+...)
    }
    entercircuit(c, null);
    f.failedcirclist = addptrlist(f.failedcirclist, c);
    failtime = 60 * (RND() + 0.5) * f.time_circ_fail;
    f.failedcirctimelist = addfloatlist(f.failedcirctimelist, failtime);
  }
}
