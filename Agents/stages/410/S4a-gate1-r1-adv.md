[REJECT]

# Gate 1 r1 (adversarial): PLAN-S4a.md (header says r2; no earlier Gate 1 verdict exists, so this is round 1)

Reviewer: independent, read-only. No repository file written. Scratch: this report only. No commands mutated anything.

## Summary

Four SUBSTANTIVE findings, two EDITORIAL, plus non-blocking items. The Rust/native half (pending record, stage, coalesced reads,
low-space ask, push-clobber fix) held up against source. The defects are in the TS additive phase and the test list:
a write route that the real desktop writer refuses for nested asset keys, a missing hash-name binding, an A-1 value that is
read from the wrong listing, and the INV-REF mutant/test that S3's advisor escalation exists for being absent.

## Evidence checked (execution vs reading; all on /home/yor42/Projects/RisuTanium-sync4a, HEAD ab25a6f20, plan untracked)

All of this is source reading plus grep; no tests were run (Gate 1 on a plan; the plan has no code).
- Plan, MC-15340/15341 (Agents/mc/sync4a.md), DESIGN 0.3/0.4, 5.2, 5.3, row S4a/S4b (D:479-480), Required tests S4, Mutants, Obligations (D:907), S3_HANDOFF INV-REF.
- base.rs:223-239 (begin_push clobber CONFIRMED: a pull pending is replaced by kind push with empty packs), session.rs:251-262 and push.rs:1607 (push-only filters CONFIRMED), session.rs:316-333 (close writes the record unless stopped).
- view.rs:42-46,500-560 (READ_OBJECT_CAP/READ_REPLY_CAP, TooLarge branch, locs[0].entry.plain_len) CONFIRMED. envelope.rs:294-380 (entry kind/len bound into the key; stage can open from name + header) CONFIRMED.
- chunked_io.rs:100-125 and 248-262 (final key must be in the folder of the key) CONFIRMED; contract.ts:86-92; tauriByteTransport.ts:932-951; globalApi.svelte.ts:579-590 (precedent is flat `assets/<hex>.<ext>` only).
- buckets.ts:42,65 and objectIds.ts:91 (assetOidFromName is an HMAC of the name, not of the bytes); syncPush.ts:489-573 (buildAll lists referenced-filtered assets/inlays), 296-322 (stopOf maps unknown native codes to `internal`).
- frame.ts:53-83; inlayStore.ts:118-140,300-354 (writeAppInlay documents "caller holds the lock", does not take it; inlaysWrittenThisPage only grows, so same-page inlays are safe); inlayCopy.ts:140-155; keyRules.ts:20-21 (case-alias note).

## Findings

### F1 SUBSTANTIVE (classification: defect; follow-up: fix-in-this-PR). Additive/moved asset write route fails for any nested literal key

Contract: step 3.2 writes every asset with `store.openWriter('assets/incoming-<uuid>')` then `finish(key)`; contract.ts:86-92 and
the desktop command require `finalKey` to be "a key in the same folder as the key the writer was opened for".
Input/state: target asset key `assets/sub/pic.png` (the plan's own S4a-HASHRULE example; literal named, absent locally).
Observed (predicted from source): chunked_io.rs:116 returns "the final key is not in the folder of the key" for the last chunk and
discards the temp; the TS writer rethrows (tauriByteTransport.ts:932-951 for the key-rule half, Rust for the folder half).
The precedent the plan cites (globalApi.svelte.ts:579-590) only ever finishes flat `assets/<hex>.<ext>` keys, so it does not cover this.
Wrong outcome: the pull dies in the additive phase after pending is durable, and every rerun fails on the same key, so a join of any
folder holding one nested literal asset never completes (and `pull-pending` then blocks pushes).
Why tests miss it: the planned fixtures are "real store" on an in-memory byte store (S4-SPLIT recording wrapper); nothing in the plan
requires that store to enforce the folder rule, so every row would pass.
Closure: the writer is opened inside the key's own folder (`<dir of key>/incoming-<uuid>`), and one S4-SPLIT/S4a-HASHRULE row writes a
nested literal key through a store (or a fake of the desktop writer) that refuses a final key in another folder; mutant: "temp opened under assets/ root" red.

### F2 SUBSTANTIVE (classification: defect; follow-up: fix-in-this-PR). Hash-named target key is never bound to its target oid

Contract: INV-REF-PULL / F6 ("a lying bucket (..., asset key) steering a write"); the plan lists "kind and size against the index, inlay
id binding, canonical inlay meta, the platform key rule" as the checks and nothing for hash-named assets.
Input: bucket row `[assets/<H>.png, oidX, size]` where `oidX != assetOidFromName(kId, 'assets/<H>.png')` (oidX is any authentic asset
object in the folder; the oid of a hash-named asset is an HMAC of the name, buckets.ts:65, so oid equality is the only thing tying content to name).
Observed (predicted): classification says "hash-named: equal size means equal / another size replacing, preOid = name oid (equal to the
target oid)". The parenthesis is an assumption, not a check. For an additive key, Rust verifies oidX over the bytes, the page writes them
under the name `<H>`, and only literal keys get the post-write `hashAssets` check (MA13). Result: bytes whose SHA-256 is not H sit under a
hash name; the app's own dedupe (key present, skip) then keeps them, and the next push omits that asset `unreadable`.
Needs a writer bug or a holder of the folder key, so it is not exotic, just unguarded in a plan whose stated threat model includes this row.
Closure: for every target asset key matching HASH_NAMED, `targetOid === assetOidFromName(kId, key)`, else stop `damaged`/`invalid` before step 2; a test with a hand-built bucket and a mutant "binding skipped" red.

