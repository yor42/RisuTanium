[REJECT]

# Gate 1, #3001 stage 3 (Google and Vertex), round 1

Plan reviewed: `plan/result.md`, sha256 50a3e3b9..., identical to `Agents/stages/3001/PLAN.md`. Source: worktree `hybgoogle` at 160e51bcb, only untracked files present.

## Summary
- One SUBSTANTIVE finding (F1): turning streaming on removes the error and the automatic retry that Google tool chats have today for an empty or blocked reply. The plan does not mention it. The fix is small.
- Both changed contracts hold up otherwise. I ran a scratch version of the planned reader over 14,160 error feeds and 13,067 ordinary feeds with no deviation.
- Four EDITORIAL items can go into the checklist without rewriting the plan.
- No open new-risk hold and no Maintainer question.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR: an empty or blocked Google reply becomes a silent "finished" reply
- **Governing contract:** the failure rule this route has today. `requestGoogle` returns `fail` with `googleEmptyResponse` and the server's JSON when the reply has no text (`google.ts:996-1002`). R1 changes when text appears; no requirement or ruling gives this error up.
- **Steps:** Hybrid chat on a Google or Vertex model, tools offered (built-in tools are on by default), Response streaming on. The service answers 200 without text, for example `promptFeedback.blockReason`, or a candidate with `finishReason: "MALFORMED_FUNCTION_CALL"` and no parts.
- **Likelihood:** occasional. Blocked prompts and empty candidates are ordinary Gemini answers; that frequency is my judgement, not a measurement.
- **Today:** the request is retried up to `requestRetrys` times (`request.ts`, `fail` without `noRetry`; default 2). If it stays empty, the turn is failed and shows "Got empty response: {...}", which holds the block reason. After a tool round the follow-up is retried too, and then an alert is shown.
- **After the plan (predicted):** one attempt. The reader emits `{"0": ""}`, reports no error, the loop finds no calls and closes, and `settleTurn` sets `done` (`utilityConversation.svelte.ts:706-717`). The user sees an empty reply with no reason, and the after-reply workspace rules run as for a good reply.
- **Lost:** the reason and the automatic retry. No saved data.
- **Affected scope:** Hybrid and Utility replies on the two new routes that offer tools. Tool-free Google chats and the streamed normal chat already behave this way. `Agents/stages/2992/SIZING.md` section 4 records that streamed replies skip the blank-reply fallback, but not this error. The OpenAI route had no such error to lose.
- **Evidence:** source as cited. Executed: both bodies through the base reader and the scratch reader give one empty emission and no error (`run2.mjs`). The loop and turn result are read, not run.
- **Closed when:** the plan states what a live run does when a reply ends without any text and without a call, and a test with a blocked body and an empty candidate shows a failed turn that names the server's reason. It also states the result for an empty round after a tool. A recorded maintainer acceptance of the silent form closes it as well.
- **Advisory, one possible fix:** at the end of the loop, with `liveRunStream` only, fail with `googleEmptyResponse` and the block or finish reason. The normal chat stays as it is. Retrying is not needed to close the finding.

### E1. EDITORIAL: the pre-fix failure of T18 is wrong
The plan says "the second call runs". On the base it does not when tool usage is remembered, which is that file's default. The first call is remembered after the cancel, then `enqueue` on the cancelled stream throws and ends the loop (executed as a model in `run2.mjs`: remembered 1, second call 0). The row is still a valid reproducer, because it asserts that `encodeToolCall` was not called. Correct the reason to "the overtaken call is remembered".

### E2. EDITORIAL: the layout of a round with thoughts but no text is not fixed
This is a common Gemini tool round. `composeGeminiDisplay` already ends such a text with a blank line. "Each followed by one blank line" would then give two, and "without a trailing blank line" would make the mark chunk shorter than the text on screen. Name the expected string and add this round to T17. The effect is cosmetic.

### E3. EDITORIAL: the release check misses the changed whole path
T8 changes what is sent with Response streaming off: thoughts now go back. Normal chat and scheduled tool runs use this path, and it works today without thoughts. The real-provider rows cover it only for "Simplified tool usage", which sends no thoughts. Add a row: streaming off, setting off, a thinking model, two rounds, on the Gemini API and on Vertex.

### E4. EDITORIAL: Q1 is answered
MC-16990 chose A. The option B columns, the B half of T26 and the "only for answer B" file row no longer apply.

## Checked and holding

