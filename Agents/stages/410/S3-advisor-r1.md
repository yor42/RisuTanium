RECOMMENDATION: stop patching answer matching; land one shared-cause correction in this PR (a per-ref outcome carried from plan to root, with oid used only for dedupe and presence), behind a one-page PLAN-S3 addendum that is reviewed before the coder starts. No re-plan of S3b, no wire or persisted-format change is required.

# Senior-advisor report: S3b push seal path (#410 S3, #2582), dispatch sync3-adv-1

## Summary

- **Trigger.** Three consecutive substantive Gate 2 [REJECT] rounds on one contract (round 1 Defect A, round 2 G2C-1, round 3 G2D-1). The escalation applies.
- **Verdict on the dossier's hypothesis.** CONFIRMED by source. All three findings come from one structural choice: the page uses an oid computed before sealing as the identity of a named slot (asset key, inlay id, side id).
- **The class is wider than the three findings.** I found 4 more places with the same assumption that no round has reported (inventory items D4 to D7). All 4 are traced by source; none was executed by me. One of them (D6, inlay size) is deterministic on an existing tested path, not a race.
- **Size.** The correction is confined to three ranges of `src/ts/drive/sync/syncPush.ts` (the Sealer, the final-entry block of `publishBuild`, and the repair step). Rust needs no change; one optional Rust change (return the sealed size) is recommended.
- **Blocking caveat.** The test fake answers differently from Rust for a repeated oid in an open pack (S2 below). Until that is aligned, the new duplicate-content fixtures do not prove native behaviour.
- **Product trade-offs for the maintainer:** none found. One plan-level accepted limitation must be written down (see "Accepted limitation to record").

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, branch `claude/sync3`, HEAD 99dc18d68 plus the uncommitted S3b diff. `syncPush.ts` and `push.rs` are hash-identical to the fix4 good copies and to the round-3 scratch copy (SHA-256 prefixes 118A9191C3FE9EED and AD6AC74C3B3FB13F). All line numbers below are for that snapshot.

## ROOT CAUSE

A root names content through three kinds of named slot: asset key to oid (buckets), inlay id to oid (buckets), side id to oid (side map). The rule each slot must obey:

**INV-REF.** A slot is bound to oid X only if both hold:
- (a) X was computed from a read of that slot's own source (its plan-time hash, or a seal-time re-hash of its own source), or X is the parent root's entry for that slot (carry, DESIGN 0.3 step 2);
- (b) an object X is verifiably there: present per `need`, or sealed OK in this run and not handed back since.

The implementation has no object that represents a slot between the build and the root. It represents only oids:
- the build keeps one source per planned oid (`held`);
- the Sealer keeps one outcome per planned oid;
- `publishBuild` asks "what happened to this oid" for every slot.

So whenever two slots share an oid, or an answer has to be tied back to a slot, the page infers the slot from the oid. Round 1 inferred it from answer position, round 2 from oid equality with a sealed set, round 3 from the planned oid. Each fix removed one inference and left the missing identity in place. fix4's owner tag is correct and stays; it solved the wire half only.

Where sharing comes from (so the fixtures are grounded):
- **Sides.** A side body has no id inside it, and an empty store yields an empty body (`syncSides.ts:68-74`). Every empty side shares one oid. This is the normal first-push state.
- **Assets.** The oid is the hash of the raw bytes. Two literal keys with equal bytes share it. So do a literal key and a hash-named key, and two hash-named keys that differ only in prefix, extension or hex case (`buckets.ts:42`, `:65-77`).
- **Inlays cannot share.** The inlay id is inside the hashed plaintext (`inlayPlain.ts:38`). Two inlay ids never have one oid. The "shared-oid inlays" fixture in the brief is unreachable by construction; the right test is a guard on that premise (see test shapes).
- **Convergence.** A re-hashed oid can equal another slot's oid at any time (G2C-1 shape; a side that becomes empty).

## MISSED INSIGHT

