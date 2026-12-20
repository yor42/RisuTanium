PROCEED with store v1 and transport T1, after six small plan amendments (A1-A6) made before any S1a code; none needs a new mechanism, two touch maintainer-facing behaviour and are flagged.

# #1920 S1a senior-advisor challenge: store format v1 and transport T1

Date 2026-12-20. Trigger: standing use (expensive-to-reverse plan before implementation). Read-only; nothing run on a device; no code executed.

## Summary

- Neither part needs a different mechanism. Both are cheaper to reverse than the dossier assumes, with one exception: the **key derivation**, because keys leave the store (page binding record, undo journal) and those copies travel in backups.
- **Blocking caveat (stale dossier):** PLAN and SIZING were written at `8b8335347`. The worktree is at `c482f7915`, 294 commits later, and #410's `sync_folder` module now exists on main. SIZING §5 ("no `sync_folder` path on origin/main") is contradicted. Every `file:line` cite in PLAN for `folder_fs/*`, `lib.rs` and the wire-code list must be re-anchored, and the `TreeIo` table must be checked against the real `SyncSink` trait, not `410/DESIGN.md`.
- Amendments: A1 codec uniqueness and structural-only validation; A2 frozen key derivation; A3 identity-based grant compare and release; A4 read-failure state split (maintainer copy question); A5 bounded waits and reply rules on the plugin seam; A6 plugin registration must not be able to stop app start.

Scope read: `Agents/stages/1920/{STAGE_HANDOFF,SIZING §3-8,PLAN r4 + r3}.md`, MC-13150..13159, `src-tauri/Cargo.lock`, `src-tauri/{build.rs,Cargo.toml,capabilities/android.json}`, `src-tauri/src/{lib.rs:884-1008, folder_fs/held_file.rs, folder_fs/floor.rs, sync_folder/{mod,record}.rs}`, grep of `sync_folder/{sink,pick}.rs` and the app Kotlin tree, and registry sources at the lock pins: tauri 2.12.7, wry 0.57.4, tao 0.37.3, tauri-runtime-wry 2.12.5, jni 0.21.1, tauri-plugin-fs 2.6.0, tauri-plugin-dialog 2.8.1. Registry root below is `R = C:\Users\yor42\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f`. Not read: `Plugin.kt` in full, `MainActivity.kt`, `roots.rs`, `grants_file.rs`, `durable_write.rs`, `folderConsent.ts`, `folderUndo.ts`, AOSP sources (not on this machine).

## ROOT CAUSE (where the cost of reversal really sits)

1. **Store file: low reversal cost.** Android refuses a lower versionCode over a higher one, so a later build is the only reader of what an earlier build wrote (INF, platform rule). A v2 is "read v1, write v2 at the next write" through the same durable replace; even the file name could migrate. The "newer `v`" branch is unreachable in production on Android. Strict v1 with `deny_unknown_fields` is therefore safe. The real cost of a v2 is process (a critical-contract review and a migration test), not data risk.
2. **Key derivation: high reversal cost.** The key is copied into the page's `consent/folder-bindings.json` canon and, hashed, into the undo journal (PLAN:406, 418). Those travel through Auto Backup and outlive forget and re-pick (MC-13157, MC-13159). The re-pick match depends on re-deriving the same hex in every later build.
   - OBS: the derivation calls `fold_key`, which is `s.to_lowercase().replace('ς','σ')` in `folder_fs/floor.rs:11-13`. It is owned by the floor rule and its output depends on the Rust toolchain's Unicode tables.
   - INF: a floor-motivated edit of `fold_key`, or a toolchain bump that adds a case mapping, silently re-keys trees. Nothing in the plan pins the derivation with fixed vectors (T-A1 covers the codec, not the hash output).
3. **Transport T1: low reversal cost, if the seam holds.** Nothing about T1 is persisted. It sits behind `saf_tree/plugin.rs` and `TreeIo`. A later move of the I/O verbs to direct JNI touches one Rust module and the Kotlin shell.
4. **T1's page barrier is real (verified).**
   - OBS `R\tauri-2.12.7\src\webview\mod.rs:2080-2109`: any `plugin:` command with no resolved ACL is rejected before `run_plugin_invoke_handler` (:2121) and before the mobile forward (:2147).
   - OBS `src-tauri/build.rs:1-3`: bare `tauri_build::build()`, so no permission identifier for `saf-tree` exists at all; a capability cannot name it without a build.rs change.
   - OBS `R\tauri-2.12.7\mobile\android\...\PluginManager.kt`: no `@JavascriptInterface`; `runCommand` (:188-204) is reached only through JNI.
5. **T1's weak side is liveness, not security.** See MISSED INSIGHT 4-6.

## MISSED INSIGHT

