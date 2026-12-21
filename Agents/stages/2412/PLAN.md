STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Tier 2 plan: PR-A #2412, folder tools refuse the bound sync folder

Designer, 2026-12-21. Worktree `claude/filetools` at `ef18e6644`. Inputs: SIZING.md sections 0, 3, 5 and 7; MC-14393 (product ruling) and MC-14394 (scope cut); gates.md; the source cited below.

## Summary
- **Per-call check.** One native check in `Ctx::address` (`commands.rs`), which every `folder_*` command passes through. It reads the sync record outside every folder_fs lock. A root inside or equal to the sync folder answers the new code `sync-folder`. A sync folder inside the root becomes a `Fence`: named paths in it are refused, and list and walk skip it.
- **Pick check.** The workspace pick and the grant pick refuse a folder inside the sync folder. A parent folder is still allowed.
- **Unreadable record.** It counts as no sync folder.
- **Footprint.** No persisted-format change, no change to the floor lists, one new en.ts key.

## Requirements and scope
- **R1 (MC-14393).** These commands refuse any target inside the bound sync folder, natively, on every call, by root or by handle: `folder_list`, `folder_walk`, `folder_read_many`, `folder_hash`, `folder_check_root`, `folder_write`, `folder_move` (both ends), `folder_delete` and `folder_remove_temp`.
- **R2.** A root equal to the sync folder or inside it is refused as a whole. A root that contains the sync folder skips that subtree: list omits it, walk never enters it, and a named path inside it is refused.
- **R3.** `folder_pick` and `folder_grant_pick` refuse a folder equal to the sync folder or inside it. A folder around it is allowed.
- **R4.** No override and no warn-only mode. Only a `RecordState::Ok` record that names a root counts as a sync folder (Newer and UnknownKind: see Q-A1).
- **Out of scope:** floor additions (MC-14394), MCP stdio servers (MC-12542), the page fs scope, the sync pick's own rules (MC-13055), `DesktopSink` (it uses `FolderFs`, not `Ctx`) and Android (`folder-unsupported`).

## Approach and stages

### S1: Rust
1. **`mod.rs`.** Append `Code::SyncFolder => "sync-folder"`. `Code::ALL` grows to 37.
2. **`sync_folder/record.rs`.** Add `SyncState::bound_canon(ops, path) -> Option<String>`, built on `observe` (so it runs under the leaf lock). It answers `Some` only for an Ok record that names a root.
3. **New `folder_fs/sync_fence.rs`:**
   - `enum SyncSource<'a> { Record { state, path }, #[cfg(test)] Off }`.
   - `enum Fence { Open, Below(Vec<String>) }`, where `Below` is never empty.
   - `Fence::covers(segments, fold)`: a prefix match by component, with the same fold compare as `walk::starts_with_components`.
   - `fence_for(fs, root, sync, fold) -> FResult<Fence>`, decided in this order:
     1. No sync folder: `Open`, with no `FolderFs` call.
     2. By path. If the root starts with the sync folder: `Err(SyncFolder)`. If the sync folder starts with the root: `Below(rest)`.
     3. By identity. If the sync folder's `dir_ident` appears in `ident::chain(root)` (by `same_dir`): `Err`. If the root's identity sits at index k ≥ 1 of `chain(sync)`: `Below(last k components)`. Otherwise `Open`.
     4. A missing identity adds nothing, as in `identity_yes`.
   - `relation_at_pick`: the same tests, but it refuses only when the folder is the sync folder or inside it.
4. **`commands.rs`:**
   - `Ctx` gains `sync: SyncSource`. `run()` and `with_ctx()` build it from `app.state::<SyncState>()` and `record_file_path(app_local_data_dir)`. If the path resolver fails, the call answers `io`. `sibling()` copies the field.
   - `address()` calls `fence_for` after `allowed()`, or after `step4` plus `check_root`. `Target` gains a `fence` field.
   - A refusal returns before `Target` exists. The Once arm is therefore dropped unused and releases the budget.
5. **`walk.rs`.** The fence check comes after the grammar and floor checks, and before any `FolderFs` call below the root.
   - `list`: a covered `dir` answers `Err`; a covered child is skipped with `continue`, in both the text branch and the lossy branch.
   - `walk`: a covered prefix answers `Err`. `WalkState` carries the fence, and `walk_entry` skips covered entries beside the floor skip.
   - `read_one`: a covered path is a per-entry `Failed`.
   - `hash`: a covered path answers `Err`.
