[REJECT]

# Gate 1 r1 (opus-reviewer, critical contracts): PLAN-S4a r2, #2583 / #410 S4a

## Summary

- Reviewed `Agents/stages/410/PLAN-S4a.md` as it stands in /home/yor42/Projects/RisuTanium-sync4a (branch claude/sync4a, HEAD ab25a6f20, the plan and `Agents/mc/sync4a.md` untracked, no other dirty files). The file's header says r2; this is the first Gate 1 round on it.
- The approach is sound: step order, the pending-pull-before-first-write rule, the stage layout, the begin_push clobber fix, the read-cap split, the low-space check placement (MC-15340) and the two-commit split (MC-15341) all hold against source and DESIGN.
- Six SUBSTANTIVE findings, all plan-level and all fixable inside this plan without a new mechanism:
  - S1: an asset moved to replacing in step 3 is neither staged nor durably appended.
  - S2: the asset write route cannot write a nested key the plan's own key check admits.
  - S3: a hash-named target key is not checked against its name-derived oid.
  - S4: the S4a-TOONEW and S4a-LOWSPACE fixtures, as written, cannot kill MA14 and MA28.
  - S5: the TS push reports a pull pending as `internal`, not `pull-pending`.
  - S6: an orphan stage is deleted only at `pull_begin`, not "at the next run" as DESIGN M12 says.
- O-5: the unit half of A-1 adds nothing (see Open items), so I recommend moving it to S4b. O-3 (no senior-advisor) agreed. O-6 agreed.
- OQ-2 is still a genuine product question; it is passed on under Maintainer questions.
- Everything below is source reading on the snapshot named above. I executed no tests (Gate 1).

## Findings

### S1 — SUBSTANTIVE (defect, fix-in-this-PR, plan-level): an asset moved to replacing in step 3 is not staged and not appended to `pending.replacing`

- Governing contract: D 5.3 step 3 (DESIGN.md:401-403). The asset re-check says "if present, it is classified again (equal: skip; differing: moved to replacing **as above**)". "As above" is the inlay rule: the envelope is staged with `sync_all`, then appended to `pending.replacing` in one durable write before the hold. Also D G1 M8/M12, I17, A-S4a-1 ("S4b reads no folder after step 3").
- Plan text:
  - Step 3.2 (PLAN:174-181) says only that a present differing key "moved to replacing". Likewise, a literal post-`finish` hash mismatch "moves to replacing with `preOid` set to the hashed oid" (MA13).
  - Only the inlay bullet (PLAN:192-193) stages the envelope and calls `pull_add_replacing`. That bullet's argument is spelled `kind:'inlay'`.
  - Step 3.1 stages only the replacing items known in step 1 and additive objects above the cap (PLAN:163-164). An asset of `plainLen <= READ_OBJECT_CAP` discovered in step 3.2 therefore has no staged envelope.
- Reachable state: a literal additive asset key Y.
  - Case 1: another writer creates Y between classification and `noteAndSettleAssetWrite` + `has(Y)`.
  - Case 2: another writer creates Y between `has` and `finish`, so `finish` keeps the other value (contract.ts:86-92) and `hashAssets(Y) != targetOid`.
- Predicted outcome as planned:
  - Y is in the in-memory `PullPrepared` as replacing, but it is not in the durable pending and has no stage file.
  - S4b's replacing write "from the stage only" (D 5.3 step 6) cannot find the envelope. S4b would then either fail after landing, which repeats every recovery (a G-s-shaped stop the design never intended for this case), or read the folder against A-S4a-1.
  - After a crash post-landing, the landed predicate never sees Y. Base advances with the target's entry for Y while Y holds the other writer's bytes, which contradicts I13.
- Expected: the same treatment as a moved inlay. Stage the envelope (if not already staged), `sync_all`, then `pull_add_replacing {ref, kind:'asset', preOid, targetOid}` in one durable write, all before `pullPrepare` returns.
- Evidence: PLAN:173-193; DESIGN.md:401-403; contract.ts:86-92; the stage list at PLAN:163-164; K9/K10 (PLAN:287-288) already speak of a generic "moved item".
- Closure condition:
  - The plan states the stage + append for a moved asset (both routes: re-check present, and post-`finish` hash mismatch).
  - S4-SPLIT (or a new row) asserts that the moved asset is in the durable `pending.replacing` with `preOid` and has a staged envelope that `stage_read` opens.
  - A mutant "moved asset not appended / not staged" is killed by that row, next to M92 for inlays.

