[REJECT]

Gate 1, round 1. Plan `Agents/stages/410/PLAN-S5.md` (r1a), ticket #2585 (#410 S5). First substantive reject.

The mechanism holds: the two begins with `over`, N29, superseding root S, rule (b'), Table R and held stores all survived the attempts below. Four defects need a revision. F1 is the serious one: after a real `.bin` restore with nothing pending, the plan still publishes the restored data without asking. The other three are small text and row changes.

Short names: PLAN = the plan, DESIGN = `Agents/stages/410/DESIGN.md`. All line numbers are at 34f043794 (plan and rulings as in the working tree).

## Findings

### F1. SUBSTANTIVE. A `.bin` restore on a bound PC is not recognised when nothing is pending

- **Classification:** defect. **Follow-up class:** blocks-merge.
- **Governing contract:** MC-12979 item 11 ("After a .rtb/.bin restore on a bound PC. Name it and ask"; "then asks before publishing it as the new latest"); PLAN AC3 (line 607, DESIGN A12); MC-16032 (one question naming both).
- **Reachable state:** a bound PC with a synced base, an intact table and nothing pending. The user restores a `.bin` whose content overlaps what the PC holds (an older backup of the same library is the usual case), then presses Sync.
- **Expected:** the next Sync says that a restore replaced this PC's data, and asks before publishing.
- **Predicted:** PLAN line 100 keeps `restoreSignal` as the only restore test when no pull or choice is pending, and line 378 sets `warnings.restored` from it. That signal needs zero table hits (`src/ts/drive/sync/syncTable.ts:170-172`; its comment says "A restore mints every unit key again"). That is not true of a page `.bin` import: `src/ts/storage/store2/legacy/importTree.ts:164-168` says "a page import always reuses by content", and `importCarry` (same file, 588-597) keeps the base's unit keys. So hits > 0 and the signal stays silent. Then:
  - T4 pushes the restored data with no question.
  - T5, T6, T7, T8 and T10 ask, but never mention the restore.
  - The argument for not testing `theirs` choices (line 139, "the next classification names the restore") and the limitation at line 806 rest on the same signal.
- **Executed evidence:** a scratch test imported `upstream-full.bin` through the real `importLegacyTree`, recorded its table, then imported an edited backup of it (first character renamed, second removed).

  | Second backup | Table size | Eligible | Hits | Signal fired | `replaced` stamp changed |
  |---|---|---|---|---|---|
  | `upstream-full.bin`, edited | 25 | 15 | 10 | no | yes |
  | `fork-full.bin`, edited | 25 | 13 | 8 | no | yes |

- **Same failure by source reading, not executed:** an in-app restore point (`src/ts/storage/store2/restorePoints.ts:201`) brings back a retained manifest with its own unit keys. PLAN line 88 counts it as a restore.
- **Not affected:** `.rtb` restore, which mints new keys (`src/ts/drive/rtbRestoreInstall.ts:416`).
- **Why the tests would pass on this:** line 632 says a commit with `label: 'import'` "is what `.rtb` and `.bin` do". The label only sets the stamp. If the fixture mints new keys for every unit, S5-WARN (670) passes although a real `.bin` import is missed.
- **Affected scope:** H2, Table D line 139, Table T T4 to T10, Warnings, 2a line 378, limitation line 806, S5-WARN, and a new mutant.
- **Closure condition:** a test imports a `.bin` with overlapping content through `importLegacyTree` (or the stream importer) over a synced base with an intact table and nothing pending, and asserts hits > 0. The next Sync returns `publish`, or the tip ask with `restored: 'yes'`, and writes nothing. A second arm does the same for an in-app restore point. Both fail when only `restoreSignal` is used.
- **Possible fix (not required):** store the current store mark in `base` at `push_advance` and `pull_advance`, and compare it here. The stamp did change in both executed cases. A record without the member falls back to `restoreSignal`.

### F2. SUBSTANTIVE. The first answer to an ask that carries `interrupted` is always refused

- **Classification:** defect. **Follow-up class:** fix-in-this-PR.
- **Governing contract:** PLAN line 344 and AC19 (an answer is refused only when the situation changed); AC10 (DESIGN A28).
- **Reachable state:** a join pull is killed before its commit and a chat is then added. Sync takes R4: `pull_drop`, then ask `join` with `interrupted`. The user answers.
- **Expected:** the answer acts, because nothing changed.
- **Predicted:** `key` includes "the warnings" (line 344). `interrupted` exists only in the run that performed the `pull_drop` or `choice_drop` (D9, R1, R4, R8; lines 134, 147, 150, 154). The answering run runs the front half again on a record with nothing pending, finds no `interrupted`, forms another key and returns the ask again. The user must answer the same question twice. The same happens after D9 drops an invalid choice (the outside-tip arm of S5-THEIRS2).
- **Same class:** line 467 returns Table T's ask with "`restored` as it was" after `pullDrop`. The next run cannot recompute that value, as line 806 itself admits. The answer is refused and the second ask no longer names the restore. The F1 fix would settle this half.
- The plan solved this problem for `broken` (`fingerprint.broken`), but not for these warnings.
- **Affected scope:** line 344, line 467, S5-STALE (679). S5-STALE lists only changed situations.
- **Closure condition:** a row answers an ask carrying `interrupted` (from R4 and from D9) with nothing changed, and the answer acts in that run. Another row does the same for the ask of line 467. A mutant that puts the carried warnings back into the comparison turns them red.

### F3. SUBSTANTIVE. Stage 2a never says that a pull over a kept Publish choice needs `over`

- **Classification:** defect. **Follow-up class:** fix-in-this-PR.
- **Governing contract:** the plan's own rule that a stage section stands alone for its coder; MC-16032 (the question after a restore must be answerable); N26.
- **Reachable state:** on `diverged` the user chose Mine; the push was killed before its root; the user restored a backup. Sync takes D9, which keeps the pending and continues to T5, ask `diverged` with `restored`. The user presses "Use <device>'s". A second path is a restore that leaves this PC equal to its base: T5 then pulls without asking.
- **Expected:** the pull begins and replaces the pending push in one write.
- **Predicted:** `pull_begin` without `over` answers `needs-choice` (`src-tauri/src/sync_folder/base.rs:478-480`), and TypeScript refuses earlier (`src/ts/drive/sync/baseRecord.ts:315-317`, called at `syncPull.ts:464`). Nothing changes in the record, so every later "Use" fails the same way.
  - The 2a section names `over` for a damaged record (line 349) and for Mine over a pull pending (line 390), never `over: {kind:'push', snapId}` for a pull.
  - The only hint is line 137, in the common part, and it does not name `over`.
  - The 2a status table lists `needs-choice` for push only (line 416). Its pull row has neither `needs-choice` nor `pull-pending`.
- **Affected scope:** 2a lines 352, 392, 396 and 411-416; S5-CHOICE-RESTORE (668), which tests Publish only.
- **Closure condition:** 2a states that every `pullPrepare` started while a push with a kept `choice` is pending passes `over: {kind:'push', snapId}`, for the answered pull and for the pull without a question. S5-CHOICE-RESTORE gains both arms, each ending with the target as base and no pending. A mutant that omits `over` turns them red.

### F4. SUBSTANTIVE. Table T has no row for a first push whose verify failed

- **Classification:** defect. **Follow-up class:** fix-in-this-PR.
- **Governing contract:** H7 ("First matching row wins; each has one outcome"); this PC's own verify-failed roots are ignored before anything else (`src/ts/drive/sync/tips.ts:8`, `publishCheck` at 63-64; Rust `preconditions`, `src-tauri/src/sync_folder/push.rs:1291-1293`).
- **Reachable state:** the first Sync into an empty folder ends `verify-failed`. The record has no base, one id in `verifyFailed`, and that root is still in the folder. The user presses Sync again.
- **Expected:** another first push that supersedes the failed root, which today's code and Rust both allow.
- **Predicted:** no row matches when that root reads ok. T1 needs "no root at all", T2 needs damaged roots, and T3 needs a tip, which Table T has removed. If the root reads damaged, T2 asks `join` about an unreadable sync that is this PC's own failed attempt. Taken literally, the PC either stops `internal` on every Sync or asks a false question.
- **Affected scope:** T1, T2 and T9, in the common part and in the 2a copy; S5-CASES (655), which tests the table as written and would not expose the gap.
- **Closure condition:** the tables say that own verify-failed roots, in any state, are removed before T1, T2, T9 and `unreadable` are judged. S5-CASES gains base null with only an own verify-failed root, reading ok and reading damaged. Both give a first push.

### E1. EDITORIAL. The list of existing tests that change is incomplete

Line 719 names `pullRecovery.test.ts` r2 and r3, and says everything else stays green unchanged. The shared helper `unitEdit` commits with `label: 'import'` (`src/ts/drive/sync/tests/syncNativeFake.ts:2019-2041`), so it stamps a restore (`src/ts/storage/store2/commit.ts:697`). Under the plan, r4 (d), "a unit edit after the landing does not stop the finish" (`pullRecovery.test.ts:265`), reaches R9 and asks `restored-pull`. The behaviour is right; the fixture is not an ordinary edit. Say that `unitEdit` must become an ordinary save, and list r4 (d). S5-RL4 ("one chat edited") and the edit arms of S5-RESTORE must not use it as it stands, or they test a restore.

### E2. EDITORIAL. D9 in 2a reads "not `ok`" where Table D says "missing"

Line 352 warns `table` when the base table "is not `ok`". An interrupted join Publish has no base, so its table is `none`, which that wording counts as a warning. S5-CHOICE ("join Publish the same") would expose it. Write "missing or damaged, with a base set".

### E3. EDITORIAL. One known limitation is not named

A plugin that writes to a half-written store between the crash and the first Sync after it cannot be told from the half write, because `at` is recorded only at that Sync. The write-back or the finish then overwrites it without the MC-16039 item 1 question. The accepted design already has this window (DESIGN 835). Add it to the plan's limitations.

## Maintainer questions

None.

## Non-blocking improvements

- **MS25** (`>` written as `>=`) goes red only if a row pulls from a base commit that itself carries the stamp (`stampSeq == baseSeq`), for example a second pull right after a landed one. S5-RESTORE does not list that arm.
- **`record-full` reserve:** say that the 512 KiB also covers the `failed` counters written after landing.
- **N31:** the aside copy should copy the whole file, not capped bytes, because a record over 8 MiB is also "damaged".
- **`empty-publish`:** say what its fingerprint key holds, since its case differs from `join`.

## Load-bearing claims checked and found correct

By source reading, except where marked as executed.

1. **Restore stamp and window.** Every tree-replacing route stamps, and ordinary saves carry the stamp. A pull's own commit is at `baseSeq+1`, or `+2` for a bulk commit. An abandoned bulk marker adds no stamp. The tests for a pending pull, a landed pull and a recorded choice hold. Only the case with nothing pending fails (F1).
2. **Tables D, R and T.** Table R gives one outcome per state and fits the commit protocol. The "impossible" combination under Table T is impossible. Apart from F1, a pull without a question starts only when L is false. Table T is complete except for F4.
3. **N25 to N34.** They fit `base.rs`, `push.rs` and `pull.rs`: one write per transition, stage deletion after the write, optional members that leave old records unchanged, and `verifyFailed` rules respected. An exact marker-copy rule already exists in `sink.rs`.
4. **Publishing S.** `push_begin` with a choice skips preconditions 2 and 4, and `push_prepare` takes an explicit state. S therefore needs no flush and no build, and `base.state` from the record is the right value.
5. **Held stores.** Only the started side can be half written. The `{target, at}` entry, `held` in the begin's own write, the N29 release and the write-back order hold, apart from the window in E3.
6. **Fingerprint.** Changes made while the dialog is open are caught for `use`, `finish` and `synced`. `mine` includes later edits on purpose. The one answer that loops needlessly is F2.
7. **Rule (b').** Putting `verifyFailed` ids first is required by `push.rs:390` and does not break DESIGN 0.6. Taking one id per loser in turn keeps every loser's own id ahead of its history.
8. **Tests on wrong code.** S5-RL1 to RL4 should fail on 34f043794 for the reasons given. I did not run them; they do not exist yet. The weak rows are named in F1, F2, F3, F4 and E1.
9. **Stage sections standing alone.** They do, except for F3.

## Simpler path (advisory)

- **One restore test.** A store mark kept with `base` would replace the unit-key signal for records that have it. The nothing-pending case would then work like the pending ones, and it closes F1 and half of F2.
- **Fingerprint on facts only.** Leave out notes about what the previous run did. This closes the rest of F2 with less code.
- **Held stores.** None found that is clearly smaller and still satisfies MC-16030 and MC-16039 item 1.
- **Size (about 11,600 lines).** It comes from the rulings and their tests, not from a needless mechanism. The two-PR split already limits each review.

## Evidence

- **Snapshot:** worktree `C:\Projects\RisuTanium\.claude\worktrees\sync5`, HEAD 34f043794, plus the untracked `Agents/mc/sync5.md` and `Agents/stages/410/PLAN-S5.md`. `git status --short` shows only those two files after my runs.
- **Executed:** `node node_modules/vitest/vitest.mjs run --config <scratch config>`, 1 file, 2 tests passed. It used the real importer over a memory backend with the synthetic fixtures. It did not run the sync code end to end, so "T4 pushes silently" is the plan's rule applied to a measured `fired: false`.
- **Not run:** the full suite, `pnpm check` and cargo. There is no implementation yet.

## Artifacts

All outside the repository, in `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g1r1\`: `vitest.probe.config.mjs`, `restoresig.probe.test.ts`, `out.txt`, and a `.vite` cache.
