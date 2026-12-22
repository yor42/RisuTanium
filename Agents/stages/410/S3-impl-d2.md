STATUS: DONE (S3b part 2: view, read_objects, need). Not committed.

## Summary
view.rs adds the fresh listing, per-pack classification, in-memory index cache, roots as plaintext/damaged/newer, `seen`/`bad`, `read_objects`, `need` and three commands registered in lib.rs. `cargo test --lib --locked sync_folder::` from src-tauri: 201 passed, 0 failed. `cargo check --lib --locked`: no new warnings (existing saf_tree/app_fs warnings only).

## Files
- sync_folder/view.rs (new): build_view, ViewCache, BadSet, SeenMap, RunView, need, read_objects(_within), encode_reads, run_view/run_read_objects/run_need, commands sync_folder_view (token arg), sync_folder_read_objects and sync_folder_need (raw body, `x-risu-token` header).
- sync_folder/tests_view.rs (new, 21 tests).
- session.rs: SessionCode::BadRequest ("bad-request", ALL 18); Session.run_view, obj_keys(), parts(), load_view_state(), persist_view_state(), pending_packs(); SessionState.cache (process-wide ViewCache); Lease::revoked_flag(), Lease::cache().
- mod.rs: `view`, `tests_view`. lib.rs: three commands. tests_session.rs: Rig and helpers made pub(super) for reuse. base.rs: no change.
- Line endings: CRLF kept in edited files; new files converted to CRLF.

## Wire formats (for the TS half)
- view -> JSON camelCase: roots[{snapId,state ok|damaged|newer,row,size,plain(base64, ok only),sightings}], damagedIndexes/newerIndexes[{pack,row,sightings}], shortIndexes[], completePacks, objects, blocked, newer.
- read_objects: body = oids 32 bytes each (<=65536); reply frames `status u8 | oid[32] | kind u8 | plainLen u64le | plaintext`; status 0 ok, 1 missing, 2 damaged, 3 deferred (reply cap 64 MiB plaintext, re-ask), 4 too-large (>64 MiB, not read).
- need: body = items `oid[32] | inR u8 (0/1)`; reply 1 byte per item, 1 = upload.
- Record shapes: bad = {"<packId>": ["<oid text>"]}; seen = {"rts:<snapId>"|"rti:<packId>": {firstSeen, sightings}}. Sightings count once per session (first view); later views in the same session add none.
- Errors: bare codes; bad body -> bad-request; need/read before view -> order; revoked -> session-gone (keys wiped at the boundary).

## Rows covered (Rust halves)
S3-CACHE (M70), S3-SIZE view level (M41), S3-SHORT (M-s3r), S3-DEDUPE-R (M27, M66), plus locations, roots ok/damaged/newer/renamed/cut, newer index, seen lifecycle, bad-last read order, deferral/too-large, revoke at object boundary, record persistence (bad/seen at close, newer view writes nothing).

## Mutants (scratch edit, tests_view run, restored; view.rs verified byte-identical to original afterwards)
- M70 (remove cache retain) -> s3_cache_an_index_is_read_once_and_dropped_when_either_file_leaves_or_changes FAILED
- M27 (in_r ignored) -> s3_dedupe_r_present_only_in_r_or_in_own_pending_packs_at_a_location_not_in_bad FAILED
- M66 (bad ignored in need) -> same test FAILED
- M-s3r (Short -> damaged) -> s3_short_an_index_still_arriving_... FAILED
- need without exact-size check -> s3_dedupe_r_... FAILED
- bad locations read first -> a_damaged_location_is_recorded_in_bad_and_the_next_read_tries_it_last FAILED
- revoke ignored in read_objects -> read_objects_stops_at_the_boundary_after_a_revoke FAILED
- newer view still persists (session.rs) -> a_newer_view_leaves_the_base_record_alone FAILED
Red-before-green order: tests were written with the code (no pre-fix base exists, rows are new guards); each mutant shown red against the finished tests.
Not mutated: M41 at the classify_pair level (the size check lives in pack.rs, outside this grant); S3-SIZE passes against the current pack.rs. M-s3j/M-s3e and other part-1 mutants not re-run.

## Deviations / assumptions
1. "Newest pack sighting first" has no clock in `Listing`: locations are in pack-id order, `bad` locations last (accepted by coordinator).
2. A newer view skips the seen/bad write; a stop decided in TS (too-new local unit, base-damaged is already safe: record not Ok) cannot be seen by Rust, so after a TS-only newer stop a close may still flush dirty seen/bad. TS should not call read_objects after deciding to stop, or accept this (accepted limitation 2).
3. Id26 has no Hash (sink.rs not in grant): BTreeMap/BTreeSet used.
4. The index cache is process-wide in SessionState (not per Session) so it survives runs; keyed per folder (cleared when the folder id changes).
5. A missing base record is created in memory (fresh v1) only when bad/seen are non-empty; it is written at session close.
6. A root file shorter than its header or of the wrong length is `damaged` (row "header"/"length"), a root over the cap header is `newer` ("cap").

## Remaining (not in this part)
push/verify/adoption/repair commands and state machine, put_objects, hash_assets, push_prepare etc.; TS halves; S3-CRASH and the rest of the S3b rows; D4.9 re-list closure check.

## Amendment requests
None.
