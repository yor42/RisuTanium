# #410 stage handoff: S4a (pull fetch and additive phase, desktop first)

Written 2026-12-23 for the next stage's orchestrator (MC-3621). Read this file, `PLAN-S4a.md` (r10 plus its appended "S4a-2 implementation amendments"), `DESIGN.md` (by section), `S3_HANDOFF.md` and the repository, not earlier transcripts.

## Completed

- Stage **S4a** (#2583), branch `claude/sync4a` (base origin/main ab25a6f20), one PR (`Closes #2583`, `Refs #410`), three commits:
  - plan commit: `PLAN-S4a.md`, the Gate 1 record, the advisor report, rulings MC-15340..15348 in `Agents/mc/sync4a.md`;
  - **S4a-1** (Rust and the native layer), about 7,500 added lines (production 2,170, tests and fake 4,651, generated vectors 704);
  - **S4a-2** (the TS pull, steps 1-3), about 4,970 added lines (production 1,864, tests 3,101), plus this handoff.
- Size: about 12,500 lines against the design row's 1,100-1,400 and MC-15347's about 9,000. MC-15348 (vectors compacted from 3,313 to 704 lines) was the only size ask that fired.
- No page caller until S7. No UI, no `en.ts` keys, no locale change.

## Maintainer rulings (all `Kind: product ruling`, `Agents/mc/sync4a.md`)

| Ruling | Effect |
|---|---|
| MC-15340 | The pull's pre-checks end with the low-space Continue / Cancel (additive bytes plus stage), before any write. |
| MC-15341, MC-15347 | One PR, two commits, a Gate 2 each; 1.5x size triggers 5,775 / 7,725. |
| MC-15342 | A target key this PC cannot store (store rule, KEY_CAP, no inlay meta key) stops the pull as damaged/key before any write, naming the keys and count. |
| MC-15343 | Asset keys differing only by letter case stop the same way, on every desktop. |
| MC-15344 | File-versus-folder key pairs (target-target and target-local) stop the same way. |
| MC-15345 | The fold is `normalize('NFC').toLowerCase()` on the whole key. |
| MC-15346 | A key naming an unlisted folder on this PC stops before `pull_begin` (native probe). |
| MC-15348 | Generated vectors compacted; the PR continues. |

Orchestrator readings (not rulings, plan "Resolved rulings"): a key over KEY_CAP or one the OS cannot name (probe answer `cannot-hold`) is a key this PC cannot store under MC-15342; stage-file failures map to `io` naming the key (missing/damaged describe folder data); run-start recovery of a pull-only run is S5's, S4a refuses with `order`.

## Gate record

| Gate | Reports | Result |
|---|---|---|
| Gate 1 r1-r4 | `S4a-gate1-r{1..4}-{opus,adv}.md` | REJECT x4 |
| Advisor (after r3) | `S4a-advisor-r1.md` | Root cause: TS rows on hand-written doubles no Rust row binds. Rules PR1 native seam contract (N1-N15 with shared `syncVectors.json` cases), PR2 status tables, PR3 one statement per behaviour, PR4 rule set frozen at MC-15346 |
| Gate 1 r5 | `S4a-gate1-r5-opus.md` | EDITORIAL (closure check ordered by the maintainer) |
| S4a-1 Gate 2 r1 / r2 / r3 | `S4a-gate2-1-r{1,2,3}.md` | REJECT (COMMANDS, ref cap, staging reads not coalesced) / REJECT (per-kind bounds, range-failure fallback row, probe-answer vector) / EDITORIAL |
| S4a-2 Gate 2 r1 / r2 / r3 | `S4a-gate2-2-r{1,2,3}.md` | REJECT (big parent taken as leaf, `pullRun` throws, three unkilled rules) / REJECT (parent-versus-leaf by frame unit type) / EDITORIAL |

Implementation and mutant reports (coder and test-warrior hand-backs; not evidence): `S4a-impl-d1..d6.md`, `S4a-impl-fix1.md`, `S4a-impl-fix2.md`, `S4a-impl-fix2-r1.md`, `S4a-impl-fix2-r2.md`, `S4a-mutants-1.md`, `S4a-mutants-1b.md`, `S4a-mutants-2.md`.

## What S4a hands S4b

- `pullRun` owns busy and the session; `pullPrepare` ends after the additive phase and returns `PullPrepared` (target root, per-ref plan items with class, `targetOid`, `preOid`, staged; leaf decisions carried or staged; tree node list; decision-time read `{seq, at, currentKey}`; `pre` with A-1 oids for omitted asset and inlay refs). S4b continues inside the same frame.
- Durable: the pull pending in the base record (typed members; `committing` and `landed` written `false`) and the sealed stage `sync-stage/<folderId>/<snapId>/`, holding the target tree objects, fetched leaves and replacing envelopes (amendment A-S4a-1). S4b reads no folder after step 3.
- The push refuses over a pull pending inside `preconditions` (`pull-pending`); `run_recover` stays push-only and reclaims orphan stages.
- Parent versus leaf is decided by the frame's unit type (store2 `PARENT_UNIT_TYPES`), not by position or folder kind.
- S4b obligations B1-B8 are in the plan ("Requirements and scope"). Also, from S4a-2: the decision read is a local `decisionBaseOf` (same rule as `baseOfRead`; `rtbRestoreHold.ts` cannot load under node), so S4b's re-check under the hold must use the same classification or add a parity test; `noteAndSettleAssetWrite` is injected as `deps.noteAndSettle` and `platform` is a dependency, both bound by the page at S7; `PullDeps extends PushDeps` (loosening `LocalRun.deps` is an open amendment request).
- S5 obligations (plan): Keep mine `choice` begin over a pull pending must pass the `pull-pending` gate and drop the not-landed pull in the same write; run-start recovery and own-tip check of a pull-only run (W7). S6: keep a pull pending's packs through GC. S7: copy items (left-out names, low-space estimate omits S4b's replacing writes, M68 no-repair copy).

