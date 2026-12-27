[EDITORIAL] 84d37d9c2847594407a0d914b8522083204f7b86

Gate 2, round 1, PR #3084 (two age options, #2587 / #410), base `origin/main` at `c4dcfc307`. Clean tree.

## Summary

- The code does what the plan and the Gate 1 corrections say. I found no path that deletes a used pack, loses a record write, or fails a Sync that worked.
- Whole packs can only go later than on `origin/main`. Half files and temps can, in one rare case, go one Sync earlier, still inside the waiting rule (E1). No data is lost by it, but the PR body and the plan say it cannot happen.
- Three EDITORIAL findings, all in words. No code behaviour has to change. No SUBSTANTIVE finding, no new-risk hold, no Maintainer question.
- CI at my last look: the Rust check on this commit passed; the page's unit-test shards were still running. Merge still waits for them.

## Findings

### E1. EDITORIAL, fix-in-this-PR: "The change only ever makes a delete later" is not true for half files and temps

- **Source:** `first_look` puts what `give` added into the record in memory only (`record.keep`, no flush). New: `adopt_view` calls `step`, whose write closure (`keep`, then `flush`) writes the whole record. So the gains of this session's first look (`ripeAt` of a half file, `lastCount`) reach the disk together with the loss.
- **Steps:**
  1. A Sync finds a half file unused for 7 days and sets `ripeAt`.
  2. A second look lists another PC's new root, and at least one whole-pack age is lost, so the record is written.
  3. The run ends by a kill, a reload or a `discard` close before any other record write.
  - On `origin/main` the finding is lost, and the half file goes one Sync later than it does now.
- **Likelihood:** rare. **Loss:** none. A Sync that counted really made the finding, and 24 hours still have to pass (MC-16625). `push_begin` and a loss in the sweep's views already store gains the same way.
- **Where it is claimed:** PR body, "What and why"; `PLAN-S7-AGES.md`, Summary ("a delete can only come later") and "Why neither option can make a delete earlier".
- **Smallest correction:** in the PR body, "Unused whole packs can only go later than before. The waiting rule for half files and other PCs' temporary files does not change." One line under the plan's corrections. No code change.

### E2. EDITORIAL, fix-in-this-PR: `DESIGN.md` section 6, "Age (MC-16625)", claims more than a later look does

- **Source:** the bullet now says "no walk or later look since showed otherwise". `adopt_view` returns early when `unread` is false. A later look that shows other sizes, or shows the pack gone, but no unread root, therefore takes nothing. The model leaves this out on purpose: `checker_sees` skips the size check for `Look::NoWalk`.
- **Consequence:** none in behaviour. Every sweep and clean-up walks again and compares the sizes before an unlink. A later reader could rely on a rule that is not there. The bullet above it and row M15 are right.
- **Smallest correction:** "and no walk since showed otherwise, nor did a later look list a sync the run had not read".

### E3. EDITORIAL, fix-in-this-PR: the header of `gc.rs`

- "The run's views are taken through `adopt_view` alone, so none can show a new root and keep the ages that root may speak against" is absolute. Three views do keep them: the first view of a session (judged next by `recover`), one stopped by `hands_off`, and one whose loss could not be written (disk only). The comment of `adopt_view` names the first and the last.
- The same edit left one line far longer than its neighbours.
- **Smallest correction:** "so no view after the first walk can ..., unless a newer format or a second marker forbids to write", and wrap the line.

## Non-blocking notes

- `PLAN-S7-AGES.md` and `S7-AGES-gate1.md` cite `S7-D13.md`, which is not on this branch or on `main`. It is on the branch of PR #3074 (`a5641d346`). I read it there: 0 `io`, 0 `vanished`, 0 new roots; 21 of the 32 timed Syncs uploaded and could show it. The PR body's "neither case in 21 Syncs" fits.
- The PR body's box "Independent review" is still open, as it should be.

## Answers

### 1. Does the code do what the plan says? Yes.

**Earlier or wrong delete**
- `take` has one new condition, `all_named`. It can only add removals, and only for `candidate.whole`.
- `due` is filled only by `first_look` and shrunk by `step`. `delete_due` also needs the entry in the ages of its own walk. The clean-up needs `is_due` on an entry.
- If the lost ages leave `due` empty, the second view of the sweep is skipped and no file goes.
- Retention reads no ages. Its only new input is `write_failed`, which stops it.
- The one timing difference is E1.

**Exemption of the own root**
- `own` is the id from `begin_verify`: this session's push, or the one `run_recover_at` adopted. An adopted root stands in the view that `first_look` has just walked.
- Its packs are pinned at that first look through `pending`, or were made later. `give` runs once a session, so they have no age.
- `PushMachine::published` holds only the packs of the current attempt. That is enough for the same reason.

**Record writes**
- `load_base` in `adopt_view` reads nothing new: both callers have loaded the record before.
- `BaseLog::commit`, `commit_prepare`, `commit_advance`, `commit_pull_advance` and `write_record` change the record in memory only after their own write succeeded. The new flush therefore never stores a step that failed.
- A failed flush leaves the record dirty and `due` empty, and sets `write_failed`.
- A session whose writes are stopped writes nothing, and `run_sweep` answers `io`.

