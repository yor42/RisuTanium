STATUS: PLAN READY

# #1920 S2 plan r3: read-only SAF folder workspace on Android (designer, [workflow-dispatch:saf2-des-3])

Base: worktree `saf-sizing`, branch `claude/saf2`, origin/main 8262c0059. PLAN = `Agents/stages/1920/PLAN.md` (r4 over r3); SZ = `SIZING.md`; G1r1 = `Agents/stages/1920/S2_GATE1.md`; G1r2 = `%TEMP%\risu-b715\saf2\S2_GATE1_r2.md`; rulings = `Agents/mc/saf2.md` (MC-14730, MC-14733, MC-14734, MC-14735). Line numbers are from 8262c0059.

## Changes from r2
This is the revision after the second consecutive substantive reject, so the mechanism behind N1 and N2 was reconsidered rather than patched.

- **Mechanism (N1 and N2 together).** The pick step now reads the page binding record once. That one read yields one tagged value, `StepRecord = {kind:'loaded'|'memory', bindings}` (new `recordInStep`). `kind` is computed inside the helper after the read, so it cannot be evaluated before it. Both of the following come from that one value:
  - the go/no-go and the set of the Android pre-pick retain (N1);
  - the `replacing` canon (N2).

  `pickWorkspaceFolder` now takes the **workspace id**, not a canon. The UI never holds or passes a canon, and no view needs to keep one.
- **Why the pre-pick retain is kept, not dropped.** See "Mechanism reconsidered". A native pick writes its row before the page binds (`authority.rs:287-302`), and the pick is awaited with no timeout (`plugin.rs:553-567`). So a pick that outlives its page leaves a row that the next page's load retain may already have passed. That row would then refuse a re-pick of the same folder as `overlap`, with false copy, until the next launch. PLAN S2 row and `PLAN.md:402` require the retain.
- **Every native narrowing on Android follows one rule (S2-I6 reworded).** The retain set and its go decision come from one value produced by the step's own read. The new `discardPickedFolder` (stale or orphan pick answers) follows that rule too.
- **New tests.**
  - T-S2m legs L2/L3 are the N1 reproducers: the second read throws, or the second read is undecodable.
  - T-S2h2 is the consent-level `replacing` RR, red at 8262c0059.
  - T-S2k2 is the jsdom N2 test over the bound, missing and held-not-bound views.
  - T-S2x/T-S2y are plugin-rig host tests of the read entry and the pick `replacing` wiring (G1r2 non-blocking improvement adopted).
- **New mutants.** M-S2-32 (guard before read: the r2 design), M-S2-33 (UI drops the workspace id), M-S2-34 (consent ignores the binding), M-S2-35 (`replacing` sent for a non-`saf:` canon), M-S2-36 (plugin passes `None`), M-S2-37 (discard forgets from a `memory` record), M-S2-38 (reconcile writes after a seal).
- **Editorials.**
  - E1: a `plugin.rs` read entry; transport obtained before the closure; files corrected.
  - E2: D-10 gets a 50 ms near-tie rule.
  - E3: `forgetAllFolders` gets a transport guard; its result handling and in-memory state are specified with `removeFolder` parity.
  - E4: the load reconcile never throws.
  - E5: the confirm copy drops the undo sentence; M-S2-27 wording fixed.

## Summary
- S2 makes a bound Android folder usable read-only. The Android `folder_list/walk/read_many/hash` run over the S1a `TreeIo` through a `SafFolderFs` adapter that reuses `walk.rs` and its floor. Each read checks the folder before and after the call, and answers either a complete result or exactly one code.
- Page changes:
  - `folderAvailable` widens to Android+store2;
  - the Android restore clear calls `forgetAll`;
  - the boot journal gate widens;
  - `resolveHeld` aborts on `root-revoked`;
  - a load reconcile unbinds only on `not-consented`;
  - the pick step sends a guarded retain, then `folder_pick{replacing}`. Both come from the step's own record.
- New Android control "Forget all folders" (MC-14735): the only user path out of an unreadable or newer native store.
- Utility and Hybrid advertise read tools only for a `saf:` folder (MC-13150). The UI shows "Folder on this phone" and the label, never `saf:<hex>`.
- Split: S2a (Rust), then S2b (page, UI, copy, locales). One Gate 1; opus-reviewer at both Gate 2s. The S2b PR carries `Closes #1920, closes #2593`.
- Size INF: S2a ~650-800 lines incl. tests; S2b ~850-1,050 lines incl. tests, plus 8 locale files.

## Requirements and scope
In scope (SZ §8 S2 row; PLAN r3 S2 row; MC-13150..13159, MC-8003..8009, MC-14010, MC-14011, MC-14133/14134, MC-14262, MC-14730, MC-14733..14735):
1. Android read half: list, read, search (walk caps unchanged: ≤5000 ms, ≤5000 files, 32 MiB) and hash (journal resolve).
2. `folderAvailable`, the restore clear and the boot journal gate widen to Android.
3. A reconcile at load (MC-8005, MC-13159, PLAN I-11).
4. Bind UI and copy: "Folder on this phone" and the disclosures MC-13157, MC-13158(4) and MC-13156.
5. A grant revoked, or a root removed, during a call: the call answers one code, with no partial result (MC-8009(4), SZ §7).
6. Utility and Hybrid offer read tools only (MC-13150).
7. "Forget all folders" control on Android, with a confirm (MC-14735).
8. Re-picking a bound, missing or revoked folder for its own workspace re-binds it (A4; PLAN T-A6: without `replacing` the re-pick answers `overlap`).
9. The #349/#1269 N1 row ("folder feature hidden on Android", `Agents/Findings-2026-12-12-1269-closeout.md:79`) is superseded by D-9/D-9b. The PR's device rows record this (MC-2713).

