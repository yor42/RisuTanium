
# #410 S2 plan r3: crypto, envelope, pack format

Designer, 2026-12-22, `claude/s2sync`. Inputs: r2 `Agents/stages/410/PLAN-S2.md`, `gate1-r2.md` ([REJECT]: N1-N3, E1-E7, damagedPresent), `Agents/mc/s2sync.md` (MC-14740..14747). Replaces r2 whole. All tests and mutants are DESIGNED, NOT DEMONSTRATED.

## Mechanism reconsidered (second consecutive reject)

The slot/prune mechanism stays (one immutable slot per password change, deletes by a first unlock) as the simplest form meeting the three rulings: one overwritten slot cannot keep the old password until the new one unlocks (MC-14742) and a torn or concurrent overwrite leaves zero slots; keeping every slot breaks MC-14745; a lock needs coordination sync clients do not give. N1 was structural ("delete every other slot" lets two PCs delete each other), so r3 changes the delete relation, not the guard count: one total order (`created`, slotId) read by every PC from the same bytes, deletes only from greater to lesser. To keep MC-14742's `replaces` edge in that order, a rewrap writes `created = max(now, replaced.created+1)`, and publish refuses otherwise. Without this, clock skew still allows a three-slot delete cycle (Prune). No field or format change.

## Revision r3 dispositions

| Item | Disposition (section) |
|---|---|
| N1 | ADDRESSED per MC-14747: S deletes T only if `S.replaces == T.slotId` or S orders after T, in the Rust guard and TS; monotonic rewrap `created` keeps "never zero slots" under skew. Race row keep=B/keep=C leaves exactly C; no-zero row. M-v restated; M-z (order check dropped) killed by the race row; M-aa, M-ag, M-ah (Prune, Rewrap, Publish, S2-SLOT) |
| N2 | ADDRESSED: each producer regenerates its section in an ordinary run and asserts byte equality with the committed file; writes only under `SYNC_VECTORS_WRITE=1`. M-ab, M-ac killed only there; M-a unpaired from S2-VEC; M-d paired via the producer check; S2-VEC wording in DESIGN amendments |
| N3 | ADDRESSED: rewrap stops with `newer` on `newerPresent` before building; `slot_publish` re-lists and refuses with zero writes on a not-ok marker or a newer slot. S2-SLOT rows; M-ad, M-ae |
| damagedPresent | ADOPTED: `wrong{damagedPresent}`; S2-UNLOCK (h), M-af; S7 hint |
| Gate maint. Q1 | Ruled MC-14747 |
| E1-E7 | ADDRESSED: E1 `tooMany` gives `slotsDamaged`/G-t2; E2 S7 option (G-t2 shape-damage card leads with the wait advice; no class change); E3 read NotFound skips the slot, other errors give a static code, `Deleted::Absent` counts as done; E4 init `replaces` 26 zero bytes, non-zero non-`Id26` damaged, `init_commit` requires a v1 candidate with begin's folderId and slotId, marker takes begin's folderId; E5 a refused truncate returns every oid of the temp, S2-PAIR covers an earlier object; E6 amendments extended, header kind must match file type; E7 Acceptance |

## Revision r2 dispositions

| Item | Disposition (section) |
|---|---|
| F1 | ADDRESSED: prefix classification, five results with G2 rows, newer-beside-old, S2-UNLOCK, M-q..M-t |
| F2 | ADDRESSED per MC-14744: `leftoverData` at begin and commit, zero writes; S2-MARKER, M-u |
| F3 | ADDRESSED by the C6 move: S3 obligation, one `rmw` decide over `RecordState`, race test and mutant |
| F4 | ADDRESSED: MC-14743 removes the header-vs-entry step; M4 rows are an entry relabel (index resealed) and a root relabel |
| E1-E8 | ADDRESSED: reserved zero fields; `SinkOs`; named seams; E4 moot (C4); four typed keys; one cap expression, freeze at S7; no Debug, static codes; E8 with C8 |
| Slot-name mutant | ADDRESSED: M-o |
| Gate 1 NB | rewrap cost ADDRESSED; marker copy KEPT; newer-before-auth: objects ADDRESSED, root/index S4a; reload keys S3 |
| Simpler path; Q1, Q2 | KEPT not recommended (C9); ruled MC-14745, MC-14744 |
| TS-opens-only, C1-C6, C8 | APPLIED (C1 per MC-14743, C3 domain bytes, C4 no pack header, C6 binding to S3) |
| C7, C9, C10 | KEPT (split; leaked-FK limitation recorded) |

