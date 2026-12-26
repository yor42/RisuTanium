# #2998 stage handoff

Date: 2026-12-26. Branch `claude/claudestream`, PR #3010 (`Closes #2998`). Reviewed commit: 6a9818a9a. After it came only one code comment (`characterSaved.ts`, asked for in Gate 2 round 2), this folder and merges of main.

- **Done:** Claude's tools run in streamed and batched replies. For every provider, a reply stream that fails ends like a refused request.
- **Decisions:** MC-16750 to MC-16753 in `Agents/mc/claudestream.md`.
- **Gates:** Gate 1 passed in round 3 (`g1-r1.md` to `g1-r3.md`). Gate 2 round 1 found two defects; round 2 found both closed (`g2-r1.md`, `g2-r2.md`). `PLAN.md` is the accepted plan. Where it speaks of the 2 s limit, `g1-r3.md` item 1 replaces it: only visible time counts.

## Architecture
- `request/claudeRounds.ts` holds the one round loop. A source (streamed or batched, both in `anthropic.ts`) opens and reads a round; the loop runs the tools, keeps the text and handles Stop and failure.
- `request/anthropicStreamRead.ts` collects the content blocks and decides whether a turn may run its tools. Without `raiseErrors` it gives the same text as before; the replay of recorded replies depends on that.
- `cancel()` on the reply stream settles after the running tool call has reported its step. #2999 and #3000 rely on this.
- `nativeReply/characterSaved.ts` names the one exception to "a record is consumed only after a commit".

## Changed files
Source: `process/request/{claudeRounds,anthropic,anthropicStreamRead}.ts`, `process/index.svelte.ts`, `process/triggers.ts`, `process/utility/utilityConversation.svelte.ts`; comments only in `nativeReply/{characterSaved,ownedStream}.ts`. Tests: see the PR.

## Tests
- Every planned reproducer was seen failing on the old code, except that C16 is a guard. Every planned mutant fails a test, except M50, which changes no behavior.
- CI: see the PR for the result on the final commit.
- `restoreSendRefusal.svelte.test.ts` failed on the development PC by its 5 s limit, also without the chat part; it passed in CI.
- Not done: a request to the real Claude service, a native backend, a device run. One real run (streamed and batched, thinking on, one tool) is recommended before a release and needs the maintainer's consent.

## Open
- #3021: with Batching on, translation, summaries and other background tasks always fail.
- #3022: without streaming, a failed follow-up can run the same tool again.
- #2999 builds the same `readStream` change. The PR that merges second merges main and keeps one copy.

## Next
#3000 (Hybrid on Claude) after #2999: add Claude to the list of routes that stream with tools. The loop needs no change for it.
