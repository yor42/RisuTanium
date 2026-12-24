[ACCEPT]

## Summary
Test-only delta 180f9d5dd..85b3d9cd8 (one file, +14 lines) is sound. No blockers.

## Evidence
1. Diagnosis (source read + diff, reasoning): bootstrap.ts Node branch calls `loadNodeRunnerGate(async () => (await import('./storage/nodeStorage')).nodeCaps())` after forageStorage.Init and before runStore2Boot, guarded by !isRunnerPage(). Branch diff vs origin/main in nodeStorage.ts only adds the scheduleRunner field to NodeCaps/NO_CAPS/readNodeCaps (no new request path). Real nodeCaps authenticates (/api/test_auth) when forageStorage is mocked, matching the CI annotation `['/api/test_auth']`. Same-origin page server only. The delta changes no production file.
2. Other tests: every test in the file goes through arm(), which sets isNodeServer=true, so the stub applies to all, and the real nodeCaps never ran meaningfully there. All other fetchCalls() uses filter on '/hub/info/' (lines 443-617), so they are unaffected by a stubbed caps read. Only T-C10 asserts the whole list is empty. The stub replaces only nodeCaps (importOriginal spread keeps other exports). It cannot hide an upstream (hub/RisuAI) request: fetch is still the recorded mock, and the caps read only ever targets the page's own server. Stub returns ok:true, scheduleRunner:false, so the gate resolves to no paired runner, the same shape as the real no-runner answer.
3. toHaveBeenCalledTimes(1): mockClear precedes loadData; the mock is hoisted, and freshLoadData re-imports bootstrap but the shared vi.fn is cleared right before. The boot has one call site, guarded by !isRunnerPage(), and runs once per loadData. Deterministic (sequential awaits, no timers). Passed in execution.
4. Comment: states an invariant/consequence (one own-server caps read; stub; what the zero-request assertion covers). No history, no line numbers. File is CRLF-consistent (621 CRLF / 621 LF in the working file). The git diff is clean under --ignore-cr-at-eol with only the intended lines.
5. Execution: `node node_modules/vitest/vitest.mjs run` on bootstrap.upstreamAgreement, bootstrap.runnerGate, bootstrap.liveGate: Test Files 3 passed (3), Tests 20 passed (20). No file created in the worktree.
   Old-version failure: not re-run by design (brief forbids scratch files in the tree); by reasoning, without the stub the gate read issues /api/test_auth, which makes the T-C10 toEqual([]) fail exactly as the CI annotation reads.

## Findings
None. (Nit, non-blocking: the stub's fixture is a hand-typed NodeCaps shape; if NodeCaps gains a field the typed vi.fn will not force an update, though the type check on the mock return would likely catch it via `typeof importOriginal`.)

## Limitations
Did not run pnpm check or the full suite (PR CI). The old-file failure is reasoned, not executed.
