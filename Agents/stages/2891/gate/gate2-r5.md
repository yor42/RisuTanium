[REJECT]

# Gate 2 round 5, #2891 (claude/plugstop, base 66924a127, uncommitted)

## Summary
R4-F1 is closed: HypaV3 (both implementations), HypaV2 with its retry and SupaMemory make no further summary request on any route, and item 30 holds. The origin copy and stamp broke nothing I could find. Two kinds of request still go out from a send that a reload has blocked, and neither is in the accepted list: the emotion step (MC-16325 names it as refused) and image generation started by a trigger or Lua script. Both were executed against the real `sendChat`. The list under "Every remaining request" is the closed list asked for.

This is the fifth substantive reject in a row. All of them come from one cause: requests that do not pass `requestChatData` or the interceptor loop are not seen by the rule. The list below is meant to end that.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge (failed acceptance row), plan-level: yes (Amendment 5 item 28 "No other engine or caller is changed", and its accepted list)
Contract: MC-16325, "Requests that ask the AI about the chat again, such as choosing an emotion or writing an image prompt, are refused." Also MC-16324.

Where: `src/ts/process/index.svelte.ts:3865-3955`. The emotion branch checks only `abortSignal.aborted`.
- `emotionProcesser === 'decision'` (`:3885`): `runEmotionDecision` calls `globalFetch` with no `interceptor`, so `assertSendNotEnded` is never reached.
- `emotionProcesser === 'embedding'` (`:3936`): `HypaProcesser.addText` and `similaritySearchScored` send the reply text to the embedding model (a remote service when `hypaModel` is a remote one). The accepted list names only the memory engines' embedding searches.
- Only the `submodel` method is refused.

Scenario: character with `viewScreen: 'emotion'`; a plugin change reloads the plugins while the reply request is out; the reply arrives and is kept. Expected: no emotion request. Observed: the reply text is POSTed to OpenRouter's Decisions API (a paid request), or embedded.

Executed (real `sendChat`, request mock that calls `notePluginReload()` during the reply request, `globalFetch` and `HypaProcesser` mocked, key reader mocked):

    decision  {"ok":true,"sent":["model"],"fetches":[["https://openrouter.ai/api/alpha/decisions",true]], ...}   (true = body contains the reply text)
    embedding {"ok":true,"sent":["model"],"embeds":"1/A private reply.","errors":[]}
    submodel  {"ok":true,"sent":["model"],"fetches":[],"errors":["Couldn't finish sending because plugins reloaded. Try again."]}

Closure: with a reload before the emotion step, neither the decision request nor the embedding search is made (one check of `sendBlockedByReload(abortSignal)` before both branches would do); the reply stays. A reproducer for each method fails without it.

### F2. SUBSTANTIVE, defect, fix-in-this-PR (or an explicit maintainer acceptance), plan-level: yes (Amendment 5, same item and list)
Contract: MC-16324, "the message makes no further AI requests". MC-16325 lets only the images that the reply's tags ask for, and automatic speech, finish.

Where: `src/ts/process/triggers.ts:1777` (`runImgGen`), `:2145` (v2 image effect), `src/ts/process/scriptings.ts:755` (Lua and Python `generateImage`). `generateAIImage` passes no interceptor and no signal, and none of the three callers asks the reload state.

Scenario: a start trigger (or `onStart` in Lua) calls the model and then generates an image; plugins reload during the model call. The later model call is refused, the send ends with the reload error, and the image request still goes to the image service with the trigger's prompt. No reply has arrived, so MC-16325 does not cover it.

Executed (rig of `pluginReloadMemory`, real triggers and wasmoon):

    trigger {"ok":false,"sent":["one"],"images":["private scene"],"errors":["Couldn't finish sending because plugins reloaded. Try again."]}
    lua     {"ok":false,"sent":["one"],"images":["private scene"],"errors":["Couldn't finish sending because plugins reloaded. Try again."]}

Traced, not executed: the output trigger's image effect after an arrived reply, and the composer's input trigger, have the same path.

Closure: the three callers make no request when `sendBlockedByReload(undefined, subject.origin)` is true, and take their existing failed-generation result. A manual trigger run after a reload still generates.

### E1. EDITORIAL (known limitation, PR list is incomplete)
The accepted list in Amendment 5 should also name the items in group C below.

## Every remaining request a blocked send can make
Method: every `requestChatData`, `globalFetch`, `fetchNative`, `fetch`, `generateAIImage` and `HypaProcesser` caller in `process/` that `sendChatBody`, the composer take or a trigger or script run inside a send can reach. Traced from source; "executed" where said. COMPLETE for that scope; not covered: a device or network capture.

