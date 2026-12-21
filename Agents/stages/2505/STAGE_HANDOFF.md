# STAGE_HANDOFF: #2505 F3 (native `.rtb` restore: page route)

Next stages: #2506 F4 (sealed key, deflated entries), #2507 F5 (device rows incl. long runs), #2546 (refuse new sends beside a restore), #2545 (boot restore through native). Refs #2396, #2111, #2462, #2150. Base `1d237a8b2`. Start the next stage only after the maintainer is asked (MC-3621, MC-3622).

## What F3 delivered (page only; no Rust, Kotlin or en.ts change)

- Link: `PickedRtb.native` is forwarded by the router (picker and opened-file) and reaches the plan only for a plain file (`opened.sealed === null`, `kind === 'contentUri'`); the Welcome first-run and boot restores carry none (MC-14520).
- Driver `drive/nativeRtbRestore.ts` and leaf `drive/nativeRestoreFlag.ts`: command wrappers, strict supervision reader, lenient state-only `assetCopyRunning()` (rule 7, fail closed, MC-14526/14528), item builder and 4096 pager, `runNativeRtbAssets` with the custody table (every exit after `open_uri` ends in a close that answered `closed`, a proven-empty slot, or a handover to the follower), follower and `nativeRtbRestoreAtBoot()` (reload shows the existing reattach card, MC-14522; same-page handover shows nothing new, MC-14529).
- `rtbRestoreCopy.ts`: `RtbCopyDeps.assetJobs()` and `nativeOffered()` are required with real defaults; rule 7 at C0; one native-vs-JS decision before any write; native branch replaces only the asset half (`copyInlays` and install I0..I4 untouched); I0 runs only after `done`, a `closed` close and C1d counts.
- `bootstrap.ts` awaits the AtBoot reattach after `nativeImportAtBoot()`; `maintenance.ts` sweep stops under the flag; `backuplocal.ts` `.bin` gate carries rule 7. Shared fakes `tauriChunkFake.ts`, `tauriFsFake.ts` answer both status commands with `{state:'none'}`.

## Gates and evidence

- MC-778 grilling: MC-14520..14529 (`Agents/mc/nativerestore3.md`). Scope cuts MC-14520 (#2545), MC-14527 (#2546).
- Gate 1: r1 REJECT (4 substantive), advisor "proceed with named changes" (C1..C7), r2 REJECT (S1 shared fake), r3 EDITORIAL.
- Implementation by `sonnet-coder` in S1..S4 plus a test remediation; Gate 2 `opus-reviewer` xhigh: EDITORIAL, 0 substantive; its two editorial items and two surviving mutants (flag-before-open, close `noJob`) were fixed with tests.
- Host tests: new/changed files 260 passed; neighbour sweeps in the S3/S4 reports (about 117 files, 2179 tests); `svelte-check` 0 errors. CI is the full run.

## Device claims OWED (not run in this session)

F2 pending claim (blocking, first device run) on a minified `.measure` release build during a real native restore: logcat `Restore line shown` once and `Restore line ended`; `dumpsys power` shows `risutanium:nativeImport` held during the copy and not after; percent low then higher; no `Native restore progress unavailable`; optional `llvm-nm -D`. F3 rows (plan "Device and PC rows"): D6 native route taken per route (Settings picker and opened-file), hidden past 70 s and screen off with return and commit, reload mid-copy card, desktop real-IPC row showing `.rtb` and `.bin` restores still start. F5 (#2507) owns long-run rows.

## Limitations and unresolved

- Reinstated limits: stalled provider read keeps `copying` (MC-14405, #2522); frozen percent (MC-14445, #2528).
- A page hidden before `start` begins copying only on return (open-to-start window); measure on device.
- Gate 1 r3 editorial: T-to-stage mapping was left to the stage briefs (driver tests in S2, copy tests in S3, lifecycle in S4).