### F3 SUBSTANTIVE (classification: verification-gap; follow-up: fix-in-this-PR). Required test/mutant list misses the class S3 needed advisor escalation for, and three other kill points

(a) INV-REF-PULL is the plan's headline invariant and S3_HANDOFF's INV-REF, yet no row asserts it and no mutant targets "class or outcome keyed by oid".
"Every default fixture has shared-oid refs" is a fixture property, not an assertion. Scenario a test must contain: two asset refs K1, K2 with one
target oid X, K1 present-equal locally and K2 absent (K2 additive, K1 equal); and the mirror with K2 literal-present with other bytes
(K2 replacing, preOid its own). A mutant that keys the class map or the outcome by oid skips the write of K2 and passes every listed row (MA22 only
catches a ref with no outcome at all; an oid-keyed map gives it one).
(b) The "too-new small leaf" check has no mutant: S4-TOONEW lists M37 (root max), MA8 (req), MA14 (discard), MA33 (above-cap header). Skipping
`decodeFrame` on a leaf at or below the cap survives.
(c) An asset found present at its re-check (D:397) or lost the post-write literal hash (MA13) "moves to replacing". For inlays the plan says
stage the envelope, then one durable `pull_add_replacing` before return, with mutant M92. For assets it says only "classified again / moves",
and S4-SPLIT asserts the append and the staged envelope for the inlay only. An appearing differing literal asset that is neither written
nor appended leaves a committed reference to other bytes with no `replacing` entry and no S4b protection.
(d) `pull_begin`'s `order` refusal (push pending whose root is present) is in the design text but not in S4a-PENDING's cases.
Closure: add the rows and mutants above (names free), each red against the intended defect.

### F4 SUBSTANTIVE (classification: defect; follow-up: fix-in-this-PR). `pre.omitted` for asset/inlay refs is taken from a listing that cannot see the A-1 case

Contract: A-1 (D:847) and 0.4: for an omitted ref record this PC's oid "(absent if this PC lacks it)"; S4-EQ: after a pull of a root with
`omittedList` refs the local digest equals `base.state`.
Input: the pusher omitted asset X (unreadable there). This PC holds a good X, but its own chats do not reference X yet (the reference arrives in
the pulled chats). Plan step 6: omitted refs "go to pre.omitted: the local oid from the class pass", and the build the pass uses is
`buildLocal`, which is `buildAll` filtered by the local referenced set (syncPush.ts:505-507 and the inlay filter at :537).
Observed (predicted): X is not in that build, so `pre.omitted` records null. After the pull the target references X, the local digest counts X
at its oid, `baseStateAfter` says absent: spurious L, the dialog or push the A-1 advisory exists to avoid. The plan's fixture for S4a-A1C6
(three profiles, one `.rtb` restore) has no such state.
Closure: the plan states that omitted asset and inlay refs are looked up in the full listing (`listSized()`, `deps.inlays.ids()`/has) and hashed when literal, not in the referenced-filtered build, and S4a-A1C6 gets the "present locally, unreferenced locally, omitted by target" fixture with a mutant "taken from the filtered build".

### F5 EDITORIAL. Session and busy ownership across S4a to S4b is unstated

