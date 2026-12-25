[EDITORIAL]

# Gate 2, round 1: commit 2b of #2585 (#410 S5, PR 2) and its companion C16

Snapshot: `the ticket worktree`, HEAD 80c62b15d plus the uncommitted 2b work. `gate2-2b\tree.sha256` checked at the start and at the end: 25 of 25 OK both times.

## Summary

**2b: no SUBSTANTIVE finding.** Two EDITORIAL findings (a test-file header and one plan sentence). I found no answer that replaced something its ask did not show, no restore overwritten or published without a question naming it, no half-written store in a published root, no landed pull undone, and no crash point, single or repeated, after which the folder and this PC did not come back into step. 2c and S6/S7 can build on this state.

**C16: [APPROVE]**, no finding (section "C16").

Evidence in short: 1,220 random runs over the real modules and the test double on unchanged source, the 2b test files, C16 with its fix taken out, a check that every named crash point is really hit, and six mutants against the random runs. The limits of that evidence are under "Not checked".

## Findings

### 1. EDITORIAL: the header of `syncRun2b.test.ts` claims a mutant for every guard

`src/ts/drive/sync/tests/syncRun2b.test.ts:5-6` says a guard "is falsified by the scratch mutant named beside it". Three groups name none: S5-KEEPMINE (line 150), S5-RESTART (392), S5-STALE (672). For S5-KEEPMINE the header is also wrong the other way: `S5-impl-2b3.md` part B records 8 of its rows red before the C17 change, so they had a pre-fix base.
Closure: say "where one is named", or name them.

### 2. EDITORIAL: PLAN-S5 line 964 is no longer true

It says the rows that use `peerCommit` "look only at the moved `seq` and stay as they are". `syncPullRows.test.ts` row AS2 now uses `resave`. The change itself is right: AS2 also recovers, `peerCommit` stamps a restore, and Table R must then ask. Its assertions are unchanged.
Closure: name AS2 as the exception.

## C16 (`checkTree`), separate verdict: [APPROVE]

- The key is read once, every position that names it is still held to its own size, checksum and type, and a bad key is reported once. The de-duplicated `missing` matters: `storeRestore.ts:390` shows its length to the user.
- With the fix taken out, 11 of 12 rows fail, all with `RangeError ... appears twice in one step`. The twelfth is the check that a pulled manifest really shares keys. With it: 12 of 12. The fixture is a real pull.
- The two reads in `storeImport.ts` (`withStoredFileRefs`, `withStoredConversationRefs`): no change needed. Each record carries its workspace or conversation ids and the encoder refuses repeats, so equal bytes, and so a shared key, are not expected. By reading only.

## What was attacked

**S5-I9.** Every choice is built in `choiceFor`. `finish` keeps the recorded choice or an empty one. The facts are read again before each begin, and `publishBuild` compares the mark after each build. The random runs asserted that no tip was superseded that no answered ask had shown.

One theoretical gap, not reproduced and not a finding: on `mixed`, the named items are not in the fingerprint. A second item changed between ask and answer goes unnoticed only if this PC's data no longer refers to it. Any item still referred to changes `state`, and the question comes back.

**Table R.** All rows traced against the code and reached in the runs. `classify` also treats a store whose stamp has no readable `seq` as landed when its manifest is the target's. That is wider than the plan's text and harmless: the content equals the target, and the items are judged by value.

**Crash points.** Each begin replaces the pending in one write. Runs were killed before or after native commands, inside side-store writes, during S, at `heldSide`, and in Keep mine around its flush and begin, with further kills in later runs.

**S.** Table and state come from the record, there is no mark of its own, and there is no flush, build or wait under the hold. `finishLanded` runs in a `finally`. After `replace-failed` the hold stays closed until the restart, which is the documented S4b behaviour.

**Held stores.** The states, the entries, the build, the answers and the write-back follow plan section 4, including its rule for a store that was already unreadable when the entry was written.

**C15.** `not-bound` and `marker-not-ok` came out as themselves from `syncRun` at every call that was reached: slot list, session open, recover, record read, view, begin, committing and advance, in a pull and a push.

**C17, C18: right as settled.** C17: Keep mine consumes the only record of the pull, so what its commit wrote must be on disk first, for a landed pull as much as for a `neutral` one. A pull that never committed rightly needs no such check. C18: the choice still stands, so no table row may run; `newer` stays a stop.

**Test double against Rust.** Compared by reading for the 2b commands (`over`, `held`, `mark`, `held_side`, the phases, verify, stage clean-up): no difference that a 2b row relies on.

## Coders' readings and deviations

