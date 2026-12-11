# #282 stage handoff: cold start re-measure (docs-only PR)

Date 2026-12-11. Base origin/main 340202b1d. Branch `claude/282`, PR "Refs #282". No application code changed; no MC entries (no maintainer decision was made).

## Completed
- Normal and MEASURE release APKs of 340202b1d; phone 1, 485-character synthetic profile; 6 NORMAL + 6 MEASURE + 2 profiled MEASURE cold starts, all landing on Home.
- Findings: `Agents/Findings-2026-12-11-282-cold-start.md` (numbers, 2026-12-04 comparison, the 32 s group, solved/remaining, tickets A-E).

## Key results
- Longest task 353-367 ms (was 400), long-task total 1.67-1.87 s (was 1.94 s), timer gap 0.4 s.
- The 32 s group is the startup maintenance step after the 30 s quiet trigger (`store2/maintenance.ts`, `putBackQuiet.ts` IDLE_MS): 4-5 tasks, 0.42-0.53 s, longest 125-196 ms.
- Biggest remaining Home-path tasks: entry module eval 330 ms (0.7 s), localforage `IDBRequest.onsuccess` 360-390 ms (1.5 s, caller unidentified), first save-loop slice 190-260 ms (3.1 s).

## For lane A / the maintainer
- Tickets A-E (Findings section 6) are proposals, none filed. Recommended order: A (diagnose the 1.5 s IDB task), then C.
- Issue #282 stays open for the maintainer (Refs only).
- Device: lease released clean, phone 1 holds the synthetic profile and the MEASURE build (end helper census equal; the app data is not reset).
- Not run: phone 2 / 965-character library.