**Error rule and bare JSON (executed, scratch).**
- Error feeds: `data:` line, bare on one line, bare pretty-printed; with and without a final newline; alone, after text, and beside calls; LF, CRLF and CR; whole, cut at every byte, and byte by byte. Each reported the error once, with its message, the received text kept and all parts present. The message contained braces and multi-byte characters.
- Ordinary feeds, including comments, `event:` lines, an unclosed `{` line, contentless `error` fields, `[DONE]` and a malformed line: emissions and usage equal the base reader, and no error was reported.
- A cut read cannot create a false error, because the beginning of a JSON object never parses.

**Received parts match the last emission (executed on the same ordinary feeds).** The calls and visible text rebuilt from `partsOf` equal the last emission in every feed. A read that emits nothing leaves the count alone, so nothing later than the last emission goes back.

**Base behaviour for the reproducers.** Executed: the base reader ignores the error in both forms and still holds the calls (T1, T2, T13). By reading: T7 to T12, T14, T15, T17, T19 to T24 and T26 fail for the stated reasons. T16 and T25 are guards.

**Loop order, Stop and `cancel()` (read).**
- The order is that of the OpenAI loop. The error comes before the calls, so no tool of that round runs.
- `piped.then(() => awaitSourceEnd(...))` is needed as in the model, because the source stays locked until the pipe has ended.
- Keep the `runAborted` check beside `cancelled`: in the normal chat the Stop can reach the signal first. S-T1 covers it.
- A tool cannot run twice: a stream that fails later is never sent again by `requestChatData`. Scheduled runs with tools do not stream (`scheduledRequestRest.ts`), so their retry without text cannot repeat a tool.

**Recovery and scheduled runs (read).** `replayStreamRecord` has exactly two callers in the app, `bootstrap.ts` and `scheduleIntake.ts`. Both already pass `failed` on, so MC-16880 and MC-16881 follow. The per-line feed also works for a pretty-printed bare error. Neither the blob nor its rule changes. The Node server and the Rust side have no Gemini reader.

**Normal chat (read).** The text without `liveRunStream` is pinned by the S-T3 rows. The intended differences are the error, text no longer dropped before a failure, and what is sent back.

**Other routes.** Image and audio output models switch streaming off inside `google.ts`, so listing the route loses no media.

**Mutants.** M1 to M21 are each killed by the named rows as written, with E1 corrected.

## What Google may refuse
Cannot be known without a real request:
- thought parts sent back, on the Gemini API and on Vertex v1;
- an unsigned empty text part. The streamed path already sends one today when a call has no text;
- an array under `data` in the answer. The app already sends that form for remembered calls;
- an `id` echoed on Vertex v1. The plan sends one only if it was received, which is the safest choice.

Replacing the plain-string answers with objects removes a likely refusal, since the field is documented as an object. The two cited issues show the `data:` error form with stubbed bodies only; I read both again. One of them states that a bare error does throw in that library. The DOCS statements taken over from the sizing were not reopened.

## Missing from the tests list
1. F1: blocked body and empty candidate in a live run (required for closure).
2. E2: a round with thoughts and a call but no text, in T17.
3. Optional: a read that commits a call and then a malformed line, with no emission. The call must neither run nor go back. No listed mutant removes the count in `partsOf`.

## Non-blocking improvements
- An error over several `data:` lines, or `data: {` followed by lines without the prefix, ends the reply as finished, and text in the same read is lost, as today (executed). I found no report of either form. The plan lists the first; the second fits in the same line.

## Simpler path
None found that removes a failure class at lower cost. Handing the parts over by reference is simpler than extending the emitted keys. The repeated loop shell is a real structural cost, but sharing it now would edit the OpenAI route, which R6 leaves alone. Stage 4 is the right place.

## Evidence and artifacts
- No vitest run, no provider request, no repository or git write. Public issues js-genai #2087 and vercel/ai #24318 were read through `gh api`.
- Commands: `node run.mjs` (error feeds: 14,160 runs, 0 failures; ordinary feeds: 13,067 runs, 0 failures) and `node run2.mjs`, Node 26.13.0. The base reader was bundled from the worktree with `uuid` and `extractJSON` stubbed. `proto.ts` is my reading of the plan, not the implementation.
- Scratch, all in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/hybgoogle/g1r1/`: `proto.ts`, `run.mjs`, `run2.mjs`, `base.mjs`, `proto.mjs`, `result.md`.
