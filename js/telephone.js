/* ============================================================================
 * TRDLsim webport - js/telephone.js
 *
 * Translation of telephone.oph (struct only; PROCs come with telephone.opp
 * in a later phase). Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Sources: telephone.oph (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * STRUCT s_telephone -> class s_telephone. The global instance keeps the
 * OPL name telephone@ -> `telephone`; PROC telephone (telephone.opp) will
 * need a distinct JS name when ported (same clash pattern as console@).
 * License: MIT (c) tomvand
 * ========================================================================== */

class s_telephone {
  constructor() {
    this.callerlist = [];      // ptrlijst met adres oproepende trein
    this.functionlist = [];    // strlijst met naam functie voor oproep
  }
}
