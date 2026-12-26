[EDITORIAL]

# Gate 1 round 4 (delta) of PLAN-S6 r4 (#2586, #2908)

Snapshot: branch claude/sync6 at 5d45c6e31, plan sha256 cdb6d36e1fa7..., only the ten untracked stage and MC files present. Plan, source, rulings and earlier reports were read. The scratch model was the only thing run; no build, test or product mutant was. "Predicted" means reasoned. Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/. Plan lines are lines of PLAN-S6.md r4.

## Summary

H1 is closed, and so are N1 to N8 and the advisor's changes 1 to 8 and 12 to 22. I found no sequence outside the named exceptions and rulings that deletes something another PC still needs. Six corrections remain. All are text or test bounds that the coder brief can carry, and none changes the mechanism.

| # | Finding | Label | Follow-up class |
|---|---|---|---|
| T1 | E4's text does not fit row R7: no root is involved in that trace | EDITORIAL | known-limitation, wording |
| T2 | The model table describes R8 too broadly | EDITORIAL | known-limitation, wording |
| T3 | S6-AGE-SEQ is named as a killer of G-A28, but none of its four runs can find it | EDITORIAL | known-limitation, coder brief |
| T4 | `give` after a failed loss write can fill `due` again | EDITORIAL | known-limitation, coder brief |
| T5 | The PR-body list leaves out E1 to E4 | EDITORIAL | known-limitation, PR body |
| T6 | A completely full local disk is not named beside "a record that cannot be written" | EDITORIAL | known-limitation, wording |

## Findings

### T1. EDITORIAL: row R7 is E4 by cause, but not by E4's text

- **The trace** (design4/out-r4.txt, R7):
  1. An entry is written with sizes *a*.
  2. The files become *b*. `recover` takes the entry (T2), and the loss write fails.
  3. The files become *a* again, and the process is killed.
  4. The old entry on disk fits once more, so its 7 days count from the first sighting. The clean-up offers the pack.
- **What fits:** the first sentence of E4 (line 197), "a record that could not be written, and then ... the end of the process".
- **What does not fit:**
  - Line 193: "a pack can go although a view of this PC held a root that needs it". No root exists anywhere in the trace.
  - Line 199: "E2 to E4 need, besides, that the root leaves the folder". No root leaves.
  - The risk at line 802 repeats that condition for all exceptions.
- **Cause:** those sentences think only of T1 and T3. T2 takes for reasons that need no root: other sizes, pinned, gone, whole again. For half files, temps, strays and damaged files T2 is the only rule besides T1.
- **Why it does not block:**
  - The plan itself names R7 a violation and assigns it to the right cause (line 444).
  - No sync ever needed the deleted pack in the trace.
  - It needs a failed write, then a kill or a second failed write, **and** the file back at exactly its old sizes. My row X3 lets the sizes change once and never return, with every other power of R7: no violation, 496,222 states, exhausted.
  - A moved file can be moved back.
  - So this is the accepted E4 behaviour with a wrong condition attached, not a new hole.
- **Correction:**
  - Line 193: "In each of them a file can go although a view of this PC held evidence against it."
  - Line 199: "For evidence from a root (T1, T3), E2 to E4 need, besides, that the root leaves ... For T2 under E4 no root is needed: the file must be the same candidate with exactly the old sizes again. Model row R7 is that case."
  - Line 802: the same distinction.
  - Say that run (iii) of S6-AGE-SEQ has no size changes. With them it would fail by E4.

### T2. EDITORIAL: "R8, no kill and no `discard`: no violation" leaves out a bound

- R8 also allows **at most one** failed write (`wfail: 1` in the script). The table (line 444) does not say so and calls R7's cause "with both".
- With any number of failing writes, and still no kill and no `discard`, it fails after 10 steps (my row Y1): the loss write fails, then the close write fails. E4 names that ("a close whose write fails too"), so only the table is wrong.
- **Correction:** "R8, at most one failed write, no kill and no `discard`".

### T3. EDITORIAL: G-A28 cannot be killed by S6-AGE-SEQ as its runs are defined

