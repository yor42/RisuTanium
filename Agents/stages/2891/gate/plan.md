# #2891 plan: "Stop for this session" on the slow-plugin toast

Tier 1 (contained logic and UI; nothing persisted, no critical contract). Decisions: MC-9892, MC-9893, MC-16210, MC-16320 to MC-16322.

## Causes found in the source

- `SandboxHost.terminate()` clears `pendingCallbacks` without settling them, and a callback invoked after termination posts to a missing window. Either way the awaiting host code hangs. A plugin reload has the same defect today.
- An unhandled rejection opens an error dialog (`bootstrap.ts`), and menu buttons, DOM listeners and channels call plugin callbacks without a catch. The default settlement must therefore resolve, not reject.
- `undefined` is already "no change" for script handlers, body interceptors, chat output listeners and TTS hooks. It is wrong for replacers (the request loses its messages), providers and MCP callbacks.
- `loadV3Plugins` restarts every enabled plugin on any plugin change, so an unmarked stop would not last.

## Changes

1. New `src/ts/plugins/apiV3/callbackStopAnswers.ts`: a module-level `WeakMap` from callback to `(args: unknown[]) => unknown`; `answerWhenStopped(callback, answer)` and `stoppedAnswer(callback, args)` (undefined when none is set).
2. `factory.ts`: on `terminate()` every pending callback settles with `stoppedAnswer(wrapper, innerArgs)` (an answer that throws rejects); a wrapper invoked after termination settles the same way at once and posts nothing. `run()` clears the terminated flag. Settling happens after the message handler is removed and the streams are closed; one failing settlement never stops the rest. The host remembers the wrappers it made in a `WeakSet` that `terminate` does not clear, read through `ownsCallback(fn)`.
3. `v3.svelte.ts` registrations, keeping the callback identity (a plugin removes a replacer by the same function):
   - `addRisuReplacer`: first argument, unchanged.
   - `addProvider`: `{ success: false, content: language.pluginsPage.stoppedReply, noRetry: true }` (no retry on the same model; a configured fallback model still runs).
   - `registerMCP`: tool list `[]`; tool call one text content saying in English, for the model, that the tool did not run because its plugin was stopped.
4. New `src/ts/plugins/pluginSessionStop.ts`: a `SvelteMap` name to script. `markPluginStopped(name, script)`, `isPluginStopped(plugin)` (name and script both match), `keepStoppedOnly(plugins)` (drops marks with no match in the list), and a reset for tests. In memory only.
5. `v3.svelte.ts`: instances keep their `script`. New exported `stopV3PluginForSession(name)`: marks synchronously, then `unloadV3Plugin`, then removes that host's entries from `pluginEventListeners` and the DOM. Not running: does nothing and does not throw. `loadV3Plugins` calls `keepStoppedOnly(plugins)` at its start, dismisses the slow notice of every instance it unloads, and leaves stopped plugins out of both `recordPluginsStarting` and the start.
6. `pluginHealthNotice.ts`: the notifier takes a `stop` callback and posts `postUndoToast` (as `postLuaStopNotice` in `scriptings.ts` does) with the existing `slowWarning` text, action id `plugin-slow:<name>`, 10 s duration; the same id is dismissed before posting. Export `dismissSlowPluginNotice(name)`. Cooldown unchanged.
7. `PluginRow.svelte` and `Setting/Pages/PluginSettings.svelte`: when `plugin.enabled` and `isPluginStopped(plugin)`, show `language.pluginsPage.stoppedRow` as a secondary-text line, `data-part="settings-plugin-stopped"` in the row component.
8. `en.ts` `pluginsPage`: `slowStop` "Stop for this session"; `slowStopped` "Stopped \"{name}\" until the app restarts."; `slowStopFailed` "Couldn't stop the plugin."; `stoppedRow` "Stopped until the app restarts"; `stoppedReply` "The plugin that provides this model was stopped." `slowWarning` stays. The translator adds the 7 other locales.

Not changed: `enabled`, any saved data, writes already queued by the plugin (they land as on a reload today), the watchdog limits.

## Tests

