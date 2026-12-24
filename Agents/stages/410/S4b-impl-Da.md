STATUS: AMENDMENT REQUESTED (Rust half of S4b-D complete and green; one endpoint missing, see "Amendment request")

# S4b-D Rust half (impl-Da)

## Summary
- Worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, branch claude/sync4b, base HEAD 5633463fb. Nothing staged, committed, stashed or reset.
- N24 `sync_folder_pull_flush`, `flush_plan`, `run_pull_flush`, top-level `flush_owed` and all Rust rows are in and green.
- BLOCKER for the TS half and for DS19's S4b-D rule: `run_base_read` (push.rs) builds the base_read summary from base/pending/verifyFailed only, so the new top-level `flushOwed` is never shown to the page. I may not write push.rs. Consequence: `rust.s4a` regenerates unchanged and N22's `flushOwed` arms cannot be asserted in the reply. See "Amendment request".

## Files and line counts (git diff --numstat, added/removed)
| file | + | - |
|---|---|---|
| src-tauri/src/sync_folder/base.rs | 14 | 2 |
| src-tauri/src/sync_folder/pull.rs | 222 | 0 |
| src-tauri/src/lib.rs | 1 | 0 |
| src-tauri/src/sync_folder/tests_base.rs | 72 | 0 |
| src-tauri/src/sync_folder/tests_pull.rs | 456 | 2 |
| src-tauri/src/sync_folder/tests_session.rs | 22 | 0 |
| src-tauri/src/sync_folder/tests_vectors.rs | 182 | 8 |
| src/ts/drive/sync/tests/syncVectors.json (regenerated) | 421 | 2 |
Rust half without the JSON: about 969 added lines (estimate was 1,200; no trigger passed). With the JSON `git diff --shortstat`: 1390 insertions, 14 deletions. All edited files keep CRLF (CR count == LF count in each; the JSON restored to CRLF after the LF writer).

## Design (what the TS half must mirror)
### Record
- `BaseFile.flush_owed: Option<bool>`, last member (after `runSeq`), `#[serde(default, skip_serializing_if = "Option::is_none")]`, JSON key `flushOwed`. A record that never owed anything is byte-identical to before (`..."runSeq":0}`); an owing record ends `"runSeq":0,"flushOwed":true}`.
- `drop_pull` sets `Some(true)` in the same change that clears the pending. `advance_pull` (N21) sets `None` in the same change. begin_pull, add_replacing, N16-N20, push methods and the session close keep it. `flushOwed: false` is read as `Some(false)`; a non-boolean member makes the record base-damaged (deny_unknown_fields struct, typed bool).
- `fresh()` writes `None`.