## Summary

- S2 defines v1 marker, slot, envelope (self-describing and in-pack, MC-14743), pack and index bytes in Rust (ring 0.17.14), with a TS opener/oracle and producer-checked `syncVectors.json`.
- r3 closes N1 with an antisymmetric slot order (MC-14747) plus a monotonic `created`, N2 with producer checks, and N3 with a newer-slot publish guard. It adds `damagedPresent`.
- Estimate 2,900-3,500 lines (S2a 1,500-1,800, S2b 1,400-1,700).

## Requirements and scope

**In scope (DESIGN 9 row S2):** marker; slots (init, unlock, wrong password, publish, prune, cap 8); keys, ids, oids; both envelope forms; pack, index, pair; root checks; `create_exclusive`; key holder and raw body; vectors; `rust-check.yml` paths.

**Moved to S3 (C6):** install, key session, binding (`folders[folderId] = {"pick": root.at}`, `record.rs:94-96`), reload wipe.

**Not in scope:** S3 frames/view/`sync-base`, S4a fetch, S5 heads, S6 GC and extra slots, S7 UI and copy. Commands stay test-only until S7.

## Approach and stages

**Bytes.** Little-endian except the nonce index. A non-zero reserved field or `v>=2` reads **newer**; zero or impossible values read **damaged**. Ids are 26 lowercase base32hex characters.

**Keys and ids.** `K_x = HKDF-SHA256(FK, salt=folderId, info="RTS v1 "||label)` for `id`, `enc`, `commit`. `K_id` HMACs take a domain byte: oid `0x01||kind||SHA-256(plain)`, root `0x02||snapId26`, index `0x03||packId26`, `0x04` reserved for S3. oid text: 52 base32hex characters, canonical only.

**Marker.** `{"format":"risutanium-sync","v":1,"folderId":"<id26>","created":<u64 ms>}`; reader cap 4 KiB: unreadable, not JSON or bad `v`: damaged; `v>1`: newer; exactly the 4 typed keys, any order: ok; else damaged. A copy is G-b.

**Slot** `keys/<slotId>.rtk`, v1 = 220 B: `magic "RTSK\r\n\x1a\n"(8) | v u16=1 | kdfId u8=1 | 0 | p u16 | 0 u16 | m u32 KiB | t u32 | salt[16] | folderId[26] | slotId[26] | replaces[26] | 0 u16 | created u64 | wrapNonce[12] | GCM(KEK, AAD=bytes 0..140, FK)[48] | keyCommit[32]`.
- `replaces`: 26 zero bytes for none; a non-zero value that is not an `Id26` is damaged.
- KEK is Argon2id: the writer uses `DEFAULT_SEAL_PARAMS`, the reader `DEFAULT_CAPS`.
- **Order:** (`created`, slotId), used by both unlock and prune.

**Classification.** More than 256 slots gives `tooMany`, mapped to `slotsDamaged`. Rust reads `read_range(0,220)` at 220 B, else `read_range(0, min(size,10))`. NotFound skips the slot; other read errors give a static code. In order:
1. Below 10 B or bad magic: **damaged**.
2. `v=0`: damaged; `v>=2`: **newer** at any length.
3. v1 not 220 B: damaged.
4. kdfId 2+, m over 1 GiB, m·t over 4 GiB-passes, p over 8, or reserved non-zero: **newer**, with no KDF.
5. p or t zero, or m below 8p: damaged.
6. Name ≠ slotId, or a bad `replaces`: damaged.
7. folderId ≠ the marker's: **foreign**.
8. Otherwise **candidate**.

