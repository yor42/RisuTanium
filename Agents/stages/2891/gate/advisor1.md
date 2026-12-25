RECOMMENDATION: Option B, keyed by send start instead of by wait: a plugin reload that takes down a running plugin ends every chat send that began before it (reply so far kept, no later request, one error); the per-call reply-side wraps are deleted; one maintainer question decides whether "every send in progress" or "only when a plugin was still answering" triggers it.

# Advisor report, #2891, dispatch plugstop-adv-1 (2026-12-25)

Trigger: three consecutive substantive Gate 2 rejects (gate2-r1, r2, r3). Snapshot: worktree `C:/Projects/RisuTanium/.claude/worktrees/plugstop`, branch `claude/plugstop`, base 66924a127, uncommitted diff (22 tracked files changed, 12 untracked). Nothing in the repository was changed. Nothing was executed: every premise below was read in source or in the diff, and is labelled so.

## Summary

- The three rejects are one defect seen three times: the "this send is over" mark is made at the place a send waits, and it needs the send's `AbortSignal` to reach that place. The places a send can wait are an open set, and the signal does not reach all of them (triggers and Lua call the model with no signal).
- The reload already raises one counter, synchronously, before any plugin is taken down (`notePluginReload` in `loadV3Plugins`). If each chat send remembers the counter value it started with, "blocked" becomes a comparison, and no wait has to be marked at all. No registry, no release, no list of waits.
- This costs about three call sites and removes eight. It makes round 3's finding and the composer case fall out of the rule instead of being added to a list.
- It is a product restriction in its simplest form (a send that no plugin touched also ends), so the maintainer has to choose the trigger. The question is phrased under "Maintainer question".
- Blocking caveat: option C (leave the hang, move MC-16323 out) contradicts a maintainer decision made for this ticket and is not recommended; it is offered to the maintainer only as the "not in this ticket" answer.

## ROOT CAUSE

1. Base behaviour (read: `git show 66924a127:src/ts/plugins/apiV3/factory.ts`, `terminate`): `pendingCallbacks.clear()` without settling. A send waiting on a plugin callback during a reload hung for good, so none of its later requests existed.
2. The diff settles pending callbacks in `terminate` (read: diff of `factory.ts`, `settleStopped`). The Stop needs this (MC-16320). A reload gets it too, so the hung send now continues.
3. A reload removes every registration in one synchronous stretch and does not wait for the new ones (read: `v3.svelte.ts`, `unloadV3Plugin` runs all unload callbacks before its first await; `loadV3Plugins` maps over all instances synchronously; `executePluginV3` calls `host.run(...)` without awaiting it, and registrations happen later inside the plugin page). So there is a window with no plugin step, and its end is not a defined moment.
4. Therefore every later request of a send that lived through the reload is unfiltered. The implementation tries to find those sends by marking them where they wait: `awaitPluginHook(signal, ...)`, `awaitReplyStep(signal, ...)`, `blockSendForReload(signal)`. Two things make that an endless list:
   - The hook kinds are a closed set (the plugin API), but the awaits around them are not: `sendChatBody` awaits triggers, Lua passes, commands, speech, translation, memory and more, and each of those can reach a hook.
   - The signal does not travel. Read: `triggers.ts` `runLLM`/`runAxLLM`/`v2RunLLM` and `scriptings.ts` `LLM`/`simpleLLM`/`axLLM` call `requestChatDataLazy` with no signal; `scripts.ts` calls `awaitPluginHook(undefined, ...)`; `getMCPTools` calls `awaitPluginHook(undefined, ...)`. `endSendForReload(null)` and `blockSendForReload(null)` mark nothing.
5. R1's maintainer question, R2-F1 and R3-F1 are the same gap at three depths. Option A adds the fourth depth and leaves the fifth.

## MISSED INSIGHT

