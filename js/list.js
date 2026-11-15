/* ============================================================================
 * TRDLsim webport - js/list.js
 *
 * Translation of LIST.OPP (dynamic lists). Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Source: LIST.OPP (tomvand's OPL).
 * Reference for OPL list/memory semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * Lists are JS arrays: PEEKW(list) -> list.length, PEEKL(list+2+4*i) ->
 * list[i]; index arguments are 0-based item positions (ADJUSTALLOC offsets
 * 2+stride*i). add/insert/remove helpers return the same array reference
 * (OPL REALLOC may move the block; callers assign the result back anyway).
 * License: MIT (c) tomvand
 * ========================================================================== */

function createlist() {
  return [];
}

function addptrlist(list, ptr) {
  list.push(ptr);
  return list;
}

function addintlist(list, word) {
  list.push(word);
  return list;
}

function addfloatlist(list, float) {
  list.push(float);
  return list;
}

function addstringlist(list, string) {
  list.push(string);
  return list;
}

function removeptrfromlist(list, index) {
  list.splice(index, 1);
  return list;
}

function removeintfromlist(list, index) {
  list.splice(index, 1);
  return list;
}

function removefloatfromlist(list, index) {
  list.splice(index, 1);
  return list;
}

function removestringfromlist(list, index) {
  list.splice(index, 1);
  return list;
}

function insertptrlist(list, ptr, index) {
  list.splice(index, 0, ptr);
  return list;
}

function insertintlist(list, int, index) {
  list.splice(index, 0, int);
  return list;
}

function insertfloatlist(list, float, index) {
  list.splice(index, 0, float);
  return list;
}

function insertstringlist(list, string, index) {
  list.splice(index, 0, string);
  return list;
}