TS parses the same fields (S2-CAPS).

**Unlock** (TS `syncKeys.ts`, injectable `Kdf`).
- Candidates are tried in descending order, at most 8; more sets `extraSlots` (G-o).
- Per candidate: KDF, unwrap (`gcmFail`), constant-time K_commit compare (`commitFail`).
- KEK, FK and K_commit are zeroed on every path, including a throwing KDF.

The first matching row wins:

| Result | Condition | G2 |
|---|---|---|
| `ok{slotId,newerPresent,extraSlots}` | a candidate opened | `newerPresent`: G-a, no write or delete |
| `newer` | none opened, a newer slot present | G-a |
| `slotsDamaged` | none opened and `commitFail>0`; no candidate and a damaged slot; or `tooMany` | G-t2 |
| `wrong{damagedPresent}` | all candidates `gcmFail`; the flag is set when a damaged slot is listed | G-c |
| `slotsArriving` | no candidate, no newer, no damaged slot | G-t1 |

**Prune (MC-14742, MC-14745, MC-14747).**
- **Rule.** S may delete T only when `S.replaces == T.slotId` or S orders after T. It never deletes a candidate ordered after it.
- **TS** calls `prune(keep=S)` after `ok` by S without `newerPresent`, only when no candidate names S in `replaces` and some candidate is deletable by S. Rewrap calls it after readback.
- **Rust** `sync_folder_slots_prune` enforces the rule:
  - it re-lists and re-classifies;
  - it refuses unless the marker is ok and S is a present candidate, unnamed in any `replaces`, with no newer slot;
  - it deletes exactly the candidates deletable by S, by `delete_if_size` (`Absent` counts as done);
  - it never deletes foreign, newer, damaged or stray files.
- **No zero slots.** Rewrap makes `created` exceed the replaced slot's, and publish refuses otherwise. So every delete goes downward in one order that every PC computes from the same bytes. The greatest candidate ever written is deleted by nobody, and two prunes over a listing holding S and T delete at most one.
  - Without that rule: Y (created 100), X replaces Y (created 50), Z (created 75). keep=X deletes Y, keep=Y over {Y,Z} deletes Z, keep=Z deletes X: zero slots. This is the no-zero row.
- **Outcomes.** Concurrent changes: the newest wins on every PC; the older new slot unlocks until the newer arrives, then reads `wrong` and its PC asks again. Crash: A is named by B, so A's unlock deletes nothing and B's first deletes A.

**Rewrap.** Unlock O; on `newerPresent` stop with `newer`. Build with `replaces` = O.slotId, `created = max(now, O.created+1)` (O.created `u64::MAX`: static code); verify; `slot_publish`; read back, compare; `prune(keep=new)`.

**Publish** (Rust `slot_publish`). Re-lists; refuses with zero writes when the marker is not ok or any `.rtk` is newer, the slot is not a v1 candidate of the marker's folderId or its slotId is present, or `replaces` names a listed candidate T with `created <= T.created`.

**Envelopes (MC-14743).** `H = "RTSO"(4) | v u16=1 | kind u8 | 0 | chunkSize u32 | plainLen u64 | salt[16] | id32[32]` (68 B); `K_obj = HKDF-SHA256(K_enc, salt16, "RTS v1 obj"||H)`. Chunks are AES-256-GCM with empty AAD and an 11-byte big-endian index plus a last flag (`rtb_native.rs:187-191`); `n = max(1, ceil(plainLen/chunkSize))`.
- **Self-describing** (9 index, 10 root): `H || chunks`. The header kind must equal the file type, else damaged.
- **In-pack** (kinds 1-8): `salt16 || chunks`, `objLen = 16+plainLen+16n`. H is rebuilt from the authenticated entry plus the salt.
- Kind 0 is damaged; above 10 is newer. Chunks: the writer uses 1 MiB, the reader takes 64 B-16 MiB. Caps: index 16 MiB, root 4 MiB, `objLen <= 2^31`.

