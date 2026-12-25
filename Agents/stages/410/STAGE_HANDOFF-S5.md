# #410 stage handoff: S5 (sync folder cases and choices), after PR 1

Written 2026-12-25 for the orchestrator of PR 2 of #2585 (MC-3621). Read this file, `PLAN-S5.md` (r4), `S5-dispositions.md` (checklist C1 to C9), `Agents/mc/sync5.md` and `DESIGN.md` by section, not earlier transcripts.

## State

- PR 1 (MC-16038, `Refs #2585`): the native half, with no caller of the new commands. Rust N25 to N35, the wrappers, the shared classifiers, the fake, and the vector sections `rust.s5` and `ts.s5`.
- PR 2 (`Closes #2585`) is open work: commits 2a, 2b and 2c of `PLAN-S5.md`, each with its own Gate 2. S6 (#2586) waits for PR 2, then S7 (#2587).
- No UI, no `en.ts` keys. The folder format, `.bin`, `.rtb` and store2 are untouched.

## Decisions

- Rulings MC-16030 to MC-16039; the block is used up, so a further ruling needs a new block from lane A.
- A replaced pending is always one durable write (`over` on both begins). A restore is recognised by the store's commit-key stamp against one recorded `mark`. S's pending names no packs.
- An answer runs the ordinary classification again and acts only when it arrives at the same ask. What an answer supersedes must be shown by its ask (S5-I9, S5-SHOWN).

## Gate record

| Gate | Reports | Result |
|---|---|---|
| Gate 1 r1 to r4 | `S5-gate1-r{1,2,3,4}.md`, `S5-advisor-r3.md` | REJECT, REJECT, REJECT (advisor: patch, no rewrite), EDITORIAL |
| PR 1 Gate 2 r1 to r3 | `S5-gate2-1-r{1,2,3}.md` | REJECT (test gap), REJECT (fake), EDITORIAL. No production defect in any round |
| PR 1 mutants | `S5-mutants-1.md`, `S5-impl-fix1.md` | 77 run: 53 killed, 21 survived, 3 equivalent. The 20 TypeScript survivors were run again and are killed; the Rust one has a row, argued and not run |

Coder reports, not evidence: `S5-impl-1a.md`, `-1b.md`, `-1c.md`, `-fix1.md`, `-fix2.md`.

## Commands

- Rust: compile once (`cargo test --lib --locked --no-run`, a heavy job), then run the test binary directly with the filter `sync_folder`. `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` fails on Windows on main too.
- Vectors: `SYNC_VECTORS_WRITE=1` on the producer `sync_folder::tests_vectors::s2_vec_rust_producer`, then on `syncVectors.test.ts -t "ts section"`; CRLF after each.
- Type check: `pnpm check` needs `NODE_OPTIONS=--max-old-space-size=8192`.

## Obligations

- S7: the four asks `restored-pull`, `neutral`, `mixed` and `worn` say which other syncs Keep mine replaces; wording for a source PC whose sync has left the folder; input is blocked from the tab hold until the reload, on every pull (found by #2855).
- S6: a damaged index of this PC's own unfinished push (row G-t of DESIGN's table G2), as its own issue.
- PC rows D4, D4b, D10, D15, D16 and D17 belong to PR 2: PR 1 has nothing a person can run.
- `update-decision-index.ps1 -Check` stops on the heading shape of `Agents/mc/iriui1.md` (already on main), so the shape of `sync5.md` was not validated by it.
