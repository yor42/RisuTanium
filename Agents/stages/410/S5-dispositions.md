# #2585 (#410 S5): orchestrator dispositions, 2026-12-24

| Matter | Disposition |
|---|---|
| Third consecutive Gate 1 reject | `S5-advisor-r3.md` followed in full: patch, no rewrite. The product simplification gates.md asks to offer at the second reject was offered only after the third; the answer is in MC-16031 ("Confirmed") |
| Keep mine on `restored-pull`, `neutral`, `mixed`, `worn` over tips without a "Use" | Settled by DESIGN 5.3 step 9; the ask now lists those tips |
| Expensive-to-reverse challenge | Not warranted: folder format unchanged, record members local to the device, no released caller. The advisor agrees |
| Damaged index of an own handed-on pack | Known limitation, no data loss; one follow-up issue aimed at S6 (text in PLAN-S5 "Open items"), filed with PR 1 |
| r4 reading 1, second confirm of MC-16036 | Accepted. Checklist item C1 |
| r4 reading 2, `neutral` and `mixed` without a device name once that root is gone | Accepted as an S7 wording obligation; no new record member |

## Implementation checklist (carried items; the plan text is not rewritten)

- **C1 (commit 2c).** The second confirm with counts is asked for every `mine` of a PC without a base and without characters and chats, not on `join` only, with the fingerprint of the ask it follows. S5-EMPTY gains an arm: an empty backup restored during an interrupted join, `restored-pull`, `mine`.
- **C2 (commit 2b, N1 of Gate 1 r4).** The landing run publishes S without checking for tips outside the recorded choice; a later run checks `choiceValid` first. The arm "an outside tip first" of S5-THEIRS2 names its crash point (behind the base advance). The difference goes into the DESIGN amendments.
- **C3 (commit 2c, N2).** `SyncAsk.diff` is keyed by snapId: `Readonly<Record<string, SyncDiff>> | null`, null until 2c.
- **C4 (commit 2c, N3, completes C1).** The `key` of `empty-publish` takes the case of the ask it follows, with its pull id and phase where that case has them. After `restored-pull` or `neutral` it also carries that ask's `target`, `own` and `stores`. T1 stays excluded: there is nothing to count. S5-SHOWN builds `empty-publish` over those cases too.
- **C5 (commit 2b, improvement 1).** The hook does not publish S when some current tip is outside the choice and none is in X: the competition was settled elsewhere. A gone target as the only loser still gets its S. One test in the hook, one arm.

Dropped: improvement 2 of Gate 1 r4 (naming a known half-written store on `mixed` and `worn`). MC-16030 fixes the outcome, nothing of this PC is lost, and `did.held` reports it.

Gate 1 result: r4 [EDITORIAL]; stage 1 and 2a approved, 2b and 2c approved with C1 to C5.

## From #2855 (S4b PC rows, main fe7c041d2), judged 2026-12-24

- **C6 (commit 1b).** Confirmed in the source: `stop_stale` answers `order` without a run view (`pull.rs`), the fake's `stopStale` does not. The fake gets the same check, in the same order as Rust, and tests that called `pullRecover` without a view read one first. `syncRun` already reads the view (D4) before it recovers (D7), so its order stands.
- **C7 (commit 2c).** The sandbox's `recover()` has the same defect; when 2c moves the sandbox to `syncRun`, no path may recover without a view.
- **Text typed while a pull holds the tab is lost** (observed there in the desktop sandbox; the reload discards it). O-S7-1 covers kept landed holds only. The obligation on S7 is widened: input is blocked from the tab hold until the reload, on every pull. S5 has no screen and no released caller.

## Gate 2 of PR 1, round 1 ([REJECT], test-only; `S5-gate2-1-r1.md`)

| Item | Disposition |
|---|---|
| F1, F2 | Accepted. One remediation worker, together with the mutant survivors |
| The fake is more lenient than Rust, 1 to 5 and 7 | Fixed in PR 1: the fake belongs to this PR and PR 2's tests rest on it. 6 (live roots instead of the last view) too when it stays small, else named for 2a |
| S5N-READ compares values, not bytes; no test that a failed `push_begin` write with `over` keeps the stage; the misplaced test | Taken with F1 |
| `set_aside` copies before a refused over-cap write | Dropped: needs a record over the cap, and leaves only an extra copy |
| `run_begin` and `PushMachine::begin` have test callers only | Taken: `#[cfg(test)]`, like `begin_pull` |

Type check on this diff: 0 errors, 9 warnings.

Remediation 1 done: F1, F2, all seven leniencies, every survivor. Carried to 2a:

- **C8 (commit 2a).** The fake's `pullDrop` clears `pendingOids`, as Rust's record does (`need` then answers true). The vector consumer checks `pullLanded` bodies with the `mark` rule of the command, not by shape only. The fake's missing `stop_writes` after `newer` only affects the flush of view state: known limitation.

Gate 2 of PR 1, round 2 ([REJECT], test double only; `S5-gate2-1-r2.md`): G1 accepted. Second consecutive reject, so the mechanism was reconsidered: both rounds found the fake departing from Rust in state it keeps between commands. Remediation 2 therefore compares every piece of such state with every Rust command that changes it, instead of repairing G1 alone. No product edge case is involved, so there is no simplification to offer. The `pullDrop` half of C8 is done in the same change.

Gate 2 of PR 1, round 3: [EDITORIAL] (`S5-gate2-1-r3.md`). E1: the test now takes a view before it locates. E3: report wording only. Carried:

- **C9 (commit 2a, fake).** A bad oid that is published again reads good from the next view on, not at once (move the heal into `takeView`). A record that only a view made goes with a discarding close. A verify opens every envelope of the pending packs. A read that finds damage makes a record. `repairEnd` with nothing to write, a repeated `pullAddReplacing` and a second `pullLanded` write no record. The 2a rows assert that `overlapped` stays false.
- Rust in PR CI: the Linux workflow (`rust-check.yml`) runs `cargo check --all-targets` and `cargo test --lib`; the `sync_folder` tests also run on this PC, because the host is Windows.

## Commit 2a, part 1 (`S5-impl-2a1.md`): readings of the coder

- Accepted: 2 (X over a replaced pull takes the target's recorded `supersedes` too, rule (b')), 3, 4 (such tips cannot coexist with a readable own root; `competing` is the safe answer), 5, 7. Reading 6 is what the plan says for 2a.
- **C10 (commit 2b, reading 1).** On `mixed`, "Use" finishes from the local stage also when the interrupted sync has left the folder (MC-16037, MC-16039 item 3). The ask must say that this answer is offered in that state; an empty `options.use` alone would hide it from S7.
- **C11 (fake).** Removing an absent held entry writes nothing; a crash (`restart()`) drops a record that only a view made.

## Commit 2a, part 2 (`S5-impl-2a2.md`): readings of the coder

- Accepted for 2a, to be judged at Gate 2: readings 1 to 5 and 7 to 9.
- Reading 6 and the unchanged `pullRecovery.ts`: until commit 2b an unfinished pull cannot be answered, its resume passes no `expect`, drops a recorded choice and lands without a mark. Commit 2b replaces that path, and both commits ship in the same PR, so no build of main has the interim state.

## Delivery of PR 2 (lane A, 2026-12-25)

- PR #2907 stays open until the v0.1.4 release commit is fixed. `claude/sync5` is its head, reviewed at 0cbf53ac4: nothing of PR 2 is pushed to that branch while it is open. If PR 2 is ready first, it goes up from its own branch, stacked on `claude/sync5`, and its body says so.
- MC block for PR 2: MC-16270 to MC-16279, in `Agents/mc/sync5.md`.

## Commit 2a: type check (2026-12-25)

- 2 errors, 9 warnings. The one in `syncRunMarks.test.ts` went to the test writer.
- **C12 (2a, open).** `syncAsk.ts` `idOrNull` passes an unnarrowed value to `isId26`. This is also a runtime fault: `isId26` reads `.length`, so a recorded choice with a missing `kept` or `snapId`, or a `null` inside `supersedes` or `tipsAtChoice`, makes `parseChoice` throw where it must return null. The `ids` check has the same hole, which the type check does not show. Fix both with a text test first; a row in `syncCases.test.ts` gives `parseChoice` each of these values and is red before the fix.
- C12 fixed (`S5-impl-2a3.md`): four rows red by a throw before the fix. C8: the Rust half is written; it still needs its compile and run.
- Tests of 2a (`S5-tests-2a.md`): readings 1 to 8 accepted for writing, to be judged at Gate 2. The test double now keeps base tables and pull stages per device; before, the other device's push removed this PC's table.
- 2026-12-25, tree of 2a after `S5-impl-2a3.md`: type check 0 errors, 9 warnings. Rust `sync_folder`: 474 passed, 1 ignored, 1 failed (`s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`, known on Windows, also on main). C8 closed.

## Commit 2a: mutants (`S5-mutants-2a.md`)

- 90 run, 80 killed, 10 survived: 2 equivalent (X1, X2), 8 test gaps with proposed tests. No production defect.
- The 8 tests, the sharper C12 assertion and the corrected mutant numbers in `describe` titles go into the tree before Gate 2.
- **C13 (2b).** X2 (after a broken pull the run drops a pending it did not begin) becomes observable with `finish`. A 2b row must kill it.
- The 8 tests, the C12 assertion and the titles are in (`S5-impl-2a4.md`); each is red against its mutant. All 32 sync test files pass on the tree with main (af4068244) merged: 1,394 tests.
- X4's row (Use on join and competing stops `internal`) states the 2a interim and changes with 2b.