## Tests

- `cargo test --lib --locked sync_folder`: 369 passed, 1 ignored (D-PROBECOST diagnostic).
- vitest over `src/ts/drive/sync`, the store2 rtb suites and the frame suites: 33 files, 1,057 passed, 9 skipped.
- S4-RESTORE guards: 119 passed with a localStorage file; a plain local run on node 26 fails from the host's missing localStorage, also on the base (#2782). PR CI is the full run.
- `pnpm check`: 0 errors.
- Mutants: S4a-1 39/40 then the remediation set re-checked (`S4a-mutants-1b.md`); S4a-2 86/88 (MA46 equivalent, MA102 closed by fix2-r1). Mutants ran on a scratch mirror for S4a-2; S4a-1's ran in the working tree with backups and hash checks.
- Red evidence: S4a-1 rows were red by compile failure (commands absent); S4a-2's production code was partly written before its rows, so its red is the scratch copy without the module plus the mutants (d6 deviation 8). S4a-CLOBBER and S4a-LEAFTYPE have behavioural pre-fix reproducers.
- PC/device rows: none. There is no page caller; the plan names the dev-only entry for S4b's PC sandbox rows. No Android, phone or Tab S9 work.

## Leftovers (disposition)

1. #2778: an asset key under an unlisted file (temp-named segment or dangling link) fails after `pull_begin` and blocks pushes (Key-set residues 2, 3).
2. #2779: Windows reserved device names and the NTFS fold in the shared key rules (residues 6, 7).
3. #2780: stage parent directories not flushed; stages of an unbound folder never reclaimed (G2-1 advisories A2, A4).
4. #2781: test debt: S4a-1 mutant survivors without equivalence notes, the TS vector consumer's empty-family guard, the stale MA110 label (S4a-2 R3-E1), the inline roots in the compacted vectors (plan Layout), the near-edge staging gap row.
5. #2782: restore guards fail locally on node 26 without `--localstorage-file`.
6. Plan contradictions found at Gate 2 are recorded in the plan's appended amendments: S4a-REQ / T2 `damaged` unreachable (`classifyRoot` rejects first; MA46 equivalent); T5 `unstable` has no producer (`RebuildSignal` is the sealer's); K10 crash row.
7. S3 leftovers: E-2 (inlays through the held put, M15) and E-3 wording are closed in S4a-2; E-4 parts in the touched files closed; the rest stay as S3_HANDOFF lists them (S5, S6).
8. Residues 1, 4, 5 of "Key-set residues" are named limitations under PR4 (a folder made after the probe is S4b's B7; volume-own lookup; inlay keys not probed).

## Next stage: S4b (#2584, pull commit and replacing phase)

Starts only after the maintainer is asked (MC-3621, MC-3622). Tier 2 critical: designer plan, Gate 1 by opus-reviewer, implementation and Gate 2. Adopt the advisor's PR1-PR4 from the start (seam table with shared vectors and a Rust row per state-classifying branch the TS relies on; a status-by-outcome table with a "mapped wrong" mutant per status), since four Gate 1 rounds here were spent on that class. Lane A assigns a new MC block.
