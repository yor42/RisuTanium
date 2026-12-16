# #1920 sizing: Android SAF folder workspaces (MC-8003)

Refs #1920 (no closing keyword). Docs only; no application code. Input: origin/main c7b5cf164 (2026-12-16), v0.1.1 published. Session: sizing ticket `claude/size1920`. Investigator reports (scratch, not committed): `%TEMP%\size1920\A-decisions.md`, `B-desktop-code.md`, `C-android-saf.md`.

Tags: **[OBS]** read in source or a record at the cited place. **[INF]** inference, not verified. **[UNVERIFIED]** needs a device or crate-source read, named where it is settled. Line numbers in `Agents/Maintainer-Context.md` are written as `MC-Context:NNNN`.

## 0. Bottom line

- Nothing for a tree grant exists in the repo. There is no `ACTION_OPEN_DOCUMENT_TREE`, `DocumentFile`, `DocumentsContract` or `takePersistableUriPermission` code anywhere in `src-tauri/**` or `src/**` [OBS: investigator C grep, "Nothing" list]. The only Android document code reads or appends to a single picked document.
- The desktop feature splits cleanly into a platform-neutral top (tool names, gate order, floor names, diff card, undo engine, labels) and a path-and-handle bottom (canonical-path roots, symlink/inode proofs, atomic rename, fsync, Windows share modes). SAF reuses the top and needs a new bottom [OBS/INF, section 2.3].
- Recommended first shippable slice: **read-only** (`folder_list`, `folder_read`, `folder_search`) over one `externalstorage` tree, behind the same gate, floor and deny rules. Writes, move, delete and undo follow as a second stage, because SAF cannot give the desktop's atomic replace [OBS: B report, write.rs:350-368 vs `renameDocument` semantics, INF].
- Hard prerequisite: a device spike on the Note 9 pool. There is **zero** measurement of tree list/stat/create/rename rates or of the tree picker on the Note 9 [OBS: C report section 2].
- #410 and #1920 need the same primitive (tree pick, persisted grant, list/read/write/delete). Build it once, in a stage owned by whichever ticket is approved first; section 5.

## 1. What the ticket promises and what the repo already fixes

Issue #1920 [OBS, `gh issue view 1920`]: sizing ticket for an Android Storage Access Framework tree pick (`ACTION_OPEN_DOCUMENT_TREE`, persisted URI permission) as the folder root, "behind the same gate, floor, deny rules, diff card and undo journal as desktop (#1614)". Open questions it lists: permission persistence and revocation, the undo copy budget on phone storage, performance on the Note 9 floor, and bindings after `.rtb` restore on another device. Size: Tier 2, security surface, native plugin work. Post-0.1.1, unscheduled (MC-11171, MC-Context:47296-47298; not in 0.1.1: `Agents/stages/1825/RELEASE_RUNBOOK_0.1.1.md:195`).

Decisions that **already fix** behaviour (carry over by default; a change is a maintainer ask):

| Topic | Decision | Source |
|---|---|---|
| Scope today | Real folders desktop Tauri only; hidden on Android; SAF later; Node host-folder rejected | MC-8003, MC-Context:46561-46563 |
| Tool names | Separate `folder_*` tools beside workspace tools | MC-8006, :46573 |
| Limits | Text only, MC-3373-style caps, keep line endings, skip `.git`/`node_modules` in search | MC-8007, :46577 |
| Binding | One folder per workspace, picked per device, never shared; overlap refused | MC-8004, MC-8008(1), :46565, :46583 |
| Backup | Record/`.rtb`/`.bin` carry a label only; after restore the folder is inert until re-picked | MC-8005, :46569 |
| Secret floor | Hard floor on all operations, no record/grant/import lifts it; `.env.example/.sample/.template` exempt | MC-8002, MC-8009(1), :46557, :46599 |
| Prompts | Folder writes prompt on every call, no "always"; deletes never auto | MC-7191, :45338 |
| Undo | Pre-image kept on delete/overwrite; last 50 ops, 5 MiB per copy, 50 MiB total, 30 days, device-local, "unmeasured soft targets" | MC-8000, MC-8001, :46549-46555 |
| Undo rules | Check all first; restore-anyway/skip; stop on mid-undo change; per-file reply undo | MC-8008(2)-(11), :46584-46593 |
| Diff card | Clipped diff stays approvable with counts | MC-8009(2), :46600 |
| Hybrid | Hybrid gets the same folder tools under Utility rules; shipped 0.1.1 with "no Android rows" | MC-11880, MC-11883, :52594-52616 |
| Compat | Android data saved by a release-signed install is read in place by every later build; unreadable data is kept | MC-350 (AGENTS.md) |