1. **The per-ref plan entries already exist.** `PushBuild.assets`, `.inlays` and `.sides` are per-slot lists with key, planned oid and size (`syncPush.ts:131-149`). The defect is that the Sealer is fed from `build.held` (oid to one source) instead of from those lists. The correction is to route the lists through the Sealer, not to invent a new plan structure.
2. **Dedupe and presence are content questions; outcome is a slot question.** `need`, the closure, verify and pack-level duplicate handling are correctly keyed by oid and should stay so. Only the outcome and the source must be keyed by slot. The three rounds blurred the two.
3. **Verify cannot be the net.** It checks that every named oid is present, not that a slot names its own bytes. G2C-1 and G2D-1 both passed verify. The only possible net is on the page, before `pushPrepare`.
4. **A missing outcome is read as success.** `outcomeOf` falls back to "ok at the planned oid" for a needed oid with no outcome (`syncPush.ts:916`). That turns every lost work item into a claim that an unsealed object exists. See D4 and D5.
5. **The page already hashes a side at seal time and throws the result away.** `plainOf` calls `buildSide`, which returns the body and its oid, and keeps only the body (`syncPush.ts:466-469`; `syncSides.ts:74`). The page then asks Rust to discover the mismatch by oid.
6. **Size is a property of the sealed bytes and is not carried with the oid.** Rust has the size of the re-hash and discards it (`push.rs:709`); the page reads the file a further time to get it back (`rehashedSize`), or, for inlays, keeps the planned size.

## Inventory: every oid-as-identity assumption found

Scope read whole: `syncPush.ts`, `portable.ts`, `buckets.ts`, `stateDigest.ts`, `syncSides.ts`, `localState.ts`, `inlayPlain.ts`. Read in part: `push.rs` 225-290 and 474-893 (put, hash and asset paths), `pack.rs` 280-479, `view.rs` 440-474, `syncNativeFake.ts` 476-625. Not read: `syncNative.ts` encode/decode (round 3 checked it), `syncView.ts`, `snapshotRoot.ts`, `syncTable.ts`, `session.rs`, `base.rs`, and the verify, advance and recover parts of `push.rs`.
Count: 18 items found, 18 listed. COMPLETE for the seven TS files read whole. PARTIAL for Rust (the put path only) and for the files not read.

### Must change (9)

| # | Where | Assumption | Status |
|---|---|---|---|
| D1 | `syncPush.ts:528-530` (assets), `:543` (inlays), `:552` (sides); doc `:152-153` | `held` keeps one source per planned oid for slot kinds; the last slot wins | G2D-1 step 1, reproduced in round 3 |
| D2 | `syncPush.ts:600`; writes `:615`, `:647`, `:685`, `:690`, `:734`, `:739`, `:824-831`; delete `:720` | One outcome per planned oid. Besides the reproduced case: a seal-time unreadable (`:647`, `:829`) and a hash-named asset's `unreadable` (`:829`, then permanent at `:940-943`) also spread to every slot sharing the oid | G2D-1 step 2; the unreadable spread is traced, not executed |
| D3 | `syncPush.ts:914-917`, used at `:928`, `:948`, `:977` | The final entry of a slot is looked up by its planned oid | G2D-1 step 3 |
| D4 | `syncPush.ts:916` | A needed oid with no outcome counts as ok at the planned oid | NEW, traced |
| D5 | `syncPush.ts:672-678`, fed by `:742` and `:695-703` | `again` drops an entry whose claimed oid is already queued. Two slots that re-hash to one oid in the same settle leave the second with no outcome; D4 then names its planned oid, which was cut out of the pack. The root publishes and verify fails | NEW, traced |
| D6 | `syncPush.ts:950`; `:931` with `:1077-1080`; `push.rs:709` | Size is taken from the plan or from a separate read, not from the bytes sealed. An inlay re-sealed under a new oid keeps its planned size, on every re-seal whose length changed. An asset's size comes from a third read with no oid check | NEW, traced. The existing inlay test uses two bodies of equal length (`syncPushRows.test.ts:136`, `:146`), so it cannot see this |
| D7 | `syncPush.ts:1112-1126`, `:1160`, `:1178`; `:610-616` | Repair: one source per missing oid; `repaired` counts any ok outcome even when the object was re-sealed under a different oid, so the missing oid is reported repaired while still missing (against I20, `DESIGN.md:518`). A rotted tail marks the oid gone though another tail may hold it | Round-3 lead, now CONFIRMED by source; not executed |
| D8 | `syncPush.ts:789`, `:810-811`, `:882-884`, `:893-895`, `:907` | Queue and dedupe helpers keyed by planned oid. Correct today only because work items are unique by oid; they must be keyed by slot once work items are slots (`unique` stays valid for tree objects at `:1003`) | Follows from D1 |
| D9 | `syncPush.ts:1043-1048` | `counts.bytes` sums planned objects; re-sealed and carried entries are not counted | Minor, informational field |

