PROCEED WITH CHANGES (one maintainer question)

# #410 S2 senior-advisor challenge, round 1

Role: senior-advisor-style strategic challenge (not Gate 1). Date 2026-12-22.
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD `8262c0059`; untracked `Agents/stages/410/PLAN-S2.md` (23,564 B) and `Agents/mc/s2sync.md`. Read-only; nothing executed except reads and greps. All claims below are READ (file:line) or INFERRED (labelled).

## Summary

- **No blocker to S2 starting.** The crypto split (KDF and unwrap in the page, Rust seals) is the right call and should stay. The S2a/S2b split is the right cut. The larger estimate is mostly a correction to the estimate, not scope creep, with one exception (C6).
- **One maintainer question (C1).** As designed, every envelope header inside a `.rtp` is plaintext. Anyone who can read the cloud folder sees each object's kind, its exact plaintext length and its oid. DESIGN 3 and X8 say only pack-level sizes are visible. What the cloud host can see is a security choice, so the maintainer has to decide. The cheapest fix is also a simplification: envelopes inside a pack carry no header, and their header is bound into the key from the sealed index entry.
- **The real freeze point is S7, not S2 (C2).** Nothing S2-S6 writes is reachable outside tests until S7, so the plan's "any later change is v2" is stricter than it needs to be. State the freeze point explicitly. That makes most of the extension-room worry cheap.
- **Cheap changes to make now:** explicit domain tags for every `K_id` HMAC (C3: the oid is the most expensive thing to change later); drop `packId` from the `.rtp` header, which removes D1 and D3 (C4); classify a slot file by version before its exact length (C5).
- **Android SAF:** nothing in S2 blocks it. Two trait-contract wordings and one classification note (C8).

## Findings (ranked challenges)

### C1. Per-object metadata is plaintext in packs, which contradicts DESIGN's visible-metadata contract. ASK THE MAINTAINER (security choice); recommended answer: change.

- **Evidence.**
  - The plan's envelope header is `magic "RTSO"(4) | v | kind u8 | 0 | chunkSize u32 | plainLen u64 | salt[16] | id32[32]`, written in clear before the chunks (PLAN-S2.md:64). The pack is "the envelopes back to back" (PLAN-S2.md:87). DESIGN 3 specifies the same header (DESIGN.md:295).
  - DESIGN says the opposite about visibility. "Visible metadata: pack count and sizes; number of roots and slots; folderId; Argon2 parameters; file times. Not visible: names, content, which objects a root uses ..." (DESIGN.md:300). X8: "HMAC oids; pack-level sizes only" (DESIGN.md:803).
- **Consequence (INFERRED).**
  - Anyone with read access to the cloud folder can walk a `.rtp` by its plaintext headers. They learn the kind of every object (how many chats, assets and inlays exist, and how many changed per push) and the exact byte length of every asset. Exact image sizes are a known fingerprint for public images, such as a downloaded character card.
  - The plaintext id32 also shows when the same object is uploaded twice (repairs and concurrent uploads).
  - Envelope padding is a listed follow-up (DESIGN.md:71, :909). With `plainLen` in clear, padding would hide nothing until a v2 envelope, so the plaintext field forecloses that follow-up in v1.
  - MC-12979 item 3 ("Seal everything ... Private images protected") is the ruling this touches. The question does not re-litigate it; it asks how far it reaches.
- **Option A, recommended and simpler.** An envelope inside a pack is `salt16 || chunks`, with no header bytes.
  - The reader rebuilds the 68-byte header from the sealed, authenticated `.rti` entry (`oid, plainLen, chunkSize, kind`) and binds it into `K_obj` exactly as now.
  - A relabelled chunkSize or kind in the index still changes `K_obj`, so M4 still has a target. An envelope moved to another entry fails GCM under that entry's oid.
  - Roots and the index stay self-describing single-file envelopes; their sizes are file sizes anyway.
  - Removed: open-order steps 1 and 4 for objects (header class and header-vs-entry equality), the cross-check code between them, and about 52 bytes per object.
  - Cost: an object envelope cannot be opened without its index entry. That costs nothing in this design, because a `.rtp` without its `.rti` is invisible (complete-pair rule, DESIGN.md:240-241). S4's `sync-stage` copies would store the entry beside the envelope (DESIGN.md:287).
