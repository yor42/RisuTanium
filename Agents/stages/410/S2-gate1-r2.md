[REJECT]

# Gate 1 round 2: #410 S2 plan r2 (crypto, envelope, pack format)

Reviewer: opus-reviewer, fresh, not the round 1 reviewer's context, not the designer. Date 2026-12-22.
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 8262c0059. Untracked inputs `Agents/stages/410/PLAN-S2.md` (r2, 24,188 B) and `Agents/mc/s2sync.md` (MC-14740..14746). No S2 code exists, so this is a reading of the plan against the source and the rulings. Nothing was executed except reads and greps.
Changed contracts: persisted format (marker, slot, envelopes, pack, index) and security boundary (key schedule, slot prune, what the host sees).

## Summary

All four round 1 findings are closed (F1-F4 below). The headerless in-pack envelope (MC-14743) is sound: every per-object field the reader needs comes from the authenticated index entry and is bound into `K_obj`, and both M4 kill rows are now unmasked. The slot classification by a 10-byte prefix and the five unlock results meet the F1 closure. The C6 move of the binding to S3 is acceptable and its obligation matches `record.rs` (`rmw` decides over the whole `RecordState`).

Three new SUBSTANTIVE findings block, all plan edits:
- **N1.** Two PCs that unlock after concurrent password changes can each prune the other's new slot. The folder is then left with **no slot** and can never be opened again. This contradicts MC-14745's stated outcome ("the last change to finish wins") and the plan's own acceptance line "concurrent changes leave one password".
- **N2.** `syncVectors.json` is only checked by the consumer side. Neither producer compares its fresh output with the committed bytes. A symmetric Rust writer-and-reader regression (the class the TS oracle exists for) passes every row. So S2-VEC does not prove the two directions DESIGN requires, and M-d's S2-VEC pairing is unsupported.
- **N3.** A rewrap or a `slot_publish` with a newer slot present (I12: write nothing) has no Rust refusal, no row and no mutant. The prune has all three.

No new-risk hold.

## Round 1 closures

- **F1 CLOSED.**
  - Classification reads `read_range(0, min(size,10))` for every non-220 B `.rtk`, so `v>=2` reads newer at any length (PLAN "Slot classification").
  - The five results are listed with first-match order and G2 rows: `ok{newerPresent,extraSlots}`, `newer`, `slotsDamaged` (G-t2), `wrong` (G-c), `slotsArriving` (G-t1). G-t1 and G-t2 are defined in Open items under MC-14746.
  - All four round 1 cases map: v2 of another length gives `newer`; marker-before-slot gives `slotsArriving`; a lost or damaged only slot gives `slotsDamaged`; newer beside old gives `newer`.
  - S2-UNLOCK rows (a)-(g) with M-q..M-t. Each mutant changes the asserted result of its row: M-q gives `slotsDamaged` or `slotsArriving` where (a) wants `newer`; M-r gives `wrong` where (d) wants `slotsArriving`; M-s gives `wrong` where (f) wants `slotsDamaged`; M-t gives `wrong` where (b) wants `newer`.
  - Residual gaps are EDITORIAL (E1-E3).
