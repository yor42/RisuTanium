[REJECT]

# Gate 1, round 3: #2585 (#410 S5), PLAN-S5.md r3

Dispatch `sync5-g1r3`. Fresh reviewer; I wrote neither the plan nor an earlier verdict.
Snapshot: branch `claude/sync5`, HEAD 34f043794b20c45b1e96631f1b8482d3a4589a7a, no application code changed. Untracked: `Agents/mc/sync5.md`, `PLAN-S5.md`, `S5-gate1-r1.md`, `S5-gate1-r2.md`. "Plan:N" is a line of `Agents/stages/410/PLAN-S5.md`.

## Summary

- **G1, G2 and G3 are closed.** The replaced mechanism holds: I found no ask whose answer is refused on unchanged facts, and no publish of this PC's data that a warning can slip past.
- **One blocking finding, H1.** "Finish that sync" on `restored-pull` and `neutral` can supersede another PC's sync that the question never mentioned. It is not a flaw of the new mechanism. The same text was in r2, and neither earlier verdict names it.
- H1 is a small correction to commit 2b (one rule, one test arm, one mutant). It does not touch PR 1 or commit 2a.
- **PR 1 is still safe to merge alone.**
- This is the third consecutive substantive reject, so gates.md requires the senior advisor before a fourth revision. The advisor's question can be narrow: H1 only.

## Findings

### H1. SUBSTANTIVE. "Finish that sync" silently supersedes a competing sync the person was not shown

- **Classification:** defect. **Follow-up class:** blocks-merge (PR 2, commit 2b).
- **Contract:**
  - MC-12979 item 17: with competing newest syncs, every "use <PC>'s sync" choice is offered.
  - DESIGN 5.3 step 9 (DESIGN:421): the pull is re-run "under the recorded choice **when there is one**".
  - MC-16031 offers to finish that sync. It does not say that finishing settles a competition.
  - The brief's failure scenario: another PC's data silently superseded after an answered question.

**Failure sequence**

1. This PC (base B, unchanged) fast-forwards to T, the only tip. The pull has no recorded choice. It is killed, in any phase.
2. A third PC that is still at B publishes V. The tips are now T and V.
3. The person restores a backup on this PC, then presses Sync.
4. Row R2, R7 or R9 returns `restored-pull`. T is an ok root, so the ask has `finish` and no `use` (Plan:192, 601). Nothing in `SyncAsk` says that V exists: `use` is empty, V is not in `unreadable`, and the list covers only the pull target (Plan:717). The tip ids are inside `key`, which is not shown.
5. The person answers `finish`. The pending has no choice of its own, so the run uses "a fresh Theirs choice" (Plan:601).
6. Item 3 of 2b and E1 define that choice: "S exists when there are two or more tips", and X is "the other tips" (Plan:236, 623). So S has parent T and supersedes V.
7. After the landing S is published. V is no longer a tip. The third PC has base V and no local change, so row T6 pulls S over it with only a notice.

**A worse variant.** T need not be a tip any more: `finish` needs only an ok root (Plan:451). If another PC has continued T as U while V competes, "the other tips" are U and V. S then supersedes U, which is newer than the sync the person asked to finish.

- **Expected:** `finish` completes the pull of T. Any other current tip stays a tip, and the next Sync asks about it with the full list, or fast-forwards to U.
- **Predicted:** the data in V, or in U and V, is superseded in the folder and replaced on the other PCs, although nobody was told it was there. Afterwards it survives only in those PCs' restore points and until clean-up.
- **Scope:** `finish` on `restored-pull` and `neutral`, without a recorded choice, with two or more current tips. The "own root is damaged" clause of E1 has the same effect with the single tip U.
- **Not affected:**
  - `finish` under the pending's own recorded choice, which names only losers the person saw.
  - R3, which resumes only when T is the only tip.
  - `use` on lists that show each tip.
  - `mixed`, which starts no new choice.
  - Keep mine over every current tip, which DESIGN:421 rules.

**Evidence**

- Read: the plan lines above. `begin_pull` accepts any ok root as target (`src-tauri/src/sync_folder/base.rs:489-526`, `src/ts/drive/sync/syncPull.ts:468-471`), so no lower layer stops it.
- Executed: a probe on the real `tipsOf` (`src/ts/drive/sync/tips.ts`). With T and V as tips, adding S (parent T, superseding V) leaves only S. With U above T, tips U and V become only S.

**Why the planned tests miss it:** S5-FINISH (Plan:860) has no second tip. S5-GONE-USE covers only a target that is gone. No mutant touches the choice `finish` records. The sweep checks whether an answer acts and whether a warning is shown, not whether the answer decides about something the ask does not show.