6. **`write.rs`.** After each floor check, a covered path answers `Err(SyncFolder)` in:
   - `write_in`, which now receives the fence
   - `mv`, where it is enough that `from` or `to` is covered
   - `delete`
   - `remove_temp`, checked on `dir` plus the temp name
7. **Picks.** `Ctx::pick` and `Ctx::grant_pick` (the latter in `grants.rs`) call `relation_at_pick` right after `check_pick`, outside every lock.

### S2: TS
- **`folderBackend.ts`.** Add `'sync-folder'` to `FolderCode` and append it to `FOLDER_CODES`.
- **`folderApproval.ts`.** Add a `FOLDER_SYNC_FOLDER_TEXT` model text and a `folderSharedCodeContent` case. `folderCodeTag` maps the code to `{outcome:'refused', reason:'floor'}`. That reuses an existing `AuditWhy` value and does not count toward the error cap.
- **`folderGate.ts`.** Add `'sync-folder'` to `FolderRootCheck`.
- **`toolAuthorize.ts`.** For that value, refuse with `floor` and the sync text, before any card.
- **`folderShare.ts`.** Add the words key and the `case`.

### S3: locale
- Add the en.ts key `folderRefusedSyncFolder`. Draft for ui-copy: "This folder is, or is inside, the folder the app syncs backups to, so it can't be used."
- The 7 locales go through the translator role, and the PR passes `localeParity`.

### Lock order (F13)
`bound_canon` takes only the leaf `SyncState` mutex, after `with_roots_ops`/`step4`/`with_both_then` have returned. `WriteRecord::settle` runs its body unlocked (`write_record.rs:116-145`). The sync pick takes `with_both`, then the sync lock (`pick.rs:138-144`). No nesting, so no cycle.

## Expected files
- **Rust:**
  - `src-tauri/src/folder_fs/{mod.rs, commands.rs, walk.rs, write.rs, grants.rs, tests.rs}` (`tests.rs` holds the wire list)
  - new `src-tauri/src/folder_fs/sync_fence.rs` and `src-tauri/src/folder_fs/sync_fence_tests.rs`
  - `src-tauri/src/sync_folder/record.rs`
  - `Ctx` literals only (`sync: SyncSource::Off`): `command_tests.rs` (3), `grant_tests.rs` (8), `grants_file_tests.rs` (2), `write_tests.rs` (1)
  - `fake.rs` unchanged (`link`, `alias`, `set_ident`, `insensitive` exist)
- **TS:**
  - `src/ts/process/mcp/folder/{folderBackend.ts, folderApproval.ts, folderGate.ts, folderShare.ts}`
  - `src/ts/process/mcp/toolAuthorize.ts`
  - tests: `folderApproval.test.ts` (C3 length 16 to 17, plus the C4 set or a new row), `folderShare.test.ts`, the gate tests
- **Locales:** `src/lang/*.ts` (8). `toolLoop.ts` is unchanged (Q-A3).

## Invariants and compatibility
- **I1.** With no record, every command makes exactly the `FolderFs` calls it makes today. The existing call-count rows guard this.
- **I2.** The record is read on every call, with no static and no cache.
- **I3.** No folder_fs lock is held while `SyncState` is locked.
- **I4.** The fence is judged on the requested names before the resolver opens anything below the root. The resolver's exact-spelling proof (`walk.rs:177-206`) keeps 8.3 and case spellings at `not-exact`.
- **I5.** The record is only read. The roots, grants, write-record and audit formats do not change, and nothing stores the new code. MC-175, MC-223 and MC-350 are unaffected.
- **I6.** `floor.rs`, `folderFloor.ts` and `folder-floor-cases.json` are untouched.
- **I7.** A refused Once call keeps its budget.

