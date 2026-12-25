[REJECT]

# Gate 1, round 2: #2585 (#410 S5), PLAN-S5.md r2

Dispatch `sync5-g1r2`. Fresh reviewer; I did not write the plan.
Snapshot: branch `claude/sync5`, HEAD 34f043794b20c45b1e96631f1b8482d3a4589a7a, no application code changed. Untracked: `Agents/mc/sync5.md`, `PLAN-S5.md`, `S5-gate1-r1.md`. "Plan:N" below is a line of `Agents/stages/410/PLAN-S5.md`.

## Summary

The stamp, `overOf` and `view.kept` parts of r2 hold, so F1, F3 and F4 are closed. F2 is closed for the members it named, but the same class is still open through `fingerprint.broken`: "Keep mine" on a sync that is authentic but malformed can never be accepted (G1). The r2 fix for T1 publishes restored data without the question MC-16032 requires (G2). A third, smaller defect leaves a failed publish of S in a later run with no usable outcome (G3).

All three are local corrections to 2a and 2b. None needs a new record field, and PR 1 is not affected. G1 and G2 share a cause and a simpler mechanism, described under "Simpler path".

This is the second consecutive substantive reject, so the gates rule on reconsidering the mechanism applies. My advice is to change the answer check as described there, not to add another exception to the fingerprint list.

## Findings

### G1. SUBSTANTIVE. "Keep mine" on a malformed sync repeats for ever

- **Classification:** defect. **Follow-up class:** blocks-merge (PR 2, commit 2a).
- **Contract:** MC-12979 item 18 (any PC can make the folder usable again with Keep mine), AC9, AC19, S5-I7.
- **Reachable state:** this PC is unchanged, and one tip t is above its base. An object of t opens and authenticates but its content is not valid (written by a faulty or different build). This is `damaged` with detail `invalid`. The plan's own status table maps it to ask `broken-sync`.
- **Failure sequence:**
  1. T5 pulls t. The walk stops `damaged`/`invalid` with a non-null oid.
  2. The ask is `broken-sync` with `mine: true`, and `fingerprint.broken = [{t, oid}]`.
  3. The person answers `mine`. Plan:393 makes the run "locate" the oid first. `locate` only reads the index and the `bad` set, so it answers ok.
  4. Plan:393: "Now good: the answer is void and the run goes on as if none was given." T5 pulls again, stops at the same object and forms the same ask.
  5. Every later answer ends the same way.
- **Expected:** Keep mine publishes and leaves one tip. **Predicted under the plan:** nothing is ever published, and the folder stays unusable from this PC unless the person first makes an unrelated edit.
- **Scope:** `broken-sync` on an unchanged PC (T5, T6, T8a). On a dirty PC or a list of several tips the person sees one extra round, then it works. `missing` and `unreadable` are fine, because `bad` is persisted. No data is lost.
- **Evidence, read:**
  - `src/ts/drive/sync/pullTree.ts:69` defines `invalid` as "the bytes are authentic and not what the format says". Stops of this kind carry an oid at `pullTree.ts:93,108,131`, `syncPull.ts:645` and `pullCommit.ts:249`.
  - `src-tauri/src/sync_folder/view.rs:719-741`: "with nothing opened", "No envelope is read". `bad` gains entries only when bytes fail to open (`view.rs:1054-1060`, `session.rs:249-264`).
- **Evidence, executed:** a probe on the real `pullWorld` fixture replaced one tree object of t by an authentic object with an unparsable body. Three pulls in a row each stopped `damaged`/`invalid`, and `locate` answered `ok` for the failing oid each time (1 test passed). The probe uses the TypeScript fake of the native side. The Rust `locate` claim is from reading.
- **Why the planned tests miss it:** S5-KEEPMINE uses a missing pack, a flipped envelope, the key set and `record-full`. S5-ANSWER (c) uses a dropped pack. `locate` is not ok, or there is no oid, in all of them.
- **Closure condition:** the plan's rule accepts `mine` for `damaged`/`invalid`. A named row has (i) an authentic malformed tree object, (ii) an authentic malformed leaf, and (iii) an object whose size or kind differs from its Ref, each on an unchanged PC; `mine` acts in the run that receives it and leaves one tip. A mutant that restores "located ok, so the answer is void" turns that row red.

### G2. SUBSTANTIVE. T1 publishes restored data without asking

