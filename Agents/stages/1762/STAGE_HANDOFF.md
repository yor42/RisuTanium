# #1762 stage handoff

Ticket: #1762, X1 script-tool harness and a visible bridge-mode indicator (follow-up to #1720). Decision: `Agents/mc/1762.md` (MC-10680). Size tier 2 (the persisted marks-line format).

## What shipped

- Indicator (part b): the marks ring's lines gain an optional `bm=L` (message listener) or `bm=G` (legacy separate objects) key. `ExitMarksBridge` takes the mode as a private constructor argument chosen app-side (`MainActivity.onWebViewCreate`), so the page can neither set nor read it. It flows `ExitRecorder` > `ExitRecordWorker` > `ExitRecordSink` > `ExitMark.bm`. The Crash record view appends ` bridge=listener|legacy` to a mark row. Header (RTXR1), caps (200/50/20) and the three rings are unchanged; an older line reads and renders as before; an unknown `bm` value is ignored, not damage; the CRC covers the key; older builds ignore the key.
- Harness (part a): `Agents/Tools/device/mock-openai.mjs --tool-call NAME [--tool-args JSON]` answers a request that offers NAME with one tool call, then prose after the tool result. The row recipe is in `Agents/Tools/device/README.md` ("Script-tool row with --tool-call"). Self-test: `tests/mock-openai.selftest.mjs`.

## Evidence

- Kotlin JVM (scratch copy of gen/android, JDK 21, run slot B): 114 tests in ExitRecord*, ExitMarksBridge*, RendererLossTest green. Mutants killed in scratch: encode drops listener code, letters swapped, parse ignores bm, unknown value throws, render omits token, store drops bm, worker passes null. A test written against origin/main (parse a `bm=L` line, expect the token) fails there.
- Mock self-test passes; it fails against the base mock (`--tool-call` refused).
- Not run: the wiring layers (ExitRecorder, ExitMarksBridge, MainActivity pass the real mode) have no JVM seam; Gate 1 accepted the device row as their check. Vitest scans were not run locally (no `node_modules` in the worktree); CI covers them.

## Owed

- Device row D4 (#1720): a debug build on a leased Note 9 with `FORCE_LEGACY_BRIDGES` must show `bridge=legacy`, a plain launch `bridge=listener`, with the mock `--tool-call` driving the real script tool. It needs a debug APK build (the build slot) and a lease; it has not run. Until it does, #1762 stays open (the PR says `Refs #1762`, not `Closes`).
- The mock does not create the workspace script or approve the dialog; the device-tester does both through the UI (README recipe).

## Gate 2 (opus-reviewer, 2026-12-11): EDITORIAL, no SUBSTANTIVE finding

- F1 (a selftest assertion that could not fail), F2 (recipe: cold-start each mode row, read the newest process; "every request" wording), F3 (a stale comment): fixed in this PR.
- F4 known limitation: `bm` records the latched choice, not the bridges actually installed. If the listener registration throws and the activity falls back to the separate objects, marks still say `bm=L`; only a logcat warning shows the fallback.
- F5: the unknown-value mutant (M4) was skipped in the session's first run because its LF pattern missed the CRLF file; a rerun in scratch killed it (16 failures), and the reviewer's own run killed it too.
