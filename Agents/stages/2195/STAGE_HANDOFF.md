# #2195 S0 stage handoff: implementation (2026-12-18)

Stage 2 of 2. Branch `claude/s0-impl`: f3178ad75 (implementation), f16e94fe1 (mutant-killing tests), plus this records commit. MC-12838 added (`Agents/mc/s0.md`).

## Gates
- Gate 2 r1 [EDITORIAL] (opus-reviewer, `GATE2-R1.md`): E1-E6 applied (de Sie register, ko title, T13 label, T7 name, start() comment, a failed Compact now records no outcome); E7-E9 are known limitations below.
- Incremental check of the post-review delta [ACCEPT] (adversarial-reviewer, `GATE2-INC.md`).
- Mutants: 23 planned variants; 18 killed in the first run, the 6 surviving variants (M10, M10b, M12b, M16b, M19b, M23b) killed by f16e94fe1.
- Tests: targeted utility, android, inFlightWork, mcp and lang suites green (one unrelated load-timing failure in `openedFilesRestoreWindow` passes alone, 19/19); `pnpm check` 0 errors.

## Device rows (`DEVICE-R1.md`, Note 9 phone 1, API 29, APK f3178ad75 debug sha256 2B8D8021…B844, synthetic data)
PASS: DV-2195-1 (hidden streamed Hybrid 120 s, service held, title, full turn stored), 3a (needs-you at once, release ~10 s, tap returns to the pending card, approve completes), 3b (notifications off: release, no notice), 3c (short hide: service kept, notice shown then removed), 4 (notification Stop: Stopping…, Stopped, turn stopped), 4 variant (chat + Hybrid both stop), 4b. DV-2195-2: the long hidden non-streamed workspace run stalls until foreground (pre-existing path; follow-up #2218, MC-12838). The rows were recorded here, not with `device --claim` (the lease was released before recording). The phone was released clean (baseline equal).

## Known limitations (PR body)
- E7: a refusal after `start()` (stale, unavailable) shows the closing card for the 10 s linger.
- E8: a released handle takes no save hold; uncommitted earlier writes can be lost if the process is killed during a hidden wait.
- E9: a run that was released and later stops or fails records no outcome card.
- #2218: long hidden non-streamed workspace runs stall until foreground.
- API 31+ hidden-start and API 35 `onTimeout` are not covered by a device (MC-12836).

## Follow-ups
#2218, #2219 (Hybrid Home run card), Iris keep-alive, a Utility completion notice, the page `running` desync.