A. Model requests: all `requestChatData` callers reachable from a send are refused (reply, fallback, retry, continue, resend, group members, IGP, emotion `submodel`, image-prompt writing, three memory engines, trigger and Lua LLM calls, `internal:aiaccess` through the turn's signal). Old OpenAI summary models are refused (R26). Provider tool follow-ups pass the interceptor loop with the send's signal and are refused.

B. Not refused, to fix (above): emotion `decision` and `embedding` (F1, executed); trigger, v2 and Lua or Python image generation (F2, executed for two).

C. Not refused, limitations to list (no label effect):
1. Embedding searches outside the memory engines: additional information (`embedding/addinfo`), trigger and Lua similarity effects, script-pass asset similarity (`scripts.ts`), lore recall and ChroMemory embedders (`chroMemoryEmbedder`, `loreEmbedder`) when the embedding model is remote. They pass no plugin step on any path, the same reason as the accepted memory searches.
2. Tools of a reply whose request was running at the reload still execute (only the follow-up is refused). The accepted wording covers only "after a plugin tool was cut off"; this happens with no plugin tool involved. Traced.
3. A `/speak` line run by a trigger's command effect speaks; speech that is not "automatic" is not in MC-16325.
4. A reload during the `request` trigger of an attempt: a provider with no `interceptor` (those outside OpenAI, Anthropic, Google, Ollama) still sends that attempt. The window is the trigger's run time. Traced, not executed.
5. A Lua script's own HTTP `request` calls are not AI requests; listed only for completeness.

D. Allowed by ruling or already accepted: image tags and automatic speech with its translation (MC-16325); memory engines' embedding searches; follow-ups of a trigger's or script's own running model call; `/trigger` typed in the composer or placed after `/new` or `/chat`.

## Decisions asked
1. R4-F1: CLOSED. HypaV3 main and experimental (with `TaskRateLimiter`, fail-fast cancels the queue at the first refused task), the similarity summary, HypaV2 with retry, SupaMemory, both legacy routes. Message kept, one error. Summaries are kept as on the base. Note: with a requests-per-minute limit already reached, the error can wait up to that window before the first refusal (not a hang). The committed R24 tests cover only the main HypaV3 implementation; I ran them with `useExperimentalImpl: true` in scratch and they passed. Adding that variant is a non-blocking improvement.
2. Origin copy: no problem found. No identity comparison, map or set keyed by an origin object in non-test source; registration, speakers, claims, stages and group walk use ids; the recursion inherits the stamp through `arg.signal`; recovered replies are unstamped.
3. No wrong refusal found. Stamps exist only on unit and composer signals and on per-call origin copies. `scriptings` engine state keeps the last run's subject but every run overwrites it. `streamFlushObserver` receives the origin only in tests. `sayTTS` and its providers pass no `interceptor`, so the stamp does not refuse arrived speech; image generation and the LLM speech translation carry no signal and are not refused (MC-16325 holds).
4. Error text: the replacement applies only when the send is blocked, so the user gets "try again" and sees the real error (missing key, missing model, context size) on the retry. In HypaV2 the "open memory settings" link is absent for that one attempt. Acceptable.
5. Without a reload, and after a Stop: `sendBlockedByReload` is false for every stamped key, so behaviour is as on the base. Nothing closed in earlier rounds reopened. The new tests fail on their named defects (mutants below).

## Previous round
- R4-F1: fix ACCEPTED.
- Item 30 (implementer's amendment request 1): ACCEPTED.
- Round 4's maintainer question: answered by MC-16325; F1 is where the answer is not yet implemented.

## Non-blocking improvements
- R24 variant for the experimental HypaV3 implementation.

## Commands and results
All vitest through `laneA/lightrun.mjs`, `--maxWorkers=2 --hookTimeout=60000`; no exit 75.
- Worktree: pluginReloadMemory, pluginReloadReply, pluginReloadSend, bodyInterceptors.stop, v3.sessionStop: 94/94.
- Worktree: hypav2, hypav2.summaryModel, supaMemory, hypav3, stoppedPluginSend: 143/143.
- Scratch mutants against pluginReloadMemory (26 tests), all killed: HypaV2 legacy check removed (1 failed); SupaMemory legacy check removed (1 failed); origin stamp removed (11 failed); origin check removed (10 failed).
- Scratch probes: emotion (3 cases) and image (2 cases), output quoted above; experimental HypaV3 `-t hypaV3`: 4 passed.

## Limitations
- No pnpm check, svelte-check, build, full suite or device run. Type correctness unverified here.
- factory.stop, pluginHealthNotice, v3.lifecycle, the two row tests and the watchdog tests were not rerun this round (round 4 ran them; I did not compare their subjects byte for byte with the round 4 state).
- Probes mock the request transport, `globalFetch`, image generation and embeddings.

## Artifacts (outside the repository)
`C:/Users/yoonc/AppData/Local/Temp/plugstop-g2r5-519124/` (copy of src, util, patches, public/lua, configs; `mut.py`, `mut.out`, `probe.log`, `probe.out`, `img.log`, `img.out`, `exp.log`, `t1.log`, `t2.log`). The `node_modules` junction was removed as a link; the shared `node_modules` is intact. The worktree's `git status` has the same entries as at the start; no repository edit, index change or commit.