| Report | Point | Verdict |
|---|---|---|
| 2b1 | 1 (`resolved`), 2 (`superseding: null` when S's root is adopted), 6, 8 (`worn` offer), 9 (choice read off the begin) | accepted |
| 2b1 | 3 (repair error a stop), 4 (half store stops use), 5 (`commitDurable` only on `neutral`) | superseded by C18, part 2 and C17; the code follows those |
| 2b1 | 7 (no real `dbWriteLock`; a flush that throws under the hold) | accepted: it fails for the named defect |
| 2b2 | held store forced to `replacing`; moved value reported `changed`; write-back with `superseding: 'pending'` | accepted: the first is in the plan; the second overwrites nothing; the third touches no pending pull |
| 2b3 | MARK2 (a) cut after `pullAdvance` | accepted: before it, Table R asks instead |
| 2b3 | MARK2 (c), no-restore arm unreachable | accepted: `mixed` finishes from the stage and `worn` offers only Keep mine |
| 2b3 | R-S4B, a restore at `baseSeq` + 2 reads as the pull's own | accepted: only for a record without a mark, which no released build writes |
| 2b4 | re-read whenever anything was missing | accepted: the safe direction |

## The two noted points

1. **"Restored" after an interrupted answer to `neutral`:** accepted-limitation, already in the plan ("When that happens over a pull whose commit was never confirmed"). In my run without another sync in the folder, the next Sync finished the pull and said nothing about a restore. With another sync it does say so (row S5-FINISH (iv)). S7 should word it with care.
2. **A side unreadable at the decision and later (`null` against `unreadable`) ends as `mixed`:** known-limitation. Nothing is overwritten unasked, and both answers lead out.

## The five mutants called equivalent

X2, C13, O1, O6 and O8: **accepted**, by reading. X2 and C13: a break before a begin over a pending pull goes to `unbegun`, so `afterBroken` never sees that pair. O1: a run that ends `done` without a pull has no pull pending. O6: `pull_advance` writes base and choice together. O8: a begin without `held` leaves the entries alone, in the double and in Rust (`pull.rs:185`).

## Maintainer questions

None. No open new-risk hold.

## Non-blocking improvements

- Add one row where `syncRun` itself ends in `not-bound` and `marker-not-ok`; the repository rows stop at the mapping. My probe `probeCodes.test.ts` has them.
- Other codes a slot command can answer (`newer-slot`, `too-many`, `folder-unsupported` and others) still end as `internal`. Outside C15; worth a look when S7 writes the messages.
- A write-back that wrote but reported a failure does not reload the page. The store stays marked, and the next run releases or asks. The mutant report notes the same.

## Simpler path (advisory)

None found. The recovery, the held stores and S each answer a state that a crash really leaves.

## Checks run

All in the scratch copy with at most 5 files a run; no repository file was changed.

| Check | Result |
|---|---|
| C16 files, syncUnfinished, syncSupersede | 127 passed |
| C16 files, syncHeld, syncNative and my code probe | 117 passed |
| C16 without its fix | 11 of 12 fail with the `RangeError` |
| syncUnfinished, syncHeld, syncSupersede, syncRun2b, syncRunMarks, with every cut recorded | 304 passed; 206 cuts hit, 3 missed, all three the intended `never`. No further helper that never does its work |
| Random runs, general: 500 walks | 497 settled, 3 reports |
| Random runs, biased to unfinished pulls and held stores: 600 walks | 598 settled, 2 reports |
| Same, third set: 120 walks | 0 reports |

The biased set met 283 `restored-pull`, 79 `mixed`, 34 `worn`, 17 `neutral` and 11 `held-store` questions, 340 failed side writes and 654 killed runs.

I read all five reports; none is a defect:
- Two: the answer had named the restore and was recorded, and the kill came right after.
- One: the restore came before the pull began, not over it.
- One: another PC's sync had arrived, so the question rightly changed.
- One: a store value the person had given up with "use" was replaced by a later pull.

Earlier, smaller sets (100 walks) only served to correct the probe. Their reports were probe errors or the plan's own rule that a restore equal to the base is not named.

**How sensitive the random runs are** (120 walks per mutant): they caught a held store built from local bytes (5), a begin without the held entries (3) and S superseding tips nobody saw (2). They did **not** catch the write-back over a changed store or the `classify` mutant. The mutant that ignores the landed mark was caught once in another set of 100 and not in this one. So for those rules the evidence is the targeted rows, not the walks: the mutant report lists the landed mark (MS26) and the write-back (MS39) as killed. For `classify` it lists a neighbouring mutant (MS25a), and rows S5-RL2 and S5-RESTORE pin the rule.

**Memory rule, two starts below the floor.** My first two runs started with 7.5 GB and 4.7 GB free virtual memory, under the 8 GB the brief required: my command printed the figures but did not stop on them. Both runs finished normally. From then on a script held each start back until both limits were met, and after the coordinator's message I used the shared queue. I also stopped my own waiting scripts twice; no other process was touched.

## Not checked

- `pnpm check`, build, cargo, the full test run (by the brief). The Rust side was read, not run.
- The mutant series was not repeated; I read its report and tested six mutants against the random runs only.
- Real browser stores, a real folder and a real page reload. TypeScript against Rust is bound by the vectors only, as the plan says.
- The vector store was not part of the random runs; its rows in `syncHeld.test.ts` passed.

## Artifacts

All under `%TEMP%\risu-b715\sync5\probe-g2b`: `copy\` (source copy, restored to the snapshot; the added probes are `probeWalk.test.ts` and `probeCodes.test.ts` in `copy\src\ts\drive\sync\tests`), `edit.py`, `gated.sh`, `series.sh`, `cuts.txt`, `codes.txt`, `run1.txt`, `walk*.txt`, `m-mark.txt`, `muts.txt` and the `.log` files. The `node_modules` junction was removed with a plain `rmdir`; the shared folder is intact.
