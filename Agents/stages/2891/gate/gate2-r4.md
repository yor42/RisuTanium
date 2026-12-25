[REJECT]

# Gate 2 round 4, #2891 (claude/plugstop, base 66924a127, uncommitted)

## Summary
The send stamp closes R3-F1 and R2-F1, and I found no send it wrongly refuses. One gap remains against MC-16324: the send's own memory summarisation calls the model with no signal, so after a reload it keeps sending summary requests made of chat history, with no plugin step. This is not the accepted "trigger or script" limitation.

## Findings

### R4-F1. SUBSTANTIVE, defect, blocks-merge, plan-level: yes (Amendment 4 items 22 and 25, and its "Residual gaps", which names only triggers and scripts)
Contract: MC-16324 ("what has been received is kept, a reply already on its way still arrives, and the message makes no further AI requests"; it covers also a message no plugin was working on).

Where (all inside `sendChatBody`'s memory step, all `requestChatData(..., 'memory')` with no signal, so `sendBlockedByReload(undefined)` is false):
- `src/ts/process/memory/hypav3.ts:1778`; every batch is queued on `TaskRateLimiter.executeBatch` (default in this engine is one at a time, with a requests-per-minute wait).
- `src/ts/process/memory/hypav2.ts:160`, inside the `while` loop at `:480`; a failed summary is retried up to `maxSummarizationFailures` (`:584`).
- `src/ts/process/memory/supaMemory.ts:315`, inside the `while` summarise loop.
- The step is raced only against Stop: `index.svelte.ts`, the `raceAbort(abortSignal, () => hypaMemoryV3(...))` block and its siblings.

Scenario: a long chat with HypaV3 on needs several summary batches. A plugin change reloads the plugins while the first summary request is out, and that request is not waiting on a plugin hook (ordinary model). Expected: no further AI request. Observed: all remaining batches go out after the reload, while the registrations are cleared, so a plugin's before-request replacer or body interceptor (for example a privacy filter) does not see the chat history they carry. Only then is the main request refused and the one error shown.

Evidence (executed): real `sendChat`, real `hypaMemoryV3` and rate limiter, request mock that refuses exactly as `sendBlockedByReload(signal)` says; `notePluginReload()` during the first memory call:

    result false
    log ["memory:before:signal=none","memory:AFTER-reload:signal=none",
         "memory:AFTER-reload:signal=none","memory:AFTER-reload:signal=none","refused:model"]
    errors ["Couldn't finish sending because plugins reloaded. Try again."]

Traced, not executed:
- HypaV2 and SupaMemory have the same shape. In HypaV2, a summary that a reload did cut at a plugin hook counts as a failure and is retried, so the retry goes out too. (HypaV3 cancels its queue only when a task fails.)
- Same class, smaller: auto speech with an LLM translator. `translateForSpeech` receives the send's signals only to stop waiting; the translator's `requestChatData(..., 'translate')` has no signal. With a reload during a reply-side wait, that request still goes out. `translator/translator.ts:706`, `index.svelte.ts` speech block.

Why not accepted already: the listed limitations are a signal-less call "that a trigger or script starts", and one follow-up "inside the same attempt" of a tool loop. These are separate summary requests that the send itself starts. The PR draft's line "such as a memory summary, can send one follow-up inside the attempt" understates it and needs correcting whatever is decided.

Closure: a reload during the memory step leaves no later `memory` request (all three engines, including the HypaV2 retry), the send shows one error, and the message stays. The speech translation is either refused too or recorded as an accepted limitation. Test: the scenario above records exactly one memory request and no model request.

Suggestion only: hand the memory step a "may I still send" check taken from the send's signal and call it before each summary request. Passing the send's signal itself to these requests would also change Stop and interceptor suppression. Already-made summaries may be kept.

Alternative: the maintainer accepts it explicitly ("memory summaries already under way continue after a reload, without plugin steps").

## Decisions asked
1. MC-16324: holds at every point I traced for composer, input/start/output trigger returns, before and during the request, attempt loop, fallback, group walk, auto-continue, resend, IGP and emotion (same unit signal). R2-F1 and R3-F1 are closed. It does not hold for the memory step (R4-F1). No hang or lost message or reply found.
2. Stamp: no harm found. It is set on the unit controller and the two composer controllers only; units inherit a stamped caller. Regenerate, auto mode, preview, autopilot and file multisend stamp fresh per send. Stop does not raise the counter; a load with no running instance does not either.
3. Arrived success stays success; refused sends return false. Confirmed by reading and by the R20-type tests.
4. Composer refusal: the throw is inside the existing try, so the `refused` put-back returns text, translation and files; nothing is appended; command and finished paths return before the check. The rejection reaches the page's `unhandledrejection` dialog, as an `editinput` refusal does.
5. No reload: no behaviour change found; stamp equals counter.
6. Nothing closed in rounds 1 to 3 reopened. Tests bite on the mutants below.

## Previous round
- R3-F1 fix (stamp at send start): ACCEPTED.
- R3-E1 (second half of the catch conversion now tested): ACCEPTED on the implementer's mutant table; I did not rerun that one.
- Removal of `awaitReplyStep`: ACCEPTED; the stamp covers its sites.

## Known limitations to list in the PR (no label effect)
- Character image tags (`runInlayScreen` with `imggen`, `inlayScreen.ts`) call `generateAIImage` with no signal, so a reply on a blocked send can still generate images. See the question below.
- The accepted list in the brief; none found worse than stated, apart from the memory wording covered by R4-F1.

## Maintainer questions
- Does "no further AI requests" include image generation and speech for a reply that has arrived? No ruling says.

## Commands and results
Vitest through `laneA/lightrun.mjs`, `--maxWorkers=2 --hookTimeout=60000`; no exit 75.
- In the worktree: pluginReloadReply, pluginReloadSend, bodyInterceptors.stop, v3.sessionStop, factory.stop: 70/70.
- stoppedPluginSend, pluginHealthNotice, v3.lifecycle, PluginRow.stopped, PluginSettings.stopped: 51/51.
- pluginWatchdog, sendChatAutoContinue, sendChatTts, sendChatHookStall, memory/hypav3: 190/190.
- My mutants in a scratch copy, against pluginReloadReply, pluginReloadSend, bodyInterceptors.stop, v3.sessionStop, stoppedPluginSend (67 tests), each 1 failed / 66 passed, so all killed: binary-body check removed (`globalApi`, first occurrence), MCP tool-list guard removed, script-pass guard removed, `claimReloadReport` always first, `getTools` catch removed.
- R4-F1 probe: a copy of pluginReloadReply with the hypav3 mock replaced by the real module; 1 passed, output quoted above.

## Limitations
- No pnpm check, svelte-check, build, full suite or device run.
- The probe mocks the request module, tokenizer and embeddings. That a signal-less real `requestChatData` is not refused is read from `pluginReload.ts` and `request.ts`.
- The new tests were not run against the base tree.

## Artifacts (outside the repository)
`C:/Users/yoonc/AppData/Local/Temp/plugstop-g2r4-SqH6/` (copy of src, util, patches, configs; `probe.py`, `probe.log`, `probe2.log`, `mut.py`, `mut.out`, `t1.log` to `t3.log`). Its `node_modules` junction was removed as a link only; the shared `node_modules` is intact. `git status` in the worktree lists the same entries as at the start; no repository edit, index change or commit.
