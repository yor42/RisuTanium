# #3000 and #3024 stage handoff

Date: 2026-12-26. Branch `claude/hybclaude`, PR #3036 (`Closes #3000, closes #3024`). Commit reviewed at Gate 2: 19eab8022 (main eaa17b2c5 merged in).

- **Done:** Utility and Hybrid replies on Claude's own service stream while they run tools. A Stop after a tool round began keeps the text and, with "Remember tool usage" on, the finished calls: Claude, OpenAI chat, Responses API and Google, streaming on and off.
- **Decisions:** MC-16920 to MC-16922 in `Agents/mc/hybclaude.md`.
- **Gates:** Gate 1 round 1 `[EDITORIAL]` (`GATE1.md`); Gate 2 round 1 `[EDITORIAL]` (`GATE2.md`). The follow-up commit has its wording corrections and two more tests, with no change to running code.

## Architecture
- `utility/turnScope.ts`, `STREAMS_WITH_TOOLS`: the provider and format pairs whose main Utility or Hybrid send streams with tools. The Custom API, own endpoints, Bedrock and the legacy format stay out.
- `liveRunStream`: each chunk extends the text before it, and a tool round is marked with `TOOL_ROUND_KEY`. The one exception is a Claude overload: the unfinished part leaves at once and is written again, without the notice.
- `keptRounds` on the request argument holds the text and marks of the rounds so far. `keepRound` in `request/toolLoop.ts` writes it; `requestChatDataMain` empties it per attempt and turns a Stop into `stoppedResult`, a failure with `keptText`. Only an aborted signal does that.
- The streamed OpenAI, Google and Responses loops send a chunk after each remembered call, before the next call starts.
- A call the Stop overtook is not remembered.
- Normal chat (`stoppedWithText` in `process/index.svelte.ts`): a stopped failure with kept text takes the path of a stopped stream. If the output scripts are abandoned before anything was stored, the raw text is stored.
- Hybrid: `settleTurn` stores the kept text in the stopped turn.

## Changed files
Source: `process/index.svelte.ts`, `process/request/{request,toolLoop,claudeRounds,anthropic,google}.ts`, `process/request/openAI/{requests,responses}.ts`, `process/utility/{turnScope.ts,utilityConversation.svelte.ts}`, `src/lang` (three help texts, 8 locales). Tests: see the PR.

## Tests
- The reproducers failed on the old source; Gate 2 repeated that with 8 changed test files (87 failed).
- Every planned mutant fails a test. Four more mutants from Gate 2 survived at first; the two added tests cover them.
- CI: see the PR for the result on the final commit.
- Not done: a request to a real provider, a native backend, a device.

## Open
The known limits are listed in the PR text. No new issue was filed.