- **Classification:** defect, new in r2. **Follow-up class:** blocks-merge (PR 2, commit 2a).
- **Contract:** MC-16032 ("If the data was replaced by a restore ... it asks again before publishing"), AC13, S5-I6 at Plan:662 ("published only by an answer to an ask that named the restore, on a record that has a `mark`"; here the mark is in the pending push, not yet at record level, so I rest the finding on MC-16032 and AC13).
- **Reachable state and sequence:**
  1. This PC joins a folder and the person chooses Publish. The run is killed before its root is written. The pending push holds the choice and `pending.mark`.
  2. The person restores an older backup on this PC.
  3. The folder's other roots are gone, or not visible on this PC yet.
  4. Sync: D9 sees that the mark differs, keeps the pending and continues to Table T with the warning `restored` (Plan:161).
  5. `view.kept` is empty and there is no base, so T1 applies. It drops the choice and publishes with "no question" (Plan:195, 423).
- **Expected:** an ask that names the restore. **Predicted:** the restored data goes up silently. S5-CHOICE-RESTORE requires that wrong result in its last sentence (Plan:738), and MS59 protects it.
- **Consequence:** another PC that has no unpublished changes, and whose own base root is gone, takes the restored data with only a notice (T8a, DESIGN C5 at line 341).
- **Crash case:** `choice_drop` and the begin are two writes. A crash between them leaves a record with no base, no choice and no mark. `restoreSignal` never fires without a table (`syncTable.ts:170-172`). The restore is then never named again, even if the roots come back and a join ask is formed.
- **Not covered by D9's own text:** the kept warning feeds only the asks. T1 has none.
- **Closure condition:** with no base, a kept choice whose mark differs and an empty `view.kept`, the run returns ask `publish` naming the restore and writes nothing. `mine` begins with a choice over the pending push in one write. Rust already allows this: `preconditions` returns early with a choice (`push.rs:1288-1290`). The last sentence of S5-CHOICE-RESTORE changes to: asks; Cancel leaves the record byte-identical; Mine publishes; a crash at any point still names the restore. MS59 is replaced by a mutant that publishes there without asking.
- T1 with no kept choice stays a silent first push. T1 over a kept choice without a warning is not reachable, because D9 resumes it.

### G3. SUBSTANTIVE. A failed publish of S in a later run has no usable outcome

