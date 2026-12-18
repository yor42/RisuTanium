# #1920 plan

This file holds plan revision 4 first. Revision 4 states only what changed after Gate 1 round 2. Revision 3, the full base plan, follows it in full. Where they differ, revision 4 wins.

Designer plan revision 4 (after Gate 1 round 2)

## Summary

- Plan r4 for #1920 revises plan r3 (`C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1920/plan-r3.md`, cited as **r3 §section**) after the Gate 1 round 2 [REJECT] (`gate1-r2.md`).
- **By reference:** this file states only what changes. Every r3 section, table, row and mutant not restated here stands as written in r3. Round 2 CLOSED F1-F7 and E1, and their text is unchanged.
- **Changes:**
  - **N1** (maintainer ruling 2026-12-18, recorded as MC-13158 item 5): a failed store write now refuses the pick with a new code, `store-write-failed`. Android never answers `kept:false`.
  - **N2:** the S3 move runs each step only when it is needed.
  - **E2:** the T-A16 rows are corrected.
  - **E3:** T-A17b and T-A17c stay RRs and use a test-local oracle.
  - **E4 and E5:** wording corrections.
  - **Advisories 1-6:** adopted as small text and test additions.
- **Product question MQ1 (the volume-id filter): answered 2026-12-18, option (a), recorded as MC-13158 item 6.** S1a keeps r3's refusal.

## Requirements and scope

As r3, with these changes:

- **Workflow step 1 (Pick)** gains a bullet:
  - If the store write fails after the grant was taken, the pick binds nothing.
  - The grant it took is released.
  - The page shows "Couldn't save the folder link. Free some space and pick it again." (MC-13158(5)).
  - On Android the desktop copy `folderPickNotKept` ("linked until the app closes", OBS `src/lang/en.ts:6541`, shown at `WorkspaceManager.svelte:513-515`) is never shown.
- **The known limitations table** changes:
  - **Transient-grant row (E4):** "A refused pick leaves the picker result's transient (non-persisted) grant until MainActivity is destroyed or the process ends, whichever comes first (INF; activity-result grant rule, server source not read). No page route can use it (I-3)."
  - **New row (advisory 5):** a case-only rename in place (`x.txt` -> `X.txt`) answers `Exists` on a case-insensitive provider, because the provider's unique-name builder sees the file itself. The answer is honest, and the user can rename through a temporary name. S3 copy states it.
- **MQ1 is answered (a)** (MC-13158(6)): the `home` and non-`XXXX-XXXX` volume-id rows stand as in r3.

## Approach and stages

As r3, with the following changes.

**Android path-segment rule (E5).** Replace the authority sentence with:

> "The authority ends at the first `/`, `\`, `?` or `#`, as `Uri.parse` does (OBS per Gate 1 r2: AOSP `Uri.java:752`, `:794`, API 37); user info stays in the authority; the path ends at `?` or `#`."

- With `\` the path begins with `\`, so its first segment is never `tree`.
- The url crate rejects `\` in a host, so `check_target` and `SafeFilePath` never yield such a URL.
- Add one T-A26 row.

**`TreeErr` mapping (advisory 4).** Add `IllegalStateException` -> `Io`.
- The externalstorage provider throws it before, or instead of, the change: "Already exists" and "Failed to move" in `moveDocument`, and "Failed to rename" in `renameDocument` (OBS per Gate 1 r2: `FileSystemProvider.java:311-312, 343-347`).
- `Io` is a definite "not done" answer. Rust's compare and rollback rules still decide the final state.
- Add the row to `errors.txt` (T-K1, T-A9).

**Lock (advisories 1 and 3).** Add three rules:
- **Main thread:** no authority section may be entered from the main thread. That covers a sync command, plugin `setup`/`on_event`, and a `block_on` in a sync path. The lock holder waits on `run_mobile_plugin`, which needs the main looper (`mobile.rs:513`), so a main-thread wait would deadlock. Every folder command is async today; this is a review check for future code.
- **State placement:** the lock and the "swept this process" flag live in the authority's managed state (one instance per app), never in a `static`. Parallel `cargo test` cases therefore stay independent.
- **T-A24 hooks:** each hook starts its competing thread and waits for it with a bounded timeout, never by joining it inside the hook. Joining would deadlock under correct locking.

**`pick` steps 6-8 (N1; advisory 6).** Replace r3 steps 6-8 with:

6. *(lock)* Derive the key. If an honoured row with this key names the same tree URI and the persisted list holds that URI with R+W, then `took = false` and there is no take. Otherwise go to step 7.
7. *(lock)* `takePersistableUriPermission(R|W)`, then `took = true`. If the take fails, answer `unverifiable`, write nothing and release nothing.
8. *(lock)* Write the store durably with the row added, or reused. A re-pick under the same key whose real folder name changed case updates the row's `treeDocId` (advisory 6).
   - **On success:** if the row's previous tree URI differs from the picked one and no remaining row of any `use` names it, release the previous URI (the store write first, then the release, as forget does). Answer `{canon, label, kept:true}`.
   - **On write failure** (MC-13158(5)): a write failure is the durable write returning `Err`, which happens only before the rename publishes the file. `Ok(false)` (published, directory flush failed) counts as success and answers `kept:true`, because that case is a crash window the sweep and reconcile cover (Gate 1 r3 E7; OBS `durable_write.rs:425-468`, `folder_fs/held_file.rs:326-362`). On `Err`, release the picked URI **only if `took`**, change no row and answer the refusal `store-write-failed`.
     - A grant that was already held at step 6 is released by nothing: its row still exists on disk and still names it.
     - The page binds nothing. Android's `PickReply` is never `kept:false`.

**Other entry points (advisory 2).** Add: if the store write of `forget`, `retain` or `forget_all` fails, they answer `io` and release nothing. The row and its grant both stay, so they agree.

**Wire codes.** S1a appends `store-write-failed` after r3's `root-revoked` and `provider-unsupported`, in `folder_fs::Code` and `folderBackend.ts` `FOLDER_CODES` (T-A19).

**Page-route tree refusal (E2).** Replace the `android_verdict` call-site sentence with:

> "In `fs_guard::android_verdict`'s `read-only-content-url` branch (OBS `fs_guard.rs:89-94`), the predicate runs on both `path` and `url.as_str()`, as `foreign_content_uri` does (`fs_guard.rs:92`). `SafeFilePath` normalizes dot segments: `..././tree/...`, `.../%2e/tree/...` and `.../a/../tree/...` all serialize as `.../tree/...`, so only `url.as_str()` names a tree (url 2.5.9 probe `g2probe`, Gate 1 r2: raw false, `as_str` true)."

**Amended pinned tests (E3).** The `t4` open half and `r12` use a **test-local oracle** instead of calling `names_document_tree`:
- The oracle is a literal list, `TREE_FORM_ROWS`, of the tree-form `uris.txt` rows. Today that is the single row `content://com.android.externalstorage.documents/tree/primary%3ADownload`.
- A completeness assertion keeps the list honest: every fixture row whose lower-cased text contains `/tree/` must be in the list.
- The amended expectation is `row.accept && !TREE_FORM_ROWS.contains(row)`.
- The tests use no new symbol, so they compile at 8b8335347 and fail there on the intended defect. They also do not share a mutant of `names_document_tree` (no circular expectation).

**S3 row, Move (N2).** Replace r3's "Move (F6)" sentence with:

> "Move: precheck that the exact target name is free in the target directory. Step 1 `move_into(src_dir, name, dst_dir)` runs **only when `src_dir != dst_dir`**. Step 2 `rename_noreplace(dst_dir, name, new_name)` runs **only when the name differs**. A same-directory rename is therefore one `rename_noreplace` call. **Rollback applies only when step 1 ran**: on a step-2 failure, `move_into(dst_dir, name, src_dir)` and answer step 2's code, with the entry settled as not applied. A failed rollback answers `TreeErr::Unknown`, and the entry stays pending. When step 1 did not run, a step-2 failure answers its own code with no further call."

- **Undo** takes the same path. A move's undo executes through `backend.move` (OBS `folderUndo.ts:530-536`), which is `folder_move` (`folderBackend.ts:324`), the S3 routine. Undo of an in-folder rename is therefore also a single `rename_noreplace`.

S3's expected files are unchanged. S2 additionally adds the `folderPickLinkNotSaved` key (name INF; ui-copy picks the final key) to `src/lang/en.ts` and all 7 non-English locales (MC-058; localeParity). It also adds the `store-write-failed` mapping in `WorkspaceManager.svelte`.

## Expected files

As r3, with these additions:
- S1a: `folderBackend.ts`/`folderBackend.test.ts` and `folder_fs/{mod,tests}.rs` now carry three new codes.
- S2: `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`, `WorkspaceManager.svelte` and `WorkspaceFolderSection.svelte.test.ts` (new key and mapping).

## Invariants and compatibility

As r3; I-1 and I-4 are unchanged. Amended and added:

- **I-13 (amended, N2):** a move or rename either completes, lands back at its source (only when step 1 ran), or answers `Unknown` with the entry still pending. A same-directory rename makes no `move_into` call.
- **I-14 (new, N1):** outside a crash window, no pick leaves a grant without a row. A pick that does not end with a durable row releases the grant whenever step 7 ran (`took`), and never one that step 6 found held for its own honoured row. A persisted grant step 7 retakes without such a row is an orphan, and releasing it is correct (Gate 1 r3 E6). If the release itself fails, the grant is an orphan until the next process's sweep, the same as a crash window.
- **I-15 (new, advisory 2):** a failed store write in forget, retain or forget_all releases nothing.

**Compatibility:**
- Additions to the wire list are additive (T-A19).
- The desktop `kept:false` path and its copy are unchanged (OBS `roots.rs:268-273`).

## Acceptance scenarios

As r3, with these additions:

- **Scenario 8 adds:** a failed store write during a pick binds nothing, releases the grant the pick took and shows the new copy. A failed write during forget releases nothing.
- **Scenario 10 adds:** a rename within one directory succeeds, and so does its undo.

The device rows are unchanged. D-12 already covers rename and undo; it now explicitly includes an in-folder rename. A write failure cannot be injected on the device, so it is host-only.

## Required tests