### S2 — SUBSTANTIVE (defect, fix-in-this-PR, plan-level): the planned asset write route refuses a nested key that the planned key check accepts

- Governing contract: the store's piece-writer contract. `finish(finalKey)` takes "a key in the same folder as the key the writer was opened for" (contract.ts:86-90). Natively, `write_chunk_final_with` refuses "the final key is not in the folder of the key" (src-tauri/src/chunked_io.rs:113-127), and the existing test `a_final_key_in_another_folder_or_on_an_early_chunk_is_refused_and_the_begun_temp_is_removed` (chunked_io.rs:858) covers it.
- Plan:
  - Step 3.2 always opens `store.openWriter('assets/incoming-<uuid>')` and calls `finish(key)` (PLAN:176-177).
  - Step 1.6 accepts any key that starts with `assets/` and passes `tauriAddressableViolation ?? tauriCreatableViolation` (PLAN:83-85). Those rules allow nested segments (keyRules.ts segment loop).
  - The plan itself names `assets/sub/<hex>.png` as a legitimate literal key (PLAN:95-97, S4a-HASHRULE).
- Reachability: the Tauri store's `list` is recursive (tauriFilesStore.ts:152-176, 242-251). Any nested file under `assets/` is therefore listed. The S3 push sends it in `all` mode at least (syncPush.ts:506), and the pull receives it as a target key.
- Predicted outcome:
  - For an additive nested key, the last chunk is refused, the temp is discarded and `finish` rejects. The pull stops `io`/`internal` after `pending` is durable.
  - Each rerun meets `pull-pending`. After S4b, each resume fails the same way: a permanent stop with no clear in table G2.
- Expected: the additive write succeeds for every key the key check admits, or the key check refuses such keys (an OQ-2 outcome, which then needs the maintainer).
- Closure condition:
  - Either open the writer in the target key's own folder (`<parent of key>/incoming-<uuid>`; chunked_io.rs:132-139 creates the directory) and add an S4a-BIG/S4-SPLIT-class row with an additive nested key written and read back,
  - or bring nested keys under OQ-2 explicitly with a row that shows the chosen outcome before any write.

### S3 — SUBSTANTIVE (defect: untrusted-data binding, fix-in-this-PR, plan-level): a hash-named target asset key is not bound to its name-derived oid

- Governing contract: the plan's security invariant "folder bytes are untrusted" (PLAN:302-308) and INV-REF-PULL ("a local write for ref R uses bytes read from the object R's own target entry names").
- S3 writer invariant: a hash-named bucket entry always carries `assetOidFromName(kId, key)` (syncPush.ts:510-515). A mismatching hash-named asset is never carried; it is omitted as `unreadable` (DESIGN 0.3 step 2). An honest root therefore always satisfies `targetOid == assetOidFromName(kId, key)`.
- Plan:
  - Step 1.6 classifies hash-named keys by size only. It asserts that the name oid is "equal to the target oid" (PLAN:90-91) but never checks it.
  - Step 3.2 runs the post-write `hashAssets` check for literal keys only (PLAN:180).
- Input: a root (from a writer bug, a version skew or a holder of the folder password) whose bucket maps the hash-named key `assets/<H>.png` to oid X ≠ name oid. X is a valid asset object with other bytes.
- Predicted outcome:
  - The additive write stores X's bytes under a name that claims hash H. The oid check passes, because X is authentic.
  - Afterwards, every app path that trusts the name trusts the wrong bytes. In particular `saveAsset` of the real image with hash H hits `finish(key)`, which keeps the existing value (contract.ts:86-92; globalApi.svelte.ts:583-588), so the user's later real image is silently replaced by the wrong bytes.
  - The S3 push then omits the key as `unreadable` forever.
- Expected: stop `damaged`/`invalid` before any write, with nothing written.
- Closure condition:
  - Step 1.6 (or the walk) checks `targetOid == assetOidFromName(kId, key)` for every hash-named target key and stops `damaged`/`invalid` otherwise.
  - S4a-BIND/-SIZEKIND gains the case (a hand-sealed bucket with a hash-named key bound to another asset oid; nothing written).
  - A mutant skipping the check is killed. Honest roots never trip it, as shown above.

### S4 — SUBSTANTIVE (verification-gap, fix-in-this-PR, plan-level): S4-TOONEW and S4a-LOWSPACE cannot kill MA14 and MA28 with the fixtures as written