- **Plan:** the test row (line 575) and the mutant table (line 715) name S6-AGE-SEQ as a killer of "a failed write clears the dirty mark". Acceptance 2 (line 639) demands that each mutant that names the test makes it fail.
- **Observed:** I put that mutant into the r4 model.

| Run of the plan | Result with the mutant |
|---|---|
| (i) | no violation, exhausted, 132,353 states |
| (iii) | no violation, exhausted, 390,703 states |
| (iv) | no violation, exhausted, 210,408 states |

- Run (ii) has no failing write either, so it cannot find it.
- **Reason:** only (iii) has failing writes, and there a root leaves only through this PC's own retention, which never runs after a failed write.
- **Correction:** add run (v): as (i), roots may leave, at most one failing write, no kill and no `discard`. The mutant fails there after 9 steps. The r4 rule passes both assertion 2 (216,761 states) and assertion 1 (397,131 states), exhausted. Otherwise drop the claim from both tables.
- **Not a gap:** S6-LOSS holds a folder row that fails for this mutant ("the close of a run that ends `unchanged` writes the loss").

### T4. EDITORIAL: a failed write empties `due`, and then `give` runs

- In `recover`, `step` takes, writes and on failure empties `due` (line 137). `give` comes after it and answers the due keys (lines 135, 166). An implementer who stores that answer fills `due` again, against rule 2 of "When a record write fails" (line 233).
- Rule 3 still stops every unlink, so nothing is lost.
- **Correction:** `step` also answers whether the write failed, and `recover` then keeps `due` empty. S6-LOSS already states the expectation ("nothing is due").

### T5. EDITORIAL: tell the maintainer about E1 to E4

"For the PR body" (lines 874-878) has four items and none is E1 to E4. A known limitation needs its line there (gates.md, follow-up policy 1). One sentence is enough: which rare cases stay, and that a present PC uploads the data again.

### T6. EDITORIAL: a local disk with no space at all

The risk at line 809 speaks of an unwritable data folder. The common form is a sync folder and the app's data on the same full disk. If the clean-up then has an age to forget, its write fails, it answers `io` and frees nothing, each time, until some space is free. The same failure on the failing Syncs of AC6 stores no ages. Name it in the risk and in the S7 wording: free a little local space first. AC6 itself stays valid as long as the small record can be written.

## Closure of round 3 and of the advisor's changes

| Id | Result | Checked against |
|---|---|---|
| H1 | **Closed.** The take asks neither `may_count` nor the clock. It runs in `recover`, both sweep views, clean list, clean apply and `check_begin`, before the first unlink, and the loss is on disk first. All three closure tests are there | Part 3 lines 127-191; S6-SKIP, S6-USED (a) to (d); G-A21a to e; model rows R1 to R5 |
| N1 | Closed | R2, AC15, S6-I10, S6-ABSENCE, DESIGN 6 |
| N2 | Closed. `flush_base` does clear the mark before the write (rs/session.rs:346) | lines 231-234; S6-LOSS; G-A28, G-A30 |
| N3 | Closed | S6-LOSS counts inside `recover` |
| N4 | Closed | line 215; S6-SEEN-CLOCK; G-V7 |
| N5 | Closed as E2 | line 430 |
| N6 | Closed | line 100; S6-MARK-FAIL; G-M8 |
| N7 | Closed, three rows | S6-RULES-AGE (f), S6-USED (c), S6-CLEAN |
| N8 | Closed | stage 1b |
| Advisor 1 to 8 | Taken. Change 2 rests on a true reading of source: `read_objects_within` drops its batch on one failing read (rs/view.rs:698-704), so an object-by-object loop is needed and enough | Parts 2 and 3 |
| Advisor 9 to 11 | Off, one sentence each | line 803 |
| Advisor 12 to 22 | Taken | as the plan's table says |

There was no rebuttal of a round 3 finding to answer.

## The table "views of a session" and the four exceptions

**Complete against source.** I searched for every place that builds or asks for a view:

- Rust, outside tests: 2 callers of `build_view`, `run_view` (rs/view.rs:1038) and `verify_run` (rs/push.rs:1525). COMPLETE.
- Page: 7 callers of `readView` (sync/syncRun.ts:281, syncPush.ts:431, syncPull.ts:499, pullRecovery.ts:266, syncSupersede.ts:33, devSyncSandbox.ts:106 and 123). COMPLETE. The native view command is called only by `readView`.
- Native `recover` has one caller (sync/syncPush.ts:315), reached from syncRun.ts:302 and syncPush.ts:442.
- `run_recover` uses the view of the look directly before it (rs/push.rs:1716). Its own listing at line 1731 can end the call with `io`, so taking before it is right.
- Every new walk of the plan goes through `look_and_take`.

| Exception | Real? | Honestly disclosed? | Maintainer question needed? |
|---|---|---|---|
| E1 newer format or second marker | yes, I12 forbids the write | yes | No. S6-I13 or the absence rule covers it; accepted in round 2 |
| E2 a later look without a walk | yes | yes. In a publishing run the time covered lasts as long as the upload, not seconds; the plan promises no width | No. It needs a third PC that removes the root before this PC's next whole walk, and a writer that still relies on the pack |
| E3 a view or walk that ended before it read the root | yes | yes | No, for the same reason. Retention stops on `io` and `vanished`, so this PC never removes that root itself |
| E4 an unwritten loss | yes | the cause yes, the extra condition no (T1) | No. It needs two faults in a row |

In all four the words of MC-16625 still hold: an earlier Sync, at least a day before, had found the file unused for 7 days. The rest is the "not visible" class of MC-12979 item 10. Telling the maintainer is enough (T5).

## What I tried to break

- **H1 again,** with `clock`, `no-head`, `io`, `vanished`, and with only the clean-up or Check as witness: the entry is gone on disk before the root can go.
- **A root that arrives after `recover`:** before view 1 (taken before retention unlinks), between views 1 and 2 (taken, removed from `due`), after view 2 (disclosed seconds).
- **This PC's own push that relies on a due pack.** The dedupe counts an object as present only through a root in the view or an own pending pack (rs/view.rs:477-488). The published root then names the pack, so view 1 takes.
- **A failed write, then a good one, then the sweep:** still stopped (S6-I16). `replace_damaged` ends in the same `BaseStore::write` (rs/base.rs:1145-1148). `BaseStore` is built once per session; the one in rs/stage.rs:353 only reads.
- **#2908 after a failed loss write:** `commit` starts from the session's copy and clears the mark only after success (rs/push.rs:1037-1044). The begin carries the loss or stops the push.
- **Pins that come and go in the session:** a pinned pack loses its entry. When the pin leaves, the wait starts anew.
- **Half files:** whole, short and disagreeing pairs differ in the size of `.rtp` or `.rti` (rs/pack.rs, `classify_pair`), so T2 notices each change. T3 not covering them is the disclosed case of line 808 and lies inside MC-16620.
- **Clock forward, back and corrected; `lastCount` in the future; two Syncs on one day; a 30-hour session; loss of `gc` at the cap:** each delays or is disclosed.
- **Take on a folder that is downloaded anew:** only delays, since `lastCount` does not move.
- **S6-USED (a) by the calendar:** taken day 8, new day 10, ripe day 17, due day 18. The counting gaps are 7 days and 1 day, so no absence interferes.

Result: no known sequence outside E1 to E4, the risks and the rulings.

## The model

- **Assertions.** *Finding* states MC-16625 rightly: an earlier Sync, a day or more before this session, at the end of 7 days unused. It is stricter in one point, since it also wants no contrary view since the run began. *Recent use* states AC3 (7 days and 24 hours after the last sight of use) and the 8-day rule. *This Sync* is needed as the plan says: all three G-A18 mutants are found through it.
- **Actions** match the text: take before retention, retention only after a whole walk and no failed write, root bodies read first. The model applies the clean-up in the session of the list and the plan uses two sessions; the offer is judged at each list, so this hides nothing.
- **Limits** are stated honestly (line 447), except T1 and T2. Time is in whole days, so "24 hours" is bound by S6-WAIT (7 days + 23 hours), not here.
- **S6-AGE-SEQ** ensures that the shipped functions run and that the test can fail: ported events and checker only, zero justified deletes fails it, mutants of shipped code, driver switches for the callers, and the H1 trace on demand. One mutant needs run (v) (T3).