- R1 factory: a pending callback settles on `terminate` (undefined by default, the set answer otherwise); a throwing answer rejects its own promise only and the others settle.
- R2 factory: a callback invoked after `terminate` settles at once.
- R3 v3 with a real `SandboxHost`: a pending replacer returns its input unchanged; a pending provider returns the failure with `noRetry`; MCP answers as above.
- R4 `processScriptFull` or the closest existing send rig: a send waiting on an `editinput` handler of a stopped plugin appends the user's text unchanged.
- R5 lifecycle: stop unloads the one plugin and leaves another running, removes its provider and its DOM listeners only; a reload does not start it or record it as starting; dropping it from the list and loading again starts it; a changed script starts it.
- R6 notice: action label present, pressing it calls stop and reports success; a rejected stop shows `slowStopFailed`; a reload dismisses the notice. Existing notifier and switch tests move to the new toast call.
- R7 `PluginRow`: the line shows only for an enabled, stopped plugin with the same script.
- Guard: existing factory, lifecycle and locale parity tests.
- Mutants: drop the settle loop; drop the after-terminate branch; drop the replacer answer; drop `noRetry`; drop the reload filter; compare the name only.

# Amendment 1 (after Gate 2 round 1, MC-16323)

Gate 2 findings F1, F2 and F3 are accepted; F4 is a known limitation.

9. F1, `src/ts/process/request/bodyInterceptors.ts`: iterate a copy of `bodyIntercepterStore`, so removing the entry being awaited does not skip the next one.
10. F2: a test that loads a plugin, lets its real host listener report `slow`, presses the toast action and finds the instance gone. It must fail when `executePluginV3` passes a callback that does nothing.
11. F3: the MCP answer says "The plugin that provides this tool was stopped before it returned a result. The tool may or may not have run."
12. MC-16323. New `src/ts/plugins/pluginReload.ts`, importing nothing from the plugin runtime:
    - a reload counter, raised synchronously at the start of `loadV3Plugins` when at least one instance is running; never raised by a Stop;
    - `PluginsReloadedError`, whose message is `language.pluginsPage.reloadEndedSend`;
    - a guard taken before a hook is called and checked after its await. When a reload began in between, it remembers the send's `AbortSignal` in a `WeakSet` and throws, also when the plugin answered by itself during the unload;
    - an assertion that throws for a remembered signal, so no retry, fallback model or tool-loop turn of the same send goes out afterwards.
13. Outgoing sites:
    - `scripts.ts`: plugin handlers of `editinput` and `editprocess` only.
    - `request.ts`: before-request replacers end with a `fail` that has `endsTurn: true`; `requestPlugin` does the same when the provider did not succeed and a reload began during its wait; an attempt that failed or threw because of the reload is neither retried nor sent to a fallback model.
    - `bodyInterceptors.ts`: the loop throws instead of logging, and the assertion runs before the loop even when no interceptor is registered. An unrelated interceptor error is still logged and skipped.
    - `mcp.ts` `callOnClient`, for `CustomPluginMCPClient` only: guard with the tool loop's signal. Whether the error is thrown or turned into a tool result, the next request of that send must not go out.
14. Incoming sites are unchanged: `editoutput`, `editdisplay`, after-request replacers, chat output listeners, TTS.
15. `en.ts` `pluginsPage.reloadEndedSend`: "Couldn't finish sending because plugins reloaded. Try again."

Tests: R8 two interceptors, stopping the awaited first still runs the second. R9 the wired toast press. R10 a reload during an `editinput` wait puts the text back in the composer and appends nothing. R11 a reload during a before-request replacer, a body interceptor, a provider and a plugin tool: no request goes out afterwards, no retry, no fallback, one error. R12 a reload during `editoutput` and an after-request replacer keeps the reply. G a reload with no waiting hook, and a Stop, end no send. R13 the row line on the older Plugins page.
Mutants: iterate the live store; no-op stop callback; never raise the counter; drop the remembered signal; apply the guard to `editoutput`.

# Amendment 2 (from the implementation of amendment 1)