Decisions **wrongly assumed to carry over, not asked for SAF**: [INF: not asked for SAF] MC-8009(6) (network/mapped folders allowed) and MC-8009(7) (cloud online-only files treated as normal files, :46604-46605). SAF providers such as Drive are exactly that case. The only SAF cloud statement is MC-2242: Drive "NOT RUN" (MC-Context:32066) [OBS: A report].

No decision exists anywhere about an Android tree grant, a phone folder budget or an Android folder row except Note 9 N1 "the folder feature is hidden" (MC-11172, tracker #349) [OBS: A report section 3]. Hybrid sizing explicitly did not trace Android (`Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md:23`).

## 2. Mechanism and subsystems

### 2.1 What exists on Android today [OBS unless marked]

- **Picker.** `tauri-plugin-dialog 2.8.1`'s Android Kotlin uses `ACTION_GET_CONTENT` for open and `ACTION_CREATE_DOCUMENT` for save; no directory intent and no persistable flag. `pick_folder` exists only in the desktop implementation. [OBS: registry crate `commands.rs:152-186` returns `FolderPickerNotImplemented` on mobile; `desktop.rs:172` is the only `pick_folder`.] [INF: a tree pick needs new native code.]
- **Own native pattern is not a Tauri Kotlin plugin.** Page-to-host bridges are `addJavascriptInterface` objects registered in `MainActivity.kt` (OpenedFilesBridge, ImportPickBridge; `MainActivity.kt:496-506`); Kotlin reaches Rust through JNI (`NativeStreams`, `src/lib.rs:756-874`, jni =0.21.1, `Cargo.toml:63`). Picker results pass `onActivityResult` and `PickerResultPolicy.checkedActivityResult` (`MainActivity.kt:305-331`).
- **Capture binding.** `ImportPickCapture.kt:7` accepts only `android.intent.action.GET_CONTENT`; `ImportPickCapture.kt:58` returns for any other action. A tree launch is not covered [OBS], so a tree pick needs its own page-armed launch token or an extension of the capture (a Gate 1 design item).
- **Fs boundary.** Android fs plugin grants are read-only: `android.json` allows `fs:open/read/seek/fstat/read-dir` over app-data directories only; `fs_guard.rs` `android_command_kind` lets the page list by path and open a foreign `content://` link read-only; the one write exception is `export_append_b64` (`check_target`). `src-tauri/tests/fixtures/android-boundary.json` pins this and is cross-checked by `fs_boundary_tests.rs` [OBS; exact coupling INF]. Consequence: a tree URI is **not usable through the existing gate**, and any new write/list surface changes the guard, fixture, `android.json` and `tauriWireFake.ts` together.
- **Manifest.** No storage permission at all; SAF needs none (grant comes from the picker) [OBS: manifest uses-permission list]. `OwnFileProvider` is unexported.
- **Desktop folder commands are compiled for Android but refuse.** `platform_gate(cfg!(desktop))` answers `folder-unsupported` (`folder_fs/mod.rs:122-130`), and `folder_pick`'s non-desktop branch does the same (`folder_fs/commands.rs:268-272`). TS: `folderAvailable() = isDesktopTransport() && store2` (`src/ts/process/mcp/folder/folderConsent.ts:485`).

### 2.2 How a user-picked tree becomes a workspace (proposed; INF)

1. User taps "Pick folder" in the workspace manager (copy: "folder on this phone"; localized, MC-058). Native launches `ACTION_OPEN_DOCUMENT_TREE` with flags read + write + persistable.
2. On result the native side calls `takePersistableUriPermission(treeUri, READ|WRITE)` and checks the tree against the **bind refusals** (2.4), then returns `{root: treeUri, label: displayName}`.
3. The label is stored in the workspace record via the existing `setWorkspaceFolderLabel` (`workspaceConfig.ts:642-666`); the root URI is stored device-local in the binding record (2.5). Nothing about the URI enters the DB, `.rtb` or `.bin` (MC-8005).
4. Unbind (or workspace delete) calls `releasePersistableUriPermission` so a removed binding does not leave a lingering grant [INF; Android caps persisted grants per app, believed 128 before API 30 and 512 after, UNVERIFIED].
5. Tools run through the existing gate: `toolAuthorize` -> `folderConsentHolds` -> root check -> `previewFolderWrite` -> approval card -> backend call (`toolAuthorize.ts` 425, 444, 487-488, 507-508 [OBS: B report]).

### 2.3 Seam: what is reusable and what is not

Desktop shape [OBS: B report]: TS `FolderBackend` (12 methods, `folderBackend.ts:79-95`) over 13 Rust commands (`commands.rs:237-434`, registered `lib.rs:1060-1072`), each taking `root: String` (canonical path text) plus a `/`-joined NFC relative path (grammar: 255 B segment, 1024 B path, depth 32, `grammar.rs:11-58`). Below the commands, `FolderFs`/`FolderWriteFs` (`mod.rs:228-279`) take `&Path`, `OsStr` names, `canonicalize`, `lstat` with dev/ino.

| Layer | Reuse for SAF | Evidence |
|---|---|---|
| Tool defs, names, args, rel-path grammar, gate order, deny paths, diff card, approval, audit | reuse unchanged | `toolPathArgs.ts:17-21`, `folderclient.ts:35-110`, `advertisedFor.ts:36-38` [OBS]; backend-agnostic because tools never see the root [INF] |
| Floor name tables | reuse unchanged (pure on segments; shared fixture `folder-floor-cases.json`) | `floor.rs:11-104` [OBS] |
| Content-hash change detection (`expectPreHash`, `folder_hash`) | reuse; **no mtime or inode in the tool contract** | `walk.rs:724-744`, grep found none [OBS] |
| Undo engine and journal | reuse; journal is the page byte store `consent/folder-undo/*`, not the folder; only the POSIX `mode` restore is moot (`mode: null` already legal) | `folderUndo.ts`, `folderUndoPlan.ts:39`, `folderBackend.ts:88-89` [OBS] |
| Idempotent write token record | reuse (process-scope) | `write_record.rs` [OBS] |
| Roots allow set and consent | **new analogue**: canon string, `canonicalize` equality, mount/home/app-data containment by path components | `roots.rs:686-722`, `folderConsent.ts:163-211` [OBS] |
| Resolver (no-follow opens, dev/ino proofs) | **no SAF meaning**; a separate SAF resolver is likelier than a third `FolderFs` impl | `walk.rs:141,198,290` [OBS]; B's judgement [INF] |
| Atomic replace, no-clobber create, fsync, in-use probe, read-only attr | **new semantics** (2.6) | `write.rs:176-201, 259-305, 350-420` [OBS] |

Counts [OBS: B]: 13 Rust commands; 8 touch content/tree (`list, walk, read_many, hash, write, move, delete, remove_temp`) and 5 are root management (`pick, retain, forget, forget_all, check_root`). TS: 13 non-test `createFolderBackend()` call sites in 7 files, plus about 3 direct `isDesktopTransport()` gates to widen (`folderConsent.ts:460,485`, `folderUndo.ts:1058`) and 3 indirect ones through `folderAvailable`.

Backend placement is a Gate 1 choice, not a maintainer product ask [INF]. Option P (recommended): keep the Rust command layer (allow set, grammar, floor, idempotency token, binary read frame) and dispatch by root scheme (`content://` -> a Kotlin-backed SAF module reached through the existing JNI pattern). Option Q: a Kotlin `addJavascriptInterface` bridge implementing the TS `FolderBackend` directly. P reuses more security-relevant code; Q avoids JNI plumbing but carries file bytes through a string bridge and recreates the allow set in Kotlin. The spike (S0) should measure a JNI list/read round trip so the designer can choose.

### 2.4 Security boundary (what the AI may touch)

Fixed by the repo: the model sees only the bound tree through `folder_*` tools; reads run unprompted, writes prompt every call; secret names are floored on every operation; file contents go to a remote provider, which is why the floor cannot be lifted (MC-8002, MC-7191). Page JS "can open the picker but cannot add to the allow set" is the desktop threat model (`PLAN.md` A1, A2.0) [OBS: A report].

SAF specifics, all INF unless marked:

- **The OS grant is not the app's allow set.** The app also holds read grants for unrelated URIs (share intents, import picks, `AppUpdateService`). Only a tree URI the user picked **for a folder binding** may be accepted. The allow set must be recorded natively at pick time (and compared byte-exact on every call, as `roots.contains` does), not taken from page input. This is the load-bearing security design question.
- **Confinement.** Every operation resolves its relative path from the tree's root document by listing children and matching display names per segment, never by concatenating a document id or URI from model-controlled text. Segment lookups cost one provider query each; cache a directory listing per run [INF cost, unmeasured].
- **Exact names.** MC-8009(5) "no file with exactly that name" must hold: SAF providers are often case-insensitive or normalizing, and `createDocument` auto-renames on conflict ("name (1)") [INF]. Match the display name exactly after listing; refuse a create when a case-folded sibling exists.
- **Bind refusals needing an SAF form** (analogues of MC-8008(4),(9), MC-8009(8); MC-8008(10) (WSL home not refused) has no SAF analogue): refuse the primary-volume root and any whole-volume tree; refuse trees whose root display name or ancestors fall in the floor directory names (`.ssh`, `.gnupg`, `.aws`); refuse Downloads root; app-private directories are not reachable by SAF so the app-data overlap rule becomes N/A [INF]. Android 11+ blocks volume roots and Downloads in the picker itself; the Note 9's Android version is **UNVERIFIED** (believed Android 10, where the picker allows a volume root), so the app must refuse these itself.
- **Provider trust.** MC-8009(6)/(7) do not answer cloud providers. Q3 below asks.
- **Guard surface.** If Option P is chosen the Rust commands gain an Android reachable path; `android.json`, the fixture and `fs_guard.rs` are untouched only if the SAF module is native-only and not exposed through the fs plugin. Any exposure through the page-visible fs plugin is a security-contract change (opus-reviewer).
- Secrets: signing material is never read (AGENTS.md). Android Keystore keys are not touched by a folder binding (MC-3074 N/A) [INF: binding stores a URI, not a key].

### 2.5 Persisted-format: the binding record (MC-350 applies)

`consent/folder-bindings.json` today is `{v:1, bindings:{workspaceId:{canon, at}}}` (`folderConsent.ts:13,22,31`) and the Rust allow set is `.folder-roots.json` (MC-8870/MC-9060; `PLAN.md` still says `.folder-roots/roots.json`, stale) [OBS]. Both hold canonical paths. A SAF binding stores a tree URI. 0.1.1 has shipped, so a later build must read what 0.1.1 wrote: 0.1.1 never writes an Android binding, so existing records are untouched, but any record shape change is a persisted-format choice and goes to the maintainer (Q5). `folderIdentityFold` splits `canon` on `/` and `\` (`folderConsent.ts:163-167`), which would crudely work on a URI but gives wrong nesting; do not rely on it.

### 2.6 Read/write/list/watch semantics and cost on SAF

| Operation | Desktop | SAF (INF unless marked) |
|---|---|---|
| List | `readdir` | `DocumentsContract.queryChildDocuments`, one provider IPC per directory; name, mime, size, `lastModified` are columns |
| Walk (5000 files, 32 MiB, 5 s budget; `commands.rs:16-20`) | fd walk | per-directory query; budget needs re-measuring on phone, no number exists |
| Read | open fd, chunks | `ContentResolver.openInputStream`/`openFileDescriptor`; a native copy loop over one SAF descriptor measured 122.5 MB/s on Note 9 for a Downloads document, n=1 (`Findings-2026-11-30-rust-slice0-device-rows.md:19`; reload row 121.4 at :20) [OBS] |
| Write/replace | temp in same dir + atomic rename-over (`write.rs:350-368`) | no atomic replace: `renameDocument` does not overwrite; options are open `"wt"` in place (a crash or provider failure can leave a truncated file) or temp + delete + rename (two-step window) |
| Create no-clobber | `rename_noreplace`/hard link | `createDocument` auto-renames; check-then-create is racy |
| Durable | fsync file and dir; `flushed` reply | file `sync()` maybe; no directory sync; `flushed` must be false or provider-dependent |
| In-use, read-only | Windows share probe, attr/mode | not applicable; read-only from `COLUMN_FLAGS` (no `FLAG_SUPPORTS_WRITE`) |
| Symlinks (`link` code) | refused | not exposed; `link` is not producible |
| Watch | none | none; the tool model polls on demand, so "watch" is not in scope |
| Change detection | content sha256 | unchanged; streamed hash |

Measured SAF numbers in the repo (all single-document; none for tree list/stat/many small files) [OBS: C report section 2]:

- `Agents/Findings-2026-12-04-1131-m1.md`: 17,070 files / 1,561,430,596 B written through one held `wt` descriptor to a Downloads-provider document in 15,830 ms (write alone 4,556 ms; slowest single write 7.9 ms), on Note 9 SM-N960N, spike branch; the `externalstorage` provider was **not measurable** there (picker drawer empty).
- Page-driven `export_append_b64` SAF append about 13 MB/s (`Findings-2026-11-28-stage0-hidden-page.md:26,70-71`), versus the held-descriptor native path at 98.6 MB/s end to end.
- CHORE-841: a SAF export truncated mid-write still reported "Backup saved" until the `reopenSize` compare was added (MC-2241, MC-Context:31943-31947). This is repo evidence that SAF writes can truncate; it motivates verify-after-write here.
- Samsung DocumentsUI limits: externalstorage document URIs cannot be granted from adb shell (`Findings-2026-12-07-phone-import-349-inventory.md:53-55`), so picker legs may need a manual or UI-driven step (also MC-4125, MC-5414: the guard cannot drive the SAF picker).

Note the cost model that matters for tools: folder work is many small files, which is the case with **no measurement**. Do not state a rate until S0.

### 2.7 Failure scenarios and critical contracts

| Scenario | Handling (proposed) | Contract class |
|---|---|---|
| Grant revoked in system settings, app data cleared, or folder deleted | `check_root` at run start finds no persisted grant or missing root document; tools answer the existing `folder-missing` reply; binding stays, the UI shows "pick it again" | security enforcement |
| Tree URI string forged or replayed by page JS | allow set recorded natively at pick; page input is only compared, never added | security enforcement (opus-reviewer) |
| Overwrite fails or truncates mid-write | pre-image saved first (MC-8000, MC-8008(3): refuse if the copy cannot be saved), write, re-read hash, compare; on mismatch report and offer Undo from the pre-image | durability/commit order |
| Provider auto-renames on create ("name (1)") | detect by re-listing after create; delete the stray and report `changed`, write nothing further | persisted write |
| Large directory or slow provider | the walk budget returns `truncated` as on desktop; retune numbers after S0 | availability |
| Two tool calls race on one path | desktop relies on dev/ino proofs; SAF has none, so state the accepted gap: `expectPreHash` is checked immediately before the write but not atomic with it | accepted limitation (disclose) |
| App killed between pre-image and write | journal entry pending, same recovery as desktop (`folderJournalAtBoot`) | durability |
| Boot hook hashes each bound root at launch (`PLAN.md` A10) | on SAF this is a provider walk per root at every launch; gate it so it does no provider I/O unless an entry is pending [INF cost, not ruled on] | startup cost |
| Restore on another device | label only; folder inert until re-picked; no grant travels (MC-8005); restore clear makes no folder call under `isDesktopTransport()`, must also clear Android bindings (`folderConsent.ts:460`) | persisted read/write |

Critical contracts changed, per AGENTS.md: persisted binding format (MC-350), security enforcement (allow set, confinement, bind refusals), durability/commit order (pre-image then in-place write then verify), the android fs boundary fixture. These stages use `opus-reviewer` at Gate 2 and name the failure scenario.

## 3. Staged plan

Tiers per MC-2746. Each stage is its own session, worktree, branch and PR. No token costs are estimated.

| Stage | Tier | Content | Depends on | Device rows (Note 9 pool, synthetic data, Fold 7 never touched) |
|---|---|---|---|---|
| S0 spike | 1 (diagnostic, docs + throwaway branch, nothing merged but findings) | Measure on Note 9: does `ACTION_OPEN_DOCUMENT_TREE` offer `externalstorage` roots; Android version; persistence across force-stop and reboot; revoke from Settings; `queryChildDocuments` rate on 1k and 10k files and per-segment resolve; create/rename/delete/overwrite semantics (`"wt"` vs temp+rename; auto-rename on conflict); JNI list/read round trip vs a JS bridge; max persisted grants. | none | Tree pick may need a manual step (guard cannot drive SAF picker, MC-4125) |
| S1 primitive | 2, critical (security enforcement, persisted state) | Native `SafTree`: pick with persistable flags, native-recorded allow set, release, `check_root`, list, read, create/write, delete, rename; confinement by per-segment display-name resolve; exact-name rule; bind refusals. Shared with #410. | S0 | Pick, persist, revoke rows |
| S2 read-only workspace | 2 (touches gate availability, binding record) | Android `FolderBackend` read half; widen `folderAvailable`, `folderUndo.ts:1058`, restore clear; binding record per Q5; bind UI + copy + 7 locales; Utility and Hybrid advertise read tools; N1 row becomes "read-only works". **First shippable slice.** | S1, Q1, Q3, Q5 | Bind, list/read, floor refusal, revoke mid-run, restore on same device |
| S3 writes and undo | 2, critical (durability/commit order) | write/edit/move/delete over SAF, pre-image first, verify-after-write, journal reuse, approval card unchanged, disclose non-atomic replace; Android undo rows; phone caps per Q4. | S2, Q2, Q4 | Write, overwrite, conflict, undo, undo-after-kill rows |
| S4 closeout | 1 | `.rtb`/`.bin` restore row on a second phone, Hybrid parity row, docs, #349 N1 update | S3 | Restore on a second device (Note 9 pool; Tab S9 only if asked) |

Tests [INF]: Kotlin JVM unit tests (the repo has them, e.g. `BridgeScopeTest.kt`) with an in-memory document-tree fake for confinement and exact-name rules; extend `tauriWireFake.ts` with an Android folder wire; the shared floor fixture stays shared; mutants for the allow set and the verify step; a regression reproducer for "page-supplied URI is not added to the allow set" that fails on a base where it is. Mocked success does not prove native behaviour; the device rows above do.

## 4. Decision-critical questions (AskUserQuestion style)

Asked via lane A; nothing below is decided. Recommendation first.

1. **Q1: First slice scope.**
   - Read-only first, writes in a second stage (Recommended).
   - Read and write together.
   - Blocked until answered: S2/S3 split and Gate 1 scope for the write path.
2. **Q2: Overwrite semantics.** SAF cannot replace atomically (2.6).
   - Pre-image, in-place write, verify by hash, disclose "an interrupted write can leave a partial file; Undo restores it" (Recommended).
   - Temp file + delete + rename (two-step window, provider-dependent, may leave a stray temp).
   - Writes disabled on Android until a provider-safe path is proven.
   - Blocked: S3 only.
3. **Q3: Which providers may be bound.**
   - Local `externalstorage` trees only; any other provider authority refused with a message (Recommended; avoids MC-8009(7)'s cloud case).
   - Any provider, with a disclosure like the desktop's best-effort note.
   - Blocked: S1 provider check and bind refusal list.
4. **Q4: Undo copy budget on phone.** Desktop caps (5 MiB per copy, 50 MiB total, 50 ops, 30 days; MC-8001) are unmeasured soft targets.
   - Keep the same soft caps, remeasure after S3 (Recommended).
   - Lower phone caps up front (for example 20 MiB total).
   - Blocked: S3 numbers only; the journal lives in the app store, not in the folder, so nothing in S1/S2 depends on it.
5. **Q5: Binding record format** (persisted-format ask).
   - Additive: bump the record to v2 with a `kind` field and the tree URI in a separate field; v1 desktop records unchanged, unknown kinds are kept, never overwritten (Recommended).
   - Reuse the v1 `canon` field for the URI (smaller diff; wrong identity folding, and a path-shaped field holding a URI).
   - Blocked: S2.
6. **Q6: Order against #410.**
   - Build the shared native primitive (S1) under whichever ticket the maintainer starts first, the other consumes it (Recommended).
   - #1920 first, #410 after S1.
   - #410 first.
   - Blocked: S1 ownership only; S0 is independent of both.
7. **Q7: Run S0 now?** S0 is a device spike on the Note 9 pool (synthetic data). Recommended: yes, as the first step once the maintainer wants #1920 started; everything else waits on it.

Fixed, not asked (restating): restore carries a label only and the folder is re-picked (MC-8005); one folder per workspace (MC-8004); floor, prompts and deny rules as desktop.

## 5. Dependency on #410 (not designed here)

`Agents/stages/410/SIZING.md` does **not** exist on origin/main and no `size410` branch or PR existed when this was written [OBS: C report section 3; re-check before relying on it]. #410's body (an Android SAF tree plugin for a sync folder with snapshots, keep-last-N and a newer-data marker) needs: tree pick with a persisted grant, large sequential create/write (hundreds of MB), list with names and sizes, delete, small-file read [INF from the issue body]. #1920 needs per-file read, in-place write, rename, delete, a per-call confinement check, a floor and pre-image copies. Shared primitive: **native tree pick + persisted grant + native-recorded allow set + list/read/create/write/delete/rename over a document tree**. Dependency order: S1 first; #410's snapshot policy and #1920's tool layer sit on top and do not depend on each other. Do not let #410 add its own picker or grant store.

## 6. Risks, upstream compatibility, what not to build

Risks: no measured tree rates; non-atomic writes; Android version and provider variety (Samsung DocumentsUI quirks); a second allow-set implementation drifting from the Rust one; SAF per-segment query cost on the Note 9 floor; persisted grant caps; boot-time provider walk.

Upstream compat: nothing here touches `.bin`. The binding is device-local and absent from backups (MC-8005), the workspace record carries only the existing label, and upstream has no equivalent, so upstream round trips are unaffected [INF]. Only a future change to a persisted workspace key would need the MC-223/MC-774 check.

Do **not** build: a Node or web folder route (MC-8003); `MANAGE_EXTERNAL_STORAGE` or any broad storage permission; a generic file manager UI; folder watching; auto-approve (#1272); Hybrid-specific tools; sharing one folder between workspaces (MC-8004); a path-based Android resolver that treats `content://` as a filesystem path; any opening of the SAF tree through the page-visible fs plugin; recovery of already-corrupted fork-local state (AGENTS.md).

## 7. Recommendation

Ask Q1-Q6 together, then run S0. Treat #1920 as Tier 2 and critical-contract work: read-only first (S1, S2), writes after (S3), the shared primitive built once with #410. Do not schedule implementation before S0 produces tree-rate and persistence numbers, and do not begin S3 before the maintainer rules on non-atomic overwrite (Q2).

## 8. Evidence and verification status

- Investigator reports A, B, C (native `investigator`, dispatches size1920-A/B/C). Not read: untracked `Agents/Handoffs` and `Agents/Archive` (A), Kotlin internals beyond `ImportPickCapture` (B), `FolderFs` trait body beyond the signatures (C).
- Orchestrator spot-checks: `platform_gate` and the non-desktop `folder_pick` branch (`mod.rs:122-130`, `commands.rs:268-272`); `folderAvailable` at `folderConsent.ts:485`; `ImportPickCapture.kt:7` (the only action constant); `tauri-plugin-dialog` 2.8.1 `commands.rs:152-153` handles `options.directory` only under `#[cfg(desktop)]`, `pick_folder` is defined only in `desktop.rs:172`, and the Android Kotlin has no `OPEN_DOCUMENT_TREE` (registry crate read).
- Gate 2 (doc-verifier, REVISE minor, corrections applied): did not re-open the B-report citations in 2.3 (`toolAuthorize.ts`, `folderBackend.ts`, `grammar.rs`, `floor.rs`, `roots.rs`, `walk.rs`), `MainActivity.kt:305-331` or the end of `lib.rs:756-874`; those rest on the investigator report. Independent `doc-verifier` check recorded in the PR.