As r3, with these changes. Every RR is DESIGNED, NOT DEMONSTRATED.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T-A16 (rows replaced, E2) | 4 | **RR** | **8b8335347**: `android_verdict("open", {path})` returns `Ok(())` (`fs_guard.rs:89-107`) | T-A15's rows; the old `.../a/./tree/...` row is replaced by `content://<auth>/./tree/...`, `content://<auth>/%2e/tree/...` and `content://<auth>/a/../tree/...` (raw false, `as_str` true per the Gate 1 r2 probe) |
| **T-A17b** amended `t4` open half (`fs_boundary_tests.rs:1389-1407`) | 4 | **RR** (amended pinned test, test-local oracle) | **8b8335347**: compiles (no new symbol); the open verdict for the `TREE_FORM_ROWS` row is `Ok`, but the expectation is refuse, so it fails "rows the policy judged differently" | `uris.txt` + `TREE_FORM_ROWS` + completeness check |
| **T-A17c** amended `r12_every_accept_row_reaches_the_opener` (`native_export.rs:3240-3253`) | 4 | **RR** (amended pinned test, test-local oracle) | **8b8335347**: compiles; the tree row reaches the opener (1 call), but the expectation is refused with 0 calls | same |
| T-A7 (case added, advisory 2) | 8 | NC | none | injected store-write failure in forget/retain/forget_all: `io`, zero releases, row and grant still agree |
| T-A6 (row added, advisory 6) | 2 | NC | none | row K on `primary:Notes`; re-pick with `replacing`=K of `primary:notes` (same key, new URI): the row's `treeDocId` is updated, the old URI is released after the write, and the new grant is held |
| T-A9 / T-K1 (row added, advisory 4) | 7, 10 | NC | none | `IllegalStateException` -> `Io` |
| T-A19 (edited) | 2, 7, 8 | CG (edited) | n/a | `store-write-failed` appended |
| T-A26 (row added, E5) | 4 | NC | none | `content://auth\tree/x` -> first segment is not `tree` |
| **T-A27 `saf_pick_store_write_failure_refuses`** (N1) | 8 | NC | none | **(a)** fresh tree, injected `write_durable` failure: exactly one take then one release of the picked URI, zero rows on disk, answer `store-write-failed`, never `kept:false`. **(b)** re-pick of honoured row K with `replacing`=K, URI already persisted with R+W, injected write failure: zero takes, **zero releases**, row K unchanged on disk and still honoured, answer `store-write-failed`. **(c)** case-renamed re-pick (T-A6's new row) with a write failure: the new URI is released, the old row and the old grant are kept |
| **T-S2e `pick store-write-failed shows the link-not-saved copy`** (N1) | 8 | NC | none | Android-transport fake backend answering `store-write-failed`: the new copy shows, no binding is written, `folderPickNotKept` is not shown. The existing desktop `kept:false` test (`WorkspaceFolderSection.svelte.test.ts:451`) is unchanged (CG) |
| T-S3c (cases added, N2) | 10 | NC | none | **(iii)** same-directory rename `a/x.txt` -> `a/y.txt`: zero `move_into` calls, one `rename_noreplace` call, success; also run as the undo of a recorded in-folder rename (same call counts). **(iv)** same-directory rename whose `rename_noreplace` answers `Exists`: zero `move_into` calls (no rollback), `Exists` returned, entry not applied |

## Mutants to kill

As r3 (M1-M56; M6 and M7 retired), with these changes:

- **M43** (`android_verdict` checks only `path`) is now killed by T-A16's `/./tree`, `/%2e/tree` and `/a/../tree` rows.
- **M18 and M19:** T-A17c and T-A17b still kill them through the test-local oracle.

| Id | Breaks | Test that must fail |
|---|---|---|
| M57 | step 1 `move_into` unconditional (N2) | T-S3c (iii) |
| M58 | store-write failure in pick releases nothing (N1) | T-A27 (a) |
| M59 | store-write failure releases a grant that was already held (N1) | T-A27 (b) |
| M60 | store-write failure answers `kept:false` or `Picked` (N1) | T-A27 (a) |
| M61 | page maps `store-write-failed` to `folderPickNotKept` or binds anyway (N1) | T-S2e |
| M62 | rollback runs when step 1 did not run (N2) | T-S3c (iv) |
| M63 | forget releases despite a failed store write (advisory 2) | T-A7 |
| M64 | case-renamed re-pick keeps the old `treeDocId` (advisory 6) | T-A6 (new row) |

The main-thread rule and the managed-state placement (advisories 1 and 3) are review checks, not mutants.

## Risks and trade-offs

As r3, with these changes:

- **Transient grant (E4):** it lasts until MainActivity is destroyed or the process ends (INF).
- **New risk:** refusing the pick on a store-write failure (MC-13158(5)) costs the user a second pick after freeing space. In exchange, no binding exists that would fail on every call.
- **Restrictions table:** add a row.

| Restriction | Scope | Authority | Protected asset | Failure prevented | Workflow affected | Least restrictive alternative | MC-8040 weighing |
|---|---|---|---|---|---|---|---|
| Pick refused on a store-write failure | pick | MC-13158(5) (maintainer, 2026-12-18) | grant/row agreement | a binding that answers `not-consented` on every call, and an orphaned grant | the user frees space and picks again | a per-process overlay (Gate 1 r2 option b) | settled by the maintainer |

## Finding dispositions

### Gate 1 r1 dispositions

As r3 (F1-F7, E1 and advisories 1-7 ADDRESSED; round 2 confirmed F1-F7 and E1 CLOSED).

### Gate 1 r2 dispositions

| Finding | Disposition | Where closed |
|---|---|---|
| N1 | ADDRESSED: option (a) per the maintainer ruling MC-13158(5); new code `store-write-failed` and new copy | pick steps 6-8; I-14; T-A27, T-S2e; M58-M61 |
| N2 | ADDRESSED | S3 Move text (each step conditional; rollback only after step 1; undo takes the same path); I-13; T-S3c (iii), (iv); M57, M62 |
| E2 | ADDRESSED | call-site sentence; T-A16 rows `/./tree`, `/%2e/tree`, `/a/../tree`; M43 killer |
| E3 | ADDRESSED: test-local oracle chosen, RR kept | "Amended pinned tests"; T-A17b/T-A17c |
| E4 | ADDRESSED | Known limitations and Risks wording; the F-1 citation fix below |
| E5 | ADDRESSED: `\` added as an authority terminator | path-segment rule; T-A26 row |
| MQ1 | ANSWERED (a), MC-13158(6) | Open items 1 |
| Gate 1 r3 E6, E7 | APPLIED by the orchestrator after Gate 1 round 3 ([EDITORIAL], no further round) | I-14; pick step 8 |
| Advisories 1, 3 | ADDRESSED | Lock rules |
| Advisory 2 | ADDRESSED | Other entry points; I-15; T-A7; M63 |
| Advisory 4 | ADDRESSED | `TreeErr` mapping |
| Advisory 5 | ADDRESSED | Known limitation (case-only rename) |
| Advisory 6 | ADDRESSED | pick step 8; T-A6 row, T-A27 (c); M64 |

**E4 citation fix (applies to r3 pick step 5):** the flags refusal reads "The result flags lack read or write grant (MEASURED F-1: result flags 195 = read + write + persistable + prefix) -> `unverifiable`." F-2 stays the citation for the take.

## Premises

As r3. New premises, all REOPENED at 8b8335347:

| Id | Premise | Source |
|---|---|---|
| R33 | The desktop `kept:false` copy and where it shows | `src/lang/en.ts:6541`, `WorkspaceManager.svelte:514`, `WorkspaceFolderSection.svelte.test.ts:451` |
| R34 | The copy has 8 locale entries (en + 7) | grep `folderPickNotKept` over `src/lang` |
| R35 | Undo of a move executes through `backend.move` | `folderUndo.ts:530-536`, `folderBackend.ts:324` |

INHERITED from Gate 1 r2 evidence, not reopened by the designer:
- AOSP `FileSystemProvider.java:311-312, 336-347` (same-parent `moveDocument` throws "Already exists");
- `Uri.java:752, 794` (`\` terminator);
- the url 2.5.9 `g2probe` results;
- `mobile.rs:513` (main looper).

## Open items

1. **MQ1, answered by the maintainer 2026-12-18: (a), MC-13158(6).** The text below is kept as asked.
   - **Background:** r3 refuses externalstorage volume ids other than `primary` and `^[0-9A-F]{4}-[0-9A-F]{4}$`, including `home` and SD volumes with longer UUIDs (INF), as `provider-unsupported`. MC-13152 deferred other authorities, and MC-13158(4) says secondary volumes bind like internal ones.
   - **Options:**
     - (a) Keep the r3 refusal until LO-1.
     - (b) Accept any other volume id as a distinct volume (overlap by exact volume equality) and refuse only `home`, which would defeat the overlap check against `primary:Documents`.
   - **Recommended: (a).** It is the conservative choice, already disclosed, with Internal storage > Documents as the workaround. It is also the only choice the pool can test, since there is no SD card.
   - **What changes under (b):** under (b), pick step 5's volume rule, T-A25's rows and M54 change, and nothing else.
   - **Blocking (resolved by MC-13158(6)):** S1a's pick refusal waits for the answer, or proceeds with (a) if the maintainer prefers not to be asked (per Gate 1 r2).
2. **Unchanged from r3:** LO-1 (add "other volume-id forms" if MQ1 = a), LO-2, LO-3, the F7/D-4c stop rule, review routing and the persisted-grant cap diagnostic.
3. **Artifacts:** `plan-r1.md` to `plan-r4.md` under `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1920/`. No repository writes, and no git or index operations.

---

# Base plan: designer revision 3 (after Gate 1 round 1)


## Summary

- Plan r3 for #1920 (Android SAF folder workspaces and the shared SAF tree primitive). It revises plan r2 (`Agents/stages/1920/PLAN.md`) after the Gate 1 round 1 [REJECT] (`gate1-r1.md`), and the orchestrator accepted every finding. Maintainer answers MC-13150..MC-13159 (`Agents/mc/saf1920.md`) and the grilling report still apply. Sizing is cited as SZ §n (`Agents/stages/1920/SIZING.md` rev 2). Base: origin/main 8b8335347, worktree saf1920. All product questions are settled.
- **Changes from r2:**
  - **F1:** the tree-URI refusal follows Android's path-segment rule: split, drop empty segments, percent-decode, compare.
  - **F2:** pick runs every refusal on the picker result before taking any grant, so a refusal takes nothing and releases nothing.
  - **F3:** the document-URI encoding contract equals `Uri.encode`.
  - **F4:** two more pinned tests are amended (`t4`, `r12`), and `native_export.rs` joins S1a.
  - **F5:** one process-wide authority lock.
  - **F6:** the S3 move rolls back.
  - **F7:** the WebView content route gets the device row D-4b and a stop rule.
  - **E1:** the M17 kill list is corrected.
  - **Advisory items:** the pick uses `run_mobile_plugin_async`, volume ids are an allow list, and the r1 checklist items are adopted.
- **Transport T1:** an inline `saf-tree` Tauri plugin with a Kotlin `@TauriPlugin`. The ACL blocks the page from reaching it, and the plugin's own handler rejects every page invoke. Bytes travel as a detached descriptor that Rust adopts at once.
- **Layers:** Kotlin verbs (no policy), then the Rust `TreeIo` seam, then the Rust `saf_tree` authority (store, allow set, refusals, lock, error map), then the S2 `SafFolderFs: FolderFs` (reusing `walk.rs`), and later #410's `SyncSink`.
- **Pre-fix reproducers:** T-A15/T-A16 and the amended `t4`/`r12` at 8b8335347; S2 and S3 each add one against the previous stage's merge.

## Requirements and scope

**Promise** (SZ §1; issue #1920): a workspace can be bound to an Android SAF tree, behind the same grammar, floor, deny rules, gate, diff card and undo journal as desktop. The SZ §1 decision table carries over, plus MC-13150..13159.

**User workflow** (INF; the target state after S3):

1. **Pick.** In Workspace manager the user taps "Folder on this phone"; DocumentsUI takes two more taps (MEASURED F-1).
   - Native code checks the picker result.
   - A refusal names its reason, and no grant is taken.
   - If the result passes, native code takes the persisted grant, records it and answers `{canon:"saf:<hex>", label, kept}`.
   - If the store is unreadable or newer, the pick shows "Folders can't be saved on this phone right now. Use Forget all folders first" before any picker opens (MC-13158(2)).
   - The bind note discloses that folders are matched by name (MC-13157) and that SD cards are untested (MC-13158(4)).
2. **Use.** Utility and Hybrid chats get `folder_list`/`folder_read`/`folder_search` (S2, MC-13150).
   - Hybrid on Android uses the workspace folder, and the copy states how this differs from desktop (MC-13156).
   - S3 adds writes, moves and deletes. Each one asks every time (MC-7191) and uses pre-image + `wt` + verify. The card discloses that an interrupted write can leave a partial file, which Undo restores (MC-13151).
3. **Revoke.** Unbind, workspace delete and Forget all remove the row, then release the grant.
   - If the OS removes the grant (clear data, uninstall, eviction), folder calls answer `root-revoked`, and the run continues without folder tools and with a notice (MC-8009(4)).
   - Undo for that folder is disabled with "folder access was removed, pick it again to undo"; the entries return on a re-pick (MC-13158(3)).
   - A removed SD card answers `root-missing` (MC-13158(4)).
4. **Restore.**
   - A `.rtb`/`.bin` restore clears the bindings and releases every grant (`folderConsent.ts:454-482`, widened).
   - Auto Backup and device transfer never carry the store, which lives in the no-backup directory (MC-13155). The page record and the journal do travel (MC-3072; INF), and the S2 reconcile unbinds them on the new device: "not bound on this device, pick it" (MC-8005). The journal stays hidden and inert until the trim or a re-pick (MC-13159).

**Boundaries.**
- Workspace bindings only. Android D1 grant, handle and run commands keep answering `folder-unsupported` (MC-12800); D1 invariant 13 narrows to those (MC-13156).
- No Node or web route (MC-8003).
- #410's Android sink is out of scope.
- Other provider authorities, and externalstorage roots other than `primary` and the hex SD form, are a deferred follow-up (LO-1).

**Known limitations** (disclosed in S2/S3 copy where the user meets them; the rest are recorded in the PR):

| Limitation | Source |
|---|---|
| Same-name identity | MC-13157 |
| Non-atomic overwrite | MC-13151 |
| Local storage only | MC-13152 |
| SD cards untested | MC-13158(4) |
| Two racing file calls are checked by `expectPreHash` only (pick, forget and sweep are serialized, F5) | SZ §7 |
| Boot before the first unlock with a secure lock screen is untested | |
| Walk costs about 80 us per entry plus one IPC per directory | R-4 |
| `create_exclusive` (Gate 1 r1 advisory 2): a crash between the create and the delete of a stray suffixed name leaves an empty suffixed file in the user's folder. It is never reported as success. The user removes it; nothing sweeps it | |
| `delete_file` (advisory 3): between the stat and `deleteDocument`, another app can swap the file for a same-named directory, which the provider then deletes recursively (R-11). The Kotlin MIME check just before the call narrows the window; it cannot close it, because SAF has no delete-if-file verb | |
| A refused pick leaves the picker result's transient (non-persisted) grant on the process until the app process ends (INF; Android activity-result grant rule). No page route can use it (I-3) | |
| The `home:` root of externalstorage, and any volume id other than `primary` or `XXXX-XXXX` hex, answers `provider-unsupported` ("not supported yet"). The same folder is reachable as Internal storage > Documents | advisory 5 |

## Approach and stages

### Shared primitive (S1a defines it, S1b completes it)

**Why T1 over T2:**

- **(a) The picker path exists.** `Plugin.startActivityForResult` with `@ActivityCallback` registers through `registerForActivityResult` (OBS tauri 2.12.7 `PluginManager.kt:71-92`). Results therefore pass `MainActivity.onActivityResult`'s `checkedActivityResult` (OBS `MainActivity.kt:311-337`; androidx dispatch is INF). The externalstorage tree URI passes that check (OBS `uris.txt:2` accept).
- **(b) The page refusal is host-provable.**
  - Tauri rejects every `plugin:` command that no ACL entry names, before any handler or mobile forward (OBS `webview/mod.rs:2080-2109`, `2111-2158`). No capability names `saf-tree`.
  - Independently, the plugin's invoke handler rejects every page invoke and returns `true`, following the `fs_guard::Guarded` precedent (`fs_guard.rs:185-194`).
  - The mock harness (`fs_boundary_tests.rs:158-205`) tests the handler once `saf-tree` is in `app_plugins`.
  - wry's `ipc` enters the same path (OBS `wry-0.57.4 Ipc.kt:18-42`).
- **(c) Errors map through JSON** via `invoke.reject(kind)`.
- **The cost of T1:** mobile commands run on the main looper (INF strong: `wry android/mod.rs:538-546`, `binding.rs:275`). Every provider-I/O verb therefore runs on a plugin-owned single-thread executor and resolves the `Invoke` from there. P-7 checks this; if P-7 fails, stop and re-plan.
- **Why not T2:** it needs hand-written JNI attach, exception mapping and picker plumbing. Its one advantage, no page surface, is matched by (b).

**Calling Kotlin from Rust.**
- **The picker** uses `PluginHandle::run_mobile_plugin_async`, awaited on the async runtime (OBS tauri 2.12.7 `plugin/mobile.rs:293-326`).
  - The blocking `run_mobile_plugin` waits on `rx.recv()` (`mobile.rs:349`). If an activity recreation drops the picker callback, that call never returns and pins a blocking thread (Gate 1 r1 advisory 4).
  - With the async form, a dropped callback leaves only one pending future and the page's pending promise. There is no timeout, which mirrors the desktop pick (OBS `folder_fs/commands.rs:412-418` awaits the dialog's oneshot without one).
  - The S2 pick control is not locked while a pick is pending, so the user can start another pick.
- **Every other verb** (take, release, persisted, query, open, write verbs) is short. It uses the blocking `run_mobile_plugin` inside `spawn_blocking`. This is required for descriptor replies, which Rust must adopt in the same synchronous step.

**Descriptor handoff.**
- Kotlin calls `openFileDescriptor(uri, mode)` with mode in {`r`, `wt`, `wa`, `rw`}, never `w` (W-1). It then calls `detachFd()` and returns `{fd}`.
- Rust makes an `OwnedFd` in the same synchronous step as the blocking call, with no await or fallible step in between. It then runs `pread`, write, `set_len` and `sync_all` (FsPlugin's route, SZ §3, INHERITED).
- Listing and stat return JSON rows {id, name, mime, size, mtime, flags} (R-4).

**Document URI encoding contract** (F3; `saf_tree/uri.rs`). Rust builds every document URI. Kotlin receives a finished URI string and carries no policy.
- **Shape:** `content://<authority>/tree/<E(treeDocId)>/document/<E(docId)>`, where `docId = treeDocId + "/" + rel` and `rel` joins the grammar- and floor-checked segments with `/`.
- **E** percent-encodes, as `%XX` (upper-case hex), every UTF-8 byte outside `[A-Za-z0-9_.~!'()*-]`.
  - This includes `%`, `#`, `?`, `/`, `:`, space and every non-ASCII byte.
  - It equals AOSP `Uri.encode(s)` with no extra allowed characters, which `Uri.Builder.appendPath` uses. `DocumentsContract.buildDocumentUriUsingTree` builds with `appendPath` (INF: AOSP source cited by Gate 1 r1; P-10 checks it on the device).
- **The reason:** `grammar.rs:48-52` allows `%` and `#` in a name (OBS R10). If they were appended raw, Android would decode `x%2F.ssh%2Fid_rsa` into three segments and reach a floor file. A raw `#` would cut the id short at another file.
- **The check:** the built URI is decoded with the shared Android-rule decoder (next block), and the decoded document id must equal the intended one byte for byte (T-A10).

**Android path-segment rule** (F1). One shared function, `fs_guard::android_path_segments(s) -> Option<Vec<String>>`, mirrors AOSP `Uri.parse` + `getPathSegments` (INHERITED from Gate 1 r1's AOSP read at API 37: `Uri.java:2203-2234`).
- It finds the path of a `scheme://authority/path?query#fragment` string the way `Uri.parse` does. The authority ends at the first `/`, `?` or `#`, and any user info stays in the authority. The path ends at `?` or `#`.
- It splits the encoded path on `/`, drops empty segments and decodes each `%XX` as UTF-8. An invalid sequence becomes U+FFFD, and `+` is kept as `+` (`Uri.decode`).
- It returns `None` for a string that has no `://`. Android treats such an opaque or relative string as having no path segments.

The same function is used by:
- `names_document_tree` (below);
- the parsing of the picker result (the second decoded segment is the `treeDocId`);
- the T-A10 decode check.

**`TreeIo` trait** (Rust, `saf_tree/mod.rs`). Its method names and semantics are the contract #410 should converge on.

| Method | Semantics | SAF implementation | #410 `SyncSink` item (`410/DESIGN.md:476`) |
|---|---|---|---|
| `root()` -> Dir | Root handle after the grant and root checks; `Revoked`, `Missing` | persisted-list check + root query | (precondition) |
| `child_dir(dir, name)` -> Dir | Exact name, else `NotFound` | direct id; exact leaf checked against a list | listing |
| `list(dir)` -> Vec<Entry{name,kind,len,mtime_ms}> | Exact names and sizes; the consumer filters | `queryChildDocuments` | exact-name listing with sizes; ignore rules stay in the consumer |
| `stat(dir, name)` -> Entry | `NotFound` | single query | delete-if-size precheck |
| `open_read(dir,name)` / `read_at(f, off, buf)` | `pread`; 0 = EOF | `r` descriptor | `read_range` |
| `create_exclusive(dir, name)` -> File | `Exists` if the name is taken | create, compare the returned name byte for byte, delete the stray on a mismatch (N-5/N-6) | exclusive temp create, marker |
| `open_append` / `open_replace` -> File | `wa` / `wt` | descriptor | append-write |
| `write_all(f, bytes)`, `sync(f)` | File durability only | fd write, `fsync` | `sync_all` |
| `set_len(f, len)` | May answer `Unsupported` | `ftruncate` on `rw` [P-2] | `set_len` rollback |
| `sync_dir(dir)` | Ok, no-op; `caps().sync_dir=false` | none | `sync_dir` |
| `rename_noreplace(dir, from, to)` | Never replaces; `Exists`; a failed rename-back is `Unknown` | `renameDocument` + compare + rename back | publish |
| `move_into(from_dir, name, to_dir)` | Keeps the name. `Exists` if `to_dir` already holds the exact name (prechecked). If the returned name differs, the file is moved back and answered `Exists`; a failed move-back is `Unknown`. `Unsupported` without `FLAG_SUPPORTS_MOVE` | `moveDocument` + compare | (#1920 only) |
| `delete_file(dir, name, expect_len: Option<u64>)` | Refuses directories (`IsDir`, no call); checks the length when given | stat, Kotlin MIME check, `deleteDocument` | delete-if-size-matches |
| `free_bytes()` -> Option<u64> | Best effort, per volume | `fstatvfs` or `COLUMN_AVAILABLE_BYTES` [P-3] | free bytes |
| `caps()` | publish None/NoReplace/Link/Plain, sync_dir, set_len, read_at | SAF: publish `None` (`410/DESIGN.md:485`), sync_dir false, the rest per probe | declared capability |

`TreeErr` = {NotFound, Exists, IsDir, Revoked, Missing, Denied, Unsupported, Unknown, Io}. The consumer maps it to `folder_fs::Code`.
- A Kotlin `SecurityException` comes back as kind `security`. Rust then reads the persisted list: `Revoked` if the grant is gone, else `Denied` (`unverifiable`).
- `IllegalArgumentException` and `FileNotFoundException` map to `NotFound` (N-3).
- A root that is not found maps to `root-missing`, including a removed SD card (INF).
- A file call that passed `check` but lost its grant to a concurrent forget gets `security`, which maps to `Revoked`. That is the same answer as an OS-side revoke.

**Authority** (`saf_tree/authority.rs`). These are the only entry points that add or remove rows.

**Lock** (F5). One process-wide `std::sync::Mutex` (the `RootsLock` precedent: OBS `roots.rs:323-332`, `commands.rs:202-230`) serializes every authority section.
- Each section runs inside `spawn_blocking`, never awaits while holding the lock, and reloads the store from disk under the lock (load-modify-write). There is no cross-call cache.
- Held across these sections:
  - the sweep;
  - pick's post-picker steps 4-8;
  - forget, retain and forget_all (store write, then release);
  - `check`'s read of the store and the persisted list.
- Never held across the picker UI or across provider I/O for file calls.

**`pick(replacing: Option<key>)`** (F2: refuse before take):

1. *(no lock)* If the store is Unreadable (bad shape or newer `v`), answer `not-saved` before the picker opens (MC-13158(2)).
2. *(no lock)* Run the picker through `run_mobile_plugin_async`. A cancel answers `{cancelled}`. Kotlin returns the result URI string and the result intent's flags, and takes nothing.
3. *(no lock)* Parse with `android_path_segments`. Exactly two segments are expected, `tree` and the decoded `treeDocId` = `<volume>:<path>`. Anything else answers `invalid`.
4. *(lock)* Re-load the store. If it is Unreadable, answer `not-saved` (a concurrent change could have made it so). Run the sweep if this process has not yet run it.
5. *(lock)* Run the refusals in order on the picker result, before any take. The first match decides:
   - The authority is not `com.android.externalstorage.documents` -> `provider-unsupported` (MC-13152).
   - The volume id is neither `primary` nor `^[0-9A-F]{4}-[0-9A-F]{4}$` -> `provider-unsupported`. This covers `home` and any other root (advisory 5; same deferral, LO-1).
   - The path is empty (volume root, any accepted volume) -> `drive-root` (MC-13153, MC-8863).
   - A floor-dir segment (`floor_dir(.., fold_case=true)`) -> `floor-dir` (MC-8009(8)).
   - The tree equals, lies inside or contains the app's own external dir (`Android/data|obb/<pkg>`, any accepted volume) -> `app-data` (MC-8008(4)).
   - The tree overlaps any row other than `replacing` -> `overlap`. This counts rows of any `use`, including unknown-`use` rows. The volume id must match exactly; then the case-folded path components are compared. Different volumes never overlap (MC-8008(1)).
   - The result flags lack read or write grant (MEASURED F-2: both are required) -> `unverifiable`.

   A refusal answers its code, takes nothing, releases nothing and writes nothing.
6. *(lock)* Derive the key. If an honoured row with this key exists (a re-pick of the same tree with `replacing` = that key), skip the take if the persisted list already holds the tree URI with R+W; otherwise take.
7. *(lock)* Otherwise `takePersistableUriPermission(R|W)`. A failure answers `unverifiable` and writes nothing.
8. *(lock)* Add the row, or reuse the existing one, and write durably. If the write fails, answer `kept:false`. The fresh grant then lives for the session, and the next process's sweep releases it.

Download and its subfolders are not refused (MC-13153).

**The other entry points** (all under the lock):
- `forget(key)`, `retain(keep)` (never adds) and `forget_all`: write the store without the affected rows first, then release their tree URIs. A URI is released only if no remaining row of any `use` names the same tree. If the app dies in between, the sweep releases them.
- `forget_all` on an Unreadable store replaces it with an empty v1 and releases every persisted grant. That is safe only while folder is the sole owner (LO-3).
- `sweep`: runs once per process, at the first authority section.
  - On a Loaded or Missing store it releases persisted grants that no row of any `use` names.
  - On an Unreadable store it releases nothing.
  - Only a `NotFound` read is Missing. Any other read error is Unreadable (the `roots.rs:173-183` rule; advisory 1).
  - After an OS backup restore the OS holds no grants, so there is nothing to sweep (INF).
- `check(key)`: runs on every call. The honoured row must exist, the persisted grant must hold R+W, and the root query must succeed. The query runs outside the lock.
- Nesting is decided natively. On opaque keys the page's nesting check (`folderConsent.ts:194-203`) reduces to equality. `replacing` mirrors the page's own-workspace exclusion. Desktop already leaves root overlap to the page (`commands.rs:202-229` checks grants only), so the trust level matches.
- S2 calls `retain(honoured saf canons)` before each pick.

**Key.** `saf:` + the first 32 hex characters of SHA-256 over `authority + "\n" + volume + ":" + fold_key(path)`.
- The volume id is kept verbatim. Different volumes give different keys.
- A re-pick of the same tree gives the same key, which brings back the undo history (`folderRootKey` hashes the canon, OBS `folderUndo.ts:324-327`). MC-13157 accepts that a recreated same-name folder matches too.
- `use` is not hashed. A future `use:"sync"` row on the same tree would therefore collide with the store's unique-key rule (see LO-3).

**Store** (`saf_tree/store.rs`; MC-13155).
- **Shape:** `{"v":1,"trees":[{"key":"<32 hex>","use":"folder","authority":"<plain authority>","treeDocId":"<vol>:<path>","at":<ms>}]}`.
- **Codec:** strict. `deny_unknown_fields`; `v==1`; keys are unique lower-case hex; `use` matches `[a-z-]{1,32}`; `treeDocId` is non-empty and contains `:`.
- **Unreadable:** any violation, a newer `v`, or a read error other than `NotFound` makes the file Unreadable. An Unreadable file is honoured for nothing and never written, except by `forget_all` (MC-350; the `roots.rs:229-298` pattern).
- **Unknown-`use` rows** are loaded, never honoured, never released and written back unchanged (`grants_file.rs:19-22` pattern).
- **Location:** `<noBackupFilesDir>/.folder-roots.saf.json`, written by `write_durable` with the temp prefix `.folder-roots-saf-`. The prefix never matches `is_roots_temp_name` (T-A1).
  - Rust learns the directory from the plugin's `noBackupDir` command, which only Rust calls. It returns `context.noBackupFilesDir.absolutePath`, the same API as `ExitRecorder.kt:33` (MC-10273).
  - Rust accepts the path only if it is absolute and lies under `app_local_data_dir` (OBS tauri `path/android.rs:160-162`); otherwise it answers `io`. The result is cached per process.
- The directory is outside the page fs allow list (OBS `capabilities/android.json`), and Auto Backup excludes it (MC-10273).
- The page record `consent/folder-bindings.json` keeps its v1 shape. Its canon gains the string form `saf:<hex>`. Older builds load any non-empty canon (OBS `folderConsent.ts:75`), so the change is additive (MC-350).
- The file name is fixed for good. A later format keeps the name and bumps `v`.

**Page-route tree refusal** (MC-13158(1); S1a; F1).
- **Predicate:** `fs_guard::names_document_tree(s)` is true when `android_path_segments(s)` yields at least one segment and the first segment equals `tree`, compared ASCII case-insensitively.
  - The rule is authority-independent.
  - It mirrors `DocumentsContract.isTreeUri`, which compares the decoded first segment (`DocumentsContract.java:1463-1465`). Android itself compares case-sensitively, so refusing case variants is a harmless widening.
  - `DocumentsProvider.openFile` calls `enforceTree`, then `openDocument(getDocumentId(uri))`, both on decoded segments (`DocumentsProvider.java:234-246, 1432-1435`).
  - `ContentProvider.validateIncomingUri` collapses `//` (`ContentProvider.java:2845-2852`). Dropping empty segments covers that.
  - All four AOSP citations are INHERITED from the Gate 1 r1 read of API 37 sources. The Note 9 runs Android 10, and D-4's encoded rows close that gap on the device.
- **Call sites:**
  - `export_append::check_target`, after its `foreign_content_uri` step (OBS `export_append.rs:42`). It answers `refused-target: the target names a document tree`. This is the chokepoint for `export_append`, `native_asset`, `native_export`, `native_import` and `rtb_native` (OBS grep per Gate 1 r1: `native_asset.rs:409`, `native_export.rs:1055`, `native_import.rs:590`, `rtb_native.rs:938`, `export_append.rs:125`). `check_target` already requires `parsed.as_str() == uri` (`export_append.rs:39`), so one string is checked.
  - In `fs_guard::android_verdict`'s `read-only-content-url` branch (the `open` route, OBS `fs_guard.rs:89-94`), the predicate runs on both `path` and `url.as_str()`, as `foreign_content_uri` already does (`fs_guard.rs:92`). `SafeFilePath` can normalize the string: `.../a/./tree/...` serializes as `.../a/tree/...`.
- **Not added** to `foreign_content_uri` or `PickerResultPolicy`.
- **Pinned tests amended for this reason** (F4): the tree-form rows move to the refused side; the picker-policy and `foreign_content_uri` parity halves stay unchanged.
  - `fs_boundary_tests.rs` `t5b` (:500-520).
  - `fs_boundary_tests.rs` `t4_the_rule_over_every_uris_row_and_the_open_verdict_agree_with_the_fixture` (:1389-1407; OBS). The `foreign_content_uri(..) != row.accept` half is unchanged. The open-verdict half expects `row.accept && !names_document_tree(row)`.
  - `native_export.rs` `r12_every_accept_row_reaches_the_opener` (:3240-3253; OBS). Accept rows that name a tree must now be refused with zero opener calls; every other accept row still reaches the opener exactly once.
  - The grep for `picker-result-v1` users is COMPLETE at 8b8335347 (outside `Agents/`, `docs/` and `node_modules/`): `fs_boundary_tests.rs`, `native_export.rs`, `PickerResultPolicyTest.kt`. `PickerResultPolicyTest.kt` stays unchanged.
- **Producers:** `/tree/` appears nowhere in app sources outside `uris.txt:2` (grill §B; Gate 1 r1 grep).

**WebView content route** (F7). `MainActivity.kt:361` sets `allowContentAccess = true`. The comment just above it reads "Files picked from other apps' providers are read through content links. The app's own provider refuses this process (OwnFileProvider), so page code cannot load it." (OBS `MainActivity.kt:358-361`; `OwnFileProvider.kt:11-13`; MC-3725).
- The project has therefore treated page code as able to load other providers' content links. A tree document URI under the app's persisted grant would then bypass `check_target`, `fs_guard`, the floor and MC-7191.
- INF only (Chromium source not read): Android WebView treats `content:` as a local scheme that an `http://tauri.localhost` page cannot load as a subresource, and `fetch` refuses the scheme.
- The OBS comment points the other way, so the device row D-4b decides.
- **Placement:** S1a runs D-4b as soon as pick and the store work, before the read verbs are built.
- **Stop rule:** if any load in D-4b or D-4c succeeds, stop and re-plan before merge. The likely correction is a `shouldInterceptRequest` refusal of `content:` URLs that `names_document_tree` names. It touches `MainActivity.kt` or the wry client, both outside this plan's files, so it needs a plan revision.

### Stage table

| Stage | Approach | Expected files | Critical contract and failure scenario | Size (INF) | Depends |
|---|---|---|---|---|---|
| **S1a** grants and reads | **Order:** (1) probes P-1..P-8 and P-10; (2) the page-route tree refusal, `android_path_segments`, the store, the authority with its lock, the key and the sweep, plus the Kotlin verbs `noBackupDir`, pick (async), take, release, persisted and query; (3) D-4b/D-4c on that build, with the stop rule; (4) the `TreeIo` read half (`open r`, list, stat) and the Android branches of `folder_pick/retain/forget/forget_all/check_root`. `check_root` answers `not-saved` while the store is Unreadable. New `Code::RootRevoked` and `Code::ProviderUnsupported` | New: `src-tauri/src/saf_tree/{mod,store,authority,uri,plugin,fake,tests}.rs`; `gen/android/.../SafTreePlugin.kt`, `SafTreePolicy.kt`, `src/test/.../SafTreePolicyTest.kt`; fixtures `src/test/resources/saf-tree-v1/{uris.txt,errors.txt,encode.txt}`. Changed: `lib.rs` (`mod`, `app_plugins`), `folder_fs/{mod.rs,commands.rs,tests.rs}`, `export_append.rs`, `fs_guard.rs` (`android_path_segments`, `names_document_tree`, the `open` call), `fs_boundary_tests.rs` (t4, t5b amended; new rows), **`native_export.rs` (r12 amended)**, `folderBackend.ts` (+2 codes), `folderBackend.test.ts`, `Cargo.toml` only if the `measure` feature needs it; harness `Agents/Tools/saf-spike/` (probe phases) | Security enforcement: a forged URI enters the allow set; the page reaches plugin verbs; the page reads or writes a bound tree through `export_append`, fs `open` or a WebView load, bypassing the floor and MC-7191; an under-encoded name escapes the floor. Persisted format and location: an unreadable or newer store is overwritten; the store is backed up. Lifecycle: a refused pick releases a live grant; interleaved calls leave a row without a grant or lose an update; a stale grant outlives its row | 1,700-2,200 incl. tests | none |
| **S1b** writes | `create_exclusive`, `open_append/replace`, `set_len`, `sync`, `rename_noreplace`, `move_into` (with compare and move-back), `delete_file`, `free_bytes`; the Kotlin verbs; a `measure`-only `saf_selftest` (fixed script in a fresh random subdir; no page-supplied names or bytes) | `saf_tree/{mod,plugin,fake,tests}.rs`, `SafTreePlugin.kt`, `SafTreePolicy.kt` + JVM test | Durability and commit order: a suffixed duplicate stays silently; a rename or move lands under another name; a directory is deleted recursively (R-11) | 750-1,050 | S1a, P-2 |
| **S2** read-only workspace (MC-13150) | `SafFolderFs: FolderFs` over `TreeIo`: Dir = validated doc id, File = adopted descriptor, `final_path` None, identity from the doc id; `walk::{list,walk,read_many,hash}` and the floor reused. Android branches of `folder_list/walk/read_many/hash`. `folderAvailable` = Tauri (desktop or Android) && store2. Restore clear and the boot journal gate are widened. `resolveHeld` adds `root-revoked` to its abort list. **Reconcile at load:** a `saf:` binding whose `checkRoot` answers `not-consented` is unbound; `not-saved`/`io`/`root-revoked`/`root-missing` never unbind (MC-13159). `retain` before each pick; the pick control stays usable while a pick is pending. Bind UI and copy per `ui-copy` (bind note, Hybrid line MC-13156, MC-13158(2) message, `provider-unsupported` "not supported yet"); 7 locales (MC-058). Utility and Hybrid read tools. #349 N1 row | `saf_tree/folder_fs.rs`, `folder_fs/commands.rs`, `folderConsent.ts`, `folderUndo.ts`, `WorkspaceManager.svelte`, `utilityConversation.svelte.ts`, `workspaceModel.svelte.ts`, `src/lang/*.ts` + tests | Availability gates and binding record: restore clear does not release grants; a restored binding or its journal shows without a native row; a revoked root reads as "no folder" or as success; a pending entry is promoted while revoked | 800-1,100 | S1a |
| **S3** writes and undo | MC-13151: pre-image (refuse if it cannot be saved, MC-8008(3)) -> `open_replace` -> write -> sync -> re-stat size and hash -> Undo offered on a mismatch. Create via `create_exclusive`. **Move (F6):** precheck that the exact names are free; step 1 `move_into(src_dir, name, dst_dir)`; step 2, only when the new name differs, `rename_noreplace(dst_dir, name, new_name)`. On a step-2 failure, roll back with `move_into(dst_dir, name, src_dir)` and answer step 2's code; the journal entry is settled as not applied. A failed rollback answers `TreeErr::Unknown` (mapped as T-B2 maps it), and the entry stays **pending** for `resolveHeld` and the check-all conflict step. Delete via `delete_file`. Journal reused; caps per MC-13154. **Undo pause:** `checkConsent` passes `root-revoked` through; precheck, execute and the undo panel disable Undo with the MC-13158(3) message. Approval-card partial-write line | `saf_tree/folder_write.rs`, `folder_fs/commands.rs` (write branches), `folderUndo.ts`, the undo panel component (S3 locates it), `src/lang/*.ts` | Durability and commit order: an overwrite starts before the pre-image is durable; a partial write is reported as success; a half-done move strands the file under an unrecorded name; undo runs against a revoked root | 950-1,350 | S1b, S2 |
| **S4** closeout | Second-phone restore, Hybrid parity, docs, open LO-1 | docs, device rows | none | docs | S3 |

**S1a probe rows and stop rules** (Note 9 pool, synthetic data; the maintainer taps picks by hand):

| Row | What | If it fails |
|---|---|---|
| P-1 | `pread` at 0, middle and past EOF on `r` | `caps.read_at=false`; read-and-discard; #410 told |
| P-2 | `ftruncate` shorter and longer on `rw`; re-stat | `set_len` -> `Unsupported`; #410 chooses its fallback |
| P-3 | Free space via `fstatvfs` and `COLUMN_AVAILABLE_BYTES` (internal storage only) | `free_bytes()=None`; the undo budget uses caps only |
| P-4 | `wt` write through a detached descriptor, sync, exact size | Stop S1b/S3; re-plan the write half |
| P-5 | Revoke by uninstall only | Diagnostic |
| P-6 | `getPersistedUriPermissions().size` after the picks | Diagnostic |
| P-7 | Plugin round trip, a 1000-entry list, verb off the main looper, `noBackupDir` under the data dir, async picker reply | Stop: plan-level finding |
| P-8 | `pread`/`fstat` after the provider's close-listener path | Diagnostic |
| P-9 | = D-4b/D-4c (WebView and plain-document routes), run in S1a step (3) | Any success: stop and re-plan before merge |
| P-10 | Kotlin harness: `DocumentsContract.buildDocumentUriUsingTree` over the `encode.txt` raw ids equals the fixture's expected URIs (MC-329: real producer) | Fixture or builder differs: stop, correct E and the fixture, re-run T-A10 |

R-11 indicates (inferred from result and timing) that deletes are recursive.

## Expected files

See the stage table. S1a now also changes `src-tauri/src/native_export.rs`, in its test module only (F4).

Never touched, unless the F7 stop rule fires (in which case the plan is revised first):
- `capabilities/*.json` and `tests/fixtures/android-boundary.json`;
- `AndroidManifest.xml`, `MainActivity.kt`, `OwnFileProvider.kt`, `PickerResultPolicy.kt`, `PickerResultPolicyTest.kt`, `ImportPickCapture.kt`;
- `ExitRecorder.kt` (read only, as the precedent);
- the `fs_guard::foreign_content_uri` rule;
- the desktop roots and grants files and their codecs;
- `.bin`/`.rtb` writers and readers, and store2.

## Invariants and compatibility

- **I-1** The allow set is the store's honoured rows. Only the result of `pick`'s native picker adds a row. Page input is compared, never added.
- **I-2** No URI or doc id crosses to the page, only `saf:<hex>` and a label.
- **I-3** No page-reachable route accepts a URI that Android's segment rule makes a tree URI (MC-13158(1)).
  - The routes are `check_target` (`export_append`, `native_asset`, `native_export`, `native_import`, `rtb_native`) and fs `open`.
  - The WebView's own `content:` loading (`allowContentAccess = true`, `MainActivity.kt:361`) is covered by the D-4b evidence, under its stop rule.
  - No capability names `saf-tree`, and its page handler rejects everything.
- **I-4** A grant is taken only after every refusal has passed, and only for the picked tree. A refusal takes and releases nothing. Forget, retain-drop, forget-all and restore clear write the store first, then release a tree URI that no remaining row names. The sweep releases only orphans, and only on a Loaded or Missing store.
- **I-5** An Unreadable or newer store is honoured for nothing, kept byte-equal and blocks pick before the picker. Only `forget_all` replaces it. Only a `NotFound` read is Missing. Unknown-`use` rows are never honoured or released and are written back unchanged.
- **I-6** Kotlin carries no policy. Every segment passes `grammar` and the floor in Rust. Every URI is built in tree form under the encoding contract, and decoding it by Android's rule gives back exactly the intended doc id.
- **I-7** A directory never reaches `deleteDocument` through a Rust decision. The swap window is a known limitation.
- **I-8** No write uses mode `w`. A create, rename or move is accepted only when the returned name is byte-equal.
- **I-9** The store lives only in `noBackupFilesDir` (MC-13155).
- **I-10** The volume id is part of the key and of the overlap check. Only `primary` and the hex SD form are accepted.
- **I-11** A `saf:` page binding with no native row (`not-consented`) is unbound at load. Every other refusal keeps it, and the reconcile never deletes journal entries (MC-13159).
- **I-12** Every authority section (pick steps 4-8, forget, retain, forget_all, sweep, `check`'s read) runs under one process-wide lock. In every state outside the lock, the honoured rows and the persisted grants they name agree, except for the crash windows the sweep covers.
- **I-13** A move either completes, lands back at its source, or answers `Unknown` with the journal entry still pending. It is never reported as done or not-applied while the file sits elsewhere.

**Compatibility.**
- `.bin`/`.rtb` are untouched, and bindings are device-local (MC-8005, MC-175/223).
- Upstream never sees the store. MC-350: the format is forward-only, and a newer file is kept.
- Auto Backup: the store is excluded, and the S2 reconcile makes the restored page record inert (MC-3072, MC-13155, MC-13159).
- Desktop is unchanged (guards below).
- D1 invariant 13 narrows per MC-13156.
- The `picker-result-v1` fixture is unchanged. Only two consumers' expectations for its tree row change (F4).

## Acceptance scenarios

1. A synthetic folder binds and survives force-stop, app update and reboot. The page receives only `saf:<hex>` + label. A folder under Download binds.
2. Each of these is refused with its reason, and no grant is taken or released (the persisted list is unchanged):
   - a volume root;
   - another provider;
   - the `home` root;
   - a floor dir;
   - the app's external dir;
   - a tree that overlaps an existing binding (including the same tree, picked from another workspace, while it stays bound there).
3. A page `invoke('plugin:saf-tree|<any>')` is refused, and no picker opens.
4. A page `fs open` or export/import of a tree-form URI inside the bound folder is refused, in every spelling Android decodes to a tree (encoded, case and empty-segment variants). A page-context `fetch`, XHR, `<img>` or `<iframe>` of such a URI gets no bytes.
5. A page-supplied root (URI, doc id, unknown or forgotten key) answers `not-consented`/`invalid`.
6. List, read, walk and hash work. Floor files are refused with the shared text. Case variants answer `not-exact` (MC-8009(5)). Names with `%`, `#`, space or non-ASCII reach exactly the named file.
7. A revoked grant gives `root-revoked` with a notice, and Undo is disabled with the MC-13158(3) message. A re-pick restores the binding, the history and Undo.
8. Unbind, workspace delete, forget all and restore clear each release the grant. Concurrent pick, forget and sweep never leave a row without its grant or a grant without its row.
9. An unreadable or newer store, or one that fails to read, is kept byte-equal, nothing in it is honoured, and pick shows the MC-13158(2) message before any picker.
10. A create, rename or move collision is never silent. A directory delete is refused. A move whose second step fails puts the file back or leaves the entry pending. Overwrite and undo follow MC-13151/13154.
11. Desktop folder and grant behaviour, `android.json` and the boundary fixture are unchanged.
12. After an OS backup restore or device transfer:
    - there are no rows;
    - the folder shows as not bound;
    - the journal is hidden and inert;
    - the trim removes it;
    - a re-pick shows it again.
13. SD volume:
    - same-path trees on two volumes never overlap and get different keys;
    - a removed card answers `root-missing`.

    This is host-tested only (MC-13158(4)).

**Device rows.** Note 9 pool only, synthetic data, never the Fold 7. The maintainer taps the pickers by hand and runs the Settings row; the agent runs the other rows through adb/CDP.

| Row | Stage | Covers |
|---|---|---|
| D-1 | S1a | Scenario 1 |
| D-2 | S1a | Scenario 2, internal volume. Each refused tap (volume root, floor dir, app dir, overlap) gives the process the picker result's transient grant on that tree. Nothing is persisted: `getPersistedUriPermissions` is unchanged after each refusal (F2). The maintainer's tap is the consent for that transient grant. The agent force-stops the app after the row to end it. A Download pick is persisted and bound (positive) and then forgotten |
| D-3 | S1a | Scenario 3 |
| D-4 | S1a | Scenario 4, native routes: `fs open`, `export_append_b64`, `native_import` and `rtb_native_open_uri` with the plain tree document URI **and** the `%74ree` variant of a file inside the bound synthetic folder. Each is refused, and the file's bytes and mtime are unchanged |
| D-4b | S1a step (3) | Scenario 4, WebView route (F7). From the page context (CDP `Runtime.evaluate`), load a tree document URI of a file inside the bound synthetic folder with `fetch`, `XMLHttpRequest`, `<img>` and `<iframe>`. Each fails, CDP `Network` shows no successful response, and no bytes reach the page. Any success: stop and re-plan |
| D-4c | S1a step (3) | Designer addition, same stop rule. Through the MC-3725 routes (`fs open` read-only, `native_import`) and through `fetch`, load the plain non-tree form `content://com.android.externalstorage.documents/document/primary%3A<bound>%2F<file>`. Each is expected to fail with a permission denial, because a tree grant covers only tree-prefixed URIs (INF: URI-grant prefix rule; not read). Any success: stop and re-plan |
| D-5 | S1a | Scenario 7, via the `measure` release hook |
| D-6 | S1a | Scenario 8, lifecycle commands |
| D-7 | S1a, maintainer | Diagnostic: Settings on Android 10; clear storage removes the grants |
| D-8 | S1b | Scenario 10, via `saf_selftest`, including names with `%`, `#`, space and non-ASCII |
| D-9 | S2 | Scenario 6, from a chat (Utility and Hybrid) |
| D-10 | S2 | Scenario 7, mid-run |
| D-11 | S2 | `.rtb` restore on the same device, then a re-pick |
| D-14 | S2 | Diagnostic: Auto Backup restore via `bmgr`. Expect scenario 12 and no store file (UNMEASURED today) |
| D-12 | S3 | Write, overwrite, conflict, move, undo, undo after a force-stop between pre-image and write, Undo disabled while revoked |
| D-13 | S4 | Restore on a second Note 9 |

No SD card is known in the pool, so there is no SD row; this is disclosed.

## Required tests

**Classes:**
- **RR:** regression reproducer.
- **CG:** compatibility guard; may pass before and after.
- **NC:** new-contract guard over new code. It has no pre-fix base and counts as CG under the doctrine; its strength is the kill list.
- **DX:** diagnostic.

Every RR is DESIGNED, NOT DEMONSTRATED.

**Fixtures (MC-329):**
- Store fixtures come from the Rust encoder, and negative fixtures are mutations of encoder output.
- Tree URIs use the measured producer form `content://com.android.externalstorage.documents/tree/primary%3A<path>` (F-1). Document URIs follow the encoding contract.
- `encode.txt` holds raw doc ids and the URIs `buildDocumentUriUsingTree` gives for them. The expected strings are hand-derived from the `Uri.encode` rule and checked on the device by P-10.
- SD forms use `1A2B-3C4D%3A<path>` (INF; unmeasured).
- Encoded and empty-segment page-route variants are derived from `uris.txt:2` by the stated edits.
- Error kinds live in `saf-tree-v1/errors.txt`, shared by the JVM and Rust tests.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T-A1 `saf_store_codec_*` | 9 | NC | none (new module) | encoder output + mutated negatives; v2; unknown key; duplicate key; upper-case hex; temp name vs `is_roots_temp_name` |
| T-A2 `saf_store_unreadable_kept_byte_equal` | 9 | NC | none | Unreadable file through forget/retain/pick; bytes compared; only `forget_all` rewrites |
| T-A3 `saf_unknown_use_rows_kept_unhonoured` | 9 | NC | none | encoder row with `use:"sync"`; never released by forget, retain or sweep |
| T-A4 `saf_page_root_never_enters_allow_set` | 5 | NC (cannot be RR: at 8b8335347 every Android folder command answers `folder-unsupported`) | none | tree URI, doc URI, raw doc id, never-picked key, forgotten key, upper-case key; `retain` never adds |
| T-A5 `saf_pick_refusals_take_and_release_nothing` | 1, 2 | NC | none | fake picker results: other authority, `home:Docs`, `abc:Docs`, `primary:`, `1A2B-3C4D:`, floor dir, `Android/data/<pkg>`, flags without write. Each asserts the code, **zero take, zero release** and unchanged store bytes. Positive: `primary:Download/Proj` binds with exactly one take |
| T-A6 `saf_overlap_folded_nested_and_replacing` | 2 | NC | none | row R(`primary:Notes`) with a persisted grant; picks `primary:notes/sub`, `primary:NOTES`, a parent, with and without `replacing`. **New row (F2):** pick `primary:Notes` without `replacing` -> `overlap`, zero releases, and R is still honoured with its grant present. Unknown-`use` row on T -> `overlap` |
| T-A7 `saf_every_forget_path_releases` | 8 | NC | none | forget, retain-drop, forget_all (Loaded/Unreadable); the store write precedes the release; no release while another row names the tree |
| T-A8 `saf_sweep_by_store_state` | 4-5, 9 | NC | none | Loaded / Missing / Unreadable × {row grant, orphan grant, unknown-use grant}. Restore case: Missing + no grants -> zero releases. **Advisory 1:** a read failing with a non-NotFound error (injected `PermissionDenied`) -> Unreadable, zero releases |
| T-A9 `saf_error_map` | 7, 13 | NC | none | `errors.txt` kinds; security with and without the grant; root not found -> `root-missing` |
| T-A10 `saf_uri_builder_encoding_and_bad_segments` | 6 | NC | none | Refused with zero adapter calls: `.`, `..`, empty, `a/b`, `:`. **F3 rows:** `a%b`, `x%2F.ssh%2Fid_rsa`, `%25`, `a#b.txt`, `a b.txt`, `é.txt`, `日本.md`, `q?.txt` (refused by grammar). Each built URI equals its `encode.txt` row, and `android_path_segments` gives back exactly the intended doc id |
| T-A11 `saf_key_derivation` | 7 | NC | none | case variants of the path; two volumes |
| T-A12 `saf_tree_page_invoke_refused_by_acl` | 3 | CG (of the ACL rule itself, R2; it passes before and after, and the mock harness never reads `capabilities/*.json`, so it kills no capability mutant) | passes before and after | mock harness `android`: `plugin:saf-tree|pick`, `|open`, unknown command |
| T-A13 `saf_tree_page_handler_rejects_all` | 3 | NC | none | mock invoke: `true` + `refused-saf:` |
| T-A14 `no_capability_names_saf_tree` | 3 | CG | passes before and after | `capabilities/*.json` |
| **T-A15 `t5c_check_target_refuses_tree_form_uris`** | 4 | **RR** | **8b8335347**: `check_target` returns `Ok` for `uris.txt:2` and the encoded rows, so the test fails "expected Err, got Ok" | `uris.txt:2`; built tree document URI; second authority; **F1 rows** `/%74ree/`, `/%74%72%65%65/`, `/%74REE/`, `/TREE/`, `//tree/`, `content://0@com.android.externalstorage.documents/%74ree/primary%3AProj/document/primary%3AProj%2F.env`. Negatives (still `Ok`): `/document/primary%3AX`, `/treeX/`, `/%74ree%2Fx/` (decodes to `tree/x`, not a tree to Android) |
| **T-A16 `t4c_android_open_refuses_tree_form_uris`** | 4 | **RR** | **8b8335347**: `android_verdict("open", {path})` returns `Ok(())` (`fs_guard.rs:89-107`), so the test fails | T-A15's rows, plus `.../a/./tree/...`, which only `url.as_str()` names as a tree |
| T-A26 `android_path_segments_mirrors_uri_rule` | 4, 6 | NC | none | empty segments dropped; `%XX` decoded; invalid `%` -> U+FFFD; `+` kept; `?`/`#` end the path; user info stays in the authority; no `://` -> `None` |
| T-A17 picker policy and `foreign_content_uri` parity: `PickerResultPolicyTest.kt` unmodified, and the rule half of `t4` unmodified | 1 | CG | passes before and after | `uris.txt` |
| **T-A17b amended `t4` open-verdict half** (`fs_boundary_tests.rs:1389-1407`) | 4 | **RR** (amended pinned test) | **8b8335347**: the open verdict for `uris.txt:2` is `Ok`, but the amended expectation is `accept && !names_document_tree` = refuse, so it fails "rows the policy judged differently" | `uris.txt` |
| **T-A17c amended `r12_every_accept_row_reaches_the_opener`** (`native_export.rs:3240-3253`) | 4 | **RR** (amended pinned test) | **8b8335347**: the tree accept row reaches the opener (1 call), but the amended expectation is refused with 0 calls | `uris.txt` |
| T-A18 existing boundary suites (`fs_boundary_tests.rs` except the amended t4/t5b, `native_export.rs` except r12, `tauriCapabilities.test.ts`, `androidBoundary.producers.test.ts`) | 11 | CG | passes before and after | `android-boundary.json` unchanged |
| T-A19 wire list with `root-revoked`, `provider-unsupported` appended | 2, 7 | CG (edited) | n/a | |
| T-A20 `folder_r11_non_desktop_answers_folder_unsupported` + new `android_handle_calls_stay_unsupported` | 11 | CG / NC | first passes before and after | |
| T-A21 `saf_sd_volume_key_overlap_missing` | 13 | NC | none | `1A2B-3C4D:Docs` vs `primary:Docs`; `1A2B-3C4D:Docs` vs `1A2B-3C4D:docs/x`; root not found with the grant present -> `root-missing` |
| T-A22 `saf_store_path_in_no_backup` | 12 | NC | none | reported dir under the data dir; outside or relative -> `io` |
| T-A23 `saf_pick_refused_before_picker_when_unreadable` | 9 | NC | none | Unreadable and v2 stores: `not-saved`, zero picker or take calls; a store made Unreadable during the picker -> `not-saved` at step 4, zero take |
| **T-A24 `saf_authority_serializes_pick_forget_sweep`** (F5) | 8 | NC | none | Fake with event recording and barriers. (a) forget(K) runs while pick(T→K) waits in the picker; pick then completes, and row K and the grant on T agree. (b) A `release` hook in forget starts pick's post-picker section on another thread; the recorded order never puts pick's take or write between forget's write and release. (c) A `take` hook in pick triggers the first sweep on another thread; the sweep never releases the just-taken grant, and the final state has row and grant. (d) retain during the picker is not lost by pick's write |
| T-A25 `saf_volume_id_allow_list` (advisory 5) | 2, 13 | NC | none | `primary`, `1A2B-3C4D` accepted; `home`, `1a2b-3c4d`, `1A2B3C4D`, `abc`, empty -> `provider-unsupported`, zero take |
| T-K1 `SafTreePolicyTest` (exception -> kind; directory MIME; modes `r/wt/wa/rw`) | 7, 10 | NC (JVM, CI `:app:testUniversalDebugUnitTest`) | none | `errors.txt` |
| T-B1 `saf_create_exclusive_name_compare` | 10 | NC | none | fake returns `dup (1).dat`, `case (1).dat`, `noext.txt`: stray deleted + `Exists` |
| T-B2 `saf_rename_mismatch_renames_back_or_unknown` | 10 | NC | none | rename-back success and failure |
| T-B3 `saf_delete_refuses_directory_without_call` | 10 | NC | none | fake stat of a directory; zero deletes |
| T-B4 `saf_write_modes_never_w` | 10 | NC | none | recorded modes |
| T-B5 `saf_set_len_unsupported_caps` | P-2 | NC | none | |
| T-B6 `saf_move_into_name_compare_and_move_back` | 10 | NC | none | exact name present in the target -> `Exists` with zero calls; fake returns `x (1).txt` -> moved back + `Exists`; move-back failure -> `Unknown` |
| T-S2a `folderAvailable`; Android restore clear calls `forgetAll` and writes nothing on failure; boot journal gate and trim on Android | 8, 11, 12 | NC + CG (desktop cases pass before and after) | none | desktop tests parameterised |
| T-S2b `saf_folder_fs_reuses_walk_floor_exact` | 6 | NC | none | fake tree with `.env`, `.ssh/x`, `Foo` vs `foo`, `a%2Fb`-named file |
| T-S2c reconcile unbinds `saf:` bindings without a native row | 12 | NC | none | fake backend answering `not-consented` / `not-saved` / `root-revoked` / `io` / ok; one desktop canon; only `not-consented` unbinds; journal kept; re-bind lists it again |
| **T-S2d `resolveHeld keeps pending on root-revoked mid-pass`** | 7 | **RR** | **S1a merge**: a fake `hash` answering `root-revoked` is treated as `blocked`, so the verdict becomes `done` and the entry is promoted (OBS `folderUndo.ts:413-421`; the abort list at :415 lacks `root-revoked`). The "still pending" assertion fails | journal with one pending `replace` entry |
| T-S3a pre-image before `wt`; refuse when the pre-image fails; a verify mismatch offers Undo | 10 | NC | none | fake failing at each step |
| **T-S3b `undo refused with root-revoked while access is removed`** | 7 | **RR** | **S2 merge**: `checkConsent` maps every non-`not-consented` code to `root-missing` (OBS `folderUndo.ts:684-686`), so the expected `root-revoked` refusal fails | journal with done entries + revoked fake |
| T-S3c `saf_move_two_step_rolls_back` (F6) | 10 | NC | none | `a/x.txt` -> `b/Y.txt` with `b/y.txt` present. (i) Step 2 answers `Exists`, rollback succeeds: the file is back at `a/x.txt`, the move's code is returned, and the entry is not applied. (ii) Step 2 fails and the rollback fails: `Unknown`, and the entry stays pending (`resolveHeld` does not promote it) |
| DX-P1..P10, D-4b, D-4c, D-7, D-14 | | DX | | device |

## Mutants to kill

| Id | Breaks | Test that must fail |
|---|---|---|
| M1 | parse accepts an unknown key | T-A1 |
| M2 | `retain`/`forget` writes an Unreadable store | T-A2 |
| M3 | unknown-`use` row dropped, honoured or released | T-A3 |
| M4 | `contains` accepts any well-formed key | T-A4 |
| M5 | `retain` adds missing keys | T-A4 |
| M6 | retired in r3: there is no refusal release left to skip (F2); M44/M45 replace it | n/a |
| M7 | retired with MC-13153 | n/a |
| M8 | overlap fold removed | T-A6 |
| M9 | `replacing` excludes every row | T-A6 |
| M10 | `forget` skips `release` | T-A7 |
| M11 | sweep runs on an Unreadable store | T-A8 |
| M12 | sweep skipped | T-A8 |
| M13 | security always mapped to `Revoked` | T-A9 |
| M14 | builder skips `grammar` | T-A10 |
| M15 | key fold removed | T-A11 |
| M16 | page handler returns `false` | T-A13 |
| M17 | a capability gains `saf-tree:*` | **T-A14 only** (E1; T-A12 does not read capabilities) |
| M18 | tree check removed from `check_target` | T-A15, T-A17c |
| M19 | tree check removed from `android_verdict` | T-A16, T-A17b |
| M20 | tree check moved into `foreign_content_uri` | T-A17 |
| M21 | tree check matches only externalstorage | T-A15 (second authority) |
| M22 | create name compare skipped | T-B1 |
| M23 | stray not deleted | T-B1 |
| M24 | failed rename-back answers a definite code | T-B2 |
| M25 | Rust directory refusal removed | T-B3 |
| M26 | Kotlin directory MIME check removed | T-K1 |
| M27 | `wt` -> `w` | T-B4, T-K1 |
| M28 | Android restore clear skips `forgetAll` | T-S2a |
| M29 | overwrite before pre-image | T-S3a |
| M30 | other authority accepted or answered with another code | T-A5 |
| M31 | overlap compares paths without the volume | T-A21 |
| M32 | volume dropped from the key | T-A21, T-A11 |
| M33 | store path joined onto `app_local_data_dir` | T-A22 |
| M34 | pick proceeds on an Unreadable store | T-A23 |
| M35 | reconcile unbinds on `not-saved` | T-S2c |
| M36 | reconcile skipped | T-S2c |
| M37 | boot gate left desktop-only | T-S2a |
| M38 | `root-revoked` removed from the `resolveHeld` abort list | T-S2d |
| M39 | `checkConsent` maps `root-revoked` to `root-missing` | T-S3b |
| M40 | volume root check limited to `primary` | T-A5 (SD row) |
| M41 | raw first-segment compare (no percent-decode) (F1) | T-A15 (`%74ree` rows), T-A16, T-A26 |
| M42 | empty segments not dropped (F1) | T-A15 (`//tree`), T-A16, T-A26 |
| M43 | `android_verdict` checks only `path`, not `url.as_str()` (F1) | T-A16 (`/./tree` row) |
| M44 | refusal releases unconditionally (F2) | T-A6 (new row: R loses its grant), T-A5 |
| M45 | take before the refusals (F2) | T-A5 (zero-take assertion) |
| M46 | raw name appended without encoding (F3) | T-A10 |
| M47 | E leaves `%` (or `#`) unencoded (F3) | T-A10 (`%25`, `a#b.txt` rows) |
| M48 | pick's take and store write not under the lock, or the store not reloaded under it (F5) | T-A24 (c), (d) |
| M49 | forget releases outside the lock (F5) | T-A24 (b) |
| M50 | sweep runs outside the lock (F5) | T-A24 (c) |
| M51 | S3 move without rollback (F6) | T-S3c (i) |
| M52 | failed rollback answered as a definite code, or the entry settled (F6) | T-S3c (ii) |
| M53 | non-NotFound read error classified Missing (advisory 1) | T-A8 |
| M54 | volume id allow list removed (advisory 5) | T-A25 |
| M55 | `move_into` name compare skipped | T-B6 |
| M56 | release skips the "no remaining row names the tree" check | T-A7, T-A3 |

Mutants run in scratch copies only (`node vitest.mjs` / `cargo test --lib`), never in the worktree. The async pick (advisory 4) and the lock's no-await rule are review checks, not mutants. The host cannot observe a dropped Android callback.

## Risks and trade-offs

- **T1 commands run on the main looper** (INF). The executor and P-7 gate this.
- **Descriptor leak** if a reply carrying an fd is dropped. The blocking call followed by immediate adoption prevents it; review checks it.
- **WebView content route** (F7). The project's own comment (`MainActivity.kt:358-360`) assumes page code can load other providers' content links. If D-4b or D-4c succeeds, S1a stops before merge, and the fix touches files outside this plan. That is the largest open technical risk, and it is bounded by the stop rule.
- **Transient grant after a refused pick** (INF). It lasts until the app process ends, and only page routes could use it, which I-3 closes. D-2 ends it with a force-stop.
- **The tree refusal** blocks a hypothetical import provider that answers `GET_CONTENT` with a tree-form URI. None has been observed (grill §B).
- **Deterministic key.** Harmless under I-1. MC-13157 accepts same-name matching, and the undo conflict step stays the guard.
- **`forget_all` on an Unreadable store** releases every grant (LO-3).
- **The lock serializes** pick's post-picker section with forget, retain and sweep. These are short, and file I/O and the picker UI stay outside it.
- **The volume allow list** may refuse a real SD card whose id is not `XXXX-XXXX` upper-case hex (INF; untested, MC-13158(4)). The user sees "not supported yet", and LO-1 carries it.
- **The no-backup store vs a restored page record:** T-S2c pins the reconcile's `not-consented`/`not-saved` split.
- **SD cards are untested.** FAT/exFAT limits are covered by the name compare and the size verify (INF).
- **Auto Backup restore is UNMEASURED** (D-14).
- **Upstream compatibility:** none affected.
- **Do not build:**
  - anything in SZ §9;
  - MainActivity or manifest changes (unless the F7 stop rule fires and the plan is revised);
  - changes to `foreign_content_uri` or `PickerResultPolicy`;
  - URIs or doc ids on the wire;
  - `measure`/`saf_selftest` in release builds;
  - a grant-count limit;
  - journal deletion by the reconcile;
  - recovery of corrupted fork-local state;
  - a pick timeout.

### Product restrictions (MC-8040 weighing)

| Restriction | Scope | Authority | Protected asset | Failure prevented | Workflow affected | Least restrictive alternative | MC-8040 weighing |
|---|---|---|---|---|---|---|---|
| Provider limit (externalstorage, `primary` + hex SD) | pick | MC-13152 (deferral) | correct overlap and identity | undefined overlap and resolve; cloud stubs | Drive, vendor providers and the `home` root until LO-1 | any provider, best effort | weighed by the maintainer (deferral); `home` is the same deferral, and its folder is reachable via Internal storage |
| Volume root refusal | pick | MC-13153, MC-8863 | all shared storage | a grant over every user file | none of note | none | settled |
| Download | none (allowed) | MC-13153 | n/a | n/a | n/a | n/a | allowed |
| Floor-dir refusal | pick | MC-8009(8) | secrets | binding `.ssh` | none | none | settled |
| App external dir | pick | MC-8008(4) | app data | the model touching app files | none of note | none | settled |
| Overlap | pick | MC-8008(1)/MC-8004 | one folder per workspace | a shared folder | a nested bind needs `replacing` or an unbind | none | settled |
| Directory delete refusal | `delete_file` | desktop parity (`write.rs:540`) | user folders | recursive delete | as desktop | none | not new |
| Grant-count limit | none | none | none | none | none | none | nothing proposed |
| Tree-URI refusal on page routes | `check_target`, fs `open` | MC-13158(1) | gate, floor, MC-7191 | page reading or overwriting bound files | none known | n/a | settled |
| Pick refused while the store is unreadable | pick | MC-13158(2) | grant hygiene, MC-350 | a grant with no durable row | Forget all first | n/a | settled |
| Undo paused while revoked | Undo | MC-13158(3) | correct undo | undo against an untouchable root | waits for a re-pick | n/a | settled |

## Finding dispositions

### Gate 1 r1 dispositions

| Finding | Disposition | Where closed |
|---|---|---|
| F1 (tree predicate bypassed by encoded or empty-segment spellings) | ADDRESSED | Approach "Android path-segment rule" and "Page-route tree refusal" (decode-and-compare mirror, both strings in `android_verdict`, AOSP citations with the API 37 residual); I-3; T-A15/T-A16 F1 rows, T-A26; M41-M43; D-4 `%74ree` row |
| F2 (a refused pick releases a live grant) | ADDRESSED (Simpler path adopted) | Authority `pick` steps 3-8 (refusals on the picker result before any take; the step-6 release is gone); I-4; T-A5 (zero take, zero release), T-A6 new row; M44, M45 (M6 retired); D-2 text |
| F3 (document URI encoding unspecified) | ADDRESSED | Approach "Document URI encoding contract" (E = `Uri.encode` set, `%` included; the grammar allows `%` and `#`); I-6; `encode.txt`; T-A10 F3 rows; M46, M47; P-10 |
| F4 (pinned `t4` and `r12` would fail) | ADDRESSED | "Page-route tree refusal" amended-tests list; T-A17 corrected, T-A17b/T-A17c (RR); T-A18 corrected; `native_export.rs` in S1a files; `picker-result-v1` grep COMPLETE (3 files) |
| F5 (no serialization of the authority) | ADDRESSED | Authority "Lock"; pick step 4 reload; I-12; T-A24 (a)-(d); M48-M50 |
| F6 (two-step move has no rollback) | ADDRESSED | S3 row (order, rollback, pending on a failed rollback); `TreeIo.move_into` row; I-13; T-S3c, T-B6; M51, M52, M55 |
| F7 (WebView content route unexamined) | ADDRESSED (closure by device evidence under a stop rule) | Approach "WebView content route"; I-3; D-4b (plus the designer's D-4c); P-9; S1a step (3); Risks |
| E1 (M17 kill list) | ADDRESSED | M17 -> T-A14 only; T-A12 class note |
| Advisory 1 (non-NotFound read error) | ADDRESSED | Store "Unreadable"; sweep bullet; I-5; T-A8; M53 |
| Advisory 2 (`create_exclusive` crash stray) | ADDRESSED as a known limitation | Requirements, Known limitations |
| Advisory 3 (`delete_file` swap window) | ADDRESSED as a known limitation | Requirements, Known limitations; I-7 |
| Advisory 4 (blocking pick call) | ADDRESSED | "Calling Kotlin from Rust" (`run_mobile_plugin_async`, no timeout, desktop precedent); P-7; Do not build (no timeout) |
| Advisory 5 (`home` and other volume ids) | ADDRESSED (decided: refuse as `provider-unsupported`) | pick step 5; I-10; T-A25; M54; Known limitations; restrictions table |
| Advisory 6 (key without `use`) | ADDRESSED | Key bullet; LO-3 |
| Advisory 7 (D-2 text) | ADDRESSED | D-2 row |

## Premises

**REOPENED** (read at 8b8335347 or in the pinned crate source):

| Id | Premise | Source |
|---|---|---|
| R1 | tauri 2.12.7, wry 0.57.4, jni 0.21.1 | `Cargo.lock` |
| R2 | ACL runs before the handler and the mobile forward | `webview/mod.rs:2080-2158` |
| R3 | Mobile commands run on the main looper (INF) | `wry android/mod.rs:538-546`, `binding.rs:275` |
| R4 | Plugin activity results are checked | `PluginManager.kt:71-92`, `MainActivity.kt:311-337` |
| R5 | `check_target` is the chokepoint; it accepts tree URIs today and already requires the canonical form | `export_append.rs:22-46` (:39, :42), grep, `uris.txt:2` |
| R6 | Android `open` verdict checks `foreign_content_uri` on both `path` and `url.as_str()` | `fs_guard.rs:89-107` (:92) |
| R7 | Android page scope; `$APPLOCALDATA` is the data dir | `android.json`, `path/android.rs:152-162` |
| R8 | Desktop canon round trip | `commands.rs:118-121, 202-282`, `folderBackend.ts:285-304` |
| R9 | Keep-unreadable; only `NotFound` is Missing | `roots.rs:173-183, 229-312`, `grants_file.rs:12-27` |
| R10 | Grammar allows `%` and `#` | `grammar.rs:48-69` |
| R11 | Floor | `floor.rs:85-94` |
| R12 | File-only delete | `write.rs:540-569` |
| R13 | Wire list | `folder_fs/tests.rs:60-103`, `folderBackend.ts:42-50` |
| R14 | D1 invariant 13 | `D1-DESIGN.md:336` |
| R15 | `measure` feature | `native_measure.rs:1-2,1478` |
| R16 | No `allowBackup` in the manifest | manifest |
| R17 | #410 sink list and SAF note | `410/DESIGN.md:476, 485` |
| R18 | MC text | MC-8008, 8009, 8040, 8861, 8863, 13150..13159 |
| R19 | Spike rows | findings file |
| R20 | No-backup precedent | `ExitRecorder.kt:33` |
| R21-R25 | Journal key, `resolveHeld`, `checkConsent`, `listFolderUndo`, page canon load | `folderUndo.ts:324-327, 388-421, 680-689, 558-640`; `folderConsent.ts:75` |
| R26 | `t4` asserts the open verdict equals `row.accept` for every `uris.txt` row | `fs_boundary_tests.rs:1389-1407` |
| R27 | `r12` sends every accept row through to the opener | `native_export.rs:3240-3253` |
| R28 | `allowContentAccess = true`, with a comment that page code can load other providers' content links | `MainActivity.kt:358-361` |
| R29 | Own provider refuses this process | `OwnFileProvider.kt:11-13` |
| R30 | `run_mobile_plugin_async` awaits a oneshot and drops late replies; the blocking form waits on `rx.recv()` | tauri 2.12.7 `plugin/mobile.rs:293-326`, `:349` |
| R31 | The desktop pick awaits the dialog without a timeout | `folder_fs/commands.rs:412-418` |
| R32 | `picker-result-v1` users: 3 files | grep at 8b8335347 (excluding `Agents/`, `docs/`, `node_modules/`) |

**INHERITED FROM SIZING:**
- the FsPlugin `detachFd` route;
- the JNI exports pattern;
- the Kotlin JVM CI job (`ci.yml:246-248`);
- the persisted-grant cap is unknown;
- the SZ §1 MC table;
- `.sync-folder.json` unknown-kind handling.

**INHERITED from Gate 1 r1 evidence** (not reopened by the designer; API 37 sources; the Android 10 gap is closed by D-4's encoded rows and P-10):
- AOSP `Uri.java:2203-2234` (segments) and `:2424-2441` (`isPathPrefixMatch`);
- `DocumentsContract.java:1463-1465`;
- `DocumentsProvider.java:234-246, 1432-1435`;
- `ContentProvider.java:2845-2852`;
- the url 2.5.9 probe (encoded spellings parse canonically).

**From the grill** (INF): Auto Backup covers the data-dir root, and `consent/` is restored (grill Q10, MC-3072).

## Open items

1. **Diagnostic, non-gating:** the AOSP persisted-grant cap.
2. **Leftovers to record in the PRs:**
   - **LO-1** (S4 opens it): follow-up ticket "Android: bind other document providers (cloud, vendor) and other externalstorage roots (`home`, non-hex SD ids), with their own probe" (MC-13152).
   - **LO-2:** if D-14 cannot run, the Auto Backup restore path stays UNMEASURED and is disclosed.
   - **LO-3:** an obligation on #410's Android stage.
     - Revisit `forget_all` on an Unreadable store and the unknown-`use` rows once `use:"sync"` exists.
     - The key is derived without `use`, so a `use:"sync"` row on the same tree as a `use:"folder"` row would break the codec's unique-key rule and make the whole store Unreadable.
     - #410 must either hash `use` into its keys (a `v` bump under MC-350) or share one row per tree.
   - **The two S1b known limitations** (advisories 2 and 3), recorded as accepted residuals.
3. **The F7 and D-4c stop rule:** if either device row shows a successful load, the S1a session stops before merge and asks for a plan revision (a fresh designer instance). The correction touches `MainActivity.kt` or the wry client.
4. **Review routing:**
   - opus-reviewer for S1a (security enforcement, persisted format and location, lifecycle and serialization), S1b and S3 (commit order) and S2 (binding record and reconcile);
   - senior-advisor only if Gate 1 judges the store format expensive to reverse.
5. **Artifacts:** `plan-r1.md`, `plan-r2.md` and this `plan-r3.md` under `%TEMP%\risu-b715\saf1920\`. No repository writes, and no git or index operations.