16. A1: `getMCPTools` guards `getToolList` of a `CustomPluginMCPClient`, and `requestChatData` returns the ended result when the tool list was cut off by a reload.
17. A3: a send ended by a reload is also refused at `globalFetch` and `fetchNative` when its interceptors are suppressed (utility and scheduled runs).
18. A2 is refuted: `serializeArg` in the guest bridge turns only direct function arguments into callbacks, so a `tokenizerFunc` nested in the provider options never reaches the host.

Accepted deviations: D1 (`notifyBodyInterceptors` keeps an arrived reply and blocks only later requests) and D2 (a success that a tool loop built after the send was ended is reported as ended).
Tests: R14 a reload during a plugin tool list sends no request; R15 a suppressed-interceptor tool-loop follow-up is not sent. Mutants: drop each guard.

# Amendment 3 (after Gate 2 round 2)

Finding R2-F1 is accepted and replaces item 14. A reply that has arrived is still kept, but a reload during a reply-side hook wait now blocks every later request of that send, as D1 already did for `notifyBodyInterceptors`. Refusing all requests after any reload was considered and not chosen: it would also end sends in which no plugin was waiting.

19. `request.ts`: a reload during an after-request replacer calls `blockSendForReload(abortSignal)`; the reply passes through. A blank-reply fallback, a retry or a banned-character retry after it returns the ended result instead of going out.
20. `index.svelte.ts`: the same for `runChatOutputListeners`, and for every `editoutput` pass of a send. The pass's own signal is an abandon notice and not the send's signal, so the mark is made at the call site with the send's signal. A reload anywhere inside such a pass counts, because the rest of the pass then runs without the plugins.
21. No reply already written to the chat is removed or replaced by the error. The user sees at most one error for the send.

Tests: R16 after-request replacer, blank reply and a fallback model: one request. R17 an output-edit wait, and R18 a listener wait, each followed by another request of the same signal: one request, reply kept. R19 a request that throws after the send was ended is reported once and not retried (the catch conversion). A later, unrelated send works after each.
Mutants: drop each new mark; drop the check at the top of the attempt loop; drop the conversion in the catch.

Accepted deviations of Amendment 3: D3 (the speech step after a reply and its translation are marked too, because both can wait on a plugin; the whole step counts, so a reload in those seconds ends the later requests of the send even when no plugin took part) and D4 (`claimReloadReport`: a send shows the reload error once, also when several of its later requests are refused).

# Amendment 4 (after Gate 2 round 3, senior-advisor, MC-16324)

The three rejects are one defect: the mark was made where a send waits, and the places it can wait are an open list that the send's signal does not always reach. The rule moves to the reload. Direction: `advisor1.md` (its "RECOMMENDED STRATEGY", answer 1). Tier 1 has no designer step, so the session carries the advisor's design here as numbered items. This replaces Amendment 3 items 19 (except the replacer mark) and 20, and deviation D3; D4 stays.

22. `pluginReload.ts`: a weak map from a send's signal to the reload counter at its start, and one function that stamps a signal, keeps an existing stamp and can inherit a caller's. `sendBlockedByReload` is true for an explicit mark or for a stamp older than the counter. `sendEndedByReload` never reads the stamp, so an arrived reply of an uninvolved send stays a success.
23. `sendChat` stamps the unit's signal where it is created, inheriting from the caller's signal.
24. The composer's controller is stamped where it is created. After the input trigger settles and before the append, a blocked signal is refused like an `editinput` that was cut: the text returns to the composer and nothing is appended. The group composer path gives the same result.
25. `awaitReplyStep` and its eight call sites are removed. The hook-site guards stay, because utility, scheduled and Iris signals are never stamped.
26. R3-E1: the second half of the catch conversion gets a test, or is replaced by a watch local to the request.

