<!-- Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
     No external projects used for this file.
     License: MIT (c) tomvand (provisional) -->

# DIRCHANGE — how to use it in a panel

Since the DIRCHANGE fix (2026-12, implemented site for site in both the
web port and the .OPP sources for the Psion backport), a train reverses
only when it *crosses* the mirrored edge — never merely by entering the
flagged circuit.

## Syntax

A `DIRCHANGE` line inside a circuit block; it applies to the most recent
`CIRCUIT` (error if the previous object was not a circuit). Works in
v0.1 and v0.2 panels:

    CIRCUIT 50CT
        UP 79
        DN 50DT
        LEN 60
        LIM 40
        DIRCHANGE

## When a circuit has a mirrored edge

The topology decides — `DIRCHANGE` only *declares* it. An edge is
mirrored when both sides wire it into the same direction slot instead of
opposite ones (`edgeismirror`, CIRCUIT.OPP / js/circuit.js):

- **circuit ↔ circuit**: both name each other in the same slot.
  Normal: A's `DN` → B and B's `UP` → A. Mirrored: both use `DN`.
- **circuit ↔ junction**: the circuit's slot at the junction violates
  the leg formula — the BASE leg should land on `oppositedir(basedir)`
  of the circuit, NOR/ALT legs on `basedir`.

Real example (DenHaag, shown here before the fix): `50CT`'s UP edge to
junction 79 is normal (junction 79's NOR leg → 50CT, formula says UP,
and `50CT.UP = 79`), but its DN edge is mirrored: `50CT.DN = 50DT` and
`50DT.DN = 50CT` — both DN.

## Rules

1. Put `DIRCHANGE` on the circuit that owns the mirrored edge.
   Junctions cannot carry it (the parser rejects it). For a
   circuit ↔ circuit mirror either endpoint may carry it (the link pass
   accepts either) — pick one.
2. Normally exactly one edge of that circuit is mirrored; its other
   edges stay normal (like 50CT's UP edge above).
3. The flag is **required** for the link pass to accept the mirror:
   without it the load prints `Connection conflict: ...` and the mirrored
   link is not repaired (DenHaag's two spurious conflicts before the
   fix). With it, the link is completed and every walk flips on crossing.
4. Conversely, a `DIRCHANGE` circuit whose topology contains no mirrored
   edge is a wiring mistake — and a mis-wired *normal* edge on a flagged
   circuit (name in the wrong slot) looks exactly like a real mirror and
   is accepted silently. Wire carefully; panelcheck cannot tell that
   typo from a genuine mirror.

## Runtime behaviour (after the fix)

- **Trains**: `t.dir` flips exactly when stepping across the mirrored
  edge, both directions, including steps onto/off a junction.
- **Signals**: the aspect walk flips at the same edge; the RESERVED
  check compares against the walk direction, not the signal's facing.
- **Routes** (set/cancel/automatic corridor): the walks flip at the
  edge; locks and aspects follow the flipped direction.
- Junction turnouts are never flipped by DIRCHANGE — the flag lives on
  circuits only. Junctions still move only via their commanded
  `tgt_dir`.

## Validate

    python3 build.py
    node tools/panelcheck.js PANEL/<name>/<name>.pnl

Two DIRCHANGE-specific warnings (both fail the exit code):

- `<a> <-> <b> use the same connect slot on both sides but neither has
  DIRCHANGE` — mirrored topology without the flag (circuit ↔ circuit;
  an unflagged junction-edge mirror shows up as the link pass'
  `Connection conflict` instead).
- `<c> has DIRCHANGE but no mirrored edge` — flag without the topology.

A clean panel reports `OK - no problems` (exit 0).