### Reviewed and safe as they are (9); state them in the addendum so the next round does not refile them

| # | Where | Why it is safe |
|---|---|---|
| S1 | `syncPush.ts:663-671`, `:680`; `push.rs:598-612` | `put_objects` answers are matched by claimed oid. Exact as long as no two frames of one call claim the same oid. That is true today by accident and must become a stated, asserted invariant of batch building |
| S2 | `pack.rs:420-422`, `push.rs:485` | A second object under an oid the open pack already holds answers OK without its bytes being read. This is content dedupe and is consistent with INV-REF. But the fake hashes first and answers MISMATCH (`syncNativeFake.ts:484-491`, `:586-587`). Align the fake and pin the Rust behaviour with a test before trusting duplicate fixtures |
| S3 | `portable.ts:209`, `:231` | Tree sources by oid. The tree is content-addressed (a parent frame embeds child oids) and a leaf mismatch rebuilds the whole tree (`syncPush.ts:610-613`). Safe in a push; the repair caveat is D7 |
| S4 | `syncPush.ts:569-584`; `view.rs:457-468` | `need` by oid: presence is a property of content |
| S5 | `syncPush.ts:515-526`; `push.rs:659-677` | `hash_assets` answers by position: Rust pushes exactly one answer per request and has no groups |
| S6 | `buckets.ts`, `stateDigest.ts`, `localState.ts`, `syncSides.ts` | Pure functions of per-slot inputs. `buckets.ts:107-110` throws on a repeated key |
| S7 | `syncPush.ts:848-869` | The parent carry is looked up by slot key |
| S8 | `syncPush.ts:716-723` | A handed-back oid also releases slots sealed under it in finished packs. Extra copies only; accepted in round 3 |
| S9 | `syncPush.ts:1017-1042` | The closure is built from the final entries; correct once the entries are |

## RECOMMENDED STRATEGY

### 1. The correction (direction only)

**Model.** A work item for the three slot kinds is a slot, not an oid. It carries the slot identity (set plus key or id), its current claim (an oid computed from its own source, with the size of that read), an attempt count and how to read its source. The Sealer records one outcome per slot: ok with the final oid and the size of the sealed bytes, or changed, unreadable, too-large. Tree kinds (leaf, parent, bucket, omitted list) keep oid identity.

**Dedupe stays, as a pack-level optimisation over claims.** Slots that currently claim the same oid form one group. One object is sealed per group, from one member's source.
- The group's object seals OK under the claim: every member is ok at that oid. Each member's claim came from its own source, so INV-REF holds.
- The member whose source was read turns out to differ (Rust answers OK under another oid for an asset, or a mismatch for a side or inlay): only that member leaves the group. It follows DESIGN 0.3 on its own evidence. The rest of the group stays queued and is sealed from the next member.
- The member read is unreadable or changed: that outcome goes to that member only. The rest stays queued.
- A re-hashed claim equals an oid already sealed in this run: the slot is bound to it without a new object. It equals a claim still queued: the slot joins that group. It is never dropped.
- An oid is handed back by an abandoned pack: every slot bound to it loses its outcome and is queued again.

