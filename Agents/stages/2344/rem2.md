STATUS: DONE (F1, F2, E1-E3 addressed; no amendment needed)

# Remediation 2, PR-A2 Gate 2 round 1 (F1, F2, E1-E3), ticket #2344
Worktree C:\Projects\RisuAI\.claude\worktrees\b2b2 (branch claude/b2b2). No git writes. All edits via Edit; files stay CRLF (CR count equals LF count checked on the five main files).

## Files (S = src/ts/process/utility/schedules)
Production:
- S/scheduleReconcile.ts: `clampedPort` (new): the port the round hands the preparer clamps `replyTokens`, `runsPerDay`, `maxSchedules` to the lower of the host snapshot and the state file's limits (F1). The content send passes `gateOpen` as a chain-front check and a `gated` answer ends the round `{ kind: 'gated' }` and owed (F2). A `too-large` refusal of a patch carrying entries and limits is followed by a limits-only patch, recorded on acceptance (F1 second path). `GATED_CODE` and `ScheduleCaps` imports.
- S/scheduleRevoke.ts: `nativeWrite(patch, stillAllowed?)` evaluates the check inside the chain step, immediately before `syncScheduledRuns`; false gives `{ ok: false, code: 'gated' }` with no host call. `sendContent(patch, stillAllowed?)`; exported `GATED_CODE`. Revocations pass no check (restore-time revocations kept as designed).
- S/schedulePrepare.ts: E2 `rule as unknown as JsonObject` replaced by `rule` (ReadRule is assignable to JsonObject; svelte-check clean). E1 comment now states the mapping as it is.
Tests:
- S/tests/scheduleReconcile.test.ts: new describes "entries are prepared under the limits the same patch leaves on the host" (4 tests) and "a restore that seals while a round previews" (4 tests, default gate `gate: undefined`, the preparer fake calls the real `clearScheduleArmsForRestore()` or `beginRestoreRun()`); E3 row "a run whose conversation is gone is swept before any preview".
- S/tests/scheduleRevoke.test.ts: chain-front check row (patch gated while queued behind a slow write; the revocation behind it still sent).
- S/tests/schedulePrepare.test.ts: runsPerDay 3 with one turn used leaves 2; preset maxTokens 2000 above cap 400 cut to 400 in entry and body `max_tokens`.
- S/tests/schedulePrepareRefusals.test.ts: secret-ref in the URL path and in a header name.
- S/tests/runCommandsNative.test.ts: a create requests one `command` reconcile and moves the epoch twice.

## Design notes
- F1: the preparer is unchanged; it reads caps from the port, which now reports min(host, state). Entries are therefore never built under looser limits than either side; the same patch sets the state limits. A too-large refusal no longer keeps the limits off (limits-only retry patch).
- F2: a single check at the chain front, evaluated right before the host call, covers every await that precedes the write (previews, the vault reads, the queue wait behind another write). A separate build-pass check was tried and dropped: mutant F2-NO-BUILD-GATE survived because it is fully redundant with the chain check.

## Red/green
Before the change the new tests could not pass: the reviewer diagnostics (first patch with entries under host limits; default-gate probe syncing after a seal) correspond to rows that fail under the mutants below, which restore the old behaviour (F1-CLAMP-OFF = old limits source; F2-SEND-WITHOUT-GATE and F2-NO-CHAIN-GUARD = old unguarded send). Scratch copy %TEMP%\risu-b2b2\rem2mut (not the repository); results rem2-mutants-out.txt and rem2b-mutants-out.txt.
Killed (assertion failure each): P-MAXTOKENS-NO-CAP (after the added preset-above-cap row; the first run SURVIVED because the old rows never had a preset limit above the cap), P-ALLOW-IGNORES-RUNSPERDAY, P-SECRETREF-REGEX-OFF, C-SWEEP-KEEPS-GONE-CONV, K-CREATE-NO-COMMAND, C-DEFAULT-GATE-NO-RESTORE, C-DEFAULT-GATE-NO-SEAL, F1-CLAMP-OFF, F1-CLAMP-NO-REPLY, F1-CLAMP-NO-RUNS, F1-CLAMP-NO-MAXSCHED, F1-NO-CAPS-FALLBACK, F1-FALLBACK-NOT-RECORDED, F1-FALLBACK-ANY-CODE, F2-NO-CHAIN-GUARD, F2-SEND-WITHOUT-GATE, F2-GATED-NOT-OWED (first run SURVIVED; owed assertion added, then killed).
Equivalent and removed: F2-NO-BUILD-GATE (redundant build-pass gate check; removed from production). BASE-NOOP survived as expected (control).
Mutants run against 11 test files (schedulePrepare*, scheduleRevoke, scheduleReconcile*, scheduleNativeSync, scheduleNativeBoot, runCommands*): baseline 258 then 259 tests.

## Commands and results
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/android src/ts/bootstrap src/ts/connections src/lib/Setting` (final tree): 493 files, 7300 tests passed. One "EnvironmentTeardownError: Closing rpc while onUserConsoleLog was pending" unhandled error attributed to src/ts/bootstrap.upstreamAgreement.svelte.test.ts (exit 1); that file alone passes 10/10; unrelated to A2 (a worker-teardown race under load).
- svelte-check (8 GB heap, as in impl-a2s2.md): 11917 files, 0 errors, 9 warnings (pre-existing).
- git status -- src src-tauri shows only the 8 files above.

## Deviations
1. F2 closure allowed either a build-pass check or a chain-level refusal; chose the chain-front check only (see design notes).
2. E1: comment-only, mapping unchanged (verdict accepted S2-7).
3. The limits-only fallback is sent only for `too-large`, without the switch; other refusals send nothing extra (test row).
4. If native was reset to fresh limits while the page already recorded the state limits as sent, the limits are still not re-sent (existing `capsAreSent` behaviour, not part of the findings); entries stay safe because the clamp takes the host's stricter value.
