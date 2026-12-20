[DONE] Fix round 1 for #2346 (answers g2-r1.md findings 1-3 and the `!available` advisory)

## Changes (worktree runnow, CRLF kept, CR count equals LF count in all three files)
- Finding 1 (5 type errors): `runCommands.ts` runNow now narrows with `recorded.ok === false`; `runCommandsRunNow.test.ts` and `scheduleResolveByYou.test.ts` use `result.ok === false`; the two `entry.view.envelope` reads in `runCommandsRunNow.test.ts` are guarded with `entry.view.status !== 'unreadable' &&`.
- Finding 2: `scheduleResolveByYou.test.ts` header now says the shown mark is planted by hand and the report store supplies only the unreported reading.
- Finding 3: T15b renamed to "a stored message counts as sent and is recorded whatever becomes of the reply" and its fixture is `{status:'sent', saved:true}`.
- Advisory (defence): `runNow` returns `not-sent` (send: the result) without recording when `send` resolves `sent` with `saved === false`; one comment states the invariant (done only when the person's message was stored). `SendResult.sent` has `saved: boolean`, so no type change. New row T15c: `sent`/`saved:false` gives `not-sent`, no state write, the entry stays `missed`.

## Verification (executed)
- `node node_modules/vitest/vitest.mjs run` on scheduleLedger, scheduleResolveByYou, nativeClaimPort, schedHost, scheduleRunNow, runCommandsRunNow, runCommands: 10 files, 299 tests passed.
- Scratch mutant: removing `|| sent.saved === false` makes T15c fail (1 failed, 25 passed); source restored afterward and confirmed present.
- svelte-check (8 GB heap, `--threshold error`): `COMPLETED 12008 FILES 0 ERRORS 9 WARNINGS` (the 9 warnings predate the diff), exit 0. Output at `%TEMP%\runnow-fix1-check.txt`.

## Notes
- Gate 2 finding 4 (M11b) and the two-pages note were not addressed (non-blocking, out of the brief).
- Test files live under `src/ts/process/utility/schedules/tests/`.
