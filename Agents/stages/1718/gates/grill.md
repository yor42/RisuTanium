# #1718 grill: product / error-behaviour questions (MC-778)

Settled, not re-raised: MC-10440..10443. Recommended option first.

## Designer's OQs (my view)
- OQ-1 Repeated trips (product, agree). A: retry every call, no state (rec: matches script-error behaviour, no hidden state). B: skip that script for the session after one trip. C: retry, but toast only the first trip per card per session. Note: each retry is another ~5 s freeze per send, so B/C is a real UX call. The toast is already deduped only while visible (alert.ts:455).
- OQ-2 debug.sethook bypass: NOT a product question for the user's data; it is a security/MC-175 trade-off. Rec A (accept, one-line known limitation). Confirm only because B changes Lua-visible API.
- OQ-3 "Continuous" reading: product, but answered by MC-10440 ("await time excluded"). Rec A (per synchronous stretch). Maintainer need only confirm that a handler doing 3 s + await + 3 s never trips.
- OQ-4 Extra generic error dialog for a user-built promise runaway: product (a second, scary dialog beside the toast). Rec A accept (rare; today a permanent freeze). B filter in bootstrap.ts so only the toast shows.
- OQ-5 Chunk trip carries on while other chunk errors still reject: product (inconsistent by design). Rec confirm: matches MC-10441 "carry on as with any script error". Alt: make the trip reject like a chunk error (then the send may abort, per sizing UNCERTAIN 2).
- OQ-6 Toast names character, also for module scripts and nameless runs: copy question. Rec as stated; wording per ui-copy skill. Missed detail: say whose script ("trigger script of X"), not the module.

## Missed by the designer
- M-1 stopChat set before the trip. Today the flag survives (S:1498 ORs ScriptingEngineState.stopSending), but the plan's discard clears state and chunk-trip returns stopSending:false. Options: A (rec): keep a stopChat already set before the trip, since it is an earlier write that stays (MC-10441); B: a trip always lets the send continue. Needs an explicit choice because the plan's A1 says only "no stopSending from the trip".
- M-2 Handler `return false` (the stop signal, S:1449) never happens on a trip, so a script that guards sends with return false loses the guard. Rec: accept, covered by M-1 wording; note in PR.
- M-3 Toast for button / interaction / edit-display triggers. Display/edit modes run on every render or edit, so a runaway display script would freeze ~5 s and toast on every render. Options: A (rec): same toast for all modes, relying on the visible-toast dedupe; B: toast only for send-path modes (input/output/start/button/form), silent log for display/edit; C: after a trip in an edit/display mode, skip that mode for the session (OQ-1 B scoped to render paths).
- M-4 Group chats. The name comes from the state's current char. Options: A (rec): name the character whose script tripped (the script owner); B: name the group. Also say which of several tripped cards when many fire.
- M-5 Repeated-toast dedupe is by exact text, so two different cards give two toasts, one card gives one while visible. After it clears, the next trip posts again. Rec: accept; no persistent "don't show again" (no setting, MC-10442).
- M-6 Notice reach: toast only, no detail/"disable this script" action. Rec: toast only per MC-10441; a follow-up ticket for a script-disable switch if OQ-1 B/C is rejected.
- M-7 Stray trip (callback from an earlier run) discards the engine under a later run, which then ends with no result and a toast naming a character that may no longer be current. Rec: accept, rare; or name from the engine's own captured char, not the current one (small copy-accuracy decision).
- M-8 Engine discard after trip loses in-engine Lua globals for that card/mode (rebuild on next call). Rec: accept, already true on LRU eviction and code change; confirm no card is documented to rely on it.
- M-9 Time-to-notice: toast appears only after 5 s of frozen UI (no progress/cancel). Rec: accept per MC-10440; no earlier warning.

## Dropped as already settled
Cap value, await exclusion, toast-and-continue, writes stay, always-on, overhead (MC-10440..10443).