- Governing contract: I12 and MC-15340 ("nothing written"; the base record keeps its bytes), and the plan's mutant table rows MA14 and MA28 (PLAN:420, 434).
- Mechanism (source):
  - `close_with` writes only when `base_dirty` is set (session.rs:320-335, 522-540).
  - `base_dirty` becomes true only when `persist_view_state` sees `bad` or `seen` change (session.rs:233-249; called from view.rs:719, 746).
  - With a clean folder (no failing location, no damaged root) a session closed without `discard` writes nothing. A missing record is not even created (session.rs:238-240).
- Predicted outcome: with a clean fixture, "record bytes equal" passes with and without `discard`. MA14 ("too-new leaf stop closes without `discard`") and the second half of MA28 ("Cancel closes without `discard`") survive. The two rows become guards that pass before and after.
- Expected: each fixture makes the in-memory record dirty before the stop or Cancel, for example a second location of some needed oid flipped so step 1 adds it to `bad`, or a still-arriving damaged root so `seen` changes. A close without `discard` then provably changes the bytes.
- Closure condition: the plan names that fixture precondition for S4-TOONEW (both leaf routes) and S4a-LOWSPACE (Cancel), and the implementer shows MA14 and MA28 red with it.

### S5 — SUBSTANTIVE (defect, fix-in-this-PR, plan-level): the TS push turns the new `pull-pending` refusal into `internal`

- Governing contract: the plan's own outcome claim, "a pending pull from S4a blocks ... the next push with `pull-pending`" (PLAN:39-40), and the S3 stop-code contract.
- Source: `stopOf` maps any native code outside `STOP_CODES` to `internal` (syncPush.ts:49-56, 307-310). `pull-pending` is not in the set. The plan's file list for `syncPush.ts` says "export `buildLocal`; no behaviour change" (PLAN:240-241). The Rust `SessionCode` enum (session.rs:44-67) has no `PullPending` variant, and the plan's `session.rs` edit names only `pending_packs` (PLAN:228).
- Predicted outcome:
  - A push over a pull pending first runs the full build (the `unchanged` shortcut needs `pending === null`, syncPush.ts:419), then reaches `push_begin`, which refuses.
  - The push result is `{code:'internal', message:'pull-pending'}`, so S7's copy would show an internal error.
  - S4a-CLOBBER is Rust-only, so no row catches this.
- Expected: the push stops with the code `pull-pending`, preferably before the build: `record.pending.kind === 'pull'` is known from `readBase`.
- Closure condition:
  - The plan adds the Rust `SessionCode` variant and the TS `PushStopCode`/`STOP_CODES` entry, with an optional early TS precondition.
  - A TS row in S4a-1 or S4a-2 runs `pushSnapshot` over a pull pending (fake) and asserts stop code `pull-pending` with pending bytes unchanged.

### S6 — SUBSTANTIVE (defect, fix-in-this-PR, plan-level): an orphan stage is reclaimed only at the next `pull_begin`, not "at the next run"

- Governing contract: DESIGN G1 M12 lifetime, "deleted at step 7, or at the next run when no pending pull names it" (DESIGN.md:115). Also D 2.5 (DESIGN.md:286), the same words.
- Plan: the stale-stage delete lives only in `pull_begin` (PLAN:160). K11 says "deleted at the next `pull_begin`" (PLAN:289).
- Reachable state:
  - A crash after `pull_drop` cleared pending but before the stage delete (K11). After S5, also any drop path that crashes in between.
  - A-S4a-1 makes this stage as large as the tree plus every non-carried leaf (about the unit set on a join).
  - A PC whose next runs are pushes (C2 with L) never calls `pull_begin`, so the stage stays for as long as no pull runs.
- Expected: every run removes stage directories of this folder that no pending pull names, as it already removes stale tables and own temps over a parsed v1 record (push.rs:1574-1600, `cleanup_tables`/`cleanup_own_temps`).
- Closure condition: the stale-stage delete also runs in `run_recover` (parsed v1 record only, never under a pending pull that names the directory), and S4a-STAGECLEAN covers a run with no `pull_begin`.

### E1 — EDITORIAL: pending-pull caps versus the 8 MiB record cap