**Open order.**
- **Self-describing:** header class, exact length (shorter: `short`, S3), id32 against the name, decrypt, then the root or index checks.
- **In-pack:** the entry passed, slice = `objLen`, rebuild H, decrypt, recompute the oid.
- `Verified` only at `finish()`; `Sealer` fails `mismatch` at `finish()`; a `SystemRandom` error aborts.

**Pack `.rtp`.** Envelopes back to back from offset 0, with no header.

**Index `.rti`** (kind 9). 48 B header `v | 0 | packId[26] | 0[2] | packLen | count | 0`, then 64 B entries `oid[32] | offset | len | plainLen | chunkSize u32 | kind u8 | 0[3]`.
- Rules: count 1..2^20; sorted by offset; first offset 0; contiguous; the last ends at packLen; `len == objLen`; no duplicate oid.
- A failed append rolls back by `truncate`. If the truncate is refused, the temp is abandoned, every oid in it is returned, and writing continues in a new pack.

**Pair.** Complete: both present, index authenticates, packId equals the name, size equals packLen, rules hold. Lone `.rti` or size mismatch **absent**; lone `.rtp` **invisible**; auth or rule failure **damaged**.

**Init** (slot, then marker). `init_begin`: a marker answers its state; no marker plus any slot, pack, index, root or copy: `leftoverData`, no write (MC-14744); temps and strays do not block; else fresh folderId and slotId. The page builds the slot (`replaces` zero, `created` now) and verifies it. `init_commit(slot)` re-applies the begin rule, requires a v1 candidate with begin's folderId and slotId, `put_file`s it, `create_exclusive`s the marker with begin's folderId; on `exists` deletes its slot, answers `joinExisting` (MC-14740).

**`create_exclusive`.** Creates only if absent; a lost race answers `exists`, the existing file unchanged; without atomic no-replace a crash may leave a torn target (MC-14741); an auto-renaming sink deletes its renamed file and answers `exists`. `DesktopSink`: temp, `sync_all`, no-replace rename, else link, else `create_new`; never check-then-rename.

**Key holder.** Rust `SyncKeys` (`Zeroizing<Box<[u8;32]>>` x2), built only by `from_raw` (64 B, else a static code), wiped on drop and `clear()`; ring keys in boxed `MaybeUninit` (`rtb_native.rs:128-166`); no `Debug`, static codes. TS keys in a wipeable holder. Not claimed: IPC copies, ring stack temporaries (MC-698).

**Seam.** Format code takes `&S: SyncSink` or slices. Tests use a fault-injecting `MemSink`, `DesktopSink` on a temp dir, and `SinkOs`.

**Vectors (TS-opens-only).**
- **`rust` section** (built through `#[cfg(test)] Sealer::with_salt`, `build_marker_at`): envelopes (empty, 1 B, a chunk, chunk+1, 3 x 64 B), in-pack objects, a pack and index, a root and a marker. TS opens each.
- **`ts` section** (test-only `buildSlotWith({rng, now, replaces})`): keys, oids, ids, slots, and the prune set A; B, C replacing A, C after B; Y; X rewrapped from Y at `now` < Y.created; Z. Rust reproduces the keys, oids and ids, classifies the slots, and loads the prune set into `MemSink`.
- **Producer checks.** In an ordinary `cargo test` or vitest run, each producer regenerates its section and asserts byte equality with the committed file. The file is written only under `SYNC_VECTORS_WRITE=1`. Production has no seam argument.

