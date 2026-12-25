[REJECT]

# Gate 2 round 3, #2891 (claude/plugstop, base 66924a127, uncommitted)

## Summary
The R2-F1 routes named in round 2 (after-request replacer, output scripts, chat output listeners, speech and translation) are closed and their tests bite. One family of waits is still unmarked: a plugin hook waited on inside a trigger's or Lua script's LLM call, which passes no signal. A reload there leaves the send unblocked, and its next request goes out with no plugin step and no error.

## Findings

### R3-F1. SUBSTANTIVE, defect, blocks-merge, plan-level: yes (Amendment 3 items 19 and 20; Amendment 1 item 13)
Where:
- `src/ts/process/index.svelte.ts:3519` and `:3706`: the output trigger is awaited with no mark.
- `:2096` (start trigger), `:3046` and `:3054` (Lua editRequest), and `sendCharacterMessage.ts:42` (input trigger): the same shape before the request.
- `triggers.ts:1718` and `:2188`, and `scriptings.ts:919`, `:966`, `:1314`: these call `requestChatDataLazy` with no signal.
- `request.ts:378`: `awaitPluginHook(null, ...)` then ends only that inner call. `endSendForReload(null)` marks nothing. The after-request path (`blockSendForReload(null)`) marks nothing either.

Contract: MC-16323 ("when any plugin change reloads the plugins while a message waits on a plugin hook, the send ends with an error. Nothing goes out unfiltered"). Also Amendment 3: a reload during a reply-side hook wait blocks every later request of that send.

State: a card or module with low-level access runs an LLM call from a trigger or Lua script (runLLM, axLLM, simpleLLM and the like). A plugin has a before-request replacer, body interceptor or provider on that call. Any plugin change reloads the plugins while it waits.

Observed (executed; real `sendChat`, harness of `pluginReloadReply.svelte.test.ts`; the trigger mock does what the real signal-less `requestChatData` does, `awaitPluginHook(undefined, ...)`, and swallows the error):
- Output trigger: `result: true`, `sent: ["model","model"]` (the auto-continue went out), `errors: []`, chat `["Hi","HelloDone."]`.
- Start trigger: `result: true`, `sent: ["model","model"]`, `errors: []`. Here the user's own message request went out after the reload.
- Traced, not executed: `resendChat` (`sendAIprompt`), IGP, emotion and the next group member use the same signal; Lua editRequest and the input trigger have the same shape. That the outgoing request then skips the plugins follows from the reload having cleared the registrations before the new instances are up (same reasoning as R2-F1).

Why new: on the base the pending hook never settled, so the trigger hung and nothing went out. `terminate` now settles it and the send goes on.

Why the accepted limitation does not cover it: that one says such signal-less requests "are not refused after a mark". Here no mark is made at all, and requests that do carry the send's signal go out. This is worse than stated.

Closure: a reload that ends a hook inside anything the send awaits (input, start and output triggers, Lua edit passes, commands run from them) leaves the send refusing its later requests, and before the first request the message does not go out. Tests: a start-trigger case sends nothing, and an output-trigger case with auto-continue sends once.

Possible mechanism (suggestion only): around those awaits, compare `endedHookCount()` before and after and call `blockSendForReload(signal)` if it moved. This keeps "a reload with no hook waiting ends nothing". The after-request path of a signal-less call does not raise that counter today, so it would need to. The input trigger runs before the send has a signal, so the composer path has to end it there. If the maintainer prefers to accept this gap instead, it needs a recorded acceptance with this wording.

### R3-E1. EDITORIAL, known-limitation or fix-in-passing: half of the catch conversion is untested
`request.ts`, `if(e instanceof PluginsReloadedError || endedByReload())`. My mutant that drops `|| endedByReload()` survives (30/30). R19 throws a `PluginsReloadedError`, so only the first half is covered. Dropping the whole condition fails 1 test.

## Decisions asked
1. R2-F1: closed for the hooks it named. Not closed for the brief's wider claim (R3-F1).
2. No reload: no behaviour change found. `awaitReplyStep` returns or throws what the step did, so listener `false`, abandoned passes, Stop and the deadline are unchanged; it adds await ticks only. The targeted suites pass.
3. `claimReloadReport`: sound. It is keyed by the unit signal, which is new per `sendChat`, and suppresses only the reload text. A later send reports its own (the R17/R18 follow-up sends pass). Traced, not probed for every nested route.
4. D3 and D4: no worse than stated. Under D3 the user can see "Couldn't finish sending ... Try again" after a complete reply, and a retry would repeat the turn; IGP is skipped silently. The mark needs a running plugin instance, since only then is the counter raised.
5. Delta: I found nothing rounds 1 and 2 closed that it reopened.

## Rebuttals / previous round
- R2-F1 fix (implementer's claim): ACCEPTED for after-request replacers, output passes, listeners, translation and speech. NOT ACCEPTED as closing every reply-side plugin wait (R3-F1).
- Judgement call 1 (mark translation and speech): ACCEPTED.
- Judgement call 2 (one report per send): ACCEPTED.

## Commands and results
All `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2 --hookTimeout=60000`, one run at a time; free RAM about 9.0 GB at first and 6.5 GB at the second check.
- pluginReloadReply, bodyInterceptors.stop, pluginReloadSend, v3.sessionStop, factory.stop: 51/51.
- pluginProviderRuns, requestFallback, requestHookStall, sendChatAutoContinue, sendChatTts: 120/120.
- sendChatHookStall, pluginHealthNotice, stoppedPluginSend, v3.lifecycle (a fifth path named, applyRecoveredHookStall under process/tests, matched no file): 4 files, 90/90.
- Probe `zz_probe.svelte.test.ts` in scratch: 2 runs passed after fixing my own syntax slip; outputs quoted under R3-F1.
- Mutants in scratch, against pluginReloadReply and bodyInterceptors.stop (30 tests): loop-top local flag off, 1 fail; loop-top signal check off, 2 fail; first non-stream output-pass mark off, 2 fail; one-report claim off, 1 fail; catch condition off, 1 fail; `endedByReload()` half off, survives.

## Limitations
- No `pnpm check`, svelte-check, build or full suite (per the brief); type correctness is unverified here.
- No device run.
- The probe mocks the trigger and the request; the real trigger-to-`requestChatData` link is read from source, not executed.
- The new tests were not run against the base tree; mutants stand in.
- The accepted limitations in the brief and F4 were not reopened.

## Artifacts (outside the repository)
`C:/Users/yoonc/AppData/Local/Temp/plugstop-g2r3x/` (copy of src, patches, util and configs; `mut.py`, `probe.log`, `run.log`, `t1.log` to `t3.log`; the probe test file was deleted). Its `node_modules` junction was removed as a link only; `C:/Projects/RisuTanium/node_modules` is intact. No repository file or index change.