- The event that matters is the reload, not the wait. The reload is one place, it already announces itself synchronously before any teardown, and at that instant every send that can be harmed already exists. Identify sends by when they started, not by where they are.
- A registry of live sends is not needed, so there is nothing to register, release or leak. A weak map from a send's signal to the counter value at its start is enough: a send is blocked when its start value differs from the current one.
- The stamp must be taken when the send starts, not when a request first sees the signal. R3-F1's start-trigger case is exactly a send whose first signal-carrying checkpoint comes after the reload.
- Two notions must stay separate, and the current module already has both: "a hook inside this request was cut, do not trust its result" (`endedSends`, explicit, set at the hook) and "send nothing more" (`blockedSends`). Only the second becomes the comparison. If the comparison also fed the first, an arrived reply of an uninvolved send would be turned into an error.
- `host.run` is not awaited, so "let hooks settle after the new instances are registered" and "hold requests until the reload is done" have no end point to wait for. That removes most of option D.
- Plugins can start a reload themselves: `loadPlugins` is exposed on the V3 API with no permission check (read: `v3.svelte.ts`, `loadPlugins: oldApis.loadPlugins`; `risuai.d.ts`). A reload is not always the user's action in Settings. This matters for the false-positive choice.

## RECOMMENDED STRATEGY

### The rule

A plugin reload that takes down at least one running plugin ends every chat send that started before it:
- none of that send's later requests goes out (retry, fallback model, tool follow-up, next group member, auto-continue, resend, emotion);
- a reply that has arrived, or a request already sent, is kept;
- the reload error shows once per send (`claimReloadReport`, unchanged);
- a hook that was waiting when the reload began still ends its own request, exactly as now (`awaitPluginHook` at the outgoing hook kinds, unchanged).

A Stop ends nothing (MC-16320). A reload with no running plugin ends nothing. A send that starts after the reload is not ended.

### Where it lives

1. `src/ts/plugins/pluginReload.ts`: a weak map from signal to the reload counter's value at send start; one function that stamps a signal (keeps the earliest stamp; may take a parent signal and inherit its stamp). `sendBlockedByReload` answers true for an explicit mark as today, or for a stamped signal whose stamp is older than the counter. A signal that was never stamped is blocked only by explicit marks, as today.
2. `src/ts/process/index.svelte.ts`, `sendChat`: stamp the unit's signal where the unit controller is created, inheriting from the caller's signal when that one is stamped. Read: the recursion, the main request and both emotion requests pass the same `abortSignal` (`sendChatRecursion` call sites, `requestChatData(..., 'model', abortSignal)`, `'emotion', abortSignal`).
3. Composer phase: stamp the composer take's controller where it is created in `composerActions.svelte.ts` (read: that controller's signal goes to `processMultiCommand`, to `sendCharacterMessage` and, through `sendChatMain(..., controller)`, into `sendChat` as `arg.signal`). In `sendCharacterMessage`, after the input trigger settles and before the append, refuse a blocked signal with the same `PluginsReloadedError` the `editinput` path throws, so the outcome equals R10 (text back in the composer, nothing appended).
4. `src/ts/plugins/apiV3/v3.svelte.ts`: no change. `notePluginReload()` is already raised synchronously, before any unload, only when an instance is running; `stopV3PluginForSession` does not raise it.
5. `request.ts`, `bodyInterceptors.ts`, `mcp.ts`, `scripts.ts`, `globalApi.svelte.ts`: no change needed. The checkpoints that refuse a blocked signal are already there and were accepted in rounds 2 and 3 (top of the attempt loop, `runBodyInterceptors`, the binary-body checks in `fetchNative`).

### What is removed

- `awaitReplyStep` and its eight call sites in `index.svelte.ts` (`runChatOutputListeners`, five `editoutput` passes, `translateForSpeech`, `sayTTS`). The reply path of `index.svelte.ts` returns to its base text except `claimReloadReport` in `throwError` and the new stamp. Deviation D3 (the whole speech step counts) disappears with them.
- Keep, because they sit at a hook kind where the signal is at hand and they also serve signals that are never stamped (utility, scheduled, Iris): `awaitPluginHook` at the outgoing kinds, `endSendForReload`, `blockSendForReload` at the after-request replacer and in `notifyBodyInterceptors`, the request-local `reloadedAfterReply`.
- Optional, not required for approval: `endedHookCount` and the `endedByReload()` half that R3-E1 found untested can become a request-local "a reload began during this call" watch taken at the top of `requestChatData`. Only do this if the mutants below still bite.

Size (estimate, not measured): about 15 lines added in `pluginReload.ts`, 3 to 5 lines at three call sites, about 30 lines of wrapping removed from `index.svelte.ts`, about 10 from `pluginReload.ts`. Net smaller than the current diff. Compare option A: 6 or more new call sites (R3-F1 lists six and "commands run from them"), a second global counter comparison, and one test per site.

