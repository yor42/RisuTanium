STATUS: DONE (scope of part d1; command-level arms named under "Not covered" belong to the files this part does not own)

# S4a-1 part d1: record, stage and push gate (Rust)

Branch claude/sync4a, base ab25a6f20, uncommitted. Linux host. Nothing staged or committed. session.rs kept its line endings (CRLF; the edit asserted every newline was CRLF before and after, the diff is 24+/2-).

## Files (git diff --numstat; new files wc -l)

| file | added | removed |
|---|---|---|
| src-tauri/src/sync_folder/base.rs | 262 | 16 |
| src-tauri/src/sync_folder/push.rs | 21 | 8 |
| src-tauri/src/sync_folder/session.rs | 24 | 2 |
| src-tauri/src/sync_folder/sink_desktop.rs | 2 | 2 |
| src-tauri/src/sync_folder/mod.rs | 5 | 0 |
| src-tauri/src/sync_folder/tests_base.rs | 308 | 2 |
| src-tauri/src/sync_folder/tests_push.rs | 228 | 1 |
| src-tauri/src/sync_folder/tests_session.rs | 1 | 1 |
| src-tauri/src/sync_folder/stage.rs (new) | 312 | - |
| src-tauri/src/sync_folder/tests_stage.rs (new) | 422 | - |

Production about 630 lines, tests about 960.

## What was built