**Stages.** S2a: ids, envelopes, pack, index, pair, root checks, `rust` vectors and producer check, TS opener, VECPATH. S2b: marker, `create_exclusive`, slots, unlock, rewrap, publish, prune, init, holder, commands, `syncKeys.ts`, `syncNative.ts`, `ts` vectors and producer check. One PR and opus-reviewer Gate 2 each.

## Expected files

- **New Rust** (`src-tauri/src/sync_folder/`): `ids.rs`, `envelope.rs`, `pack.rs`, `slots.rs`, `keys.rs`, `test_mem_sink.rs`, `tests_envelope.rs`, `tests_pack.rs`, `tests_vectors.rs`, `tests_slots.rs`, `tests_keys.rs`.
- **Changed:** `sync_folder/mod.rs`, `sink.rs`, `sink_desktop.rs`, `tests_sink.rs`, `src-tauri/src/lib.rs`, `.github/workflows/rust-check.yml`, `util/buildPipelineWorkflows.test.ts`.
- **New TS** (`src/ts/drive/sync/`): `objectIds.ts`, `syncKeys.ts`, `syncNative.ts`, `tests/envelopeOpen.ts`, `tests/syncVectors.json`, `tests/syncVectors.test.ts`, `tests/syncKeys.test.ts`.
- **Unchanged:** `rtb/sealed/*`, `Cargo.toml`/`Cargo.lock`, capabilities.

## Invariants and compatibility

- I2, I5, I6 (S2 part); I12: unlock, rewrap, publish, prune write nothing beside a newer marker or slot; I22: never zero slots; I9 `.bin`/`.rtb` untouched; fork-only folder (MC-774); `.sync-folder.json` shape untouched.
- **Freeze** at S7 merge (MC-011, MC-350). Until then S3-S6 may amend layouts by regenerating vectors under the opt-in, with a handoff line.
- **MC-14743:** the host sees pack, index, slot and root sizes and counts, the marker, Argon2 parameters and times; it sees no per-object kind, size or id.
- **MC-14747:** every slot deleter, S6's included, deletes only downward in the order.

## Acceptance scenarios

- A7, A11 (S2):
  - a wrong password writes nothing;
  - after a password change that crashed before prune, the new password's first unlock removes the old slot;
  - after concurrent changes, exactly the newest slot survives on every PC, and the folder never holds zero slots.
- Every unlock state has one result and a G2 row. No marker plus sync data stops with no write.
- A13 (S2): a `v:2` marker, a v2 slot or envelope, or `rts:2` reads newer, and nothing is written beside them.
- TS opens every Rust envelope. Both languages agree on keys, oids, ids and slots. Each producer's section is byte-equal to the committed file.

## Required tests

Every row is a **compatibility guard (new)**: there is no shipped defect, and a missing module is not red. Red evidence is the paired mutant. Fixtures come from the real S2 writers (MC-329) unless a seam is named.

