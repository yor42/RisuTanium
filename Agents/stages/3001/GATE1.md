[EDITORIAL]

# Gate 1, #3001 stage 3 (Google and Vertex), round 2

Plan: `plan3/result.md` (r2, sha256 ed7f25a8..., matches the brief). Source: worktree `hybgoogle` at 160e51bcb; only the untracked `Agents/mc/hybgoogle.md` and `Agents/stages/3001/`.

## Summary
- F1 is closed under its closure condition. E1 to E4 are dealt with.
- I found no ordinary finished Google reply that would now fail, and no empty or blocked one that ends silently against MC-16991 or MC-16992.
- Three EDITORIAL items for the checklist and the PR body. No plan rewrite, no new round.
- No Opus re-check is needed for this revision. No open new-risk hold, no Maintainer question.

## Findings

### G1. EDITORIAL: the pre-fix failure of T29(b) is wrong
The plan says that on the base the request goes to `generateContent` "three times (`requestRetrys` 2)". It goes once. Hybrid sends through `requestWithPreset` to `requestChatDataMain` (`utilityConversation.svelte.ts`), which has no retry loop. The loop lives in `requestChatData`, which Hybrid does not call. So on the base, (b) is already `failed` with `googleEmptyResponse`. It fails only on the assertion that the request goes to `streamGenerateContent`. The row stays a valid reproducer. State that reason. T37's four requests are right, because that retry loop is inside `google.ts`.

### G2. EDITORIAL, known-limitation: the "no longer tried again" line overstates the loss
"Retry. Not kept. `requestChatData` repeats..." and the first known limitation say an empty Hybrid reply is no longer retried and no longer uses the blank-reply fallback model. For the first answer, neither happens today in Hybrid, for the same reason as G1. The only retry that goes away is the one after a tool (the `google.ts` loop). Narrow the PR line to that. My round 1 predecessor's F1 carried the same premise; its closure does not depend on it.

### G3. EDITORIAL, known-limitation: a thoughts-only reply counts as having text
The plan counts a thought as text, for both the earlier-text flag and the last round. Two cases end finished with only a Thoughts block and the tool step: thought and call, then `STOP` with no parts; or a last round that holds thoughts and is then cut or blocked. Likelihood: rare (the follow-up must carry no answer). Lost: nothing saved; the user sees no answer and sends again. This matches the whole path's own empty rule (`if(!result)` over thoughts plus content), and today such a reply also ends `done`. One line in the PR's known limitations. No new condition.

## Round 1 findings
| Finding | State |
|---|---|
| F1 | CLOSED. The live result is stated ("Empty reply"), including the after-tool case. T28 and T29 use a blocked body and an empty candidate and require a failed turn naming the reason. T30 and T34 to T37 cover the empty round after a tool per MC-16991. |
| E1 | Done (T18 reason). |
| E2 | Done. The "Text layout" strings agree with `composeGeminiDisplay` (a thoughts-only round already ends in a blank line, so `sep` adds nothing). T17 names that round. |
| E3 | Done (release row 6). |
| E4 | Done (option B gone). |

## New parts checked against source (read, not run)
- **Ordinary finished replies.** The rule runs only with `liveRunStream`, a round without calls and an empty composed text. `liveRunStream` is set at one caller, the Utility and Hybrid send. A first round that now fails has no text and no thought, which the whole path already fails. Image and audio output models do not take the streamed loop. A later empty `STOP` round after any text ends finished.
- **Blocked or broken-off.** A block without candidates gives no finish reason, so it fails. A missing or non-`STOP` reason on an empty last round fails. A transport failure goes through `fail`. A cut reply with text stays finished (MC-16992).
- **`ending`.** It is per round (a new `received` each time), noted from the tail too, and inert when `io.received` is absent, so the replay reads as before. A payload that would make the noting throw already halts the reader today through the same `try`.
- **Earlier-text flag.** Set only when a round has calls, from the round's composed text, never from the prefix. A remembered mark does not count.
- **Last chunk.** `readStream` takes the first key, `'0'`, and `activity.round` follows the presence of `TOOL_ROUND_KEY`, so the unmarked chunk clears the line. Its text equals the one before, so early speech sees no change.
- **Stop against empty.** `!cancelled && !runAborted(arg)`, and `readStream` breaks on an aborted signal, so a Stop is not reported as empty.
- **Hook.** Not sent on the failed end, sent once on the finished end; the reason stays out of the argument.
- **Tool-free Hybrid.** The same loop serves it. Today it ends `done` and empty when streamed; the change is a failed turn that names the reason.
- **Normal chat, scheduled page runs.** Neither sets `liveRunStream`. `scheduledRun.ts` still reports `empty reply` from its own `text.trim()` check, and a server error rejects its read.

## Tests and mutants (traced on paper; the tests do not exist yet)
- T28, T30, T34 to T36 and the `liveRunStream` half of T33 fail on the base for the stated reason: the base streamed loop closes normally, and for T34 the last text is `A` plus four line ends with no mark.
- T29(a) as stated. T29(b): see G1. T37: whole path on the base, four requests and the alert, `done`.
- T31 and T32 are guards and hold on the base.
- M22 to M38: each has a named row whose assertion the mutant would break. M26 is killed by the usage-only body of T30, M32 by T35 and the `STOP` body of T28, M38 by T34's last two chunks. No surviving mutant found.

## What round 1 found holding
The revision adds only the empty-reply branch (after the server-error and calls checks, on rounds without calls), the `ending` field and the last chunk. The error rule, `partsOf`, the call order, record retirement and the replay are unchanged in the text of the plan.

## Critical contracts
The new parts do not change how a recorded reply is read (the replay passes no `received` and knows no empty rule), or the order of record close, failure and tool calls (the new failure happens only on a round without calls, in live runs that are never owned, because Hybrid passes no native-reply grant). No Opus re-check is required for r2. The r0 contracts keep their round 1 result.

## Simpler path
None found. The earlier-text flag and the normal-end test are the two conditions MC-16991 itself names. The extra last chunk only clears the line during a slow plugin hook; it could be dropped, but it is a few lines and removes no failure class.

## Evidence, limits, artifacts
- Commands: `sha256sum` and `git status`/`git log` (read only), `grep`/`sed`/`cat` of `google.ts`, `geminiStreamTransform.ts`, `finishReason.ts`, `openAI/requests.ts`, `utilityConversation.svelte.ts`, `turnScope.ts`, `typedThoughts.ts`, `request.ts`, `scheduledRun.ts`, `scheduledRequestRest.ts`.
- No test run, no provider request, no repository or git write. Google's actual answer shapes stay unverified; the plan's release rows cover that.
- Not repeated: the rest of round 1, including its executed scratch reader and the early-speech section.
- Q2 in the plan's "Open items" is answered by MC-16992 (option A), so nothing waits on it.
- Artifact: this file only (`g1r2/result.md`).
