# STAGE_HANDOFF: nrdef (#2566 native `.rtb` restore inflates deflated (method 8) asset entries)

Base `origin/main` `cb6c6f2e4`, branch `claude/nrdef`. Tier 2, critical contract (persisted asset write order, size bound). Refs #2506, #2507, #2523, #2595, #2690. Start any later stage only after the maintainer is asked (MC-3621, MC-3622).

## What this ticket delivered

- `src-tauri/src/native_rtb_restore.rs`: method-8 asset entries inflate natively. `miniz_oxide` 0.9.1 core `decompress_with_limit` with one 32 KiB window per worker (non-wrapping until 32 KiB are produced, then wrapping) and a 64 KiB input buffer. The worker writes exactly the declared size, then checks the stream end and then the CRC before the last piece returns, so a failing body never gets its final name (the existing piece/CRC-before-rename order). Over-output, early end, truncated or damaged streams end the job `corrupt` with detail `size` or `inflate` (new `Why::Size`/`Why::Inflate`) through the existing source re-stamp. Bytes after the stream end are ignored and not refilled (parity with the in-page fflate reader). Ingest accepts methods 0 and 8; stored entries are unchanged. The inflater is created lazily per worker and reused across entries.
- `src-tauri/Cargo.toml`: direct `miniz_oxide = "=0.9.1"`. `src-tauri/Cargo.lock` gains one line in the `risuai` package (the crate was already locked for `flate2`; MC-10718).
- `src/ts/drive/rtbRestoreCopy.ts`: `nativeLinkDecision` no longer declines a plan for its per-entry method or size; sealed files with deflated assets now restore natively after unseal.
- Tests: 19 `nr_def_*` Rust rows (producers, window-switch boundary rows, bomb/size bound, trailing bytes, truncation, stop, sealed auth, source read); the four existing method-8 ingest rows flipped. TS fake (`nativeRtbRestoreFake.ts`) inflates with fflate; T10 check 5 is now NR-DEF-T1 and NP-D1 deflated is now NR-DEF-T2.
- `Agents/Tools/save-gen/deflateRtbFixture.harness.ts`: opt-in (`DEF_GENERATE=1`) generator of the deflated and damaged device fixtures.
- No `en.ts`, locale, Kotlin or format change.

## Decisions (`Agents/mc/nrdef.md`)

MC-15300 (product ruling: DV-DEF1/2 run in this PR; DV-DEF3, the inflate-throughput soft bar, joins the #2507 F5 device rows).

## Gates

- Sizing (investigator), grilling (1 maintainer question, MC-15300), plan by the designer (`PLAN.md` r1), checklist `CHECKLIST.md` (10 binding items).
- Gate 1 `opus-reviewer`: [EDITORIAL], 0 substantive, including the mandatory decompression-bomb/size-bound scenario. E1 to E4 went into the checklist. Senior-advisor was not used: the change is cheap to reverse, with no format change and the crate already in the lock.
- Implementation: `sonnet-coder`. Gate 2 `opus-reviewer` xhigh: [EDITORIAL], 0 substantive; two wording edits were applied and closed, and CRLF was restored.
- Fixture harness: separate review by an `adversarial-reviewer` (`hrev.md`).
- Reports (scratch): `%TEMP%\risu-b715\nrdef\` `sizing.md`, `PLAN.md`, `grill.md`, `g1.md`, `CHECKLIST.md`, `impl-report.md`, `g2.md`, `fixture-report.md`, `hrev.md`, `run1\result.md`.

## Evidence

- Reproducers red on the pristine base: Rust R0/R1 end `unsupported`; TS T1/T2 fail on the pristine gate (not by compile failure). Green after: `cargo test --lib --locked --offline native_rtb_restore` 98 passed, 1 ignored; orchestrator rerun `nr_def` 19 passed. vitest on 12 restore files: 408 passed. `pnpm check` 0 errors (9 pre-existing warnings). `cargo metadata/tree/fetch --locked --offline` (including `aarch64-linux-android`) pass.
- Mutants: implementer MD1 to MD19 and MT1 all killed. Gate 2's own set: 5 killed, 3 survived as non-user-visible test gaps (G1, G4, G15; see limitations), 2 equivalent alone (G6, G7; killed together). CI is the full run.

## Device rows

Run `nrdef-run1` on Note 9 phone 1 (lease, adbg guard, `pm clear`, synthetic fixtures from the harness), debug APK built from `a25f05fb8` (SHA-256 `EEBEA1FB...EF6CC6BA`). Report: `%TEMP%isu-b715
rdefun1esult.md` (sha256 `4881a0a5a746`).
- DV-DEF1 PASS: `deflated.rtb` (200 assets, every one method 8). The restore page called `native_rtb_restore_open_uri`, `plan`, `start` and made no `put_assets_batch_b64` call. All 200 asset files were byte-equal to `hashes.json`, 0 temp files remained, and the library restored. A repeat run also gave 200/200.
- DV-DEF2 PASS: `damaged.rtb` (one asset stream damaged). It ran the native open/plan/start. The damaged asset's file is absent, the damaged-backup text was shown, 0 temp files remained, and the 65 assets written before the stop are byte-equal.
- Both rows used the My Files share-in route. The app's Settings restore picker route was tried first: the guard's `pick --name deflated.rtb` returned `no-match` because the picker opened on "Recent" despite the pre-seeded Download folder. That is a guard/picker issue, not this change; it is left for the guard owner.
- DV-DEF3 (inflate throughput, soft bar) is owed to #2507 (MC-15300).

## Known limitations

- Divergence (c): native refuses some RFC 1951 violations that fflate tolerates (for example a stored-block NLEN mismatch). Such an entry ends `corrupt` natively where the page could restore it.
- L1: a mode-1 entry whose target already holds `size` bytes with the CRC is skipped without inflating its stream.
- L2: a single huge entry gets no mid-entry source stamp (stamps run per 256 entries).
- L3: the declared uncompressed size can fill the disk, as in the page and in the stored case. Disk-full wording is the existing native behaviour.
- Test gaps that are not user-visible (Gate 2 advisory, not added): a changed-file row for `size` (G1), a stream end exactly on a refill boundary (G4), and an entry that fails both size and CRC (G15).

## Left for the next stage

#2523 part A (runner convergence) is next on this path, then #2522 (only if a hang is seen) and #2528 (needs a product decision on strings). DV-DEF3 rides with #2507.
