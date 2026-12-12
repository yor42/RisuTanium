# #1802 stage handoff: no half-initialised Lua engine after a failed build or chunk error (2026-12-12)

## Completed
- PR for branch `claude/1802` (base origin/main `ce59f1d97`, after #1864 and #1879), `Closes #1802`.
- `src/ts/process/scriptings.ts`: the early `ScriptingEngineState.code = code` in the Lua build branch is removed, so `code` is committed only after a completed chunk. A non-trip, non-back-off chunk error now calls `forgetLuaState(modeRecord, code)` before it rethrows. The #1824 trip and back-off branches are unchanged.
- Tests: T-1802-1, T-1802-2 and T-1802-6 in `scriptings.engineCache.test.ts` (new rig knob `factoryControl.failCreateNext`); T-1802-3, T-1802-4 and T-1802-5 in `scriptings.timeCap.test.ts`.

## Decisions
- MC-10910: a non-trip chunk error is retried on every call (option A). Handlers defined before the error are never called; this departs from upstream's single-script behaviour.
- MC-10911: no notice and no new strings.
- MC-10912: the session copied the designer's plan after the ownership hook refused the designer's write.
- MC-10913: the gates run on `opus-reviewer` as a maintainer escalation.

## Evidence
- Plan: `PLAN.md` (v1).
- Gate 1: `gates/gate1r1.md`, verdict EDITORIAL. Its reviewer ran every reproducer and mutant on a scratch copy of the base.
- Implementation: `impl-report.md`.
  - Red on base: T-1802-1, -2, -3, -4 and -6 fail on the intended assertions; T-1802-5 passes (compatibility guard).
  - Green: 6 files, 135 tests.
  - svelte-check: 0 errors.
- Mutants on the final tests, in a scratch copy (`%TEMP%\risu-1802\mut`), each killed:
  - MU-1, early commit restored: killed by T-1802-1 and T-1802-2.
  - MU-2, no forget: killed by T-1802-3 and T-1802-6.
  - MU-3, close instead of forget: killed by T-1802-6.
  - MU-4, back-off now rejects: killed by T-C3 and T-C3b.
- Gate 2: `gates/gate2r1.md`, verdict EDITORIAL. Its editorial items are applied: the final newline is restored in both test files (CRLF, CR=LF counts); a form feed that had turned `failCreateNext` into `ailCreateNext` in a test comment is fixed; and the F-2 line is in the PR body. After those edits the two test files pass again: 79 of 79.

## Gate 1 editorial items (carried here, plan text not revised)
- F-1: deleting the early commit alone makes the next call rebuild. The forget closes the engine at once and frees the cache slot. Classify T-1802-4 as a reproducer of the commit-point fix.
- F-2: a Lua callback scheduled by a broken chunk before its error no longer runs, because the engine is closed at the rejection. wasmoon warns 'Tried to call a function after closing lua state'.
- F-3: forgetting before the trip check is indistinguishable in the tests, but R-3 excludes it.
- F-4: stale notes in the plan (plan copy, `node_modules`, RK-5) are resolved.

## Known limitations
- A broken script rebuilds its engine and re-runs its top-level code on every call (soft cost, MC-7895). Top-level side effects before the error repeat per call.
- An edit pass that contains a broken script returns the original text on every call, as on today's first call.
- A synchronous throw during the build (cap install, `declareAPI`) leaves the engine open until the next call, an eviction or the idle release. This is inferred to need a wasm out-of-memory, and is not tested.

## Device rows owed (Note 9, synthetic card, not run by this session)
- DV-1802-1: a card with `onInput` defined, then `error()`; send twice. Both sends are refused the same way (draft restored, no message appended), and nothing crashes.
- DV-1802-2: `listenEdit('editDisplay', ...)` then `error()`, plus an OK appending script; open a chat with 4 messages. The text is unedited on every render. Note the soft render time per pass.
- DV-1802-3: the DV-1802-1 card, then its text edited to remove the error. The next send runs `onInput`, with no restart.
- DV-1802-4: an OK control card after DV-1802-1 and DV-1802-2. Sends complete, the chat grows by 2, and no toast appears.

## Next stage
None planned. Lane A merges and removes the worktree; the device rows go to a lane A device batch.
