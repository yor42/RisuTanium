[REJECT]

# Gate 2 round 2, #2891 (claude/plugstop, base 66924a127, uncommitted)

## Summary
F1, F2 and F3 from round 1 are closed, and their tests fail on the defects. The steps before the first request hold up against a reload. One blocking gap remains: a reload that lands while the send waits on a reply-side hook does not stop the later requests of that send, and they go out without any plugin step (reproduced).

## Findings

### R2-F1. SUBSTANTIVE, defect, blocks-merge, plan-level: yes (Amendment 1, item 14 "Incoming sites are unchanged")
`src/ts/process/request/request.ts`, `requestChatData`: the `replacerafterRequest` loop has no reload guard. The same applies to the `editoutput` passes (`scripts.ts`, `runScriptPass`, `endsSendOnReload` is false and nothing blocks) and the chat output listeners (`runChatOutputListeners` in `index.svelte.ts`).
- Contract: MC-16323 ("Nothing goes out unfiltered"; brief item 2: nothing more of that send goes to the AI, including retries, fallback models and tool loops). Keeping the arrived reply is right; sending more after it is not.
- State: a send waits on a plugin's after-request replacer (or output edit, or output listener). Any plugin change reloads the plugins. The hook settles with its input, the reload has removed every registration, and the new instances are not up.
- Observed, probe P1 (`fallbackWhenBlankResponse` on, one fallback model, blank reply): request 1 carried the before-request replacer's text; request 2, the fallback, went out UNFILTERED and returned success. No error.
- Observed, probe P2 (same `AbortSignal`, next `requestChatData`): request 2 UNFILTERED, success. In the app the group-member walk, auto-continue, `resendChat`, the IGP request and the emotion request all reuse the unit's signal (`sendChatBody` passes `abortSignal` to each).
- P1 and P2 were executed through the real `requestChatData`, `SandboxHost` and OpenAI provider. The `editoutput`, listener, group and auto-continue routes are traced from source, not executed.
- A banned-charset retry (P3) kept the replaced text, because `arg.formated` persists across retries of one model. Body interceptors would still be skipped there, since they are no longer registered (reasoned).
- Why new: on the base the pending hook never settled, so none of these requests went out.
- Inconsistency: `notifyBodyInterceptors` is also a reply-side wait and does call `blockSendForReload` (D1). The other reply-side waits do not.
- Closure: a reload during any reply-side hook wait keeps the reply and blocks the later requests of that signal. A test in the shape of P1 (after-request replacer, blank reply, fallback model) and one for an output-edit or listener wait followed by a second request both send exactly once.
- A reload with no hook waiting stays outside MC-16323 and is not part of this finding.

## Round 1 findings
- F1 (live interceptor list): CLOSED. Mutant "iterate the live store" fails R8.
- F2 (toast button unwired): CLOSED. Mutant "no-op stop callback" fails R9.
- F3 (MCP "did not run"): CLOSED. New text is in `registerMCP`; reverting it fails R3.
- F4: unchanged known limitation.

## Checked with no blocking finding
- Path through providers: before the first request, the replacer, body interceptor, plugin provider, plugin tool list and `editinput`/`editprocess` waits end the send. Tool loops with a signal are blocked at the follow-up by the assert in the interceptor loop.
- Streaming OpenAI tool loop (probe P4, not covered by the shipped tests): the stream errors with the reload message, "arrived text" is preserved, 1 request sent, no hang.
- Non-stream OpenAI tool loop (probe P5): `alertError("Failed to fetch model response after tool execution")` fires first, then the reload result. `alertStore` replaces, so one dialog stays visible (reasoned). Disclosed by the implementer.
- Signals: `sendChat` creates a new `unit` controller per call, so a remembered signal cannot block a later, unrelated send. Utility and scheduled runs use a per-run signal.
- `globalApi.svelte.ts`: for a suppressed signal `runBodyInterceptors` asserts, then returns the same payload without calling anything. The suppression, channel, skip and stall tests pass.
- With no reload and no Stop: unrelated interceptor errors are still logged and skipped; no behaviour change found in retries, fallback or MCP calls (MC-175).
- Stop: the new F1 copy of the list and the mark-before-await hold. A Stop of the only plugin followed at once by a reload does not raise the counter (the instance is already spliced), which leaves the MC-16320 behaviour.
- Copy: the six new keys are present in all 8 languages and match their controls; localeParity passes. en and ko read closely; the other locales read for sense only.

## Known limitations seen (no worse than stated, except as R2-F1)
- EDITORIAL: a request with no signal that fails for its own reason while a reload ends some other hook is reported as ended by the reload, with no retry or fallback (`endedByReload` uses the global `endedHookCount`). Needs both in one attempt. Reasoned, not executed. One line in the PR body.
- Remaining tool calls of the turn run after a cut-off; signal-less tool loop follow-up (each recursion can add one); toast below a full-screen panel; F4.

## Non-blocking improvements
- Two mutants survive `bodyInterceptors.stop` (15/15 pass): disabling the `sendBlockedByReload` check at the top of the attempt loop, and disabling the `PluginsReloadedError || endedByReload()` conversion in the catch (the Anthropic and Gemini throwing routes). The R2-F1 test should cover the first.
- "Couldn't finish sending ... Try again" can show after a reply has partly or fully arrived; a retry would then repeat the turn.
- A plugin provider's stream cut by a reload still errors with "Sandbox terminated" (from round 1, reasoned).

## Commands and results
All `node node_modules/vitest/vitest.mjs run ... --maxWorkers=2 --hookTimeout=60000`, one run at a time, about 9 GB free at the start.
- bodyInterceptors.stop, pluginReloadSend, v3.sessionStop, factory.stop, pluginHealthNotice: 39/39.
- stoppedPluginSend, PluginSettings.stopped, PluginRow.stopped, v3.lifecycle, pluginWatchdog: 66/66.
- localeParity, bodyInterceptors, interceptorChannels, interceptorSkip, interceptorSkipFollowups: 80/80.
- interceptorStall, pluginNoRetry, request.abort, requestFallback, requestHookStall: 48/48.
- pluginProviderRuns, requestOriginTools, mcpRegistry, scheduledRunRequest, v3.hostCap: 120/120.
- Probes (scratch `zz_probe.svelte.test.ts`): P1 `["filtered","UNFILTERED"]`, success; P2 same; P3 `["filtered","filtered"]`; P4 stream errored, 1 sent; P5 fail with the reload text.
- Own mutants, in the scratch copy: F1, F2, F3, no success conversion, no provider check, no `keepStoppedOnly` each fail a test; the two above survive.

## Limitations
- `pnpm check`, svelte-check, build and the full suite were not run (per the brief). Type correctness is unverified by this review.
- No device run; iframe behaviour is jsdom with a mocked `postMessage`.
- Anthropic, Gemini and Responses reload routes were read, not executed.
- The shipped tests were not run against the base tree.

## Artifacts (outside the repository)
`C:\Users\yoonc\AppData\Local\Temp\plugstop-g2r2\` (copy of src, configs, patches, util, `mut.py`, `probe.log`, `zz_probe.svelte.test.ts`). Its `node_modules` junction was removed as a link only; the worktree's `node_modules` is intact. No repository file or index change.