- **F2 CLOSED** under MC-14744 (which amends MC-14741's copy): `leftoverData` at begin and commit, zero writes, S2-MARKER rows per leftover kind, M-u. The M-u row tests commit separately from begin ("at begin and commit"), so a commit-only mutant is not masked by begin.
- **F3 CLOSED by the scope move (C6).**
  - S2 builds no binding, so the defect has no subject in S2.
  - The S3 obligation states round 1's mechanism: one `rmw` whose decide sees `RecordState` (`root.at` and `folders`), returns `bound`/`newlyBound`/`folderChanged`, writes only `newlyBound`, refuses on a changed `at`, and is raced through `test_hook`.
  - I checked it is buildable on the current record code:
    - `rmw` passes the whole `RecordState` to `decide` and writes only `Some(record)` (record.rs:268-286);
    - `update` sees only `&mut folders` and returns `()` (record.rs:320-337);
    - `test_hook` runs between read and decide (record.rs:228-263).
  - The location `folders[folderId] = {"pick": root.at}` needs no shape change: `folders_valid` requires only object values (record.rs:94-96).
  - S1_HANDOFF.md:71 asked only for that confirmation.
  - DESIGN section 9 still lists "key crossing" under S2 and no binding under S3 (see E6).
- **F4 CLOSED.**
  - **Entry row.** A 50 B object relabelled from chunkSize 1 MiB to 2 MiB keeps `n = 1` and `objLen = 82`. No pre-decrypt rule compares chunkSize (index rules: range 64 B-16 MiB, `len == objLen`). The resealed entry is the only source of H.
    - Without the mutant, `K_obj` changes and GCM fails.
    - With M4 (H dropped from info), the key is the same, the object decrypts and the oid (which does not contain chunkSize) matches. The object opens, so the row fails and M4 is killed.
  - **Root row.** The same argument holds for a root under 1 MiB: the length `68+plainLen+16` is unchanged and the id32 check is unaffected.

## Findings

### N1 SUBSTANTIVE: concurrent unlocks can prune each other's slot and leave the folder with no slot

- Classification: defect. Follow-up: fix-in-this-PR (plan edit; blocks the S2b PR if left).
- Governing contract: MC-14745 (Kind: product ruling): "After concurrent password changes, the last change to finish wins; the other PC's new password stops working and that PC asks again." The plan's acceptance line is "concurrent changes leave one password" (PLAN "Acceptance scenarios"). P2/I22 applies too: a zero-slot folder is a permanent stop whose only clear is to empty the folder and set it up again (G-t1 "permanent only if the slot is lost").
- Plan rule (PLAN "Prune"):
  - TS calls `prune(keep=S)` after any `ok` by S without `newerPresent`, when another candidate exists and no candidate names S in `replaces`.
  - Rust re-lists and "deletes every other candidate".
  - S2-SLOT pins this as "B, C replace A, A present: unlock B deletes A, C" (M-v).
- Reachable state:
  1. PC1 changes A to B and PC2 changes A to C, each before the other's new slot reaches it. Each rewrap's prune deletes only A. Afterwards B and C are both present on both PCs; neither names the other.
  2. PC1 unlocks with B: B is a candidate, unnamed, and another candidate (C) exists. Prune deletes C.
  3. PC2 unlocks with C before PC1's deletion of C reaches it. Prune deletes B.
  4. The sync clients carry both deletions. The folder holds a marker and no slot. FK exists nowhere else; no PC persists FK.
  - Unlock then answers `slotsArriving` for ever. The folder's data can never be decrypted.
  - Local stores are intact; the folder must be emptied and re-uploaded (about 39 GB on the maintainer's library).
  - The same race happens without a crash. A crash variant (both rewraps crash before prune, then both PCs unlock) reaches the same state.
- Predicted outcome: zero passwords, where the ruling and the plan promise one. Even without the race, the plan's winner is "the first PC to unlock next", not "the last change to finish".
- Why S2 must fix it: prune is S2's deliverable (Rust `sync_folder_slots_prune` and its guard), and the M-v row encodes the racy rule.
- Closure condition:
  - **The rule.** The plan states a prune rule under which two prunes, each over a listing that holds both S and T, can never delete both. For example, keep the existing refusal when any candidate names S in `replaces`. Then let S delete T only when `S.replaces == T.slotId`, or when S orders after T by (`created`, slotId), the order unlock already uses.
    - This keeps MC-14742: B replaces A, so B deletes A whatever the clocks say, and A's unlock is refused.
    - It makes the concurrent winner deterministic on every PC, which is the newest change, matching "the last change to finish wins".
  - **The guard.** Rust enforces the rule in the prune guard, not only TS.
  - **The test.** S2-SLOT gains a row with two prune calls, keep=B and keep=C, each over a `MemSink` listing that holds both. Exactly one of B and C survives, and it is the later one by the order. The M-v row is restated.
  - **The mutant.** One new mutant drops the order check, so that two prunes can delete each other; the new row kills it.
  - If the designer reads this as narrowing MC-14745's literal "deletes every other slot" in the race, the session asks the maintainer (Maintainer question 1). Otherwise no ask is needed, because the ruled outcome is unchanged.

### N2 SUBSTANTIVE: the vectors are never compared on the producer side, so S2-VEC does not prove both directions

- Classification: verification-gap. Follow-up: fix-in-this-PR (plan edit to S2-VEC).
- Governing contract: DESIGN Required tests S2-VEC (DESIGN.md:578): "TS and Rust give identical oids, ids, indexes; each decrypts the other's envelopes". The advisor's reason to keep a TS oracle at all is to catch "errors that are symmetric between Rust's own writer and reader, such as nonce byte order" (advisor-r1.md C7).
- Evidence, PLAN "Vectors" and S2-VEC:
  - "each written only by its producer's test-only generator";
  - S2-VEC is "each side opens or reproduces **the other's** section";
  - the plan has no row in which Rust re-seals through `with_salt` and compares its output with the committed `rust` section, and none in which TS rebuilds its keys, oids, ids and slots through `buildSlotWith` and compares them with the committed `ts` section.
  - A grep of PLAN-S2.md for `regenerat|byte-exact|byte-equal|committed|golden|pinned` finds only the summary's "pinned by" and the C2 freeze line.
- Predicted outcome:
  - **Rust regression.** A later Rust change that alters the shared `chunk_nonce` byte order, or H's field order, in writer and reader alike passes every row:
    - the Rust round trip and the relative TAMPER rows are symmetric;
    - TS opens the committed vectors, which were generated before the change, so it passes too.
    - The bytes on disk have changed format silently, which is exactly what the vectors are meant to pin until the S7 freeze and after it.
  - **TS regression.** A TS regression in slot layout, key schedule or oid text after generation passes too: Rust still reproduces the old committed `ts` section.
  - **Mutant pairings.** M-d's pairing with S2-VEC is unsupported, because no S2-VEC check opens a fresh Rust envelope (S2-TAMPER's last-flag row still kills M-d). M-a ("foreign slot tried") listed in the S2-VEC red column has no visible mechanism in that row.
- Closure condition:
  - **Producer checks.** S2-VEC states that each producer, in an ordinary test run, regenerates its own section through the named seams and asserts byte equality with the committed file. The file is written only under an explicit opt-in, for example an env flag, and never by a plain `cargo test` or vitest run (the harness-writes-goldens trap).
  - **Mutants.** Add two mutants, each killed only by the producer check:
    - in Rust, the chunk index written little-endian in `chunk_nonce`, writer and reader alike;
    - in TS, one slot field offset moved in the slot builder.
  - **Pairings.** Correct the M-a and M-d pairings.
  - **DESIGN record.** List under "DESIGN amendments" the S2-VEC wording that TS-opens-only changes: "TS opens every Rust envelope, pack and index; Rust reproduces TS keys, oids and ids and classifies TS slots; each producer's section is byte-checked". DESIGN's "each decrypts the other's envelopes" otherwise stays a required test that S2 does not meet. The TS-opens-only choice itself is sound: in production only Rust seals and opens, and a producer check plus a TS open covers the symmetric class.

### N3 SUBSTANTIVE: a slot write with a newer slot present has no refusal, row or mutant

- Classification: verification-gap. Follow-up: fix-in-this-PR.
- Governing contract: I12 (DESIGN.md:510): "A build meeting a higher version anywhere (marker, slot, …) writes and deletes nothing". G-a stops every write and delete.
- Evidence:
  - PLAN "Unlock" table: `ok{newerPresent}` "applies G-a: no write or delete, so no prune".
  - PLAN "Rewrap": "Unlock old; build the new slot …; `slot_publish` (Rust: a candidate of the marker's folderId, slotId not present)". The rewrap does not refuse on `newerPresent`, and the Rust publish guard does not check for a newer slot.
  - The Rust prune guard does check ("refused if … newer present"), and S2-SLOT tests it.
  - No row covers a rewrap or publish beside a newer slot, and no mutant targets it.
- Predicted outcome: an implementation that follows the Rewrap paragraph writes a v1 slot into a folder a newer build owns. No test fails.
- Closure condition:
  - **The rules.** The TS rewrap stops on `newerPresent` before building or publishing. `slot_publish` re-lists and refuses when a newer slot is listed or the marker is not ok, mirroring the prune guard.
  - **The rows.** One in S2-SLOT: rewrap after `ok{newerPresent}` gives no publish and no prune. One in Rust: publish with a v2 slot listed is refused with zero writes.
  - **The mutant.** One mutant, publish ignores newer, killed by those rows.

### E1 EDITORIAL: `tooMany` has no unlock result or G2 row
"For each listed `Slot` (at most 256, else `tooMany`)" names a Rust answer that is not in the five-result table. The acceptance line says "Every unlock state has one result and G2 row". Reaching it is practically impossible: conflict copies are strays, because only `Id26.rtk` names parse (sink.rs:316, 341-353). Still, map it, for example to `slotsDamaged`/G-t2 or to G-o, so the TS switch is total.

### E2 EDITORIAL: a v1 slot shorter than 220 B is "damaged"
- Today such a slot falls into `slotsDamaged` (G-t2: permanent; the clear includes "empty the folder").
- Reachable state: a slot written in place (the SAF `none` capability, or a Syncthing scan during a write) can reach another PC short, beside its marker. MC-14746 rejected advice that "could lead a user to wipe another PC's folder through the sync client".
- Either class a v1 slot below 220 B as arriving, the way the plan already classes a short self-describing envelope as `short` (C8). Or put an S7 obligation that the G-t2 card for shape damage leads with the wait advice.
- Copy is S7; the class is S2's.

### E3 EDITORIAL: read failure of a listed `.rtk`
The plan does not say what happens when `read_range` on a listed slot returns NotFound or another error. That happens when a sync client deletes the slot between list and read, the arrival-order race F1 was about. Suggest: NotFound means absent (skip it); any other error fails the unlock with a static code, not a result class.

### E4 EDITORIAL: init slot and marker details
- Unstated: how an init slot encodes "no `replaces`", for example 26 zero bytes, and that a non-zero `replaces` that is not an `Id26` is damaged.
- Unstated: that `init_commit` classifies the received slot as a v1 candidate. It should check the folderId issued at begin and the name against `slotId`.
- Unstated: which folderId the Rust-built marker takes. It should be the begin's, checked equal to the slot's.
- A mismatch leaves a marker with a foreign-only slot, which reads `slotsArriving` for ever.

### E5 EDITORIAL: the pack writer's contract after a refused truncate
"A refused truncate abandons that temp and continues in a new pack". Every object already appended to that temp is lost with it, not only the failing one. The writer's result should name the oids the caller must re-seal (S3). The S2-PAIR row "object in a new pack" should cover an earlier object too.

### E6 EDITORIAL: DESIGN amendments list is short
Besides 2.1, 3, 7 and G2, add:
- the S2-VEC wording (N2);
- section 9 rows S2 and S3: key install, crossing and the binding move to S3; S2 keeps the holder and `from_raw`;
- "sorted" in the index rules made explicit as "sorted by offset" (DESIGN 2.1 says so; the plan says only "sorted");
- that a self-describing envelope's header kind must match its file type (`.rts` 10, `.rti` 9), else damaged.

The `id32` check already refuses a swap, but the rule should be stated for both languages' class tables (S2-CAPS).

### E7 EDITORIAL: acceptance wording
"the new slot opens and the old goes, after a crash at the new password's first unlock" reads as if the crash happens at the unlock. Suggest: "after a password change that crashed before prune, the new password's first unlock removes the old slot".

## Maintainer questions

1. (Conditional on N1's fix.) MC-14745 says the first unlock of a new slot "deletes every other slot". Taken literally, it lets two PCs delete each other's new slot after concurrent changes. Is "the slot whose change is newest by its recorded time wins; an older new slot's first unlock leaves it in place" an acceptable reading? It keeps the ruling's outcome (one password, the last change wins, the other PC asks again) and never leaves zero. Ask only if the designer reads the fix as a change to the ruling.

## Non-blocking improvements

- `wrong` with a damaged slot present could carry a `damagedPresent` flag, like `newerPresent`. Then the S7 card can add "a new key file may still be arriving" when a user types the new password while that slot is still in transit. Benefit: no false "wrong password" with no hint. Cost: one flag.
- The r1 non-blocking items are dispositioned (marker copy by folderId KEPT, newer-before-auth for root/index to S4a, reload wipe to S3). None needs a ruling.

## Rebuttals from round 1

There are no rebuttals in r2: every round 1 finding is addressed, not disputed.
- E1-E8 and the M-o item: dispositions checked against the plan text. ACCEPTED.
- E4 is moot, because C4 removes the pack header and `check_pack_header`. ACCEPTED.
- Round 1's advisory reading that DESIGN's S2-VEC "already says opens" is not borne out: DESIGN.md:578 says "each decrypts the other's envelopes". N2 closes that gap.

## Checklist (brief item by item)

- **(1) F1-F4.** All closed (above).
- **(2) New defects.**
  - **Headerless envelope and `K_obj` binding.** Sound. H is rebuilt from the entry's `kind, chunkSize, plainLen, oid` and the in-pack salt, so the host sees no per-object metadata.
  - **Tamper and relocation.** A relocation fails twice: once on the oid in H, once on the oid recompute.
  - **Unlock results and classification.** Sound apart from E1-E3.
  - **Prune.** N1.
  - **Binding RMW.** Moved; the obligation is correct.
  - **TS-opens-only.** Sound as a choice. S2-VEC is incomplete without producer checks (N2).
  - **Slot layout.** Offsets sum to 220 (0..8 … 188..220).
  - **H and lengths.** H = 4+2+1+1+4+8+16+32 = 68; in-pack `objLen = 16+plainLen+16n`; index header 48 B, entries 64 B.
  - **Domain bytes.** `0x01`-`0x04` (C3) close the round 1 domain question.
  - **Policy.** `DEFAULT_SEAL_PARAMS` and `DEFAULT_CAPS` are as cited (policy.ts:11-40).
- **(3) Red and mutants.**
  - Every row is a correctly classed new guard with mutant red.
  - Masked or unsupported: M-d and M-a via S2-VEC (N2).
  - Missing: the N1 and N3 mutants and the producer-check mutants (N2).
  - The M4, M-q..M-u and M-v pairings were traced and are not masked.
- **(4) Split and size.** S2a (ids, envelopes, pack, index, pair, root checks, `rust` vectors, TS opener) is testable alone with vector keys. S2b depends only on S2a's types. Each gets an opus-reviewer Gate 2. The 2,800-3,400 estimate is plausible for the file list. N1-N3 add a few rows and about 30-60 lines.

## Simpler path (MC-777, advisory)

N1 comes from the subsystem's structure: there is no coordination between PCs, so any rule in which each side deletes "every other" slot is racy. The simpler mechanism is an antisymmetric order (`replaces`, then `created`/slotId), which removes the failure class instead of adding guards. N2 and N3 are test and guard gaps, not structural. Otherwise none found.

## Evidence

All reads were made in the worktree at HEAD 8262c0059 plus the untracked plan and MC file.
- PLAN-S2.md r2, read whole: Summary, dispositions, Slot classification, Unlock, Prune, Envelopes, Open order, Pack, Index, Pair, Init, Rewrap, `create_exclusive`, Vectors, Required tests, Mutants, Obligations, Open items.
- Agents/mc/s2sync.md, read whole: MC-14740..14746, all `Kind: product ruling`.
- The round 1 report `gate1-r1.md` and the advisor report `advisor-r1.md`, read whole.
- DESIGN.md:
  - 122-148 (G2 table);
  - 230-301 (sections 2, 2.1-2.5, 3);
  - 470-478 (section 9 rows S1-S3);
  - 510-538 (I12, I20, I22, A13);
  - 578-585 (Required tests S2);
  - 693-738 (M4-M49).
- `src-tauri/src/sync_folder/record.rs:85-345`: `folders_valid`, `decode`, `rmw`, `pick_root`, `forget`, `update`, `test_hook`.
- `src-tauri/src/sync_folder/sink.rs:195-254` (ObjName, including `Marker`) and `:286-494`:
  - `Listing` (`marker: Option<u64>`);
  - `parse_name` (slots are `Id26.rtk` only);
  - `classify`, with marker copies at :392;
  - the trait, with `read_range` at :467, `delete_if_size` at :468 and `truncate` at :462;
  - `put_file` at :483-493.
- S1_HANDOFF.md:55-75 (To S2: `create_new`; To S3: owned session; binding confirmation).
- `src/ts/drive/rtb/sealed/policy.ts` (whole) and the `aead.ts` and `keys.ts` exports (noble `hkdf`, `commitEquals`).
- Grep of PLAN-S2.md for `regenerat|byte-exact|byte-equal|committed|golden|pinned`: 3 matches (lines 7, 22 and 111). None states a producer-side comparison.
- Grep of PLAN-S2.md for `replaces|tooMany`: 5 matches; no init encoding of `replaces`, no `tooMany` result.
- Executed: nothing beyond reads and greps. N1's race is reasoned from the plan's stated rule, not run.

## Artifacts

This file only, `C:\Users\yor42\AppData\Local\Temp\sync410\gate1-r2.md`. No repository writes, no git or index operations, no external probes, no signing secrets read.
