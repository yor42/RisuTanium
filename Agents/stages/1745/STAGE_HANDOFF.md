# #1745 stage handoff: entry-task trace on the Note 9 (docs-only PR)

Date 2026-12-11. Base origin/main 7e0535e23. Branch `claude/1745`, PR "Closes #1745" (parent #282 stays open for the maintainer). No application code changed; no MC entries (no decision made; MC block 10430..10439 unused).

## Completed
- Phone 1 (pool grant), lease r1745-g3, MEASURE signed APK of 340202b1d (sha256 5EE7ED32...C0EE), empty first-run profile (entry evaluation precedes data; the entry module script measured 320-334 ms (COARSE), the #282 value was 302-344), FINE trace n=5 cold + n=3 warm reload, COARSE trace n=3 cold. `Tracing.start` through the early CDP attach works on the WebView; it starts at page time 130-190 ms, covers the whole entry task and 264-280 module parses. End helper released clean (`pm clear`, census equal).
- Findings: `Agents/Findings-2026-12-11-1745-entry-trace.md`; raw files in `%TEMP%\risu-1745\run`.

## Key results
- The entry task is `v8.evaluateModule` on the main thread (314-328 ms untraced, 373-381 ms with fine tracing). Parse+compile of lazily called functions is about half of the traced task (parse 102-123, compile 71-78; bracket 40-60% untraced); the rest is top-level JS, GC and untraced work. Instantiate has no trace event (at most 17-20 ms in the task).
- The eager graph's parse is off the main thread (workers, 0.7-1.06 s CPU); main-thread finalisation is 11-25 ms. This refutes the #1732 inference that graph bytes are the task; G1 and G2 cut bytes, not this task.
- Warm renderer: the same task is 118-124 ms (functions already compiled), 47 pre-parses against 1666.

## For lane A / the maintainer
- Open follow-up (none filed): a persisted V8 code cache for the entry chunks, or less top-level work; the cache for a custom-scheme app is an unlooked-at platform question.
- Device: lease released clean; phone 1 holds no profile. End screenshot not taken (guard usage error, not retried).
- Not run: phone 2, 965-character library, NORMAL build, Tab S9.
