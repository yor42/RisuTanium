[REJECT]

# Gate 1 round 1, PLAN-S4b r1 (#2584, #410 S4b): sync folder pull commit and replacing phase

Reviewer: opus-reviewer (fresh, independent), 2026-12-23. Read-only on the repository.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b` at 57fe2a5ae, clean except untracked
`Agents/mc/sync4b.md` and `Agents/stages/410/PLAN-S4b.md`. Plan read: `%TEMP%\sync4b\PLAN-S4b.md` (r1 plus "Resolved rulings").

## Summary

The plan is well grounded: its four source premises hold, it follows the DESIGN commit order (flush, hold, re-checks, 4b,
one carry commit, `landed`, replacing writes from the stage, base), it changes no store2 commit API and no `.bin`/`.rtb`
format, and the A-1/C6 prediction keeps edits made during the additive phase out of `base.state`. It is rejected for six
SUBSTANTIVE findings, all with small corrections:

- F1 (defect): with "every item attempted" and a single `sideStarted` id, a side the pull itself partly wrote (the MC-15731
  "restores only partly" case) is judged "mixed" by r4 unless it was the last side, so the G-s retry and offer never happen
  and the user gets a false "changed since" ask.
- F2 (defect): r4 judges a hash-named replacing asset "done" without writing it, because its `preOid` and `targetOid` are both
  the name oid. A repair interrupted by a crash is lost and the base still advances.
- F3 (defect, missing crash points): (a) a commit answered `committed` with `flushed: false` still gets `landed`; (b) replacing
  asset and inlay writes are not flushed before N21 records the base and deletes the stage. After a power loss either one can
  silently publish a reverted or mixed state at the next Sync.
- F4 (defect): r2's resume runs `pullPrepare` and b2's flush, which the plan says recovery never does. In a page that holds a
  landed hold (after `unconfirmed`), r3 then r2 waits on `dbWriteLock` forever.
- F5 (verification gap): the PR1 and PR2 tables are incomplete. Throws before b5 have no row. A b7 stage read that answers
  `missing` has no outcome, although MC-15732's way out depends on G-s counting it. The b8 and r3 `buildPortable` errors have
  no row. Rust branches are lumped into MB1-MB10. S4-DEL and S4b-E2E have no killing mutant.
- F6 (defect): MC-15730 says "the result names them", but no step or row puts the dropped unit refs in the result.

One Maintainer question (F3b, if it is not fixed). Eight EDITORIAL findings.

## Findings

### F1 SUBSTANTIVE: a side partly written by the pull becomes "mixed" at recovery, so G-s never fires (MC-15731)

- Classification: defect. Follow-up class: fix-in-this-PR.
- Governing contract: MC-15731 (a side whose restore skips records or fails is a failed item, retried, and Keep mine is
  offered after the second failed recovery); DESIGN G-s (D:148), M11 (D:114: `sideStarted` names "the one side that may be
  half-written"), M17 (D:120), I17 (D:515), 5.3 step 9 `landed` bullet (D:420).
- Evidence:
  - Plan b7: "every item attempted, failures and skips collected"; b7.3 writes `pull_side_started(id)` (N19) before each side.
    So after a failed side, the next side moves `sideStarted` on.
  - Plan r4: "== `preOid`, or the item is the `sideStarted` side (M76: that one only): to write; else mixed".
  - Side restore results that change the store: `restoreSection` clears, then writes (sideStores.ts:600-653). `ok` with
    `skipped` leaves the target minus the skipped records. `changed` and `write-failed` phase `write` leave a partial store
    (sideStores.ts:643-651). `plugin-safe-ls` clears key by key, so `write-failed` phase `clear` can be partial
    (sideStores.ts:272-274, 420-428). In every one of these the local `buildSide` oid is neither `preOid` nor `targetOid`.
- Failure scenario (predicted, by reasoning): the target replaces `side.iris` and `side.plugin-safe`. In-run, `iris` restores
  `ok` with an `unknown-tag` skip, which is the MC-15731 headline case. b7 continues, so `sideStarted` becomes
  `side.plugin-safe`, and the run stops `replace-failed`. At the next run r4 sees `iris` at neither `preOid` nor `targetOid`,
  and `iris` is not `sideStarted`, so the answer is `ask: 'mixed'`.
  - The G-s counter (N20) and the Keep mine offer after two failures are never reached.
  - The ask's copy says the items "changed since and still hold this PC's versions", which is false: the pull itself wrote
    them.
  - Use <device>'s repeats the same partial write.
  - When the failing side happens to be the last one written, the same fault instead takes the G-s path. So behaviour
    depends on side order.
- Test masking: S4b-GS uses "failing side backend". With one failing side that is also the last side written, the defect does
  not show.
- Smallest correction: the side loop stops at the first side whose result is not ok-without-skips, both in-run and in
  recovery mode. `sideStarted` then still names the only side that can be partial, which restores the M11 premise. r4
  exempts that side and re-applies it, N20 counts the failure, and the G-s offer comes at the second failure.
  - Assets and inlays may still be "every item attempted": their writes are atomic (chunked_io.rs rename;
    `writeAppInlay` commits at its meta write, inlayStore.ts:292-353).
  - Alternative: N19 keeps a set of sides the pull has started. That is a record change, and M76 must then be restated.
- Closure condition:
  - b7.3/b7.4 state the stop-at-first-side rule.
  - S4b-GS gets a two-side arm in which the failing side (ok with skips) is not last. It shows N20 counting and the offer at 2.
  - A mutant "side loop continues after a failed side" fails that arm.

### F2 SUBSTANTIVE: r4 marks a hash-named replacing asset "done" without writing it

- Classification: defect. Follow-up class: fix-in-this-PR.
- Governing contract: I17 and the 5.3 step 9 `landed` predicate (D:420). A replacing item not yet written is finished from the
  stage. 5.3 classes (D:390): a hash-named asset of another size is replacing, and the write is a repair.
- Evidence:
  - `classifyAssets`: a hash-named key of another size is replacing with `preOid = id32ToText(named)`, the name oid
    (pullClasses.ts:268-272). After 6b, `targetOid` equals the same name oid (P4a step 1.6b).
  - `localOidOf` gives a hash-named asset its name oid and never reads its bytes (syncPush.ts:526-537).
  - Plan r4: "== `targetOid`: done".
- Failure scenario: B holds `assets/<h>.png` damaged, with another size. A's root carries the good bytes. B's pull lands
  (N18), and the process is killed before b7.1 reaches that key.
  - At the next run r4 computes `localOidOf` (the name oid), which equals `targetOid`, so the item is "done". It is never
    written.
  - N21 advances the base with `baseStateAfter` (the target's bucket item at the target size), and the stage holding the
    good bytes is deleted.
  - The local bucket item has the damaged size (buckets carry size, buckets.ts:6-10), so L is true. The next push leaves the
    asset out as `unreadable`.
  - The repair is lost. The folder head then omits an asset whose good value this PC had in its stage.
- The same blind spot affects b3.2 (re-hash replacing items against `preOid`) for this class. It is harmless there: under the
  hold the asset is still replacing and is written in b7.
- Smallest correction: for hash-named assets, r4 compares the local size from the listing with the target bucket size. Equal
  means done; otherwise the item is written. Recorded `preOid` and `targetOid` cannot tell the cases apart.
- Closure condition: an S4-INTERRUPT arm (landed, killed before a hash-named repair) shows the repair written and base
  advanced, and a mutant "r4 ignores size for hash-named" fails it.

### F3 SUBSTANTIVE: two crash points missing between commit and base advance (power loss)

- Classification: defect (durable write order). Follow-up class: (a) fix-in-this-PR; (b) fix-in-this-PR, or a recorded
  maintainer acceptance (see Maintainer questions).
- Governing contract: durability and commit order (the brief's changed contract). P1/M10 (D:113): `landed` means "the commit
  landed", and the landed branch never reads the manifest (M85). M2/0.4: `base.state` is "this PC's state when it last agreed
  with the folder". MC-350: data is kept, never overwritten.

**(a) `landed` written after a commit whose flush was not confirmed.**

- `WriteResult.committed` carries `flushed`. `false` means "the bytes are written but the directory entry may not survive
  power loss" (contract.ts:63-69; commit.ts:72, 635, 956). The resolved-`unknown` path gives `flushed: undefined`
  (commit.ts:651, 973).
- Plan T22: "`committed` -> b6", and b6 writes N18 at once.
- Scenario: the commit-key replace is not flushed, and power is lost after N18 becomes durable. The base record lives in
  app-local data and store2 in app data, so their flushes are independent. After reboot the commit key names the pre
  manifest, but `landed` is true.
  - r4 never reads the manifest. It writes the target's assets, inlays and sides over the pre tree, then N21 advances the
    base with `baseStateAfter`.
  - The local digest now differs from `base.state` (manifest), so L is true. The next Sync's C2 push silently publishes
    the pre tree mixed with the target's sides and assets on top of the target.
  - r3 would have decided this correctly by manifest (equal to pre, so uncommit).
- Correction: map `committed` with `flushed === false` to the non-definite branch: `committing` kept, hold kept, no N18,
  stop `unconfirmed`. r3 then decides.
  - Whether `flushed: undefined` (a resolved unknown) also counts as unconfirmed is a designer choice to state.
- Closure: a T22 row and a mutant ("`flushed: false` mapped to landed").

**(b) Replacing writes are not flushed before the base is recorded and the stage deleted.**

- `isDurableKey` excludes `assets/` and `inlays/` (tauriDurableWrite.ts:50-54). The asset writer is opened
  `durable: isDurableKey(key)` (tauriFilesStore.ts:255, 271), so `finish()` renames without `sync_file` or `sync_dir`
  (chunked_io.rs, the `durable` branches around the rename). `writeAppInlay` writes the body and then the meta through the
  same store (inlayStore.ts:337-349).
- N21 then writes the base durably and deletes the stage (plan N21; `durable`, base.rs:657-664).
- Scenario: B pulls A's change to literal asset Y. b7 renames Y without a flush, N21 is durable and the stage is deleted,
  then power is lost.
  - Y reverts to B's old value, or to unflushed data (on NTFS, metadata can survive while data does not).
  - `base.state` says Y is at A's value, so L is true. B's next Sync pushes Y's old or garbled value as an ordinary
    fast-forward, and A pulls it back.
  - This is a silent revert of A's edit across PCs. The only local copy of the good bytes (the stage) is already gone.
- K24-K31 cover process kills only. No row covers a power loss after N21.
- Side stores (IndexedDB/localforage, `localStorage`) have no flush the page can force; that residue can only be named.
- Smallest correction: before N21, flush every asset and inlay file b7 wrote, plus its folder. One option is a new Rust
  command over the written keys (`sync_file` plus `sync_dir`, under the existing key rules). Then add a K row "power loss
  after N21" whose answer is "every replacing asset and inlay is durable", and name the side-store residue as a limitation.
  - If the maintainer prefers to accept the window, record it with its consequence (a silent revert published at the next
    Sync), and add the K row as an accepted limitation.
- Closure: the flush step and a Rust row; or a recorded acceptance, plus the K row either way.

### F4 SUBSTANTIVE: the recovery path r3 -> r2 -> resume flushes, which can deadlock in a landed page

- Classification: defect. Follow-up class: fix-in-this-PR.
- Governing contract: the landed-page rule (D:373, 5.1.2 step 8). A page holding a landed hold runs only root-only publishes
  and recovery writes. `dbWriteLock` stays closed for the page's life (rtbRestoreHold.ts:88-101, release(true)).
- Evidence:
  - Plan b0: "Recovery (r1-r4) ... do not flush and are allowed".
  - Plan r2: "`pull_drop` (N5) then a fresh `pullPrepare` + b1-b9 ... no dialog". b2 is "`deps.flush()`, then
    `deps.acquireHold(busy)`".
  - Plan r3: "== `pre.manifestOid`: `pull_uncommit`, then r2".
  - Plan T22 maps `failed` and `abandoned` (definitely not landed, commit.ts:68, 83) to `unconfirmed` with the hold kept and
    the b0 flag set.
- Scenario: in-run the commit answers `failed`, so the stop is `unconfirmed`, the hold is kept and the flag is set. A second
  Sync in the same page runs S5's run-start recovery (allowed by b0): r1 then r3 (manifest equals pre), `pull_uncommit`, then
  r2 (local equals pre), `pull_drop`, then `pullPrepare` and b2's `deps.flush()`, which waits on `dbWriteLock` forever. The
  busy entry never ends: a softlock.
- Smallest correction: r2's resume passes through the b0 gate before `pull_drop` (in a landed page it answers `restart` with
  nothing written), or r2 answers `resume` and its caller runs `pullRun`, which checks b0.
  - Also state r4's frame in a fresh page. No hold is taken, so b9 there only marks the reload and reloads; it has no
    `release(true)` to call.
- Closure: the r2 rule stated, and an S4b-LANDEDPAGE arm (recovery in a landed page with the manifest equal to pre answers
  `restart` without a flush, within 1 s).

### F5 SUBSTANTIVE: PR1/PR2 completeness gaps (statuses without an arm or mutant, Rust branches without a mutant)

- Classification: verification-gap. Follow-up class: fix-in-this-PR.
- Governing contract: S4a-advisor PR1/PR2 (P4a:39-48). Every status of every source the pull reads has an outcome, an arm and
  a mapped-wrong mutant; each state-classifying Rust branch has a Rust mutant. The brief asks that every status have a
  killing mutant.
- Gaps found:
  1. Throws before b5 are in no table: `readCommit` rejects (b3.1); `acquireRestoreHold` rethrows after releasing
     (rtbRestoreHold.ts:104-110); `buildSide`/`localOidOf` throw (b3.2); `guard.check()` rejects. The plan says "every
     stop before b5 calls `release(false)`", but a throw is not a stop.
     - Needed: an arm "any throw before b5 releases the hold, writes nothing, and keeps pending and stage", and a mutant.
     - Why it matters: an unreleased hold leaves `dbWriteLock` closed, so the page stops saving.
  2. b7 `stage_read` after the commit (`missing`/`damaged`/`io`) has no outcome; T20 covers b1 only.
     - MC-15732 keeps the `io` stop and defers the re-stage, and the plan's own Q3 reasoning names G-s as the way out.
     - The plan must say that in recovery mode such an item counts as a failed item (N20) under G-s. Without that the stop
       repeats every Sync with no in-app clear (P2, D:122-124).
  3. `buildPortable` at b8 (the table) and at r3 (the manifest oid) can throw `PortableError`
     (`store-damaged`/`newer`/`moved`/`io`, portable.ts:31-56). There is no arm.
  4. `readUnit` failing on a staged parent at b1.2 (restoreBuild.ts:105-111 precedent throws). There is no arm.
  5. T27 `store-damaged` (an unreadable commit key) and T26 outcomes have no mapped-wrong mutant: r3 "== pre" mapped to
     landed, which S4-INTERRUPT(h) needs; r2 "not equal" mapped to resume; r4 "done" mapped to "to write".
  6. MB1-MB10 lump about 20 Rust state branches into 10 mutants. The branches:
     - N16: committing, landed and no pull pending each `order`; bad body; lineage cap.
     - N17: `!committing`; landed.
     - N18: idempotent when landed; `!committing`.
     - N19: not landed; bad id.
     - N20: no entry `internal`; not landed `order`.
     - N21: not landed; `baseState` missing.
     - N22: `false` to null; `true` (unspecified, E5); `failed` omitted at 0.
     PR1 wants one Rust mutant per branch, numbered.
  7. S4-DEL and S4b-E2E have no mutant; their red-before-green is only "the feature is absent" (see E1). Candidates: "the
     commit keeps local parents the target lacks" for S4-DEL; "b8 not run, pending kept" for S4b-E2E.
  8. Statuses that cannot occur should say so, as PR2 asks ("an arm left out carries its reason"), instead of getting
     mutants only a fake can kill:
     - T21 `refused`/`declined`: on Tauri `acquireRestoreHold` returns only `held` or throws (rtbRestoreHold.ts:54-78).
     - T24 `omitted`/`newer`/`absent`: a `restore` action never returns them (sideStores.ts:669-697).
- Closure condition: each item has an arm, a stated outcome and a numbered mutant (or a stated unreachability), and item 2 is
  stated as a counted failed item.

### F6 SUBSTANTIVE: MC-15730's "the result names them" has no step or row

- Classification: defect (breach of a settled ruling). Follow-up class: fix-in-this-PR.
- Evidence: MC-15730 (Agents/mc/sync4b.md): "this PC's copies of those units go, as a `.rtb` restore does, and the result
  names them". Plan b1 rule 4 commits the target tree as is, and b9 answers `pulled`. No step adds the target's omitted unit
  refs to the result, and no row asserts it. S4-EQ's unit arm (MB47) checks the digest only.
- Smallest correction: the `pulled` result, and the r4 completion result, carry the target's `omittedList` unit refs (kind,
  ref, reason) that this PC's tree no longer holds. Add an S4-EQ unit-arm assertion and a mutant ("result drops the unit
  names").

### E1 EDITORIAL: "RR" overstates the class

DESIGN:558 says no regression reproducers exist for #410: no shipped defect is fixed. The RR rows (S4-ONE, S4-EQ,
S4-OMITPULL, S4-DEL, S4b-E2E) are red on 57fe2a5ae only because `pullRun` stops at `prepared`. Any implementation that
completes a pull, right or wrong, turns them green. Relabel them as behavioural guards whose evidence is their mutants (see
F5 item 7).

### E2 EDITORIAL: definite-refusal stop codes, and N17 failure handling

- T22's definite refusal names no stop code; I22 needs one per stop (e.g. busy abort `busy`, `base-unnamed` `saved`, the
  others `refused`).
- b5 says an N17 failure is followed by `release(false)`, while T23 says "from b5 with the hold kept". Both are safe; pick
  one.

### E3 EDITORIAL: source of the local manifest fields

b1.3 uses "local current req" and "the local current manifest's" `legacyKeep`. `PullPrepared` carries neither
(syncPull.ts:147-161). Name the read (the decision-time manifest under `prepared.base.currentKey`; the b3.1 seq re-check
covers it).

### E4 EDITORIAL: DS19 provenance and the rust.s4a vectors

"DS19 ... produced by the S4a code path" is impossible once `begin_pull` writes the new form (base.rs:443-444 changes). Name
the frozen S4a vector bytes in `syncVectors.json` as the source. State whether `rust.s4a` decision vectors are regenerated:
their records change when `sideStarted` is written as null or omitted.

### E5 EDITORIAL: N22 and `sideStarted: true`

N22 does not say how `sideStarted: true` is read. S4a never writes it. State whether it is refused (`base-damaged`, kept) or
read as null.

### E6 EDITORIAL: carry an S7 obligation for pages left holding a landed hold

After `unconfirmed` or `replace-failed` the page keeps `dbWriteLock` closed. Edits typed afterwards are never saved and are
lost at restart. The restore shows a blocking wait for its unconfirmed case (rtbRestoreInstall.ts:460-461). Name an S7
obligation: block editing or reload in those states. A `replace-failed` stop could also finish with b9's reload, since r4
retries at the next run.

### E7 EDITORIAL: R5 names the wrong residual

B5 claim ACCEPTED: a carried leaf is never read, the commit only judges `namesManifest` (commit.ts:666-676, 719-725), and the
push's dedupe trusts the same table. But a table hit requires the bytes and CRC of the Ref that store2 itself verifies on
read, so bit rot in the unit is caught by store2. The real residual is a table entry whose oid was wrong when it was
recorded. Reword R5.

### E8 EDITORIAL: inherited packs are dropped silently

`pull_drop` (r2) and N21 drop a pull pending's inherited `pending.packs` (base.rs:429, 482-489). They are only a dedupe cache
for a push that cannot resume, so nothing is lost, but the plan should say so (the S6 obligation names them).

## Maintainer questions

- (F3b, only if the designer does not add the flush) Accept that a power loss within the OS write-back window after a pull
  completes can revert replaced assets and inlays on this PC, and that the next Sync then publishes the reverted values
  silently? The alternative costs one Rust flush command over the written keys (the size is the designer's estimate).

## Non-blocking improvements (advisory)

- The portable form dedupes leaves by oid, so the pulled tree can name one store2 unit from several parents, for example
  identical empty chat chunks. I found no store2 path that deletes by owner: deletes go through `removeBatch` (GC). A row
  that edits one of two chats sharing an identical chunk after a pull would prove the shared-unit case.
- T22 maps `failed` and `abandoned` (definitely not landed) to `unconfirmed`. That is safe but costs a page restart. The
  restore maps them to a definite stop (rtbRestoreInstall.ts:266-273). Optional.

## Rebuttals from the previous round

None (round 1).

## Simpler path (advisory, MC-777)

F1 is structural. It comes from combining "every item attempted" with a single-id `sideStarted` marker. Stopping the side
loop at the first failed side removes the failure class without a record change and is simpler than either alternative. The
rest of the complexity (three-phase markers, the stage, the A-1 prediction) is required by DESIGN 0.1-0.4 and 5.3 and is not
reduced by a bounded rewrite. Otherwise none found.

## Evidence: premises checked against source (57fe2a5ae, reasoning from reading, no execution)

| Plan premise | Result | Source |
|---|---|---|
| `sideStarted` is a bool in the record; DESIGN needs a side id | CONFIRMED | base.rs:244-245 (`Option<bool>`), :444 (`Some(false)`); baseRecord.ts:41, 151-153, 173 |
| `PieceWriter.finish(finalKey)` keeps an existing value; `finish()` replaces | CONFIRMED | contract.ts:86-93; chunked_io.rs final-target branch (`is_file` -> discard temp) and `rename_with_retry` (durable_write.rs:316-330, `ops.rename`) |
| Carried leaves are never read (B5, R5) | CONFIRMED by construction; R5 wording EDITORIAL (E7) | commit.ts:666-676, 719-725, 930 (carry judged by `namesManifest` only); portable.ts:147-163 (table trust by bytes and CRC) |
| Resume via `pull_drop` and a fresh `pull_begin` is safe (B8, O-S5-1) | CONFIRMED for data; frame defect F4; packs E8 | base.rs:482-489 (drop refuses `committing`), :441 (fresh `replacing`); pull.rs:160-172 (drop removes stage) |
| No store2 commit-API change | CONFIRMED | commit.ts:209-241, 1034-1041 (`commit` takes Carry, force, label) |
| Busy abort raw or wrapped; guarded committer; `platform` import | CONFIRMED | rtbRestoreHold.ts:5, 161-192; commit.ts:99-104, 756-768 |
| Decision read and `checkAuthoritativeBase` compare `seq` | CONFIRMED | syncPull.ts:233-247; rtbRestoreHold.ts:152-158 |
| Omitted unit name is the writer's tail (Q1 premise) | CONFIRMED | exportClosure.ts:59-66, 294-299 |
| Portable manifest drops four fields | CONFIRMED | portable.ts:223-227 |
| `applySideAction` result set | CONFIRMED; three statuses unreachable for `restore` (F5 item 8) | sideStores.ts:276-283, 569-697 |
| Hash-named replacing `preOid` = name oid | CONFIRMED (basis of F2) | pullClasses.ts:268-272; syncPush.ts:526-537 |
| Asset and inlay keys are not durable keys | CONFIRMED (basis of F3b) | tauriDurableWrite.ts:50-54; tauriFilesStore.ts:255, 271 |
| `holdVectorPersist` is re-entrant (the vector side restore under the hold does not deadlock) | CONFIRMED (counter) | vectorPersist.ts:489-499; sideStores.ts:337-339 |
| `restoreSignal` fires on zero table hits (b8 table must hold new tails) | CONFIRMED | syncTable.ts:170; syncPush.ts:431 |

Failure scenarios in the brief:

- A crash at every point between hold and base advance:
  - K20-K31 hold for process kills.
  - Missing: power loss after `committed` with `flushed: false` (F3a) and after N21 (F3b).
  - r4 mis-judges two classes: F1 and F2.
- An edit during the additive phase absorbed into `base.state`: not absorbed.
  - Omitted asset and inlay refs use decision-time values (b1.5, A-1), and S4b-A1 with MB32 kills the hold-time variant.
  - Sides are re-hashed under the hold (b3.2).
  - Equal and additive items edited by the app keep L true; that is the safe direction.
- A replacing write failing every recovery (G-s, MC-15731): broken for partly written sides (F1); stage-missing outcome
  unspecified (F5 item 2).
- A folder at a target key after the probe (B7): handled. r2 drops the pending and re-runs `pullPrepare`, whose probe stops
  `damaged`/`key` with nothing pending.
- A store2 commit-API change sneaking in: none.
- `.bin`/`.rtb` (MC-175, MC-223): no export or restore format is touched. `label: 'import'` stamps `replaced` on the commit
  key (commitKey.ts:160-161), as a restore does.
- MC-350: newer or unparsable records stop and are kept. `stop_stale` runs first (pull.rs:61-79). An S4a-form record is read
  leniently (N22, E5).

Commands run: file reads and searches only (Read, Grep, Glob, PowerShell listing). No tests, builds or mutants were run; every
"predicted" outcome above is reasoning from source, not execution.

## Artifacts

- This report: `C:\Users\yor42\AppData\Local\Temp\sync4b\gate1-r1.md`.
- Scratch directory `C:\Users\yor42\AppData\Local\Temp\sync4b\g1scratch\` was created and left empty.
- No repository writes, no git or index operations.
