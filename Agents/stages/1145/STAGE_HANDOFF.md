# #1145 stage handoff: plan stage (native source for picked asset saves)

Date: 2026-12-02. Session: the #1145 plan session. Base: origin/main `f2133bca9` (#1171's 8 MiB chunk slice merged). Branch `claude/1145-plan`. PR: the plan PR (`Refs #1145`). No application code changed in this stage.

## Completed in this stage

- Sizing packet (investigator): `gate1/sizing.md`. It refuted four premises of the ticket: pickers hold only a DOM `File` (no path or URI); the #1033 capture is single-URI; the `.bin` import job machinery has no whole-file copy-and-hash command; the `.bin` import slot is process-wide and a new open closes a non-copying restore job. It also found that the Android picked-file path sends 4 MiB serial base64 pieces (`BLOB_PIECE_BYTES`), so #1171's 8 MiB chunks do not reach it.
- Grilling (MC-778, fresh adversarial-reviewer): `gate1/grill.md`. The maintainer answered every unsettled item with AskUserQuestion: MC-6600..6609 in `Agents/mc/1145-plan.md`.
- Designer plans r1 to r4 (r1 in scratch only; r2 and r3 kept here for the record). Accepted plan: `PLAN.md` (r4 plus amendments A1-A5 at its end).
- Senior-advisor challenge on r2 (`gate1/advisor-1.md`): PROCEED WITH CHANGES, accepted. Stateless native fill of the page chunk writer's temp instead of a second stateful slot, cheap grant-lifetime rows before stage A's shape is fixed, a hardware-capable hash crate (`sha2` 0.11) from the first commit, no never-merge stack. It also showed the MC-6608 premise was incomplete, which led to MC-6609.
- Gate 1 (opus-reviewer, contracts asset-lifecycle, persisted-read-write-gc, security-boundary):
  - round 1 on r2: [EDITORIAL] (F1-F10);
  - round 2 on r3 (fresh reviewer): [REJECT], one substantive finding G1: the device rows read the console, which every vite build strips, and the MEASURE knobs did not exist;
  - round 3 on r4 (fresh reviewer): [EDITORIAL], G1-G7 closed; H1-H5 recorded as amendments A1-A5.
- Follow-up filed: #1185 (device-storage-full text for the database save dialog and the restore/copy inlay writers; MC-6603 second clarification).

## Architectural decisions (detail in PLAN.md)

- Android only, opted-in UI pickers only (MC-6607): `AssetInput` (stage B), then `ModuleMenu`, `CharConfigPanel` x2 and Studio assets (stage C). Files at or above 16 MiB only (`ASSET_PIECE_SAVE_MIN_BYTES`). Importers and a desktop arm are out.
- Multi-file picks are in scope (MC-6600): Kotlin returns every picked URI for the armed token; the page pairs URIs with `input.files` by order as a hint, with size plus sample windows as the proof.
- Stage A shape (preferred): one stateless Rust command fills and hashes the temp that the page chunk writer already names. Finish, keep-existing, abort and the boot temp sweep stay today's `chunked_io` code. The key stays `assets/<sha256 hex>.<ext>`, byte-identical to the page route, so upstream `.bin` export and import see no change (MC-175, MC-350). The decision rule in PLAN.md switches to r2's stateful pick set only if the G0/K rows show grants expire.
- Every native refusal or failure falls back silently to today's page route (MC-6601, MC-6604); a reload mid-copy loses that save silently (MC-6602); no wake lock (MC-6606).
- Disk full gets new device-storage text, recognized page-side by the `(os error N)` suffix on every platform (MC-6603, MC-6609), for asset saves and `writeInlay`.
- Go/no-go (MC-6605, MC-6609): stage B merges only if a 64 MiB native save on a Note 9 (Documents provider) takes at most half the time of main's default page route at B's run; the other piece size is recorded for margin. If it fails, A and K stay merged but unreachable until the maintainer rules on a revert.

## Stages for the next sessions (order is binding)

| Stage | What | Tier, Gate 2 | Size (plan estimate) | Device rows |
|---|---|---|---|---|
| S | Disk-full text, TS only, plus en.ts key and 7 locales (translator), localeParity | Tier 2, native Sonnet + translator | about 60 TS + 220 test lines | none |
| G0 | Grant lifetime of a data URI on the existing MEASURE APK, no code | diagnostic | one device-runner run | G0 |
| K | Kotlin multi-URI capture plus `hostBridge.ts` | Tier 2 security, opus-reviewer | about 60 Kotlin + 140 test; 40 TS + 80 test | K-1, K-2 (DB-7) on K's branch APK before K merges |
| A | Rust stateless fill and hash (`native_asset.rs`, `sha2` 0.11) | Tier 2 critical, opus-reviewer | about 250-350 Rust + 380 test | none |
| B | Page wiring, `assetKeyFor`, MEASURE meter `nativeAssetMeter.ts`, `AssetInput` | Tier 2 critical, opus-reviewer | about 330 TS + 560 test | DB-1..DB-7 on B's branch MEASURE APK before B merges (DB-6 decides MC-6605) |
| C | Opt-in at the remaining four sites | Tier 1, native Sonnet | about 20 lines | C-1..C-4 |

Native file-picker taps: adb taps per MC-5572 on a Note 9; the Fold 7 is never touched.

## Serialization

- #1154: its N1 prerequisites (PR #1178) merged on 2026-12-01 after this plan's base and changed `src-tauri/src/lib.rs`, `Cargo.toml`, `native_import.rs` and added `native_measure.rs`; the plan's "start A after #1154 merges" line refers to that work. Issue #1154 is still open: stage A checks for any later open #1154 PR on those files and rebases on main before its Gate 2. `Cargo.lock` is untracked: stage A verifies the resolved `sha2` version on the build host.
- #1174 (same-file chunk overlap, not staged) touches `tauriByteTransport.ts` and possibly `BLOB_PIECE_BYTES`. Whichever of #1174 and B lands second rebases; that order decides which piece size DB-6 treats as main's default. Never change `BLOB_PIECE_BYTES` inside #1145.

## Test results

No code changed. Before push the session ran the repo-wide source-scan test files on this branch (localeParity, StudioPresetAdvancedForm provider, the four fieldRegistry files, areaParts and every test file that calls `readFileSync`) with vitest at base `f2133bca9`: 166 files, 5871 tests passed, 3 skipped.

## Unresolved

- Rows G0, K-1, K-2 and DB-1..DB-7 decide stage A's shape and MC-6605; nothing in the plan is measured on the phone yet. The native SHA-256 rate and the content-URI read rate on the Note 9 are UNKNOWN; the gain (64 MiB from about 10 s to about 0.65-1.4 s) is ESTIMATED arithmetic.
- The issue stays open across stages; each stage PR uses `Refs #1145`, and only the last stage closes it.
- Next stage: S. Its session reads `PLAN.md` (stage S section, amendments) and `Agents/mc/1145-plan.md`, and starts only after the maintainer is asked (MC-3621, MC-3622).
