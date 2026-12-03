/* ============================================================================
 * TRDLsim webport - js/runtime/fs.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * Virtual filesystem over the embedded panel data (js/generated/panelfs.js:
 * EMBEDDED_FS with REAL-CASE keys, EMBEDDED_DIRS with every directory of
 * PANEL/ - the explicit dir list matters: DenHaagOud/Timetable/Empty and
 * Tombroek/Timetable/Empty contain no files at all but are still listed by
 * the game's DIR$ call), FS_ROOT = "programmas\trdlsim" (the part of every
 * game path after the drive letter).
 *
 * Semantics pinned from OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied (core/src/opl.lua IOOPEN/IOREAD/IOCLOSE/
 *   EXIST, runtime.lua Runtime:dir/ls, defaultiohandler.lua fsop,
 *   init.lua oplpath):
 *
 *   - Paths are case-insensitive with `\` separators; drive letters are
 *     stripped, then FS_ROOT (case-insensitive), leaving a key relative to
 *     the game root ("D:\programmas\TRDLsim\PANEL\X.pnl" -> "PANEL\X.pnl").
  *     TRDLsim only ever passes absolute paths (PanelDir comes from the
  *     dCHOICE panel picker's writeback, ttDir$ from DIR$ - the original
  *     derived PanelDir$ from dFILE); a path outside the root simply
  *     misses (-33).
 *
 *   - Virtual drive parents: the embedded FS starts at FS_ROOT, so the two
 *     directories above it - the drive root `D:\` and `D:\programmas` - have
 *     no keys of their own. They are synthesized on demand: listing either
 *     yields exactly the one real child that leads down toward FS_ROOT
 *     ("programmas", then "TRDLsim", the game's own spelling from
 *     D:\programmas\TRDLsim\TRDLsim.opo), and EXIST/fsIsDir treat both as
  *     directories. This is what keeps the drive parents walkable from
  *     D:\ down into PANEL\ (the original's dFILE browse used them; the
  *     port's panel picker lists PANEL\ flat, but DIR$/EXIST still resolve
  *     them the same way).
 *
 *   - IOOPEN(setHandle, path, mode): mode & 0xF is the open mode (0 =
 *     KIoOpenModeOpen - the only one the game uses), 0x0020 = KIoOpenFormatText,
 *     0x0400 = KIoOpenAccessShare (game sites: $0000|$0020|$0400 and
 *     $0020|$0400). Missing file -> KErrNotExists (-33) with the handle var
 *     set to -1 (OpoLua sets -1 "just in case"). Create/replace/append/
 *     unique are not implemented: TRDLsim contains no IOWRITE at all, so
 *     those would be dead code - they return KErrNotSupported (-4).
 *
 *   - IOREAD(h, setData, maxLen): stack order of OpoLua IoRead - returns the
 *     error, else the byte count; the line is delivered through setData and
 *     the buffer is untouched on error/EOF (an OPL error path sees the old
 *     txt$ contents). Text mode reads up to the next `\r?\n`, terminator
 *     excluded, and advances past it; a line longer than maxLen writes the
 *     truncated line AND returns KErrRecord (-43) (OpoLua's "valid but
 *     truncated" double result). At the end of the file -> KErrEof (-36),
 *     no write.
 *     DIVERGENCE (deliberate): OpoLua returns "" for a final line without a
 *     terminator, silently DISCARDING it; this port returns those tail
 *     bytes as a line instead. The game's .pnl/.sub/.ttb files end
 *     unterminated (verified in the repo: stock.ttb, index.ttb, init.ttb),
 *     so OpoLua would drop every file's last record ("INCLUDE Laa", final
 *     "E 33,4,1", trailing TRAIN/END block ...). The next read after the
 *     tail is KErrEof either way, which is what the game checks.
 *
 *   - DIR$(pattern): OpoLua Runtime:dir. A non-empty pattern splits at the
 *     last separator into dir (used AS PASSED, trailing `\` kept) + glob
 *     filter; lists the dir's direct children - files AND directories
 *     (OpoLua runs `ls -1`); child names are REAL case, entries are
 *     dirAsPassed + realCaseChild (the game strips the prefix with
 *     RIGHT$/LEN - length only, so the passed prefix must survive verbatim
 *     while children must keep their real case for the IOOPEN that
 *     follows). Sorted by canon (upper-case, oplpath.canon), filter applied
 *     to child names (`*`/`?` wildcards, case-insensitive). A non-empty
 *     pattern stores the result list and returns its first element;
 *     DIR$("") pops the next one, "" when exhausted (game loop:
 *     PARSER.OPP:30-45). Listing a directory that does not exist raises
 *     KErrNotReady (-62): OpoLua asserts on the failed `ls`, and the game
 *     only lists dirs that exist.
 *
 *   - Handles start at 1 and grow monotonically; IOCLOSE(0) = no-op,
 *     unknown handle -> KErrInvalidArgs (-2).
 *
 *   - EXIST(path): true for files and directories. TRDLsim never calls it
 *     (kept for the dialogs phase / language completeness).
 *
 * Translator contract (Phase 2):
 *   - `ret%=IOOPEN(file%,path$,mode)` ->
 *     `ret = IOOPEN(v => file = v, path, mode)` (OPL params are by-ref; the
 *     closure is the reference; handle set to -1 on failure).
 *   - `ret%=IOREAD(file%,ADDR(txt$)+1,255)` ->
 *     `ret = IOREAD(file%, v => txt = v, 255)` - the ADDR/POKEB length
 *     idiom: JS strings carry their own length, so the trailing
 *     `POKEB ADDR(txt$),ret%` is elided (on error paths txt keeps its old
 *     value, exactly like an untouched OPL buffer).
 *   - `DIR$(p)`, `EXIST(p)` map 1:1; there is no IOWRITE/IOSEEK in the
 *     game sources.
 * License: MIT (c) tomvand
 * ========================================================================== */

