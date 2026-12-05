# #1405 stage handoff (single stage)

Closes #1405 (Android native export lists as 0 B in the picker and Load Backup refuses it; #1131 F1). Branch `claude/fix-1405`, one PR. Tier 1 (one file, one mechanism), in-session plan; Gate 2 by opus-reviewer (critical contract: the URI-arm output lifecycle of the native export).

## Cause (verified from source; provider side inferred)

`native_export_open_uri` opens the save dialog's document through `tauri-plugin-fs` 2.6.0 (`src-tauri/Cargo.lock`). On Android its Kotlin `getFileDescriptor` calls `openAssetFileDescriptor(uri, mode)?.parcelFileDescriptor?.detachFd()`, so the provider's close event fires at open, while the document is still empty, and the later close of the raw descriptor reports nothing. The restore picker gives the page a WebView `File` whose size is the provider's SIZE column; `readBackupKind` (`src/ts/drive/backupRouter.ts`) reads `min(size, probe)` bytes, so size 0 gives `backupFileNotRecognized`, the device symptom. AOSP provider behaviour is not in the tree: that part is inferred and matches the device evidence (`Agents/Findings-2026-12-05-1131-note9-batch.md` F1).

## Change

`src-tauri/src/native_export.rs`: `ReportSizeOnClose` wraps the URI-arm output. Its `Drop` closes the writer, then runs `after` once (panic contained). In `native_export_open_uri`, `after` reopens the document in append mode (`wa`, never truncating) and drops it at once. Every URI-arm drop runs it: `run_export` before the terminal state is published, `abort`/`abort_open`, `close` of an open job, stale-job replacement, the `notFile` refusal. Decision record: MC-8170 (`Agents/mc/fix-1405.md`). Same approach as the earlier `export_append_b64` reopen (a01fcaab6).

## Tests and checks

- `cargo test --lib native_export`: 76 passed (new: `f1405_the_reopen_runs_once_after_the_last_byte_and_before_done_is_published`, `f1405_the_inner_handle_closes_before_after_and_a_panic_in_after_is_contained`, `f1405_an_aborted_job_and_a_notfile_refusal_each_run_the_reopen_once`). These guard ordering and drop sites. They are not regression reproducers of F1: the provider cannot be observed on a host.
- Mutants (coder and Gate 2): after-before-close, never-run, publish-done-before-drop and no catch_unwind were all killed.
- `cargo check --all-targets` (host) clean; source-scan vitest set 180 files / 6052 passed; svelte-check 0 errors.
- Not run: Android target build (the changed code sits behind a runtime `cfg!(mobile)` check and the plugin's `open` signature is the same on desktop and Android, so the host check type-checks it), device rows.

## Gate 2

opus-reviewer `[EDITORIAL]`, no substantive finding (`%TEMP%\risu-b715\fix-1405\gate2-result.md`). E2 (comment wording stated the rescan as fact) fixed. Known limitations carried into the PR: E1 no host test runs the production opener closure; E3 the reopen is a blocking plugin call with no timeout, some sites under the slot lock (same exposure as the initial open); E4 documents exported before this fix and stale rows under deleted names are not repaired, and the restore side still trusts `File.size`; E5 `wa` carries CREATE (a provider that recreates a deleted id would make an empty file; framework providers refuse a missing id).

## Owed / next

1. Device row owed: re-run N1's restore leg on a Note 9 with this build (native export, then the picker lists the real size, then Load Backup Locally restores to the end). This is the only proof that F1 is fixed.
2. After that row passes: the separate PR that flips the Android default (lane A stages it).
3. Leftover for the maintainer (not decided here): whether the Android restore should also probe through a native descriptor size instead of `File.size`, which would cover stale rows (E4). The JS route's own listing remains unestablished (F1 "Open").
