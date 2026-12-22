[REJECT]

# Gate 1 round 1: #410 S2 plan (crypto, envelope, pack format)

Reviewer: opus-reviewer (fresh, independent of the designer). Date 2026-12-22.
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 8262c0059 (S1 merge `e34056f70` is an ancestor, checked with `git merge-base --is-ancestor`, exit 0). Plan file and `Agents/mc/s2sync.md` are untracked. No application code exists for S2 yet (`src/ts/drive/sync` absent). This is a reading of the plan against the source, not an execution of anything S2 would add.

## Summary

The byte layouts hold up. The slot (220 B), RTSO header (68 B), pack header (40 B) and index header and entries (48 B, 64 B) add up. The key schedule and nonce match the sealed `.rtb` code. The crypto choices hold too: K_obj bound to the header, a fresh salt per envelope, ids split by first byte, and K_commit after the GCM unwrap. D1, D3, D4 and D5 are sound. D2 is right, but its reason only covers the local crash. The S2a/S2b split is coherent.

Four SUBSTANTIVE findings block the plan, and all four are plan edits:
- **F1.** The unlock outcomes are incomplete. A v2 slot of another length is never seen as newer (I12/A13). "Marker present, no usable slot" has no outcome and no clear (P2/I22). That state is reachable on other PCs, because sync clients deliver files in any order, so D2's commit point does not hold across PCs.
- **F2.** The plan's init refusal breaks MC-14741's promised way out ("deleting the file by hand starts the folder over"). The state "marker absent, folder has content" is undefined.
- **F3.** The binding check and the binding write are not one read-modify-write. `record.update` cannot see `root.at`.
- **F4.** M4 cannot be killed by the TAMPER row as written: open-order step 4 rejects the relabelled chunkSize before decryption, with or without the mutant.

No new-risk hold.

## Findings

### F1 SUBSTANTIVE: unlock does not cover newer slots of a new length or the no-usable-slot state
- Classification: defect. Follow-up: fix-in-this-PR (a plan edit). Governing contract: I12, A13 (S2 part), P2/I22 (DESIGN 0.2: "No fail-closed condition may be both permanent and without an in-app clear"), G-a and G-c.
- Evidence:
  - PLAN-S2.md Unlock step 1 says Rust returns "every `.rtk` of exactly 220 bytes … plus counts of the others by class". The classes are never defined.
  - Step 2 "drops newer or over-cap slots". Step 3 tries at most 8.
  - Nothing says what unlock answers when the candidate set is empty, or when every candidate is newer, damaged or foreign.
  - Table G2 (DESIGN.md:128-148) has no row for "no slot opens because none is usable". G-c (wrong password) is the only unlock stop, and it is marked "no" for permanent.
- Reachable states and predicted outcomes:
  1. **v2 slot.** Another PC on a newer build changes the password and writes a v2 slot whose length is not 220, then deletes the v1 slot. This build lists no 220-byte slot. The v2 file goes to an undefined "other" count, and unlock ends in "wrong password" or an undefined state. I12 and A13 ("a v2 slot … reads as newer") expect G-a. The plan pins the length to v1, so the version must be read from a fixed prefix (magic plus `v`) of every `.rtk`, whatever its size.
  2. **Arrival order.** PC-A inits: slot, then marker (D2). A sync client can deliver the marker to PC-B before the slot; MEGA, Drive and Syncthing give no cross-file order. PC-B sees a marker and no slot. The same happens after a rewrap on PC-A when the old slot's deletion reaches PC-B before the new slot. D2's argument ("marker-first leaves a marker with no slot and a stop that has no clear") applies to this cross-PC state too, and the plan defines no outcome for it. It must be a transient "still arriving, try again" and not G-c. Telling a user who typed the right password "wrong password" breaks I20/P2 in spirit.
  3. **Lost or damaged slot.** The only slot is damaged, truncated or deleted by a sync client. Every attempt answers "wrong password", forever, with no clear.
  4. **Newer slot beside an old one.** A newer slot and an older v1 slot both exist, and the password typed belongs to the newer one. Expected: the newer stop, or at least the newer notice alongside "wrong password". Plan: G-c only.