- **Classification:** defect (gap in the plan's control flow). **Follow-up class:** fix-in-this-PR (PR 2, commit 2b).
- **Contract:** DESIGN 5.1.2 (line 365: push pending, S absent, choice valid, "publish S now, no dialog"), AC6, S5-GONE-LOSER.
- **Reachable state:** the pull of a Theirs choice landed, S is still pending, and a later run tries to publish S. That attempt fails with a folder error or a failed verify.
- **What the plan says:** the status is `superseding: 'pending'` (Plan:608-609). The run nevertheless "reads again and continues at D10" (Plan:161, 549).
- **Predicted:**
  - With two or more tips, T10c asks `competing`, although the person already chose and the choice is still valid.
  - With S over one tip (the gone target as loser), T4 gives `unchanged`. Plan:459 then drops the choice. When the old target's root returns, it competes, which S5-GONE-LOSER forbids.
  - With local edits, T4 is a plain begin over a kept choice, which Rust refuses with `needs-choice` (`push.rs:1319-1322`).
- **Scope:** one repeated or lost decision. No data is lost.
- **Evidence:** read only. S5-S-FAIL (Plan:771) covers a failure in the landing run followed by a successful run, not a second failure.
- **Closure condition:** a failed S in a later run ends that run with `superseding: 'pending'` and leaves the pending unchanged, or replaced by S2's intent. Plan:459 applies only to a choice that D9 kept for its warning, on a run that ends `unchanged`; not to asks, stops, `declined` or `moved`. S5-S-FAIL gains a later run in which S fails again, with two tips and with one tip, each followed by a run that finishes without a question.

## Round 1 findings

| r1 | Disposition | Reason |
|---|---|---|
| F1 (restore not detected) | ACCEPTED, closed | I followed every write of `base` in H2: push begin and advance, adoption (D8), landed pull, R6, pull advance, S (leaves `mark` as it is), damaged record, own-tip repair. Each takes a stamp read before the data was built or replaced, or none. S5-BIN and MS54 meet the closure condition |
| F2 (an answer refused for ever) | ACCEPTED for `interrupted`, the dropped pull and `dirty` | The class is not gone: see G1, a new finding about a different member |
| F3 (`over` missing) | ACCEPTED, closed | `overOf` agrees with `base.rs:478-480`; MS58 has both arms. The extra T1 fix made with it causes G2 |
| F4 (own verify-failed roots) | ACCEPTED, closed | `view.kept` matches Rust `preconditions` (`push.rs:1295-1306`) and the pull's refusal check |
| E1, E2, E3 | ACCEPTED, closed | The designer's correction to E1 is right: the helper is `unitEdit`, used by r2 (b), r3 (g) and r4 (d) |
| Four improvements | ACCEPTED, closed | MS25 arm, 20 bytes per `failed` counter, whole-file copy, empty-publish fingerprint |

## The brief's other questions

- **`mark` rule and crashes between writes:** holds. A store that is wiped and seeded again is stamped too, so it is also detected.
- **`overOf` as the only decision:** holds.
- **Fingerprint list:** every member can be computed again except the result of the `broken` check (G1). It is still strict enough to refuse a stale answer.
- **Tables D, R and T over `view.kept`:** hold, except T1 (G2) and D9 after a failed S (G3).
- **`publishAs` stopping with `moved`:** holds. See improvement 2.
- **Tests and mutants:** they would detect F1, F3 and F4 regressions. They miss G1 and G3, and they require the wrong result in G2.
- **PR 1 alone:** safe to merge. The new commands have no caller, new record members are optional, and today's `pull_landed` without a mark changes nothing. N32 adds `base.supersedes` to records that current development builds write; no release has the sync folder. Read only: I ran no cargo.

**Reading 7** (a restore equal to the last sync is asked about only at the first Sync after an edit): no conflict. MC-12979 item 11 asks before publishing, and nothing is published until then. The digest covers all synced data, so nothing is lost.

**Reading 8** (the restore question returns at every Sync after Cancel): no conflict. Cancel writes nothing and publishes nothing, so repeating the question is the safe result.

## Maintainer questions

None. The existing rulings decide G1 and G2.

## Non-blocking improvements

1. EDITORIAL. Plan:160 says a failed verify "continues at D9". Rust allows no hash command in phase `Failed` (`push.rs:104-109`), so a build with a literal-named asset would stop with `order` in that run; the next Sync recovers. The fake's `hashAssets` checks no phase, so tests would not show it. Either allow Hash in `Failed` in PR 1 and add the phase check to the fake, or state the stop.
2. EDITORIAL. Compare the mark again after the build in `publishAs`. Today `withBusy` and the restore refusals (`storeRestore.ts:147,255,307,444`) prevent a restore during a build, so this is only cheap protection for S5-I6.
3. EDITORIAL. State that an empty `supersedes` is written as an absent member, so that existing records stay byte-identical.
4. EDITORIAL. S5-ANSWER has no arm for answers to `worn`, `mixed` and `neutral`. Add them in 2b.
5. EDITORIAL. State that `mine` on `worn` first retries the write (R10) in the answering run.

## Simpler path (advisory, MC-777)

G1 and G2 have one cause: the plan decides about an answer or a warning before the run has reached its own conclusion, and then adds special rules to repair the difference. F2 had the same cause.

1. **Answers:** run the ordinary classification, including its own pull attempt, up to the ask it would return. If that ask has the same `key` as the answered one, act on the answer; otherwise return the new ask. `fingerprint.broken` and the "locate first" gate are then not needed to validate an answer. The cost is one repeated tree walk for a broken sync, before anything is replaced. A `use` answer still compares `fingerprint.state`.
   - On lists where the sync broke only after a `use` (`diverged`, `competing`), the broken mark should be a display detail outside `key`. Otherwise those answers would be refused, because the classification does not pull there.
2. **Warnings:** any warning turns any push without a question, T1 included, into ask `publish`. The T1 `choiceDrop`, its crash window and MS59 disappear.

This is a bounded change to 2a's text and tests, not a rewrite.

## Evidence

**Executed**
- `git log -1`, `git status --short`: snapshot as above, unchanged after my work.
- `vitest run --config <probe>/vitest.probe.config.mjs --maxWorkers=2`, vitest 4.1.12: 1 file, 1 test passed. Printed and asserted: `damaged/invalid`, then `locate: ok`, three times.

**Read**
- The whole plan, the r1 report, `Agents/mc/sync5.md`, the named DESIGN.md sections, MC-12979.
- Rust: `base.rs`, `push.rs`, `pull.rs`, `view.rs`, `session.rs` (relevant parts). TypeScript: the sync modules, `store2` commit key and recovery parts, the restore paths, the native fake and the pull recovery tests.

**Not run**
- cargo, `pnpm check`, builds and folder-wide vitest, as the brief's RAM rule requires. The planned mutants do not exist yet.

## Artifacts

In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g1r2\`: `broken.probe.test.ts`, `vitest.probe.config.mjs`, `out.txt`, `.vite\` (cache). Nothing in the repository was changed.