| id | scenario | class | pre-fix / red | fixture |
|---|---|---|---|---|
| S2-VEC | **Producer:** Rust regenerates `rust`, TS regenerates `ts`, each byte-equal to the committed file; no write without the opt-in. **Consumer:** TS opens every `rust` envelope, pack and index; Rust reproduces `ts` keys, oids and ids and classifies `ts` slots | guard | none / M-ab, M-ac, M-d, M-x | generators, seams |
| S2-VECPATH | both path lists hold the vectors file | guard | M35 | workflow YAML |
| S2-CAPS | same class in both languages: envelope v0/v2, kind 0/11, entry kind 9, header kind ≠ file type, chunk 63/64/16Mi/16Mi+1, reserved, cap+1; slot magic, v0/v2, 219/221 B, p/m/t edges, bad `replaces` | guard | none / M-k | negative vectors |
| S2-UNLOCK | (a) only a 300 B v2 slot: `newer`, 0 KDF, 10 B read; (b) v2 password beside v1: `newer`; (c) v1 opens beside v2: `ok`+`newerPresent`, no prune; (d) none or foreign only: `slotsArriving`; (e) bad magic, 219 B or name ≠ slotId only: `slotsDamaged`, 0 KDF; (f) K_commit wrong: `slotsDamaged`; (g) wrong: `wrong{damagedPresent:false}`; (h) wrong beside a 219 B slot: `wrong{damagedPresent:true}`; (i) read NotFound: skipped | guard | none / M-q, M-r, M-s, M-t, M-af | fake native, real slot bytes; counting `Kdf`; `MemSink` |
| S2-WRONG | (TS) wrong password: no init, publish or prune. (Rust) `init_commit` over a marker or leftovers: zero writes | guard | none / M18 | fake native; `MemSink` |
| S2-TAMPER | refused: each header byte; root chunkSize 1→2 MiB (under 1 MiB); entry chunkSize 1→2 MiB on 50 B, resealed; chunks swapped; truncation by 1 B and at a boundary; last=0; entry oid(X) over Y; offsets swapped, resealed; slot keyCommit altered | guard | none / M4, M5, M-d, M-e | real output; `with_salt`, last-flag hook |
| S2-IDS | a root or index under another valid name fails; a slot under another name is refused before KDF | guard | none / M49, M-j, M-o | real output |
| S2-PAIR | lone `.rti` absent; lone `.rtp` invisible; `.rtp` ±1 B absent; len ≠ `objLen`, gap, overlap, first offset ≠ 0: damaged. A refused truncate: the temp is abandoned; that object **and an earlier one** are returned and placed in a new pack | guard | none / M41, M-i, M-w | real pack; `MemSink` faults |
| S2-SLOT | rows below | guard | none / M6, M-m, M-n, M-p, M-v, M-z, M-aa, M-ad, M-ae, M-ag, M-ah | fault fake native; `MemSink`; `ts` prune set |
| S2-SLOTCAP | 9 slots, wrong: 8 KDF calls, newest first; over-cap and foreign never reach the KDF; right password only on the oldest: `wrong`+`extraSlots`; 257 slots: `slotsDamaged` | guard | none / M46, M-a, M-b, M-c | counting `Kdf` |
| S2-MARKER | absent, ok, newer, damaged, copy; reordered: ok; 5th key or wrong type: damaged. Slot before marker; `exists` deletes own slot, `joinExisting`; no marker plus each leftover kind: `leftoverData` at begin and at commit, zero writes; temps alone allow init; commit slot with another folderId or slotId: refused; `create_exclusive` with fallbacks off and the target appearing mid-call: `exists`, original unchanged | guard | none / M-f, M-h, M-u, M-y | `MemSink`; `SinkOs` |
| S2-WIPE | holder zero after `clear`, replace, drop; `from_raw` 63/65 B: static code; TS keys zero after every unlock result and a throwing KDF | guard | none / M-l | probe; spy |
| S2-WIN | `create_exclusive` on NTFS **[win-local]**, recorded at Gate 2 | guard | - | temp dir |

S2-SLOT rows:
- **(TS) Rewrap:** publish, readback or verify failure: no prune; success: prune after readback; after `ok{newerPresent}`: `newer`, no build, publish or prune; `now` < O.created: new `created` = O.created+1.
- **(TS) Crash and order:** after a crash the new password prunes, the old does not call; B beside a later C: no call.
- **(Rust) Race.** Two `MemSink`s holding {A,B,C} (B, C replace A; C after B): prune(keep=B) on one, prune(keep=C) on the other; merged deletes leave exactly C; the same sequentially on one sink; a `created` tie goes by slotId.
- **(Rust) No-zero.** keep=X over {X,Y,Z}, keep=Y over {Y,Z}, keep=Z over {X,Y,Z}: the merged result leaves X.
- **(Rust) Skew.** A seam-built B replacing A with B.created < A.created: keep=B deletes A.
- **(Rust) Refusals.** Prune refused when keep is absent, not a candidate, named in `replaces`, or a newer slot or marker is present; never deletes foreign, newer, damaged or stray files.
- **(Rust) Publish.** Zero writes when a v2 slot is listed, the marker is v2 or absent, or `replaces` names a listed T with `created <= T.created`.