**Memory slot kinds (sides and inlays): read every needed slot at its seal and hash the bytes in hand on the page.** The slot's seal-time oid is the hash of what was just read; a mismatch is "that hash differs from the claim", decided per slot before anything is sent. One frame goes out per distinct verified oid. This is what makes S1 exact by construction, and it satisfies A6 literally ("every mutable kind re-reads at seal"), which oid-level dedupe does not for six of seven empty sides today. It costs nothing for sides (the oid is already computed) and one more hash per needed inlay. Keep the existing re-read and second-attempt steps so the S3-RESEAL1 and S3-HASHALL read counts stay as written; do not switch to the single-buffer option of DESIGN 0.3 in this PR.

**Asset slots: one request per group, read by Rust, answered by owner tag (fix4, unchanged).** Members not read are bound to their plan-time oid when the group's object seals.

**The net.** Before `pushPrepare`, check every final entry: its oid is the slot's own recorded outcome, the slot's planned oid of a not-needed object, or a parent carry; and it is present or sealed in this run. Anything else stops `internal` before the root exists. Remove the D4 fallback: a needed slot with no outcome is `internal`.

**Size travels with the oid.** Same oid means same bytes, so an outcome at the claim uses the claim's size. For an asset sealed under a new oid, prefer returning the size in the `put_assets` answer (Rust has it at `push.rs:709`), and delete `rehashedSize`. Fallback that needs no Rust change: keep the extra hash call but accept its size only when its oid equals the sealed oid, otherwise treat the slot as changed. For sides and inlays the size is the length of the bytes in hand.

**Rounds.** `MAX_SEAL_ROUNDS` bounds abandonment. Moving on to the next member of a group must not consume it, or a large group of identical files that are all being rewritten ends in a false `internal`.

### Functions that change

`src/ts/drive/sync/syncPush.ts`:
- `PushBuild.held` and `buildAll` (`:484-565`): `held` keeps tree objects only; slot kinds stop being inserted (`:528-530`, `:543`, `:552`). The per-slot lists are unchanged.
- `plainOf` (`:461-473`): the side and inlay branches also yield the oid of what they read.
- `Sealer` (`:586-836`): `outcomes` (per slot for slot kinds), `memory`, `settle`, `remember`, `takeSealed`, `mismatch`, `assets`, `release`, `drain`, `settleAsset`.
- `publishBuild` (`:886-1074`): the dedupe input and `todo` (`:893-911`), `outcomeOf` and the three final-entry loops (`:914-991`), the new check before `:1071`, `counts.bytes` (`:1043-1048`).
- `rehashedSize` (`:1077-1080`): removed, or constrained as above.
- `unique` (`:882-884`): tree objects only.
- `holdableOf` and `repairOwnTip` (`:1112-1180`): a missing oid maps to every slot that claims it; each is tried until one seals under that exact oid; `repaired` counts only an outcome at the missing oid.

Optional, recommended: `push.rs` `AssetPut` (`:245-248`), `put_assets` (`:682-699`), `put_asset` (`:704-726`), `encode_asset_puts` (`:955`); `syncNative.ts` `decodeAssetPuts` and `AssetPutResult`. This is the reply of a command that is new in this PR; pack, index, envelope and record bytes are untouched.

Test support: `syncNativeFake.ts` `store` and `putAsset` (S2).

Not changed: `portable.ts`, `buckets.ts`, `stateDigest.ts`, `localState.ts`, `syncSides.ts`, the Rust state machine, durability order, verify, advance, recovery.

### 2. Does it fit this PR?

Yes. It is one mechanism in one file, it changes no format and no commit order, and it removes code (the fallback, `rehashedSize`, the oid-keyed retry dedupe). A re-plan of S3b's push is not warranted.