### Behaviour

| Case | Result |
|---|---|
| No reload | Stamp equals counter; nothing is blocked. No added await on the reply path (the wraps are gone), so closer to base than the current diff. |
| Stop (MC-16320) | Counter not raised. The send goes on without that one plugin. Unchanged. |
| Reload while the send waits on a hook before its request | The hook guard ends that request as now; the send is blocked from the reload on. Same as today for the listed waits, and now also for waits reached through a trigger, a Lua pass or a command. |
| Reload while the send waits on a reply-side hook | Reply kept; later requests refused. R16 to R18 keep passing without any wrap. |
| Reload while the send waits on something with no plugin in it | Reply so far kept; later requests refused with the reload error. This is the false positive, see the maintainer question. |
| Reload during the composer phase | Text back in the composer, nothing appended, no request. |
| Send started after the reload | Not blocked. |

### Residual gaps to accept (state them in the PR body)

1. Requests with no signal (a trigger's or Lua script's own model call, and its tool follow-ups) that a blocked send makes after the reload are not refused. Each such call that was already waiting ends at its hook guard. This is the limitation already on the accepted list ("not refused after a mark"); what changes is that the send is now blocked, so R3-F1's observed requests (`sent: ["model","model"]`) are refused.
2. A send that starts while the new plugin pages are still starting runs without plugin steps. Same on the base and at app start; no defined end of the window exists (`host.run` is not awaited). Outside this ticket; a follow-up issue is reasonable.
3. Utility, scheduled and Iris runs and any other caller with its own never-stamped signal keep today's explicit marks only. Stamping them would end unattended runs on every plugin change; do not add that without a maintainer answer.
4. A request already sent, and tool calls already started, run to their end (existing).
5. A plugin provider's stream cut mid-stream still errors with "Sandbox terminated" (existing since round 1); for a chat send its retry and fallback are now refused.
6. The reload error can appear after a complete reply when a later step is refused (existing D3 wording issue, now on every reload during a multi-request send). Rounds 2 and 3 report IGP and emotion as silent; I did not re-verify that.

### Required tests and mutants

Labels: R = regression reproducer (must fail on the current working tree, or on a mutant where the base cannot run it), G = compatibility guard.

- R20 start trigger (R3-F1, harness of `pluginReloadReply.svelte.test.ts`): a reload while the start trigger awaits a signal-less hook sends no request; one error.
- R21 output trigger with auto-continue (R3-F1): one request, reply kept, one error.
- R22 composer (harness of `pluginReloadSend.svelte.test.ts`): a reload while the input trigger awaits; text back in the composer, nothing appended, `sendChat` not called.
- R23 the list-free proof: a send awaiting a plain promise with no plugin and no signal in it (hold the request mock open, or a mocked memory step) during the reload, then auto-continue: one request, reply kept, one error. This replaces the existing guard "a reload with no waiting hook ends no send", which flips under answer 1 below and stays under answer 2.
- G a send started after the reload completes normally.
- G a Stop during the same waits ends nothing (existing guards stay).
- G a later, unrelated send in the same chat works after each R case (existing pattern).
- G through the real `loadV3Plugins` (the `v3.sessionStop` harness already does this for the counter): a stamped signal is blocked after a reload with a running instance and not after a load with none.
- G an arrived success of a blocked, uninvolved send is returned as success (protects the ended/blocked split).
- R16 to R19 unchanged; they must pass with `awaitReplyStep` deleted.

Mutants: never compare the stamp (R20, R21, R23 fail); stamp on first sight at a checkpoint instead of at `sendChat` (R20 fails); overwrite an existing stamp (R21 fails); no inheritance from the caller's signal and no composer check (R22 fails); use the stamp for "ended" as well as "blocked" (the arrived-success guard fails); raise the counter in a Stop (Stop guards fail); raise it with no running instance (the `loadV3Plugins` guard fails); drop the check at the top of the attempt loop (R16, existing).

### Maintainer question (required before implementing; gates.md product-restriction rule, MC-12896/MC-12904)