- Closure condition: the plan states the unlock result set and the classification rule.
  - Classification: Rust reads at most the first 10 bytes (magic, `v`) of every `.rtk` to classify newer regardless of length. Only v1 slots of exactly 220 bytes are candidates.
  - Results, each with its G2 row or clear:
    - `ok`;
    - `wrong` (at least one candidate tried, none opened, no newer slot present);
    - `newer` (any newer slot present and no candidate opened: G-a);
    - `noSlot` (no candidate for the marker's folderId; transient "a slot may still be arriving", clear: wait or Sync again, then Forget);
    - `damagedSlotsOnly` (all candidates failed by K_commit mismatch or shape; clear as G-b or Forget).
  - S2-SLOTCAP or a new S2-UNLOCK row covers the four states above, each with a paired mutant: v2 slot of a different length treated as absent; empty candidate set answered as `wrong`.
- Why S3 cannot take this instead: unlock and the slot format are S2's deliverable. The length rule is a v1 format decision that a later build cannot retrofit for readers already on v1.

### F2 SUBSTANTIVE: MC-14741's "delete the file by hand starts the folder over" is refused by the plan's init rule
- Classification: defect (a breach of a settled ruling's promised clear). Follow-up: fix-in-this-PR. Governing contract: MC-14741 (`Kind: product ruling`, Agents/mc/s2sync.md:12-17), P2/I22.
- Evidence:
  - MC-14741 rules that the damaged-marker card "says that deleting the file by hand starts the folder over".
  - PLAN-S2.md Flows/Init: `sync_folder_init_begin` is "Refused when the listing has a marker, a marker copy, a root, a pack or an index".
  - A folder whose marker was torn and then deleted by hand still holds its roots, packs and indexes. Init is refused, so the folder does not start over. The user is left with an undefined state.
  - The plan defines no state "marker absent, folder not empty". PLAN-S2.md lists the marker states as "absent, ok, newer, damaged, copy". "Absent" is treated only as "may init", and init is refused here.
  - The same undefined state reaches a second PC whose record binds this folderId (`folders[F]`) when it sees the marker gone.
- Closure condition: the plan defines the state "marker absent, any root, pack, index or slot present" as a stop with a G2 row and a clear. Then either:
  - (a) the plan proposes a mechanism that honours MC-14741 as worded, for example an init that accepts leftovers, which then authenticate as damaged under the new FK and follow G-d/G-e into the confirmed cleanup, with the cost stated; or
  - (b) the session asks the maintainer (AskUserQuestion) to amend MC-14741's copy to "pick an empty folder" or "delete the folder's contents", and records the answer.

  Either way, a test row asserts that the state's outcome is reached and nothing is written.
- Note: whichever way F2 closes, the card wording "the folder's key file is damaged" for the marker is S7 copy. The marker holds no key; the slots under `keys/` do. Flag it for S7.

### F3 SUBSTANTIVE: the binding decision and its write are not one record read-modify-write
- Classification: defect. Follow-up: fix-in-this-PR. Governing contract: S1's single-mutex read-modify-write of `.sync-folder.json` (DESIGN 2.5: "One process-wide Rust mutex serialises every read-modify-write of these records"; S1_HANDOFF "record mutex"), the persisted device record and X10.
- Evidence:
  - PLAN-S2.md "Root-to-folderId binding": install "finds the entry whose `pick` equals the current `root.at` … No entry means `record.update` binds `folders[F].pick = root.at`".
  - `SyncState::update` (src-tauri/src/sync_folder/record.rs:320-337) passes the closure only `&mut Map<String, Value>` (`folders`) and returns `()`. It cannot see `root.at`, and it cannot return "folder-changed".
  - Implemented as written, the decision needs a separate read (another lock acquisition) before `update`. A pick (`pick_root`, record.rs:291-300) or a second install between the two can bind F to a stale `at`. It can also leave two `folders` entries with the same `pick` value, which makes the "the entry whose pick equals" lookup ambiguous.
  - In S2 the install is not under the run lock, and pick is refused only while `run_held`.
- Predicted outcome: a stale or duplicate binding, so a later X10 check gives a false "folder-changed" or misses a real one. The likelihood is low, but this is the persisted record, and S1 made "decide inside the lock" its one rule.
- Closure condition:
  - The plan adds a record method whose `decide` sees the whole `RecordState`: `root.at` and `folders`. It is built on the private `rmw`, which already has that shape (record.rs:268-286).
  - In one lock it returns `bound`, `newlyBound` or `folderChanged`, and writes only in the `newlyBound` case.
  - Install refuses when `root.at` differs from the `at` the run started under.
  - S2-BIND gains a row that drives a pick between the read and the decision through the existing `test_hook` (record.rs:228-263). It asserts no stale bind, with a mutant that splits read and write.

### F4 SUBSTANTIVE: the M4 kill row is masked by open-order step 4
- Classification: verification-gap. Follow-up: fix-in-this-PR (a plan edit to the test design). Governing contract: the plan's own mutant table (M4 "header not bound into K_obj" must fail S2-TAMPER "the chunkSize row") and DESIGN M4.
- Evidence:
  - PLAN-S2.md Envelope open order step 4: "kind, chunkSize and plainLen equal the index entry's", checked before step 5 decrypts.
  - The TAMPER row "chunkSize 64→128 on a 50 B object (same length)" is an object, read through an authenticated index entry that still says 64. Step 4 refuses it before any key is derived, with or without the mutant, so M4 survives.
  - Header binding is the only defence for envelopes that have no index entry: the root (`.rts`) and the index (`.rti`) envelope itself.
- Closure condition: the chunkSize/kind relabel row runs on a root envelope and on an `.rti` envelope (no entry expectations), or on an object opened with expectations equal to the tampered header. The table states which. M4 is then listed against that row, so the pairing is real.

### E1 EDITORIAL: the convention citation overstates the sealed `.rtb` rule
`format.ts:5-12` says reserved fields read as newer but "non-zero padding" reads as damaged. The plan calls every zero field "reserved non-zero reads as newer". Its rule is self-consistent and M-k pins it, but the citation should say the plan deliberately treats every zero field as reserved, or split the fields into reserved and padding.

### E2 EDITORIAL: a stale citation
`sink_desktop.rs:227-251` is `DesktopSink`/`with_os`. The `SinkOs` seam is the trait at `sink_desktop.rs:42`. `sink.rs:24-42` (ids) and `sink.rs:459-462` (truncate) are correct.

### E3 EDITORIAL: vectors need named deterministic seams
Byte-exact S2-VEC envelopes and slots need injected salt16, wrapNonce, slot salt, FK and `created` in both Rust and TS. The plan names a test-only sealer hook only for the TAMPER last-flag and id rows. Name the RNG and clock seam for the vector writers, and keep it `#[cfg(test)]` (and test-only in TS) so production always draws from `SystemRandom`.

### E4 EDITORIAL: D3 moves a check to stages that S2 does not own
"S2 checks it on the first read from the pack and at verify". S2 has no pack-read path and no verify; those belong to S4a (fetch) and S3 (verify). Record `check_pack_header` as an obligation on S3 verify and S4a fetch. The 40-byte header read joins the first range read. Note the DESIGN 2.1 complete-pair text amendment in the S2 stage handoff.

### E5 EDITORIAL: marker reader strictness
"v1 that is not the exact 4-key shape: damaged". State whether the reader requires the writer's key order and no whitespace (byte-exact) or parses any JSON object with exactly the 4 typed keys. The second is suggested, because sync clients never rewrite contents but users and editors might. The vectors pin the writer's bytes only.

### E6 EDITORIAL: cap expression and the in-place-edit rule
- "Other kinds `2 GiB - 40 - 68 - tags`" depends on chunkSize. State it as `40 + envelopeLen(plainLen, chunkSize) <= 2^31` (or the chosen bound) and use the same expression in both languages. Note in D5 that FAT32's file limit is 4 GiB - 1, so DESIGN 2.1's "2 GiB (FAT32)" is a chosen margin, not the FAT32 limit.
- "Any later change to a layout here is v2 … never an in-place edit" conflicts with carrying the 2-4 GiB question to S3. Until the first build with this format ships (MC-011, MC-350), S3 may amend the S2 cap in place. Say so, or S3 will be needlessly forced into a v2.

### E7 EDITORIAL: no Debug or Display on key holders
Add that the Rust key session and the raw-body parse derive no `Debug`, and that every command error is a static code (the S1 `SinkError` pattern, sink.rs:84-105). The S2-WIPE row is the natural place to assert the formatting of a holder and of the install error.

### E8 EDITORIAL: SAF note for `create_exclusive`
For the Android SAF sink (capability `none`), `createDocument` auto-renames on a name clash instead of failing. The trait contract should allow "the created name differs: delete it and answer `exists`", or a marker copy detected as set-up-twice. Either fits; one line in the plan avoids an S2 trait shape that SAF cannot meet.

## Decisions D1-D5

- **D1** (26 ASCII packId, 40-byte header): CONFIRMED. `Id26` carries 26 × 5 = 130 bits (sink.rs:24-42, random 5-bit symbols), so 16 raw bytes cannot hold it. DESIGN 2.1's "16 raw bytes" is the error. Header arithmetic: 4+2+2+26+6 = 40.
- **D2** (slot first, marker last): CONFIRMED for the local crash. It does not make the marker a commit point for other PCs (F1 case 2), so the no-slot outcome is still owed.
- **D3** (header packId checked at first read, not at listing): CONFIRMED. A swapped `.rtp` fails at step 3 because the envelope id32 does not match the entry oid. Obligation per E4.
- **D4** (`replaces`, cleanup on the new slot's first unlock, Rust remove guard): CONFIRMED. It matches MC-14742. The Rust guard checks only that a replacing slot parses, which is a defence; the TS rule ("only after the new slot unlocked") is the real gate and is tested by M-m. See the Maintainer question on concurrent rewraps.
- **D5** (keep both index caps; 2-4 GiB to S3): CONFIRMED. 16 MiB / 64 B = 262,144 < 2^20. See E6.

## S2a/S2b split and scope

- The split is right. S2a (ids, envelope, pack, index, pair, root envelope, TS reference, vectors, VECPATH) is testable alone with vector keys. S2b (key schedule, marker, `create_exclusive`, slots, init, unlock, rewrap, binding, crossing, commands) depends only on S2a's types. Each gets its own opus-reviewer Gate 2, which fits the critical-contract rule.
- The size (3,300-3,900 lines against the row's 1,500-1,900) is believable for the listed files. The row size predates the TS envelope reference and `create_exclusive`.
- Possible shrink, advisory: DESIGN only requires "each decrypts the other's envelopes".
  - TS would not need its own sealer if Rust wrote the envelope, pack and index vectors and the TS reference only opened them, through the existing `rtb/sealed/aead.ts` primitives plus a header and index decoder.
  - TS keeps producing what it produces in production: oids, slots, marker and key schedule.
  - That cuts perhaps 250-400 lines of TS reference and keeps a two-way check where TS writes in production. It needs the DESIGN Required-tests S2-VEC wording read as "opens", which it already says.

## Tests, red evidence and mutants

- The class is correct. Every row is a new guard, and a "missing module" failure is not a reproducer. Red evidence is the paired mutant, as DESIGN "Required tests" sets.
- The pairings checked against the open order and flows: M5, M6, M18, M35, M41, M46, M49 and M-a to M-n pair with rows that can see the broken rule. M4 does not (F4).
- Gaps, folded into the closures above:
  - no mutant for the v2-slot length or the empty-candidate outcome (F1);
  - no mutant for the binding's read and write split across the mutex (F3).
- Minor, EDITORIAL: S2-IDS (slot) has no mutant ("slot name ≠ slotId accepted before KDF"). Add M-o or name the row that kills it.

## Maintainer questions

1. **Concurrent password changes.** PC1 changes A to B and crashes before deleting A. PC2, with A still valid per MC-14742, changes A to C and deletes A. Slots B and C remain, and both passwords open the folder indefinitely.
   - Should a successful rewrap also remove every other slot of the same folderId ("one password"), or is several valid passwords acceptable?
   - Related fact for S7 copy: a rewrap never changes FK, so a password change does not revoke anyone who already unlocked the folder once.
   - This is a product and security choice no ruling settles. It does not block S2's format; it changes only the rewrap's removal set.
2. F2 may need an amendment of MC-14741's copy (see its closure option b).

## Non-blocking improvements

- **Rewrap cost.** The rewrap runs 4 Argon2id derivations: unlock, build, in-memory verify and readback re-derive. Once the in-memory verify passed, a byte-equal readback proves the file. The fourth derivation (about 1 s at 128 MiB·3 on desktop) can go.
- **Marker copies.** Today any marker copy means set-up-twice. A copy that parses with the same folderId as the marker is a harmless duplicate. Comparing the folderId would avoid a G-b stop for a user's own copy, at the cost of one more 4 KiB read.
- **Newer before authentication.** An unauthenticated header byte (reserved, `v` or `kind`) that is corrupted reads as newer (G-a: "install a newer build") instead of damaged (G-i: Check and repair).
  - For S4a: when the root's `max` says this build understands the folder, an object envelope classed newer is better treated as damaged.
  - Stage obligation suggestion only; DESIGN I12 currently lists envelopes.
- **Keys after a page reload.** Rust keeps the keys until clear, the next install or app exit. Hooking the key wipe into the existing page-boot reset (`folder_fs::commands::folder_page_reset` is the precedent in lib.rs) would close the reload case before S3's owned session arrives.

## Simpler path (MC-777, advisory)

The complexity comes from the subsystem's structure: the KDF runs in the page and the sealing in Rust, so keys cross over and both sides need a reference implementation.
- **Alternative.** Run the Argon2id and slot handling in Rust (RustCrypto `argon2`). The password would cross instead of K_id||K_enc, FK would never enter the page, and `syncKeys.ts` would lose its KDF orchestration and wipe duties.
- **Costs.** A new crate in Cargo.lock, a KDF that differs from the sealed `.rtb` path the maintainer measured on the Note 9 (MC-698 item 2), and S3's page-side oid computation would need K_id or move to Rust.
- **Verdict.** It would remove the key-crossing failure class (F1 and F3 stay). It is a DESIGN 3 change, so it is not recommended for this stage. None of the four findings comes from the split itself.

## Evidence

Everything below was read or run (read-only). None of it executes S2 code, which does not exist.
- `git -C <wt> log --oneline -3`: HEAD 8262c0059. `git merge-base --is-ancestor e34056f70 HEAD`: exit 0.
- `src-tauri/Cargo.lock`:
  - ring 0.17.14 at :3716;
  - zeroize 1.9.2 at :6541;
  - sha2 0.11.3 at :4225 (0.10.9 also present transitively at :4214).
- `Cargo.toml` pins `ring = "=0.17.14"` and `zeroize = "=1.9.2"`, with the needs_drop rationale.
- ring 0.17.14 source (cargo registry):
  - `lib.rs` marks `constant_time` deprecated (the plan's premise holds);
  - `hkdf.rs:56,109` `Salt(hmac::Key)`, `Prk(hmac::Key)`; `expand` at :127, `fill` at :183;
  - `hmac.rs:155` `Key`; `sign` :385, `verify` :398;
  - no `impl Drop` in hmac.rs or hkdf.rs, consistent with the needs_drop plan.
- `rtb_native.rs`:
  - `:33` needs_drop assert;
  - `:66-101` wipe probe;
  - `:128-166` SealKey;
  - `:187-192` `chunk_nonce` (index BE in bytes 3..11 of a zero-prefixed 12-byte nonce, last flag at 11), identical to `format.ts` `chunkNonce` (11-byte BE).
- `format.ts:1-12` (convention, E1), `chunkCount` and `sealedFileSize` match the plan's `n` and `envelopeLen`.
- `keys.ts` (HKDF with label plus fixed part; `commitEquals`), `policy.ts` (caps; `MAX_LANES` 8), `kdf.ts` (hash-wasm argon2id, injectable `Kdf`), `password.ts`: all as the plan cites.
- `sink.rs` (read whole): ids, `classify` (marker copies at :392), the trait at :448-479, `put_file` at :483-493.
- `sink_desktop.rs:200-478`: the capability ladder and publish. The `SinkOs` trait is at :42.
- `record.rs:20-345`: `folders_valid` at :94-96, `rmw` at :268-286, `pick_root` at :291-300, `forget` at :304-314, `update` at :320-337. `pick.rs:249` sets `at = now_ms()`.
- `asset_batch.rs` `raw_body`: the raw-body precedent holds. `lib.rs:1149-1151`: S1's three commands. `build.rs` has no app manifest, so app commands need no capability change (the plan's claim holds).
- `.github/workflows/rust-check.yml:10-36` both path lists, `:82` `cargo test --lib --locked`; `util/buildPipelineWorkflows.test.ts:51` precedent.
- `package.json`: @noble/ciphers 2.4.0, @noble/hashes 2.4.0, hash-wasm 4.12.0, yaml 2.9.1.
- DESIGN.md sections 0.2 (G2), 2, 2.1-2.5, 3, 7, 9 (row S2 and the S2a context), Invariants, Acceptance, Required tests S2, Mutants M4-M49, and "Obligations carried to stages", which lists none for S2.
- S1_HANDOFF.md; MC-698 (Maintainer-Context.md:15529-15565); MC-12979 (:54333-54356); MC-14740..14742 (Agents/mc/s2sync.md).
- Arithmetic (by hand):
  - slot offsets sum to 220 (0..8 … 188..220);
  - RTSO header 4+2+1+1+4+8+16+32 = 68;
  - index header 2+2+26+2+8+4+4 = 48;
  - entry 32+8+8+8+4+1+3 = 64;
  - base32hex of 256 bits is 52 characters, with 1 data bit plus 4 zero bits in the last.

## Rebuttals from a previous round

None (round 1).

## Artifacts

This file only, `C:\Users\yor42\AppData\Local\Temp\sync410\gate1-r1.md`. No repository writes, no scratch code, no external probes, no signing secrets read.