**Closure condition**

1. The plan states which choice `finish` records. Without a recorded choice of the pending, no root is published that supersedes a current tip the ask did not name. The smallest form is `snapId: null` and an empty X. A recorded choice is reused as it is.
2. S5-FINISH gains two arms: (i) target T and a later competing tip V; (ii) T continued as U, with V competing. Each covers `restored-pull` and `neutral`. After `finish`, T is the base, no S is published, V (and U) are still tips, and the next Sync asks `competing` with one `use` per tip.
3. A mutant that builds the choice of `finish` by the E1 rule turns these arms red.

### EDITORIAL findings

- **E1. The `interrupted` notice would be false after a dropped Theirs choice.** Plan:228 defines it as "the last sync was interrupted before it changed anything". D9 also sets it when an S choice is dropped (Plan:164, 635, 637). There the pull has landed and this PC's data was replaced. S7 has only the boolean and cannot tell the cases apart. Leave the notice out for a dropped S, or give it its own value.
- **E2. S5-I1's list of writes before an ask is incomplete** (Plan:749). R10 writes items before `worn` or `mixed`, R6 records the landing, and D9 can write repair packs before `competing`. The behaviour is right.
- **E3. The DESIGN amendments leave one out** (Plan:725). They list the repair before S and the end of the run when S fails, but not that the choice is dropped when t cannot be completed.
- **E4. The first-push limit gives the wrong reason** (Plan:230, 1009). A plain first push that was killed does hold a `pending.mark`, so there is something to compare with. The plan chooses not to compare it. The result is acceptable: the folder is empty and nothing is superseded.
- **E5. S5-KEEPMINE (iii) needs a bucket item, not a leaf.** `planCommit` compares a leaf's length only when the same leaf is named twice (`pullCommit.ts:374-381`). A length mismatch stops the pull only for an asset, inlay or side (`syncPull.ts:634-647`).

## The brief's questions

### 1. G1 to G3

| Finding | Result | Checked against source |
|---|---|---|
| G1 | Closed | No check runs before the classification. Every `missing`, `damaged` or `invalid` stop comes before `pullCommitting` (`syncPull.ts` prepare and additive phase; `planCommit` at `pullCommit.ts:551`, before line 586), so the drop is always allowed (`base.rs:665-673`). The three malformed arms and MS63 are present |
| G2 | Closed | T1 asks over a kept choice. `mine` is one begin with a choice, which skips preconditions 2 and 4 (`push.rs:1288-1290`). The crash before the begin leaves the choice; the crash after it leaves an answered one |
| G3 | Closed | The run ends with `superseding: 'pending'`. The removed end-of-run drop applies to no result. S5-S-FAIL has the second failure with two tips and with one |

### 2. The replaced mechanism

It holds.

- **Same ask.** I followed each member of `key` for a pull that breaks before its begin, behind it, over a kept choice, over a landed pull and over a damaged record. In each case the next run computes the same key, because the ask is formed after the drop and a second build.
- **Broken pull.** One rule is right for R3, T5, `use` and `finish`. A same-id `finish` that breaks before its begin must not drop the older pending. The text says so. The code cannot tell this from the snapId alone, so `pullPrepare` has to report whether it began. An implementer can settle that.
- **Warnings.** T1 and T4 are the only rows that would push, and both ask. A kept choice always brings its warning, so Rust's `needs-choice` cannot be met.

### 3. The sweep

- **A (asks).** 16 of 16 match the type in the interface and the tables. Each acts on unchanged facts. H1 is outside its three questions.
- **B (publishes).** Complete. I found no further place that writes a root without a question. The repair of t before S falls under the own-tip row.
- **C (crashes).** The pairs listed are right. Three are missing from the table but covered elsewhere: commit then `pull_landed` (H2, R6), the begin that replaces a landed pull (named limits), and the write-back then its record (2b item 4).
- Add a fourth question to the sweep: does an answer decide about anything the ask does not show? H1 is the one case I found. Keep mine over tips that are not listed is ruled by DESIGN:421 for `mixed` and `neutral`.

### 4. Parts r3 added

| Part | Result |
|---|---|
| Mark handed on in N26 and N27 | Sound. It is taken only when the record has none, so it never hides a restore. A later landing or advance replaces it |
| N35 | Sound. `hash_assets` writes nothing (`push.rs:660-681`), `fail` clears the open pack, and `Begin` and `RepairBegin` already leave `Failed` (`push.rs:108,117`) |
| Repair of t before S | Sound, and needed. Executed: a pull lands although the folder lacks an asset this PC already held; `repairOwnTip` over the new base puts it back. With the asset removed here too, it reports `gone: 1` |
| R12 after a second R11 test | Sound. The next run would test R11 first |
| `interrupted` as a notice | Sound as a rule; see E1 for its wording |
| Mark compared once, after the build | Sound. A restore inside the begin is still named by the next Sync, because the record keeps the older stamp |

