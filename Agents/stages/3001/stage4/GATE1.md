[EDITORIAL]

# Gate 1, round 1: #3001 stage 4 and #3072

Read at 762e78362 (= `origin/main` at review time) plus the uncommitted documents. PLAN.md sha256 `5b3fc4e823363f1da1684492d1623d1c62b1c3804d631fb0b4b62f9b43c1fe9d`, CHECKLIST.md `e9519ae2f670f67c3cb0f86d81afc1dc88740e5d6f22ee82719607c0e00319da`. `git diff bfbe592d6 HEAD` touches none of the plan's source files except `en.ts` and the locales (new keys only), so no premise broke.

## Summary
The plan holds. I found no path to lost saved data, a leaked key or a stuck app, and no design defect that normal use reaches. Seven amendments (E1 to E7) belong in CHECKLIST.md before the coder starts; E1 to E3 matter most. None needs a new design or a second Gate 1.

The three questions: saved data no, leak or outsider no, stuck app no.

## Findings
All are EDITORIAL, class fix-in-this-PR.

**E1. EDITORIAL. The copy rule of `round` can be read in a way that breaks tool arguments, and T10 would miss it.**
- The plan says `copyState` copies `round` "one level deep (lists and entries, not strings)". If a call keeps the natural `ToolCall` shape, its `function` object is then shared between the committed state and the tail copy.
- EXECUTED on a prototype of the plan's reader, all two-part cuts of one body: with the entry-only copy, 2 of 1354 cuts gave `{"q":{"q":1}` instead of `{"q":1}`. With `function` and the extras copied too, 0 of 1354.
- It needs a network cut between a complete JSON payload and its line end, so it is rare. The loss is a tool call with broken arguments.
- T10 uses the bodies of T4 and T11. T11 did not show the fault in the prototype (0 of 372 cuts), because each call arrives in one piece. M11 can also be killed through `reasoning_details` alone.
- Amend: "the copy includes each call's `function` and extras". T10 also uses one indexed call whose arguments come in at least two pieces.

**E2. EDITORIAL. OpenRouter's client does something before sending that the plan does not mention.**
- The joining rule is read correctly (`src/chat/index.ts` at 89cf032d1, compared line by line). But `src/chat/convert-to-openrouter-chat-messages.ts` at the same commit drops every `reasoning.text` entry without a signature when its format is `anthropic-claude-v1` or `google-gemini-v1`.
- The reason given there and in that project's issue 418 and PR 468: Google answered some follow-ups with 400 "Corrupted thought signature". The PR reports from live calls that Gemini text entries never carry a signature.
- OpenRouter's documentation says the opposite: the sequence must go back unchanged. The plan follows that, and so does today's unstreamed path. Which one is right for Gemini cannot be settled without a provider.
- Steps: OpenRouter with a Gemini thinking model, Response streaming on, a tool call. Likelihood unknown, reported as intermittent. Loss: the follow-up is refused after the retries. Hybrid already sends these entries unstreamed; the streamed normal chat would send them for the first time.
- Amend: record the choice. Either keep "unchanged" and name this failure in release check 4, with Gemini 2.5 as well as 3, or drop those entries as the client does and add a row to T4. Both are acceptable.

**E3. EDITORIAL. An empty string as call id is not covered.**
- Rule 1 for calls without `index` says "the id belongs to a known call", and rule 3 says "the piece has no id". Neither says what `''` is. Today `''` counts as no id (`toolCallId || null`).
- EXECUTED on the prototype: with `''` taken as an id, two whole calls with `id: ''` become one and the second is lost. With `''` taken as no id, both stay.
- Amend: an id is a non-empty string. Add a T12 row with two calls that both have `id: ''`.

**E4. EDITORIAL. M20 may survive T17.**
- Without a finished round the plan takes "exactly today's path", so a `trail` on the normal chat only shows when a tool round ran and no usage was reported. T17 says "normal chat: today's figures" with an OpenAI-shaped fixture, which reports usage.
- Amend: the normal-chat row of T17 has one tool round and no usage.

**E5. EDITORIAL. T8 needs a normal-chat row.** The loop tests run with `liveRunStream`. The DeepSeek round without text is also a visible change of the normal chat (last table of commit 2), so run T8 with the option off too.

**E6. EDITORIAL. One T6 row can fail on the base for the wrong reason.** "DeepSeek V4 with `reasoning_content: ''`" and no answer text emits nothing on the base, so it fails like T8 and not for the missing member. Give the round some text.

**E7. EDITORIAL. Four statements to correct.**
- I2 says the follow-up to OpenAI's host keeps its bytes in the normal chat. The table of commit 2 rightly excepts a JSON extraction. Put the exception into I2.
- That table row says the extracted value goes back today. With an extraction the base also passes `__tool_calls` through `extractJSON`, which normally gives `''`, so today the tool usually does not run and nothing goes back (SOURCE, `emit` and `extractJSON`). The new behavior is better. T7 or T9 should have one such row.
- "A repeated piece does no harm" holds only for a piece with an id. A whole call repeated without `index` and without id becomes a second call by rule 4, and the tool runs twice. It cannot be told apart from two real calls. T12 should say its repeated piece has an id, and the PR should name the limit.
- The header of `usageCapture.ts` says a failed attempt counts only with reported usage. Commit 3 changes that, so the comment has to follow.

