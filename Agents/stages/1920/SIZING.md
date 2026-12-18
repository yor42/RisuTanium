# #1920 sizing, revision 2 (post-S0): Android SAF folder workspaces and the shared SAF tree primitive

Refs #1920 (no closing keyword), #2126 (S0 spike, closed), #410 (sync folder), #2150 (Hybrid v2). Docs only; no application code. Input: origin/main 8b8335347 (2026-12-18). Session `claude/saf1920`. Revision 1 (pre-spike, `claude/size1920`, origin/main c7b5cf164) is superseded by this file; its content is kept where still true and its line numbers are corrected.

Evidence labels: **MEASURED** = a device row of the S0 spike (`Agents/Findings-2026-12-16-saf-tree-spike.md`, row IDs F-, B-, R-, N-, W-, G-), Note 9 SM-N960N phone 1, Android 10 (SDK 29), `externalstorage` provider, one run each unless the row states more. **OBS** = read in source or a record at the cited place at 8b8335347. **INF** = inference, not verified. **UNMEASURED** = needs a device row, named where it is settled. Investigator reports (scratch, not committed): `%TEMP%\risu-b715\saf1920\saf1920-A.md` (Android boundary), `-B.md` (D1 grant model), `-C.md` (#410 and records); each load-bearing claim used below was spot-checked by the session at the cited line.

## 0. Bottom line

- S0 answered the grant model, bind refusals, confinement and the cost model with a **GO** (MEASURED, F-1..F-6, B-1/B-2, G-1..G-6, R-1..R-16). Three items it was asked for stayed open and were carried into S1 by the #2126 closing comment (OBS): JNI versus JS round trip, maximum persisted grants, revoke from Settings. #410 adds three more it did not measure: ranged read at an offset, truncate to an arbitrary length, free space (OBS: 410 `DESIGN.md:485`, `-C.md` 8, 4, 12).
- The primitive both tickets need is a **native SAF tree adapter with a Rust-owned authority**: pick, persisted-grant lifecycle, list, stat, ranged read, exact-name create, write modes, truncate, sync, exact-name rename, move, file-only delete, free space. #410's `SyncSink` (a method list only, no signatures yet: OBS `Agents/stages/410/DESIGN.md:476`) and #1920's folder backend both sit on it; neither adds its own picker or grant store.
- The desktop authority (roots allow set, Hybrid v2 D1 grants) is path-text and inode keyed and cannot host a SAF root as-is (OBS, `-B.md` 2-3; `grants_file.rs:68-105` `deny_unknown_fields`). A SAF root is a new root class with its own Android-only native store; the platform-neutral top (tool names, grammar, floor, gate order, diff card, undo engine, run handles, rights) is reused.
- Stage plan: **S1a** primitive read half and grant lifecycle (with a probe step for the open device rows), **S1b** primitive write half, **S2** read-only workspace (first shippable), **S3** writes and undo, **S4** closeout. #410's Android sink consumes S1a+S1b later (MC-12979: Android after #1920). All Tier 2; S1a, S1b and S3 are critical-contract stages.
- Maintainer decisions: none were asked in revision 1's time (OBS, `-C.md` part 2: no #1920 MC after MC-11171). This session asked them after the grilling step; answers MC-13150..MC-13159 (section 10).
- New security prerequisite found while planning (MC-13158 item 1): once the app holds a tree grant, the existing page content-URI routes (`export_append::check_target`, the Android fs `open` verdict) would accept tree-form URIs into the bound folder and bypass the folder gate (OBS `picker-result-v1/uris.txt:2` is an accept row; `fs_boundary_tests.rs:500-510` runs accept rows through `check_target` and `export_append_b64`; `fs_guard.rs:89-107` checks only `foreign_content_uri`). S1a refuses them.

## 1. What the ticket promises

Issue #1920 (OBS, `gh issue view 1920`, no comments): an Android SAF tree pick (`ACTION_OPEN_DOCUMENT_TREE`, persisted URI permission) as the folder root, "behind the same gate, floor, deny rules, diff card and undo journal as desktop (#1614)". Open questions it names: permission persistence and revocation, the undo copy budget on phone storage, performance on the Note 9 floor, bindings after `.rtb` restore on another device. Tier 2, security surface, native plugin work; post-0.1.1, unscheduled (MC-11171).

Fixed by existing decisions (carry over; a change is a maintainer ask):

| Topic | Decision | Source |
|---|---|---|
| Scope | Real folders desktop Tauri only until this ticket; Android SAF is a later ticket; **a host-folder route on the Node server is rejected as a new remote file-access surface** (out of scope here) | MC-8003 (Maintainer-Context.md:46561-46563) |
| Tools | Separate `folder_*` tools; text only; MC-3373-style caps; keep line endings | MC-8006, MC-8007 |
| Binding | One folder per workspace, picked per device, never shared; overlap refused | MC-8004, MC-8008(1) |
| Backup | Record, `.rtb`, `.bin` keep a label only; after restore the folder is inert until re-picked (answers the ticket's restore question) | MC-8005 |
| Floor | Secret-name floor on every operation; nothing lifts it | MC-8002, MC-8009(1) |
| Prompts | Writes prompt every call; deletes never automatic | MC-7191 |
| Undo | Pre-image on overwrite/delete; 50 ops, 5 MiB per copy, 50 MiB total, 30 days, device-local, soft targets | MC-8000, MC-8001, MC-8008(2)-(11) |
| Hybrid | Same folder tools under Utility rules | MC-11880, MC-11883 |
| Hybrid v2 grants | D1 grant authority is desktop only (every desktop OS; Windows 11 is the acceptance platform, other desktops carry the MC-12800 residual); Android and web keep `folder-unsupported` | MC-12800; D1-DESIGN invariant 13 (`Agents/stages/hybrid-v2/D1-DESIGN.md:336`) |
| Sync folder | Desktop first, Android after #1920 | MC-12979 (`Agents/mc/fm410.md:64`) |
| Compat | Data a release-signed Android build saved is read in place by every later build; unreadable data kept | MC-350 |

Consequence (INF): #1920 brings **workspace folder bindings** to Android for Utility and Hybrid folder tools. Hybrid v2 per-assistant grants on Android stay out (MC-12800) unless the maintainer reopens that; nothing below depends on it. When D1-3 later moves Hybrid tools onto grants on desktop, Android Hybrid keeps the workspace path only; the S2 plan states this as a known limitation.

## 2. What S0 measured, and what it left open

| Area | Result | Label |
|---|---|---|
| Picker | `ACTION_OPEN_DOCUMENT_TREE` with read+write+persistable+prefix flags opens DocumentsUI, honours `EXTRA_INITIAL_URI`; two taps (confirm naming the folder, then a system allow dialog); returns `content://com.android.externalstorage.documents/tree/primary%3A<path>`, flags 195 | MEASURED F-1 |
| Grant persistence | Survives force-stop, app update (same key), reboot; release revokes at once (`SecurityException` on next call) | MEASURED F-2..F-6 |
| Bind refusals | On Android 10 the picker allows the volume root and Download (confirm enabled); the app must refuse them itself and release the grant | MEASURED B-1, B-2 |
| Confinement | Provider refuses parent, traversal, sibling, raw document URIs and creates outside the tree; a `..` that lands inside the tree resolves | MEASURED G-1..G-6, G-3 |
| Rates | create+1 KiB write about 19 ms/file; create cost grows with directory size (9.7 to 27.6 ms over 10k); list 80 us/entry; stat 2.3 ms; small read 1.8 ms; rename 32 ms; delete 65 ms; large write 140-200 MB/s with `sync()` | MEASURED R-1..R-15 |
| Names | Create and rename auto-suffix on conflict, case-insensitively; MIME can append an extension; `/ : ?` sanitised; `..` becomes `(invalid)`; 255-char cut | MEASURED N-5..N-9 |
| Write modes | `"w"` does not truncate; `"wt"` truncates; `"wa"` appends; `"rw"` in place | MEASURED W-1..W-3 |
| Atomic replace | Rename never overwrites; no atomic replace found (others untested) | MEASURED N-7, INF W-4 |
| Missing ids | Query of a missing document id throws `IllegalArgumentException` | MEASURED N-3 |

Left open (UNMEASURED; settled in S1a's probe step, section 8): JNI or plugin round-trip cost (spike judged it below noise, INF); maximum persisted grants; revoke from Settings; uninstall-only revoke; ranged read at an offset; truncate to an arbitrary length; free space through SAF; directory delete guard behaviour on a non-empty directory (R-11 shows recursion); secure-lock-screen boot; non-`externalstorage` providers; SD card; mid-write kill; two concurrent calls.

**Persisted grant cap (task item: verify).** Not verified in this session. The public API docs state no limit (OBS: Android SDK 37 sources, `android/content/ContentResolver.java` 3029-3094, no cap mentioned). The AOSP server constant (`UriGrantsManagerService`, believed 128 per app before Android 11 and 512 from Android 11, with oldest-first silent pruning) could not be read here: the SDK ships no server sources, and the controller does not allow a web-fetch dispatch role. **UNMEASURED/INF.** Design consequence that holds for either value: the app takes persistable grants nowhere else (OBS, `-A.md` Q4: no `takePersistableUriPermission` in `src-tauri/**` or `src/**`), one binding needs one grant, and a grant that disappears for any reason (eviction, Settings, uninstall) is handled as revocation (section 7). S1a pins the constant from AOSP source (a maintainer-approved fetch or a source checkout) or reads `getPersistedUriPermissions().size` after a scripted run of picks.

## 3. Android native boundary today (OBS unless marked; `-A.md`)

- **No app-owned Tauri mobile plugin.** No `register_android_plugin`, `android_path` or `@TauriPlugin` in app code; `src-tauri/plugins` does not exist. The app's own native pattern is `addJavascriptInterface` bridges (`MainActivity.kt:505-516`), an origin-restricted `addWebMessageListener` (`MainActivity.kt:374-386`) and JNI from Kotlin into Rust (`NativeStreams.kt:9`; exports `lib.rs:757-861`; `jni =0.21.1`). Rust reaches Kotlin today only through the third-party fs plugin: `tauri-plugin-fs 2.6.0` `run_mobile_plugin("getFileDescriptor")` -> `FsPlugin.kt:63-67` `openAssetFileDescriptor(...).detachFd()` -> `File::from_raw_fd` (`android.rs:66-76` in the registry crate at the `Cargo.lock` pin).
- **content:// write route.** `export_append_b64` (`export_append.rs:118-166`) validates the target with `check_target` (:22-46, exact `content://`, host, 4096 bytes, `fs_guard::foreign_content_uri`) and writes through `app.fs().open(FilePath::Url(..))`, i.e. FsPlugin's descriptor, as a separate app command outside the page-facing guard. `native_asset.rs` and `native_export.rs:1475` follow the same descriptor route.
- **Page-facing fs boundary.** `fs_guard.rs` `android_command_kind` (:53-60) and `android_verdict` (:79-110) allow `read_dir` by path and `open` of a foreign content URI read-only; `capabilities/android.json` grants only `fs:allow-open/read/seek/fstat/read-dir` over app-data directories; pinned by `tests/fixtures/android-boundary.json` through `fs_boundary_tests.rs`, `tauriWireFake.ts:27-31`, `androidBoundary.producers.test.ts`, `tauriCapabilities.test.ts`. A native-only SAF module (own commands or a mobile plugin with no page permission) leaves all of these untouched (INF from the registration and capability files).
- **Picker results.** Every result passes `PickerResultPolicy.checkedActivityResult` (`MainActivity.kt:314-337`); a tree URI from any plain-authority provider passes it (OBS `PickerResultPolicy.kt:13-67`). `ImportPickCapture` binds only `GET_CONTENT` launches (`ImportPickCapture.kt:7`, returns at :58), so a tree launch needs its own path. The fs and dialog plugins' Kotlin has no tree intent (`DialogPlugin.kt:63` uses `ACTION_GET_CONTENT`).
- **folder_fs on Android.** Compiled for every target (`lib.rs:17`); every folder and grant command is registered (`lib.rs:1067-1089`) and answers `folder-unsupported` through `platform_gate` (`folder_fs/mod.rs:160-166`) or `#[cfg(not(desktop))]` branches (`commands.rs:425-438`, `:635-648`). Roots and grants files are desktop-only (`lib.rs:933-962`). TS: `folderAvailable() = isDesktopTransport() && store2` (`folderConsent.ts:485-487`); other desktop gates `folderConsent.ts:460` (restore clear), `folderUndo.ts:1058` (boot journal); callers `WorkspaceManager.svelte:367`, `utilityConversation.svelte.ts:81`, `workspaceModel.svelte.ts:179`.
- **Manifest.** No storage permission of any kind (`AndroidManifest.xml:3-10`); a tree pick needs none (INF, consistent with F-1/F-2 on a harness without storage permissions).
- **Kotlin tests.** Plain-Kotlin policies under `gen/android/app/src/test/...` (34 files) run in CI as `:app:testUniversalDebugUnitTest` (`ci.yml:246-248`); no Robolectric seen (INF), so `ContentResolver` calls are covered by device rows, policies by JVM tests.

## 4. The shared primitive

### 4.1 Placement (a Gate 1 design choice inside S1a, not a maintainer ask)

Authority stays in Rust: the Android allow set, rel-path grammar (`grammar.rs`), floor (`floor.rs`), write-token records, run handles and rights where reused, and every refusal code. Kotlin is a thin, policy-free adapter over `DocumentsContract`/`ContentResolver` that only accepts a tree id and a validated document id built by Rust. Rationale: one enforcement point for both platforms' rules; spike R-6/R-7 make transport cost (tens of microseconds, INF) irrelevant against 2-3 ms provider hops.

Transport options for Rust -> Kotlin, for the designer:

| Option | Mechanism | For | Against |
|---|---|---|---|
| T1 (lean) | In-tree Tauri mobile plugin crate (`register_android_plugin`, Kotlin `@Command`s called only from Rust via `run_mobile_plugin`; **no capability permission granted to the page**) | Idiomatic; activity-result callback for the picker; same route FsPlugin uses; `detachFd` gives Rust a real descriptor for large reads/writes | First app-owned plugin (build.rs `android_path`, plugin crate); must prove the page cannot invoke `plugin:<name>|*` (Tauri forwards unknown plugin commands to the mobile plugin subject to the ACL: INF, needs a test) |
| T2 | JNI call-in from Rust to a Kotlin singleton (`jni` crate, attach thread) plus `MainActivity.onActivityResult` hook for the picker | Reuses the existing `jni` dependency; no page-invokable surface at all | Hand-written thread attach and exception mapping; picker result plumbing through MainActivity |
| T3 (reject) | `addJavascriptInterface` bridge implementing the TS backend | Smallest Kotlin | Page-reachable; recreates the allow set in Kotlin; bytes as strings; a second enforcement point |

Large bytes: the adapter returns a detached descriptor (`openFileDescriptor` mode `r`, `wt`, `wa`, `rw`) and Rust does the I/O (`File::from_raw_fd`, as FsPlugin's route does), so ranged reads, appends, `set_len` and `sync_all` are ordinary file calls on that descriptor (INF; whether `ftruncate` and `pread` work on a provider descriptor is in the S1a probe).

### 4.2 Verbs (union of #1920 tools, #410 `SyncSink` list and D1 `FolderFs` needs)

| Verb | SAF call | Contract | Needed by | Evidence |
|---|---|---|---|---|
| `pick` | `ACTION_OPEN_DOCUMENT_TREE` (+`EXTRA_INITIAL_URI`), `takePersistableUriPermission(READ|WRITE)` | Native records the tree in the Android store; page gets `{label}` only; refusals (4.4) release the grant and record nothing | both | MEASURED F-1, F-2 |
| `forget` / `forget_all` | `releasePersistableUriPermission` | Store row removed after release; a failed release is retried at next start (INF) | both | MEASURED F-6 |
| `check` (run start) | `getPersistedUriPermissions()` contains the tree with R+W; root document query | Missing grant -> `root-revoked`; missing root -> `root-missing` | both | MEASURED F-3..F-6, N-3 |
| `resolve` | externalstorage: direct document id `<treeDocId>/<rel>`; other providers: per-segment listing | Only Rust-validated segments; tree-form URIs only | both | MEASURED N-1, N-2, G-4 |
| `list` | `queryChildDocuments` with id, name, mime, size, mtime, flags | One query per directory; exact names | both | MEASURED R-4, R-5 |
| `stat` | single-document query | not-found from `IllegalArgumentException` | both | MEASURED R-6, N-3 |
| `read_range` | `openFileDescriptor("r")` + `pread` | Exact bytes, past-EOF error | #410 (`read_range`), #1920 chunked reads | UNMEASURED (offset reads) |
| `create_exact` | `createDocument(parent, application/octet-stream, name)` | Compare returned display name with the requested one; mismatch -> delete the stray, answer `exists`/`changed`. This is the only exclusive create SAF offers | both (#410 exclusive temp create and marker) | MEASURED N-5, N-6, N-8 |
| `open_write` | `openFileDescriptor` `"wt"` (replace), `"wa"` (append), `"rw"` (in place); never `"w"` | Size verified after write | both | MEASURED W-1..W-3 |
| `set_len` | `ftruncate` on an `"rw"` descriptor | #410 rollback | #410 | UNMEASURED |
| `sync` | `ParcelFileDescriptor`/`FileDescriptor.sync()` | file durability only | both | MEASURED R-12, R-13 |
| `sync_dir` | none | declared no-op; verify-after-write covers it (#410 DESIGN:485) | #410 | INF |
| `rename_exact` | `renameDocument` | Never overwrites; compare returned name; mismatch -> rename back, answer `exists` | both (#410 publish, capability `none`) | MEASURED N-7, R-9 |
| `move` | `moveDocument` (flag `FLAG_SUPPORTS_MOVE`) | Same exact-name check | #1920 `folder_move` | MEASURED N-11 (n=1) |
| `delete_file` | `deleteDocument` after a stat confirms a non-directory MIME | **Directory deletes refused** (provider deletes recursively, R-11; desktop deletes files only, `unlink_at`, `folder_fs/mod.rs:329`); size check by caller for #410 GC | both | MEASURED R-10, R-11 |
| `free_bytes` | `StatFs` on the volume, or root `COLUMN_AVAILABLE_BYTES` | Best effort; `null` when unknown | #410 (MC-12973 warning), #1920 undo budget | UNMEASURED |

Error mapping (INF from N-3, F-6, G-1): `SecurityException` -> `root-revoked` when the persisted grant is gone, else `denied`; `IllegalArgumentException`/`FileNotFoundException` -> `not-found`; provider `IOException` -> `io`.

### 4.3 Identity, overlap and no-follow on SAF (D1 ideas mapped; `-B.md` 2)

| D1 element | Desktop key | SAF form | Strength |
|---|---|---|---|
| Root identity | canonical path text + `DirIdent{vol,file}` | `(authority, treeDocId)` decoded from the tree URI; never the raw URI string (`primary%3AX` vs `primary:X`) | No inode: a folder deleted and recreated under the same name is the same root (weaker than desktop; disclose) |
| Revalidation | `root-missing`, `identity-changed`, `unverifiable` | `root-missing` (root query fails), new `root-revoked` (grant gone), `unverifiable` (provider error); `identity-changed` cannot fire | weaker |
| Overlap (MC-8008(1)) | component prefix of canonical paths, folded | externalstorage: component prefix of the doc-id path after `volume:`, case-folded (provider is case-insensitive, N-6); other providers: equality only | equal for externalstorage |
| No-follow resolver | `openat(O_NOFOLLOW)`, dirfd-relative | Provider enforces containment (G-1..G-6); Rust still refuses `.`, `..`, empty and `/`-bearing segments (G-3) and builds every URI in tree form (G-4) | equivalent for externalstorage; no symlinks exposed (INF) |
| Protected roots | drive root, home, app data | volume root (`<volume>:` with empty path) only (Download allowed, MC-13153); app data is not pickable (INF) | n/a |
| Floor, grammar | relative segments | unchanged | equal |
| Rights, handles, Once budget, arming | in-memory | unchanged if reused | equal |
| Atomic write | temp + rename-over | none; pre-image, `"wt"`, verify (S3) | weaker (MC-13151) |

### 4.4 Bind refusals

Refuse and release when: the authority is not `com.android.externalstorage.documents` (MC-13152); the tree doc id has an empty path (volume root; desktop drive-root analogue, `roots.rs` `check_root`; MC-13153, which allows Download); a segment of the tree path is a floor directory name (`.ssh`, `.gnupg`, `.aws`, `.git`, `.docker`; `floor.rs`); the tree overlaps another binding on this device (MC-8008(1)). The picker allows all of these on Android 10 (MEASURED B-1, B-2), so the check is the app's.

### 4.5 Stores (persisted format; MC-350)

- Desktop files are not reused: the grants file rejects any new key (`grants_file.rs:68-105`) and a SAF row would need a fake `ident` or `ident:null`, which is never honoured (MC-12945); the roots file would be canonicalised as a path (`-B.md` 3). Both are `#[cfg(desktop)]` today.
- Decided (MC-13155): a new Android-only native store (for example `.folder-roots.saf.json`, `v:1`, strict schema, written durably in the app's no-backup directory, outside the page fs scope and outside Auto Backup) holding `{treeKey, authority, treeDocId, at}` rows; the page record `consent/folder-bindings.json` gains an additive Android row kind keyed by an opaque id with no URI. Unknown or newer versions are kept and never rewritten except by forget (MC-350 pattern, as #410's `.sync-folder.json`, `DESIGN.md:284`). Persisted-format choice: decided by MC-13155.
- #410's `.sync-folder.json` already treats an unknown root kind as not honoured (`DESIGN.md:284`, OBS via `-C.md`), so a later `kind:"saf"` there is a safe forward extension that references the same Android store (INF).

## 5. What #410 needs from the primitive (`-C.md` part 1)

`SyncSink` list (OBS `DESIGN.md:476`): exact-name listing with sizes; dot-file and unknown-dir ignore; exclusive temp create; append-write; `set_len` rollback; `sync_all`; publish (no-replace, link, plain rename, declared capability); `read_range`; delete-if-size-matches; `sync_dir`; free bytes. Mapping: listing -> `list` (sizes free in the projection, R-4); exclusive create -> `create_exact` (SAF never fails a duplicate create, N-5, so #410's marker "created exclusively" must use compare-and-delete); append -> `open_write("wa")`; `set_len` -> UNMEASURED; `sync_all` -> `sync`; publish -> `rename_exact` with capability `none` (safe per `DESIGN.md:485` because names are random); `read_range` -> UNMEASURED; delete-if-size -> `stat` + `delete_file` (non-atomic, tolerated by GC's two-sightings rule, `DESIGN.md:502`); `sync_dir` -> no-op; free bytes -> UNMEASURED. Cost (INF arithmetic on MEASURED rates): first push of about 1,300 files and 39 GB is about 25 s of create overhead plus 195-280 s of writes; a one-message push is about 5 files.

Gaps the #410 Android stage must accept or close (INF): no `sync_dir`; `set_len` and ranged reads until S1a's probe; marker exclusivity by compare-and-delete. #410 S1 is unstarted (OBS: no `sync_folder` path on origin/main, no s1sync PR) and desktop-only; it does not wait for #1920, and the Rust trait it defines must be implementable over 4.2. S1a's plan names the trait shape it expects so the two converge.

## 6. Security boundary

- **No broad permission.** No `MANAGE_EXTERNAL_STORAGE`, no `READ/WRITE_EXTERNAL_STORAGE`, no manifest permission change (OBS manifest; SAF grants come from the picker).
- **Scope isolation.** The allow set is recorded natively at pick time; page input is compared, never added (revision 1, kept). The OS also grants the app read access to unrelated URIs (share intents, import picks); only a tree taken by `pick` counts. The tree URI never reaches the page (label only; MC-8005 and #410 I1).
- **Page surface.** No new page-visible fs permission; `android.json`, the boundary fixture and `fs_guard.rs` stay unchanged. Under T1 the plugin's commands get no capability permission, proven by a test that a page `invoke('plugin:<name>|...')` is refused (security-enforcement contract; opus-reviewer).
- **Confinement.** Provider-enforced (MEASURED G-1..G-6) plus Rust segment validation and tree-form URIs.
- **Destructive verbs.** Directory delete refused in the adapter (R-11 recursion). Writes stay per-call prompted (MC-7191).
- **Grant lifecycle.** Every unbind, workspace delete, forget-all and restore clear releases the persisted grant; a stale grant outliving its binding is an authority leak (INF). Cap: see section 2.
- **Secrets.** No signing material, no Keystore key involved (MC-3074 N/A: the store holds a URI, not a secret).

## 7. Failure scenarios

| Scenario | Handling | Contract |
|---|---|---|
| Grant revoked (Settings, uninstall, eviction past the cap, release) | `check` at run start and every adapter `SecurityException` -> `root-revoked`; tools answer like `folder-missing`; UI "pick it again"; row kept until the user forgets or re-picks | security enforcement |
| Folder deleted, or deleted and recreated with the same name | missing -> `root-missing`; recreated -> silently the same root (disclosed limitation) | security enforcement |
| Page forges or replays a tree URI | not accepted: allow set native, page never sees URIs | security enforcement |
| Picked tree is volume root, another provider, a volume id other than `primary` or `XXXX-XXXX`, the app's own external dir, a floor directory, or overlaps | refuse with a reason before any grant is taken, record nothing (PLAN F2) | security enforcement |
| Create or rename collides (case-insensitive) or is sanitised | compare names, delete or rename back, answer `exists`/`changed` | persisted write |
| Overwrite interrupted or truncated | S3: pre-image first (refuse if it cannot be saved, MC-8008(3)), `"wt"`, sync, re-read size and hash, offer Undo on mismatch | durability/commit order |
| Model asks to delete a directory | refused (`is-directory`) | security enforcement |
| App killed between pre-image and write | journal pending, desktop recovery path (`folderJournalAtBoot`), boot hook does provider I/O only when an entry is pending | durability |
| Large or slow directory | walk budget returns `truncated`; budget retuned from R-4 (about 0.4 s per 5,000 entries) | availability |
| Two calls race on one path | `expectPreHash` checked before the write, not atomic with it (accepted, disclosed) | accepted limitation |
| `.rtb`/`.bin` restore on this or another device | label only, inert until re-picked (MC-8005); restore clear also forgets Android rows and releases grants (`folderConsent.ts:460` widened) | persisted read/write |
| Store file unreadable or newer | nothing honoured, bytes kept, Remember/pick still offered only after forget-all (MC-350 pattern) | persisted format |

## 8. Stages

Each stage: own session, worktree, branch, PR. Line counts are INF estimates from revision 1 and the desktop module sizes, not measurements.

| Stage | Tier | Content | Depends | Device rows (Note 9 pool, synthetic, Fold 7 never) |
|---|---|---|---|---|
| S1a primitive: grants and reads | 2, critical (security enforcement, persisted format, lifecycle) | Probe step first (spike harness `Agents/Tools/saf-spike/`): offset read, `ftruncate`, free space, non-empty directory delete, uninstall revoke, grant-count read, plugin/JNI round trip. Then: transport T1/T2, Kotlin adapter (pick, release, persisted list, list, stat, read descriptor), Rust Android authority (store, `check`, refusals, overlap, segment validation, error map), page-ACL refusal test. About 1,200-1,800 lines incl. tests | MC-13152, MC-13153, MC-13155 | pick, refuse root/Download (observe only), persist across restart/update/reboot, revoke (Settings revoke by the maintainer by hand, MC-4125 picker taps rule) |
| S1b primitive: writes | 2, critical (durability/commit order) | `create_exact`, write modes, `set_len`, `sync`, `rename_exact`, `move`, `delete_file`, `free_bytes`; JVM tests for name-compare and refusal policies; Rust tests over a fake adapter | S1a | collision, sanitisation, write-mode, directory-delete refusal rows |
| S2 read-only workspace | 2 (availability gates, binding record) | Widen `folderAvailable`, restore clear, boot journal gate; Android `FolderBackend` read half over S1a; bind UI and copy ("folder on this phone"), 7 locales (MC-058); Utility and Hybrid advertise read tools; #349 N1 row updated. **First shippable** | S1a, MC-13150 | bind, list/read/search, floor refusal, revoke mid-run, restore on same device |
| S3 writes and undo | 2, critical (durability/commit order) | write/edit/move/delete over S1b; pre-image, `"wt"`, verify; journal reuse; phone caps per MC-13154; disclosure of non-atomic overwrite per MC-13151 | S2, S1b, MC-13151, MC-13154 | write, overwrite, conflict, undo, undo after kill |
| S4 closeout | 1 | second-phone restore row, Hybrid parity row, docs | S3 | restore on a second Note 9 |
| #410 Android sink (not this ticket) | 2 | `SyncSink` over S1a+S1b, MC-350 migration of both #410 records, MC-3074/3076 confirm | #410 S1, S1b | #410's own |

Tests (required kinds; the designer names them): JVM tests for refusal and URI-shape policies; Rust tests of the Android authority over a fake adapter (allow set from native only, segment validation, overlap, error map, store schema and keep-unreadable); a regression reproducer that a page-supplied URI never enters the allow set; a compatibility guard that `android-boundary.json` and `android.json` are unchanged; the page-ACL refusal test under T1; mutants on the allow-set check, the name compare, the directory-delete refusal and the release-on-refusal. Mocked success does not prove native behaviour; device rows do.

## 9. Do not build

A Node or web host-folder route (MC-8003); any broad storage permission; exposure of the tree through the page-visible fs plugin; a Kotlin-side allow set or a page-reachable SAF bridge (T3); a path-based resolver treating `content://` as a path; reuse of the desktop roots or grants files for SAF rows; D1 per-assistant grants on Android (MC-12800); folder watching; auto-approve; sharing a folder between workspaces (MC-8004); a separate picker or grant store for #410; per-file SAF restore of the large store (spike section 2 item 5); recovery of already-corrupted fork-local state.

## 10. Maintainer decisions (asked 2026-12-18, answered; `Agents/mc/saf1920.md`)

Settled before asking and not asked: restore behaviour (MC-8005); order against #410 (MC-12979: Android after #1920, so #1920's S1 builds the primitive); D1 grants stay desktop (MC-12800); Node route rejected (MC-8003); S0 (done, #2126 closed); undo history after unbind and re-bind (MC-8009(3)/(4)); floor and root/overlap refusals (MC-8002, MC-8008(1)/(4), MC-8009(8), MC-8861, MC-8863).

The six questions drafted here went through the MC-778 grilling step (independent investigator, `%TEMP%\risu-b715\saf1920\grill.md`), which reframed Q3 and Q5 against MC-8040, turned the plan's page-route finding into a security prerequisite and added five more. All were asked with AskUserQuestion in three batches, then two more after Gate 1 round 2 (MC-13158 items 5 and 6); every answer took the recommended option:

| MC | Decision |
|---|---|
| MC-13150 | Read-only first; writes and undo in S3 |
| MC-13151 | Overwrite = pre-image (refuse if it cannot be saved), `"wt"` in place, sync, verify; partial-write risk disclosed on the card |
| MC-13152 | `externalstorage` only for now; other providers "not supported yet" (deferral, follow-up ticket) |
| MC-13153 | Refuse the volume root only; **Download is allowed** (this sizing's draft recommendation to refuse it was withdrawn after the MC-8040 weighing) |
| MC-13154 | Same undo soft caps as MC-8001, remeasured after S3 |
| MC-13155 | New Android-only store in the app's **no-backup** directory plus an additive page row; desktop files untouched |
| MC-13156 | Android Hybrid uses the workspace folder, disclosed in copy; D1 invariant 13 narrows to the grant/handle/run commands |
| MC-13157 | Same-name recreate identity accepted and disclosed |
| MC-13158 | Page routes refuse tree-form URIs; no pick while the store is unreadable; Undo paused while access is removed; SD-card trees allowed and marked untested; a pick whose link can't be saved is refused and gives back the grant it took; `home` and long volume ids refused for now |
| MC-13159 | Undo journal restored by Auto Backup stays inert until trim |

Sections 4.4, 4.5 and 6 above read with these answers: the Download refusal in 4.4 is dropped (MC-13153); the store location in 4.5 is the no-backup directory (MC-13155). The 'refuse and release' wording in sections 2, 4.2, 4.4 and 7 is replaced by PLAN F2: refusals run before any take, so a refused pick takes and releases nothing. The plan (`PLAN.md`) is the authority for the resulting design.