Restriction fields: scope, chat sends in progress when a plugin reload takes down a running plugin. Authority, unconfirmed proposal; MC-16323 covers only a message that waits on a plugin hook, and the ticket session's own Amendment 3 chose not to end other sends. Protected asset, text the user's plugins rewrite or filter before it reaches the AI. Failure prevented, later requests of a send going out with no plugin step after a reload (executed by the reviewers as R2-F1 P1/P2 and the R3-F1 probe). Workflow affected, changing plugins, or a plugin calling `loadPlugins`, while a message is generated: the rest of a group turn, an auto-continue or a tool follow-up ends with the error. Least restrictive alternative, answer 2.

Ask with AskUserQuestion:

"Plugins reload while a message is being sent (a plugin was switched, added, updated or removed, or a plugin asked for the reload). Which messages end with 'Couldn't finish sending because plugins reloaded. Try again.'?"

1. Every message being sent at that moment (Recommended). The reply received so far is kept and nothing more of that message is sent. A message no plugin was working on ends too. The result is the same every time.
2. Only when a plugin was still answering at that moment. A message no plugin was working on goes on, and until the plugins have restarted its remaining steps run without them, as before this ticket. Which messages end depends on timing, and a message in another chat can still end.
3. Not in this ticket, build later. A reload leaves the message hanging as it did before this ticket. This replaces MC-16323 for this ticket and needs a follow-up issue.

Answer 1 or 2 needs a new MC entry from the session's own block that amends MC-16323's wording ("waits on a plugin hook"). Answer 3 is option C.