Step 0 puts `pullPrepare` inside `withBusy('sync')`; "Done" says the session closes without discard. `PullPrepared` is in memory only and S4b needs
the same K_id and token (stage_read opens sealed bytes; re-reading tree plaintext "from the stage"). The push's shape (syncPush.ts:277-289: busy
and `withSyncSession` wrap the work) suggests the caller composes both inside one `withSyncSession`, with `pullPrepare(session, ...)` not
closing anything, and S4b taking its own busy for the hold. Say so, and that `bad` persists at that outer close. Not a defect as written,
because "session" is a parameter, but a reader can take "closes" literally.

### F6 EDITORIAL. "Streamed" is overstated for an inlay above the read cap

Step 3.3 builds `new Blob(bodyPieces)` from all `stage_read` pieces, so page memory holds the whole body (inlay limit up to 1 GiB,
inlayStore.ts:92). That equals the push's `readInlayPlain`, so it is no regression, but F11 and "streamed large assets and inlays" claim more
than the design delivers for inlays. Reword the claim; the asset route is genuinely streamed.

## Rebuttals from a previous round

None (no earlier Gate 1 report on PLAN-S4a).

## Accepted limitations / rulings checked

- MC-15340 (low-space ask last in step 1, before anything is written): honoured. Checked: step 1.9 precedes `pull_begin`; Cancel and too-new both
  close with discard; the estimate is additive + stage as D:60 states; `free_bytes_of` exists for unix and windows (sink_desktop.rs:112-125);
  `app_data_free_bytes` non-unix branch erroring (free_space.rs:34-37) is why the plan does not reuse it. No contradiction found.
  Differences from the push (no `2 * PACK_CAP` headroom, syncPush.ts:1007) follow the ruling's wording and are not a finding.
- MC-15341 (one PR, two commits, Gate 2 each, size check): honoured; the commit contents and the 1.5x trigger are coherent. Honest-sizing
  note: S3 landed at 1.46-1.9x its plan, so the 1.5x trigger may fire at S4a-2; that is a maintainer-visible checkpoint, not a defect.
- D:837 sweep limitation (additive keys unreferenced after a reload): ACCEPTED as pre-dispositioned. Checked that the same-page claim is true
  for inlays (inlaysWrittenThisPage only grows) and that the exposure is a refetch because a not-landed pull reruns step 3. Not made worse by the plan.
- A-S4a-6 (leaf above 64 MiB gets header and oid in S4a, payload CRC in S4b): accepted as a design amendment; frame header carries every too-new signal (frame.ts:65-83).

## Maintainer questions (no label, no effect on the token)

1. OQ-2 (asset key this PC's store cannot hold, or unmappable inlay id): genuine product/error-behaviour choice, not settled by an MC. The
   plan recommends stopping the whole pull `damaged`/`key`. Note the consequence for the maintainer: one such key blocks every pull of that
   snapshot on this PC until the writer changes it. Needs a ruling before S4a-2 codes that branch.

## Non-blocking improvements (advisory)

- O-5 (unit refs in `pre.omitted`): I cannot find an S4b consumer. The state digest holds only `manifestOid` for units (localState.ts), and a
  pusher's omitted unit is removed from its portable tree (portable.ts:208-213), so the post-pull manifest cannot be predicted from a list of leaf
  oids. Recommend moving the unit half to S4b (the base record is not frozen until S7) instead of freezing `{kind: unit, oids[]}` and its 2^16 cap now; the
  closure-walk UNCERTAIN about conversation pages disappears with it. Benefit: smaller S4a-2 and no format commitment without a consumer. Cost: S4b adds one typed member.
- Push over a pull pending: the native `pull-pending` code is not in `STOP_CODES` (syncPush.ts:53-56), so a push after S4a stops `internal` with the
  message `pull-pending`, after the full local build. Add the code and an early check beside precondition 4, with one TS test. Safe as it is, hence advisory.
- Windows/macOS case aliasing (keyRules.ts:20-21): two target keys differing only in case would alias one file on this PC; the plan's key rule is per key. Could join OQ-2 as a "collision" case.
- The estimate omits S4b's replacing writes after landing (a second copy of every replacing asset); the ruling fixes the formula, so only mention it in S7 copy.

## Simpler path (MC-777, advisory)

None found. The size comes from two-language parity and crash rows, not from one mechanism; the two-commit split already bounds it. One
option for later: drop staging of tree objects (A-S4a-1) if S4b may re-read the folder, but that reverses the design's "no folder read after step 3" intent.

## Limitations of this review

Static review only. UNCERTAIN: Windows `rename` replace semantics (plan no longer depends on it); whether S4b can predict a manifest oid for unit refs (O-5); the
real largest leaf size. I did not read S3-gate2 reports other than the handoff's summary, nor run Rust or TS tests.
