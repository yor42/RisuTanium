STATUS: DONE (TS first half of S3b plus the Rust base_read command). Nothing committed.

## Summary
- All named TS files written; vitest src/ts/drive/sync: 15 files, 203 tests pass. `pnpm check` (NODE_OPTIONS 8 GB): 0 errors, 9 warnings (all pre-existing).
- Rust addition (coordinator-approved): `sync_folder_base_read` in push.rs (`run_base_read`, `BASE_READ_OK/MISSING/DAMAGED`, command), registered in lib.rs. Tests in tests_push.rs (3 tests). Red first: compile failure (`run_base_read` not found), then green. `cargo test --lib --locked sync_folder`: 278 passed.
  Wire: `status u8 | summaryLen u32le | summary JSON | table bytes`; summary = {v, folderId, base, pending, verifyFailed, table: none|ok|missing|damaged}; missing/damaged record -> status 1/2 with no summary; v>1 -> `newer`, read failure -> `io`; read-only (record byte-identical test).

## Files
TS: syncNative.ts (SyncNativeError, SyncSessionNative, tauriSyncSessionNative, wire codecs; slot wrappers untouched), syncSession.ts (withSyncSession, serialNative), syncView.ts (readView), baseRecord.ts (readBase, tableUsable), syncKeys.ts (L4 try/catch fk wipe in initFolder; L3 unlock order was already newer-before-commitFail, now pinned by tests), busyActions.ts (BusyKind 'sync').
Tests: syncKeys.test.ts (S3-T2, S3-R2, S3-FKWIPE appended), syncSession.test.ts (S3-KEYS, S3-SESSION TS halves), syncView.test.ts (+ wire codec tests), baseRecord.test.ts, tests/syncNativeFake.ts (whole command set, crash points `before:<cmd>`/`after:<cmd>`, overlap detector, key copies and refs, in-memory record/tables/folder).
Rust: push.rs, tests_push.rs, lib.rs.

## Mutants (all killed, restored byte-identical)
- M-s3c (skip fk wipe on throw; equals base behaviour for S3-FKWIPE): 2 FKWIPE tests fail. S3-FKWIPE is red on that code, green after.
- M-s3b (commitFail before newerPresent): S3-T2 fails.
- M-s3h (named refusal only if replacer orders above): S3-R2 fails.
- M-s3t (K_enc not wiped after open): S3-KEYS success test fails.
- M-s3j (TS half: no serialization of session calls): S3-SESSION overlap test fails. The Rust half (slot mutex) is not mine.

## P20
No exhaustive map or label keyed on BusyKind exists (filePicker.ts has a Record<PickKind, BusyKind>, not exhaustive over BusyKind; backupWorkGuard.test.ts has a plain list). No en.ts key added.

## Deviations / assumptions
1. SyncNative (slot interface) left unchanged; the new commands are a separate `SyncSessionNative`; the fake implements both. Session methods take the token explicitly.
2. sessionOpen takes (kId, kEnc, folderId) so the page can wipe both arrays itself; the Tauri wrapper concatenates into a temp body and zeroes it.
3. Closure walk: Rust `read_objects` takes only oids, so the page cannot know a child's kind. syncView descends only into the manifest positions that name parent units (shards[], fixed.moduleIndex, fixed.moduleBuckets[], fixed.pluginStorage.refs[], fixed.workspaces[], fixed.utilityConversations[]); every other ref is a leaf and never read. A leaf read by mistake answers kind 1 and is harmless; a parent mistaken for a leaf would only make R smaller (extra upload, never a missing one). This list is derived from REFS_TABLE by hand: a new parent row in the manifest needs an entry (comment says so). Reviewer should check it.
4. Not covered by a TS test: the Tauri invoke wrappers themselves (no invoke mock); the codecs are tested against hand-built Rust layouts.
5. New files were converted to CRLF to match the directory; edited files kept their CRLF.
6. No `any`; `unknown` only for the base_read summary (narrowed in baseRecord.ts) and in serialNative's generic wrapper (cast through unknown once).
