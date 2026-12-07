# #1447 stage handoff: entry-gate spike (2026-12-07)

## What this stage was

The entry gate the #1270 plan set for #1447 (`Agents/stages/1270/PLAN.md`, "Follow-up ticket: scripts", advisor NI-1): prove that a release-profile module Worker running wasmoon can be stopped with `Worker.terminate()` while Lua hangs, on the PC and on a Note 9. Spike only: no application code, no product decision, no plan. The issue stays open (`Refs #1447`).

## Completed in this stage

- PR: this one. Branch `claude/1447-kill-spike`, cut from `origin/main` `520b76978`.
- Files: `Agents/Findings-2026-12-07-lua-worker-kill-spike.md` (the result) and this handoff. No `src` change, so CI skips the heavy jobs by design (`Agents/**` and Markdown are in the skip set; nothing under `src`, `Agents/Tools`, `theme-packs` or `docs/design` is touched, so no CI-covered path imports anything this PR changes).
- Scratch harness, kept outside the repository and not shipped: `%TEMP%\risu-1447\harness` (`worker.js` built by Vite in production mode, `page.js`, `cdp.mjs`, `procstat.mjs`, `serve.mjs`, `run-pc.mjs`, `run-note9.mjs`, `run-note9-cpu.mjs`, `run-note9-cpu2.mjs`, `run-note9-cpu3.mjs`, `run-note9-cycles.mjs`). Raw results: `%TEMP%\risu-1447\run2\pc-result.json` (browser arguments in `run1\launch-readback.json`), and for the device `note9\note9-result.json` (+ tap screenshots), `note9b\note9-cpu-result.json`, `note9c\note9-cpu2-result.json`, `note9d\note9-cpu3-result.json` and `note9e\note9-cycles-result.json`. The device CPU figures rest on `note9c` and `note9d`, the leak figures on `note9e`; `note9` and `note9b` CPU and memory columns are void (see the findings).
- Gate 2: `doc-verifier`, round 1 `[REJECT]` with corrections R1-R6, verdict at `%TEMP%\risu-1447\gate2\verdict.md`. R1 (the Note 9 leak row measured the wrong process) was found independently in-session and answered by re-running the row (DV-1447-2); R2-R6 were applied to both documents. Round 2 re-checked only the changed claims.

## Result

**The gate passes.** All four hang shapes (plain loop, `pcall` loop, `__gc` finalizer loop, slow `string.find`) stop on `terminate()` on both platforms: the renderer leaves a saturated core and never returns to it. The page answers a tap while Lua hangs. 20 kill cycles leak nothing measurable (PC +4.67 MiB; Note 9 renderer −6.4 MiB against 480 MiB of ballast). Two caveats that are not failures but must not be dropped: kill latency is unmeasured (item 6 below), and shape A left an unexplained non-idle CPU residual after the kill in both runs that measured it, an order of magnitude below the hang. Numbers, method and limitations are in the findings document — read it before planning, especially the limitations section.

## Decisions taken here

None. The spike decides nothing beyond "the gate is met". No MC entry was needed (no new maintainer decision); `Agents/mc/1447.md` is therefore absent by design.

## For the next stage (the #1447 re-plan)

1. The re-plan is Tier 2 and critical (persisted consent, a new execution boundary): sizing packet, `designer` plan, Gate 1 with `opus-reviewer`, `senior-advisor` challenge before implementation.
2. Carry every constraint the #1270 plan listed for this ticket; the spike changes none of them. In particular: terminate is the only bound (the count hook is a friendly early error, not a control); build the environment from an allowlist with `_G` equal to it; always terminate, never close gracefully and never reuse a Worker; serialize and apply the 64 KiB cut inside the Worker before `postMessage`; results are strings or numbers only.
3. Still open at re-plan, untouched by this spike: library kind versus own field (advisor NI-2), cross-page consent freshness (Gate 1 E8), the `.rtb` consent clear on both restore paths (`rtbRestoreInstall.ts`, `rtbBootRestore.ts`) with the `clearToolGrantsForRestore` seal/release pattern, the `offerServer`/`capabilityFlags(cap).elevate` prerequisite coordinated with T5 S4, and `code-run` getting `auditRequired: true`.
4. Format: a scripts addition to `hooks` follows F-a to F-d — a new `do` value or a metadata-only block key, never a `hooks.v` raise for an addition.
5. Device evidence for the implementation stage should re-run the 20-cycle row against the real implementation's Worker (built asset URL, not a Blob URL) and add the shapes the sandbox allowlist introduces; the spike's harness is a starting point, not a regression test.
6. Two things from the spike that bear on the design, both in the findings. **Kill latency is unmeasured**: the Note 9's first post-kill window (about 0.5-3.6 s after the kill) averages half a core for every shape, which fits a short run-on, Worker teardown or a window artefact equally — so UI that promises "stopped" must not assume the thread is already gone, and the re-plan should time it directly (a monotonic in-Worker heartbeat dates the stop). And a fresh engine costs about 100 ms to stand up on the Note 9 (248-487 ms with a 24 MiB ballast), which is the floor for a per-call Worker.
7. Measuring the WebView on the Note 9: **the trap is the process filter, not the tool.** The renderer is `com.google.android.webview:sandboxed_process0:…`, whose name does not contain the app package, so any `grep <package>` or cmdline match on the package silently excludes the process that holds the Worker thread and the wasm heap — that produced a 0% CPU reading during a saturated hang and a "no leak" result on a row that never saw the ballast. Match `sandboxed`/`webview` too, read the renderer by pid, and sanity-check every metric against a window you know is busy.

## Leftovers

- The scratch harness is not repository code and is not maintained; a later stage that wants it must re-create or adopt it deliberately.
- `.claude/scripts/workflow-device-reset.mjs` `end` releases the lease itself. Observed twice on 2026-12-07: once after a normal run (the brief had told the runner the orchestrator would release), and once on its STOP path, where "no start baseline for this request and phone in the run folder" still returned `"released":"released"`. Not investigated here because neither affected a row. Worth a look by whoever owns the lease helper.
- Note 9 phone 1 (`29f3cde9193f7ece`) was left `needsReset: true` after the last release, because the second lease ran no `start` baseline (it needed no reset) and so `end` could not release clean. The next holder's reset clears it; nothing is broken. The app on it is at a cleared first-run state with the #1458 MEASURE APK installed.
