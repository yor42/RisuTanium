# #1719 stage handoff: WebView2 Worker rows D2, D4, D5 (2026-12-11)

## What this stage was

Ticket #1719 (the #1651 plan's W1 gap, Q10/Q11 and M2-1): the #1447 script host's D2 (four hang shapes at the real caps), D4 (20 kill-cycles) and D5 (memory rows) on the desktop release exe, which runs the Worker in WebView2. Measurement only: no application code, no threshold decides (MC-7895); the safety and containment bars bind.

## Completed in this stage

- PR: this one (branch `claude/1719`, cut from `origin/main` `f57f068ea`). Closing keyword: `Closes #1719`. Parent #1651 stays open for G0.
- Files: `Agents/Findings-2026-12-11-1719-webview2-worker-rows.md` (the result), this handoff, `Agents/Tools/lua-worker/webview2-run.mjs` (new apparatus, outside any build; nothing in `src/` imports it) and one README row for it. No `src` change.
- Build used for the rows: a `VITE_RISU_MEASURE=1` production build plus `cargo build --release --features custom-protocol` of that head in the worktree, scratch target `%TEMP%\risu-1719\target` (not committed). Raw runs in `%TEMP%\risu-1719\run2..run4` (not committed).

## Result

All binding legs hold on WebView2 `Edg/158.0.4370.61`: every hang shape ends `time-cap` at about 10.0 s with the page answering CDP touch, mouse and evaluate (1-3 ms) throughout; D4 20 cycles ending `refused` at 400-413 ms (reason `time-cap` recorded in run 3), peak moved, plateau from cycle 4; D5 survived every row, staircase rise at most +98.8 MiB working set / +110.1 MiB private against a 134.9 MiB limit, and every ending kind is the expected one.

**One observation the maintainer should see:** after `terminate()` the renderer keeps burning about 1.1 core for about 2.0-2.3 s before dropping to idle, for all four shapes (measured; the spike could only bound it under about 2 s). The thread-versus-teardown cause is not separated. It does not breach a binding rule. It matters for copy: a capped script costs about 12 s of a core, and UI copy must not promise a faster stop than that. The Android equivalent (D3) is still unmeasured.

## Decisions

None. No MC entry (`Agents/mc/1719.md` absent by design; block 10380..10389 unused).

## Gate record

Gate 2 (independent check): a fresh native Sonnet `doc-verifier`, dispatch `dv-1719-2` (registered; `dv-1719-1` was registered with a shell-mangled `repoRoot`, never dispatched, and finished `failed`). Verdict: CORRECTIONS (verdict file `%TEMP%\risu-1719\verdict-dv2.md`, not committed). Applied in the findings: (1) the `--host-resolver-rules` read-back failed in the saved meta of runs 2-4, so the resolver layer is stated as observed by hand but not archived and the closed proxy as the confirmed layer, and the run 1 split story as unevidenced; (2) run 2 did not record the D4 `time-cap` reason, stated as such; (3) sampler gaps corrected to 130-160 ms typical, about 13% at 300-690 ms. Optional notes also applied (run-on 2.0-2.3 s, idle means, tree attribution, run 3 wall times). The numeric tables (D2, run-on, D4, D5) were CONFIRMED by recomputation. No second round: the corrections are wording and provenance, no number changed.

## Leftovers

- D1 (glue SHA and no outbound request), D3 (Android thread series) and D9 (background) are not W1 and were not run. Android rows need the leased Note 9 and their own tickets (G0 in #1651).
- The 2 s run-on has no Android measurement; whether Note 9 matches is open (D3).
- Cycle 11 of D4 and a few run-on buckets have no sampler data; sampler cadence limits peaks to lower bounds (stated in the findings).
- Device rows owed: none for this ticket (PC only; no phone leased; Fold 7 untouched).

## For the next stage

Nothing is queued by this ticket. If the maintainer wants the 2 s run-on resolved, the next step is a thread-level read on the WebView2 renderer (for example `Get-Process`-level thread CPU times or an ETW trace) and the Android D3 loop from `Agents/Tools/lua-worker/device-procstat.mjs`; both are new tickets.