- **Option B.** Keep the header and amend DESIGN.md:300 and X8 to list per-object kind, exact size and oid as visible. Envelope padding then needs a v2 envelope.
- **Ask.** "Should the cloud host be able to see each object's type and exact size inside a pack?" Options: Hide them (A, recommended) / Visible, documented (B).

### C2. The format freezes when S7 ships, not when S2 merges. CHANGE (wording plus one gate obligation).

- **Evidence.**
  - The plan says "Any later change to a layout here is v2 with 'newer' handling, never an in-place edit" (PLAN-S2.md:149) and "The v1 bytes are durable from the first write" (:148).
  - But S2 "adds no UI caller. Its commands are registered but reachable only from tests until S7" (PLAN-S2.md:18). DESIGN says S3-S6 "are reachable only through a test seam until S7" (DESIGN.md:471).
  - MC-350 binds from the first release-signed Android install, and DESIGN applies it "from the moment Android uses the folder" (DESIGN.md:23, :76). MC-011: the fork has never shipped.
- **Consequence (INFERRED).** Under the plan's wording, any defect S3-S6 finds in an S2 layout needs a v2 code path inside an unreleased series. That is the opposite of MC-011, and it pushes S2 to over-build extension room "just in case". The real irreversible step is the first build in which S7's UI writes a folder.
- **Recommendation.**
  - State that v1 freezes at S7's merge.
  - Until then, S3-S6 may amend S2 layouts in place by regenerating `syncVectors.json`, with a one-line format-change note in their stage handoff.
  - Add an obligation to S7 Gate 1: re-read the final format table once. That makes C3-C5 cheap, and it means the 10-kind list (fixed in S2 before S3 defines the plaintext forms, PLAN-S2.md:65 vs :18) is not premature.

### C3. The oid construction is the hardest thing to change, so make domain separation explicit. CHANGE (small).

- **Evidence.**
  - `oid32 = HMAC(K_id, kind u8 || SHA-256(plain))`; root `HMAC(K_id, "rts"||snapId)`; index `HMAC(K_id, "rti"||packId)`. "The first bytes (kinds 1-10, `r`, and S3's `s` for state) separate the domains" (PLAN-S2.md:83-84).
  - "a kind above 10 is newer" (:65), so the kind byte space is open up to 255.
  - The DESIGN state digest is `HMAC(K_id, "state" || ...)`, variable length (DESIGN.md:217).