Tests: R20 start trigger with a signal-less hook: no request, one error. R21 output trigger with auto-continue: one request, reply kept, one error. R22 input trigger: text back in the composer, nothing appended. R23 a wait with no plugin in it, then auto-continue: one request, reply kept, one error (replaces the guard "a reload with no waiting hook ends no send"). Guards: a send started after the reload completes; a Stop during the same waits ends nothing; a later send in the same chat works; through the real `loadV3Plugins`, a stamped signal is blocked after a reload with a running plugin and not after a load with none; an arrived success of an uninvolved send stays a success. R16 to R19 pass unchanged.
Mutants: never compare the stamp; stamp at the first checkpoint instead of at the start; overwrite an existing stamp; no inheritance and no composer check; the stamp also answers "ended"; raise the counter in a Stop; raise it with no running plugin; drop the check at the top of the attempt loop.

Residual gaps: a signal-less model call that a trigger or script starts after the reload is not refused; a send started while the new plugin pages are still starting runs without them, as on the base.

# Amendment 5 (after Gate 2 round 4)

Finding R4-F1 is accepted. The rule of Amendment 4 stays; what was missing is that a send's own requests without a signal (memory summaries, and model calls of triggers and Lua scripts) could not be recognised. They all carry a `subject`, and every subject built during a send keeps that send's `origin` object, also where a trigger or script rebuilds it. This also closes the first residual gap of Amendment 4.

27. The send stamps its origin object together with its signal, with the same start (inherited through the unit's signal, also in the recursion). The composer phase does the same for the origin its input trigger runs with. An origin object that outlives one send is never stamped; the send uses its own object instead.
28. `requestChatData` refuses at its existing checkpoints when the signal or `arg.subject?.origin` is blocked. No other engine or caller is changed. Summaries already made are kept as each engine keeps them today; the send shows one error and the message stays.
29. A run with an unstamped origin (utility, scheduled, Iris, a manual trigger, preview, suggestions) is not refused.

Tests: R24 each memory engine (HypaV3, HypaV2 with its retry, Supa) with several summaries and a reload during the first request: one memory request, no model request, one error, message kept. R25 a trigger and a Lua script that start a model call after the reload inside a blocked send: refused. Guards: the same calls without a reload, after a Stop, and from a manual trigger run after a reload go out; a second send with the same chat after a reload goes out.
Mutants: drop the origin stamp; drop the origin check; stamp at the first request; stamp a shared origin.

30. (from the implementation) HypaV2 and SupaMemory with an old OpenAI summary model call `globalFetch` directly. Both ask `sendBlockedByReload(undefined, subject?.origin)` before that request. Tests: R26 for both engines, each with a guard and a mutant.

Requests a blocked send can still make, accepted and listed in the PR: images and speech of an arrived reply (MC-16325); the memory engines' embedding searches, which pass no plugin step on any path; the tool follow-ups of a trigger's or script's own model call that was already running; a model call of a `/trigger` typed in the composer, or placed after `/new` or `/chat` in one command line, which is not part of a chat send.

# Amendment 6 (after Gate 2 round 5)

Findings R5-F1 and R5-F2 are accepted. The cause of all rounds is that a request which passes neither `requestChatData` nor the interceptor loop is not seen by the rule. Round 5 lists every network call a send can reach, and that list is the closed scope: each entry is refused, allowed by a ruling, or accepted below.

31. The emotion step asks `sendBlockedByReload(abortSignal)` once, before any of its three methods. All three end as the sub-model method did: the reply is kept and the reload error shows once.
32. `runImgGen`, `v2ImgGen` and the script API `generateImage` ask before the image request and take their own "generation failed" result.
33. `requestChatData` asks again after the `request` trigger, because some providers pass no interceptor (round 5, group C item 4).

Tests: R27 the three emotion methods, R28 the three image routes, R29 the request trigger with a provider that passes no interceptor; guards without a reload and for a trigger run by hand. Mutants: drop each of the five checks.

Accepted, listed in the PR, in place of the list at the end of Amendment 5:
- images and speech of an arrived reply (MC-16325), and a `/speak` line run by a trigger;
- embedding searches (memory engines, additional information, trigger and script similarity, asset names, lore recall), which pass no plugin step on any path;
- the tools of a reply whose request was already running, and the tool follow-ups of a trigger's or script's own model call that was already running;
- a model call of a `/trigger` typed in the composer, or placed after `/new` or `/chat` in one command line.
