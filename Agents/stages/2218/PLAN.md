# #2218 plan: store the settled Utility/Hybrid turn without a post-reply await

Base: origin/main 5dd7437d7, worktree `.claude/worktrees/stall2218`, branch `claude/stall2218`. MC block 13180..13189.

## Sizing (Tier 1, critical contract: turn-persist commit order)
- Trigger: a hidden Android page with a workspace run whose single non-streamed reply arrives about 70 s after HOME. Device rows D4, dv2b, dv2c (Agents/stages/2195/DEVICE-R1.md) stall; 30 s runs (D2, D5) complete. Workspace runs never stream (`streamingPolicy`, turnScope.ts), so the Streaming setting does not discriminate; hidden time at the answer does.
- Mechanism (investigation `%TEMP%\risu-b715\stall2218\inv1-report.md`, medium confidence): in D4 the page's periodic bridge calls stop about 59 s after HOME, before the answer (the page is frozen; the fork's native reply route `fetchWithNativeEvents` exists because a frozen page still receives the reply but runs no loading tasks). After `settleTurn`, the inner `finally` of `runSendWith` (utilityConversation.svelte.ts) awaits `import('./library/libraryRead')` for a workspace run. That lazy chunk is not loaded by a run with no file read, so on a frozen page the import does not resolve until thaw. `persistSettled()` and `keepAlive.settled()` sit behind it in the outer `finally`, and `keepAlive.finish` behind that in `runSend`: the turn is not stored and the keep-alive token is not ended until foreground. D4 logcat: no `Page notice savePending` after the answer; D2/D5 show it at the answer.
- Static fact (load-bearing): that import is the only await between the reply settling and `persistSettled()` on the run's end path (U:1784's toolAudit import is not awaited). A run without a workspace skips it, which is why no-workspace runs complete hidden.
- Not covered: (A) the frozen page does not receive the native reply at all (then no page-side change helps); (B) the settled write runs at the answer but the save pass itself stalls on the frozen page (the existing hidden-reply save design, hiddenReplySaveGuard.ts). The post-fix device row discriminates both: a workspace 70 s hidden run whose turn survives a force-stop taken while still hidden confirms the mechanism.

## Gate 1
opus-reviewer r1 [EDITORIAL] (`%TEMP%\risu-b715\stall2218\g1-report.md`): E1-E4 folded above and below.

## Change (one file)
`src/ts/process/utility/utilityConversation.svelte.ts`, inner `finally` of the run: replace the awaited `(await import('./library/libraryRead')).clearLibraryReadMemo()` inside try/catch with an unawaited `void import('./library/libraryRead').then(({ clearLibraryReadMemo }) => clearLibraryReadMemo()).catch(() => { })`, same shape as the toolAudit line above it. The comment states the invariant and its consequence: nothing between the reply settling and the settled write may wait, because a frozen hidden page may run no loading task until it is shown.
- Effect on commit order: `persistSettled()` and `keepAlive.settled()` now run in the same synchronous continuation as `settleTurn`'s return, on every path (done, failed, stopped). The stored-once invariant and the outer `finally` order are unchanged.
- Accepted consequence: the memo clear may now run after the next workspace run started and memoised a zip; that drops a cache entry only (`memo` in libraryRead.ts is keyed by asset and re-read on miss). The existing comment already accepts a late store after the clear.
- Not done: preloading the chunk at run start (no remaining await needs it). Tool-loop dynamic imports mid-run (e.g. workspaceclient.ts file read) can still pause a hidden multi-round run before its end; that is a run in progress, not a settled turn left unstored, and is recorded as a leftover, not fixed here; the same leftover names automatic compaction's tokenizer wait (stimatePrompt after the summary reply).

## Required tests
- Regression reproducer, new file `src/ts/process/utility/tests/utilityHiddenRunEnd.svelte.test.ts`: workspace selected, request resolves with a non-streamed success, `../library/libraryRead` mocked with a factory that never resolves (an import that cannot load). `sendUtility` is not awaited; after flushing macrotasks, assert the saved conversation's last turn is the done assistant turn with the reply text and that `sendUtility` has resolved. Must fail on the pre-fix base (turn not stored, promise pending) and pass after.
- One test, not a reproducer plus control (a file has one hoisted factory per path; Gate 1 E1): the `libraryRead` factory waits on a deferred gate from `vi.hoisted`. Before opening the gate assert turn stored, send resolved and clear count 0; then open it, flush, and assert the clear ran once.
- Existing: `utilityWorkspaceRun.svelte.test.ts` and the utility suite stay green; `pnpm check`.
- Mutant: restore the `await` and confirm the reproducer fails.

## Device row (after the fix)
DV-2218-1 on a Note 9 (playground rules, synthetic data): workspace, mock non-streamed reply after 70 s, HOME at +4, screen on; pass = `Page notice savePending` near the answer, service gone within about 15 s, then a force-stop while the page is still hidden, and after relaunch the conversation holds the reply with Updated time equal to the answer time. Optional discriminator: the same with no workspace and Streaming off.
