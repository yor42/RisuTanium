# #1920 stage handoff: sizing and plan (docs only)

Date: 2026-12-18. Branch `claude/saf1920`, base `8b8335347`. PR: see the PR that adds this file (`Refs #1920`, no closing keyword; #1920 stays open for the implementation stages).

## Completed

- Sizing of Android SAF folder workspaces (MC-8003, post-0.1.1): `SIZING.md`.
- The Tier 2 plan and its required tests: `PLAN.md`. Designer revision 4 is a delta, followed by revision 3, the full base plan; revision 4 wins where they differ.
- Ten maintainer decisions: `Agents/mc/saf1920.md`, MC-13150..13159. MC-13158 has six items; items 5 and 6 were asked after Gate 1 round 2.
- No application code, no device runs. No phone was needed; the S0 spike results were enough for sizing.

## Architectural decisions (summary; detail in SIZING.md §4 and PLAN.md)

- **Authority.** Rust owns all authority. A thin, policy-free Kotlin adapter sits in an in-tree Tauri mobile plugin `saf-tree`, which has no page capability and a reject-all invoke handler (transport T1). Bytes cross as a detached fd that Rust adopts at once.
- **Shared primitive.** The `TreeIo` trait is the convergence contract for the #410 SyncSink.
- **Store.**
  - A new Android-only store, `<noBackupFilesDir>/.folder-roots.saf.json` (v1).
  - It is strict, keeps unreadable files byte-equal, and keeps unknown `use` rows but does not honour them.
  - Its key is `saf:` plus 32 hex characters. The page never sees URIs. Desktop files are untouched (MC-13155).
- **Security prerequisite (MC-13158(1)).** The existing page content-URI routes refuse tree-form URIs, through an Android `getPathSegments`-mirroring predicate. Without that refusal, a held tree grant would bypass the folder gate.
- **Picks.**
  - A pick is refused before any grant is taken.
  - A pick whose link can't be saved gives back the grant it took (MC-13158(5)).
  - Only externalstorage `primary` and short `XXXX-XXXX` volume ids bind (MC-13152, MC-13158(6)).
- **Writes.** Shipping is read-only first (MC-13150). Overwrite is pre-image, `"wt"`, verify (MC-13151). A move runs each provider step only when it is needed.

## Changed files

- `Agents/stages/1920/SIZING.md` (new)
- `Agents/stages/1920/PLAN.md` (new)
- `Agents/stages/1920/STAGE_HANDOFF.md` (new)
- `Agents/mc/saf1920.md` (new)

## Gates

- **Grilling (MC-778):** done. Its questions went to the maintainer in three batches, plus two follow-ups after Gate 1 round 2.
- **Gate 1 (opus-reviewer; critical security, persisted lifecycle and commit-order contracts):**
  - Round 1 [REJECT]: F1-F7.
  - Round 2 [REJECT]: F1-F7 closed; new N1 (store-write failure) and N2 (same-directory move).
  - Round 3 [EDITORIAL]: everything closed. Its editorial items E6 (the `took` definition in I-14) and E7 (a write failure means `Err`) were applied by the orchestrator.
  - The substantive-reject streak stopped at 2.
- **Gate 2** (the controller routed it to opus-reviewer because the critical contracts are named): [EDITORIAL].
  - 41 claims checked: 40 held and 1 was corrected. The desktop roots file ignores unknown fields rather than rejecting them; MC-13155's answer is unaffected.
  - All of its wording fixes were applied.
- **Not yet run:** the senior-advisor challenge for the expensive-to-reverse parts (new store format, plugin transport). It runs at the start of S1a, before any code.

## Unresolved items and leftovers

- **Other SAF providers** (Drive, other document providers), and `home`/long volume ids: deferred (MC-13152, MC-13158(6)). A follow-up ticket is owed.
- **Persisted URI grant cap (128/512):** UNVERIFIED. The public docs state none, and the AOSP server constant was not read. The design treats eviction as revocation. S1a carries the diagnostic.
- **Probe rows P-1..P-8 in the plan:** UNMEASURED. They run on a leased Note 9 in their stages.
- **#410 SyncSink obligations:** listed in SIZING.md §5. #410 adopts `TreeIo`, and its unknown-`use` collision is PLAN LO-3.
- **SD card:** allowed and untested (MC-13158(4)). No pool phone has a card.

## Next stage

- **S1a, the primitive's read half plus the security prerequisite (Tier 2, critical).**
- **Start rule:** lane A asks the maintainer, then starts a fresh session on a new worktree and branch from origin/main once this PR has merged (MC-3621, MC-3622).
- **The session reads:**
  - this file;
  - SIZING.md §4 and §8;
  - PLAN.md, revision 4 first;
  - Agents/mc/saf1920.md.
- **The session runs:**
  - the senior-advisor challenge;
  - the S1a part of the plan's required tests, regression reproducers first, at the base they name;
  - the mutants M-ids listed for S1a.
- **Stage order:** S1a, then S1b and S2 (S2 is the first shippable), then S3, then S4. See SIZING.md §8.

---

# S1a handoff (2026-12-20, branch claude/saf1a; the PR is named in the message to lane A)

## Completed (host-verified)

- Page-route tree refusal: `fs_guard::android_path_segments` and `names_document_tree`, used by `export_append::check_target` and `android_verdict` (both `path` and `url.as_str()`). Regression reproducers T-A15, T-A16, T-A17b and T-A17c were red at c482f7915 and are green.
- New Rust module `src-tauri/src/saf_tree/` (store, key, uri, refuse, tree_io, fake, authority, wire, plugin, tests).
  - Store `.folder-roots.saf.json` v1 per amendments A1/A2: uniqueness over `(use,key)`, structural codec, frozen key derivation with golden vectors.
  - A read failure answers `io` and writes nothing (MC-14010).
  - Authority: one lock, refuse-before-take pick, `store-write-failed`, grant release by decoded identity (A3).
- Kotlin adapter, policy-free: `SafTreePlugin.kt`, `SafTreeOps.kt`, `SafTreePolicy.kt`, `SafTreePolicyTest.kt` (read half only; write verbs are S1b).
- Wire codes `root-revoked`, `provider-unsupported`, `store-write-failed` appended in `folder_fs::Code` and `folderBackend.ts`; `folderApproval.ts` tags them.
- Senior-advisor challenge: `S1A_ADVISOR.md` (proceed with amendments; MC-14011). Maintainer ruling: MC-14010.

## Not done in S1a (owed; the PR body repeats this)

- Device rows and probes (P-1..P-10, D-1..D-7, D-4b, D-4c) have not run. D-4b and D-4c carry the F7 stop rule and must pass before merge.
- Kotlin has had no Gradle compile locally. CI's `:app:testUniversalDebugUnitTest` is the first one.
- `folder_pick` passes `replacing=None`; S2 wires `replacing` and the page side.
- Release-build (R8) check; advisor probes N2, N3, N4, N6, N7.

## Next stage: S1b (writes), Tier 2 critical

- Read this section, PLAN.md r4 then r3 (S1b row, the `TreeIo` write half, T-B1..T-B6, M22-M27, M55) and S1A_ADVISOR.md A5.
- Build:
  - `create_exact` (compare the returned name, delete the stray, answer `Exists`);
  - write modes `wt`/`wa`/`rw`, never `w`;
  - `set_len`, `sync`, `rename_exact`;
  - `move` (name compare and move-back);
  - `delete_file` (directory refused, Kotlin MIME check);
  - `free_bytes`;
  - the Kotlin verbs and the Rust tests over the fake.
- Start only after S1a has merged and the maintainer is asked (MC-3621, MC-3622).

- Deviation from PLAN: `stat` and `open_read` (and `child_dir`) check the leaf against the parent's listing, not a single query, so a case variant is NotFound on case-insensitive storage (Gate 2 F1). The shared fixtures `saf-tree-v1/{errors.txt,encode.txt}` now exist under the Android test resources (Gate 2 F2). Persisted grants whose URI is unrepresentable are skipped by the sweep (accepted residual).

---

# S1b handoff (2026-12-20, branch claude/saf1b; the PR is named in the message to lane A)

## Completed (host-verified by the session)

- Plan: `S1B_PLAN.md` (designer r3). Gate 1 took three rounds (`S1B_GATE1.md`): two substantive [REJECT]s (a Kotlin rejection after a provider change was trusted as "not done"; the create listing check depended on a volume's name comparison), then [EDITORIAL]. Gate 2 (opus-reviewer, `S1B_GATE2.md`): [EDITORIAL], no substantive finding; F1-F3 applied, F4 and F5 below.
- Rust `TreeIo` write half: `create_exact`, `open_write` (`wt`/`wa`/`rw`, never `w`), `write_all`, `sync`, `set_len` (exact or `Unsupported`), `sync_dir` no-op, `rename_exact`, `move_into`, `delete_file(expect_len)`, `free_bytes` (fstatvfs), `caps()`; `TreeErr::Changed`; `Exists`/`Changed` -> `Code::Changed`, `Unsupported` -> `Code::UnsupportedFs`. New `tree_write.rs`, `fake_provider.rs` (test), `tests_write.rs`, `selftest.rs` (feature `measure`, Android only; one handler line in `lib.rs`). MC-14130..14132 in `Agents/mc/saf1b.md`.
- Kotlin verbs `createFile`, `openWrite`, `rename`, `move`, `deleteFile`, pure seams `deleteChecked`, `changedReply`, `decodeName`, `afterCall`, kinds `refused`/`is-directory`/`uncertain`.
- Probes P-2 and P-4 measured on a Note 9 (MC-14132); the spike harness got `p2`/`p4` phases (its own commit).

## Evidence

- `cargo test --lib saf_tree`: 124 passed; with `--features measure`: 135 passed (Windows host; the session's own runs after the last edit). `cfg(unix)` rows (descriptor round trips, fstatvfs) are compiled out on the host: the PR's Linux `rust-check` is their evidence and must run green.
- Local Gradle `:app:testUniversalDebugUnitTest` in a leased build slot: BUILD SUCCESSFUL, `SafTreePolicyTest` 21 tests, 0 failures (before the last comment-only Kotlin edit; CI re-runs it).
- Mutants (scratch copies only): 24 of 26 Rust variants killed by the first run, the two survivors resolved (M90a killed by a new row, M71b equivalent: the leaf check is repeated in `uri::document_uri`), all 11 Kotlin mutants killed.

## Deviations and known limits (also in the PR body)

- `tests_plugin.rs` got three match arms (new `errors.txt` kinds), not named in the plan.
- The R1 coder wrote code before tests, so T-B10 has no stub-first red run; scratch mutants (M76 and others) are the red evidence. T-B10 is labelled NC.
- The selftest checks listing plus read-back rather than fstat for S05/S12 (Gate 2 F4); the host selftest call-count checks are vacuous because the host raw verb counts 0 (F5): they are real only on the device (D-8).
- `deleteChecked` queries the MIME type then deletes: a file swapped for a directory by another actor between the two would be deleted recursively; SAF has no atomic alternative.
- A case-only rename answers `Exists` on a case-insensitive provider (r4 known limitation); a failed create-then-delete leaves a 0-byte stray (r3 known limitation).
- `move_into`'s `to_dir` leg compares an exact name (N5, accepted); its trigger, a non-externalstorage authority, is refused at pick.

## Device rows

- D-8 (selftest on a Note 9, measure build `io.github.yor42.risutanium.measure`): see the section "D-8 result" below, or the PR body if it is still owed.
- P-3 (free space) and P-8 (descriptor after the provider's close path) are recorded by the selftest as diagnostics; P-7 and P-1 remain owed.

## Next stage: S2 (read-only workspace), Tier 2

- Start only after the maintainer is asked (MC-3621, MC-3622); S1b must have merged.
- Read this section, PLAN.md r4 then r3 (the S2 row), SIZING.md section 8, `S1B_PLAN.md` (the TreeIo write half is now frozen: S3 consumes it), MC-13150..13159 in `Agents/Maintainer-Context.md` and the Gate 2 verdict.
- S2 depends only on S1a; S3 needs S1b and S2. S3 must plan a directory create (`TreeIo` has none; MC-14131) and consume `TreeErr::Unknown` as "journal entry stays pending".

## D-8 result: OWED (not run to completion)

Two attempts on Note 9 phone 1 (2026-12-21): the run installed the measure build, made the fixture and opened the system picker, but the maintainer's pick never came (about 20 and 25 minutes of waiting; the picker stayed open on Downloads), so `saf_selftest` never ran. Both runs cleaned up (census equal, lease released clean). Nothing about the primitive's device behaviour is measured beyond P-2 and P-4 (MC-14132). D-8 gates merge (plan r3, "Device rows and stop rules").

- **Pinned artifact:** `signed.apk` SHA-256 `9F00E6F618CD6CD107D523861DBCFADE808A7F8498A5BFD97AD8A8EA9089D566`, measure build (`-Measure -MeasureFeature`, release package id `io.github.yor42.risutanium`), source `349cede09ae57a5b400398801cc68df4cd463627` (the S1b code commit; later commits are docs only), test key. Build worktree `%TEMP%\risu-b715\safd8\src`; the side-by-side `-MeasurePackage` variant cannot be installed through the guard (allowlist names only the release package).
- **Recipe:** lease a Note 9; `workflow-device-reset.mjs start --apk ... --apk-sha256 ...`; make `/sdcard/RisuSafSelftest/{a,b}`; forward the WebView devtools port; `invoke('folder_pick')` from the page; the maintainer taps Internal storage > RisuSafSelftest > Use this folder > Allow; `invoke('saf_selftest',{canon})` twice; census before and after must be equal; pass rule and expected-outcome table in `S1B_PLAN.md` section 5; `invoke('saf_selftest',{canon:'saf:0000000000000000000000000000000f'})` must refuse with the fixture untouched; end with `folder_forget_all` and the helper's `end`.
- **Stop rules if it runs:** a collision answered Ok, a suffixed stray in the listing, `a` or `b` missing or changed, a special-character name reaching another file or differing bytes, any `w` mode, an unexplained `Unknown`: no merge, plan-level finding.
- Guard notes from the runs: `shell pidof io.github.yor42.risutanium` is allowed; `screencap` takes `--out <png>` before `--`; releasing a lease without `--clean` marks the phone as needing a reset (done once, no device touched).

### D-8 third attempt (scripted picker, 2026-12-21, lane A's instruction): still OWED

Note 9 phone 1, same pinned artifact. Fixture moved under `/sdcard/Download/RisuSafSelftest/{a,b}` so the picker, which opens on Downloads, lists it. Measured: `pick --name RisuSafSelftest` exit 0 (`match bounds=[189,450][512,517]`) then `tap` exit 0 opened the folder (empty rows `a`, `b`). On that screen the confirm button is `android:id/button1` inside `com.android.documentsui:id/container_save`; there is no `com.android.documentsui` id for it. `pick --id android:id/button1` was refused by the guard, exit 4, "no save-screen filename field in the dump" (the r18 fail-closed proof applies only to the save sheet). The "Allow access" dialog step was not reached, `saf_selftest` did not run, and the run ended cleanly (fixture removed, census equal, lease released). Consequence for #2436: the guard needs a tree-pick form of `pick --id android:id/button1` (or the maintainer taps by hand); `pick --name` works for the folder row. One `Back` only went up one level, so the picker was still in front on Downloads when the run ended; the next holder's start step should check for it.

### D-8 fourth to sixth attempts (scripted, 2026-12-21, after #2436 and #2446): still OWED

Build `443b3a9cc` (merge of main with the guard picker half, plus the Internal-storage initial URI, MC-14133), measure APK `safd8/signed3/signed.apk` SHA-256 `CCCEA7D1B258A5EFDB5EFC9888315F2539D2006F045D339AE99970DEBC871228`, test key. Note 9 phone 1.

- Run 5: fixture `/sdcard/RisuSafSelftest/{a,b}`. The picker opened at the root of Internal storage (the #2446 fix works). `pick --confirm folder --folder RisuSafSelftest` refused (exit 4, breadcrumb does not show RisuSafSelftest, nothing pressed): the folder must be entered first.
- Run 6: `pick --name RisuSafSelftest` no-match (exit 3, PICK-LOCK): the folder row is below the visible rows of the root list and the guard cannot scroll.
- Run 7: fixture `/sdcard/Download/RisuSafSelftest/{a,b}` so a visible row leads to it: `pick --name Download` no-match (exit 3, PICK-LOCK) although the row is visible in the screenshot (Korean-locale UI).

No selftest was run; every end step ran and each lease ended clean. D-8 needs one of: a guard route that scrolls the picker list or enters a row that is not on the first screen, or a fixture name that is visible on the first screen and accepted by `saf_selftest` (MC-14131 fixes the name), or a human pick.

### D-8 result: PASSED (2026-12-21, run 8, Note 9 phone 1)

Build `457b18562` (measure feature: the picker starts inside `RisuSafSelftest`, MC-14134), signed APK `safd8/signed4/signed.apk` SHA-256 `5D75E58C3EB9795DAF13CBD0C8AE33B20FAA90F1EE83648F0159026870F47EAE`, test key. Fully scripted: fixture `/sdcard/RisuSafSelftest/{a,b}`, `folder_pick`, then the guard `pick --confirm folder --folder RisuSafSelftest` (exit 0, "app-level grant only", MC-14174 grant comparison with a human pick stays owed to the maintainer, not blocking). `saf_selftest` run twice: `ok` true both times, `census_equal` true, every non-diag step matched its expected outcome (S11-diag `second:exists`, S23 free-space diagnostic 104801374208 then 104799006720 bytes, S24 fstat 64 / pread 8), the fixture listing after each run equal to before, and an unbound canon answered `{invalid:true,ok:false,reason:check}`. Caps: free_bytes true, publish None, read_at true, set_len true, sync_dir false. The run ended clean (reset helper end: baseline equal, lease released). Incident: one stray `adb version` guard call before the reset start (not an allowed form; harmless). Run folder `%TEMP%\risu-b715\saf1b\run8`.

# S2 handoff (2026-12-22, branch `claude/saf2`, PR #2654)

## Completed

- **S2a (Rust):** the `SafFolderFs` adapter over `TreeIo`, reusing `folder_fs::walk` and its floor. Android branches for `folder_list`, `folder_walk`, `folder_read_many` and `folder_hash`.
  - `authority.check` runs before any tree call and again after the body. A mid-call revoke or removal answers `root-revoked` or `root-missing` for the whole call.
  - `folder_pick` takes `replacing`, and `plugin::pick` validates it before the picker opens.
  - A measure-only `saf_measure_release` hook, behind `cfg(all(feature = "measure", target_os = "android"))`.
- **S2b (page):** a read-only folder workspace on Android + store2.
  - Restore clear runs `forgetAll`; a `folder-unsupported` forget counts as cleared (MC-14730).
  - Load-time reconcile unbinds only on `not-consented`.
  - Retain-before-pick runs only after a same-step successful read; `replacing` comes from the record.
  - Read-only tools are advertised for `saf:` canons, keyed on the folder, not on a provider list.
  - The "Folder on this phone" section has a **Forget all folders** control (MC-14735).
  - `root-revoked` reads like missing (MC-14733).
  - 12 new strings in all 8 locales.
- No storage format change: `.folder-roots.saf.json` v1 and the binding record v1 are unchanged.

## Decisions

`Agents/mc/saf2.md`, MC-14730..14735:

- MC-14731 and MC-14732 are superseded by MC-14735.
- MC-14734 is the sizing-closure rule: the S2 PR says `Closes #1920`; S3 is #2591 and S4 is #2592.
- #2593 (Forget all control) is built here and closes with this PR.

## Changed files

- Rust: `src-tauri/src/saf_tree/` (new `folder_fs.rs`, `measure_release.rs`, `tests_read.rs`; changed `mod`, `authority`, `plugin`, `fake`, `tests_plugin`), `src-tauri/src/folder_fs/commands.rs`, `src-tauri/src/lib.rs`.
- Page code: `src/ts/process/mcp/folder/{folderConsent,folderUndo,folderApproval,folderBackend,folderShare}.ts`, `src/ts/process/utility/advertisedFor.ts`, `src/lib/Utility/WorkspaceManager.svelte`.
- Strings: `src/lang/*.ts` (8 locales).
- Tests: the folder, utility, drive and workspace test files named in the PR, plus `src/ts/tests/safMeasureRelease.scan.test.ts`.
- Docs: `S2_PLAN.md`, `S2_GATE1.md`, `S2_GATE2.md`.

## Gates and tests

- **Gate 1:** r1 REJECT, r2 REJECT, r3 EDITORIAL (R3-E1..E4 dispositioned in S2_PLAN.md).
- **Gate 2** (opus-reviewer): EDITORIAL. E1-E3 were applied in 9329d66a6. E4 (seam name `deps.desktop`) is kept as a deviation.
- **Tests:**
  - `cargo test --lib saf_tree`: 140 passed (152 with measure).
  - `cargo test --lib folder_fs`: 341 passed.
  - folderConsent + folderShare: 123 passed. The jsdom section test: 78 passed. localeParity: 7/7.
  - Android `cargo check --locked` passed, with and without measure.
  - All planned mutants were killed.
  - CI on 9329d66a6: 13/13 passed.

## Device rows

Note 9 phone 2, measure APK `3BE445FE...87446C` built from 9329d66a6. All rows passed: D-9, D-9b, D-9c, D-10, D-11 and D-12. Details are in the PR body; results are in `%TEMP%\risu-b715\saf2\dev2` and `dev4`.

- D-9c: the case-collision check is N/A because /sdcard is case-insensitive.
- D-12: the unreadable-store case is covered by unit tests only.

## Unresolved items and leftovers

- S1a's D-1..D-7 are still owed (carried from the S1a section).
- The guard's `pick --confirm` can't press phone 2's `ALLOW ACCESS TO "<folder>"` button, so the maintainer tapped every picker. A guard ticket may be worth filing; lane A decides.
- On phone 2 the in-app restore confirm opens the system chooser only after a trusted CDP mouse event; a DOM `.click()` does nothing. This is a note for device briefs, not an app defect.
- E4: rename the `deps.desktop` seam if S3 touches it.

## Next stage: S3 (writes and undo), #2591

Read `PLAN.md` (the writes sections), the S1b section above, and `S2_PLAN.md` for the read path that S3 extends. On `saf:` canons, writes stay unadvertised until S3 turns them on in `advertisedFor.ts`.
