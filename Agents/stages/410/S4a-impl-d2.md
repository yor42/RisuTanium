STATUS: DONE (part d2 of S4a-1; open items under "Open issues", none blocking the Rust gate)

# S4a-1 part d2: reads, pull commands, probe, registration and the Rust vectors

Branch claude/sync4a, base ab25a6f20, uncommitted, nothing staged. All files LF (checked: zero CR bytes; view.rs, pull.rs, tests, lib.rs, mod.rs were LF before).

## Files (git diff --numstat; new files wc -l)

| file | added | removed |
|---|---|---|
| src-tauri/src/sync_folder/view.rs | 439 | 35 |
| src-tauri/src/sync_folder/tests_view.rs | 395 | 3 |
| src-tauri/src/sync_folder/test_mem_sink.rs | 8 | 0 |
| src-tauri/src/sync_folder/tests_vectors.rs | 514 | 1 |
| src-tauri/src/sync_folder/mod.rs (d1's 5 lines plus mine) | 10 total | 0 |
| src-tauri/src/lib.rs | 9 | 0 |
| src/ts/drive/sync/tests/syncVectors.json (rust.s4a only) | 2668 | 0 |
| src-tauri/src/sync_folder/pull.rs (new) | 528 | - |
| src-tauri/src/sync_folder/tests_pull.rs (new) | 899 | - |

Production about 980 lines (view 439 net, pull 528, lib 9, mod 5), tests about 1,800 (excluding the JSON). `syncVectors.json`: every other member is byte-for-byte the S2/S3 content (checked: HEAD JSON equals the new JSON with `rust.s4a` removed).

## Wire contract chosen (the plan fixes behaviour, not bytes; the TS part must mirror this)

Token: `x-risu-token` header on raw-body commands, `token` argument on `pull_drop`/`pull_free`. All oid lists are 32-byte oids back to back (cap `MAX_REQUEST_OIDS`, `bad-request` above, before any effect).

| command | request | reply |
|---|---|---|
| `sync_folder_locate` | oids | per oid 50 bytes: `status u8 (0 ok, 1 missing, 2 bad-only) | oid[32] | kind u8 | plainLen u64le | len u64le` (kind and lengths 0 unless ok) |
| `sync_folder_leaf_head` | oids | the `read_objects` frames (`status | oid | kind | plainLen u64le | plaintext`), the plaintext being the first min(16, plainLen) bytes; status 0 ok, 1 missing, 2 damaged |
| `sync_folder_stage_objects` | snapId (26 ASCII bytes) then oids | per oid 33 bytes: `status (0 staged, 1 missing, 2 damaged) | oid[32]` |
| `sync_folder_stage_read` | snapId (26) + oid (32) + chunk `u32le` = 62 bytes | `status u8` (0 ok then the chunk plaintext; 1 missing: no file or no v1 header; 2 damaged: chunk fails, file cut, chunk past the last); other read failure: command `io` |
| `sync_folder_pull_begin` | raw JSON `{snapId, target{state,manifestOid}, pre{state,manifestOid,baseSeq,sides{},omitted[{kind,ref,oid|null}]}}` (unknown member: `bad-request`) | JSON `{"packs": n}` |
| `sync_folder_pull_add_replacing` | raw JSON `{ref, kind, preOid|null, targetOid}` | unit |
| `sync_folder_pull_drop` | token | unit |
| `sync_folder_pull_free` | token | JSON `{"appData": n|null, "stage": n|null}` (clamped to 2^53-1; a directory not yet created is read at its nearest existing ancestor) |
| `sync_folder_pull_probe_keys` | per key `u32le` byte length + UTF-8 key; at most 65,536 keys and `PROBE_BODY_CAP` (4 MiB) | one byte per key: 0 absent, 1 file or any other entry, 2 folder |

Codes: `newer`, `base-damaged`, `io`, `order`, `pull-pending`, `needs-choice`, `internal` (a different replacing entry), `bad-request`, `session-gone`.

## What was built

- view.rs: `plan_ranges` (per pack, by offset, gap <= 1 MiB (`RANGE_GAP`), range <= 16 MiB (`RANGE_MAX`), an object above it alone); `read_objects_within` rewritten on it (deferral decided first in request order from the index sizes, first non-bad location per oid, range read, per-member `open_in_pack`, a failed range or member falls back to the S3 per-oid every-location loop `read_one`, so a range alone marks nothing in `bad`); `locate` N7 + `encode_locates`; `leaf_head` N8 (streams one sealed chunk at a time, hashes the plaintext, answers the head only after the oid matched); `tried_order`/`read_order` shared with stage; `run_locate`, `run_leaf_head`, commands `sync_folder_locate`, `sync_folder_leaf_head`.
- pull.rs: `run_pull_begin` (N1: record/view stop, refusals through `BaseFile::begin_pull`, then `cleanup_stages` (N9), then one record write), `run_pull_add_replacing` (N4), `run_pull_drop` (N5: record written, then stage removed), `stage_all`/`run_stage_objects`, `run_stage_read`, `free_pair` (N10), `probe_asset_keys`/`run_probe_keys` (N11, whole-request refusal before any file is looked at, `symlink_metadata`, `NotFound`/`NotADirectory` = absent), seven commands.
- lib.rs: nine commands registered. mod.rs: `pull`, `tests_pull`.
- test_mem_sink.rs: `read_ranges(name)` (offset, length) recorder.
- tests_pull.rs: DS1-DS13 world builders (`ds(n)`, real push commands, real `BaseFile` writer, real pull commands) and the command-level rows. tests_vectors.rs: `rust.s4a` producer (`decisions` DS1-DS13 with every N1-N5 answer, record summary without `startedAt`/`table`, `baseRead` bytes, stage dirs; `replies` locate/leafHead/stageObjects/stageRead/probe/free; `folderCases` N12; `limits`) and the `ts.s4a` consumer.

## Tests added (cargo, all under `sync_folder`)

tests_view.rs (+16): `s4_range_*` (adjacent objects one range; gap exactly 1 MiB merges and 1 MiB + 1 does not; unneeded packs unread; deferred set equals the S3 request-order set, exact-cap object still fits; a failing range falls back per oid and marks only the failing object; planner unit test: order, packs, gap, 16 MiB cap, lone big object, duplicate span), `s4_locations_*` (flipped first location alone and inside a range, first location in `bad`), `s4a_locate_*` (index only, no pack bytes read; bad-only vs missing; cap and `order`), `s4a_head_*` (head only after whole oid matched, late-chunk flip, next location and `bad`, removed pack missing, one chunk per read, revoke, session call persists `bad`, oid binding with every chunk authentic).
tests_pull.rs (+22 plus 1 ignored): `s4a_pending_*` (begin over DS2/DS3; each refusal writes and deletes nothing; packs handed on in DS7/DS9; DS11/DS12/newer record; bad body; over the 8 MiB bound: `io`; add_replacing new/identical/different/order/bound/newer/damaged), `s4a_stageclean_*` (drop order and `committing`, begin deletes orphans after its refusals, a failed record write keeps the stage), `s4a_stage_*` (stage_objects statuses and files, damaged recorded in `bad` and in the record, caps, stage_read missing/damaged, location in `bad` not read), `s4a_free_*`, `s4a_probe_*` (real `write_chunk_key`/`remove_key`, link, refusals, caps), `d_probecost_*` (ignored).
tests_vectors.rs (+4): `s4a_vec_rust_producer_*`, `s4a_vec_rust_section_is_stable_*`, `s4a_vec_rust_consumes_the_ts_section_*`, `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`.

## Red evidence (scratch outputs under /tmp/claude-1000/scratch-d2/)

1. S4-RANGE behavioural red, against the unchanged `read_objects_within` (test_mem_sink recorder added, nothing else): `cargo test --lib --locked sync_folder::tests_view::s4_` -> `red-range.txt`: 3 failed, 3 passed:

       s4_range_adjacent_objects_of_one_pack_are_read_in_one_range: left [(0, 92), (92, 92), (184, 92), (276, 92), (368, 92)] right [(0, 460)]
       s4_range_a_gap_of_at_most_one_mib_merges_and_a_larger_one_does_not: left [(0, 82), (921938, 82)] right [(0, 922020)]
       s4_locations_a_flipped_first_location_...: left 3 right 2

   The 3 that passed are guards (fallback, deferral, unneeded packs).
2. Everything else (locate, leaf_head, planner, pull.rs, commands, vectors) is absent at ab25a6f20: the complete new test set against HEAD's `view.rs` with `pull.rs` removed (files swapped for the run and restored byte for byte, `cmp` checked) -> `red-compile.txt`: `error[E0583]: file not found for module pull`, `error[E0433]: cannot find Located in view`, `cannot find __cmd__sync_folder_locate in view`, ... 27 errors, `could not compile risuai (lib test)`. A compile failure, not a behavioural red. The plan's "pre-fix run on ab25a6f20" for S4a-CLOBBER stays d1's DESIGNED, NOT DEMONSTRATED.

## Green

- `cd src-tauri && cargo test --lib --locked sync_folder`: 360 passed, 0 failed, 1 ignored (D-PROBECOST) (`green-final.txt`; S3 290 + d1 28 + d2 42). Includes the S2/S3 vector sections, tests_scope, every S3 suite.
- The vectors were written once with `SYNC_VECTORS_WRITE=1` (one writer: the S2 producer test writes the whole `rust` section, which now carries `s4a`); two later ordinary runs regenerate and compare equal.
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 18 files, 293 passed (JSON changed, no TS file touched). `pnpm check` not run: no TS change.
- `cargo check --lib --locked` and the test build: no warning from any sync_folder file.

## D-PROBECOST (diagnostic, measured, Linux ext4 on NVMe, warm cache, debug build)

`cargo test --lib --locked sync_folder::tests_pull::d_probecost -- --ignored --nocapture`: 100,000 present files: 65,536 keys in 138 ms + 34,464 in 73 ms (about 2.1 us per key); 100,000 absent keys: 146 ms + 78 ms. So 100k keys is about 0.2 s here. Windows and a cold cache will be slower; the plan's Risks "Probe cost" should keep its own device figure.

## Mutants (scratch copies applied to the working file and restored by cmp; script mutants.py, output mutants1.txt and mutants2.txt)

KILLED: MA19 a-g (no coalescing, no gap cap, gap off by one, no size cap, deferral off by one, deferral never, plan over a bad location), MA20 a-d (range failure answers missing, range marks bad, failed open skips locations, bad tried first), MA80, MA80b, locate cap off by one, MA27 a-d (head before the oid check, oid binding skipped, missing/damaged swapped, failing location not added to bad), MA68, MA69, MA81, MA81b (link followed), probe KEY_CAP and count off by one, probe body cap removed, probe parsing lazily, MA77, MA78/MA101, newer view not stopping session writes, MA95, MA15, MA23 (command: refusal not surfaced), MA49 (packs dropped), MA66 (command: conflict as ok), MA79 (stage left, record not written, stage deleted before the record write), MA103 a, b, stage_objects damaged answered staged / not added to `bad` / cap off by one, N10 ancestor, stage tries a `bad` location first.
First pass survivors fixed by a new test and killed on rerun: MA19c, MA19e, MA27b, drop-order, stage `bad`-last.
Not killed, with reasons: MA66d (no-pull-pending `add_replacing` creating a fresh record) is EQUIVALENT: the base-level `add_replacing` answers `order` for a record with no pull pending either way. MA103c ("`stage_read` records `bad`") has no mutation: `run_stage_read` has no `BadSet`, structural as d1 noted. MA21, MA82, MA83a-e, MA86, MA100 are TS-side (other parts).

## Rows covered

S4-RANGE, S4-LOCATIONS (Rust), S4a-LOCATE, S4a-HEAD, S4a-FREE (Rust half, diagnostic), S4a-PROBE, D-PROBECOST, Rust halves of S4a-VEC (producer, consumer) and S4a-REPLY; plus the command-level arms d1 listed as not covered: S4a-PENDING and S4a-STAGECLEAN (newer view and unparsable record answered before any write or delete, DS12/DS13 stage behaviour, MA77, MA78, MA95, MA101), S4a-STAGE's request over 65,536 oids and "`bad` unchanged".

## Deviations from the plan

1. Stage and head share the planner's ordering and location choice only. `read_objects` is coalesced into ranges; `leaf_head` and `stage_objects` take their oids in `read_order` (pack, offset) and read per oid through the every-location loop with per-chunk reads (`stage.rs` is read-only for this part and copies per chunk; a leaf head must stream and hash, never hold an object). Memory stays one sealed chunk.
2. Deferral is decided first from the index `plainLen` (as the plan says); S3 added only the plaintext actually read. They differ only when an admitted object then turns out damaged or missing (it still counts toward the cap, so a later oid may be deferred that S3 would have read). Healthy requests give the identical set (test).
3. `pull.rs` has its own `stop_stale`, a copy of `push.rs`'s private `stop_newer` order (record, then view `newer`, `Order` without a view), because `push.rs` is not mine. Amendment (optional): make `push::stop_newer` `pub(crate)` and delete the copy.
4. `view.rs` carries `chunk_key`/`open_chunk`, a third copy of the key derivation (envelope.rs private, stage.rs private). `s4a_head_*` open real `PackWriter` envelopes through it, so a drift fails. Same optional amendment as d1's: make `envelope::object_key` (or stage.rs's) `pub(crate)`.
5. `mod.rs` edited (modules `pull`, `tests_pull`): needed to build, not in the named list.
6. `pull_free` reads a not-yet-created directory at its nearest existing ancestor (the stage root may not exist before the first pull); plan says only "each the free bytes of that file system".
7. `stage_objects` does not require a pull pending naming the snapId (N8 lists no such refusal); an unnamed stage is an orphan the next run removes (N9).
8. `rust.s4a.replies.baseRead` is not a separate list: the normalised `base_read` bytes are `decisions[].state.baseRead` (pack ids replaced by `pppp...`/`qqqq...`, `startedAt` and `table` kept in the bytes and left out of `record`).

