Stage 4 (DeepSeek, OpenRouter, Custom) is done: see [stage4/HANDOFF.md](stage4/HANDOFF.md). The text below is the stage 3 handoff.

# #3001 stage 3 handoff: Google and Vertex, 2026-12-27

## State
- PR #3066, branch `claude/hybgoogle`, `Refs #3001`. The issue stays open for stage 4.
- Gate 1: round 1 `[REJECT]` (`GATE1-R1.md`, an empty Google reply would have ended silently), round 2 `[EDITORIAL]` (`GATE1.md`). Gate 2: `[EDITORIAL]` on 11e38bd6b (`GATE2.md`). The fixes after it are one comment, one test title and two tests; running code did not change.
- `CHECKLIST.md` wins over `PLAN.md`.

## Decisions
- MC-16990: early speech also starts in Google and Vertex chats that offer tools.
- MC-16991: text, a tool, then Google's normal end without another word counts as finished. A reply without any text fails.
- MC-16992: a reply that Google cuts off in its text stays finished.
- MC-16993 to MC-16999 are unused.

## Architecture
- `geminiStreamTransform.ts`: `onServerError` reports an error object, as a `data:` line or as bare JSON, after the text was delivered; the stream then ends. `received` collects the parts behind each emission and why the reply ended. Neither enters the emitted chunk, so the plugin hook and recorded replies are unchanged.
- `google.ts`: `sentParts` (parts as received) and `callAnswer` (one answer per call, id only if one came) serve both paths. `wrapToolStream` has the shape of the OpenAI loop: `run`, `fail`, `cancel`.
- With `liveRunStream` only: the round mark, the live text layout, the message of a refused follow-up, and the empty-reply rule.
- `streamReplay.ts`: a recorded Gemini reply answers `failed`, so MC-16880 and MC-16881 apply.
- `turnScope.ts`: Google and Vertex are in `STREAMS_WITH_TOOLS`.

## Tests
- The reproducers failed on the old source; Gate 2 repeated that (73 failed). Every planned mutant fails a test.
- Gate 2 compared the normal chat's chunks of old and new source in 40 cases: identical.
- CI: see the PR for the result on the final commit. It was red twice in the backup restore test RB2, whose wait was too short; the wait is longer now (GATE2.md, follow-up).

## Not proven: rows for the release check with a real provider (needs the maintainer's consent and key)
1. Gemini API, a 3.x Flash model with thinking, streamed, two tool rounds: the follow-ups are accepted.
2. The same on Vertex: do ids arrive, and are they accepted back?
3. Two parallel calls in one round; one tool with two results; a round with thoughts and no text.
4. Gemini 2.5 Flash: rows 1 and 3.
5. "Simplified tool usage" in the normal chat, Response streaming on and off.
6. Response streaming off, "Simplified tool usage" off, a thinking model, two rounds, Gemini API and Vertex: thoughts now go back here too.
7. Hybrid with early speech: do thoughts come before the text in each round?

No device run was made. A Note 9 row with a fake server would cover: foreground, hidden during a tool round, Stop, and a normal-chat reply that breaks off and is recovered. The two error shapes come from public issues and SDK source only.

## Instructions for stage 4 (DeepSeek, OpenRouter, Custom, and the DeepSeek check from #2936)
1. Read the issue with its comments, `Agents/stages/2992/SIZING.md` (rows of these routes, stage S4) and this file. Size again first: the old estimates left out Stop, the error ending and recovery.
2. These routes use `openAI/requests.ts` and `chatStreamTransform.ts`, whose loop already has Stop, the server error, the round mark and the live layout. Missing: returning `reasoning_details` and per-call extras such as `extra_content` unchanged, each on its own message or call.
3. Hand such data to the loop outside the emitted chunk, as `received` does here.
4. `reportsServerAnswers` limits the message of a refused follow-up to OpenAI's own host. Decide it for each new route.
5. Decide what to do for servers that send no usage in streams (`streamUsageHosts.ts`): the token cap would read too low.
6. Check what a reply without any text does on each route today before streaming is switched on. That was the gap Gate 1 found here.
7. Adding a route to `STREAMS_WITH_TOOLS` also starts early speech if `typedThoughts.ts` lists it. DeepSeek, OpenRouter and Custom are not listed. DeepSeek needs captured real replies first, with the maintainer's consent.
8. Update the three help texts that name the routes: `builtinToolsHelp`, `helpStreaming`, `levelStreamingHelp`, in 8 locales.
9. The loops in `google.ts` and `openAI/requests.ts` repeat about 40 lines (`fail`, `cancel`, the refused body). Stage 4 edits the second file anyway and can share them.

## Leftovers
None filed. The known limits are in the PR text.
