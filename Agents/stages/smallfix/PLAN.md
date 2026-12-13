STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan: #1727 (renderer-unresponsive ring) then #1762 (bridge-mode field, script-tool harness)

Designer plan, 2026-12-12. Intended path: `C:\Projects\RisuAI\.claude\worktrees\smallfix\Agents\stages\smallfix\PLAN.md`. The write hook denied that path ("ungranted request; role=designer"), so this copy is in %TEMP%. The Orchestrator copies it into the worktree.
Base: worktree `C:\Projects\RisuAI\.claude\worktrees\smallfix`, branch `claude/smallfix-1727`, HEAD = origin/main = `6fbd439b9`. All `file:line` cites are at that base. Paths below are relative to `src-tauri/gen/android/app/src/` unless they start with `Agents/`.

## Summary

- #1727: add a fourth X1 ring `stalls` (cap 20, maintainer ruling 2026-12-12) fed by a `WebViewRenderProcessClient` (API 29+) that MainActivity installs on the live WebView. Additive: the three existing rings, their header `RTXR1` and their line grammars do not change. Older builds never open `stalls.*` files (ExitRecordStore.kt:60-61 "files of any other name are never touched").
- wry 0.57.4 (Cargo.lock:6273-6274) and tauri 2.12.7 set no render-process client: a grep of the whole cargo registry's `*.kt`/`*.java` for `RenderProcessClient` returns 0 files, and WryActivity.kt:44,80 only calls our `onWebViewCreate`. A WebView holds one client; a second set replaces the first (SDK 37 sources, WebView.java:1763-1817). The plan never replaces a client it did not install.
- #1762: **the brief's premise is stale.** The record field and the harness already shipped in PR #1822 (merge `d1daf57d2`, commit `a401c66d0`, MC-10680, `Agents/stages/1762/STAGE_HANDOFF.md`): mark lines carry `bm=L|G`, the view prints `bridge=listener|legacy` (ExitRecordFormat.kt:263-267, 513-517), and `mock-openai.mjs --tool-call` drives the real script tool (Agents/Tools/device/README.md:574-593). What #1762 still owes is device row D4 on a Note 9. No application code is planned for it unless Q4 says otherwise.
- Critical contract (#1727): persisted format (a new ring file, its line grammar, and the open scan and process ordinal across four rings). Gate 1 and Gate 2 go to `opus-reviewer`. It is not expensive to reverse (device-local, additive, older builds ignore it), so no senior-advisor challenge is needed.
- Open questions: Q1 how unresponsive episodes are recorded (affects the format), Q3 and Q4 the scope of #1762.

## Requirements and scope

#1727 (MC-10279 follow-up; cap ruled 2026-12-12; MC-10270/10271/10273/10275 still hold):
1. Record renderer-unresponsive and responsive-again events for the live WebView on API 29+ in a fourth capped ring of 20 events, device-local in `noBackupFilesDir/exit-record` (MC-10271/10273), never in `.bin` or `.rtb`.
2. Show the events in the existing copyable ExitRecordActivity text, content-free (MC-10270). No new UI, no clear action (MC-10275).
3. Do not disturb wry's WebView setup, the RendererLoss wrapper (MainActivity.kt:380-393) or the bridge modes.
4. Out of scope: terminating the renderer (`WebViewRenderProcess.terminate`), R-a behaviour, export, X1 item 8.

#1762 (MC-10680): observe D4 (legacy bridge selection) with the real script tool on a Note 9. The field and the harness exist; see stage C.

## Approach and stages

**Stage A: #1727 codec and store (JVM-testable).** By reference to existing patterns:
- ExitRecordFormat.kt: add `RING_STALLS = "stalls"` and `STALLS_CAP = 20`, so `segmentLines` is 10. Add `data class ExitStall(t: Long, e: Long, p: Int, k: Int, n: Int)` and `StallInput(t, e, k, n)`. Payload grammar: `t=<wall ms> e=<elapsed ms> p=<ordinal> k=<kind> n=<reports>`, all required. `k` 0 = unresponsive, 1 = responsive again. Any other int parses and renders as `kind<k>`, as marks' `kindName` does (ExitRecordFormat.kt:439). That keeps a future kind from counting as damage. A missing key or a non-integer value is damage, through the existing `build`/`Fields` (ExitRecordFormat.kt:158-250). Add `encodeStall` and `parseStall`. `ExitRecordSnapshot` gains `stalls: List<ExitStall> = emptyList()` as its last parameter, so the positional constructor calls in tests (ExitRecordFormatTest.kt:171) still compile.
- render: a new section `renderer unresponsive (N):` between losses and marks, newest first, with lines `  <time> p=<p> unresponsive` and `  <time> p=<p> responsive again, <n> reports[, <ms> ms after unresponsive]`. The ms suffix appears only when the same `p` has an earlier `k=0` with a smaller `e`. The damaged/torn loop (ExitRecordFormat.kt:522) adds `RING_STALLS`. English plain text built in Kotlin, like every other line of `render`. **No `en.ts` key and no Android string resource** (the view's only resources are the title and the Copy and copied strings, ExitRecordActivity.kt:52,122,125).
- ExitRecordStore.kt: add a fourth `Ring(RING_STALLS, STALLS_CAP, dir, parseStall, encodeStall)`. It does not sync per line, the same durability class as marks: an appended write survives a process kill, and power loss is accepted for diagnostics. Add the fourth ring to `ensureOpen`'s read-before-act scan, freshKind, the IOException disable-all, the ordinal (`maxP` over `stalls.p`), `activate`, `snapshot` (items, damaged, torn, disabled) and `close`. Add `appendStall(input)`: it computes `p`, calls `appendLine` and does not sync. `ExitRecordSink` gains `appendStall`. Update the class comment "Three capped" (ExitRecordStore.kt:58) and the format comment.
- Set-aside and kept files: unchanged (`KEPT_LIMIT` 8 is shared; a ring past it is disabled, ExitRecordStore.kt:299-303).

**Stage B: #1727 wiring (device-verified).**
- ExitRecordWorker.kt: add `fun stall(input: StallInput)`. It posts `sink.appendStall` to the executor (no file I/O on the main thread, where the callbacks run), contains every Throwable like `loss` (ExitRecordWorker.kt:110-117), and drops the event once the record has FAILED.
- ExitRecorder.kt: add `fun stall(kind: Int, reports: Int)`. It reads both clocks on the caller thread, calls `worker?.stall(...)`, contains every Throwable, and does nothing before `startProcess`.
- New `main/java/io/github/yor42/risutanium/RendererStall.kt`:
  - `class StallTracker`: pure, with no `android.*`. `onUnresponsive(): Int?` returns the reports to record (1), or null for a repeat. `onResponsive(): Int` returns the episode's report count (0 when the episode began before install) and resets.
  - `@RequiresApi(Q) class RendererStallClient(tracker, record: (Int, Int) -> Unit) : WebViewRenderProcessClient()`: a thin adapter. It never calls `terminate`.
- MainActivity.kt, `onWebViewCreate` (MainActivity.kt:380-384): inside the existing posted install, on `SDK_INT >= Q`, call `installStallClient(webView)`. Proposed body: if the view is not the live one, return. If `webView.webViewRenderProcessClient` is already a `RendererStallClient`, return. If a **foreign** client is present, `Log.w` and return; never replace it. Otherwise `setWebViewRenderProcessClient(RendererStallClient(StallTracker()) { k, n -> ExitRecorder.stall(k, n) })`, using the one-argument overload, whose callbacks run on the WebView's thread (WebView.java:1795-1796). The install is posted, as the loss wrapper is, so it runs after anything wry does after the callback. Each recreated WebView gets a fresh tracker.

**Stage C: #1762 device row (no application code under Q3 and Q4 as recommended).** A device-runner subagent, on a leased Note 9, runs the README recipe (Agents/Tools/device/README.md:582-593) with a debug APK: one cold-process row with `--ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true` expects `bm=G`, and one plain row expects `bm=L`. Recommended: use the #1727 debug APK and the same lease as row D1 (one build, one lease), and record the APK's commit and `git status`. Results go to the #1762 PR as a findings/STAGE_HANDOFF doc. The PR says `Closes #1762` only if D4 passes (Q3).

Order: #1727 PR (A+B, its device row), then #1762 PR. Serializing them is needed only if Q4 adds code to MainActivity.kt; otherwise #1762 touches only `Agents/**` and shares the device lease, not files.

## Expected files

#1727: `main/java/io/github/yor42/risutanium/{ExitRecordFormat,ExitRecordStore,ExitRecordWorker,ExitRecorder,MainActivity}.kt`, new `RendererStall.kt`. Tests: `test/java/io/github/yor42/risutanium/{ExitRecordFormatTest,ExitRecordStoreTest,ExitRecordWorkerTest}.kt` (FakeSink at ExitRecordWorkerTest.kt:34-60 gains `appendStall`), new `RendererStallTest.kt`. Records: `Agents/mc/1727.md` (the 2026-12-12 cap ruling and the Q1 answer, from the session's MC block; MC-record path needs a grant), `Agents/stages/1727/STAGE_HANDOFF.md`. ExitRecordActivity.kt, resources and locales are unchanged.
#1762: `Agents/stages/1762/STAGE_HANDOFF.md` (D4 result), the device findings doc, and `Agents/mc/1762.md` only if Q3 or Q4 needs a ruling recorded.

## Invariants and compatibility

- I1: The bytes of marks, losses and exits lines and their headers are unchanged. `RTXR1` is not bumped (the format comment's bump rule, ExitRecordFormat.kt:18-19, applies only to a change old readers cannot parse; old readers never open `stalls.*`).
- I2: Old folder, new build. With `stalls.*` absent the scan is ABSENT and `createCur` writes the header first through `.new` (ExitRecordStore.kt:339-353). The other rings read exactly as before. No migration is needed (MC-350: additive, and nothing existing is rewritten).
- I3: New folder, old build (a debug downgrade). `stalls.*` is never read, written or deleted.
- I4: `stalls.cur`/`.prev` with an unknown header, an oversized file or a `.new` follow the existing rules: kept byte-identical in `kept/`, header prefix deleted, torn tail skipped, counted and sealed, and a CRC-bad line counted as damaged (ExitRecordStore.kt:204-229, 253-280, 388-412).
- I5: The process ordinal is 1 + the maximum over all four rings. A process that wrote only stall lines must not have its `p` reused.
- I6: The view stays content-free (MC-10270). Stall lines hold only times, ordinals and counts.
- I7: We never replace a render-process client we did not install, and never terminate a renderer. The RendererLoss path and the bridges are unchanged.
- I8: Every recorder entry point contains every Throwable. A diagnostics failure never reaches the main thread (ExitRecorder.kt:17-20).
- Size: the stalls ring adds about 1.3 KB at the 20-line cap (about 2.6 KB at the blocked-rotation bound). MC-10275's "about 20 KB" figure moves to about 22 KB; this is noted in the MC entry.

## Acceptance scenarios

- S1: Stall lines in `stalls.cur` show in the view's new section with their kind, report count and derived ms.
- S2: The ring keeps at most 20 lines, newest kept and oldest dropped, across processes.
- S3: Damage, a torn tail, an unknown header and an oversized file in the stalls ring are handled like the other rings, and the damaged/torn list names `stalls`.
- S4: The ordinal counts stall lines (I5).
- S5: A folder the base build wrote reads identically, and its files' bytes are unchanged (I1, I2).
- S6: An episode of N unresponsive callbacks then a responsive one records at most two lines (Q1 option B).
- S7: The worker posts off the caller thread, contains throws and drops events after FAILED.
- S8 (device, Note 9 API 29): a forced renderer hang records `k=0`, then `k=1` with `n>=1`. The app keeps running, and RendererLoss and the bridges behave as before.
- S9 (device, #1762 D4): FORCE_LEGACY marks show `bm=G`; plain marks show `bm=L`.

## Required tests

Pre-fix base for every row: `6fbd439b9`. Kotlin unit tests are not run by CI (no Gradle unit-test job in `.github/workflows`), so the session runs them in a scratch copy of `gen/android` with JDK 21 (as in the #1762 handoff) and records the command and its output. Fixtures are bytes the real producer writes: `ExitRecordFormat.headerBytes("stalls") + ExitRecordFormat.encodeLine(<payload>)`, with the payload literal pinned to `encodeStall` by T2. Every reproducer is DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1 | regression reproducer, base-compilable: writes `stalls.cur`, opens a store, renders with `ExitRecordFormat.render` | Compiles on base. Fails on its assertion: the text has no `renderer unresponsive (2):` and no `responsive again, 3 reports, 4000 ms after unresponsive` | header + two `encodeLine` lines, `t=1000 e=500 p=2 k=0 n=1` and `t=5000 e=4500 p=2 k=1 n=3`, plus a decoy `k=0` of `p=1` (for M13) |
| T2 | producer pin | regression reproducer through mutant M5 only (new symbol, so the base fails only at compile, which does not qualify) | n/a on base; kills M5 | `encodeStall(ExitStall(1000,500,2,0,1))` equals T1's literal, and the round trip holds |
| T3 | S4 | regression reproducer, base-compilable | Base gives `snapshot().p == 1`; expected 6 | `stalls.cur` holding one `p=5` line, no other ring |
| T4 | S3 | regression reproducer, base-compilable | Base text lacks `stalls damaged=1 torn=1` | one CRC-bad line, one good line, a torn tail |
| T5 | S3 | regression reproducer, base-compilable | Base `kept` is empty and `stalls.cur` stays in place; expected `kept == [stalls.cur.1000]` with identical bytes | `RTXR9 stalls\n` + bytes |
| T6 | S2 | regression reproducer through mutant M8 (new `appendStall`) | n/a on base | 30 `appendStall` calls across 2 processes; retained count ≤ 20 and contains the newest 10 |
| T7 | S3, S7 | regression reproducer through mutants M9 and M12 | n/a | extends `syncsMatchTheDurabilityClassOfEachWrite` (no `stalls.cur` sync on append) and `anOpenScanFailureDisablesEveryRingAndChangesNothing` (`stalls` disabled) |
| T8 | S6 | regression reproducer through mutants M6 and M7 | n/a | StallTracker: U,U,U,R,U,R emits `[1, null, null, 3, 1, 1]`; R first emits 0 |
| T9 | S7 | regression reproducer through mutant M11 | n/a | Worker with a non-running recording executor: the sink sees nothing until the task runs; a throwing sink sets FAILED; after FAILED a stall is dropped |
| T10 | format | regression reproducer through mutant M4 | n/a | `k=7` parses and renders `kind7`; missing `n`, `n=x` or a bad CRC is damage |
| G1 | S5 | compatibility guard, passes before and after | passes on base | base-producer bytes for marks, losses and exits (store appends, plus one literal `marks.cur` from `encodeLine` of a pre-#1762 payload with no `bm`); open, snapshot, close; items equal and each file's bytes unchanged |
| G2 | S5 | compatibility guard, passes before and after | passes on base | the existing `theTextStartsWithTheHeaderAndHasEverySection` and the order of exits, losses and marks; `renderer unresponsive (0):` is asserted in a post-fix test |
| G3 | I7 | compatibility guard | passes on base | the existing `RendererLossTest.theClientDeclaresEveryOverrideOfWrysClient` and `wrysClientDeclaresNoRenderProcessGoneOverride` stay green |
| D1 | S8 | diagnostic device row (Note 9) | n/a | Device rows below |
| D2 | S9 | diagnostic device row (Note 9) | n/a | README recipe |

The wiring (RendererStallClient, `installStallClient`, `ExitRecorder.stall`) has no JVM seam: the stub `WebView` cannot be constructed, and the Kotlin override's non-null `view` parameter rejects a null. D1 is its check, which matches how #1762's wiring was accepted (Agents/stages/1762/STAGE_HANDOFF.md:14).

## Mutants to kill

| id | mutant (one rule) | test that must fail |
|---|---|---|
| M1 | `maxP` ignores the stalls ring | T3 |
| M2 | `render` omits the stalls section | T1 |
| M3 | the damaged/torn loop omits `RING_STALLS` | T4 |
| M4 | `parseStall` treats an unknown `k` as damage | T10 |
| M5 | `encodeStall` drops or reorders `n` | T2 |
| M6 | the tracker emits every unresponsive callback | T8 |
| M7 | the tracker does not reset its count after responsive | T8 |
| M8 | the stalls ring uses `MARKS_CAP` | T6 |
| M9 | `appendStall` syncs per line | T7 |
| M10 | the stalls scan classifies with another ring's header | T5 |
| M11 | `worker.stall` calls the sink on the caller thread | T9 |
| M12 | the open-scan failure path leaves stalls enabled | T7 |
| M13 | the derived ms pairs with a `k=0` from another `p` | T1 (decoy line) |

Mutants run in scratch only, CRLF-aware (#1762 Gate 2 F5: an LF-only pattern missed a CRLF file). Check each file's line endings before editing.

## Device rows

Note 9 = API 29 (MC-10278; the device-runner confirms with `getprop ro.build.version.sdk` before the row). Use a debug APK from the build slot, a lease, synthetic data, Wi-Fi off, never the Fold 7, and the Tab S9 only if asked (MC-2776). Read the record through the guard (`run-as ... cat no_backup/exit-record/stalls.cur`) or the Crash record shortcut.
- D1 (#1727): cold start. Over CDP, `Runtime.evaluate` a 20 s busy loop (`while(Date.now()<t){}`). During it, send one `adb shell input tap` on the WebView, so the renderer fails an input event (the trigger in the SDK docs, WebViewRenderProcessClient.java:37-47; repeats are at least 5 s apart). Pass: in the newest `p`, one `k=0 n=1` line, then one `k=1` with `n>=1`, about the loop's length apart. The view shows the section. The app is still running and logcat has no RendererLoss. Then cold-start in FORCE_LEGACY mode and repeat once, so the client works in both bridge modes. Fail: no line, more than two lines for the episode (under Q1 B), or a crash. Whether the tap alone triggers detection on this WebView version is unverified; if it does not, the runner records that and tries a navigation during the loop before reporting FAIL.
- D2 (#1762 D4): as in stage C.

## Risks and trade-offs

- R1: A future wry or plugin that sets a render-process client after our posted install would silently replace ours, and stall recording would stop. Today there are 0 setters (P1). Mitigation: the posted install runs after wry's setup, and the wry-upgrade review re-runs the P1 grep (note it in STAGE_HANDOFF). Rejected alternative: delegating to a foreign client, an untested forwarding path with no present user.
- R2: Posting to the executor means an event raised just before a process death might not be written. Accepted: WebView takes no action on these callbacks, so the process is not dying because of them, and the loss ring covers deaths.
- R3: Q1 option A (a line per report) lets one long hang flush the 20-line history (a 2-minute hang is about 24 reports).
- R4: A record that is FAILED for the process drops stall events too (existing worker rule).
- R5: Kotlin tests are not run in CI. The local scratch run is the only automated evidence, so Gate 2 must see the command and its output.

## Premises

- P1 REOPENED: wry 0.57.4 and tauri 2.12.7 set no `WebViewRenderProcessClient`. Evidence: Cargo.lock:6273-6274 and 4594-4595; Grep `RenderProcessClient` over `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f` (`*.{kt,java}`) gives 0 files; the 8 wry Kotlin files were listed; WryActivity.kt:44,80. Coverage limit: plugin code outside the cargo registry and the gen tree was not searched; `src-tauri/gen/android` has 0 matches.
- P2 REOPENED: one client per WebView; set replaces it, get returns it; the no-executor overload runs on the WebView's thread (SDK sources android-37.0, WebView.java:1763-1817).
- P3 REOPENED: callback semantics (repeats at intervals of at least 5 s, responsive called once, WebView takes no action) (WebViewRenderProcessClient.java:33-79).
- P4 REOPENED: #1762's field and harness merged (`git log`: `d1daf57d2` Merge PR #1822, `a401c66d0`; `gh pr list`: #1822 MERGED; issue #1762 OPEN; STAGE_HANDOFF "Owed" D4).
- P5 REOPENED: X1 store format, rules and test layout (ExitRecordFormat.kt, ExitRecordStore.kt, ExitRecordWorker.kt, ExitRecorder.kt and ExitRecordActivity.kt read whole; test names by grep; MainActivity.kt:170-199, 330-449).
- P6 INHERITED FROM BRIEF: the maintainer ruled the fourth ring capped at 20 events on 2026-12-12 (no MC entry yet; `Agents/mc` has 0 hits for 1727).
- P7 INHERITED (MC-10278): Note 9s are API 29. The row confirms it.
- P8 REOPENED: CI runs no Gradle unit tests (grep of `.github/workflows` for gradle, UnitTest and kotlin: hits only in android-build, android-release-apk and codeql).

## Open items

- **Q1 (format and recording behaviour; ask the maintainer through AskUserQuestion before implementation).** How are the repeated unresponsive reports of one hang recorded? **Recommended B:** at most two lines per episode: `k=0 n=1` at the first report, and `k=1 n=<reports>` when responsive again. A hang that never recovers leaves only `k=0`. A: a line per report (the ring can flush during one long hang). C: B plus a line every Nth repeat. The answer fixes the `n` semantics in T1, T2 and T8.
- **Q2 (Orchestrator):** the brief assumed #1762 still needs code. Confirm that the #1762 PR is the D4 device evidence only (docs under `Agents/**`, which CI skips; check that no CI-covered file imports them).
- **Q3 (scope; maintainer):** does #1762 close when D4 passes (`Closes #1762`)? Or does the brief's "CDP-driven harness" mean a new scripted driver that creates the workspace script and approves the dialog over CDP? **Recommended:** no new driver. The shipped recipe already allows a CDP tap (README:587), and a driver adds fragile UI automation for a single row.
- **Q4 (scope; maintainer):** Gate 2 F4 of #1762 says `bm` records the latched mode, not the bridges installed after a listener-registration fallback (MainActivity.kt:353-373). **Recommended:** keep it as the accepted limitation (MC-10680 says the mode the app "picked"). Alternative: construct `ExitMarksBridge` after the listener attempt with the effective mode. That is a small MainActivity hunk with no JVM seam, needs Gate 2, and serializes after #1727.
- Device lease and build slot: the Orchestrator schedules one debug APK and one Note 9 lease for D1 and D2.

Artifacts: this file (`C:\Users\yor42\AppData\Local\Temp\smallfix-plan-1727-1762\result.md`) and its folder. The repository write was denied by the hook and was not retried.

## Revision 1 after Gate 1 [REJECT] (opus-reviewer, 2026-12-12; report %TEMP%\smallfix-g1-1727.md)

Maintainer answers: Q1 = option B (MC-11411), cap = MC-11410, Q3 = D4 device row only (MC-11412), Q4 = accepted limitation.

- F1 (taken: simpler path): the derived "<ms> ms after unresponsive" suffix is DROPPED. The view prints `p=<p> unresponsive` and `p=<p> responsive again, <n> reports` only; the reader reads durations from the lines' own `e` values. The section sorts newest first by `-p`, then `-e`. T1 loses the ms assertion and M13 is deleted; T1 keeps a p=1 decoy line to prove ordering.
- F2: add T11 (`stalls.new` header plus bytes: expected in `kept/`, bytes identical, and `stalls.cur` fresh; header only: deleted) with mutant M14 "stalls gets another ring's or ABSENT freshKind"; T6 additionally asserts that lines written by the second process carry that process's `p` (`snapshot().p`), with mutant M15 "appendStall writes a constant p". T11's keep case is a compatibility guard on base and a reproducer through M14.
- F3: invariant I9: stalls activates after marks, losses and exits; its only couplings to the other rings are the shared all-or-nothing open scan and the shared `KEPT_LIMIT`.
- F4: M10 is killed by T1 (a valid `RTXR1 stalls` header must read); T5 kills "the stalls ring skips the unknown-header set-aside".
- F5: the posted `installStallClient` body is wrapped in try/catch Exception with Log.w. The kind codes live in the pure seam: StallTracker returns `(kind, reports)` events, so a swapped 0/1 fails T8.
- F6/F8 editorial: classification wording and the stale status line are superseded by this revision.