If the answer is 2: same mechanism, but the block uses a second counter that `loadV3Plugins` raises only when some running host has a pending callback, read synchronously at the same point as `notePluginReload` and before any unload callback runs (a plugin's own `onUnload` callback is a host callback and must not count). `SandboxHost` gets one read-only accessor for that. Known weak points to disclose then: it is timing-dependent; every host callback counts, including display and UI callbacks; and a callback invoked on a host after the reload terminated it (the base hung there, the diff answers at once) is not seen unless the terminated-wrapper branch also raises the counter for a reload-terminated host. Expect a reviewer to probe that last case.

## Options judged

| | Covers every wait without a list | False positives | No reload / Stop | Size | Testability |
|---|---|---|---|---|---|
| A per-wait marks plus triggers, Lua, composer | No. Six more sites today, and `endedHookCount` is global, so it already cannot tell sends apart. The reply side of a signal-less call does not raise it. | None by design, but a concurrent send is hit through the global counter. | Unchanged | Grows: sites, wraps, one test per site | Each site needs its own reproducer; a missed site is invisible. |
| B send-start stamp at the reload (recommended) | Yes for every request that carries the send's signal. | Answer 1: every chat send in progress. Answer 2: sends in progress while any host callback was pending. | Unchanged; reply path returns to base | Shrinks | Four reproducers cover the class; the rule is deterministic under answer 1. |
| C keep the hang for a reload | Yes (nothing continues). | None. | Stop unchanged | Largest deletion: all of `pluginReload.ts` and its call sites | Simple. Conflicts with MC-16323, which the maintainer chose over exactly this deferral, and keeps a known hang. Only the maintainer can pick it (answer 3). |
| D1 delay or refuse the reload while a send is active | Yes if every activity is known, which again needs a complete liveness list (composer phase, utility, scheduled, Iris, manual triggers). | None. | Unchanged | Medium, plus new UI state on the Plugins page | The ticket's own scenario deadlocks: the send waits on the slow plugin, the user switches it off, the reload waits for the send. Contradicts "nothing hangs". |
| D2 settle hooks, or hold requests, until the new instances are registered | No end point: `host.run` is not awaited and registration can wait on a permission prompt. | n/a | n/a | n/a | Not buildable as stated. Also not what MC-16323 says (end with an error). |

## NEXT INVESTIGATION

1. Ask the maintainer the question above. Answer 1: implement as described. Answer 2: implement with the pending-callback counter and decide the terminated-wrapper case before Gate 2. Answer 3: revert the reload part (a reload must then not settle pending callbacks, a Stop still must) and file the follow-up.
2. Before deleting `awaitReplyStep`, run R16 to R18 with it removed and the stamp in place. Pass: delete. Fail: a reply-side route uses a signal that is not the unit's; find which signal reaches the next request and stamp or inherit there, do not re-add the wrap.
3. Check every direct caller of `sendChatBody` that bypasses `sendChat` (it builds its own signal when `arg.signal` is missing). If one exists outside the recursion and can send a request: stamp it there. If none: nothing to do.
4. Composer: confirm by test that a blocked composer take with a group (no `sendCharacterMessage`) ends in `sendChat` through inheritance (message appended, no request, one error). If the maintainer-visible result should instead match R10, add the same check before the group append.

## DO NOT

- Do not add `endedHookCount()` comparisons around trigger, Lua and composer awaits (option A). It is the fourth patch of the same shape and the counter is global.
- Do not stamp a signal the first time a request sees it. That reproduces R3-F1 for every send whose first checkpoint comes after the reload.
- Do not let the stamp answer "was this request cut" (`sendEndedByReload`). An arrived reply of an uninvolved send would become an error.
- Do not raise the counter from `stopV3PluginForSession` or from `terminate`. MC-16320 depends on the Stop ending nothing.
- Do not stamp utility, scheduled or Iris runs in this ticket. It would end unattended runs on any plugin change, and no decision covers that.
- Do not build a registry with add and release. It needs a release in every exit path of `sendChat` and of the composer take, and it buys nothing over the stamp.
- Do not implement answer 1 without the maintainer's answer. It narrows a working workflow, and Amendment 3 records the opposite choice as the session's own judgement.
- Do not try to make the reload wait for new registrations. There is no such moment in the current runtime.

## UNCERTAINTY

- Nothing was executed. The claim that R16 to R19 pass unchanged under the stamp is reasoning from the diff, not a run (NEXT INVESTIGATION 2 settles it).
- "All later requests of a chat send carry the unit's signal" is verified by reading for the recursion, the main request and the two emotion requests. IGP, memory summarisation and LLM translation were not traced; rounds 2 and 3 report IGP and `resendChat` as using the same signal.
- Whether a blocked send reports the reload error after a complete reply in every multi-request configuration was not traced; treat the wording issue in residual 6 as open copy, not as settled.
- Under answer 2, how often a host callback is pending during an ordinary send (display handlers, UI callbacks) is unknown; I did not measure or trace it.
- Whether any non-chat run reaches a plugin hook through a signal-less await is unknown (residual 3). If one is found, the same stamp at that run's start closes it, with the product cost named above.
- Size figures are estimates from reading the diff.

## Evidence (all read, none executed)

- `Agents/stages/2891/gate/plan.md`, `gate2-r1.md`, `gate2-r2.md`, `gate2-r3.md`; `Agents/mc/plugstop.md` (MC-16320 to MC-16323).
- `src/ts/plugins/pluginReload.ts` (whole file).
- `git diff` of `factory.ts`, `v3.svelte.ts`, `index.svelte.ts`, `scripts.ts`, `mcp/mcp.ts`, `request/bodyInterceptors.ts`, `request/interceptorSuppression.ts`, `request/request.ts`, `globalApi.svelte.ts`.
- `git show 66924a127:src/ts/plugins/apiV3/factory.ts` (`terminate` on the base).
- `src/ts/plugins/apiV3/v3.svelte.ts`: `unloadV3Plugin`, `loadV3Plugins`, `executePluginV3`, `stopV3PluginForSession`, the `loadPlugins` API entry.
- `src/ts/plugins/plugins.svelte.ts`: `loadPlugins`, `togglePluginEnabled`, `loadV2Plugin`; callers of `loadPlugins` by search (PluginSettings.svelte, PluginRow.svelte, bootstrap.ts, plugin import paths, the plugin API).
- `src/ts/process/activeUnits.ts` (whole file); `src/ts/process/index.svelte.ts` `sendChat`, `sendChatRecursion` and the request call sites; `src/ts/process/sendCharacterMessage.ts` (whole file); `src/ts/process/composerActions.svelte.ts` (controller creation, `processMultiCommand`, `sendCharacterMessage`, `sendChatMain`).
- `src/ts/process/triggers.ts` and `src/ts/process/scriptings.ts` model calls without a signal.
- `src/ts/plugins/tests/pluginReloadSend.svelte.test.ts` (reload helper and R10); test files that raise the counter directly or through `loadV3Plugins`, by search.
- `docs/workflow/gates.md`: size tiers, second-reject product simplification, product-restriction rule.