What is warranted is a minimal re-plan of the Sealer, because this is the third rejection of the same contract and the plan text itself carries the assumption once (step 12: "this run's build still holds (oid -> source map)", `PLAN-S3.md:218-219`). The addendum, about one page:
1. INV-REF, as the contract Gate 2 judges.
2. Step 6: dedupe by oid, outcome by slot; S1 as a stated invariant; the rounds rule.
3. Step 12: a missing oid maps to slots; repaired only at the missing oid.
4. The choice for memory kinds (page hash at seal, A6 kept) and the size rule.
5. The accepted limitation below.
6. The safe list S1 to S9.
7. A new test row with its mutants (below).

Route per gates: the designer writes the addendum, a fresh `opus-reviewer` checks it (changed critical contract: which oid a write-once root names for a slot), then one implementation, then Gate 2 round 4 by a fresh reviewer seeded with the verdicts. The round count continues.

### Accepted limitation to record

A slot that shares its planned oid with another needed slot, and is not the one whose source is sealed, is not re-read at seal for assets. The root carries its plan-time value. That value is consistent (the slot's own bytes at hash time, and the object exists), and a later change makes L true, so it goes up at the next Sync. Round 3 already accepted this shape (its control variant). With the page hash at seal it does not apply to sides or inlays.

### 3. Test shapes that catch the class

**One oracle, used by every case.** The fixture records, per slot, every byte string its source returned during the run. After the push, for every entry of the root:
1. the plaintext of the object it names is one of that slot's own recorded values, never another slot's;
2. every named oid is in the folder, the run does not end `verify-failed`, and the base advances;
3. a bucket entry's size equals the length of the object it names;
4. `root.state` equals the state recomputed from the root's own entries;
5. `omitted` names only slots whose own source failed;
6. with the sources now still, the next run pushes exactly the slots whose bound value is stale, and the run after it is quiet.

**Matrix (each axis is small; cross them, not one hand-written case per finding).**
- Sharing: 7 empty sides; two sides with equal non-empty bodies; two literal assets with equal bytes; a literal and a hash-named asset with equal bytes; two hash-named keys for one hash; a group larger than both the asset batch of 16 and the round cap of 32.
- Change between build and seal: none; the member that is read; a member that is not read; every member; a member that changes on every read; two slots with different planned oids changing to equal bytes (D5); a slot changing to bytes another slot already holds (G2C-1 shape); a member unreadable at seal; a corrupted hash-named member.
- Pack events: none; a pack boundary between members; a held object handed back after its group sealed; the request's own pack abandoned.
- Mode: first push with no parent; a push with a parent to carry from; repair.

**Named cases that must be red on the current snapshot** (reproducers, shown failing first): round 3's two probes; D5 (expect a published, verified root; today verify fails); D6 with an inlay whose second body has another length; D7 (a literal asset of the base closure is missing and its file changes before the repair seal: expect repaired 0, gone 1).

**Guards** (pass before and after; say so): two inlay ids with equal repr, mime, fields and body have different oids; a Rust test that a second asset request for an oid the open pack holds answers OK under that oid with its owner tag; a fake parity test for the same; the owner encoding with an owner other than 0 (round 3 E-1).

**Mutants to kill:** outcomes keyed by planned oid; a diverged member's oid applied to its group; the group not sealed again after its read member leaves; a claim collision dropped; missing outcome read as ok; size taken from the plan after a re-seal; repaired counted on status alone; member rotation counted against the round cap; the pre-publish check removed.

## NEXT INVESTIGATION

Each is one scratch probe outside the repository; none was run by me.

1. **D5.** Two sides with different non-empty bodies, both changed to one equal body between `pushBegin` and their seal, first push.
   - The run ends `verify-failed`, or the root names an oid absent from the folder: D5 and D4 are confirmed; add as a reproducer.
   - The run publishes and verifies with both sides at the new oid: my trace is wrong; find what queues the second entry before changing `again`.
2. **D6.** The existing inlay re-seal test with a second body of another length, asserting the bucket size.
   - Size equals the old length: confirmed; reproducer.
   - Size is correct: find where it is corrected, and drop D6 for inlays.
3. **D7.** As described under named cases.
   - `repaired` is 1 and the missing oid still has no location: confirmed.
   - Otherwise: drop the count part of D7; the one-source-per-oid part stands by source.
4. **S2 on Rust.** `put_assets` with two requests for one oid where the second file differs.
   - OK under the claimed oid for the second: the fake must model it before round 4.
   - Mismatch and re-hash: my reading of `pack.rs:420-422` is wrong for this path; the fake is right and S2 needs no change.
5. **Severity of D6 downstream.** Whether the S4 pull plan checks a bucket entry's size against the fetched object. DESIGN 5.2 (`DESIGN.md:377-378`) names the oid check only.
   - S4 will check size: D6 makes a pull fail on a root this build wrote; blocking.
   - It will not: D6 still costs one spurious push (the next build computes another state); fix it here anyway, since it is the same mechanism.

## DO NOT

- **Do not special-case empty sides** (skip them, give each a distinct value). It removes the reproduced symptom and leaves duplicate assets, equal non-empty sides and convergence.
- **Do not put the side id into the hashed bytes** to stop sides sharing. It changes the object-id rule of DESIGN 1, does nothing for assets, and hides the missing identity.
- **Do not take only the narrow variant** ("mark the changed source's slot, re-queue the oid from another") on top of the oid-keyed outcome map. It closes D1 to D3 and leaves D4 to D7 for round 4.
- **Do not add an owner tag to `put_objects` as the fix.** The wire is already exact when claims are unique per call; the gap is on the page.
- **Do not send one frame or request per slot to Rust without grouping.** Rust answers a repeated oid OK unread, so it verifies nothing, and the fake currently answers otherwise.
- **Do not bind a group's other members to the read member's new oid, and do not mark them changed.** Both break INV-REF (a); the second also leaves needless holes against I23.
- **Do not rely on verify, or on a later push correcting the folder.** Verify proves presence only, and a puller can take the root in between.
- **Do not let member rotation spend `MAX_SEAL_ROUNDS`.**
- **Do not switch to single-buffer sealing in this PR.** It reverses A6 and changes two named test rows for no extra safety once the page hashes at seal.
- **Do not touch pack, index, envelope, root or record bytes, or the durability order.** Nothing here needs it, and it would widen the review to contracts that already passed.

## UNCERTAINTY

- D4 to D7 are source traces. None was executed. Probes 1 to 3 settle them.
- I did not run the suites; the pass counts quoted in the round reports are theirs.
- Reachability of D5 on real data (two sides converging during one push) is low; I rank it below G2D-1. Its outcome is loud (verify fails), not silent.
- Whether two real side stores can hold byte-identical non-empty bodies depends on their key schemes, which I did not read. The empty case alone is enough for the class.
- The Rust inventory covers the put, hash and asset paths only. Verify, advance and recovery were not re-read; the round reports found them oid-correct, and presence by oid is the right key there.
- MC-12900 is cited as round 3 cited it; I did not open the entry.
- `git status --short` now shows 52 entries (round 3 recorded 51). The two files that matter are hash-identical to round 3's; I did not trace the extra entry.

## Evidence

- Reports read: `%TEMP%\sync3-g2b1\result.md` (lines 1-40), `sync3-g2b2\result.md` (1-80), `sync3-g2c\result.md`, `sync3-g2d\result.md`, `sync3-fix3\result.md`, `sync3-fix4\result.md` (whole), `sync3-fix2\result.md` (searched; it has no asset-matching content).
- Plan and design: `Agents/stages/410/PLAN-S3.md:160-233`, `:298`, `:322`, `:409`; `Agents/stages/410/DESIGN.md:150-176`, `:204-327`, `:375-383`, `:499-521`.
- Source: the files and ranges named under Inventory, read on 2026-12-22 in the worktree. Commands were read-only (`git status`, `git diff --stat`, `git log`, `git rev-parse`, file hashes).
- No repository file was written. The only file I created is this one.