## Mutants to kill

| # | One rule broken | Must fail |
|---|---|---|
| M4 / M5 / M-e | H omitted from `K_obj` / oid not recomputed / K_commit compare skipped | S2-TAMPER (chunkSize rows / oid(X)/Y / keyCommit) |
| M6 | old slot pruned before readback | S2-SLOT |
| M18 | wrong password reaches init, publish or prune | S2-WRONG |
| M35 | vectors path removed | S2-VECPATH |
| M41 | pair without exact size | S2-PAIR |
| M46, M49 | all candidates tried / root id not bound to snapId | S2-SLOTCAP / S2-IDS |
| M-a / M-b / M-c | foreign tried / oldest first / caps after KDF | S2-SLOTCAP only |
| M-d | last flag always 0 in the writer | S2-TAMPER, S2-VEC producer |
| M-i / M-w | gap accepted / appends continue after a refused truncate | S2-PAIR |
| M-j / M-o | index id not bound to packId / slot name ≠ slotId accepted | S2-IDS |
| M-k / M-l | Rust reads reserved ≠ 0 as damaged / holder not wiped | S2-CAPS / S2-WIPE |
| M-q / M-r / M-s / M-t | v2 of other length damaged / empty set `wrong` / commit mismatch `wrong` / `wrong` before `newer` | S2-UNLOCK (a)/(d)/(f)/(b) |
| M-x | a domain byte omitted | S2-VEC |
| M-f / M-h / M-u / M-y | marker first or own slot kept / check-then-rename / leftovers ignored at begin or commit / 5th key accepted | S2-MARKER |
| M-m | TS prunes when S is named or nothing is deletable | S2-SLOT crash and order |
| M-n / M-p | Rust ignores the `replaces` refusal / deletes foreign, newer or damaged | S2-SLOT refusals |
| M-v (restated) | Rust prune deletes only its `replaces` target | S2-SLOT race (keep=C must delete B) |
| **M-z** | Rust prune drops the order check (deletes every other candidate) | S2-SLOT race (B and C both go), no-zero |
| **M-aa** | Rust prune drops the `replaces` clause | S2-SLOT skew |
| **M-ab** | `chunk_nonce` index little-endian, writer and reader | S2-VEC Rust producer only |
| **M-ac** | TS slot layout moves one field, builder and parser | S2-VEC TS producer only |
| **M-ad** | `slot_publish` ignores a newer slot or marker | S2-SLOT publish |
| **M-ae** | TS rewrap ignores `newerPresent` | S2-SLOT rewrap |
| **M-af** | `damagedPresent` never set | S2-UNLOCK (h) |
| **M-ag** | rewrap writes `created = now` | S2-SLOT rewrap `now` < O.created |
| **M-ah** | publish accepts `created <= replaced.created` | S2-SLOT publish |

M-g moves to S3 with S2-BIND.

## Risks and trade-offs

- **Critical contracts:** persisted format and security; one mutant row per failure mode, plus `create_exclusive`.
- **MC-14747:** "last to finish" is "newest by (`created`, slotId)": a fast clock wins a race it finished first (accepted by the ruling); a future-dated slot moves the next change only 1 ms past it.
- MC-14743: S4 keeps entries beside envelopes. MC-14744: a slot-then-crash retry stops at `leftoverData` (accepted). Up to 8 Argon2id runs per refusal.
- **MC-14745 limitation:** FK is kept, so a password change revokes no PC that unlocked and no leaked FK.
- **Size (INFERRED):** Rust about 1,260 production and 930 test lines; TS about 400 and 490.

## Obligations (into the S2 stage handoff)