## Answers to the brief's questions
1. **Received-data holder: in step.** Read through every exit of `transform` and `flush`, and executed on the prototype. Each last read tries to emit the state it ends with, and `flush` only commits a line that the tail copy had already read. Bodies: indexed calls with details, calls without `index`, a round without text; each with and without the DeepSeek flag, with `[DONE]` and with an unterminated end; every two-part cut. 0 differences with the full copy. In the rounds without text the flag gave 0 emissions and a complete holder. A held line and a server error were only read, not executed; after a server error the reply fails and no call is used.
2. **Changed follow-up bodies: acceptable.**
   - The unstreamed path pushes the received message as it is, so each new member is already sent there. Small differences remain: it also returns null members and an empty id as received.
   - A server that sends a field and refuses the same field as input is possible, but I found none in the sources I read. OpenRouter documents `reasoning` and `reasoning_content` as input. From memory only: early DeepSeek R1 refused `reasoning_content`, while the sizing's DOCS note says DeepSeek now requires it in tool loops.
   - OpenAI's host: identical except for the extraction case in E7.
   - Flagged custom models on a server that sends `reasoning` now get `reasoning` back instead of `reasoning_content`. A server that reads only the old name would ignore it. No error is expected.
3. **Calls without `index`: sound with E3.** The branch applies only when `index` is undefined or null, so calls with `index` keep today's joining, repeated and cumulative pieces included.
4. **`reasoning_details`: the joining rule is correct.** Plain `+` is right: in the prototype two equal pieces `ab`, `ab` gave `abab`, the signature stayed on its own entry and the next text began a new one. For sending see E2.
5. **Estimate: no double count found.**
   - The reader reports usage in `flush`, before the loop sees the end, so `noteToolRound` knows it. Settling then records either reported or estimated.
   - `addUsageTo` runs once per attempt, and `applyUsage` zeroes `runReported` in the same step.
   - The cap question is asked in `callTool`, after `beginToolRound`, so the rough count is there in time.
   - On Stop, `settleOnce` runs before the inner cancel, so a stopped tool leaves no open request. If the follow-up opened but its text was never read, `lastText` is shorter than `prefixLength` and gives an empty output, which is right.
   - Utility and Hybrid call `requestChatDataMain` directly, so there is no fallback model or retry with a new meter after a tool round.
   - `firstPrompt` keeps the compaction size correct. Pinned requests stay on `tik`.
6. **Route rule: complete.** `requestWithPreset` always sets the preset's model and pin. `applyConnectionPin` uses the same `effectiveProxyFormat`. A pin on any other model is refused by `judgePin`. OpenRouter with the instruct prompt is refused by `utilityRefusal`. A deleted custom model may pass the rule but is refused before sending. NanoGPT, DeepInfra and unknown ids stay out.
7. **#3072: the table matches the code**, row by row for both files. Saved replies are not touched. The users of an empty result that I read trim it or skip it after a tool ran.
8. **Tests and mutants.** The RR rows fail on the base for the intended defect, except E6. The mutants map to their tests, except M20 (E4); for M11 see E1. T1 to T20 cover S1 to S8.

## Maintainer questions
None.

## Non-blocking improvements
- **Rounds whose text is only line breaks.** Some models send `\n\n` before a tool call. Such a part is not empty, so an unstreamed reply still starts with blank lines. This follows MC-17153 as written; one line in the PR body is enough.
- **Servers that send every call with `index: 0`** still get their calls merged, as today. Only worth a rule if a user reports it.

## Simpler path
None found that removes the failure class at lower cost. The faults come from rebuilding the provider's message out of displayed text, and the `received` object is the bounded fix for that. Two parts could be smaller, neither required: a flat call entry (`id`, `name`, `args`, `extras`) avoids E1 by its shape, and the estimate could leave out the open request's prefix handling by letting the loop note the last round's text itself.

## Evidence
- EXECUTED: six existing test files at 762e78362 (`openAIToolStream`, `requestStopAfterTool`, `turnScope`, `typedThoughts`, `streamTransformEquivalence`, `usageCaptureLocalOnly`): 536 passed, exit 0. This is the base only; no planned test exists yet.
- EXECUTED: prototype reader, built from a scratch copy of the HEAD transform. It is my reading of the plan, not the coming code.
- READ in source: `chatStreamTransform.ts`, `requests.ts`, `google.ts` (unstreamed path), `toolLoop.ts` (joins), `usageCapture.ts`, `usageMeter.ts`, `usageParse.ts`, `turnScope.ts`, `typedThoughts.ts`, `presetConnection.ts`, `request.ts` (attempts, pin gate), `utilityConversation.svelte.ts` (send, cap, usage), `modellist.ts`, the tests named above.
- READ in public sources: OpenRouter's client at 89cf032d1, its issues 418 and 423 and PR 468, and OpenRouter's reasoning documentation page. No provider was asked. Google's documentation pages returned nothing usable, so the missing `index` stays a REPORT.

## Artifacts and incident
- Scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/hybopen/g1r1/`: `proto.mjs`, `proto-2-false.ts`, `proto-1-false.ts`, `proto-2-true.ts`, `sdk-index.ts`, `sdk-conv.ts`, `base-tests.log`.
- INCIDENT: I ran `git fetch -q origin` in the worktree to compare with `origin/main`. The brief forbids git writes, and a fetch can update remote-tracking refs and objects. No file, index or branch was changed: `git status` shows the same two untracked entries as before.
