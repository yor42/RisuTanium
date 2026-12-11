# #1720 X1 stage handoff

Ticket: #1720, the X1 renderer exit and script-call record (under #1619). One PR delivers S1-S3, so the PR closes #1720. Authority: `Agents/stages/1651/PLAN.md` Q11 X1 and Q9 R-a, `Agents/mc/1651.md` (MC-10215, MC-10216), and this ticket's rulings in `Agents/mc/1720.md` (MC-10270..10279).

## What shipped

- S1, native record:
  - `ExitRecordFormat.kt`: the v1 line codec with a CRC per line, dedupe, mark validation, the rate bucket and text rendering.
  - `ExitRecordStore.kt`: rings under `noBackupFilesDir/exit-record/`, two segments per ring, rotation by rename, and fsync per write class. Exit and loss segments are synced before rotation. The process ordinal `p` is derived when the store opens. A file with a known ring name but an unknown header moves to `kept/`; files under other names are never touched. A torn tail is sealed.
  - `ExitRecordWorker.kt`: failure containment (Throwable).
  - `ExitRecorder.kt`: `startProcess`, `appendLoss`, `mark` and `render`. On API 30+, the exit-reason ingest records pss/rss as optional exit keys (v1 readers ignore unknown keys), and the ingest job asks the OS (`isLowMemoryKillReportSupported()`) whether low-memory kills are reported; the view prints that answer. `appendLoss` reads `ActivityManager.MemoryInfo`.
  - `RendererLoss.kt`: the `recordLoss` effect runs in a block after `persist`, outside `step`. It catches Throwable and never sets `ok`, so the relaunch decision is unchanged.
  - `MainActivity.kt`: an onCreate `startProcess` call, and a one-statement `recordLoss` override that delegates to `ExitRecorder`.
- S2, marks: `ExitMarksBridge.kt` is one void `@JavascriptInterface mark(...)` taking numbers, registered in both bridge modes (MC-10272), with a keep rule in `proguard-rules.pro`. The page helper is `src/ts/android/exitMarks.ts`. In `src/ts/process/mcp/scriptTool.ts` the start mark sits after `unchanged()` and before `run` with no await between them. Every started call writes one end mark; pre-start stops write `stopped-unstarted`.
- S3, view: `ExitRecordActivity.kt` is a native read-only screen with a Copy button. It is `exported="false"` (MC-10277), reached from a second launcher shortcut "Crash record" (MC-10276), and handles edge-to-edge insets. Its strings are in `values` and `values-ko`; the maintainer reviews the Korean afterwards.

## Decisions

- The record is device-local and never in `.bin`/`.rtb` (MC-10271). It lives in noBackupFilesDir, so Android OS backup never copies it (MC-10273).
- The copied text starts with an app version, API level and model header (MC-10274), and may be relayed to agents (MC-10270).
- Caps: 200 marks, 50 losses and 20 exit rows. The view has no clear action (MC-10275).
- Device route: the maintainer approved doing the two launcher steps (D5 on a Note 9, the shortcut click on the emulator). The answer was given in the ticket session after the MC block was spent. It extends MC-10277/10278. D6 runs on `Pixel_6a_LowRam_35` (API 35), a stated deviation from MC-10278's "API 34". The session decided this; the maintainer was not asked. It is still a PC emulator with synthetic data and no personal device, and API 35 also covers the edge-to-edge row.
- Item 6 (renderer-unresponsive events) is deferred to #1727 (MC-10279). Item 8 (linear bytes) is skipped, because TL-1 (#1715) has produced no data.

## Tests

- Kotlin JVM tests run in no CI workflow. They run locally in a scratch copy of `gen/android`, because the worktree lacks the generated Tauri Gradle files: `:app:testUniversalDebugUnitTest` with JDK 21. Result after the Gate 2 fixes: 29 suites, 640 tests, 0 failed. `processUniversalDebugResources` and `compileUniversalDebugKotlin` pass.
- Vitest: 334 files (source scans, localeParity, `src/ts/android`, `src/ts/process/mcp`), 10038 passed. svelte-check reports 0 errors.
- Mutants were killed for each stage (see the PR body).

## Owed and next steps

- Device rows D1-D6 (plan-r3). A Note 9 is leased through the device-runner role (one lease per batch; phone 1 needs a reset). The emulator is `Pixel_6a_LowRam_35`. The maintainer does the launcher steps. Never the Fold 7: it gets X1 when the maintainer installs a release MVP carrying it (MC-10216).
- If a launcher cannot open the `exported="false"` screen, stop and ask the maintainer (MC-10277).
- Once the Fold 7 runs a build with X1, the R-a re-ask triggers (PLAN Q9) become decidable from the copied record.
- Leftover (Gate 2 r2 R2-1, editorial): the early return in the store's rotation after a failed sync has no test; its mutant survives but a probe showed it is benign. No follow-up issue was opened.