1. **LO-3 is wrong about needing a `v` bump, and wrong about the trigger.**
   - OBS `sync_folder/pick.rs:138-145`: the desktop sync pick does not refuse a folder that overlaps a workspace root; it answers `Picked { overlap: true, .. }` as a warning. So on desktop one tree can be a workspace folder and the sync folder at once.
   - OBS PLAN:382, 411: Android refuses overlap across every `use`, and the codec demands file-wide unique keys.
   - INF: #410's Android stage then either diverges from desktop (a product decision) or needs two rows on one tree. Under the planned codec the second case makes the whole store Unreadable. Making codec uniqueness the pair `(use, key)` from day one removes the forced bump; pick's overlap policy stays as planned and can change later with no format change. The release rule "no remaining row of any `use` names the tree" (PLAN:393) already handles a shared grant.
2. **The codec validates semantics that belong to the honour rule.** PLAN:411 requires `treeDocId` to contain `:`. That is the externalstorage shape. LO-1 (other providers) would need a v2 only to relax that check (INF: other providers' document ids need not contain `:`). Structural checks in the codec, per-authority shape in the honour rule (a row failing it is kept, not honoured, like an unknown `use`).
3. **Tree URIs are compared and released by string in the OS, but the store keeps decoded identity.** The row holds `authority` + `treeDocId`; Rust rebuilds the URI with its own encoder (PLAN:315-321). INF (AOSP not read here): the URI-grant service matches a release against the stored grant by `Uri` equality, which is string equality. If a picker ever returns a spelling that differs from Rust's encoder, the rebuilt URI releases nothing and the grant outlives its row, silently (I-4). The S0 phone's DocumentsUI probably matches the encoder, so tests pass and the gap appears on another OEM or OS version.
4. **Every non-picker verb waits without a limit while holding the authority lock.**
   - OBS `R\tauri-2.12.7\src\plugin\mobile.rs:349`: `run_mobile_plugin` is `rx.recv().unwrap()`, no timeout. The sender lives in `PENDING_PLUGIN_CALLS` (:507-511), so a lost reply never unblocks it.
   - OBS `R\wry-0.57.4\src\android\binding.rs:275-286`: the main-looper pipe callback unregisters itself for good when any message handler returns a JNI error. OBS `main_pipe.rs:26, 121-131`: the queue is `bounded(8)` and `send` blocks when full.
   - OBS `PluginManager.kt:212-227`: the try/catch covers only the synchronous `invoke`. An exception on the plugin's own executor after the `@Command` returned produces no reply (or kills the process if uncaught).
   - INF: any of these turns into "every folder command hangs forever behind one mutex", not an error. The same envelope already carries `app_data_dir()` (OBS `path/android.rs:68-74`) and FsPlugin, so this is not a new class of failure; putting a process-wide lock behind it is new.
5. **A reply the JNI glue cannot decode aborts the process.** OBS `mobile.rs:86, 91`: `env.get_string(..).unwrap().to_str().unwrap()` then `serde_json::from_str(..).unwrap()`, inside the JNI response function. OBS `R\jni-0.21.1\src\wrapper\strings\ffi_str.rs:33-34`: `JNIStr` derefs to `CStr`, so `to_str` is strict UTF-8 over JNI modified UTF-8. INF: a listing row whose display name holds an unpaired surrogate (or a JSON `\uD800`-style lone escape, which serde_json rejects) crashes the app on every list of that folder. Display names with ordinary emoji already cross this channel today through `getFileNameFromUri` (OBS `PathPlugin.kt:35-42`), so the common case is fine; the malformed case is unprobed.
6. **The main looper is shared with the WebView's UI work.** S0's 2-3 ms hops were measured in a spike harness. INF: on a Note 9 during a streaming render, each hop waits for the UI thread. `check` runs on every call and makes at least two hops (persisted list, root query; PLAN:400). P-7 as written does not say "under UI load".
7. **Release builds are minified.** OBS `gen/android/app/build.gradle.kts:105` `isMinifyEnabled = true`. OBS `consumer-rules.pro:19-29`: R8 keeps a `@TauriPlugin public class`, its `@Command public` methods, `@ActivityCallback` methods and `@InvokeArg public` classes, nothing else. INF: a non-public command, or a reply class serialised by Jackson without `@InvokeArg`, works in debug and fails in release.
8. **A failed plugin registration can stop the app from starting.** OBS `mobile.rs:208-287`: `register_android_plugin` returns `Err` on a class lookup or JNI failure. OBS `lib.rs:966`: plugin setups run inside `Builder::build`. INF: returned from the plugin's setup, that error fails the build of the app that holds the user's live data (MC-350).
9. **`.sync-folder.json` treats a failed read differently from an unreadable record.** OBS `sync_folder/record.rs:79-92, 291-314`: `ReadFailed` is its own state; pick never rewrites over it. PLAN:398, 412 folds every non-`NotFound` read error into Unreadable, and the MC-13158(2) copy then tells the user to "Use Forget all folders first". INF: a transient error (for example descriptor exhaustion) would steer the user into destroying good bindings.
10. **One activity-result slot is shared by every plugin.** OBS `PluginManager.kt:51, 152-155`; DialogPlugin uses it too (OBS `DialogPlugin.kt:82, 214`). INF: a second launch replaces the callback, so the saf callback can be invoked again with a result from another launch. This is contained today because Kotlin takes nothing in the callback (PLAN:373) and a resolved id is dropped (OBS `mobile.rs:101-108`). It stays contained only while the callback has no side effect.

## RECOMMENDED STRATEGY

Keep T1 and store v1. Amend the plan (designer delta, then the normal Gate 1 route for the changed critical contracts) with:

- **A1 Codec.**
  - Uniqueness is over `(use, key)`.
  - The codec checks structure only: types, lengths, hex form, `use` pattern. The `<volume>:<path>` shape moves to the honour rule for the externalstorage authority.
  - The codec never recomputes a key from a row. The stored key is authoritative.
- **A2 Key.**
  - Give the derivation its own frozen fold function inside `saf_tree`, not `floor::fold_key`. State that it never changes; a different rule would be a new, separately named derivation.
  - Add a domain-separation prefix to the hash input (a fixed tag line before `authority`).
  - Pin it with golden vectors (inputs to exact hex), including non-ASCII case pairs and final sigma, as a compatibility guard. A toolchain or Unicode change then fails CI.
  - On a pick, find an existing row for the same tree by comparing identity first and reuse its stored key; derive only for a tree with no row.
- **A3 Grants by identity.**
  - Take with the picker's exact string.
  - Compare "is it persisted" on decoded `(authority, treeDocId)`.
  - Release by enumerating the persisted list and releasing each exact entry whose decoded identity matches. Never release a rebuilt URI.
  - Limit the sweep and `forget_all` to tree-form grants, and record the rule: this store is the only registry of persisted tree grants in the app. OBS: no other `takePersistableUriPermission` exists today (grep over `src-tauri` app Kotlin and Rust, and the dialog and fs plugin Kotlin: 0 matches outside the plan).
- **A4 Read failure (maintainer question, see below).** Split ReadFailed from Unparsable/Newer as `record.rs` does. ReadFailed answers `io`, runs no sweep, writes nothing.
- **A5 Plugin seam rules** (all inside `saf_tree/plugin.rs` and the Kotlin shell):
  - Bounded wait on every non-picker verb. The worker that makes the blocking call adopts any descriptor before handing it on, so a reply that arrives after the caller gave up is closed, not leaked. A timeout on take or release is treated like a crash window (the sweep covers it).
  - Kotlin: every executor task is wrapped so that it resolves or rejects exactly once, for every Throwable.
  - Kotlin: every reply is plain ASCII JSON. Names cross in an ASCII-safe encoding; a name that is not well-formed Unicode is reported as an unrepresentable entry, never passed raw.
  - The `@ActivityCallback` stays free of side effects.
  - Keep the Kotlin verbs in a plain class that the `@TauriPlugin` class only forwards to, and keep Tauri plugin types out of everything but `plugin.rs`. That is what keeps a later JNI route for the I/O verbs cheap.
- **A6 Registration.** A failed `register_android_plugin` is caught in the plugin's setup and stored as "unavailable"; folder commands then answer `folder-unsupported` or `io`. The app starts either way. Use the application context, not the first Activity, for the resolver and the no-backup path.

Optional, cheap now and awkward later: put the store in its own subdirectory of `noBackupFilesDir` (the root already holds `exit-record` and `sched`, OBS `ExitRecorder.kt:33`, `SchedFiles.kt:6`), and give it a name that does not say "folder", since #410 will share it. MC-13155 fixes the directory, not the file name (SIZING:125 says "for example").

**For the maintainer (product, not decided here):**
1. A4: when the store cannot be read this time (not corrupt, not newer), should the pick say "try again" instead of the MC-13158(2) "Use Forget all folders first"? Recommended: yes.
2. For #410's Android stage, not S1a: may the sync folder be the same as, or overlap, a workspace folder on Android as it may on desktop? A1 only keeps the format from deciding this.

**T2 or another route.** T2 (direct JNI) is not safer for the page boundary; T1's is already structural. T2 is better on liveness and latency, because it needs neither the main looper nor the wry pipe. It costs hand-written attach, class-loader and exception code, plus picker plumbing in `MainActivity.kt`, which the plan keeps untouched. A hybrid (picker and control verbs through the plugin, read/list verbs through JNI) is the natural fallback and stays cheap under A5's last rule. Do not build it now.

**First thing that breaks (ranked, INF):**
1. A hung or very slow verb behind the authority lock on a busy UI thread (insights 4, 6).
2. A release-only failure from R8 (insight 7).
3. A process abort on a malformed name in a listing (insight 5).

## NEXT INVESTIGATION (decidable branches)

| # | Observation needed | Branch |
|---|---|---|
| N1 | Re-open at `c482f7915`: `sync_folder/sink.rs:448-476` (`SyncSink`: list, create_temp, append, truncate, sync_all, publish, read_range, delete_if_size, delete_stray_if_size, sync_dir, free_bytes, capability) against the `TreeIo` table; `folder_fs/mod.rs` code list against T-A19's order; every PLAN cite into `folder_fs/*` and `lib.rs` | All map: note it in the delta. A `SyncSink` method with no `TreeIo` verb: add the verb to the table now (not persisted, cheap) |
| N2 | P-7 extended: round-trip time of one verb while the WebView renders a streaming reply on the Note 9; 1000-entry list; `check` cost per call | Median and tail acceptable: T1 stands. Tail in the hundreds of ms: cache the per-call `check` result for the length of one command, or move read/list verbs to JNI (hybrid) |
| N3 | Device probe through the real reply path: list a directory holding names with an emoji, U+2028, and (if a file can be made) an unpaired surrogate | No crash: record it. Crash or mangled name: A5's ASCII-safe reply rule is mandatory before S2 |
| N4 | P-row: compare the picker's result string with Rust's rebuilt tree URI, and release a rebuilt-but-differently-spelled URI on the device | Release fails or is a no-op: A3 is confirmed as required. Release works: A3 stays as the safer rule, at no cost |
| N5 | D-1, D-3 and P-7 on a release-minified build | Fails only in release: fix visibility or keep rules before merge |
| N6 | First on-device `write_durable` in the no-backup directory (the non-Windows path, OBS `held_file.rs:325-362`, has only run on desktop Unix): success and the directory-flush result | `Err`: stop, the store cannot be written; `Ok(false)`: accepted as the plan says |
| N7 | With the plugin class name deliberately wrong in a scratch build: does the app start? | Starts with folders unavailable: A6 holds. Does not start: A6 is not implemented yet |

## DO NOT

- Do not add an `InlinedPlugin`/permission manifest for `saf-tree` to `build.rs`, and do not name it in any capability. Its absence is the structural half of the page barrier (OBS `build.rs:1-3`, `webview/mod.rs:2080-2109`).
- Do not let the codec recompute or verify a key. A fold change would then make every existing store Unreadable after an update (MC-350).
- Do not derive keys through `floor::fold_key`. It belongs to another rule and is free to change.
- Do not release or compare a rebuilt tree URI string (insight 3).
- Do not put a timeout on the blocking call by dropping its future or receiver while a descriptor reply may still arrive; OBS `mobile.rs:306-316` drops a late reply, and the descriptor in it would leak.
- Do not enter an authority section, or wait on any plugin verb, from the main thread (already in r4; restated because A5's worker must not be the main thread either).
- Do not give the activity callback any side effect (insight 10).
- Do not build T2 or the hybrid now, and do not add in-memory binding state to cover a slow store (MC-13158(5) already rejected that).
- Do not treat the plan's line cites as current (Summary).

## UNCERTAINTY

- INF, AOSP not read: grant matching by exact `Uri` string on release; `detachFd` on a write-mode descriptor firing the provider's close listener at detach rather than at close (bears on S1b's scan timing, already P-8); ART's encoding of supplementary and unpaired surrogates in `GetStringUTFChars`; `IoUtils.acquireRawFd` clearing the fdsan owner.
- INF: case-fold mismatch between the derivation and the real file system (sdcardfs, f2fs casefold). Over-folding can give two distinct non-ASCII-case folders one key; the overlap rule then refuses the second, and their undo history would merge. This sits inside MC-13157's accepted limit but is not named there.
- Not verified here: that `MainActivity.onActivityResult` forwards a tree result to the registry (PLAN R4; gate-checked, not re-read); the full `Plugin.kt`; whether the Rust app survives the last activity's destruction (OBS `lib.rs:1143-1144` allows every exit request). `main()` runs once per process (OBS `tao-0.37.3 ndk_glue.rs:331-379`, `WryActivity.kt:26-33`), so managed state is one per process, as r4 assumes.
- The persisted-grant cap stays unverified (handoff). A1-A6 do not depend on it.
- No command evidence in this report: every claim is a source read or an inference, none an execution.
