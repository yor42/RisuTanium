# Stage handoff: #2802 upstream port T2 (V3 bridge abort lifetime), 2026-12-23

From triage #2800 (`Agents/stages/2800/TRIAGE.md`). Upstream commit `08e813468`, hand-ported. Branch `claude/port2802`, base `origin/main` `f3c482bc4`.

## Change

`src/ts/plugins/apiV3/factory.ts`, guest (template string) and host halves together:

- `replaceStreamsWithPorts(obj, onAllStreamsFinished)` counts the streams of one result; `finish` is idempotent and runs `onAllStreamsFinished` once, when the last stream has ended, been cancelled, errored or been rolled back.
- Guest `INVOKE_CALLBACK` and host `handleCall` release their abort controllers (`releaseAbortControllers`) at once only when the result holds no stream; otherwise the last stream's finish releases them. A failed post releases them after the rollback (guest `failReturn`, including the late outbox failure; host post catch).
- Host `endInFlight`, `planResultSplit` and `sendResultPieces` are unchanged: a result with stream ports never splits (`transferCount > 0`), and the in-flight choke point still ends when the call settles. `terminate` closes the open streams (their finish releases) and then clears the map.

## Tests

`src/ts/plugins/apiV3/factory.bridge.test.ts`, block "abort lifetime of streamed results", AL1 to AL11 (host AL1-AL6, guest AL7-AL11).

- Regression reproducers, fail on the pre-fix `factory.ts`: AL1, AL3, AL6 (host), AL7, AL9 (guest).
- Compatibility guards, pass before and after: AL2, AL8 (no stream releases at once), AL4, AL10 (stream end releases), AL5, AL11 (failed post rolls back and releases).
- After the fix: `node node_modules/vitest/vitest.mjs run src/ts/plugins/apiV3/factory src/ts/plugins/apiV3/v3.runLLMModelAbort.svelte.test.ts src/ts/plugins/apiV3/v3.lifecycle.svelte.test.ts`: 7 files, 249 passed.
- Scratch mutants (`Agents/Tools/run-mutants.mjs`, in-memory): killed M1g/M1h (release despite an open stream), M2g/M2h (release at the first finished stream), M3g/M3h (no release callback). Survived as equivalent: M4g/M4h (no idempotence guard in `finish`; a second finish is unreachable on the tested paths), M5g/M5h (no explicit release after a failed post; the rollback already releases through `finish`). Both kept for parity with upstream.

## Gates

Tier 1, in-session plan. Gate 2 r1: opus-reviewer [APPROVE], no findings (dispatch port2802-g2-r1, report `%TEMP%isu-g2-2802gate2-r1.md`); it reran the reproducers on the pre-fix file and the 249 targeted tests, and accepted the M4 and M5 equivalence claims. `pnpm check`: 0 errors.

## Not changed

No `.bin`/`.rtb`, stored shape or locale change. V2.1 plugin execution stays retired (MC-349, MC-504). No MC entry: no maintainer decision was needed.

## Owed

- `Agents/Upstream-Merges.md`: the `08e813468` row (PORTED, #2802) goes in the dated section of the `git merge -s ours` PR that closes triage #2800.

## Next

Lane A merges on green CI at the reviewed head. Then the remaining #2800 ports and the ours-merge PR.