- **Consequence (INFERRED).**
  - Today the domains are separated only by convention: the first byte plus fixed input lengths. A later writer that assigns kind `0x72` or `0x73` would share a first byte with the root-id and state domains.
  - Collisions stay unlikely only because the lengths differ (33 bytes vs 29 bytes vs the variable-length state input). That is fragile reasoning to carry for ever.
  - Changing the oid formula after the release changes every oid. That means a full re-upload (about 39 GB on the maintainer's library) and new parents and roots, which is the costliest migration in the design.
- **Recommendation.**
  - Use one explicit domain byte for every `K_id` HMAC: `0x01` object (then kind, then hash), `0x02` root id, `0x03` index id, `0x04` state (S3). Alternatively, write a permanent rule that kinds stay below `0x20` and every ASCII domain tag starts at `0x20` or higher.
  - Either costs about 5 lines plus vectors. Freeze it in S2a.

### C4. Drop `packId` from the `.rtp` header. This removes D1 and D3. CHANGE (simplification).

- **Evidence.**
  - The header is `"RTSP" | v | 0 | packId[26] | 0[6]` (PLAN-S2.md:87).
  - D1 exists only because DESIGN gave `packId` 16 raw bytes (:104).
  - D3 adds a lazy `check_pack_header` on first read and at verify, and the plan itself notes "Envelope id32s already make a swapped `.rtp` fail" (:106). An S2-PAIR clause (:172) depends on it.
  - The `.rti` is sealed and name-bound through `id32 = HMAC(K_id,"rti"||packId)` (:84), and it carries `packId` and `packLen` in its authenticated plaintext (:90).
- **Consequence (INFERRED).**
  - The header field is unauthenticated and protects nothing the index and envelope ids do not already protect. A swapped `.rtp` whose envelopes pass every entry's oid check holds the same objects, which is harmless.
  - The field costs one rule, one code path, one test clause, a first-read obligation for S4a and the "Header checks and envelope checks double the defence" risk line (:224).
- **Recommendation.** Make the header `"RTSP" | v u16 | 0 u16`, 8 bytes, as a format sniff only, so the first offset is 8. Or drop it entirely if C1 option A is taken and nothing needs to sniff a pack. Delete D1 and D3.

### C5. Classify a slot file by version before its exact length. CHANGE (small).

- **Evidence.**
  - "Rust returns every `.rtk` of exactly 220 bytes ... plus counts of the others by class" (PLAN-S2.md:58).
  - The version sits at offset 8 (:37), and "a version of 2 or more reads as newer" (:22).
  - Step 2 already drops newer slots without failing the unlock, which is the right forward rule (:59).
- **Consequence (INFERRED).**
  - A future slot of another length is counted only as a size class, never read for its version. Examples: a new KDF with more parameters (MC-698 item 2 keeps the KDF id and parameters changeable), a recovery-code slot, or a larger wrap.
  - An old build facing a folder whose only usable slot is a v2 slot then reports wrong password or a damaged folder instead of "set up by a newer version". The I12/A13 newer rule is then violated for slots.
- **Recommendation.** Have Rust return any `.rtk` up to a small cap (for example 4 KiB; above that counts as too large). The parser then checks, in order: magic, then `v` (2 or more is newer, before any length rule), then exact length for v1 (220).
- **Keep.** `kdfId`, the reserved bytes, the 8-slot cap and `replaces`. `replaces` is required to implement MC-14742's "the new password's first unlock deletes the old slot". There is no wrap AEAD id: a v bump covers it, which is acceptable.

### C6. Move the root-to-folderId binding and the Rust session slot to S3's owned session. CHANGE (orchestrator scope call; not a maintainer question).

- **Evidence.**
  - The plan builds `sync_folder_keys_install` with the binding check and a "session slot" holding `K_id`/`K_enc` (PLAN-S2.md:119-127).
  - The S1 handoff only asks S2 to *confirm where* the binding lives ("S2's plan must confirm where the root-to-folderId binding lives", S1_HANDOFF.md, "Next stage").
  - S1 hands S3 the redesign of the session: "A run that spans many IPC calls needs an owned session, and a page reload mid-run must have a clear for a stuck `run_held`" (S1_HANDOFF.md, "To S3"). The plan's own open items carry that advisory to S3 and note that "S2's key slot sits beside" it (PLAN-S2.md:251).
  - The X10 stop is push step 2, an S3 step (DESIGN.md:308).
- **Consequence (INFERRED).** S2 would build session and binding plumbing whose owner (the run session) S3 has to redesign. That is rework risk, and it inflates S2b. The binding protects nothing until a run exists, and in S2 nothing calls it.
- **Recommendation.**
  - S2b keeps the wipeable key holder (a type plus the wipe probe, S2-WIPE) and the location decision (`folders[F].pick`, which needs no record shape change, `record.rs:94-96`).
  - S3 implements the binding check at run start inside the owned session. Carry this obligation: "keys are installed only after the binding check passes".
  - S2-BIND and M-g move with it. The saving is an estimated 200-350 lines (INFERRED from the plan's file list, not measured).

### C7. Size estimate and split. KEEP the split; ACCEPT most of the doubling.

- **Evidence.** The estimate is 3,300-3,900 lines against DESIGN's 1,500-1,900 (PLAN-S2.md:225; DESIGN.md:477). The DESIGN row already includes "Marker ... Rust (ring) plus a TS reference; init, unlock, wrong password, slot add/remove, slot cap 8; id32; complete pairs; key crossing and wipe; `syncVectors.json`".
- **Added beyond the row:**
  - `create_exclusive`, carried from S1 A4;
  - `replaces`, needed by MC-14742;
  - `MemSink`, test infrastructure that S3-S6 reuse;
  - the binding and session (C6, the only real S3 item).
- **What the doubling reflects (INFERRED).** The rest is the cost of a two-language format with full newer/damaged class tables and byte vectors. The DESIGN row underestimated it. So it is a correction to the estimate, not scope creep. It is also a signal for the S3 designer: S3 has the same two-language parity surface (oids, portable frames), so its 2,550-3,300 row may be low too.
- **Trim (optional).** The TS envelope/pack/index reference is test-only, because the page never seals or opens envelopes in production (PLAN-S2.md:143). Production parity is needed only for the key schedule, oids and ids, base32hex, slots and the marker. Keep the reference as an independent oracle (it catches errors that are symmetric between Rust's own writer and reader, such as nonce byte order), but limit it to the open/verify direction plus fixed-salt vector generation. With C1-A and C4 it shrinks further.
- **Split.** S2a (format core over injected raw keys) against S2b (keys, slots, IPC, wipe) separates the format-critical review surface from the security-critical one. Each gets an Opus Gate 2. Keep it. With C6 applied, S2b is about 1,200-1,500 lines (INFERRED).

### C8. Android SAF: no S2 blocker. Three notes. KEEP the design and CHANGE two contract wordings.

All of the following is general platform knowledge, UNCERTAIN until the SAF spike that DESIGN.md:485 already plans.

- **`create_exclusive`.** The plan specifies it by mechanism: temp, no-replace rename, link, `create_new` (PLAN-S2.md:117). On SAF, `createDocument` on an existing name typically creates a renamed sibling such as `name (1)` instead of failing; behaviour varies by provider.
  - Specify the trait contract by outcome instead: "creates the target only if absent; a lost race answers `exists`; without atomic rename a crash may leave a torn target".
  - A SAF sink then qualifies by comparing the returned display name and deleting a mismatch.
  - The torn case is already ruled (MC-14741), and the sibling name would also fall into `marker_copies` (`sink.rs:392`).
- **Rollback by `truncate`.** A failed append rolls back with `truncate` (PLAN-S2.md:92; trait `sink.rs:459-462`). Many SAF providers do not support truncating or seekable write.
  - Let the pack writer treat a refused truncate by abandoning that temp and pack and starting a new one. A lone `.rtp` is legal and invisible (PLAN-S2.md:97).
  - S2 can state this in the pack writer contract at no cost.
- **In-place publish.** SAF generally has no cross-directory rename (`moveDocument` only where the provider advertises it), so the SAF publish capability will be "write in place". A crash then leaves a short `.rti` or `.rts` at its final name.
  - Such a self-describing envelope can be classed as "short: incomplete" (file size below the `envelopeLen` its header declares) rather than "damaged: authentication failed". That keeps the "still arriving" and cleanup machinery (DESIGN.md:267) for real damage.
  - The S2 format already allows this. Note it for the S3 view.
- **Bytes over the bridge.** Bytes must reach SAF without the plugin JSON bridge (for example a file descriptor handed to Rust). The S1 trait's opaque `Temp` type allows that. Nothing in S2 assumes `std::fs` in format code (PLAN-S2.md:132).

### C9. Keep the KDF and folder-key unwrap in the page. KEEP.

- **Evidence.**
  - `src-tauri/Cargo.lock` has `ring` 0.17.14 (:3716), `sha2` 0.10.9 and 0.11.3 (:4214, :4225) and `zeroize` 1.9.2 (:6541). There is **no** Argon2 crate (grep for `argon2|aes-gcm|aead|hkdf|hmac|chacha20poly1305|rust-argon2`: zero matches).
  - The page's Argon2id is the measured path ("Held by five derivations each at 256, 512 and 1024 MiB in the Android WebView", `src/ts/drive/rtb/sealed/policy.ts`, `M_CEIL_KIB` doc) and is shared with sealed `.rtb`.
- **Reasoning (INFERRED).**
  - Moving the KDF to Rust adds a dependency, a second Argon2 implementation to keep in vector parity, and new Android memory measurements.
  - The exposure would not drop: the password or the KEK would cross IPC instead of `K_id`/`K_enc`.
  - The page needs `K_id` for S3's oids (portable parents carry child oids, DESIGN.md:210) whatever the split.
  - The raw-body crossing (`asset_batch.rs:92-97`, read) is the right transport.

### C10. Other choices checked. KEEP.

- **Chunked AES-GCM.** The 11-byte big-endian index plus last flag is the STREAM construction. It reuses `chunk_nonce` (`rtb_native.rs:187-192`, read: `nonce[3..11] = index.to_be_bytes(); nonce[11] = last`) under a per-envelope random-salt HKDF key with the header bound into info. It is a standard construction, already reviewed for `.rtb`, with no key reuse.
- **The marker** as a strict 4-key plain JSON with a folder-wide `v` gate is the right minimal plaintext. Extensions belong in sealed objects.
- **Per-kind caps** are raise-only by the newer rule (the same monotonic rule as `policy.ts`), so setting them low now is the safe direction.
- **Key schedule** HKDF(FK, salt=folderId, "RTS v1 "||label). There is no key epoch, so a folder re-key means a new folder. That is consistent with "folder re-key" being a follow-up (DESIGN.md:71). Record one accepted limitation: a password change does not revoke an FK that has already leaked.
- **D2** (slot, then marker) is consistent with and presupposed by MC-14740 ("removes its own half-written slot"). D4 is required by MC-14742.

## Conflicts with maintainer rulings

- C1 touches the reach of MC-12979 item 3 and DESIGN's own visibility claim. It is a question, not a re-litigation.
- None of C2-C10 conflicts with MC-12979, MC-698 or MC-14740..14742.

## Maintainer questions

1. (C1) Per-object type and exact size inside packs: hidden (recommended; a simpler format) or visible and documented.

## Open items for the orchestrator

- C2 freeze-point wording and the S7 Gate 1 obligation.
- C3, C4 and C5 edits to PLAN-S2 before Gate 1 completes (Gate 1 may already be reviewing D1/D3; C4 makes both moot).
- C6 scope move to S3.
- C8 trait-contract wording.
- Tell the S3 designer about the estimate signal (C7).

## Evidence

- Read:
  - PLAN-S2.md, in full;
  - Agents/mc/s2sync.md, in full;
  - DESIGN.md lines 1-95, 204-332, 433-496, 575-589 and 792-961;
  - Maintainer-Context.md MC-698 (15529-15563) and MC-12979 (54333-54358);
  - STAGE_HANDOFF.md and S1_HANDOFF.md, in full;
  - `src-tauri/src/sync_folder/sink.rs`, in full;
  - `record.rs:90-130`;
  - `rtb_native.rs:183-194`;
  - `asset_batch.rs:88-100`;
  - `src/ts/drive/rtb/sealed/format.ts:1-80`, `keys.ts` in full and `policy.ts:1-60`;
  - `Cargo.toml:40-60`.
- Commands:
  - `grep -n -E '^name = "(argon2|aes-gcm|aead|ring|zeroize|sha2|hkdf|hmac|chacha20poly1305|rust-argon2)"' src-tauri/Cargo.lock`. Output: ring 0.17.14, sha2 0.10.9 and 0.11.3, zeroize 1.9.2; no argon2, AEAD, hkdf or hmac crate.
  - A Grep across Agents/stages/410 for `padding|per-object size|Visible metadata|pack-level`. Output: 5 matches, all listed in C1's evidence.
- Not done: no code executed, no tests run, no SAF behaviour verified (C8 is UNCERTAIN).

## Artifacts

- This file only: `C:\Users\yor42\AppData\Local\Temp\sync410\advisor-r1.md`.