## Gate 2 of commit 2a, round 1 ([REJECT], `S5-gate2-2a-r1.md`)

- **G2a-1 accepted, plan-level.** An `ok` own root that is no tip can stand beside one `unlinked` tip: the root that names the base need not be the tip, once more than 256 syncs lie between. The arm behaves as with an absent own root (DESIGN C5). `older` with an `ok` own root stays `internal`.
- **G2a-2 accepted, plan-level.** `folder-changed` comes from opening the session, before any table, and leaves the run as itself (row D2, DESIGN G-b).
- Both are contained corrections inside the approved mechanism; first reject of this commit, no simplification to offer. The coder amends the plan sentences at the four places the report names.
- **C14 (2b).** `tables(broken)` must hand `broken` to the damaged-record question once Use over a damaged record is open.
- The stop of a recovery keeps its message (small note; same remediation).
- Remediation 1 is in (`S5-fix-2a.md`): 32 sync test files pass (1,402 tests), both mutants red. The four plan sentences are amended.
- **C15 (2b).** Found by the remediation survey. `tauriSyncNative` (syncNative.ts) hands on a slot command's failure as a bare string, so `io`, `busy` or `not-bound` from `slotsList` makes `syncRun`, `pushSnapshot` and the pull reject instead of ending in a stop. Run the five slot commands through `command()`, after checking what today's callers do with the bare string. `not-bound` and `marker-not-ok` then become stop codes of their own instead of `internal`: a person can act on both (pick the folder again; DESIGN G-b). The cards belong to S7. It waits for 2b because nothing calls `syncRun` before S7, and both commits ship in one PR.

## Gate 2 of commit 2a, round 2 ([EDITORIAL], `S5-gate2-2a-r2.md`)

- Both findings closed; C15's deferral to 2b judged sound. E1 (wording of one plan sentence and one comment) applied; no code line changed after the review.
- Type check on the reviewed tree: 0 errors, 9 warnings.

## Commit 2b, part 1 (`S5-impl-2b1.md`): readings of the coder

- Accepted for writing, to be judged at Gate 2: 1 to 3, 5, 7 to 9. Reading 4 (a half-written store stops every answer) ends with part 2.
- Reading 6: after an interrupted `finish` from `neutral`, the tables can name a restore (`restored: 'yes'`) where only the old pull's own commit stamped the store. Nothing is lost by it; Gate 2 judges whether the wording of the fact has to change.
- AS2 in `syncPullRows.test.ts` now uses an ordinary save, as its title says; a restore there asks by R2.
- Observation, outside this ticket: `Committer.restore` over a manifest that a pull committed throws `RangeError ... appears twice in one step` in the test world. Investigated separately before anything is filed.
- **C16 (own commit in PR 2, MC-16270).** `checkTree` (store2/commit.ts) reads the distinct descent keys; each entry is still checked against its own size and checksum, and a shared key that is missing or damaged is counted once. Rows: a restore over a manifest with a repeated shard key and a repeated plugin-bucket key, red today; the same after a real pull. Evidence: `S5-inv-restore.md`. Changed contract: persisted read lifecycle, so its Gate 2 is by `opus-reviewer`. `storeImport.ts` reads two key lists without a dedupe as well; its records carry their own ids, so a repeat is not expected: judge it at the same gate.

## Commit 2b, part 2 (`S5-impl-2b2.md`): readings and settled points

- **C17, settled.** The plan names two rules for `commitDurable` before Keep mine: effect E2 (over a committing or a landed pull) and the table of 2b item 2 (`neutral` only). E2 holds: Keep mine replaces the only record of that pull, so the store it publishes from must be on disk first. A failure stops `unconfirmed` and writes nothing.
- Accepted for writing, to be judged at Gate 2: a held store that classifies as equal is made `replacing` in `syncPull.ts`; a run that ends `superseding: 'pending'` also writes back.
- For Gate 2: a store that was unreadable when the pull was planned has `preOid` null, while recovery reads it as `unreadable`; R11 then asks `mixed` where R10 could finish. Older than S5 and nothing is overwritten unasked, but held stores reach it more easily.

## Commit 2b, part 3 (`S5-impl-2b3.md`): arbitration

