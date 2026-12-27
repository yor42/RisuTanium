# #410 stage handoff: S4b (pull commit and replacing phase, desktop first)

Written 2026-12-24 for the next stage's orchestrator (MC-3621). Read this file, `PLAN-S4b.md` (r3a), `DESIGN.md` (by section), `S4a_HANDOFF.md`, `S4A_FOLLOWUPS_HANDOFF.md` and the repository, not earlier transcripts.

## Completed

- Stage **S4b** (#2584), branch `claude/sync4b` (base origin/main 57fe2a5ae), one PR (`Closes #2584`, `Refs #410`), four commits:
  - `4a9f7bed8` plan: `PLAN-S4b.md` r3a, Gate 1 records `S4b-gate1-r{1,2,3}.md`, rulings in `Agents/mc/sync4b.md`;
  - `5633463fb` **S4b-1** native pull commit commands N16-N21 (`sync_folder_pull_committing`, `_uncommit`, `_landed`, `_side_started`, `_item_failed`, `_advance`) with the base record members they need (`lineage`, `omittedList`, a side id in `sideStarted` with idle still written `false`, `Replacing.failed` skipped at 0), the TS wrappers, session methods, base reader, fake and the `rust.s4b` shared vectors; about 2,576 added lines;
  - `387fcc2e6` **S4b-D** power-cut safety layer: `sync_folder_pull_flush` (files, every ancestor directory to the store root, the whole `derived/chromemory-vectors/` subtree), the top-level `flushOwed` record member (set by `pull_drop`, cleared by N21), the pure `pullWriteSet.ts`, the batched TS wrapper; about 2,369 added lines;
  - `1b0851ccf` **S4b-2** TS steps: `pullCommit.ts` (b0-b9, W1 before N16, W2 before N21), `pullRecovery.ts` (r1-r4, G-s counter and Keep mine offer), `restart` in the push for a page holding a landed hold, `devSyncSandbox.ts` (dev-only), plus a small Rust change: `stage_read` of chunk `u32::MAX` returns the staged object's plaintext length from the stage header, so recovery reads no folder after step 3; about 4,686 added lines.
- No page caller until S7. No UI, no `en.ts` keys, no locale change. `.bin`/`.rtb`, store2 format and the store2 commit API untouched.

## Maintainer rulings (`Agents/mc/sync4b.md`, block 15730..15739; 15739 unused)

| Ruling | Kind | Effect |
|---|---|---|
| MC-15730 | product ruling | Units the other PC left out (`omittedList`) follow the other PC; this PC's copies go and the result names them (B3) |
| MC-15731 | product ruling | A side store that restores only partly or fails is a failed item; Keep mine offered after the second failed recovery (G-s) |
| MC-15732 | scope cut | A staged copy missing after the commit stays an `io` stop; re-fetch deferred to #2798 |
| MC-15733 | scope cut | One PR, two commits (amended by MC-15736) |
| MC-15734 | scope cut | Browser-side stores (Iris, Google search, HypaMemory vectors, plugin data, MCP tool calls) reverted by a power cut right after a pull are not caught; #2806. Files, inlays and ChroMemory vectors are flushed |
| MC-15735 | product ruling | A resumed pull whose left-out list cannot be read finishes and says the removed items cannot be listed |
| MC-15736 | scope cut | One PR, three commits (S4b-1, S4b-D, S4b-2), a Gate 2 each |
| MC-15737 | scope cut | S4b-1 accepted at about 2,540 lines past its 2,475 trigger |
| MC-15738 | scope cut | PC rows D2, D3, D11 owed; #2855 |

## Gate record

| Gate | Reports | Result |
|---|---|---|
| Gate 1 r1 / r2 / r3 | `S4b-gate1-r{1,2,3}.md` | REJECT (side mixed not failed, repair marked without write, power-loss windows, landed-page deadlock, PR1/PR2 gaps, dropped units not named) / REJECT (S4a additive files and vector folder entries unflushed; N24 vectors) / EDITORIAL. The second reject replaced per-writer flushes with one write-set rule (DR) |
| S4b-1 Gate 2 r1 / r2 | `S4b-gate2-1-r{1,2}.md` | REJECT (session copy after N21 unpinned, mutant R13) / EDITORIAL |
| S4b-D Gate 2 r1 | `S4b-gate2-D-r1.md` | EDITORIAL |
| S4b-2 Gate 2 r1 / r2 / r3 | `S4b-gate2-2-r{1,2,3}.md` | REJECT (stage-length io not counted for G-s, MC-15735 finish blocked, four surviving mutants, missing S4-GRANTS row, fake writer ignored keep-existing) / REJECT (grants row could not fail; mechanism changed to storage writes, spies on every approval clear and an import guard) / APPROVE |

Implementation reports (coder hand-backs, not evidence): `S4b-impl-1a.md`, `-1b.md`, `-fix1.md`, `-Da.md`, `-Da2.md`, `-Db.md`, `-2a.md`, `-2a2.md`, `-2b.md`, `-2c1.md`, `-2c2.md`, `-fix2.md`, `-fix3.md`.

## Orchestrator readings recorded at the gates (not rulings)

- `sideStarted`: absent, null or `false` is no side; a string is the side id (1..1,024 bytes, no synced-id list in Rust); `true` or another type is unparsable (`base-damaged`, kept). `add_replacing` equality ignores `failed`, so a retried N4 after N20 is not a conflict.
- Body validation (`bad-request`) runs before the stale-session stop in N16, N19, N20 and N21, as S4a's `pull_add_replacing` does; nothing is written either way.
- `run_base_read` emits `flushOwed` only when the record holds it. Regenerated `rust.s4a` changed five paths (DS4/DS5/DS6 `pullDrop` replies, DS13 state and DS13 `pullBegin` record): a pull begun after a drop still owes the dropped run's flush until N21.
- The fake does not model DS22's `pushBegin` not-fast-forward answer; the PUSHGATE guard asserts the state and the unchanged record.
- A1: recovery originally asked the session's folder index (`locate`) for staged lengths; replaced by the `stage_read` length reply so a folder changed by another writer cannot stop recovery.
- r2's `local state == pre.state` check is false when this PC's manifest already references an item the pull then adds (a dangling local inlay reference): such a pull is dropped as interrupted instead of resumed (safe direction, nothing lost).
- A failure that is no stop in recovery returns `internal` (T29).

## Tests

- `cargo test --lib --locked sync_folder` on this Windows host: all S4b rows pass; the one failure, `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` (key `assets/a:b.png`), fails identically on origin/main here and passes on Linux CI (H4af).
- `vitest run src/ts/drive/sync --maxWorkers=2`: 910 passed (Gate 2 r3 clean rerun; one S4-HOLD timeout under host load from other sessions, gone on rerun).
- `pnpm check` (heap 8192): 0 errors.
- Mutants on scratch mirrors only: S4b-1 31 Rust + 74 TS killed; S4b-D 36 Rust + 62 TS killed; S4b-2 every listed mutant killed or argued equivalent (checklist in `S4b-impl-2c2.md`), plus the Gate 2 reviewers' own (R10, R02, R29, R35, R15, R13, P1, P4-P6, a planted import) killed.
- Red evidence: S4b-1 and S4b-D rows red by compile failure (commands absent); S4b-2's code was partly written before its rows, so its red is mutant-based, except the A1 regression row (fails on the part-b code) and the Gate 2 fix rows (fail on the round-1 code).
- PC rows D2, D3, D11: owed (#2855, MC-15738). No Android, phone or Tab S9 work.

## Leftovers (disposition)

1. #2798: re-stage a staged copy found missing after a crash past the commit (MC-15732).
2. #2806: catch browser-side stores reverted by a power cut right after a pull (MC-15734). Done in PR 3092.
3. #2855: PC rows D2, D3, D11, incl. W1 timing with `flushOwed` at real scale (MC-15738).
4. S5 obligations: O-S5-1 a resumed pull carrying `choice` needs an atomic re-begin (r2 drops and begins in two writes); O-S5-2 Keep mine over a landed pending runs W2 over `pending.replacing` first, and any S5 path ending a not-committing pull pending uses `pull_drop` (sets `flushOwed`); the S4a S5 obligations stand (H4a).
5. S7 obligations: O-S7-1 block editing or reload while a landed hold is kept (`unconfirmed`, `replace-failed`, post-commit `io`); copy for dropped units (MC-15730), unlisted removals (MC-15735), the Keep mine offer and `restart`; the S4a S7 items stand.
6. M75 belongs to S5-UNLINKED (P4a lists it with S4b by range); not done here.
7. Windows directory `FlushFileBuffers` persisting entries is an inherited premise (store2 relies on it), not re-proven.
8. #2782 (restore guards on node 26 need `--localstorage-file`) stays open, unrelated.

## Next stage

S5 (cases and recorded choices) per `DESIGN.md` section 9. Starts only after the maintainer is asked (MC-3621, MC-3622). Tier 2 critical. Keep PR1-PR4 from the start, and budget for the native-seam and power-loss rows: S4b ran about 9,600 lines against a design row of 1,350-1,650.
