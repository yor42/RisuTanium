[EDITORIAL]

## Summary
Gate 1, round 1, #2999. Plan r2 (sha256 8c16861b..., checked), source at 4b7868e7c (clean except the untracked `Agents/mc/hybstream.md`). Judged with `laneA/REVIEW-RULE.md`, which overrides gates.md and the review-change skill where they differ.

- No finding blocks. The loop design (A2 to A9) held in 28,800 random runs of a prototype: no hang, no unhandled rejection, no late or double tool run, no lost text.
- Four EDITORIAL findings. The orchestrator can carry them as checklist items; the plan does not need a new round. **E1 must be settled before the translator starts.**
- Four rare, recoverable cases are listed under Non-blocking, one line each.
- Limits: Node 26 only. No vitest, build, browser, phone or provider request was run. The prototype copies the plan's rules, not the app's code.

## Findings

### E1 EDITORIAL (known-limitation class; fix the English text before translation): two help texts are false when Response streaming is off
- **Steps:** use an OpenAI model with Response streaming off, then read the help of "Use built-in tools in chat" or of folder access.
- **Likelihood:** normal use. `database.svelte.ts` gives `useStreaming` no default, so I expect it to be off until the user turns it on (from source, not run).
- **Lost:** nothing stored. The text promises replies that appear while they are written, and they do not.
- **Evidence:** `requestChatDataByFormat` sets `useStreaming = db.useStreaming && arg.useStreaming`. B4's `utility.builtinToolsHelp` and `folders.helpStreaming` name only "Simplified tool usage". Today's texts are true in every setting. `levelStreamingHelp` already names response streaming and is correct.
- **Why not blocking:** the behavior is right and understood; only the wording is short of a condition. The issue's own acceptance row names `levelStreamingHelp`.
- **Closed when:** both texts also say that Response streaming must be on, for example "... except with OpenAI models used directly when Response streaming is on and "Simplified tool usage" is off."

### E2 EDITORIAL: T5 does not fail on the base for the stated reason
- **User path:** none, this is a test record.
- The plan says "no step in the stored turn". On the base, `gpt4o` with tools is not streamed. After a Stop, `callOnClient` returns at once, `callMCPTool` reports the `stopped` step, and `requestHTTPOpenAI` ends as aborted. All of that happens before `requestWithPreset` returns, so `persistSettled` stores the step (source, not run).
- T5 fails on the base only because the reply has no streamed text, or because the fake network answers with a stream. The step defect itself is reproduced by T6a and T8, so coverage is complete.
- **Closed when:** T5's expected failure is "the stored turn has no text (not streamed)", and T6a and T8 are named as the reproducers of the missing step.

### E3 EDITORIAL: M8 is not killed by T26 or T18
- **Steps to the defect M8 stands for:** a reply fails before anything has started to read the stream.
- **Likelihood:** rare; it needs the text and the error in the first moment of the first round. **Lost:** the last piece of text.
- **Probe `loss2.mjs`:** raising at once loses nothing in round 2, whatever the reader's delay. It loses the text only in round 1, when the whole body is already in memory and the reader attaches some microtasks later. T18 is a round 2 case. T26 needs at least one earlier round, because the round limit is at least 1.
- The plan's fallback contradicts itself: if T26 passes on the base, M8 is the same behavior as the base and survives T26 too.
- **Closed when:** T26 is a guard, and M8 names a test that fails with it, such as T17 with text and error in one in-memory body, or a loop test that attaches the reader late.

### E4 EDITORIAL: three invariants say more than the design does
Test and plan wording only; no user loss.
- **I9 and S16** say no line shows while a question is open. B5's first row shows "Waiting for a reply..." when there is no text yet, also during a question, as today. A model that calls a tool without writing first makes this normal use. The table is the intended behavior; correct I9 and S16, or T35 and T40 will contradict each other.
- **I3** says every chunk extends the one before. A reply with thoughts does not: the reader rewrites the `<Thoughts>` block while it grows. Limit I3 to replies without thoughts, as early speech does.
- **I4** says `cancel()` never rejects. That holds for the loop's own promise. `reader.cancel()` on a stream that has already failed rejects without calling it (probe `loss.mjs`). See N1 below.

## Contract check

| Contract | Result | Basis |
|---|---|---|
| (a) A turn is stored once, with its steps | Holds. `persistSettled` stays the only write. The wait sits inside `readStream`, before the turn is settled | source |
| A stopped step missing from the stored turn | Closed for calls that report within 1 s. `cancel()` settled after the step in every run | source, prototype |
| A run held for ever, or its keep-alive never released | Not found. The 1 s limit bounds the wait; `keepAlive.settled()` and `finish()` stay in their `finally` blocks | source |
| (b) An owned record keeps its end and order | Holds. `cancel()` only sets the flag. Today the first `enqueue` after a cancel throws and ends the loop at the same place | source |
| An owned request is cancelled | Not found. `requestChatData` offers the grant only when no tool is offered, and Hybrid passes no grant | source |