### N24 wire shape (`sync_folder_pull_flush`)
- Command args as probe: `token` + raw body. Body: per entry `u32le` byte length then UTF-8 key (same parser as the probe, `parse_probe_keys`, so caps are PROBE_BODY_CAP 4 MiB, MAX_REQUEST_OIDS 65536, KEY_CAP 4096).
- Reply: one byte per entry in request order. FLUSH_FLUSHED = 0, FLUSH_ABSENT = 1, FLUSH_FAILED = 2 (frozen in `rust.s4b.replies.flush.statuses`).
- Entry kinds: file key starting with `assets/`, `inlays/m-`, `inlays/b-`, `derived/chromemory-vectors/`; or exactly `derived/chromemory-vectors/` (trailing slash) = the whole tree. Anything else, a key containing a backslash, a key the asset guard (assets/) or `resolve_addressable` (others) refuses -> `bad-request` for the whole request, nothing flushed.
- Error order: `bad-request` (body/entries) first, then record/view stop (`newer`, `base-damaged`, `io`), then no pull pending (no record, no pending, or a push pending) -> `order`. Any pull phase (committing, landed) is accepted. No record write.
- File key: `symlink_metadata` of the final component: NotFound/NotADirectory -> absent (nothing synced); not a regular file (folder, link) or other error -> failed; else `sync_file`, then `sync_dir` of the parent and every directory above it up to and including the app data root (key `""`). Each distinct directory is synced once per call and a failed directory stays failed for every later entry under it (memo). The first failing step stops that entry as failed.
- Tree entry: list the tree with `read_dir` + `DirEntry::file_type` (links neither followed nor listed); files sorted by key; inner folders deepest first (depth = count of `/`, then name); then `derived/chromemory-vectors`, `derived`, `""`. Tree not a folder, or any listing error -> failed. Tree absent: sync `derived` (only when it exists) then `""` -> flushed.
- `flush_plan(entries, world)` is pure: `Vec<Vec<SyncStep>>`, one list per entry, no cross-entry dedupe (the runner's memo dedupes). `SyncStep::File(key)` / `SyncStep::Dir(key)`; `TreeWorld { dirs, files }` lists existing directories (including `derived` and the tree root when present) and files as keys. In the vectors steps are `f:<key>` / `d:<key>`.

### Vector sections (rust.s4b)
- `rust.s4b.replies.flush`: `{ statuses: {flushed:0, absent:1, failed:2}, cases: [{name, keys, request(hex), reply(hex)}], refused: [{name, request(hex) | generate:{key,count,bytesOver}, code}] }`. 11 refused cases: not UTF-8, cut short, key over cap, outside prefixes, tree without slash, another tree, two non-addressable keys, body over cap, too many entries (both `generate`d: repeat `key` `count` times with the probe encoding), and `no pull pending` -> `order`.
- `rust.s4b.flushPlan`: 6 cases `{name, entries (wire keys; the tree is derived/chromemory-vectors/), world:{dirs,files}, plan:[[steps]], syncs:[distinct order]}`. `syncs` = plan flattened in order, a directory kept at its first occurrence, files kept as often as named.
- `rust.s4b.decisions` gains DS22, DS22b, DS23 (internal ds numbers 22, 23, 24; section names DS22, DS22b, DS23). DS22 = DS4 + pullDrop; DS22b = DS22 + fresh pull_begin + add_replacing; DS23 = DS22b + N16 + N18 + N21.
- `rust.s4b.replies.baseRead` gains arms `flushOwedTrue`, `flushOwedFalse`, `flushOwedBad` (record text and reply bytes; the Bad one answers status 2 = base-damaged).

## Red evidence (rows first, then implementation)
Mirror of the worktree with base.rs, pull.rs, lib.rs taken from `git show HEAD:` and my test files kept, `cargo test --lib --locked --no-run` (scratchDa\red1.txt): 
- 19 x `error[E0609]: no field flush_owed on type BaseFile`
- 2 x `error[E0432]: unresolved imports super::pull::flush_plan, run_pull_flush, FlushKey, SyncStep, TreeWorld, FLUSH_ABSENT, FLUSH_FAILED, FLUSH_FLUSHED`
(the mirror was missing include_bytes resources, so 40 further "couldn't read" errors are mirror noise, not evidence). The LENIENT `flushOwed: true` arm needs the member to exist, so it fails to compile the same way.

## Commands and results (CARGO_TARGET_DIR under scratchDa\target, cwd src-tauri)
- `cargo test --lib --locked s4bd_` -> 22 passed, 0 failed (final1.txt).
- `cargo test --lib --locked sync_folder` -> 432 passed, 1 failed, 1 ignored. The one failure is the known Windows-host `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` ("assets/a:b.png"), not mine (final2.txt).
- Regeneration: `SYNC_VECTORS_WRITE=1 cargo test --lib --locked s2_vec_rust_producer_regenerates_the_committed_section`, twice (the second after the over-cap body fix); CRLF restored by script; then plain runs as above.
- No new compiler warnings in sync_folder files (the one warning is the existing saf_tree/key.rs unused import).

## Vector regeneration diff (decoded, node scratchDa\cmp.js, before vs after JSON)
- `rust.s4a`: identical (decoded). `ts` section identical. All other `rust` members identical.
- `rust.s4b`: `decisions.records` 14 -> 16, `decisions.cases` 8 -> 11 (first 8 cases and the first 14 records unchanged; new cases DS22, DS22b, DS23); `frozen` identical; `replies.baseRead` first 8 arms identical, 11 arms now; new `flushPlan` and `replies.flush`.
- DS19 S4b-D rule NOT demonstrable: `rust.s4a` has no `flushOwed` change because the summary does not show it (see amendment). When push.rs shows it, the post-pullDrop records (DS4/DS6 record 2, DS5 record 6) will gain `"flushOwed":true`; also DS13's state record, because `ds(13)` itself calls `drop_pull` (it is a real post-drop record: the drop stopped between record write and stage delete). The plan's DS19 rule names only DS4/DS5/DS6's pullDrop results; DS13's state is one more post-pullDrop record, and the producer's table indices may shift as the plan allows. Needs the orchestrator's ruling: accept DS13 as a post-pullDrop record.

## Mutants (scratch mirror scratchDa\mir, never in place, SYNC_VECTORS_WRITE unset; runner scratchDa\mutant.ps1 and batch.ps1; log scratchDa\mutants.log)
Filter `s4bd_flush` unless noted. Baseline (unmutated mirror, `s4bd_flush` + vec flush rows): 22 passed.
All 36 applied; all killed after one test fix:
| mutant | change | killed by |
|---|---|---|
| MB11a | prefix check removed | s4bd_flush_a_key_outside_the_four_prefixes... |
| MB11b | parent sync_dir error ignored | s4bd_flush_an_error_at_the_parent_or_any_level_above... |
| MB11l | errors above the parent ignored | same + tree inner error row |
| MB11k | only the parent (and root) synced | plan row, parent/levels row, ancestors-once row |
| MB11p | failed directory memo ignored | parent/levels row |
| MB11c | absent answered flushed | request-order, tree inner error, file-key, prefixes rows |
| MB11d | no pull pending accepted | s4bd_flush_without_a_pull_pending... |
| MB11e | body over cap accepted | first survived (test body was 4 MiB of zeros, refused anyway as an empty key); test fixed to an over-cap body of 40,000 valid keys; rerun killed by s4bd_flush_a_body_over_the_cap... |
| MB11f | more than MAX_REQUEST_OIDS accepted | same row |
| MB11s | key over KEY_CAP accepted | same row |
| MB11t | non-UTF-8 key lossy-accepted | same row |
| MB11g | non-addressable key accepted | prefixes/kinds row |
| MB11h | another tree accepted (`ends_with('/')`) | prefixes/kinds row |
| MB11i | non-regular answered flushed | file-key row |
| MB11j | sync_file error answered flushed | file-key row, tree inner error row |
| MB11m | link followed in the tree | tree row (host makes links: verified `New-Item SymbolicLink` ok) |
| MB11n | tree listing error answered flushed | tree inner error / root-is-file row |
| MB11o | inner folder not synced | tree rows, plan row |
| MB11q | absent tree's `derived` not synced | absent-tree row, plan row |
| MB11r | absent/failed byte values swapped | request-order row + vector replies row (`s4bd_vec_flush_replies...`) |
| MS-failed-as-flushed | default reply flushed | many rows |
| MS-flushed-as-absent / -as-failed | flushed mapped to absent / failed | 8 rows each |
| MS-failed-as-absent | non-file mapped to absent | file-key, request-order rows |
| MB82 | drop_pull does not set | 5 rows |
| MB83a | N21 keeps it | base row, command row, +1 |
| MB83b N16, N17, N18, N19, N20 (five mutants) | each clears it | base row + command row each |
| MB83c | pull_begin clears | base row, command row, DS22b row |
| MB83d-add | add_replacing clears | base row, command row, +1 |
| MB83d-close | session close write drops it | tests_session::s4bd_flushowed_a_close_that_writes_dirty_view_state_keeps_the_member |
| M-fresh-member | record that never owed gets the member | base push-record row |
Mapped-wrong mutant per reply status: flushed (as absent, as failed), absent (MB11c: flushed), failed (MS-failed-as-flushed, MS-failed-as-absent), swap (MB11r).
Not Rust, TS half only: MB59d-f, MB80 (pullWriteSet), and the TS decode arms. MB11r is the Rust side of MB59d's shared vector.

## Deviations and notes
1. N24 command signature mirrors the probe: `run_pull_flush(lease, ops, env: &AssetEnv, body)`.
2. Tree-root-that-is-not-a-folder answers `failed` (spec silent; chosen so a failed flush never reads as flushed).
3. Keys with a backslash are `bad-request` on every host (so the plan's `/` ancestors always equal the real path's ancestors).
4. Body-cap and entry-cap checks reuse `parse_probe_keys`; the probe itself is unchanged, but the MB11e/f/s/t mutants also touch the probe.
5. `rust.s4b.flushPlan` sits at `rust.s4b` level, `flush` under `rust.s4b.replies`, as the plan names them.
6. MB11e first survived (my fixture); fixed in tests_pull.rs (`over_cap_body`) and the vectors.

## Amendment request (one endpoint)
- Failure: the page can never learn `flushOwed`. `run_base_read` in src-tauri/src/sync_folder/push.rs builds `summary = json!({v, folderId, base, pending, verifyFailed, table})` and so omits the top-level member; N22's `flushOwed` arms and the TS `readBase` at W1 have nothing to read; the S4b-D regeneration of `rust.s4a` is unchanged for the same reason.
- Causal link: base.rs now carries `flush_owed`; push.rs owns the only serializer to the page.
- Smallest correction: in push.rs `run_base_read`, after building the summary object add `"flushOwed": true` only when `file.flush_owed` is `Some(...)` (key absent otherwise so push records and every existing vector stay byte-identical; `Some(false)` shown as `false`). Roughly 4 lines; then rerun the vector regeneration, DS19 diff check (expect `flushOwed:true` on post-pullDrop records incl. DS13) and the arms' assertions. Rust rows for FLUSHOWED-R already assert the record file; the baseRead arms already exist and will only need a `flushOwed` assertion added.

## Assumptions
- `FileOps` has no listing, so the tree walk uses std fs (`read_dir`, `symlink_metadata`); only syncs go through `FileOps` (as the plan's Faulty op log requires).
- Windows directory `FlushFileBuffers` persistence is the plan's stated UNCERTAIN premise, not re-proven here.
