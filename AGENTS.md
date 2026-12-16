# AGENTS.md — TRDLsim web port

Browser (JS) port of tomvand's (GitHub username; do not use a personal name)
Psion OPL railway signalling game TRDLsim. Goal: run the game's OPL source as
literally as possible in a single self-contained `index.html`, then do a
bugfix pass.

## General rules and conversations

- Please keep opencode's todo list up to date while working.

## Build & test

- `python3 build.py` — writes ALL generated files to `dist/`:
  `dist/js/generated/*.js` and `dist/index.html` (all JS concatenated into
  ONE `<script>` block, images as base64 data-URIs, must work from `file://`
  and GitHub Pages, no CDN/bundler). The page skeleton is the hand-editable
  template `assets/index.html` (two load-bearing `@@..@@` markers substituted
  at build; tomvand edits his usage instructions there). `dist/` is the
  publish root; the harness therefore runs against `dist/index.html`
  (`node tmp/spikeharness/run.js dist/index.html tmp/spikeharness/index.png`).
- Headless test harness lives in `tmp/spikeharness/` (`run.js`, `prims.js`)
  INSIDE the repo — root `/tmp` gets wiped between sessions, so scratch state
  (harness + OpoLua clone) goes in the gitignored `tmp/` folder instead
  (`.gitignore`: `tmp/`). Recreate anything missing there; the agent is
  responsible for occasionally cleaning up `tmp/` (it is disposable; the
  OpoLua clone can be re-fetched with
  `git clone --depth 1 https://github.com/inseven/opolua tmp/opolua`).
- No browser, no npm, no package.json: Node 22 stdlib only. Python 3 stdlib
  only (no PIL).
- After any change: rebuild, then run the harness; everything green before
  moving on. New runtime files must be added to `MANIFEST` in `build.py`
  and to `js/smoke.js` if they introduce load-order needs.
- `vibe/` (gitignored, agreed 2026-11-18) holds the shared scratch notes
  between agent and tomvand: `todo.md` (pipeline + current state),
  `discoveries.md` (confirmed behaviour, quirks, route cheat sheet),
  `postponed.md` (deferred cosmetic items). Update them as things are
  learned or decided; they are local-only and never published.

## Fidelity rules

- Port faithfully first (matching OpoLua semantics, which resolved EPOC32
  behaviour), quarantine blocking defects minimally; latent bugs are fixed
  one-by-one afterwards in a separate bugfix pass with regression runs
  (candidates are listed in the session plan: failure.opp:44, TRAIN.OPP,
  routeserver.opp, telephone.opp, trainmgr2.opp, PARSER.OPP, handle leaks...).
- Language: JavaScript, classic scripts, no bundler. OPL identifiers kept
  verbatim and case-insensitive; **suffixes `% & $` dropped** in JS names;
  `g*`/PROC names kept as-is.
- Structs → classes, lists → JS arrays (per-site: `PEEK$(x@->list@+2+256*i)`
  → `x.list[i]`), NULL → null; no flat-memory emulation. `g*` keywords,
  event semantics, string semantics etc. follow OpoLua (see
  `tmp/opolua/core/src/`).
- Dutch comments from the original sources are kept. No `.md` docs beyond
  AGENTS.md — exceptions: the gitignored `vibe/` notes folder (see Build &
  test), which is scratch and not documentation, and `tools/dirchange.md`
  (panel-authoring instructions, explicitly requested by tomvand
  2026-12-16). Design
  decisions go as comments in runtime files. Do not add comments beyond
  documented semantics.
- Fidelity only needs to cover paths the real game can trigger (all real
  `d*` calls, choice popup, file chooser, focus/validation); item types no
  OPL statement in this game can create (`dEDITMULTI`, `dLONG`, `dFLOAT`,
  `dDATE`, `dXINPUT`, `dPOSITION`, menubar `MENU`, `ALERT`) stay
  unported until someone needs them. Note `dCHECKBOX` IS used by the game
  (telephone.opp:286,307) and is therefore in scope. Cosmetic divergences (cursor flash
  timing, BEEP silence) are documented approximations, as with `BUSY`.