Out of scope:
- every write verb on Android, directory create, and Undo apply on Android (S3 #2591, S4 #2592);
- SZ §9;
- a distinct text for a revoked grant (MC-14733).

## Mechanism reconsidered (N1, N2)
**Source facts (REOPENED at 8262c0059):**
- `honouredInStep` → `readFresh` answers `null` on a throw or an undecodable record. It then calls `enterUnwritable`, which empties `state.bindings`, and returns that empty map (`folderConsent.ts:144-166, 105-112`).
- So any guard on `state.mode` evaluated before that call can approve a retain of `[]`. That is G1r2 N1.
- The existing `reconcileAllowSet` (`:249-255`) is safe. It tests the mode and reads `state.bindings` in one synchronous run, and makes no read in between. `narrowSet` (`:261-268`) is also safe: its callers read first, and it tests the mode after the read.
- Native `check_pick` skips only the row whose key equals `replacing` (`refuse.rs:112-115`). `Authority::pick` answers `invalid` for a `replacing` that is not a well-formed `saf:` + 32 lower-hex key (`authority.rs:255-258`, `key.rs:77-85`).
- A re-pick with `replacing` = the row's own key reuses the row and its key (`authority.rs:271-276, 285-301`). It skips the take when the grant is still held (`:277-283`).
- The Choose button already knows the workspace id: `chooseFolder(selected.id)` (`WorkspaceManager.svelte:808`). It calls `pickWorkspaceFolder()` with no argument (`:494, :498`).
- The missing view keeps only `leaf` (`:337, :390`). The canon it was built from comes from `getFolderConsent` (`:380`), i.e. from the consent record.

**Options weighed:**
- (a) Retain `canonsOf(state.bindings)` with no fresh read (G1r2's simplest option).
  - It removes the ordering hazard.
  - But it trusts the in-memory map over the stored record, while every other narrowing in this file reads the store first ("a change made by another page is honoured here", `:140-143`).
  - A stale map would drop a row another page bound, which is silent loss after the next load's reconcile.
- (b) Drop the Android pre-pick retain (G1r2's alternative).
  - The load retain and `narrowSet` cover every case except one: a native pick that completes after its page is gone.
  - Its row is written before any page bind (`authority.rs:287-302`), and the pick has no timeout (`plugin.rs:553-567`).
  - If the new page's load retain ran first, that row stays until the next launch. Re-picking that folder then fails `overlap`, with the false text "Another workspace already uses this folder". PLAN requires the retain (`PLAN.md:402`).
- (c) **Chosen.** One read per pick step, returning one tagged value.
  - The retain runs only on `kind === 'loaded'`, and `kind` is computed after the read inside the helper.
  - `replacing` comes from the same value, looked up by workspace id.
  - This keeps the read-first rule of the file, closes N1 by construction and makes N2 independent of which view is shown.

**N2, the source of `replacing`:** the consent record of the workspace id, read inside the pick's own chain step. That is the same record `getFolderConsent` and the missing view read. It is never derived from the label, the leaf or any view state.
- Bound view: the honoured binding.
- Missing view (`root-revoked`/`root-missing`): the honoured binding, still present.
- Not-bound view with `held` (`not-consented`, `folderGate.ts:336`): the honoured binding. The native row is gone, so the exclusion is harmless.
- Unbound workspace: none.

## Approach and stages
### S2a (Rust)
1. **`saf_tree/folder_fs.rs` (new).** `SafFolderFs<T: TreeIo<Dir = Vec<String>>>` implements `folder_fs::FolderFs`.
   - `canonicalize` accepts only its own canonical form.
   - Identity is synthetic: `dev` is a constant and `ino` is a hash of the segments. `final_path_*` returns None.
   - A per-call listing cache feeds `lstat_at`/`has_name`/`len`.
   - `open_dir_at`→`child_dir`, `open_file_at`→`open_read`, `read_into`→`read_at`.
   - A sticky `gone: Cell<Option<Code>>` records the first `Revoked` (→ `root-revoked`) or `Missing` (→ `root-missing`) met during the call.
2. **`checked_read` (same file, host-compiled, generic):**
   `fn checked_read<T, R>(check: impl Fn() -> FResult<CheckedTree>, make: impl FnOnce(&CheckedTree) -> T, body: impl FnOnce(&SafFolderFs<T>) -> FResult<R>) -> FResult<R>`.
   `make` is infallible; anything fallible is resolved before the call (E1).
   - Order:
     1. `check()`. A failure answers at once, before any tree call (S2-I5).
     2. `make`, then the body.
     3. If `gone` is set, answer that code.
     4. Otherwise run `check()` again. On `Err(code)`, answer `code`.
     5. Otherwise answer the body's own result.
   - The flag, then the recheck, take precedence over the body's result, `Ok` or `Err`.
   - The recheck is `Authority::check`: the store row and the persisted R+W grant under the lock, then the root query (`authority.rs:234-250`).
     - A release reads `root-revoked` even where provider calls still succeed on the picker's transient grant.
     - A root removed mid-walk reads `root-missing` (`plugin.rs:144-151`).
     - A `forget`/`forget_all` mid-call reads `not-consented`.
3. **`plugin.rs` read entry (E1).** New `pub(crate) async fn read<R: Runtime, T: Send + 'static>(app, canon: String, body: impl FnOnce(&SafFolderFs<AndroidTreeIo>) -> FResult<T> + Send + 'static) -> FResult<T>`, beside `check` (`plugin.rs:582-584`).
   - It runs the private `blocking`. Inside it, it first obtains `let transport = state_of(app)?.transport()?;`, then calls `checked_read(|| built.authority.check(&canon), |t| AndroidTreeIo::new(Link::new(transport.clone(), CALL_WAIT), &t.authority, &t.tree_doc_id), body)`.
   - `Built`, `SafState` and `TreeIo` keep their shape. Only this entry and `pick`'s signature are added to `plugin.rs`.
4. **`folder_fs/commands.rs` Android branches** (`folder_list`, `folder_walk`, `folder_read_many`, `folder_hash`).
   - A handle answers `folder-unsupported`, as `folder_check_root` does (`commands.rs:545-549`).
   - Otherwise `saf::read(app, canon, body)`, where `body` is the existing `walk::*_fenced` with `Fence::Open` and `Policy::host().fold`.
   - A code comment states the invariant that `Fence::Open` must be revisited by #410's Android sync folder (MC-14011).
5. **`pick` replacing.**
   - `folder_pick` gains `replacing: Option<String>`. Desktop ignores it.
   - The Android branch passes it to `plugin::pick(app, replacing)`, which calls `authority.pick(replacing.as_deref())` (today `pick(None)`, `plugin.rs:565`).
6. **Measure hook (E4 of round 1).** New module `saf_tree/measure_release.rs` under `#[cfg(feature = "measure")]`.
   - Command `saf_measure_release{canon} -> {grants: u32}` calls `Authority::measure_release(canon)`, which is also cfg'd and runs under the authority lock.
   - If an honoured folder row has that key, it releases the persisted tree grants of that identity. The row is left alone. With no such row it releases nothing.
   - It returns the count of persisted tree-form grants afterwards.
   - It is registered last in `lib.rs` under `#[cfg(all(feature = "measure", target_os = "android"))]`.
   - It is a recorded measure-only exception to PLAN I-12.

### S2b (page, UI, copy)
7. **`folderConsent.ts`, `folderAvailable()`:** `(isDesktopTransport() || isAndroidTransport()) && store2`.
8. **Restore clear.** A new `else if (isAndroidTransport())` branch calls only `forgetAll`.
   - It follows the transport, because the start-up restore runs before store2 (`folderConsent.ts:529-535`).
   - `folder-unsupported` counts as cleared (MC-14730). Any other failure writes nothing and returns `folder_forget_all: <code>`.
   - `revokeAllFolderGrants` is never called on Android.
9. **Load reconcile**, inside `loadState`, right after `reconcileAllowSet`. It runs only when the state is `loaded`, unsealed and `isAndroidTransport() && folderAvailable()`.
   - It calls `checkRoot` for every `saf:` binding concurrently (`Promise.all`; `checkRoot` never rejects, `folderBackend.ts:293-301`).
   - Only `not-consented` removes a binding. The removals are one record write, computed from the load's own `state.bindings` in one synchronous run after the checks.
   - After the checks it re-tests `sealed` and skips the write when a restore sealed the store meanwhile (M-S2-38).
   - A failed write keeps every binding in memory and on disk, and the next load retries.
   - `dropFolderTierRow` runs per removed workspace. The journal is never touched (I-11, MC-13159).
   - It sends no retain or forget: the rows it removes are already absent natively.
   - **The whole reconcile is wrapped so it never throws (E4).** A rejected `loadState` would stay memoized for the page's lifetime.
10. **`recordInStep` (new, private):**
    ```
    type StepRecord = { kind: 'loaded', bindings: Bindings } | { kind: 'memory', bindings: Bindings }
    async function recordInStep(state): Promise<StepRecord> {
        const bindings = await honouredInStep(state)            // the step's one read
        return state.mode === 'loaded' ? { kind: 'loaded', bindings } : { kind: 'memory', bindings }
    }
    ```
    - `kind: 'loaded'` means this step's own read returned a decodable record and the store is still `loaded`.
    - `memory` covers `unwritable` from load (in-memory binds only) and a read that failed in this step.
11. **`pickWorkspaceFolder(workspaceId?: string)`.** The chain step:
    1. `state = await loadState()`, then `await reconcileAllowSet(state)` (unchanged).
    2. On Android only, `record = await recordInStep(state)`. If `record.kind === 'loaded' && !sealed`, send `narrowNative('retain', b => b.retain(canonsOf(record.bindings)))`.
    3. Then, on Android only, `replacing` = `record.bindings[workspaceId].canon` when `workspaceId` is given, `Object.hasOwn(record.bindings, workspaceId)` holds and the canon matches `/^saf:[0-9a-f]{32}$/`. Otherwise it is undefined (the native rule, `key.rs:77-85`).
    4. The step returns `replacing`. A throwing step yields `undefined`: no retain was sent, and the pick goes on without exclusion, which fails closed to an `overlap` refusal at worst.
    5. Outside the chain: `createFolderBackend().pick(replacing)`.

    Desktop: no record read, no extra retain, `pick()` as today. R1/R3 stay CGs.
12. **`folderBackend.pick(replacing?: string)`** sends `{ replacing }` only when it is defined. Otherwise it sends no `replacing` key, so the desktop wire is unchanged.
13. **`discardPickedFolder(canon)` (new, exported)** is used by the UI for a stale pick answer or for an answer whose workspace is gone. One chain step:
    1. `record = await recordInStep(await loadState())`.
    2. Only when `record.kind === 'loaded' && !sealed`: `narrowSet(state, canon, record.bindings)`, i.e. forget unless an honoured binding holds exactly that canon, then retain.
    3. With a `memory` record it sends nothing, and the orphan row goes at the next load retain.
    4. It never throws.
14. **`forgetAllFolders()`** (MC-14735; E3) returns `{ok:true, dropped:string[], persisted:boolean} | {ok:false, reason:'sealed'|'unsupported'} | {ok:false, reason:'native', code}`. One chain step:
    1. Off the Android transport, answer `unsupported` with no native call (E3 guard). When sealed, refuse with no native call.
    2. `state = await loadState()`. Then `createFolderBackend().forgetAll()`. On failure answer `native` and write nothing, `folder-unsupported` included (MC-14730 covers only the restore clear).
    3. `record = await recordInStep(state)`; `dropped = Object.keys(record.bindings)`.
    4. When `record.kind === 'loaded'`, write the record with no bindings.
       - On success, `state.bindings = emptyMap()`.
       - A failed write answers `persisted:false` and leaves `state.bindings` and the bytes as read. Those bindings now answer `not-consented`, show the held not-bound view, and the next load's reconcile removes them (I-11).
    5. With a `memory` record, the bytes stay (`enterUnwritable` rule) and `state.bindings = emptyMap()` (the in-memory binds die with their rows); `persisted:false`.
    6. `dropFolderTierRow` runs per dropped id. The journal is untouched. No retain follows: the native set is already empty.
    - No new native code: `folder_forget_all` reaches `Authority::forget_all` on Android (`commands.rs:533-536`, `plugin.rs:578-580`), which replaces an Unparsable or Newer store (`authority.rs:200-229`).
15. **`folderUndo.ts`:** `'root-revoked'` joins `RESOLVE_ABORT_CODES` (`:361`). The boot gate seam becomes `deps.folderPlatform`, defaulting to `isDesktopTransport() || isAndroidTransport()`.
16. **`folderApproval.ts`:** `root-revoked` maps like `root-missing` in `folderSharedCodeContent` and `folderCodeTag` (MC-14733).
17. **`advertisedFor.ts`:** a bound canon starting with `saf:` gets `FOLDER_READ_TOOLS` only. The switch is keyed on the folder, never on a provider list, so plugin-added providers are not refused.
18. **`folderShare.ts`:** a new `androidPickRefusal(code, words): string | null` covers `not-saved`, `io`, `store-write-failed`, `provider-unsupported`, `drive-root` and `overlap`. `WorkspaceManager.pickRefusal` consults it first, and only when `isAndroidTransport()`. `workspacePickRefusal` is unchanged.
19. **`WorkspaceManager.svelte`:**
    - **Choose passes the workspace id (N2):** `consent.pickWorkspaceFolder(workspaceId)` at both call sites (the first pick and the `other-share` retry). The section never passes or stores a canon for `replacing`.
    - For `saf:` canons, the bound and missing views show the stored label or an empty name, never `canonLeaf`.
    - Android heading, note and Hybrid line.
    - **Android pick, not held busy across the picker** (PLAN r3: the pick has no timeout):
      - `const seq = ++pickSeq` runs synchronously at the entry of `chooseFolder`, before any await.
      - When the answer arrives, `seq !== pickSeq || !hasWorkspace(workspaceId)` routes the canon to `discardPickedFolder`. Otherwise `bindFolder` is called in the same synchronous run as that test.
      - So a later pick's retain step can enter the chain only after the earlier answer is already stale (S2-I8).
      - Desktop keeps `folderBusy`.
    - `store-write-failed` maps to `folderPickLinkNotSaved`.
20. **Control UI**, shown when `folderOn && isAndroidTransport()`, independent of bindings:
    - a `Button` "Forget all folders", disabled while `folderBusy`;
    - `alertConfirm(folderForgetAllConfirm)`; cancel sends nothing;
    - confirm sets `folderBusy`, calls `forgetAllFolders`, then on `ok:true` clears the label of every `dropped` id (`setWorkspaceFolderLabel(id, null)`), whatever `persisted` says, then `folderRefresh++`;
    - `persisted:false` shows no extra text, matching `removeFolder`, which shows none for an unpersisted unbind (`WorkspaceManager.svelte:546-551`);
    - `native` shows `folderForgetAllFailed`; `sealed` shows `folderBindRestoring`.
21. **`src/lang/*.ts`:** the keys below. The translator writes the 7 non-English locales in the same PR (MC-058). Copy follows `docs/workflow/ui-copy.md`.

| key | English (draft, ui-copy pass at implementation) |
|---|---|
| folderStoreUnreadable | Folders can't be saved on this phone right now. Use Forget all folders first. (MC-13158(2), MC-14735) |
| folderStoreReadRetry | Couldn't read saved folders. Try again. (MC-14010) |
| folderPickLinkNotSaved | Couldn't save the folder link. Free some space and pick it again. (MC-13158(5)) |
| folderProviderUnsupported | This kind of folder isn't supported yet. Choose one in Internal storage, for example Documents. (MC-13158(6)) |
| folderRefusedPhoneRoot | The whole phone storage can't be used. Choose a folder in it. |
| folderOverlapWorkspace | Another workspace already uses this folder or one inside it. |
| folderPhoneHeading | Folder on this phone |
| folderPhoneNote | Assistants can only read this folder. A folder with the same name in the same place counts as the same folder. Folders on an SD card haven't been tested. |
| folderHybridPhoneLine | On this phone, Hybrid chats use this workspace's folder. (MC-13156) |
| folderForgetAll | Forget all folders |
| folderForgetAllConfirm | Forget every folder linked on this phone? The folders and their files are not changed. (E5: no undo sentence in S2; S3 may add one) |
| folderForgetAllFailed | Couldn't forget the folders. Try again. |

## Expected files
S2a:
- `src-tauri/src/saf_tree/folder_fs.rs` (new)
- `src-tauri/src/saf_tree/measure_release.rs` (new)
- `src-tauri/src/saf_tree/mod.rs`
- `src-tauri/src/saf_tree/authority.rs` (measure method only)
- `src-tauri/src/saf_tree/plugin.rs` (the `read` entry and `pick(app, replacing)`)
- `src-tauri/src/saf_tree/fake.rs` (test hooks)
- `src-tauri/src/saf_tree/tests_plugin.rs` (rig `list` verb and new tests)
- `src-tauri/src/folder_fs/commands.rs`
- `src-tauri/src/lib.rs` (measure handler)
- `src/ts/tests/safMeasureRelease.scan.test.ts` (new)

S2b:
- `src/ts/process/mcp/folder/{folderConsent,folderUndo,folderApproval,folderBackend,folderShare}.ts`
- `src/ts/process/utility/advertisedFor.ts`
- `src/lib/Utility/WorkspaceManager.svelte`
- `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`
- Tests:
  - `folder/tests/{folderConsent,folderUndoHooks,folderUndo,folderApproval,folderBackend,folderShare}.test.ts`
  - `advertisedFor` tests
  - `src/lib/Utility/tests/WorkspaceFolderSection.svelte.test.ts`

Not touched: the `TreeIo` trait, `walk.rs`, `refuse.rs`, the `.folder-roots.saf.json` format, the bindings record v1 shape, `Built`.

## Invariants and compatibility
- PLAN I-1..I-15 hold. I-11 (only `not-consented` unbinds at load; the journal is never deleted) also governs `forgetAllFolders`.
- **S2-I1:** an Android read answers the body's result only when the folder's check passed both before and after the body. Otherwise it answers exactly one code.
  - A grant revoked, or a root removed, before the call ends never yields a partial result presented as complete.
  - A deleted subfolder inside a still-present root keeps desktop semantics: it is left out.
- S2-I2: the floor, exact-name matching, case and `%2F` handling are the shared `walk.rs`/`uri.rs` rules. The adapter adds none.
- S2-I3: no write tool is advertised on Android. The native write commands stay `platform_gate`-refused.
- S2-I4: the restore clear and `forgetAllFolders` write the page record only after the native forget succeeds. `folder-unsupported` counts as success only in the restore clear (MC-14730).
- S2-I5: `authority.check` runs before the first tree call. A canon not in the store never reaches the provider.
- **S2-I6 (reworded, N1):** a page retain's go decision and its set come from one value, produced after the last read of the bindings record in that step, and the retain is sent only when that value says `loaded` and the store is unsealed.
  - This holds for the load retain (`reconcileAllowSet`), `narrowSet` after a step read, the Android pre-pick retain and `discardPickedFolder`.
  - No retain is ever computed from a record whose read failed in the same step.
- **S2-I7:** the desktop pick-refusal texts are unchanged. Android texts come only from `androidPickRefusal` on the Android transport.
- **S2-I8 (N2 and concurrency):**
  - On Android, the pick's `replacing` is the honoured canon of the picking workspace in the record the same step read. It is never taken from a label, leaf or view.
  - It is sent only for a well-formed `saf:` key.
  - A pick answer is bound only if no later pick started, and that test and the `bindFolder` call run in one synchronous run.
- Compatibility:
  - Bindings record v1 and `.folder-roots.saf.json` are unchanged, so no migration is needed (MC-350).
  - Replacing a newer native store happens only through the confirmed control (MC-14735).
  - `.bin`/`.rtb` are untouched: bindings are device-local (MC-175/MC-223).
  - Desktop is unchanged (CG rows).
- Critical contracts and their failure scenarios:
  - (a) Binding lifecycle: an unbind on io or root-revoked, or a retain from a record not read in the step, silently loses bindings (M-S2-3/4/18/32/37).
  - (b) Restore clear: a skipped Android forget leaks grants (M-S2-6); a desktop revoke runs on Android (M-S2-7); folder-unsupported is treated as failure (M-S2-19).
  - (c) Read security boundary: a partial result after a revoke (M-S2-1/26); a tree call before the check (M-S2-15); a write tool advertised (M-S2-8).
  - (d) Native store replacement: only the confirmed control replaces it (M-S2-20/21/23).

## Acceptance scenarios
- **A1 Bind on Android.** Choose → picker → bound. The section shows "Folder on this phone" and the label. Reload keeps it.
- **A2 Read.** Utility and Hybrid list, read and search. The floor hides `.env` and `.ssh/x`, exact names hold, and no write tool appears.
- **A3 Revoked before a run.** The run-start folder-missing toast shows, and tools answer folder-missing (MC-14733).
- **A4 Revoked or root removed mid-call.** The call answers one code and no entries, and the binding stays. Choose from the missing (or bound, or held not-bound) view sends `folder_pick{replacing: <that workspace's canon>}` and re-binds the same folder with no `overlap` refusal.
- **A5 Restore (.rtb).** The restore clears the native rows; then the not-bound view shows and Choose works. `folder-unsupported` still clears.
- **A6 Load reconcile.** Only `not-consented` unbinds, and a failed write keeps the binding. The reconcile never rejects the load and never writes after a seal.
- **A7 Pick refusals:**
  - an unreadable or newer store gives "Use Forget all folders first";
  - io gives "Try again";
  - a link-save failure gives its own text;
  - no binding is written.
- **A8 Journal.** A held entry whose root answers `root-revoked` stays pending. The boot gate runs on Android.
- **A9 Desktop.** Every desktop folder test passes; the desktop refusal texts and `folder_pick` args are unchanged.
- **A10 Forget all folders (MC-14735).** With an unreadable store a pick is refused. Forget all folders → confirm → the native store is replaced and the bindings dropped. The next Choose opens the picker. Cancel changes nothing. The control is absent on desktop, and a desktop call answers `unsupported`.
- **A11 Retain safety (N1).** When the record cannot be read in the pick step, Choose sends no retain before the pick: whether the read throws, the record is undecodable, or it was `unwritable` from load. When sealed, it sends none either.

## Required tests
Classes:
- **RR:** regression reproducer. Every RR is DESIGNED, NOT DEMONSTRATED.
- **CG:** compatibility guard (passes before and after).
- **NC:** new-contract guard (no pre-fix behaviour; counts as CG).
- **DX:** diagnostic.

"Red against the r2 design" means reasoning over the r2 item-9 text. It is not executed. It equals the named mutant.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-S2a1 | A1 | RR | 8262c0059: amended C-AV row `['android', true]` (`folderConsent.test.ts:541`) fails; `folderAvailable()` is false | `useOs('android')`, store2 |
| T-S2a2 | A5 | RR | 8262c0059: amended `:526-533` expects `fw.calls` `['folder_forget_all']`; base `[]`. Parametrized over page modes unset/store2 | fake wire |
| T-S2a2b | A5 | NC | forget_all answers `folder-unsupported` → `ok:true` and an empty v1 written (MC-14730); answers `io` → `ok:false`, file unchanged | fake wire reply |
| T-S2a3 | A5 | NC | the Android restore clear never sends `folder_grants_revoke_all` | fake wire |
| T-S2a4 | A8 | RR | 8262c0059: amended `folderUndoHooks.test.ts:86` (android wire) expects the trim/resolve pass; base makes zero calls | synthetic journal |
| T-S2a5 | A6 | RR | 8262c0059: amended R4 (`folderConsent.test.ts:620-631`); its Android store2 leg expects `folder_retain` and `folder_check_root`; base sends none. The unset leg stays a CG | fake wire |
| T-S2d | A8 | RR | 8262c0059: `resolveHeld` where hash answers `root-revoked`: verdict done; expected pending | fake backend |
| T-S2f | A3 | RR | 8262c0059: `folderCodeTag('root-revoked')` gives no-folder; expected folder-missing; same for `folderSharedCodeContent` | none |
| T-S2g | A2 | RR | 8262c0059: `advertisedFor` with a `saf:` folder offers write tools; expected read only | `saf:`+32 hex |
| T-S2g2 | A2 | CG | desktop canon still read+write | desktop canon |
| T-S2h | A4 | RR | 8262c0059: `folderBackend.pick('saf:…')` sends `{}`; expected `{replacing}`. Leg: `pick()` sends no `replacing` key (CG) | fake invoke |
| **T-S2h2** | A4, A9 | RR + CG | `folderConsent.test.ts`, android store2. `putFile({w1: SAF_A, w2: SAF_B})`; `fw.reply` answers `folder_pick` with a pick of SAF_A. Legs:<br>(1) `pickWorkspaceFolder('w1')` → `folder_pick` args `{replacing: SAF_A}`. **RR at 8262c0059**: the arg is ignored and args are `{}`, so `toEqual` fails on the intended defect.<br>(2) unbound `w3` → no `replacing` key (CG).<br>(3) binding canon `C:\x` on android → no `replacing` (NC, M-S2-35).<br>(4) windows wire, `w1` bound to X → no `replacing` and no record read beyond today's (CG, passes before and after) | memory store; record v1 via `putFile` (the real encoder shape) |
| T-S2i | A1 | RR | 8262c0059: amended F19 (`WorkspaceFolderSection.svelte.test.ts:165-179`) expects an Android section; base has none | jsdom, `installNative('android')` |
| T-S2j | A1, A3 | NC | jsdom: the bound and missing views of a `saf:` canon show the label; the text `saf:` never appears | jsdom |
| T-S2k | A1 | NC | Android: deferred fake pick A; Choose again starts B; A resolves → A is not bound and `discardPickedFolder` sends `folder_forget(A)` (A held by no binding) then retain. An answer for a workspace deleted meanwhile is discarded the same way. `memory` leg (store read throws after load): the discard sends no `folder_forget` and no retain | deferred fake pick, `store.failRead` |
| **T-S2k2** | A4 | NC; red against the r2 design | jsdom, `installNative('android')`. `bindFolder('w1', SAF_A)` and label `RisuSafSelftest`; `native.pick` answers SAF_A. Three legs by `native.checkRoot`:<br>(a) `{ok:true}`, the bound view;<br>(b) `RejectWith('root-revoked')`, the missing view (`folderGate.ts:336`);<br>(c) `RejectWith('not-consented')`, the held not-bound view.<br>Each leg clicks Choose and asserts `fw.callsOf('folder_pick')[0].args` equals `{replacing: SAF_A}`, then that the section shows the bound view with the label and no `folderOverlapWorkspace` text.<br>Leg (d): `w2` unbound → args carry no `replacing`.<br>Pre-fix: 8262c0059 renders no Android section (F19), so it is not an RR there. Against the r2 design, where the UI calls `pickWorkspaceFolder()` with no argument (`:494`), legs a-c fail on args `{}` (M-S2-33) | jsdom; stateful fake wire |
| T-S2e | A7 | NC | `store-write-failed` → `folderPickLinkNotSaved`, no binding | jsdom |
| T-S2l | A7, A9 | NC + CG | `androidPickRefusal` maps not-saved, io, store-write-failed, provider-unsupported, drive-root (→ PhoneRoot) and overlap. CG legs: `workspacePickRefusal` desktop keys unchanged; a jsdom desktop pick answering `io` shows `folderRefusedUnusable` | none / jsdom |
| T-S2c | A6 | NC | Reconcile table:<br>- not-consented unbinds (tier row dropped, journal kept);<br>- io, not-saved, root-revoked and root-missing keep;<br>- a failed write keeps all;<br>- it runs once;<br>- not when sealed, unwritable or desktop;<br>- no retain/forget is sent by it.<br>**E4 leg:** `store.write` throws and `removeFolderTierGrant` throws → `getFolderConsent` still resolves, and a later `bindFolder` works.<br>**Seal leg:** a held `check_root` promise; `clearFolderConsentForRestore` starts (seals); the check resolves `not-consented` → no reconcile write before the clear's own empty write (M-S2-38) | fake backend, record v1 |
| **T-S2m** | A4, A11 | NC + CG; L2/L3 red against the r2 design | `folderConsent.test.ts`, android store2. `putFile({w1: SAF_A})`; `await getFolderConsent('w1')` (the load, its retain and its check_root); then `const from = fw.calls.length`; then `pickWorkspaceFolder('w1')`, and assert on `narrowing()` sliced from `from`. Legs:<br>**L1** loaded: `[['retain',[SAF_A]], ['folder_pick']]` (NC; at 8262c0059 no Android retain exists).<br>**L2 (N1)**: after the load, `store.failRead = (key) => key === FOLDER_CONSENT_KEY ? new Error('transient') : null` → `[['folder_pick']]`; `folder_pick` args carry no `replacing`; `takeFolderConsentNotice()` is true.<br>**L3 (N1)**: after the load, the stored bytes are replaced by `{nope` → the same as L2.<br>**L4**: unwritable from load (first read throws) → no retain after the load.<br>**L5**: sealed. `clearFolderConsentForRestore({ onFailure: 'keep-sealed' })` runs with `folder_forget_all` rejected `io`, so the seals stay (the R3 pattern, `folderConsent.test.ts:602-618`, on the Android branch). The pick step then sends no retain. `folder_pick` is still sent, as the seal is not checked for the dialog (`folderConsent.ts:459-460`).<br>L2-L5 pass at 8262c0059 (no Android retain there), so they are CGs on base. L2/L3 fail against the r2 design, which tests `state.mode` before `honouredInStep` and so sends `['retain', []]` (M-S2-32) | memory store with `failRead`; record v1 |
| T-S2t | A10 | NC | `forgetAllFolders`: `folder_forget_all`, then a record write without bindings; tier rows dropped; journal unchanged; `dropped` ids returned | fake wire, synthetic journal |
| T-S2t2 | A10 | NC | forget_all answers io / folder-unsupported → nothing written, bindings kept, `native`; sealed → no native call; **windows wire → `unsupported`, no native call, no write (E3)** | fake wire |
| T-S2t3 | A10 | NC | the record write fails after forget_all → `persisted:false`, `dropped` lists w1; `getFolderConsent('w1')` still returns the canon; the next load's reconcile (check_root `not-consented`) unbinds it. `memory` leg: `persisted:false`, bytes unchanged, in-memory empty | fake store `failWrite` |
| T-S2u | A10 | NC | jsdom. The fake wire answers `folder_pick` `not-saved` until `folder_forget_all` arrives. Choose shows `folderStoreUnreadable`. Forget all folders → confirm; Choose again sends `folder_pick`, binds and shows the label. Cancel leg: nothing sent. Desktop leg: no control rendered. `persisted:false` leg: labels cleared, no error text | jsdom, stateful fake wire |
| T-S2v | A10 | CG (Rust) | `forget_all_over_an_unusable_store_lets_the_next_pick_open_the_picker` (`tests_plugin.rs`, beside `an_unusable_store_refuses_before_the_picker_opens` `:637`): Unparsable and Newer legs. The native behaviour exists at base, so it passes before and after | plugin rig |
| **T-S2y** | A4 | NC (Rust) | `tests_plugin.rs` rig: a pick binds TREE_URI (canon K). A second pick of the same tree: `plugin::pick(handle, None)` → `overlap`, no take, no release. `plugin::pick(handle, Some(K))` → `Picked{canon: K}`, one row, the grant still held. `Some("C:\\x")` → `invalid` before the picker (zero `pick` calls on the provider). Base has no `replacing` parameter (compile), so NC | plugin rig |
| T-S2b | A2 | NC (Rust) | `saf_folder_fs_reuses_walk_floor_exact`: FakeTree with `.env`, `.ssh/x`, `Foo`/`foo`; list, walk and read_many follow the floor and exact names. `%2F` is covered by S1a `saf_uri_builder_encoding_and_bad_segments` (`saf_tree/tests.rs:433`) plus D-9b | FakeTree |
| T-S2n | A4 | NC (Rust) | `checked_read` with FakeTree hooks `after_calls(n, Release / RemoveRoot / Retake)` and `provider_survives_release` (test-only). Legs:<br>(a) release after 3 calls, provider calls fail Revoked → `root-revoked`, no entries;<br>(b) transient model: provider calls keep succeeding, only the recheck sees it → `root-revoked`;<br>(c) RemoveRoot after 3 calls; later lists answer NotFound → `root-missing`;<br>(d) release, then Retake before the end → the flag gives `root-revoked`;<br>(e) store row forgotten mid-call → `not-consented`.<br>Over walk, list and read_many | FakeTree + a check closure over its persisted list, root flag and row flag |
| **T-S2x** | A2, A4 | NC (Rust) | `tests_plugin.rs` rig, real composition `plugin::read` → `Authority::check` → `AndroidTreeIo` → `SafFolderFs` → `walk`. The rig `Provider` gains a `list` verb over a 3-directory synthetic tree, with rows built by the existing `dir_row`/`file_row`, as the externalstorage provider answers. Legs:<br>(1) happy walk lists every file;<br>(2) on the 2nd `list` the provider drops the tree from `persisted` (as `releasePersistable` does) and keeps answering lists → `root-revoked`, no entries;<br>(3) on the 2nd `list` it sets `root_gone`, and later lists answer FileNotFound → `root-missing`;<br>(4) a canon with no row → `not-consented`, zero `list` calls | plugin rig |
| T-S2o | A3 | NC (Rust) | a failing first check → zero tree calls; the handle form → `folder-unsupported` | FakeTree call log |
| T-S2p | A2 | NC (Rust) | `checked_read` happy path returns the body's result and calls check exactly twice. The base command RR is not host-reproducible (`cfg(android)` branch); its pre-fix evidence is D-9b on the base APK (DX) | FakeTree |
| T-S2s | A2 | NC (Rust) | `ino` stable across calls, distinct for siblings | FakeTree |
| T-S2w | — | NC | `safMeasureRelease.scan.test.ts`: the handler entry and the module carry `#[cfg(` with `feature = "measure"` | lib.rs, mod.rs text |
| T-S2q | A9 | CG | existing desktop tests: R1, R3, WorkspaceFolderSection kept:false and M-Eb pick-pending, W1 retry, `walk.rs` tests, desktop C-AV rows, T2a, folderGrants F5 | existing |
| T-S2r | A1 | CG | localeParity with the 12 keys | lang files |

Fixtures follow MC-329:
- Rust uses `fake_provider.rs` (built like externalstorage), FakeTree and the `tests_plugin.rs` rig provider, whose rows are built with its existing producers.
- The page uses real `saf:`+32 lower-hex canons, record v1 as `putFile`/`bindFolder` write it, and pick answers in the native `{cancelled, canon, label, kept}` shape.

## Mutants to kill
| id | mutation | killer |
|---|---|---|
| M28, M35-M38, M61 | as PLAN r3/r4 | as PLAN |
| M-S2-1 | gone flag ignored | T-S2n (d) |
| M-S2-26 | post-call recheck dropped | T-S2n (b), (c), (e); T-S2x (2) |
| M-S2-27 | the body's `Ok` wins over the recheck's `Err` | T-S2n (b); T-S2x (2) |
| M-S2-3 / 4 | reconcile unbinds on root-revoked / io | T-S2c |
| M-S2-5 | reconcile deletes journal entries | T-S2c |
| M-S2-6 | Android restore clear skips forgetAll | T-S2a2 |
| M-S2-7 | Android restore clear calls revokeAllFolderGrants | T-S2a3 |
| M-S2-19 | restore clear treats folder-unsupported as failure | T-S2a2b |
| M-S2-28 | Android restore clear gated on `folderAvailable()` | T-S2a2 (unset leg) |
| M-S2-8 | write tools for `saf:` | T-S2g |
| M-S2-9 | `folderBackend.pick` drops `replacing` | T-S2h; T-S2h2 (1) |
| M-S2-10 | Android pre-pick retain skipped | T-S2m L1 |
| M-S2-18 | pre-pick retain sent regardless of `kind`/`sealed` | T-S2m L2, L4, L5 |
| **M-S2-32** | `recordInStep` (or the pick step) tests `state.mode` before awaiting the read (the r2 order) | T-S2m L2, L3 |
| **M-S2-33** | `WorkspaceManager` calls `pickWorkspaceFolder()` without the workspace id | T-S2k2 (a)-(c) |
| **M-S2-34** | `pickWorkspaceFolder` sends no `replacing` (ignores the binding) | T-S2h2 (1); T-S2k2 |
| **M-S2-35** | `replacing` sent for a canon that is not `saf:`+32 hex | T-S2h2 (3) |
| **M-S2-36** | `plugin::pick` passes `None` to `authority.pick` | T-S2y |
| **M-S2-37** | `discardPickedFolder` narrows from a `memory` record | T-S2k `memory` leg |
| **M-S2-38** | load reconcile writes after a seal set during its checks | T-S2c seal leg |
| **M-S2-39** | load reconcile not wrapped (a write throw rejects the load) | T-S2c E4 leg |
| **M-S2-40** | `forgetAllFolders` without the transport guard | T-S2t2 windows leg |
| M-S2-11 | measure release registered or compiled without the measure cfg | T-S2w; a non-measure host `cargo check` also fails |
| M-S2-12 | root-revoked tag back to no-folder | T-S2f |
| M-S2-13 | root-revoked removed from RESOLVE_ABORT_CODES | T-S2d |
| M-S2-14 | `canonLeaf` shown for `saf:` (bound or missing) | T-S2j |
| M-S2-15 | check skipped before the tree call | T-S2o; T-S2x (4) |
| M-S2-16 | adapter lower-cases names | T-S2b |
| M-S2-17 | boot gate stays desktop-only | T-S2a4 |
| M-S2-29 | Android refusal texts used on desktop | T-S2l desktop jsdom leg |
| M-S2-30 | `drive-root` falls to the desktop text on Android | T-S2l |
| M-S2-20 | `forgetAllFolders` skips the native forget_all | T-S2t, T-S2u |
| M-S2-21 | record written after a failed forget_all | T-S2t2 |
| M-S2-23 | control skips the confirm | T-S2u cancel leg |
| M-S2-24 | control rendered on desktop | T-S2u desktop leg |
| M-S2-25 | `forgetAllFolders` deletes journal entries | T-S2t |
| M-S2-31 | pick refusal `not-saved` mapped to the io text (or the reverse) | T-S2l |

Mutants run in scratch copies under %TEMP% only: `node vitest.mjs` for the page, and Rust mutants with `cargo test` in a scratch copy. M-S2-2 stays withdrawn (r2). The Android-only `commands.rs` pass-through of `replacing` is `cfg(android)` and not host-compiled. Its evidence is D-10 step 4 (DX on the device). T-S2y covers the host-compiled `plugin::pick`.

## Device rows (Note 9 pool only, synthetic data, Fold 7 never touched, never list user folders)
Build: measure APK (the picker starts inside `/sdcard/RisuSafSelftest`, MC-14134).
- Fixture, pushed by adb: `a.txt`, `Foo.txt`, `foo.txt`, `.env`, `.ssh/x`, `sub/b.md` (contains `needle`), and `a%2Fb.txt` (recorded if the provider refuses the name).
- The picker is driven only by `guard pick --confirm folder --folder RisuSafSelftest` (MC-14262; live-checks.md). Provider calls use the plain-fetch mock.

| row | steps | pass | stop / inconclusive |
|---|---|---|---|
| D-9 bind | Workspace → Choose → guard pick | "Folder on this phone" + label RisuSafSelftest; reload keeps it | guard exit codes per live-checks.md; any picker screen outside the fixture → stop and release the lease with `--clean` |
| D-9b read | Utility and Hybrid: list, read `sub/b.md`, search `needle`, read `a%2Fb.txt` | correct entries; `.env`/`.ssh/x` absent; `Foo.txt`≠`foo.txt`; no write verb. DX: the same row on a base 8262c0059 APK shows no folder section | write tool offered → FAIL, stop |
| D-9c floor | read `.env`, `.ssh/x` by name | floor refusal | content returned → FAIL |
| D-10 revoke mid-call | (1) push `bulk/` (2000 synthetic 1 KiB files in 20 dirs);<br>(2) force-stop, relaunch, confirm the binding shows (fresh process, no picker grant);<br>(3) via CDP, search `zzz`; at +300 ms invoke `saf_measure_release{canon}`; record search start, release return and search end;<br>(4) run start after the release;<br>(5) Choose → guard pick of the same folder | (3) the release returned before the search ended, and the answer is folder-missing with no entries;<br>(4) the folder-missing toast, and the binding kept;<br>(5) the CDP log shows `folder_pick` args with `replacing` = the bound canon; the folder re-binds with no overlap text (the device leg of N2 and the `commands.rs` pass-through).<br>DX: search time over `bulk/`; whether a provider call fails after the release | the search ended before the release returned → INCONCLUSIVE; **a release-return-to-search-end gap under 50 ms → INCONCLUSIVE (E2)**; re-run at +100 ms, up to 3 runs, then report. Entries shown after a release that returned ≥50 ms before the search ended → FAIL |
| D-11 restore | .rtb backup, then restore (CDP file chooser, MC-10710) | not-bound view; `saf_measure_release` on the old canon returns 0; Choose works | no CDP route → NOT RUN |
| D-12 Forget all folders | bound folder → Forget all folders → confirm (CDP tap) | not-bound view, label cleared, probe count 0; Choose opens the picker and re-binds. The unreadable-store leg is NOT RUN by design (no hand-editing of app state); T-S2u/T-S2v cover it | picker outside the fixture → stop |
| D-14 | Auto Backup via bmgr | DX, as PLAN | |
| N1 (#349/#1269) | superseded by D-9/D-9b | recorded in the PR device rows | |

## Risks and trade-offs
- **Each pick reads the record once more on Android.** One store read per Choose buys S2-I6 by construction.
- **A read that fails in the pick step sends no retain and no `replacing`.** Re-picking the workspace's own folder can then be refused `overlap`, with the overlap text. This fails closed, the page shows the unwritable notice, and the next launch with a readable record works. This is accepted over guessing a canon from memory or the view.
- **Each Android read costs one more check:** a store read, the persisted list and a root query. This buys S2-I1 for revocations the provider never reports, and for root removal.
- **`row_of` lists the parent for each open** (`plugin.rs:291-300`), so a large `read_many` repeats listings. D-10's DX timing measures this; revisit only if the walk budget truncates on the Note 9.
- **Every consent read waits behind the load reconcile.** It waits up to `CALL_WAIT` per check, run concurrently. Accepted: a hung plugin already blocks every folder call.
- **An orphan row from a pick answer after a `memory` discard** stays until the next load retain. It is fail-closed: at worst an `overlap` refusal.
- **Forget all folders replaces a newer-version native store** (accepted by MC-14735) and releases every tree grant.
- **Synthetic identity:** a same-name recreated folder counts as the same folder (MC-13157).

## Finding dispositions
Round 2 (G1r2):

| finding | disposition | where |
|---|---|---|
| N1 | ADDRESSED by mechanism change. The retain's go decision and set come from one `StepRecord` computed after the step's read (`recordInStep`), so the r2 order cannot be written without mutating the helper. A test leg makes the second read throw; another makes it undecodable. Mutant M-S2-32. S2-I6 reworded to cover `discardPickedFolder` too | Mechanism reconsidered; items 10, 11, 13; S2-I6; T-S2m L2/L3; M-S2-32, M-S2-37 |
| N2 | ADDRESSED. `replacing` = the picking workspace's honoured canon, read from the record in the pick step by workspace id; the UI passes `selected.id` at both call sites and never a canon, label or leaf. The bound, missing and held views are all covered. Host RR T-S2h2 (red at 8262c0059), jsdom T-S2k2 (red against the r2 design), rig T-S2y, device D-10(5). Call-site mutant M-S2-33 | Mechanism reconsidered; items 5, 11, 12, 19; S2-I8; A4; T-S2h2, T-S2k2, T-S2y; M-S2-33/34/35/36 |
| E1 | ADDRESSED: `plugin::read` entry obtains the transport before the closure; `make` is infallible; files corrected | items 2, 3; Expected files |
| E2 | ADDRESSED: 50 ms near-tie INCONCLUSIVE rule | D-10 |
| E3 | ADDRESSED: transport guard (`unsupported`); `dropped` and in-memory state specified for both outcomes; UI clears the dropped labels and shows no text for `persisted:false` (`removeFolder` parity, `WorkspaceManager.svelte:546-551`) | items 14, 20; T-S2t2, T-S2t3, T-S2u; M-S2-40 |
| E4 | ADDRESSED: the reconcile never throws; leg plus mutant | item 9; T-S2c; M-S2-39 |
| E5 | ADDRESSED: the undo sentence is dropped from the S2 draft and flagged for the ui-copy pass; M-S2-27 reworded | item 21; Mutants |
| Non-blocking (host-test the read composition) | ADDRESSED: T-S2x on the `tests_plugin.rs` rig | T-S2x |
| Simpler path (advisory) | Considered. Option (a) rejected (it trusts memory over the store); option (b) rejected (orphan-pick row; `PLAN.md:402`). The chosen (c) removes the failure class, as the advisory asks | Mechanism reconsidered |

Round 1 (G1r1), as accepted by G1r2:
- F1, F3, F4, F5 and E1-E7: CLOSED (G1r2 closure table). The text is carried unchanged except where N1/N2 required edits.
- F2: superseded by N1 above.

## Premises
| premise | status | evidence |
|---|---|---|
| `honouredInStep` empties `state.bindings` and flips to `unwritable` on a failed or undecodable step read | REOPENED, held | `folderConsent.ts:105-112, 144-166` |
| `reconcileAllowSet` tests the mode and reads the bindings in one synchronous run | REOPENED, held | `folderConsent.ts:249-255` |
| `narrowSet` tests the mode after its caller's read | REOPENED, held | `folderConsent.ts:261-268, 405, 329` |
| `pickWorkspaceFolder` takes no argument; the pick runs outside the chain | REOPENED, held | `folderConsent.ts:462-472` |
| Choose knows the workspace id; it calls `pickWorkspaceFolder()` twice with no argument | REOPENED, held | `WorkspaceManager.svelte:486-499, 808` |
| the missing view keeps only `leaf`; its canon came from `getFolderConsent` | REOPENED, held | `WorkspaceManager.svelte:334-338, 380-390` |
| `root-revoked` → missing view, `not-consented` → not-bound held | REOPENED, held | `folderGate.ts:331-342`; `WorkspaceManager.svelte:387-393` |
| `check_pick` excludes only the row whose key equals `replacing` | REOPENED, held | `refuse.rs:112-115` |
| `Authority::pick` answers `invalid` for a malformed `replacing` and reuses the key and row on a same-tree re-pick | REOPENED, held | `authority.rs:254-302`; `key.rs:77-85` |
| a native pick writes its row before any page bind; the plugin pick has no timeout | REOPENED, held | `authority.rs:287-302`; `plugin.rs:553-567` |
| `plugin::pick` passes `None`; `blocking`, `state_of`, `transport()` are private to `plugin.rs` | REOPENED, held | `plugin.rs:520-547, 556-568` |
| the rig provider keeps a persisted list and `root_gone`; it has no `list` verb yet | REOPENED, held | `tests_plugin.rs:432-511` |
| `AndroidTreeIo::new(link, authority, tree_doc_id)`; lists via `VERB_LIST`; `root` checks the persisted R+W list | REOPENED, held | `plugin.rs:259-269, 317-356` |
| `memoryByteStore.failRead` is a per-key function hook | REOPENED, held | `memoryByteStore.ts:38-39, 58-63` |
| fake wire records `{cmd, args}` per `folder_*` call | REOPENED, held | `folderWire.ts:55-79` |
| `removeFolder` shows no text for an unpersisted unbind | REOPENED, held | `WorkspaceManager.svelte:538-560` |
| `checkRoot` never rejects | INHERITED FROM G1r2 | `folderBackend.ts:293-301` |
| retain/forget refuse on an Unparsable/Newer store; only forget_all replaces it | REOPENED (r2), held | `authority.rs:78-85, 164-229` |
| `folder_forget_all` reaches Authority on Android | REOPENED (r2), held | `commands.rs:533-536`, `plugin.rs:578-580` |
| `check` reads the persisted R+W list; a mid-walk removal yields NotFound, not Missing | REOPENED (r2), held | `authority.rs:234-250`; `plugin.rs:138-156, 283-308` |
| FakeTree inject is persistent per verb, with no call-count option | INHERITED FROM r2 (G1r2 confirmed) | `fake.rs:92-109` |
| restore clear desktop-only native calls; follows transport | INHERITED FROM r2 (G1r2 confirmed) | `folderConsent.ts:528-590` |
| boot gate seam, `RESOLVE_ABORT_CODES`, `folderApproval`, `advertisedFor`, F19, measure cfg precedent, `%2F` test | INHERITED FROM r2 / SIZING (G1r2 confirmed) | G1r2 closure table |
| walk caps, floor, `read_many` abort rule | INHERITED FROM SIZING | `walk.rs` |

Split (Kind: scope cut proposal, for the Orchestrator):
- S2a: the Rust read half, the read entry, `pick` replacing and the measure hook (opus Gate 2). S2a alone advertises nothing, since `folderAvailable` stays false.
- S2b: page, control, UI, copy and locales (opus Gate 2); closes #1920 and #2593.

One PR (~1,500-1,850 lines INF) is also defensible.

## Open items
- No open product question. OQ-1..3 were closed by MC-14730, MC-14735 and MC-14733. The forget-all `persisted:false` UI follows the existing `removeFolder` behaviour, so no new ruling is needed.
- OI-1: S1a device rows D-1..D-7, D-4b and D-4c are still owed (SH). D-9..D-12 assume the S1a pick path works on the Note 9.
- OI-2: the draft copy (12 keys) needs the `ui-copy` pass and the translator for 7 locales. The MC-13158(2) wording is fixed by MC-14735.
- OI-3: senior-advisor not expected. There is no format change, and each half is reversible. The Orchestrator confirms. A third substantive reject requires advisor escalation before r4.
- OI-4: every RR and every "red against the r2 design" claim is DESIGNED, NOT DEMONSTRATED. The implementer runs T-S2h2 (1) at 8262c0059, and T-S2m L2/L3 and T-S2k2 against M-S2-32/M-S2-33, in a scratch copy, and records the failures.

Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf2\S2_PLAN_r3.md` (this file). No repository writes. No commands beyond read-only `git log`/`git status`/`Get-Item` were executed.

## Orchestrator dispositions after Gate 1 round 3 [EDITORIAL] (binding on implementation)

- R3-E1: take the preferred correction. `plugin::pick` checks `key_of_canon` on `replacing` before `precheck_store` and answers `invalid` without opening the picker; T-S2y leg 3 stays as written (zero `pick` calls).
- R3-E2: in T-S2k2 legs (b) and (c), the stateful fake's `native.pick` sets `native.checkRoot = { ok: true }` when it answers SAF_A.
- R3-E3: the amended R4 Android store2 leg (T-S2a5) binds a `saf:` + 32 hex canon, so it expects both `folder_retain` and `folder_check_root`.
- R3-E4: T-S2m L5 expects the slice `[['folder_forget_all'], ['folder_pick']]` with `replacing: SAF_A`; item 11.4 reads "the pick goes on without `replacing`"; the T-S2c E4 leg asserts `getFolderConsent('w1')` resolves to the canon.
- Delivery: S2a and S2b ship in one PR on `claude/saf2` (one ticket, one PR), implemented S2a first, then S2b, with one opus-reviewer Gate 2 over the whole diff. The PR carries `Closes #1920, closes #2593`.
- Every regression reproducer marked RR must be shown red at 8262c0059 (or against the named stub) before the fix, with the command and output recorded in the implementation report.