**The dropped choice is not a new product decision.** DESIGN 5.1.2 step 7 (DESIGN:365) already drops the choice and asks once more when t is gone. MC-16034 does the same for a picked sync that is broken before the landing. A t that neither the folder nor this PC can complete is the same case. Nothing is lost, and Keep mine or another "Use" ends it. One cost: a pack that is only late in arriving counts as gone when an edit has also removed the object here, so the person is asked although waiting would have helped. E3 asks for the record.

### 5. Tests, consistency, PR 1

- **Tests and mutants** would detect regressions of G1, G2 and G3 and of each r3 addition. MS1 to MS73 are all assigned to a stage. The gap is H1.
- **Consistency:** the common part and the stage sections agree, apart from E1 to E3.
- **PR 1 alone:** safe. The new commands have no caller. Three live commands change:
  - `push_advance` also stores `base.supersedes`, which the same PR's parser reads.
  - `pull_landed` without a mark removes a member that nothing has written yet.
  - `hash_assets` works after a failed verify. The current push then goes on to the superseding push, as it already does on a store without literal assets.
  - The only callers are in the development sandbox (`devSyncSandbox.ts`). Read only; I ran no cargo.

## Maintainer questions

None. MC-12979 item 17 and DESIGN 5.3 step 9 decide H1.

## Non-blocking improvements

1. **A damaged index of one of this PC's own pending packs makes every verify fail, for good.** `verify_run` fails on `Pair::Damaged` (`push.rs:1431`), and each push begin hands the same packs on (`base.rs:442-445`). This exists today for ordinary pushes. Under r3 it also makes S fail at every Sync, and D9 then ends every run before any pull or question. It needs real damage to such a file, and no data is lost. Not handing on a pack whose index reads damaged would end it; otherwise name it as a limit and file a follow-up. Read only.
2. **Let an ask say that other current syncs exist** when it offers no `use` for them (`restored-pull`, `neutral`, `mixed`, `worn`). Keep mine supersedes them, and S7 has nothing to show. Cost: one field.

## Simpler path (advisory, MC-777)

For H1: `finish` should mean only "complete the pull that is recorded". Then it never builds a superseding root, and the fresh choice needs no X at all. This removes a rule instead of adding one.

H1 has no common cause with G1 to G3. Those came from deciding before the run had reached its own conclusion. H1 comes from reusing the E1 rule, written for a list that shows every tip, on an ask that shows none. No rewrite is needed.

## Evidence

**Executed**

- `git log -1`, `git status --short`: snapshot as above, unchanged after my work.
- `vitest run --config <probe>/vitest.probe.config.mjs --maxWorkers=2`, vitest 4.1.12, exit 0, 2 files, 3 tests passed. My first run of the repair probe failed because the probe did not pass the test key derivation; I corrected the probe.
  - `repair.probe.test.ts` (2 tests, TypeScript fake of the native side): a landed pull over a folder that lacks an equal asset, the repair, and the `gone` case.
  - `finish.probe.test.ts` (1 test, the real `tipsOf`): the tips after S. The roots are hand-made id lists. It shows the tip rule, not a whole `finish` run, which does not exist yet.

**Read**

- The whole plan, both earlier verdicts, `Agents/mc/sync5.md`, DESIGN sections 0, 2.3, 4, 5 and the S5 rows, and MC-12979 item 17.
- Rust: `base.rs`, `push.rs`, and parts of `pull.rs`, `view.rs`, `session.rs` and `pack.rs`.
- TypeScript: `syncPush.ts`, `syncPull.ts`, `pullCommit.ts`, `pullRecovery.ts`, `syncView.ts`, `tips.ts`, `localState.ts`, parts of `baseRecord.ts` and `syncTable.ts`, the store2 stamp and commit code, and parts of the native fake and its tests.

**Relied on from the earlier verdicts:** every tree-replacing route stamps the commit key; held stores; rule (b'); N25 and N28 to N34.

**Not run:** cargo, `pnpm check`, builds and folder-wide vitest, as the brief's RAM rule requires. The planned tests and mutants do not exist yet.

## Artifacts

In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g1r3\`: `repair.probe.test.ts`, `finish.probe.test.ts`, `vitest.probe.config.mjs`, `out.txt`. Nothing in the repository was changed.
