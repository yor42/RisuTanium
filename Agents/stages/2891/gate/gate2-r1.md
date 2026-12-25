[REJECT]

# Gate 2, #2891 (branch claude/plugstop, base 66924a127, uncommitted)

## Summary
The factory settlement, the reload filter and the row work as described and their tests are real. Three open items: the stop can silently skip ANOTHER plugin's body interceptor on the waiting request (reproduced), no test covers the toast button actually stopping the plugin (mutant survives), and the MCP answer tells the model a tool "did not run" when it may have run.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge (acceptance 1 and 4), plan-level: no
`src/ts/process/request/bodyInterceptors.ts` (`forEachBodyInterceptor`, `for (const interceptor of bodyIntercepterStore)`), reached from the unload callback in `registerBodyIntercepter` (`src/ts/plugins/apiV3/v3.svelte.ts`, `bodyIntercepterStore.splice`).
- State: plugins A and B each registered a body interceptor, A first. A request is waiting on A's interceptor. The user presses Stop for A.
- Observed: the unload splices A out of the live array while the loop is at index 0. B moves to index 0, the iterator continues at index 1, and B is never called. The request is sent without B's processing (for example a redaction or rewrite plugin).
- Expected: only A's step is skipped. MC-16320 says "the plugin's step is skipped"; B was not stopped.
- Why new: on the base the pending call never settled after terminate (with no `onUnload` answering in the window), so this continuation was not reached. The diff settles it, which makes the skip reachable.
- Evidence: scratch probe P1 with the real `SandboxHost`, real `runBodyInterceptors` and a `$state` store: `P1 other plugin invocations 0 store length 1`, assertion `expected +0 to be 1`. Iterating `[...bodyIntercepterStore]` in the scratch copy made P1 pass.
- Closure: a test with two plugins' interceptors where stopping the pending first one still calls the second. Note the Gemini `notifyBodyInterceptors` path uses the same loop.
- Script handlers, replacers and chat listeners are Sets, and TTS hooks are copied, so deleting the current entry does not skip the next one there.

### F2. SUBSTANTIVE, verification-gap, fix-in-this-PR, plan-level: no (Tests R5/R6)
`src/ts/plugins/apiV3/v3.svelte.ts`, `executePluginV3`: `pluginHealthNotifier(plugin.name, () => stopV3PluginForSession(plugin.name))`.
- Mutant M9 replaces the callback with `async () => {}`. `v3.sessionStop`, `v3.lifecycle` and `pluginHealthNotice` all still pass (55/55).
- With that defect, pressing "Stop for this session" reports "Stopped ... until the app restarts" while the plugin keeps running, which fails acceptance 1.
- Every test of the button uses a fake `stop`; every test of `stopV3PluginForSession` calls it directly.
- Closure: a test that loads a plugin, drives its heartbeat to `slow` (or invokes the listener the real host was given), activates the toast and asserts the instance is gone. It must fail under M9.

### F3. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: yes (Changes item 3)
`src/ts/plugins/apiV3/v3.svelte.ts`, `registerMCP`: `answerWhenStopped(callTool, ...)` returns "The tool did not run because the plugin that provides it was stopped."
- A pending call has already been posted to the plugin page (`INVOKE_CALLBACK`; R3 itself asserts `invoked() === 2` before stopping). The page runs it at once.
- State: the tool is mid-request with a side effect (sends, writes, posts) when the user presses Stop, or when any plugin change reloads plugins.
- Wrong outcome: the model is told it did not run, so it may tell the user so or call an equivalent again, duplicating the effect.
- Closure: the text for a pending call does not claim the tool did not run (for example that the plugin was stopped before returning a result, so the outcome is unknown). The "did not run" wording is true only for a call made after termination.

### F4. EDITORIAL, known-limitation
`src/ts/plugins/apiV3/pluginHealthNotice.ts`: `postUndoToast` posts an `undo`-kind entry. In `toastHost.admit`, with three toasts shown and none a timed plain one (for example two sticky errors and a real Undo), the unsolicited slow warning evicts the user's pending Undo. The old `alertToast` (info) would have queued. Narrow; `postLuaStopNotice` already behaves this way per the plan. Traced, not executed.

## Maintainer questions
- A plugin reload while a send waits on a hook: before, the send hung; now it goes out, and because the reload has removed every registration, the other plugins' remaining replacers and script handlers are skipped for that request. Probe P2: loop finished, 1 replacer run, the second plugin's replacer invoked 0 times. MC-16320 covers only Stop. This is not counted as a finding (the base could skip the same way when an `onUnload` answered inside the 1 s window), but a filter plugin being bypassed on an ordinary reload is a product choice nobody has made.

## Non-blocking improvements
- The `dismissSlowPluginNotice` before the unload in `loadV3Plugins` is unguarded: removing it passes (M7).
- The added line in `src/lib/Setting/Pages/PluginSettings.svelte` has no test (M8 passes, though only the session-stop file was run for it; no test in the diff touches that page).
- A provider stream cut by a stop errors with "Sandbox terminated" from `closeActiveStreams`, not `stoppedReply`, and `composerSend` does not catch it. It ends with an error as acceptance 2 asks, and switching a plugin off mid-stream already did this. Reasoned from source, not executed.
- On an ordinary reload a waiting provider call now ends with "The plugin that provides this model was stopped."

## Implementer claims checked
- "A stopped plugin's mutation observers are not disconnected": this is wrong. `createMutationObserver` queues `observer.disconnect()` as an unload callback, so the stop disconnects them.
- Listed mutants: I re-ran the settle loop one against R4 (fails, as it should). Own mutants M1 to M5 (DOM removal, mark after await, record all plugins, no `keepStoppedOnly`, no MCP list answer) each fail the named test. M7, M8 and M9 survive (above).
- Line endings: CRLF in the working tree for all changed and new source files; index is LF (autocrlf).
- localeParity (not run by the implementer): passes.

## Checked with no finding
- After-terminate settlement and no post; per-callback try/catch; answers resolve rather than reject.
- Provider `noRetry` in the request loop: no same-model retry, fallback still runs.
- Stop overlapping a reload: the mark is set before the first await (M2 proves the test catches it).
- DOM listener removal is per host; a delayed key listener of a stopped plugin posts nothing (probe P3 passed).
- Copy: button, result, failure, row and reply strings match their controls in en and ko; other locales checked only for presence and parity.
- One function registered for two purposes shares one stopped answer (last registration wins). Contrived, no realistic wrong outcome found.

## Commands and results
All `node node_modules/vitest/vitest.mjs run ... --maxWorkers=2`, one run at a time, with at least 9 GB free.
- factory.stop, v3.sessionStop, stoppedPluginSend, PluginRow.stopped, pluginHealthNotice: 5 files, 21 passed.
- pluginWatchdog, v3.lifecycle, factory.watchdog, factory.bridge plus one more file picked by glob: 5 files, 197 passed.
- localeParity, PluginRow.alias: 2 files, 12 passed.
- Scratch probes P1 to P3 and mutants M1 to M9: as above.

## Limitations
- `pnpm check`, svelte-check, build and the full suite were not run (per the brief).
- Not run on a device; iframe behaviour is jsdom with a mocked `postMessage`.
- The R tests were not run against the base tree.

## Artifacts left (outside the repository)
`C:\Users\yoonc\AppData\Local\Temp\plugstop-g2-scratch\` (copies of src, configs, patches, util, `mut.py`, `append.ts`, and a `node_modules` junction to the worktree's; I did not delete the junction, so remove it as a link only). No repository file or index change.