## Acceptance scenarios
The scenarios use a sync folder `D:\Vault` inside the root `D:\Data`.
- **A1.** Read, hash, list, walk prefix, write, move (into or out of), delete and remove_temp of `Vault/...` all answer `sync-folder`. Nothing under `Vault` is opened, and nothing changes.
- **A2.** A walk or list of the root omits the `Vault` subtree. `Vault2` is listed and walked.
- **A3.** A root equal to `Vault` or inside it is refused on every call, including `check_root`. This holds by path or by identity alone (alias, junction, subst).
- **A4.** Picking `Vault`, or a folder inside it, as a workspace or as a grant answers `sync-folder` and adds no root and no claim. `D:\Data` can still be picked.
- **A5.** If the sync folder is picked after the root was bound, the next call is refused. After the sync folder is forgotten, the next call passes.
- **A6.** A garbage, unreadable or null-root record refuses nothing.
- **A7 (TS).** The model gets the sync text. The step shows "blocked by safety rule" and does not count toward the error cap. A bound root inside the sync folder is refused before any card. The pick shows `folderRefusedSyncFolder`.
- **A8.** A Once call refused with `sync-folder` keeps its budget.

## Required tests
All tests are DESIGNED, NOT DEMONSTRATED.
The Rust tests run over `fake.rs`, with the record written by the real producer `SyncState::pick_root` into scratch (MC-329). For the pre-fix demonstration on `ef18e6644`, delete only the rig's `sync:` line. The expected failure is "expected `sync-folder`, got Ok". A compile error does not count.

| id | scenario | class | pre-fix expected failure | fixture |
|---|---|---|---|---|
| T31 | A1, every command; `fake.opens()` has no path under the sync folder | regression reproducer | Ok, bytes or commit | fake + `pick_root` |
| T32a | case variant `VAULT/keys/k` answers `sync-folder` (not `not-exact`) | regression reproducer | Ok | `insensitive()` |
| T32b | identity-only: alias root, root inside, parent spelled differently | regression reproducer | Ok | `set_ident`, `alias` |
| T32c | 8.3-style alias inside the fence answers `not-exact` and reads nothing | compatibility guard (passes before/after) | n/a | `alias` |
| T33 | A2: walk and list omit `vault`, keep `vault2` | regression reproducer | walk returns `vault/keys/k` | fake |
| T34 | sibling root `vault2`, segment `vault2/x` allowed | compatibility guard (passes before) | n/a | fake |
| T35 | A5 on one `SyncState`: pass, pick, refused, forget, pass | regression reproducer | second call Ok | real-scratch record |
| T36 | A6: garbage, newer `v`, null root all pass | compatibility guard (passes before) | n/a | decoder fixtures |
| T38 | A8 | regression reproducer | first call Ok, budget spent | grant rig |
| T39 | A4, both picks | regression reproducer | pick Ok | fake + record |
| T40 | link to the sync folder inside the root: walk skips, read answers `link` | compatibility guard (passes before) | n/a | `link` |
| T41 | wire list in `tests.rs`, and the twin test `folder_codes_match_the_native_set` | compatibility guard | n/a | source |
| T42 | I1: no record, so `Calls` and `ident_reads` are unchanged | compatibility guard (passes before) | n/a | fake |
| T43 | 2 threads, 200 rounds of pick and forget against list; the run completes | diagnostic (F13) | n/a | real scratch |
| T37 | TS: tag, content, root-check branch in `decideToolCall`, `workspacePickRefusal` | regression reproducer | tag `error`, IO text, `folder-missing`, unusable text | literal words, mocked replies |

## Mutants to kill
Each mutant is followed by the test that must fail on it.
- M12 `covers` without fold: T32a
- M13 string prefix instead of components: T34
- M14 pick-only check, or record cached in a `OnceLock`: T35
- M15 walk skip removed: T33
- M16 Rust and TS code lists diverge: T41
- M17 identity branch removed: T32b
- M18 list omission removed: T33
- M19 move checks only `from`: T31
- M20 fence checked after the resolver: T31 (opens)
- M21 unreadable record refuses all: T36
- M22 refusal consumes the Once budget: T38
- M23 tag maps to `error`: T37
- M24 root check maps to `folder-missing`: T37
- M25 pick relation removed: T39

## Risks and trade-offs
- **F10-F14:** F10 fold/boundary (T32a, T34); F11 per-call read (T35); F12 skip (T33); F13 lock order + T43; F14 unreadable = no guard per MC-14393 (T36).
- **F15.** A sync pick made while a call is in flight takes effect on the next call (the MC-14243 stance).
- **F16.** A sync folder renamed or moved after the pick is unguarded until it is picked again (the sink misses it too). The record has no identity, and adding one is a format change (`record.rs:98-108`). Accepted limitation.
- **F17.** User-made hard links are not detected. A `\\localhost\D$` sync spelling is caught only if SMB reports the same file id (INFERRED, P5).
- **F18.** Real NTFS 8.3, case and junction handling below the root rests on I4 and is owed to the PC rows.
- **F19 (cost).** With a record: one read of at most 64 KiB per call, plus up to 2×64 `dir_ident` calls when the path test finds nothing. With no record: nothing.
- **Trade-off.** List omits the sync folder, not marks it ("skips that subtree").