## Open issues

1. ts.s4a consumer is exercised only on a synthetic sample in the documented shape (`ts.s4a.bodies.{locate,leafHead,stageObjects,stageRead,addReplacing,pullBegin}` as lists of hex, `bodies.probe` as `[{keys, body}]`, `keyCases` as `[{key, platform, admitted}]`, `limits{pullOidBatch,keyCap,probeBodyCap}`); with no `ts.s4a` in the file the real consumer test prints a note and passes. It becomes real when the TS part writes the section; the TS producer must use that shape (or tell me the shape to read). Not a pass of S4a-VEC until then.
2. The TS fake and wrappers must mirror the wire contract above; the decision cases are in `rust.s4a.decisions` (record summary, roots, newer, stage dirs, every answer).
3. Probe on Linux: a key within `KEY_CAP` whose joined path exceeds the host's path limit makes `symlink_metadata` fail `ENAMETOOLONG`, which N11 maps to `io` for the whole request (a T11 stop). Unlikely (needs about 4,000 bytes of key) but the plan's "key rule 1 admits, probe guard admits" does not cover the host's own limit; the plan owner may want `absent` there.
4. Amendment suggestions 3 and 4 above (visibility only).
5. Gate 2 should re-check the K11 order claim (record write before stage delete) with a crash-injection test; here it is shown by a failing record write keeping the stage, not by a crash between the two steps.
