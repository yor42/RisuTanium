# #1131 stage A handoff: native `.bin` export, Rust core and desktop path arm

Date: 2026-12-05. Session: the #1131 stage A ticket session. Base: origin/main `9a6421200`. Branch `claude/1131-a`. PR: stage A (`Refs #1131`; the issue stays open for stages B and C).

## Completed in this stage

- A0 (T15, scratch, no PR): both `binGoldens` full files, reordered as the native route writes them (page entries, assets, database last), load unchanged through the real `LoadLocalBackup` (76/76), the native import listing (scratch `cargo test`) and the two upstream reader models. A dropped-asset control fails 3 tests; a database-first control makes the 2023 loader model see 0/5 entries. Limit: each golden holds one asset, so asset-against-asset order is not exercised.
- T1 shown red on the base before any fix: assets crossed the bridge (`get_assets_batch`, `read_range`, 5,283,648 bytes to the plugin writer) and no native command was called.
- Rust: `src-tauri/src/native_export.rs` (new): one job per process, path arm, 9 commands (`open_path`, `seal`, `keys`, `take`, `start`, `status`, `boot`, `abort`, `close`, each `native_export_`-prefixed, JSON replies only), framing parser across pieces, fence (b), staging under `derived/export-staging/` with early seal. Visibility only: `native_import::file_id`/`meta_of`, `asset_batch::guarded_asset_path`. `lib.rs`: module and handlers.
- Page: `src/ts/drive/nativeExport.ts` (new; command wrappers, `NativeExportWriter`, route pieces, poll, boot follow), `nativeExportFlag.ts` (new, import-free flag), native branch in `backuplocal.ts`, `TauriWriter.claimTouched()`, the native discard branch and card switch in `exportShell.ts`, the boot follow in `bootstrap.ts`, the sweep stop in `store2/maintenance.ts`, the export-running gate for full and partial `.bin` and `.rtb` (`rtbExport.ts`, `rtbExportEntry.ts`; MC-7744), extended after Gate 2 round 2 finding N1 to the settings-only `.rtb` and `exportThisTabBackup`.
- Strings: 7 en.ts keys (the plan's 6 plus `exportStillRunning` for MC-7744) in all 7 non-English locales. The Korean strings were written by the translator under the 2026-12-05 ruling; the maintainer reviews them afterwards.
- Goldens: `src/ts/drive/tests/binGoldens/native-export/{vectors.json, page-db.bin, page-out.bin, expected.bin, assets.json}`, captured from the real producer through the fake (MC-329), checked by both T9 (TS) and R2 golden (Rust).

## Architectural decisions

As `PLAN.md` r3 with the Gate 1 round 2 amendments; the orchestrator's command contract fixed the reply shapes (`{ok}`, `{refused}` in the window, `{error}` then abort, `{refused: noJob}`). Rulings MC-7740..7743 and maintainer decision MC-7744 are in `Agents/mc/1131-a.md`. Gate 2 round 1 added: the reload follow acts only on its boot token; an export job that is writing makes a new open answer `exportBusy`, which the page treats as a failure with nothing written (never the JS route).

## Test results

- `cargo test --lib native_export`: 50 passed (Windows host). `cargo check --lib --target aarch64-linux-android`: passed with the NDK clang and llvm-ar set through `CC_aarch64_linux_android`/`AR_aarch64_linux_android`.
- Vitest: the repo-wide source-scan set plus the stage tests, 178 files / 6063 passed / 3 skipped before the Gate 2 fixes; the fixed files re-run green; `localeParity` 7/7.
- svelte-check: 0 errors (5 warnings that were already present).
- Mutants (scratch only): Rust M15, M18-M23, M25-M27, the "count only on full write_all" mutant, G1, G11, G17, GX killed; M24 is now equivalent by construction (same file id implies the same length). Page MT1-MT9, MT12, MT14-MT22, MX1-MX8, MA-MF killed; MX9 and MG equivalent.
- PC rows on a release build of the pre-fix diff (synthetic `small.bin`, 1,979 assets): PC1 native 1.15 s vs JS 11.8 s for 340 MB, same asset entries, database once and last, restore in a fresh profile; PC2 upstream models see every asset before the database; PC3 kill during writing leaves a partial file, no notice, no db staging, staging cleared at boot; PC5 staging rejection falls back silently to a valid JS file; PC6 reload during writing shows the follow card in native order and both sentences, reload during open removes the file with no card. PC4: an asset replaced before its read is exported with the new bytes and ends `done` (as on the JS route); `changed` with the file removed appears when the asset changes during its own read. Raw files: `%TEMP%\risu-b715\1131a\pc\`.

## Unresolved and known limitations

- E3/N2: a rejected status poll while writing reports `kept` and leaves the flag set until the next page load, while Rust may still finish a valid file. Every path that leaves the flag set follows a rejected invoke; until a reload, every new export is then refused with the "still running" line. A follow-up could hand such a job to the boot follow.
- N3: mutant M24 (drop the named-length check) is equivalent on Windows, where size is part of `file_id`; on unix it narrows the race of an append between the two stats. Kept as defence in depth; not testable without an injection hook.
- N5: the Rust `exportBusy` refusal is reached only when the page flag is clear while Rust writes (a rejected boot query, or a second page). It shows the generic "nothing was written" failure, not the MC-7744 line, and in that state partial `.bin` and `.rtb` are not refused.
- G4: replacing `guarded_asset_path` with a plain join survives the tests, because `addressable_violation` already refuses every tested key (redundant defence in depth).
- The MC-7744 refusal runs before any export prompt, dialog or writer; the Data page backup chooser (including a sealed `.rtb` password entry) is shown before it.
- E4: four path-rule helpers are duplicated from `native_import.rs` (identical today; a follow-up could share them).
- E5: an asset read error after a successful open ends the export as `changed` (the JS batch route counts a batch read failure as missing).
- PC rows ran on the build before the Gate 2 fixes; the busy-export gate and the token-scoped follow have unit and Rust tests only.
- The plan's follow-up candidate stands: an `assets/**` key whose basename is `database.risudat` would stop older upstream readers on both routes (not traced whether such a key can exist).

## Instructions for the next stage (B: Android URI arm)

1. Ask the maintainer before starting stage B (MC-3621, MC-3622). B starts after this PR merges and after #1033 C's Note 9 rows D1, D5 and D6 pass; #1033 C has merged, so check those rows' state first.
2. New worktree from the then-current origin/main. B adds `native_export_open_uri` (held `wt` descriptor, MC-6332; M1 measured branch (a) on the Downloads provider only, MC-7630), Android eligibility, fences (a) and (c) on the URI arm (the URI arm never removes), T12, MB1, and the Note 9 rows N1-N7. Android keeps the JS route until N1-N7 pass (MC-6338).
3. Android staging now uses `WRITE_CHUNK_BYTES` = 8 MiB (#1140 merged), not the 1 MiB the plan assumed.
4. Stage C (JNI `nativeExportActiveBytes()` with #1033 C's stop guard and wake-lock policy) can follow B, since #1033 C has merged.