**1. The loop.**
- `fail()` waits on `pull()`. `wrapStream` has no read-ahead, `readLatest` reads eagerly and `readStream` reads continuously, so all three empty the queue.
- A reader that stops without a cancel leaves one waiting promise and nothing else. Nothing awaits it.
- `globalApi.svelte.ts` already uses the same wait for native streams.
- Changes to the normal chat are the ones the plan names.

**2. The reader.** Without the callback nothing changes. The error shapes cannot match a normal OpenAI chunk; `null`, `''`, `{}` and an empty `message` beside `choices` are read as today. `terminate()` inside `flush` is harmless (probe).

**3. The route list.** No other service gets onto it.
- The Response API copies of OpenAI models keep the OpenAI provider but have another format, so rule 4 refuses them, and `utilityRefusal` refuses that format before.
- Unknown and custom ids get the "as is" provider. A pin and the Custom endpoint set another URL and are refused.
- `isOfficialOpenAIURL` compares the exact host name.
- `requestPlugin` builds its own argument object, so the option does not reach a plugin provider.

**4. The tool line.** It cannot stay after the end: it needs a streaming turn and a live activity, and both end with the run. Several calls run one after another, a sub-task counts at the root, and the owner check covers New and another conversation. The mark is sound: only Hybrid gets it, and `Object.keys` always lists `'0'` before a name such as `__tool_round`, so `readStream` still takes the text first.

**5. Early speech.** A8 is needed and correct. The base joins give `A\n\nB\n\n` after `A\n\n\n\nB`, which rewrites shown text; A8's do not (probe `frozen.mjs`). I found no further help text that becomes false.

**7. Phone row N1.** The patched build is an honest substitute for the page, the route list, the request and the native events. The record should add that it uses plain HTTP instead of TLS, so connection behavior toward the real host is not shown.

**8. Scope.** A7, A8 and the two extra help texts go beyond the issue text, but each follows from a ruling (MC-16766, MC-16464) or from the change itself. Nothing to remove.

## Test check
- **Reproducers read against the source:** T8, T11, T12, T14, T16, T17, T20, T22, T31 and T36 fail on the base as described, by reading. For blank (not empty) arguments T11's reason differs slightly: today such a call is answered as failed, not left unanswered. T5 and T26: see E2 and E3.
- **Mutants:** by reading, each of the others I traced (M6, M7, M9 to M13, M19, M22 to M25, M30) fails its named test. M8 does not (E3). None was run.
- **Without a test:** N1 to N4 below. They are rare, so this does not block.
- **More than needed:** T39 mostly repeats T35 and T38. T41 on all four surfaces could be one surface plus `replyLineOf`.

## Simpler path
None found that removes a class of failure. A separate Hybrid loop would double every later fix. For the tool line, a flag set by the tool hook and cleared by new text needs no chunk key, but the hook can fire before the last text of the round is read, and the line would then vanish while the app waits for the model. The mark is the smaller risk.

## Maintainer questions
None.

## Non-blocking
Rare and recoverable, one line each for the PR body if not simply avoided while coding:
- **N1.** Stop in the instant between the answer's start and the first read: if the stream has already failed, `reader.cancel()` rejects and the reply is stored as failed instead of stopped (`stopcancel.mjs`). Keeping today's `.catch(() => {})` on the stored promise avoids it.
- **N2.** OpenAI refuses a follow-up while the phone is locked: if A6 reads the refused body with `textifyReadableStream` (`Response.text()`), the retry may wait until the app is shown, because such reads depend on tasks a frozen page does not run (comment in `globalApi.svelte.ts`; not tested). Reading it with a reader loop avoids it.
- **N3.** An Android normal chat without tools in which the model still sends only calls without a name: filter the calls before `retireOwnedStream`, not just before `beginToolRound`, or the record of the final reply is removed early.
- **N4.** Stop on a hidden page while a call cannot stop: the 1 s timer may run late, so the turn is stored when the page is shown again (inferred).

**Artifacts** (all in `g1r1/`): `loss.mjs`, `loss2.mjs`, `loop.mjs`, `loop2.mjs`, `stopcancel.mjs`, `frozen.mjs`, `abortRace.gen.mjs` (types stripped from the repository's `abortRace.ts`). `loop.mjs` first reported "late step" cases; they came from a double count in my fake tool. `loop2.mjs` was the diagnosis and still has that error.
