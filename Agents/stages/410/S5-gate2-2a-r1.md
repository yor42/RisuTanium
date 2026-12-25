[REJECT]

# Gate 2, round 1: commit 2a of #2585 (#410 S5, PR 2)

Snapshot: `C:\Projects\RisuTanium\.claude\worktrees\sync5`, HEAD fe5372421 plus the uncommitted 2a work. `gate2-2a\tree.sha256` checked at the start and at the end: 15 of 15 OK both times.

## Summary

Two SUBSTANTIVE findings. Both are small (one arm of Table T, one entry of the push stop table), and both follow sentences of the plan that are wrong, so the plan text and the required test rows change with the code. I tried the correction of finding 1 in a scratch copy and it works.

Neither finding loses data; both end in a stop. I found no answer that superseded, overwrote or dropped something its ask did not show, no question that wrote anything, and no crash point that lost a recorded choice or published twice.

2b and 2c can build on this state. One point to take over is listed under "For 2b".

## Findings

### 1. SUBSTANTIVE: a PC more than 256 syncs behind stops `internal` at every Sync

- Classification: defect. Follow-up class: fix-in-this-PR.
- plan-level: yes (PLAN-S5 line 218, "cannot occur"; line 569; test row S5-CASES at line 887, "the impossible combination: `internal`").
- Location: `src/ts/drive/sync/syncCases.ts:389-393` (`tableT`, arm `unlinked`), turned into a stop at `src/ts/drive/sync/syncRun.ts:442`. The test that fixes the wrong answer is `src/ts/drive/sync/tests/syncCases.test.ts:168`.
- Contract: DESIGN C5 (`DESIGN.md:341`) lists "beyond cap 256" as a cause of "no lineage link". Without local changes this PC pulls with the notice; with them it asks Theirs / Mine / Cancel. `DESIGN.md:832` accepts the rare spurious tip only because it is "resolved by the normal choice".

**Failure scenario.** PC A is off while PC B syncs 257 times. Nothing removes roots before S6, so A's base root is still in the folder and reads ok. An early root of B names it, so it is no tip. The only tip holds 256 ids of lineage and no longer names A's base, so its relation is `unlinked` while the own state is `ok`. The plan's argument misses this: the root that names the base need not be the tip.

**Expected:** pull with the notice, or the question. **Observed:** `stopped internal`, "The roots are in a state they cannot be in.", at every Sync, with no question and no way out in the app's sync flow. Only this PC is affected.

**Evidence (executed, `probeG2a.test.ts`, real run over the test double, every root forged with the real encoder):**

| Syncs behind | No local change | Local change |
|---|---|---|
| 256 | `pulled` | ask `diverged` |
| 257 | `internal`, twice in a row | `internal`, twice in a row |
| 300 | `internal`, twice in a row | `internal`, twice in a row |

**Correction tried in the scratch copy.** The arm became `return dirty ? ask('unlinked') : pull('unlinked')` after the `damaged` check (`probeFix.test.ts`, 257 syncs behind):
- No local change: `pulled` with notice `unlinked`, then `unchanged`.
- Local change: ask `unlinked` with Use and Mine. Use pulls. Mine pushes and leaves one tip. The next Sync answers `unchanged` in both cases.
- syncRun, syncRunAnswers, syncRunMarks and syncCases: 327 of 328 pass; the one red is the "impossible combination" test.

**Smallest closure condition:**
1. One `unlinked` tip with own `ok` behaves as with own `absent`.
2. A run-level row with more than 256 real roots covers no change, Use and Mine.
3. The `unlinked` half of the "impossible combination" test and the plan sentences change to match.

The `older` arm with own `ok` can stay `internal`: a tip in this PC's past cannot name a root made after it.

### 2. SUBSTANTIVE: "this is another sync folder" comes out as `internal`

- Classification: defect. Follow-up class: fix-in-this-PR.
- plan-level: yes (PLAN-S5 line 612, "Status by outcome". It contradicts row D2 at line 160, "the stop the error maps to", and DESIGN gate G-b at `DESIGN.md:131`).
- Location: `src/ts/drive/sync/syncRun.ts:102-107` (`PUSH_STOPS`), reached through `syncStopOf` in the outer catch of `syncRun`. The test row is `src/ts/drive/sync/tests/syncRun.test.ts:566`.
- Contract: G-b gives the person a remedy: Forget the folder and pick another, or set it up again, "card names it".

**Failure scenario.** The folder at this path was set up again by another PC, or another sync folder now sits there. `session_open` answers `folder-changed` (`src-tauri/src/sync_folder/session.rs:477` and `:482`, from `record.rs:377`). The comment in `syncRun.ts` says the tables decide this before any begin, but the code arrives from the open, before any table runs. No push command answers it, so the plan's row and the existing test cover only a case that does not happen.

**Expected:** stop `folder-changed`. **Observed:** stop `internal`, so S7's card cannot tell a remediable folder change from a fault of the app.

**Evidence (executed, `sessionOpen` rejecting with the code):** `syncRun` gives `{"code":"internal","message":"folder-changed"}`. `pushSnapshot` on the same input gives `{"code":"folder-changed"}`. The Rust side was read, not run.