- **C18, the plan holds.** A sync error of `repairOwnTip` before a later run's S ends the run `done`, `unchanged`, `superseding: 'pending'`, like every other failure of S (2b item 3 step 5 and the status table). `newer` stays a stop. This replaces reading 3 of `S5-impl-2b1.md`. The row is red until the code follows.
- Accepted: the MARK2 (c) arm without a restore as written (the literal arm is unreachable, since no ask over a landed pull without a restore offers a begin); MARK2 (a) cut after `pullAdvance`.
- Known limitation, from the plan's bulk window: in a record WITHOUT `mark`, a restore that is the very next write after the pull's commit (`baseSeq+2`) reads as the pull's own. Only a record written before S5 lacks the mark, and no release has the sync folder.
- `nodeLiveServer.test.ts` cannot resolve `node-html-parser` on this PC; unrelated to this work, PR CI runs it.

## Delivery (2026-12-25, later)

- PR #2907 is merged (1b856c11a); #2585 stays open. PR 2 is no longer stacked: it goes up from `claude/sync5-cases` against main, with `Closes #2585` and `Refs #410` as keywords of their own.

## Commit 2b: mutants (`S5-mutants-2b.md`)

- 111 run, 94 killed, 17 survived: 5 equivalent, 12 test gaps. No production defect. The 12 tests are in; each was red against its mutant in the scratch copy.
- The row "committing under a bulk marker" proved nothing: its helper never committed. The helper now commits over the marker, and the row also asserts that nothing was undone or begun again.
- C13 is closed: the routed form of X2 is killed by S5-FINISH (vi) and two S5-GONE-USE rows; the literal form is equivalent in 2b.

## The Windows path test (#2919 finding, lane A question, 2026-12-25)

- `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` fails on a Windows host for `assets/a:b.png`. Judged from source: the test, not the product. It asks the POSIX rule (`windows: false`) for a real path on a Windows host.
- Every product `AssetEnv` (pull.rs, push.rs) sets `windows: cfg!(windows)`, so `addressable_violation` refuses any `:` before a join. `guarded_asset_path` then also refuses a joined path outside `<base>/assets`; that second guard is what fails the test. `key_path` (the flush) joins only a key that passed `flush_entry`, or names read from the disk. Non-asset flush keys go through `resolve_addressable`, which has the same Windows rule.
- **C19 (own small commit in PR 2, test only).** On a Windows host the consumer checks a POSIX-only key against the lexical rule, and resolves a path only for keys the host can hold.

## Gate 2 of commit 2b and C16, round 1 ([EDITORIAL], C16 [APPROVE]; `S5-gate2-2b-r1.md`)

- E1 (header of `syncRun2b.test.ts`) and E2 (PLAN-S5, the `peerCommit` sentence) applied. A `failed: 0` missing from a fixture in `syncHeld.test.ts` is added. No product line changed after the review.
- To commit 2c: one row each where `syncRun` itself ends in `not-bound` and `marker-not-ok`.
- To S7 (#2587), in the handoff: the other slot codes still end as `internal`; "Restored" after an interrupted answer to `neutral` needs careful wording; a write-back that wrote but reported a failure does not reload the page.
- Known limitation: a side store unreadable at the decision and again later ends as `mixed`; nothing is overwritten unasked.

## Commit 2c (`S5-impl-2c1.md`, `S5-mutants-2c.md`)

- C1, C3, C7 implemented. C4: `target`, `own` and `stores` travel on the `empty-publish` ask; the key stays that of the ask it follows. Whether `target` and `own` must also be compared goes to Gate 2.
- `sandbox.sync()` and the view before the sandbox's `recover()` have no test of behaviour; the owed PC rows run them.
- Mutants: 82 run, 81 killed (39 only by new rows, now in), 1 equivalent. No product defect.
- A type error in `syncDiff.test.ts` is fixed: `strict` is off in this repository, so `unlisted` narrows only by comparison (`=== true`). S7 meets the same when it reads a `SyncDiff`.

## Gate 2 of commit 2c, round 1 ([REJECT], `S5-gate2-2c-r1.md`)

- **F1 accepted.** The purpose of MC-16036 is the accidental Publish of an empty PC, and every character list hides the Playground's character. The effect is one more question, so no new ruling is asked.
- **F2 accepted**, in the form that compares the whole entry.
- F3 items 1 to 4 applied to the records; 5 and 6 go with the fix.
- C4 closed: `target` and `own` need no comparison.
- Improvements 1 (names read in batches and chat cores not kept; no name is dropped), 2 and 3 accepted.
- Known limitations accepted: a repeated `chaId`; a recorded Keep mine of a PC emptied by ordinary edits resumes without the second question (MC-16032).
- 8970f14aa (C19): [APPROVE] by reading. Not run on a Windows host yet.

## Gate 2 of commit 2c, round 2 ([EDITORIAL], `S5-gate2-2c-r2.md`)

- F1 and F2 closed. E1 applied: two DESIGN bullets narrowed to Table T. No code line changed after the review.