- Reference for OPL/EPOC semantics: OpoLua (MIT). Do not copy its source
  into our files — translate behaviour and cite it in the file header.

## License, attribution & traceability (required before publishing)

The site will be made public. Rules agreed with tomvand:

1. **Dependencies must be permissive.** Audit result (2026-11-12):
   - OpoLua `core/` (semantics we translate): **MIT** ✓
     https://github.com/inseven/opolua/blob/main/LICENSE
   - OpoLua `resources/` (fonts + border PNGs, now in `assets/external/`):
     **NOT covered by OpoLua's MIT** — its LICENSE says
     "Original assets and resources ... remain copyright their creators".
     These are extracted EPOC system assets (Psion/Symbian copyright).
     **Resolved 2026-11-25 (asked tomvand): provisional decision (b)
     confirmed** — ship with a `LICENSE` declaring extracted-EPOC provenance
     (gray redistribution status). Alternatives rejected: (a) replace with
     metric-compatible free fonts — needs a rasterizer not available here;
     (c) ask OpoLua authors for clarification — would block publishing.
     He may still revisit it later.
   - Everything else: Node/Python stdlib only, no CDN, no npm deps.
   - tomvand's own code + game assets (OPL sources, `res/*.MBM`,
     PANEL files, `assets/{element,signal,junction,symbol,text4x8}.png`):
     assumed MIT in name of tomvand until decided otherwise.
2. **File headers.** Every file we create/modify carries a header comment:
   - that the file was written by AI, via **opencode**, naming the agent
     (e.g. `opencode/mimo-v2.6-flash-free`);
   - each external project used for THIS file: name, how it was used
     (as-is / literal translation / reference / extraction), and a link to
     its license (opolua: https://github.com/inseven/opolua/blob/main/LICENSE);
   - our own license line: `License: MIT (c) tomvand` (provisional).
3. **Separation of provenance.**
   - Code translated from / referencing OpoLua: `js/runtime/*` (and any
     file whose header says so). Game-logic translations of tomvand's OPL:
     separate files, header cites the .opp/.oph source instead.
   - Graphics: files derived from OpoLua/EPOC `resources/` go in their own
     folder (`assets/external/` with a `LICENSE` file stating provenance,
     landed 2026-11-25) vs tomvand's own art (`assets/`, `assets/color/`).
     15 files moved there: 5 font PNG + 5 font JSON + 5 border PNG, all
     verified byte-identical to OpoLua `resources/`. build.py embeds the
     folder's LICENSE as a comment in the built index.html output — **that
     LICENSE must not contain `-->` or `--`**, because it is embedded in an
     HTML comment (it uses `===` rules).
   - Files generated by build.py (`dist/js/generated/*.js`,
     `dist/index.html`) get
     their attribution headers emitted by build.py, not hand-written.
4. **Public index.html** lists all external dependencies (name, link,
   license) as text below the emulated screen, after the project
   introduction and usage instructions (landed 2026-11-25).
5. **Publishing shape** (tomvand, 2026-11-25): only the packed
   `dist/index.html` goes to GitHub Pages; the rest of the repo is a regular
   git repo that is NOT published. `dist/` is a **build artifact and is
   gitignored**: `.github/workflows/pages.yml` runs `python3 build.py` on
   push to `master` and deploys `dist/` via GitHub's official Pages actions
   (checkout/upload-pages-artifact/deploy-pages, MIT). One-time setup done
   2026-11-28: Settings → Pages → Source → "GitHub Actions". **As long as
   dist/index.html remains a standalone file** — every asset stays inlined
   and all attribution/provenance travels inside it — nothing else is needed
   on the GitHub side.

Use AGENTS.md to record further durable rules like these.
