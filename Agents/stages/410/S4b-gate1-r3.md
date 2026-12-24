[EDITORIAL]

# Gate 1 round 3, PLAN-S4b r3 (#2584, #410 S4b): sync folder pull commit and replacing phase

Reviewer: opus-reviewer (fresh, independent), 2026-12-23. Read-only on the repository.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b` at 57fe2a5ae3a9d199d595fb2f71b5fe7778bbdc84; `git status --short`
shows only untracked `Agents/mc/sync4b.md` and `Agents/stages/410/PLAN-S4b.md`. Plan read: `%TEMP%\sync4b\PLAN-S4b.md` (r3, 562
lines, ending in "Resolved rulings" with Q7 -> MC-15736). Earlier verdicts read: `gate1-r1.md`, `gate1-r2.md`. Rulings read:
`Agents/mc/sync4b.md` (MC-15730..15736).

## Summary

r3 closes G2-1 and G2-2 on source evidence. The write-set rule (DR) covers every byte-store write a pull makes. N24 flushes the
files, every ancestor directory up to the app data root, and the whole vector tree. W1 sits before N16 and W2 before N21, and a
flush failure stops at either point with a defined status. `flushOwed` closes the residue left by a dropped run.

The two-point design, against the orchestrator's single step, holds on its merits: r4 never re-checks additive items (only
`replacing` is recorded). A one-point design would have to flush the whole target key set on every pull (see E3-6 for the
rationale wording).

MC-15734's premise is TRUE under r3 for the desktop byte store, with one stated precedent premise (Windows directory
`FlushFileBuffers`).

No substantive findings. Nine EDITORIAL findings remain. The one that most needs fixing before implementation is E3-1: the plan
still describes two commits. MC-15736's three-commit split is not mapped to files, rows and mutants, and the DS19 "only that
member may change" rule conflicts with the amended N5.

Round count: the streak of substantive rejects ends here (EDITORIAL neither counts nor breaks it; two consecutive substantive
rejects stand).

## Closure of round 2 findings

| R2 | r3 change | Verdict | Evidence checked |
|---|---|---|---|
| G2-1 additive items and vector directories not flushed | DR; `pullWriteSet` (`pre` = additive asset/inlay items, plus `equal` when `flushOwed`; `post` = durable `pending.replacing` plus the vector tree); N24 with ancestor and tree mode; W1 before N16, W2 before N21; `flushOwed` set by N5, cleared by N21 | CLOSED | See "G2-1 coverage" below |
| G2-2 N24 below PR1/PR2 | `rust.s4b.replies.flush` and `rust.s4b.flushPlan` in both suites; Rust rows S4b-FLUSH-* per branch 1-7; MB11a-r; T28 mutants MB59a (file failed), MB59b (file absent), MB59c (tree failed), MB59d (decode swap), MB59e (batching); MB7f | CLOSED, with two sub-branch gaps (E3-4) | Probe precedent for body shape and caps (pull.rs:41-42, 405-422; view.rs:53 `MAX_REQUEST_OIDS = 1 << 16`). The shared reply vector pins the status bytes in both directions, so the r2 failure scenario (a swapped decode stays green on the fake) is killed by MB59d (TS) and MB11r (Rust) |
| E-A rulings cited as open | MC-15734 in scope, I24, K33, F14; MC-15735 in r4, S4-INTERRUPT(k2), MB78 | CLOSED for Q5/Q6. The same staleness recurs for Q7 (E3-1) | - |
| E-B `commitDurable` binding | precedent form; `pullCommitDepsOf(session)`; S4b-COMMITDURABLE; MB89; O-S7-2 | CLOSED | bootDispatch.ts:474-481 (`installed.flushed !== true && session.reflush !== null` -> `reflushTopLevel`); session.ts:296-310 (`reflush` null off Tauri; tracker wraps the session's backend) |
| E-C bulk-commit crash | K21c, S4-INTERRUPT(l) | CLOSED | - |
| E-D batching | N24 wrapper batches; S4b-FLUSHBATCH; MB59e | CLOSED | - |
| E-E throw precedence | T29 sentence; T24/T25 throws; MB46g | CLOSED | - |
| E-F link wording | N24 branch 4 | CLOSED | - |
| E-G prefix set | four file prefixes plus the one tree | CLOSED | asset_batch.rs:141-158 requires `assets/`; inlayKeys.ts:18-20 (one folder `inlays/`) |

### G2-1 coverage (brief item 1), checked writer by writer

Every byte-store write a pull makes, and whether W lists it by construction:

1. S4a additive assets: `writeAssets` takes every `asset` item with `cls === 'additive'` (syncPull.ts:800). It writes a temp
   `${dirOf(key)}/incoming-<uuid>` in the same folder and renames it with `finish(key)` (syncPull.ts:820-825).
   - An item that ends in a `prepared` result with `cls === 'additive'` was written: a write failure throws out of `prepare`, and
     every other path reclassifies it as `equal` (`recheckPresent`, :844-864) or `replacing` (`move`, :717-722, :837-839).
   - So `pre` = "asset items with cls additive" equals the written set, and N24's parent-directory flush covers the temp
     rename's source entry too. LISTED.
2. S4a additive inlays: `writeInlay` with `cls === 'additive'` (:869) goes to `writeAppInlay` (:958). That writes the body key,
   then the meta key, then deletes any replaced body, all in `inlays/` (inlayStore.ts:337-349; inlayKeys.ts:3-9).
   - `pre` lists the meta key and the current body key. N24 then flushes `inlays/` and its ancestors. LISTED.
3. and 4. b7 replacing assets and inlays: `post` is read from the durable `pending.replacing`. S4a appends every item classified
   `replacing` (`appendReplacing`, :704-710) and every moved item (`move`, :717-722). LISTED.
5. b7 side restore: only `side.chromemory-vectors` is on the byte store.
   - `vectorStoreOf` resolves to `getAppStore()` (sideStores.ts:69-78).
   - The other six synced sides use localforage or localStorage (sideStores.ts:80-84, 224-238; syncSides.ts:19-22).
   - The vector clear deletes keys under `VECTORS_KEY_PREFIX` (sideStores.ts:337-366), and its writes take keys
     `VECTORS_KEY_PREFIX + key` (:377-393).
   - `post` lists the tree entry whenever the vector side is in `pending.replacing`, and a side is never additive
     (pullClasses.ts:329-349). LISTED.
6. Writes outside those writers:
   - The commit's units and commit key are durable store2 keys (tauriDurableWrite.ts:50-54) plus `commitDurable`.
   - The stage and the base record are written natively through `write_record` (pull.rs:83-89).
   - Neither is a DR concern. COMPLETE for the pull's write paths. I also checked that pull asset keys are under `assets/`
     (guarded_asset_path) and that keys resolve directly under the app data directory (chunked_io.rs:301-311; push.rs:798-822).

Cross-run residue: `drop_pull` is the only production clear of a non-committing pull pending (base.rs:482-489; caller pull.rs:166).
`advance` is push-only (base.rs:571).
- Every record edit clones the parsed `BaseFile` and mutates it: `begin_pull` (base.rs:418-453; pull.rs:123),
  `BaseLog::commit` (push.rs:1006-1013) and `persist_view_state` (session.rs:249-263). A new top-level `flush_owed` therefore
  survives `pull_begin`, `pull_add_replacing`, push writes and the session close.
- `BaseFile::fresh` is used only when the record is Missing (push.rs:996-998; session.rs:254-256; pull.rs:123).
- Once N16 is written, `drop_pull` refuses until N17 (base.rs:484). So the last W1 before any N21 saw the current `flushOwed`.
- The invariant "W covers every pull write since the last N21" holds by construction.

Flush failure (brief item 1):
- T28 at W1: stop `flush-failed`, no N16, nothing held (K20 class).
- T28 at W2: failed item with cause `flush`, `replace-failed`, no N21, counted by N20 in recovery, G-s offer at 2.
- N24 command codes: T23, with the hold kept from b6 onward.
- A reply length mismatch: `internal`.
- Every outcome is defined, and N21 cannot follow an answer other than `flushed` (MB86, MB87).

Writer-outside-W guard (brief item 1): S4b-WRITESET with MB90 (a planted sibling asset writer) fails when a logged write or
directory event has no `flushed` N24 entry before the next N16/N21. This answers yes for asset and inlay writers. For the vector
side, see E3-5.

## MC-15734 premise check (brief item 2)

Recorded premise: "Files, inlays and ChroMemory vectors are flushed and are not affected." Under r3 this is TRUE for a power cut
right after a pull on the desktop byte store:
- Every pull-written asset, inlay meta, inlay body and inlay-folder deletion is flushed with every ancestor to the app data root
  before the record write that can lead to N21 (W1 before N16, W2 before N21).
- Every vector file and directory under the tree is flushed, created and removed `<seg>/` included.
- Writes of an earlier dropped run that the vouching target names are flushed through `flushOwed`.

Stated qualifications. None makes the recorded text false. Each is named in the plan or below:
- It rests on the precedent that a Windows directory `FlushFileBuffers` persists its entries (durable_write.rs:271-280; store2
  relies on it). The plan carries this as UNCERTAIN.
- A power cut during the pull, before W1, is not "right after a pull": see E3-7.
- A dropped run's file that the next target does not name is not flushed by that run and not vouched by its N21. Only an
  implausibly fast sequence makes it matter: power loss inside the OS write-back window after a later N21 that names it.
  Advisory A3-1.

No maintainer re-ask is needed for MC-15734.

## Findings

All findings are EDITORIAL. None blocks, and the token is [EDITORIAL].

### E3-1 EDITORIAL: the plan still describes two commits; MC-15736's three-commit split is not mapped, and the DS19 rule conflicts with the amended N5

- Stale MC-15733 text:
  - Line 1 still says `STATUS: PLAN READY, OPEN PRODUCT QUESTIONS`.
  - Lines 11-14 say "Implementation must not start before Q7 is answered".
  - "Expected files" (plan:303-322) lists commits S4b-1 and S4b-2 only.
  - The Questions section still poses Q7, though "Resolved rulings" records MC-15736 (option B, three commits; triggers
    2,475 / 2,400 / 7,800).
- No commit assignment: no file, row or mutant is assigned to S4b-D. MC-15736 puts "Rust flush command, record flag, write-set
  module and their tests" in S4b-D. From the plan's own dependencies:
  - S4b-D can carry N24, `flush_plan`, the N5 amendment, N21's clear (an amendment of an S4b-1 method), the N22 `flushOwed`
    reader, `pullFlush`, the fake's `flushPlanOf`, `pullWriteSet.ts` with `pullWriteSet.test.ts`, S4b-FLUSH-*,
    S4b-FLUSHOWED-R, S4b-VEC-FLUSH, S4b-FLUSHBATCH, DS22/DS23 and MB11a-r, MB59d/e, MB82/MB83.
  - S4b-FLUSHORDER, S4b-WRITESET, S4b-FLUSHOWED (TS), S4b-FLUSHFAIL and their mutants (MB57, MB58, MB59a-c, MB76, MB79, MB81,
    MB84-MB87, MB90) need `pullCommit.ts`, so they belong to S4b-2. They are demonstrated at S4b-2's Gate 2, not S4b-D's.
  - Each commit is then buildable and red-before-green on its predecessor. This is checked by reasoning over the plan's import
    graph, not executed.
- DS19 conflict: DS19 (plan:229-232) says `rust.s4a` is regenerated with "only that member [`sideStarted`]" allowed to change.
  - The amended N5 also changes `rust.s4a`: DS4-DS6 record their `pullDrop` result as base-read reply records 2 and 6
    (executed decode below), and those records gain `flushOwed: true` once N22 exposes it.
  - A Gate 2 reviewer holding the DS19 rule would reject a correct diff, or a coder may leave N5's vectors unchanged.
- Correction:
  - Update line 1, the size flag and the Questions section.
  - Add a three-row commit map (files, rows, mutants, red-before-green base per commit).
  - Amend DS19's rule: `sideStarted` (S4b-1) and the post-`pullDrop` records of DS4-DS6 (S4b-D) may change.

### E3-2 EDITORIAL: S4b-FLUSHOWED-R does not pin that `pull_begin`, `pull_add_replacing` and the session close keep `flushOwed`

The guarantee rests on the r2 resume order: `pull_drop` (sets it), `pull_begin`, `pull_add_replacing`, W1 (reads it).
- S4b-FLUSHOWED-R (plan:407) and MB83 name "N16-N20, N24 and push writes".
- DS23 (DS22 + `pull_begin` + N16 + N18 + N21) checks only that it is gone after N21.

Source preserves the member structurally (clone-and-mutate, see G2-1 coverage), so this is not a defect today. But a later
`begin_pull` that rebuilds the record would silently reopen G2-1 item 4.

Correction: assert `flushOwed: true` in the DS22 + `pull_begin` + `pull_add_replacing` state (a DS22b, or an observation inside
DS23), and after a session close with dirty view state. Add an MB83 letter "pull_begin clears flushOwed".

### E3-3 EDITORIAL: where W1 reads `flushOwed`

`pullWriteSet({items, replacing, flushOwed, ...})` does not say which read supplies `flushOwed`. Any read after the r2 `pull_drop`
is correct: the 1.1 `readBase` of the resumed `prepare`, or a `readBase` at W1. State it ("read with `readBase` at W1, as `post`
is at W2") so a cached pre-drop read is never used.

### E3-4 EDITORIAL: two N24/T28 sub-branches have no mapped-wrong mutant (PR1/PR2)

- N24 branch 2: "a key over `KEY_CAP` or not UTF-8 -> `bad-request`" has no MB11 letter (MB11e/MB11f cover the body and count
  caps only).
- T28: "A reply whose length differs from the request -> `internal`" is a non-ok outcome with no mutant.

Correction: add MB11s ("a key over `KEY_CAP` accepted") and MB59f ("length mismatch taken as ok"). Neither is
durability-critical: the TS side never sends such keys, and MB59e already catches dropped batches.

### E3-5 EDITORIAL: S4b-WRITESET has no vector-side scenario

- WRITESET's scenarios (plan:396) are join, fast-forward with replacing and inlay rewrite, r2 resume, and r4. None restores the
  vector side through the recording store.
- The fixture key says `SideBackends` fakes, and the vector side writes through `backends.vectors()` when one is injected
  (sideStores.ts:69-72). A later vector-side writer outside `derived/chromemory-vectors/` would therefore not be logged.
- MB76 is still killed by S4b-FLUSHORDER, so this concerns the "a writer added later" guard only.

Correction: add a WRITESET arm with a vector restore whose `backends.vectors` is the recording store, creating one `<seg>/` and
removing another.

### E3-6 EDITORIAL: DR rationale for two points cites the wrong cap and overstates "cannot rebuild"

- Wrong cap: plan:166-170 says a list of every target key "exceeds `PULL_LIST_CAP`, base.rs:473". `PULL_LIST_CAP` is 1 << 20
  entries (base.rs:61), above the maintainer's 451,832 assets (DESIGN.md:16). The binding limit is the 8 MiB record cap
  (`BASE_READ_CAP`, base.rs:56, 612).
- Overstated: r4 could rebuild a superset of the additive set from the staged tree, because the stage holds every tree object,
  buckets included (syncPull.ts:611-626). The real reason against one point is cost: it would flush every target asset and inlay
  key on every pull, the R12(a) cost.
- The deviation from the orchestrator's single step is correct on its merits, and I accept it. Only the stated reasons need
  correcting (R12(c) too).

### E3-7 EDITORIAL: K20 does not name the power-loss variant before W1

K35 names a process kill before W1. A power loss in the same window (during S4a's additive phase, which can run minutes on a join
pull) can leave the last additive files zero-filled at their full size. The next Sync's r2 resume classifies them as follows:
- Literal assets and inlays: re-hashed, so they are `replacing`, rewritten from the stage in b7 and flushed at W2. Safe.
- Hash-named assets: `equal` by size alone (pullClasses.ts:268-272).
  - They are never rewritten, W1 flushes the damaged bytes, and N21 vouches them.
  - The damage stays local and is not published, because a push takes a hash-named oid from the name.
  - This is the app-wide hash-name trust model (S4a's accepted classification). App asset writes are equally unflushed
    (`isDurableKey` excludes `assets/`, tauriDurableWrite.ts:50-54), and r3 did not create it.

Correction: one K row or a sentence under K20/K35 naming this outcome as a known limitation of the hash-name trust model (outside
DR, like "this PC's own earlier app writes").

### E3-8 EDITORIAL: premise lines on edited files are not marked KEPT/CHANGED (PR3)

Plan:509-521 cites `base.rs:480-489` (`drop_pull`, which N5 changes), `base.rs:309-342` (`BaseFile`, which gains a member) and
`pull.rs:403-422` (where N24 will sit beside the probe). All three are on the edit list, and PR3 (S4a-advisor-r1.md:93-95) asks
each to be marked KEPT or CHANGED. Mark `drop_pull` and `BaseFile` CHANGED and the probe KEPT.

### E3-9 EDITORIAL: O-S5-2 couples S5's Keep mine way-out to W2 succeeding

O-S5-2 has S5's Keep mine over a landed pending run W2 first. When W2 fails persistently (R10), the G-s Keep mine offer would then
fail the same way, so the P2 way-out (DESIGN D:122-124) has no exit on a disk that refuses flushes.

This is S5's to decide, and R10 calls it the safe direction. Add one clause to O-S5-2 so S5's plan states what Keep mine does when
W2 fails.

## Fresh review of r3 changes (brief item 3)

- Crash and power loss between hold and base advance:
  - b2/b3: nothing written.
  - Before N16: W1 done, K20/K36.
  - N16: K21.
  - Inside the commit: K21b, K21c.
  - Commit durable, N18 not written: K22, r3 with `commitDurable`.
  - N18: K24.
  - b7 writes: K25-K28, with K25b for replacing values lost before W2. r4 rewrites `preOid`, hash-named (F2) and
    `sideStarted` items; others get the mixed ask (R8).
  - Between W2 and N21: K34, and r4 re-runs W2 over the whole `pending.replacing` (MB58).
  - N21 table file without the record: K29. Record without stage delete: K30.
  - After N21: K32 durable; K33 is MC-15734's accepted limitation.
  - No stale base: N21 takes `state` from `pending.baseState` (the N16 prediction), never from a hold-time read.
  - Every crash point has a row. E3-7 is a wording addition, not a missing mechanism.
- MC-350 (data a build cannot read is kept):
  - Every new command runs `stop_stale` first (pull.rs:61-79). N24 writes no record, and the vector tree walk only flushes (foreign
    folders included, no links followed).
  - `flushOwed` is cleared to absent by N21. An S4a build reading a record that holds it sees `base-damaged` and keeps it (struct
    `deny_unknown_fields`, base.rs:311; push and close paths leave a non-parsed record alone: push.rs:999-1002,
    session.rs:246-257). That is acceptable on an unreleased desktop path (MC-011).
- Deadlock in a page holding a landed hold:
  - W2 calls `readBase`, `readAppInlayRecord` (a plain store read, no inlay lock: inlayStore.ts:222-233) and N24, a native
    command that takes no page lock.
  - r4's W2 in a landed page is allowed by r2.0 and takes no hold.
  - None found.
- store2 commit API: unchanged. `pullCommitDepsOf` lives in `pullCommit.ts` over the existing `createCommitter` session export and
  `reflushTopLevel`. D:493 holds, and no escalation is needed.
- `.bin`/`.rtb` (MC-175, MC-223): untouched. DR touches only the device-local base record and native flushing.
- PR1-PR4 (S4a-advisor-r1.md:70-98):
  - PR1: met for N24 (row, mutant per branch, shared vectors, fake bound by `flushPlan`), except E3-4's sub-branch.
  - PR2: met except T28's length mismatch (E3-4).
  - PR3: DR is stated once and cited elsewhere; premise markings are missing (E3-8).
  - PR4: r3's layer answers a Gate 1 finding against a ruling's stated premise. That is not rule growth inside the loop.
- MC-15736 split: feasible as three buildable, testable commits (E3-1 gives the mapping), but the plan does not yet state it.
- Ordering and async: W1 runs before `deps.flush()` and the hold, while the additive files are still unreferenced and protected by
  `noteAndSettle` (syncPull.ts:105, 810). W2 runs under the landed hold. N24 batches are sequential; there is no shared mutable
  state across a `Promise.all`. No loud-to-silent conversion: every non-`flushed` answer stops.

## Rebuttals from the previous round

- Advisory "N16 answer lost": NOT ADOPTED by the designer. ACCEPTED. It was non-blocking; the residue is a false-alarm neutral ask
  in the safe direction.
- Deviation from the orchestrator's single flush step before N21 (not a reviewer finding, judged as the brief asks): ACCEPTED on
  its merits. Correct the stated reasons per E3-6.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- A3-1: a run dropped and followed by a different target lets N21 clear `flushOwed` without flushing the dropped run's files that
  target does not name. They are not vouched then. If a later target names them, they are vouched as "equal" without a flush, and
  only an implausibly fast sequence of power loss within the OS write-back window makes it matter.
  - Benefit of keeping `flushOwed` until a run's W1 has listed every non-omitted asset/inlay under `assets/` and `inlays/`:
    none worth the cost (a full-library flush).
  - Recommendation: one sentence in DR under "outside DR".
- A3-2: push-after-drop in `all` referenced mode (syncPush.ts:557-558, 587-589) makes the push's base vouch for a dropped run's
  unflushed additive files. The plan scopes push base advances out. Same window as A3-1.

## Simpler path (advisory, MC-777)

r3 removed the failure class r1 and r2 kept reopening. The flush set is now derived from one rule over the writers' own keys (plan
items plus the durable replacing list) instead of a per-writer list. N24 flushes directories structurally (ancestors, whole tree)
rather than by enumerated entries.

The remaining complexity is the price of not changing the writers. The plan's rejected alternative R12(b), durable writes at write
time, would touch `PullStore.openWriter`, `writeAppInlay` and the vector side's `store.write`, which are kept read-only, and still
leaves directory deletions. The two-point rule is the bounded choice.

None found beyond this.

## Evidence

Reasoning from source reads unless marked executed. Snapshot 57fe2a5ae (worktree as above, no dirty tracked files).

| Claim | Result | Source |
|---|---|---|
| `cls === 'additive'` in a prepared result means written | CONFIRMED | syncPull.ts:799-841, 868-904, 493-513 |
| Additive asset temp lives in the target's folder | CONFIRMED | syncPull.ts:820 |
| Inlay keys all in `inlays/`; write order body, meta, old-body delete | CONFIRMED | inlayKeys.ts:3-20, 76-85; inlayStore.ts:312-354 |
| Only the vector side is on the byte store | CONFIRMED | sideStores.ts:60-84, 208-238, 329-394; syncSides.ts:19-22 |
| Sides never additive | CONFIRMED | pullClasses.ts:329-351 |
| Hash-named asset equal by size alone | CONFIRMED | pullClasses.ts:255-283 |
| `drop_pull` only clear of a non-committing pull; `advance` push-only | CONFIRMED (Grep `pending = None` / `.drop_pull(` over src-tauri/src excluding tests_*: 2 + 1 hits, COMPLETE for that query) | base.rs:482-489, 558-594; pull.rs:158-173 |
| Record edits clone and mutate; fresh only on Missing | CONFIRMED | base.rs:328-342, 418-453; pull.rs:118-139; push.rs:989-1013; session.rs:246-263 |
| `BaseFile` `deny_unknown_fields` | CONFIRMED | base.rs:309-322 |
| Probe body format and caps; `MAX_REQUEST_OIDS`, `KEY_CAP`, `PULL_LIST_CAP`, `BASE_READ_CAP` | CONFIRMED | pull.rs:41-42, 405-422; view.rs:53; push.rs:60; base.rs:56, 61 |
| Keys resolve under the app data directory; asset guard requires `assets/` | CONFIRMED | chunked_io.rs:285-311; push.rs:798-822; asset_batch.rs:137-158 |
| `sync_file` opens write; Windows `sync_dir` uses BACKUP_SEMANTICS with write | CONFIRMED | durable_write.rs:263-285 |
| Assets and inlays not durable keys; store2 keys durable | CONFIRMED | tauriDurableWrite.ts:38-54; tauriFilesStore.ts:253-256, 271 |
| Precedent re-flush form; `reflush` null off Tauri | CONFIRMED | bootDispatch.ts:473-484; session.ts:295-310 |
| Stage holds every tree object | CONFIRMED | syncPull.ts:611-626 |
| `rust.s4a.decisions` records post-`pullDrop` base-read replies (DS4, DS6 record 2; DS5 record 6) | CONFIRMED (executed: PowerShell `ConvertFrom-Json -AsHashtable` on `src/ts/drive/sync/tests/syncVectors.json`, listed DS1-DS13 `pullDrop` fields and decoded records 2 and 6 as UTF-8 JSON) | same file |
| DESIGN "Untouched", landed page, hold steps | CONFIRMED | DESIGN.md:362-366, 398, 493 |
| PR1-PR4 text | CONFIRMED | S4a-advisor-r1.md:68-98 |

Commands run:
- File reads and searches (Read, Grep, Glob).
- `git rev-parse HEAD` and `git status --short` in the worktree.
- `git ls-files` filtered for the file names.
- Two PowerShell reads of `syncVectors.json` (key listing, and a decode of records 2 and 6).

No tests, builds or mutants were run. Every "predicted" outcome is reasoning from source.

## Artifacts

- This report: `C:\Users\yor42\AppData\Local\Temp\sync4b\gate1-r3.md`.
- Scratch directory `C:\Users\yor42\AppData\Local\Temp\sync4b\g1r3scratch\` was not created; nothing else was written.
- No repository writes, no git or index operations.