// lowercase key -> real-case key (DIR$/display need the real case back)
const fsCase = new Map();
for (const k of Object.keys(EMBEDDED_FS)) fsCase.set(k.toLowerCase(), k);
// lowercase dir path -> real-case dir path ("" = game root)
const fsDirs = new Map();
fsDirs.set("", "");
for (const d of EMBEDDED_DIRS) fsDirs.set(d.toLowerCase(), d);

// `D:\programmas\TRDLsim\PANEL\X.pnl` -> `PANEL\X.pnl` (case preserved).
function fsNormalize(path) {
  let p = String(path).replace(/\//g, "\\").replace(/^[A-Za-z]:/, "");
  p = p.replace(/^[\\]+/, "");                       // past the drive
  const root = FS_ROOT.toLowerCase();
  if (p.toLowerCase().slice(0, root.length) === root) p = p.slice(root.length);
  return p.replace(/^[\\]+/, "");
}

// Drive + leading/trailing separators stripped, lower-case, FS_ROOT KEPT:
// the key form used only for the virtual drive-parent tests above
// (`D:\` -> "", `D:\programmas\` -> "programmas", `D:\programmas\TRDLsim\`
// -> "programmas\trdlsim").
function fsRawKey(path) {
  let p = String(path).replace(/\//g, "\\").replace(/^[A-Za-z]:/, "");
  p = p.replace(/^[\\]+/, "");
  p = p.replace(/[\\]+$/, "");
  return p.toLowerCase();
}

// ----------------------------------------------------------------------------
// Open handles
// ----------------------------------------------------------------------------
const ioHandles = new Map();       // handle -> { data, pos, text }
let ioNextHandle = 1;
let ioDirResults = null;           // pending DIR$ entries (full paths)

function IOOPEN(setHandle, path, mode) {
  const openMode = (mode | 0) & 0xF;
  if (openMode !== 0) {            // create/replace/append/unique: no writes in TRDLsim
    setHandle(-1);
    return KErrNotSupported;
  }
  const real = fsCase.get(fsNormalize(path).toLowerCase());
  if (real === undefined) {
    setHandle(-1);                 // OpoLua: handle var = -1 on failure
    return KErrNotExists;
  }
  const h = ioNextHandle++;
  ioHandles.set(h, { data: EMBEDDED_FS[real], pos: 0, text: ((mode | 0) & 0x0020) !== 0 });
  setHandle(h);
  return KErrNone;
}

function IOREAD(h, setData, maxLen) {
  const f = ioHandles.get(h);
  if (!f) return KErrInvalidArgs;
  if (f.pos >= f.data.length) return KErrEof;
  if (!f.text) {                                  // binary: raw chunk
    const data = f.data.slice(f.pos, f.pos + maxLen);
    f.pos += data.length;
    setData(data);
    return data.length;
  }
  const nl = f.data.indexOf("\n", f.pos);
  if (nl >= 0) {                                  // line terminated
    const end = (nl > f.pos && f.data.charCodeAt(nl - 1) === 13) ? nl - 1 : nl;
    const line = f.data.slice(f.pos, end);        // \r?\n excluded
    f.pos = nl + 1;
    if (line.length > maxLen) { setData(line.slice(0, maxLen)); return KErrRecord; }
    setData(line);
    return line.length;
  }
  // unterminated tail: return it as the final line (see header DIVERGENCE)
  const tail = f.data.slice(f.pos);
  f.pos = f.data.length;
  if (tail.length > maxLen) { setData(tail.slice(0, maxLen)); return KErrRecord; }
  setData(tail);
  return tail.length;
}

function IOCLOSE(h) {
  if (h === 0) return KErrNone;                    // Opl IOCLOSE(0) = no-op
  if (ioHandles.delete(h)) return KErrNone;
  return KErrInvalidArgs;
}

function EXIST(path) {
  const raw = fsRawKey(path);
  if (raw === "" || raw === "programmas") return true;   // synthesized parents
  const key = fsNormalize(path).toLowerCase();
  if (fsCase.has(key)) return true;
  return fsDirs.has(key.replace(/[\\]+$/, ""));    // dirs too (POSIX io.open)
}

// True for directories (including the synthesized drive parents), false for
// files and missing paths (OpoLua Runtime:isdir). Lets dlgCollectFiles (the
// panel picker, standing in for the original's dFILE folder item) split an
// lsDir listing into dirs (recurse) and files (selectable).
function fsIsDir(path) {
  const raw = fsRawKey(path);
  if (raw === "" || raw === "programmas") return true;
  const key = fsNormalize(path).toLowerCase();
  if (fsCase.has(key)) return false;               // file hit
  return fsDirs.has(key.replace(/[\\]+$/, ""));
}

// ----------------------------------------------------------------------------
// DIR$
// ----------------------------------------------------------------------------
// glob (`*`/`?`) -> anchored, case-insensitive regex (OpoLua globToMatch:
// escapes . + % ^ $ ( ) [ ] - then uppercases both sides).
function fsGlobToRegExp(glob) {
  let src = "";
  for (const ch of glob) {
    if (ch === "*") src += ".*";
    else if (ch === "?") src += ".";
    else src += /[.+^${}()|[\]\\-]/.test(ch) ? "\\" + ch : ch;
  }
  return new RegExp("^" + src + "$", "i");
}

// Direct children of dirPart (kept as passed, trailing `\` included in the
// entries). Raises KErrNotReady for a directory the embedded FS does not
// contain (OpoLua's ls would fail there).
function fsLs(dirPart) {
  const raw = fsRawKey(dirPart);
  // synthesized parents of FS_ROOT: one real child leads back down
  if (raw === "") return [dirPart + "programmas"];
  if (raw === "programmas") return [dirPart + "TRDLsim"];
  const key = fsNormalize(dirPart);
  const lowerPrefix = key.toLowerCase();
  const bare = lowerPrefix.replace(/[\\]+$/, "");   // dir existence uses no trailing sep
  if (!fsDirs.has(bare)) throw new OplError(KErrNotReady);
  const dirNames = new Set(), fileNames = new Set();
  for (const real of fsDirs.values()) {             // real-case values; "" = root
    if (!real) continue;
    if (real.toLowerCase().slice(0, lowerPrefix.length) !== lowerPrefix) continue;
    const rest = real.slice(lowerPrefix.length);    // real case (ASCII: same length)
    if (rest) dirNames.add(rest.split("\\")[0]);
  }
  for (const real of fsCase.values()) {             // real-case file paths
    if (real.toLowerCase().slice(0, lowerPrefix.length) !== lowerPrefix) continue;
    const rest = real.slice(lowerPrefix.length);
    if (rest && rest.indexOf("\\") < 0) fileNames.add(rest);   // direct file child
  }
  const names = [...dirNames, ...fileNames];
  // oplpath.canon order: upper-case string compare (prefix is shared)
  names.sort((a, b) => {
    const A = a.toUpperCase(), B = b.toUpperCase();
    return A < B ? -1 : A > B ? 1 : 0;
  });
  return names.map(n => dirPart + n);               // entry = prefix as passed + real child
}

// Direct children as full paths (canon order) for the dialogs engine -
// OpoLua Runtime:ls, which RETURNS nil for a missing directory instead of
// raising (DIR$ keeps raising KErrNotReady via fsLs above; other errors
// such as a genuine JS failure still propagate).
function lsDir(path) {
  let p = String(path).replace(/\//g, "\\");
  if (!/[\\]$/.test(p)) p += "\\";
  try {
    return fsLs(p);
  } catch (e) {
    if (e instanceof OplError) return null;
    throw e;
  }
}

function DIR$(path) {
  if (path === "") {                                // pop from the current listing
    if (ioDirResults && ioDirResults.length) return ioDirResults.shift();
    return "";
  }
  const p = String(path).replace(/\//g, "\\");
  const sep = p.lastIndexOf("\\");
  const dirPart = sep >= 0 ? p.slice(0, sep + 1) : "";
  const filter = sep >= 0 ? p.slice(sep + 1) : p;
  let entries = fsLs(dirPart);
  if (filter !== "") {
    const re = fsGlobToRegExp(filter);
    entries = entries.filter(e => {
      const child = e.slice(dirPart.length);        // basename (no sep inside)
      return re.test(child);
    });
  }
  ioDirResults = entries;
  return DIR$("");                                  // return the first element
}