## Tests and stages

- Every changed rule has a test that fails without it. For the callers these are folder tests, as the plan says openly: view 1 S6-USED (b); view 2 S6-USED (c); clean-up S6-USED (d) and S6-CLEAN-APPLY; Check S6-CHECK-RS; order in `recover` S6-USED (e); order of write and unlink S6-LOSS.
- **The order inside 1b is right:** shape test, pure functions with the sequence test, then callers. The size sums agree with the stage table.
- **Splitting 1b is advisable, not required.** The seam is after the pure functions, the record writer and `mark` with S6-AGE, S6-AGE-SEQ, S6-MARK, S6-MARK-FAIL (the `Mark` half) and S6-KNOWN, before `recover`, retention and the sweep. Nothing calls the first half, so it stands alone.
- Parts 8, 10 and 11 and the compatibility section are identical to r3. Part 1 lost only a tag (compared section by section). I found no unlisted change of a rule.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- Dispatch 1b as two coder runs at the seam above. Benefit: the age rule is seen to fail under its mutants before any caller exists. Cost: one more hand-back.
- Say that "on disk" means what `durable` answers. A failed directory flush counts as success (rs/base.rs:1103), so a power loss at that moment is outside the guarantee.

## Simpler path (advisory)

None found beyond what r4 did. The split into take and give removes the class behind F1, G2 and H1. The remaining size comes from the kinds of files and from tests, not from the age rule. A manifest of needs per device would make the needs of other PCs visible, but it needs a new format and the same waiting time; the plan's reason for leaving it out holds.

## Evidence and artifacts

- **Read whole:** PLAN-S6 r4, S6-gate1-r3, S6-advisor-r2, Agents/mc/sync6.md, model-r4.mjs, out-r4.txt. **In part:** r3 against r4 by section, gates.md 70-125.
- **Not opened:** S6-gate1-r2, S6-gate1-r1, S6-N1, issues #2586 and #2908.
- **Source, in part:** rs/session.rs 195-624; rs/push.rs 1005-1165, 1360-1395, 1500-1560, 1700-1850; rs/base.rs 1085-1290; rs/pull.rs 80-215; rs/view.rs 160-235, 300-500, 630-730, 1020-1160; sync/syncRun.ts 225-760; sync/syncPush.ts 295-370; sync/syncSession.ts 60-104.
- **Executed:** git status and rev-parse, text searches, file comparison, and two sequential model runs with `node --max-old-space-size=512`, both exit 0: x.mjs (9 rows, 30.9 s) and y.mjs with filter `Y` (2 rows, 5.4 s). Both scripts are model-r4.mjs with one mutant switch, one size option and other rows; the rule `r4` is unchanged.

| Row | Bounds | Result |
|---|---|---|
| X1, X1b, X1c | mutant G-A28 under runs (iii), (i), (iv) | no violation, exhausted |
| X1d | mutant G-A28; roots leave, one failed write, no kill, no `discard` | violation after 9 steps |
| X2, Y2 | r4 rule, bounds of X1d, strict and brief | no violation, exhausted |
| X2b | r4 rule, as X2 with any number of failed writes | violation: E4, the close write fails too |
| X3 | r4 rule, R7 with sizes that never return | no violation, exhausted |
| X4 | r4 rule, bounds of R5, strict, views that count | no violation, exhausted |
| X5 | r4 rule, roots leave, one failed write and a kill | violation: E4 with a root |
| Y1 | r4 rule, R8 with any number of failed writes | violation: E4, the close write fails too |

- **Reused, not run again:** the 29 rows of out-r4.txt; the orchestrator's rerun of the advisor's model.
- **Not checked:** real sync clients, walk timing, Rust code (none exists yet).
- **Artifacts:** this file; %TEMP%/risu-b715/sync6/g1r4/ with x.mjs, x.txt, y.mjs, y.txt.