**Smallest closure condition:** `folder-changed` leaves `syncRun` unchanged, with a row where `sessionOpen` rejects with it. The row at `syncRun.test.ts:566` drops the code, and plan line 612 and the comment are corrected.

### EDITORIAL

None that needs a change in 2a.

## Non-blocking notes

**For 2b**
- `tables(broken)` calls `damagedRecord(seen)` without `broken` (`syncRun.ts:393`). When 2b opens Use over a damaged record and that pull breaks before its begin, the question would lose the broken sync that "After a pull that broke" wants shown. Not reachable in 2a.
- Mutant X2 is equivalent only while no pull pending can reach `afterBroken`. 2b needs a `finish` row that kills it.

**Small**
- `syncRun.ts:250` passes only the code of a recovery stop, not its message.
- Items that turn into replacing ones after the begin are not in the `record-full` count. Rust then answers `io`. Rare, and it writes nothing wrong.

## What was attacked, and the result

| Point | Result |
|---|---|
| S5-I9: an answer supersedes, overwrites or drops something not shown | None found (reading, and the random runs below) |
| Answer against changed facts | Acts only while key, state and held stores match; otherwise a new question. Used at most once |
| A question writes nothing | Holds. Asking twice gave the same key and an unchanged record and folder |
| Mark: read before the build, compared before each begin | Holds in `standing`, `publishBuild` and the rebuild |
| Restore between steps; first Sync without a `mark` | Named, or within a limit the plan already states |
| Crash points of `publishAs` and of an answered pull | 13 kill points tried. A kept choice resumes under a new id; verify-failed ids stay in `supersedes` |
| `afterBroken` | Correct for the three broken codes |
| Stop codes | Finding 2; the other arms are right |
| Test double against Rust | Per-device tables and stages, C11 and the damaged record match the Rust source I read |
| Table T | Finding 1; the other arms are right |

## Verdicts on the readings

**S5-impl-2a2.md**

| # | Verdict | Reason |
|---|---|---|
| 1 | ACCEPTED | The extra `table` argument carries a fact the run already holds |
| 2 | ACCEPTED | The mark check still stands directly before the begin |
| 3 | ACCEPTED | A recorded id may already name a root; verify-failed ids stay in the list |
| 4 | ACCEPTED | Test injection only; the uncounted items are noted above |
| 5 | ACCEPTED | DESIGN limits the lineage and supersedes lists, not the whole root |
| 6 | ACCEPTED | For the interim only; 2b replaces it |
| 7 | ACCEPTED | Safe direction |
| 8 | ACCEPTED | Matches the outcome table |
| 9 | ACCEPTED | No 2a run path reaches that begin |

**S5-tests-2a.md:** 1 to 8 ACCEPTED. Reading 8 describes the interim and must go when 2b replaces it.

**Interim use of `pullRecover`:** ACCEPTED. It lands without a mark and drops a recorded choice, which is tolerable only because nothing calls `syncRun` and 2b replaces it in the same PR.

**Mutants:** X1 is equivalent: the broken codes are all thrown before the commit starts. X2 is equivalent in 2a only.

**Tests:** the rows I read use the real encoders and writers and can fail for the defect they name, with two exceptions: the "impossible combination" row asserts the defect of finding 1, and the `folder-changed` row covers a case that cannot happen (finding 2).

## Maintainer questions

None. The design already rules both cases.

## Checks run

| Check | Result |
|---|---|
| Hashes, start and end | 15 of 15 OK; HEAD and file list unchanged |
| syncRun, syncRunAnswers, syncRunMarks, syncCases, syncNativePull, unchanged code, in the copy | 5 files, 450 tests, all pass |
| `probeG2a` (findings 1 and 2) | Ran; output quoted above |
| `probeFix` plus four 2a files, with the trial correction | 3 of 3 probes pass; one expected red |
| Random runs, seeds 1 to 60 | 5 hits, all errors of my first oracle, then corrected |
| Random runs, seeds 1000 to 1699 | 6 hits, all explained: first push without a base (3), a limit the plan names (1), a restore equal to the base (1), a join without a mark (1) |
| Random runs, seeds 5000 to 5899, also checking that no pull replaces unpublished data unasked | 1 hit, explained: data already covered by an answered Keep mine |

The random runs mix edits, restores, other PCs' roots, deleted and damaged roots, a lost base table, a damaged record, 13 kill points, and Use and Mine answers. They gave no `internal` stop because they never build more than 256 roots.

## Not checked

- Rust was read, not compiled or run; no TypeScript ran against real Rust.
- No type check, `pnpm check`, build or full test run.
- The mutants were not run again; I read X1 and X2 only.
- The S5-SHOWN generator was not derived again.
- 2b, 2c and PR 1 itself, except where 2a relies on them.

## Artifacts

All under `%TEMP%\risu-b715\sync5\probe-g2a`: `copy\` (its `syncCases.ts` holds the trial correction), the probes `probeG2a`, `probeFuzz` and `probeFix` in `copy\src\ts\drive\sync\tests`, and the `.out` and `.log` files. The `node_modules` junction was removed without recursion and the shared folder is intact. No repository file was changed.