- **S3 binding (F3).** One `rmw` (`record.rs:268-286`) decide over `RecordState` returning `bound`, `newlyBound` or `folderChanged`, writing only `newlyBound`, refusing on a changed `at`; raced through `test_hook`; S2-BIND, M-g; keys install after it.
- **S3:** `from_raw` session, reload wipe, `short` as arriving, 2-4 GiB objects, `sync-base` on forget, re-seal oids an abandoned pack returns. **S4:** entries beside envelopes; S4a root/index newer-vs-damaged. **S6:** slot cleanup only downward in the order.
- **S7:** format re-read; MC-14746 copy, the G-t2 shape-damage card leading with the wait advice; `damagedPresent` hint "a new key file may still be arriving"; marker card not called a key file; MC-14745 fact.
- **DESIGN amendments:** 2.1 no pack header, header-less objects, pair text, "sorted by offset"; 3 domain bytes, envelope forms, header kind = file type, prune order, monotonic `created`; 7 slot first, `joinExisting`, `leftoverData`; 9 rows S2/S3 (install, crossing, binding in S3); S2-VEC: "TS opens every Rust envelope, pack and index; Rust reproduces TS keys, oids and ids and classifies TS slots; each producer's section is byte-checked"; G2 G-t1, G-t2.

## Premises

- **REOPENED (r3):** `sink.rs:48` (`NotFound`), `:293-304` (`Listing`), `:442-446` (`Deleted::Absent`), `:454-468` (`list`, `truncate`, `read_range`, `delete_if_size`), `:483` (`put_file`); `rtb_native.rs:187-191` (`chunk_nonce` big-endian; M-ab's target); DESIGN.md `:130` (G-a), `:510` (I12), `:520` (I22), `:578` (S2-VEC); `Agents/mc/s2sync.md` MC-14740..14747.
- **REOPENED in r2, unchanged:** `record.rs:94-337`, `S1_HANDOFF.md:62-71`, DESIGN `:122-148,236-301,575-693`.
- **INHERITED FROM SIZING / r1 (checked in Gate 1 r1/r2):** ring 0.17.14, zeroize 1.9.2, sha2 0.11.3, npm crypto, `rtb/sealed`, wipe pattern, raw body, `rust-check.yml`, capabilities.

## Open items

- **No product question open.** MC-14747 rules N1. Monotonic `created` is the mechanism behind its "never zero slots" claim under clock skew, not a new product choice; Gate 1 to confirm. If Gate 1 reads it as product, the session asks and records a `Kind: product ruling`.
- **Orchestrator:** Gate 1 round 3 on N1-N3, monotonic `created`, and the M-z, M-aa..M-ah pairings.

Artifacts: this file plus scratch `shrink*.ps1` (text edits of this file) in the same folder. No repository writes, no code run, no probes, no secrets read.

## Gate 1 record

- Round 1 [REJECT] F1-F4 (`S2-gate1-r1.md`); advisor challenge C1-C10 (`S2-advisor-r1.md`, run as an opus-reviewer advisor brief, routed by the controller); rulings MC-14743..14746.
- Round 2 [REJECT]: F1-F4 closed, N1-N3 new (`S2-gate1-r2.md`); ruling MC-14747.
- Round 3 [EDITORIAL]: N1-N3 closed, F1-F4 still closed, no SUBSTANTIVE finding (`S2-gate1-r3.md`). Items E1-E8 are implementation obligations, and Gate 2 checks them: E1 (the M-n fixture must not be masked by the "named in `replaces`" refusal), E2 (producer checks compare decoded values, not committed-file bytes, so CRLF checkouts pass), E3 (the M-ah publish row asserts equality), E4 (the Outcomes sentence on when the older new slot stops working), E5 (`wrong` carries `extraSlots`), E6 ("never zero slots" cites MC-14747, not I22), E7 (`Deleted::SizeChanged` during prune counts as not deleted and is reported), E8 ("newer" in the Prune section means order, not format version; name them apart).