The plan caps `replacing` and `omitted` at 2^20 entries and `oids` at 2^16 per ref (PLAN:263-264). `BaseStore::write` refuses any record above `BASE_READ_CAP` = 8 MiB with `io` (base.rs:44, 424-431). A pending pull that does not fit makes `pull_begin` (or a later `pull_add_replacing`) stop `io` on every run, a stop with no clear in table G2. That is unlikely at realistic sizes, especially if O-5 is moved to S4b. Name the outcome: a pre-write size check with a named stop, or a statement that the caps are reader-side only and the writer's 8 MiB refusal is the bound.

### E2 — EDITORIAL: who owns the run frame (busy, session) at the S4a/S4b boundary

- PLAN:18 has `pullPrepare(session, deps, …)` take a session. PLAN:61 says it "runs inside `withBusy('sync')` and calls `deps.flush()` first, as the push does" (`pushSnapshot` owns both busy and session, syncPush.ts:274-280). PLAN:194 says "the session closes without discard".
- S4b needs both handles in the same run: `acquireRestoreHold(busy)` and the token-bound `stage_read`, which needs K_enc in the session.
- State that a run wrapper owns `withBusy` and the session, that `pullPrepare` runs inside them, and that S4b continues in the same frame. Otherwise S4b must re-derive keys (Argon2id again) or open a sweep gap.

### E3 — EDITORIAL: the non-ok outcomes of the decision-time `baseOfRead` are not mapped

`baseOfRead` also answers `too-new`, `commit-key-unusable` and `no-current-manifest` (rtbRestoreHold.ts:130-145). Step 1.4 (PLAN:76) names none of them. Recommended mapping:
- `too-new` → `newer`, closed with `discard` (I12);
- `commit-key-unusable` → `store-damaged`;
- `no-current-manifest` → a named stop, or the join path (S5) if a fresh store can lack a manifest.

### E4 — EDITORIAL: record the S5 obligation that the `push_begin` refusal creates

D 5.2.3 item 18 and D 0.7 have Keep mine (a recorded Mine through `push_begin` with `choice`) drop a not-landed pull pending in the same durable write. S4a's unconditional refusal (MA1) is correct for S4a, but S5 must amend it for a `choice` begin over a `!committing` pull pending. That change also hands on the pull's inherited packs and deletes its stage. Add this to the S4b/S5 obligations so MA1 is not read as a permanent rule.

### E5 — EDITORIAL: `pull_begin` over a present, verify-failed push pending

PLAN:156-159 neither refuses this case nor hands on its packs. That is harmless: `verifyFailed` is top-level (base.rs:17-19), and the root's packs stay in R while the root is kept. Say so explicitly, or hand the packs on as in the root-absent case.

### E6 — EDITORIAL: the `damaged` answer of `checkReqTokens`

`checkReqTokens` returns `damaged` for a `req` that is not a list or holds a non-string (refsFingerprint.ts:82-92). Step 1.2 maps only "unknown token → `newer`". Map `damaged` to `damaged`/`invalid`.

### E7 — EDITORIAL: S4-DAMAGED's "no 'will repair' text" assertion is empty in S4a

S4a has no copy; stops are codes plus `{device, createdAt, count}`. Reword the row to what S4a can assert (code, detail and device fields; `bad` recorded) and leave the M68 text half to S7.

### E8 — EDITORIAL: state the sweep premise as an S4b obligation

The F12 acceptance ("cost: a refetch", PLAN:312-313) holds only if any resume after a reload rebuilds `PullPrepared` by classifying again. A swept additive key then becomes additive again. Name this in the S4b obligations (PLAN:51-54). The `!committing` "resume silently" of D 5.3 step 9 must not reuse a pre-reload classification.

### E9 — EDITORIAL: a too-new parent frame maps to `damaged`

The S3 walker maps any non-ok `decodeFrame` of a parent to failed/damaged (syncView.ts:127-131). The new `pullTree.ts` inherits that unless told otherwise. Under a lying root, a too-new parent frame then stops `damaged`, and the close may write `bad`/`seen`. I12 names only leaf frames, so this is not a contract breach. Mapping parent `too-new` to `newer` with `discard` would make I12 uniform.

## Rebuttals from the previous round

None. This is round 1, and the plan's dispositions answer rulings and the survey, not an earlier Gate 1 verdict.

## Open items the plan put to Gate 1

