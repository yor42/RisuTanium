# #1809 stage handoff: send pipeline, provider requests and ChatShell leave the eager graph

Status: PR open for review (one PR, stages A and B), not merged. Device rows owed (below).

## What changed
- Stage A (commit "Load the send pipeline and ChatShell as lazy chunks"): `src/ts/chunkLoader.ts` (memo-on-success loader with a synchronous peek, one report per failed attempt), `src/ts/process/sendChunk.ts` (send module loader), `src/lib/ChatScreens/chatShellChunk.ts` (ChatShell loader). The six eager importers of `process/index.svelte.ts` (composerActions, command, multisend, previewRunner, v3 host, flipBlocker via `activeUnits`) use `peek() ?? await load()`. The composer loads the send chunk before it takes the draft. ChatScreen mounts ChatShell after its chunk loads; a failure alerts once and shows the classic screen until the next chat open (MC-11182).
- Stage B (commit "Load request.ts and the providers as a lazy chunk"): `sendChunk.ts` gains the request loader and `requestChatDataLazy`. The six eager edges into `request.ts` (v3 `runLLMModel`, translator, scriptings.ts per MC-11183, triggers, stableDiff, suggestionRequest) load it at first use. Load failures map to each caller's existing failure result; the suggestion bar stays silent (MC-11184).
- Kept eager on purpose: `cbs.ts` (the display parser needs it synchronously), `triggers.ts` (display triggers run on every display pass; a lazy chunk would load at first chat render and fail silently), I-8 ChroMemory release/persist files, request logging and the native fetch path in `globalApi.svelte.ts`.

## Decisions
MC-11180 (C8 after #1808), MC-11181 (no prefetch), MC-11182 (ChatShell failure shows the classic screen), MC-11183 (scriptings.ts request import may change after #1808 merged), MC-11184 (suggestions silent on chunk failure): `Agents/mc/1809.md`.

## Gates
- Stage A: Gate 1 rejected round 1 (shell retry, Stop premise, command.ts load order), accepted round 2; Gate 2 (opus-reviewer) rejected on the phone arrow yield (fixed; Sonnet re-check approved).
- Stage B: Gate 1 accepted with editorial notes; Gate 2 (opus-reviewer) [EDITORIAL], no substantive defect. Its F1 (no test of the production `requestChatDataLazy` alert binding) is closed by `sendChunk.requestBinding.test.ts`, which fails under a no-op reporter; F2 (stale "leaf" wording) is reworded.
- Plan: `Agents/stages/1809/PLAN.md` (stage A rev 2 plus the stage B section).

## Tests
- Reproducers red on the pre-change base by assertion: `sendEagerGraph.test.ts` (T1), `sendChunk.laziness.svelte.test.ts` (T3), `ChatScreen.shellChunk.svelte.test.ts` (T6a), `requestChunk.laziness.svelte.test.ts` (T9), `ChatScreen.shellChunkArrow.svelte.test.ts`.
- First-send-after-boot behaviour with the chunk delayed and failed: `composerActions.firstSend.svelte.test.ts`; per-entry failure tests for command, previewRunner, ChatShell, Lua callbacks, triggers, translator, stableDiff, v3.
- Session sweeps: stage A 1283 files / 22,749 tests; stage B 1417 of 1418 files / 24,299 tests (`mcp/tests/gateBypassInventory.test.ts` timed out under load, passes alone). svelte-check 0 errors.
- Known flaky, pre-existing: `ChatBody.translatorModuleWait.svelte.test.ts` "no stubs" (1 of 5 failed on origin/main 935933c41).

## Known limitations
- A chat switch while a failing ChatShell load is in flight leaves the new chat classic until the next chat change (lossless, one alert).
- In a production build a chunk failure also fires the page-level `vite:preloadError` notice (once per page), in addition to the app alert; same as the earlier lazy chunks.
- Byte savings are not re-measured from a bundle (audit model: 374-426 KB for C7+C8, 52 KB for C15).

## Device rows owed (not run)
Note 9 through a lease, synthetic data: cold start then open a chat (ChatShell first load) and first send with streaming (one reply, message once, no alert); abort mid-stream on that first reply; first regenerate after cold start; Lua `simpleLLM` trigger before any send; LLM translation before any send; a colour-mode theme pack cold chat open compared with base (CSS order).

## Next
Lane A merges after green CI. Device rows above go to the PR's own session or lane B per the device lease rules.
