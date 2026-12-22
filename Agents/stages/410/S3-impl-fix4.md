DONE (no commit)

# Summary
G2C-1 is fixed by explicit answer identity. No inference from order or oid equality is left in `Sealer.assets`.

- `cargo test --lib --locked sync_folder`: 289 passed.
- vitest `src/ts/drive/sync`: 18 files, 281 passed.
- `pnpm check`: 0 errors, 9 pre-existing warnings.
- `lib.rs` unchanged: the command signatures did not change.
- Line endings stay CRLF in all edited files.

# Mechanism
- Rust `put_assets` now returns `Vec<AssetPut { owner: u32, result }>`. `HELD_OWNER = u32::MAX` marks an object an abandoned pack hands back.
- Each request's answer group ends with its own answer (owner = request ordinal). Earlier answers in the group are held priors.
- Wire: `put_assets` replies `owner u32le | status u8 | oid[32]`, built by `encode_asset_puts`. `put_objects` and the streamed puts keep `status | oid`: a memory frame's oid fixes its content, so oid identity is exact there. Pack, index and envelope bytes are unchanged.
- TS: `decodeAssetPuts`, `AssetPutResult`, `HELD_OWNER` in syncNative.ts. `Sealer.assets` settles a request only from the answer naming its ordinal. These cases throw `internal`:
  - an owner out of range;
  - a repeated owner;
  - a request with no answer;
  - an owner-less answer that is not RETURNED.
- `sealed` is now a list per oid (`remember` and `takeSealed`). Releasing an oid re-queues every item sealed under it. Two keys can share an oid when a literal asset re-hashes to the bytes of another.

# Files and ranges
- src-tauri/src/sync_folder/push.rs: `AssetPut`, `HELD_OWNER`, `put_assets`, `encode_asset_puts`, `run_put_assets`.
- src-tauri/src/sync_folder/tests_push.rs:
  - Harness `put_assets` and `put_assets_owned`.
  - The unsafe-path test and the session wire test, adjusted for the new reply shape.
  - New tests `s3_owner_an_abandoned_pack_answers_its_held_objects_unowned_and_the_request_itself_last` and `s3_owner_every_request_of_a_call_is_named_by_exactly_one_answer`.
- src/ts/drive/sync/syncNative.ts and src/ts/drive/sync/syncPush.ts: the changes described under Mechanism.
- src/ts/drive/sync/tests/syncNativeFake.ts: `owned()` and `held()` helpers; `putAssets` tags owners.
- src/ts/drive/sync/tests/syncPushRows.test.ts:
  - the back-to-back test now uses owners;
  - new G2C-1 test;
  - new shared-oid test;
  - 4 internal-shape tests.
- syncPush.test.ts needed no change.

# Mutants (scratch edits in the repository files, restored; syncPush.ts and push.rs hashes equal the saved good copies)
- Oid-equality matching, the old rule ("RETURNED with a sealed oid is a held prior"): KILLED by the G2C-1 test.
  - Failure shape: the request is left unanswered, so the push stops `internal`. The reproduced silent wrong oid is replaced by a loud stop.
- Position matching (`batch[results.indexOf(result)]`): KILLED by the back-to-back test and the shared-oid test.
- Rust owner on the first answer of a group instead of the last: KILLED by the Rust owner test.
- `takeSealed` releasing only the last entry of an oid: SURVIVED, and is equivalent. Same oid means same bytes, so resending one object restores the pack content.
  - The list-per-oid change is harmless and explicit but not required for correctness. The shared-oid test is a guard, not a reproducer.

# Not addressed
- Editorial E-1 to E-6 (not in the brief).
- Not verified here: that the G2C-1 test fails on the pre-fix code. It passes on the new code, and the oid-equality mutant reproduces the old rule's failure.
- Memory (`put_objects`) answers still match by oid, by design.