- **O-5 (unit half of A-1): recommend moving it to S4b, with this reason.**
  - Every change to a store2 unit is a store2 commit, which moves the commit key's `seq`. S4b already stops on any `seq` change since `pre.baseSeq` (D 5.3 step 4; `checkAuthoritativeBase`, rtbRestoreHold.ts:150-158).
  - Under the hold, then, the local leaves of an omitted unit ref are necessarily the decision-time ones. The A-1 hazard (an edit during the additive phase absorbed into `base.state`, DESIGN.md:848) cannot happen for units; it remains real for assets, inlays and sides, which change outside the save loop.
  - Recording `{kind: unit, ref, oids[]}` in S4a is therefore redundant. It also adds the UNCERTAIN `conversationTails` premise (PLAN:549-552) and the largest record-size contributor (E1).
  - An oid list may also be insufficient for S4b's post-pull `manifestOid` prediction, since portable refs carry `[oid, len, crc]` (portable.ts:128-131), so S4b would read under the hold in any case.
  - This does not block. The proposed shape is not wrong, only unnecessary, and the format is unfrozen until S7.
- **O-3 (senior-advisor): agree that none is needed.** The pending-pull and stage formats are device-local, transient, unreleased (MC-011) and unfrozen until S7. Nothing here is expensive to reverse.
- **O-6 (both free-space reads unknown → no ask): agree; it follows precedent.** MC-15340 is silent. The push (syncPush.ts:1007-1008) and the import (appFreeSpace.ts:4-17) treat unknown as "cannot check". Not a product question in my reading.

## Maintainer questions

