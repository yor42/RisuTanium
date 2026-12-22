DONE (S3b part 3, push.rs)

## Summary
push.rs state machine and the part-3 commands are in, registered in lib.rs. `cargo test --lib --locked sync_folder` from src-tauri: 239 passed, 0 failed (29 new in tests_push.rs). `cargo check --locked`: only the two pre-existing warnings (saf_tree/key.rs unused imports, sweep_write_temps). No git writes. All touched files keep CRLF (zero bare LF).

## Files
- NEW sync_folder/push.rs: Phase/Cmd/next_phase (all states; Prepare, Publish, Verify, Advance, RepairBegin, RepairEnd arms answer `order`; Failed answers only Begin; Put allowed in Repair), PendingLog trait + BaseLog (durable whole-record write, in-memory record changes only on success; carries prior pending.packs via BaseFile::begin_push), PushMachine<S> (put_objects, obj_open/write/close, hash_assets, put_assets, finish_open/flush_pack for part 4), OpenPack, wire parse/encode, run_* fns, 7 Tauri commands: sync_folder_push_begin, put_objects, obj_open, obj_write, obj_close, hash_assets, put_assets (desktop gate, token header, one lease per call, revoke checked per object and per read chunk).
- NEW sync_folder/tests_push.rs.
- pack.rs (amendment per coordinator, no unsafe): `PackWriter<'s, S, H: Deref<Target=S> = &'s S>`; `new(&S)` unchanged for borrowed sinks, new `with_handle(H)` (push uses Arc<S>); `put_file(&*self.sink,..)`. Pack/index bytes untouched; all S2/S3a pack tests and vectors unchanged and green.
- session.rs: sink is `Arc<DesktopSink>`, `push: PushMachine` field, `PushParts`/`push_parts()`, `sink_handle()`. view.rs: `now_ms`, `token_of` pub(crate). mod.rs: mod push, mod tests_push, doc line. lib.rs: 7 commands.
- base.rs, tests_base.rs, tests_session.rs: unchanged (base.rs only mutated and restored).

## Design points
- Wire: put_objects and obj_* reply = `status u8 | oid[32]` per entry. Statuses: 0 ok, 1 mismatch (leaf and kinds 3,4,5: page rebuilds/re-hashes), 2 internal (tree kinds 2,6,7 or unusable frame), 3 too-large, 4 unreadable, 5 changed, 6 returned (object of an abandoned pack, send again; failed one included). hash_assets reply `status|oid|size u64le`. Asset request: `mode u8 (0 literal, 1 hash-named) | oid[32] | keyLen u32le | key`; hash-named is never read in hash_assets; put reading other content = `unreadable`. obj_open body `kind|oid|plainLen u64le`; empty reply = open, otherwise the object's whole result.
- Literal asset re-seal: seal; on mismatch one hash pass and one more seal under the new oid (reply carries the oid sealed); second mismatch `changed`. Unsafe key (addressable_violation / guarded_asset_path) = `unreadable` per item, file system untouched.
- Pack fit = policy::plan over [open aggregate, new item] plus MAX_ENTRIES; classes arrive leaf, side, asset, tree (lower after higher = `order`). Sink write or add_pack failure => Failed (sticky) and `io`.
- put/hash assets use `app.path().app_data_dir()`, the same base asset_batch uses.

## Tests and mutants (each red under the mutant, green restored)
- S3-ORDER pack part: add_pack before pair finished -> s3_order row FAILED; begin skipped -> 6 rows FAILED. (M52 itself, swapping .rtp/.rti inside pack.rs finish, remains S2's tests_pack row; push level checks via sink log and add_pack seeing both files.)
- S3-HASH (M36): mismatch answered ok -> streamed-mismatch row FAILED (leaf, hash-named asset rows also cover).
- S3-RESUME (M-s3c2): begin_push not carrying packs -> tests_push::s3_resume and tests_base::s3_resume FAILED.
- S3-HASHALL Rust re-seal (M64): re-seal disabled -> hashall and reseal1 rows FAILED.
- S3-RESEAL1 (M-s3y): repeated re-seal -> reseal1 FAILED (opens 5 vs 3). My first written mutant was equivalent and survived; replaced by a real one.
- Unsafe asset paths: guard bypassed -> asset_reads_refuse_unsafe_paths FAILED.
- Policy at push level (M-s3w style): over-target joins -> an_over_target... FAILED. Rank order: rank never advances -> classes_arrive... FAILED.

## Deviations / remaining
- Prepare/publish/verify/advance/repair commands and S3-TABLEKEEP, S3-VERIFYALL, S3-VFKEEP etc. are part 4 (arms stubbed `order`, asserted).
- Streamed kinds 3/4/5 via obj_* answer `mismatch` and the page re-reads; only put_assets re-seals in Rust.
- An abandoned pack is never named in pending (never published).
- No flush command in this part; `flush_pack`/`run_flush_pack` exist for part 4's prepare and tests.
- Not run: pnpm check / vitest (Rust-only brief).