**A Sync that worked**
- `adopt_view` returns nothing, so no caller can fail on it. `write_failed` is read only by the sweep and the clean-up.
- After a reload during a walk the slot stays busy until the lease ends, so no second session writes at the same time.

### 2. `adopt_view`

- It is the only production caller of `RunView::adopt`. The other calls are in `tests_view.rs` and `tests_later_look.rs`.
- `build_view` has three production callers: `run_view` and `verify_run`, whose views go through `adopt_view`, and `fresh_view`, whose users all walk (`look_again`, `look_only`).
- **`replace_bad` after `adopt_view`:** same order as before. `listed_facts` does not read `bad`, so the take does not depend on it.
- **`persist_view_state` after `adopt_view`:** right. `seen` and `bad` only make the record dirty again for the next write. For a newer view it still returns early.
- **Time:** `run_view` passes its own argument. `run_verify_with` passes `now_ms()`, the value it passed before. A clock that jumps can only make `take` remove more.
- **Page order** (`syncRun.rows`, `pushInSession`, `syncCheck.check`): no second view comes between the first view and `recover`, except with a damaged record. Then there are no ages.

### 3. Is everything still freed? Yes, when no event happens.

| Path | Result |
|---|---|
| Uploading Sync, also with an adopted push first | The first whole walk fills `walked`, the own root is exempt for good, `due` is untouched. T3 frees both packs |
| Pull; superseding root after a pull | Known roots only, so nothing is taken. No sweep, as before |
| Clean-up | Walks each time. After an early end, damaged files are offered again at once (T13); whole packs wait again, as planned |
| Check | `run_begin` fills `walked`; its later looks take only for a new root |
| This PC's own retention | It unlinks between two listings, so the second view neither lists the root nor counts it as gone |

### 4. Do the tests bind the rules? Yes.

**Evidence copy.** `gc.rs`, `view.rs` and `push.rs` in `rt\tree` differ from this commit only by the switches of `mut.mjs`. Every other file of `sync_folder` is equal apart from line endings. The program in `build.log` is newer than those files. The second commit of the PR changes only the plan document.

**Switches.** I read each one. All are the mutants they claim to be. `PRE` is the old behaviour: no take in a later view, early end and gone root ignored.

**Failing tests.** I read the first panic of every mutant log. Each fails at the assertion that states the rule. Examples:
- A1b: the second Sync deletes 2 packs instead of 0 (T7).
- B2: the ages are still on disk directly after the verify (T4).
- B5b: the ages are gone after the look that follows the verify (T3).
- B10: `the Sync goes on: io` (T5).

A1c is bound only by its unit row, and B4 and B11 only by the diagnostic T10. The plan says so.

**Run by me**, with the already built program and no build:

| Switch | Result |
|---|---|
| none | 143 passed |
| `PRE` | 14 failed, the same names as in `RESULT.md` |
| B2 | 2 failed |
| B5b | 1 failed |
| A5look | 1 failed |
| GA21c | 3 failed |
| none, model alone | 8 passed, state and delete counts equal to the plan |

**The model.**
- It now counts every kind of view it has: whole walks, early ends before and after the trees, clean-up, Check's begin, the second look and the look of the verify. `BASE.level` has all four bits, and `TWO` and `ONCE` inherit them.
- `LISTED`, `cov`, `key_of`, `Rules::new` and `Rules::facts` fit together, and the state uses 59 bits.
- The switch `NoTake::Later` gives a violation.
- It does not have every view of the app: no second "second look" in one phase, no later look of Check, no `root_gone`, and no sizes in a look without a walk. The first two run the same `adopt_view` transition; T8 and T11 bind `root_gone`. No finding.

### 5. Records

- `DESIGN.md` M15 and "Taking and giving ages" match the code. "Age" needs E2.
- The pointers in `PLAN-S6.md` and `STAGE_HANDOFF-S7.md` are right.
- The comments of `take`, `Candidate.whole`, `Facts.root_gone`, `run_view`, `close_with` and the changed tests match the code. The `gc.rs` header needs E3.
- PR body: E1. Its "2345 tests" is confirmed: run 52108364943 at `f17efdad7`, 2345 passed, 0 failed, 9 ignored, the new tests included.

## Carried limits, checked and not findings

- **E1 and E4 of `PLAN-S6.md`:** unchanged.
- **E3 of `PLAN-S6.md`:** stays where no walk began.
- **MC-16620, MC-16624, MC-16625:** half files, temps, strays, `rts:` and `rti:` entries keep their ages in both options.
- **MC-350:** the record keeps its shape.

## Not checked

- I built nothing. The other mutants were judged by their switches and logs, not run again.
- `retention::plan`, the Windows sink, and `mark.rs` beyond reading it.
- Whether a busy real folder meets the new events more often than D13 did.
- The unfinished CI jobs.

## Artifacts

- This file.
- Logs of my runs: `C:\Users\yoonc\AppData\Local\Temp\risu-b715\syncui3\gate2-ages-scratch\` (`base`, `PRE`, `B2`, `B5b`, `A5look`, `GA21c`).
- No repository writes.