- **OQ-2 (policy-conflict, open; ask before S4a-2 codes that branch, as the plan says):** what happens to a target asset key this PC's store cannot hold (outside `assets/`, refused by this OS's key rule), or an inlay id with no meta key?
  - For the asker:
    - Option (1), stop `damaged`/`key` (the plan's recommendation), makes every pull on that PC stop for as long as the key sits in the folder head. The only in-app clear in table G2 is item 18 "Keep this PC's data and publish it", which supersedes the other PC's sync.
    - Option (2), skip and count, leaves the target's units referencing an asset this PC does not hold.
  - A third option is for the push side to leave out keys that are not portable across desktop OSes, but that belongs to S3/S6 and is not this ticket's choice.
  - If S2 is closed by restricting keys rather than fixing the writer folder, nested keys join this question.

## Non-blocking improvements (advisory)

- Read the record-state refusals of `pull_begin` (`pull-pending`, `needs-choice`, `base-damaged`, `order`) through `base_read` at the start of step 1, before the tree walk and the low-space ask. `pull_begin` keeps them as the authoritative re-check.
  - Benefit: the user is never asked Continue/Cancel and then refused, and no whole-tree walk runs before an instant refusal.
  - Cost: none to the user.
- The coalesced-read planner should decide deferral (`READ_REPLY_CAP`) in request order before it plans ranges. It should also state that a range-level `PastEof`/`NotFound` falls back to the per-oid loop rather than marking every oid in the range `bad`.
  - Benefit: S3 `read_objects` semantics stay exact.
- State which table `buildLocal` uses for the pull (the base table, or none) and how it handles `RebuildSignal`/`unstable` (syncPush.ts:415-437).

## Simpler path (MC-777, advisory)

- The size comes from the subsystem's structure: two-language parity, per-ref outcomes and a stage that holds the whole non-carried tree. MC-15341 already accepted that.
- Two simplifications remove failure classes:
  - Move the unit half of A-1 to S4b (O-5). This removes a premise, a record-size risk and a test matrix leg.
  - Open the asset writer in the key's own folder (S2). This removes a class of permanent stops for one line.
- Otherwise none found. A bounded rewrite would not remove S1, S3, S4 or S6; they are omissions inside a sound mechanism.

## Checks that hold (verified against source)

- **begin_push clobber (F2).** CONFIRMED. `begin_push` replaces any pending and keeps packs only from a push (base.rs:223-239). `BaseLog::begin` writes it at once (push.rs:1016-1023). A pull pending with `kind:"pull"` already parses on ab25a6f20 through `rest` (base.rs:130-151, `valid_for` base.rs:187-215). S4a-CLOBBER is a feasible regression reproducer on ab25a6f20.
- **Recovery filters.** `pending_packs` filters push only (session.rs:251-262), and `run_recover` classifies push only (push.rs:1607). MA24 is real.
- **Discard semantics.** `bad` and `seen` reach disk only at the next record write or at close. `discard` suppresses the close write (session.rs:233-249, 320-335, 522-540). The plan's K0 and K0b rows and the low-space Cancel "nothing written" hold, given S4.
- **Read path.** `READ_OBJECT_CAP`/`READ_REPLY_CAP` are 64 MiB and `MAX_REQUEST_OIDS` is 2^16 (view.rs:41-46). Over the cap the read answers `TooLarge`, not an error (view.rs:520-523), so the plan's `leaf_head` and stage routes are needed.
- **In-pack envelopes.** They hold the salt and chunks only, and the header is rebuilt from the index entry; kind and plain_len are bound into the key and the oid (envelope.rs:323-339). "Verbatim envelope + 32-byte stage header" is therefore sufficient to reopen, and `stage_read` per-chunk authentication is sound (envelope.rs:356-375, last-chunk nonce flag).
- **Free space.** `free_bytes_of` is per-OS (sink_desktop.rs:112-125). `available_bytes` errors on non-unix (free_space.rs:34-37). `readAppDataFreeBytes` maps invalid values to null (appFreeSpace.ts:8-17). Step 1.9's free-space reading is correct.
- **Capability deny.** `sync-stage*` is covered in four globs (capabilities/desktop.json:81-84; tests_scope.rs:67-106).
- **Inlays.** `withInlayLock` and `writeAppInlay` match the plan (inlayStore.ts:119-131, 312-354). The rtb Blob-from-pieces precedent is at rtbRestoreCopy.ts:501-528. The copy-in skips an id the app store holds (inlayCopy.ts:150-152), so A-S4a-7 is justified. `inlayMetaKey` is at inlayKeys.ts:76.
- **Hash-name rule.** `HASH_NAMED` and `assetOidFromName` (buckets.ts:42, 65-77) make `assets/sub/<hex>.png` literal.
- **Bucket sizes.** The inlay bucket size is the plaintext length (syncPush.ts:548, 1081), so MA7's "bucket size == plainLen" check is right for inlays as well as assets.
- **Seq check.** `baseOfRead`/`checkAuthoritativeBase` compare `seq` (rtbRestoreHold.ts:130-158).
- **Size row and PC rows.** The S4a row in DESIGN section 9 is 1,100-1,400, and PC rows start at S4b. MC-15341 covers the overrun.
- **Rulings.** MC-15340 (low-space ask is the last pre-check, Cancel writes nothing, estimate = additive + stage) and MC-15341 (two commits, each with its own Gate 2 and size check) are both reflected without contradiction.

## Evidence and method

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, `git log -1` ab25a6f20. `git status --short` shows only the untracked `Agents/mc/sync4a.md` and `Agents/stages/410/PLAN-S4a.md`.
- Read in full: the plan; DESIGN sections 0, 2, 5, 8 and 9, the Invariants, Required tests S4, and mutants M12-M96 (S4a halves); S3_HANDOFF.md; the summary of S3-advisor-r1.md; Agents/mc/sync3.md and sync4a.md; MC-12973; MC-12979 items 1-4; gates.md (Outcomes, Finding classifications, Gate 1 criteria).
- Source opened (Rust):
  - base.rs:1-578;
  - session.rs:200-345, 505-560;
  - view.rs:30-60, 470-600, 690-851;
  - push.rs:980-1060, 1116-1137, 1270-1340, 1470-1500, 1570-1760;
  - envelope.rs:280-380; pack.rs:205-209;
  - sink_desktop.rs:100-125; free_space.rs:1-49; chunked_io.rs:97-150; capabilities/desktop.json:70-90.
- Source opened (TS):
  - baseRecord.ts:1-140;
  - syncPush.ts:44-60, 76-98, 240-320, 380-440, 486-575, 998-1016;
  - syncView.ts:100-210; buckets.ts:30-165; portable.ts:100-135; localState.ts:1-75; inlayPlain.ts:1-100;
  - inlayStore.ts:20-60, 110-160, 265-360; inlayCopy.ts:140-160; rtbRestoreCopy.ts:495-535; rtbRestoreHold.ts:125-160;
  - frame.ts:15-90; refsFingerprint.ts:60-100; contract.ts:60-110; globalApi.svelte.ts:205-225, 570-600;
  - tauriFilesStore.ts:100-185, 240-285; tauriByteTransport.ts:404-520 (finalKey forwarding); appFreeSpace.ts:1-20.
- Executed: none. All findings are traced from source (reasoning, not execution). S2's native refusal is backed by the existing Rust test named above, which I did not rerun.
- Artifacts: this report only (/tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/gate1-r1-opus.md). No repository file was written.