- base.rs: typed pull members on `Pending` (`target`, `pre`, `replacing`, `committing`, `landed`, `sideStarted`; sub-objects `deny_unknown_fields`), `RefKind`, `PullTarget`, `PullPre`, `OmittedRef`, `Replacing`, caps `PULL_LIST_CAP` (2^20) and `REF_CAP` (1,024). `Pending::valid` (used by `valid_for`, now `pub(crate)`): a pull pending refuses unknown members, a push pending refuses pull members. `BaseFile::pull_refusal`, `begin_pull` (N1 order: pull pending, push with choice, live push root; hands a push's packs on when its root is absent or verify-failed; returns the packs count), `add_replacing` (N4: new / identical no-op / different `Conflict` / no pull `order` / cap `io`), `drop_pull` (N5: `order` when committing or no pull pending), `pull_snap`. `BaseErr::Conflict`, `PullRefusal`. `BaseStore::dir()`. E-4: module doc now states the real decode order.
- stage.rs: layout (`RTSS` v1 header, 32 bytes, envelope verbatim), `stage_object` (streamed per chunk, every chunk opened, `OidHasher` over plaintext, temp, `sync_file`, remove existing final, rename with retry, `sync_dir`), `stage_read_chunk` (missing / damaged / io; records nothing in `bad`), `cleanup_stages` (N9: only over a missing or parsed v1 record; keeps the named pull's directory; counts directories) and `remove_stage`.
- session.rs: `SessionCode::PullPending` (wire `pull-pending`, ALL = 19), `From<PullRefusal>`, `BaseErr::Conflict` -> `internal`, a test-only `writes_stopped()`.
- push.rs: N2 refusal in `preconditions` right after `stop_newer` and before the `choice` return; `run_recover` calls `cleanup_stages` after `cleanup_own_temps`, `RecoverReply.stagesRemoved`; the classification filter and `pending_packs` stay push-only; `KEY_CAP` and `asset_path` `pub(crate)`; E-4 doc space and trailing newline.
- sink_desktop.rs: `free_bytes_of` `pub(crate)` (both cfg arms). mod.rs: `stage`, `tests_stage`.

## Red evidence

Tests were written first. Command: `cd src-tauri && cargo test --lib --locked sync_folder` (output kept in /tmp/claude-1000/scratch-d1/red1.txt, outside the repo):

    error[E0583]: file not found for module `stage`
    error[E0432]: unresolved imports `super::base::OmittedRef`, `super::base::PullPre`, `super::base::PullRefusal`, ...
    error[E0599]: no variant, associated function, or constant named `PullPending` found for enum `SessionCode`   (x9)
    error[E0599]: no method named `begin_pull` / `add_replacing` / `drop_pull` found for struct `BaseFile`
    error[E0609]: no field `stages_removed` on type `RecoverReply`
    error: could not compile `risuai` (lib test) due to 60 previous errors

That is a compile failure showing the behaviour is absent, not a behavioural red. The behavioural red for S4a-CLOBBER is MA1a (removing the refusal restores ab25a6f20's behaviour: both arms 1 and 2 begin over the pull pending): killed by two tests, below. DESIGNED, NOT DEMONSTRATED is unchanged for the plan's literal "pre-fix run on ab25a6f20", which I did not run.

## Green

- `cargo test --lib --locked sync_folder`: 318 passed, 0 failed (S3 baseline 290 plus 28 new; includes tests_vectors, so the S2/S3 vector sections are unchanged, and every S3 suite). Output /tmp/claude-1000/scratch-d1/green2.txt.
- `cargo check --lib --locked`: no warning from sync_folder (existing warnings elsewhere untouched).
- No TS file touched, so no vitest or `pnpm check` run.

## Mutants (scratch copies applied to the working files and restored; script /tmp/claude-1000/scratch-d1/mutants.py, output mutants1.txt)

All 27 variants run were KILLED:

- MA1a, MA1b (after the choice return; after precondition 2), MA1c, and a "refusal only with choice" variant: S4a-CLOBBER tests `s4a_clobber_push_begin_never_replaces_...`, `s4a_clobber_preconditions_answer_...`, and for MA1c `s4a_clobber_a_newer_view_stops_newer_first_...`.
- MA2, MA49 (packs dropped; verify-failed packs dropped): `s4a_packs_...`.
- MA23, MA43, MA76 (begin over pull pending / live push / choice push): `s4a_pending_begin_pull_refuses_...`.
- MA66a/b/c (duplicate, replace, no pull pending check): `s4a_pending_add_replacing_...`.
- MA79: `s4a_stageclean_drop_pull_...`.
- MA31a/b/c (rest accepted, cap dropped, sub-object unknown member accepted): `s4a_record_...`.
- MA9 (publish before sync_file): `s4a_stageorder_...`. MA10 (plaintext staged): three `s4a_stage_*` tests. MA29a (no remove before rename): `s4a_republish_...`. MA103a/b (chunk failure read as ok; cut file read as missing): `s4a_stage_read_answers_...`. Oid check skipped: `s4a_stage_checks_the_oid_...`.
- MA15 (orphan kept), MA40a (`run_recover` leaves the orphan), MA40b (named stage deleted): `s4a_stageclean_...` and `s4a_recoverpull_...`.
- MA72 (recover filter widened to pull): `s4a_recoverpull_recovery_over_a_pull_pending_...`.

## Rows covered

S4a-CLOBBER arms 1-5 (DS4, DS5, DS6, DS11 built through `begin_pull` and the real `BaseStore` writer; DS6 by removing T's root), S4a-RECOVERPULL, S4a-PENDING and S4a-PACKS (base level), S4a-RECORD, S4a-STAGE, S4a-STAGEORDER, S4a-REPUBLISH, S4a-STAGECLEAN (stage and base halves), S4a-PUSHREC (byte-golden push record, unknown push member carried, `base_read` summary of pull and push pendings), E-4 for the touched files.

## Deviations and reasons

1. Command layer not mine: `pull_begin`, `pull_add_replacing`, `pull_drop` (pull.rs), `stage_objects`/`stage_read` commands, planner and `leaf_head` (view.rs), `lib.rs`. I provided the base-level pieces they compose: `BaseFile::{pull_refusal, begin_pull, add_replacing, drop_pull, pull_snap}`, `PullRefusal` (maps to `pull-pending`, `needs-choice`, `order`, `bad-request` for `Invalid`), `stage_object`, `stage_read_chunk`, `cleanup_stages`, `remove_stage`. The owner of pull.rs must: run `stop_newer` first, call `begin_pull` with a view-based `root_present`, call `cleanup_stages` after the refusals and before the write, and in `pull_drop` write the record before `remove_stage`.
2. Existing S3 test edited: `decode_round_trips_a_full_record_and_keeps_unknown_pending_members` used a push pending member named `target` as its stand-in for a future member; `target` is now typed, so the member is renamed `futureMember` (the push-carries-unknown-members contract is unchanged and is pinned byte-exactly by `s4a_pushrec_...`).
3. Stricter reader: a push pending that carries a pull member is `damaged` (the typed members belong to pull); a pull pending refuses unknown top-level members. Pull members are all optional on read (a minimal `{"kind":"pull"}` still decodes), so S4b can tighten.
4. Side ids in `pre.sides` are validated as 1..=1,024-byte refs, not tokens: real ids contain `.` (`side.iris`). Oids and states use `is_token`.
5. `stage.rs` re-derives the object key (`hkdf32` with info `RTS v1 obj` over the rebuilt header) because `envelope.rs` is read-only for this part and its `object_key` and plaintext chunk open are private. `s4a_stage_holds_the_folder_envelope_verbatim_and_every_chunk_opens` and the oid test seal with the real `PackWriter` and `Sealer` and read back through the copy, so any drift fails. Amendment suggested (optional, not blocking): make `envelope::object_key` `pub(crate)` and delete the duplicate.
6. `stage_read_chunk` of a chunk index past the last answers `Damaged`; the command layer may map it to `bad-request` if it wants.
7. Per-chunk `read_range` is used by `stage_object` (one sealed chunk per read, test-proven bounded). The coalescing planner is view.rs's; `stage_object` takes the pack and entry, so the planner can feed it per oid.

## Not covered (outside this part's files, so unrun)

- Command-level arms of S4a-PENDING and S4a-STAGECLEAN that need `pull_begin`/`pull_add_replacing`/`pull_drop` themselves: newer view and unparsable record answered before any write or delete, DS12/DS13 stage behaviour at `pull_begin`, MA77, MA78, MA95 (cleanup ordering after refusals), MA101. `run_recover`'s own versions (newer view deletes nothing; unparsable record keeps every stage) ARE covered in tests_push.
- S4a-STAGE's `stage_objects` request over 65,536 oids (`bad-request`) and "`bad` unchanged" (structural here: `stage_read_chunk` takes no `BadSet`).
- MA29b ("a missing final treated as staged") has no counterpart at this layer: `stage_object` always restages and the reader answers `Missing` for an absent file (tested).
- S4a-VEC, S4-RANGE, S4a-LOCATE, S4a-HEAD, S4a-FREE, S4a-PROBE, D-PROBECOST, TS side: other parts.
- The N9 failed-delete arm is UNCERTAIN in the plan and left out, as the plan says.

## Open issues

- None blocking. For the d2 owner: `SessionCode::PullPending` and `RecoverReply.stagesRemoved` are in place; `RecoverReply` has no TS reader yet (`stagesRemoved` in syncNative.ts is a TS part).