## Product restriction (MC-12896/12904)
Scope: desktop folder tools inside the sync folder. Authority: MC-14393 (`Kind: product ruling`). Protects key slots and packs from reads, writes and deletes. Affects: that subtree cannot be opened or bound. Least restrictive alternative (guard only the app names) rejected by the ruling. MC-8040 not weighed: it enforces the user's own rule.

## PC and device rows
Windows 11, real NTFS, synthetic `%TEMP%` folders, device-runner. The sync pick goes through CDP `invoke('sync_folder_pick')` and the UIA dialog, never through a hand-edited record.

| Row | Check | Unit coverage instead |
|---|---|---|
| P1 | junction inside the root pointing to the sync folder | T40 |
| P2 | 8.3 name | T32c |
| P3 | case variant, and a case-only rename | T32a; a `cfg(windows)` real-scratch row is feasible |
| P4 | `subst` spelling | T32b; manual, because it changes a global drive mapping |
| P5 | `\\localhost\X$` | diagnostic only |
| P6 | end to end from a bound parent | none |

There are no Android rows.

## Premises
- REOPENED:
  - Every non-pick command goes through `address()` (`commands.rs:271-361`; `write.rs:367,487,543,577`).
  - `identity_yes` (`ident.rs:61-77`); the sync lock is a leaf (`record.rs:17-19`); the write-record body runs unlocked.
  - The resolver's exact-spelling proof (`walk.rs:177-206`). On real Windows this is INFERRED.
  - Root and sync are both `canonicalize` output (`roots.rs:439-443`, `pick.rs:112`).
  - No page caller of the sync pick (grep: 0), and only `sync_folder/*` and `lib.rs` touch the record.
  - The Once-arm release comes from the `commands.rs` doc; `arming.rs` was not traced. T38 settles it.
- INHERITED FROM SIZING:
  - `DesktopSink` has no non-test caller.
  - The key-slot wrap is UNVERIFIED.

## Open items
- **Q-A1 (error behaviour).** A Newer or UnknownKind record is "not honoured", not "unreadable". Recommended: treat it as no sync folder. Alternative: refuse all calls. Proposed `Kind: product ruling`.
- **Q-A2 (UI).** A workspace inside the sync folder that was bound before the sync pick shows the existing `missing` state in Utility, while its tool calls get the sync text. Recommended: accept this here, with no new key. Alternative: its own banner (+1 key; `Kind: scope cut` if deferred).
- **Q-A3.** The step reason reuses `floor`; a dedicated reason would need a new persisted `AuditWhy` value. Recommended: reuse `floor`.
- **For the Orchestrator.** P6 needs a device-runner plan for the CDP sync pick. Gate 2 needs the opus-reviewer, because this is native security enforcement.
- **Artifacts.** This file only.

## Gate 1 record and amendments (2026-12-21)

Gate 1 (fresh adversarial-reviewer): [EDITORIAL], no substantive defect. Amendments the coder and tests must follow:
- Q-A1 settled: MC-14395 (Newer/UnknownKind = no sync folder). Q-A2 accepted (no new banner), Q-A3 accepted (reuse `floor`).
- T38 and M22 cover both sites: a root-level refusal in `address` and a path-level refusal inside `write_in`/`mv_in`/`delete_in` (a Once handle on a root that contains the sync folder writing `Vault/x`); both release the Once budget (`arming.rs:48-72`).
- Pre-fix demonstration: SyncSource does not exist on the base, so T31, T33, T35, T38, T39 are demonstrated as mutants on the post-fix tree with `SyncSource::Off` wired into the rig, not as a base run.
- TS: `folderTargetCheck` (`folderGate.ts:344-358`) and `folderRootCheck` need an explicit `sync-folder` branch before the `folder-missing` fallthrough; a read_many per-entry `Failed(SyncFolder)` must reach `folderCodeTag`; run `pnpm check` for exhaustive consumers.
- Known limitations to state in the PR: a transient ReadFailed of the record (e.g. antivirus lock) leaves that call unguarded; an Undo handle over a root that became fenced after the write is refused.
