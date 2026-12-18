# C2 Quick Chat compact presentation: plan revision 2 (#2239, campaign #2150)

## Summary
- Revision after Gate 1 round 1 [REJECT] (C:\Users\yor42\AppData\Local\Temp\risu-c2quick\GATE1-r1.md). Base: worktree c2quick = origin/main 8b8335347 + untracked Agents/mc/c2quick.md and Agents/stages/2239/. Tier 2. Replaces Agents/stages/2239/PLAN.md in full.
- Mechanism unchanged: the Rust shortcut handler stays reveal-only and then emits the unit event `risu-quick-chat`; two Rust commands `quick_chat_compact_enter()` / `quick_chat_compact_leave(minimize)` own all geometry; no capability change.
- F1: Open full chat now also resets `PlaygroundStore` to 0 and names every close call; T6 is split per underlying screen, plus a render-level row.
- F2: Escape moves from the compact root to a window capture listener live only while compact is shown; the compact layer registers as the topmost pattern shell (so sheets, drawers and dialogs left open underneath stand down for keys and focus); the root gets `tabindex="-1"`; hotkey.ts stops closing Settings while compact is shown. Tests run against the real `initHotkey` listener with click-then-Escape and body-focus cases.
- F3: the default assistant is bound whenever the open Hybrid conversation is empty, unlocked and unbound after entry, switched or not (the orchestrator's reading).
- F4: boot order is now deterministic (leave, maximize, then `changeFullscreen`); T7 covers a slow leave. F5: Settings closes with `settingsOpen.set(false)`. F6: one Risks line.
- New open product question Q5 (welcome flow / Custom GUI menu underneath); everything else can be implemented now.

## Requirements and scope
In scope (CAMPAIGN-MAP C2, MEMQC-SIZING 7.3/7.6 row C2, spec section 6, rulings MC-13110..13117, MC-12852/12853):
- R1 Press shows the compact view of the open Hybrid conversation (engine `utilityConversation.mode === 'hybrid'`, empty or not). Otherwise `enterUtilityMode('hybrid', confirm)` with the existing ask (utilityConversation.svelte.ts:2027-2046). After a successful entry, if the conversation is Hybrid, has no turns, is unlocked (`isUtilityWorkspaceLocked()` false, :372-374) and has `assistantId === null`, bind `defaultAssistant()?.id` (assistantModel.ts:95-98) through `setUtilityAssistant` (:401-413); no default assistant means it stays unbound. Never selection UI. A repeated press while compact only focuses the composer (MC-13110).
- R2 Escape or the compact close button restores prior bounds, maximized state, fullscreen state and the full layout, then minimizes. The run continues (MC-13111). Escape is honoured wherever focus is (body, root, composer), never acts on the screens underneath, and yields to a covering alert or task shown over compact.
- R3 First compact 420x640 logical (inner size), centered in the work area of the window's current monitor; after that the last user bounds, clamped to the work area (MC-13112).
- R4 Compact composer: Enter sends, Shift+Enter newline, no send while IME composition is active. The full composer is unchanged (Send button only) (MC-13113, UtilityScreen.svelte:587-599).
- R5 Compact shows assistant identity, recent turns (plain text, policy of UtilityScreen.svelte:472-473), input, Send/Stop (`stopUtility`), `AllowanceChip`, Open full chat and dismiss (spec 6).
- R6 Drop `minHeight` from tauri.conf.json (MC-12853); keep `minWidth` 300.
- R7 A page reload while compact must not leave Rust believing it is compact; boot leaves compact, then maximizes, then reconciles fullscreen.
- R8 (MC-13114) a slash line is not sent; the text stays and a note says commands work in the full chat. R9 (MC-13115) Hybrid hidden or Utility unavailable (`hybridEntryVisible`, hybridEntry.ts:25-27): reveal only. R10 (MC-13116) a covering alert or task shown at press: reveal only. R11 (MC-13117) Open full chat closes Settings, Studio (its field flush still runs), the grid and Playground, leaves an RP chat, then shows Hybrid with the same conversation and draft.
Out of scope: C3 approval hand-off (`leaveCompact('full')` stays exported as its seam), second window, tray, launch at login, Android/web, bounds across restarts, exit semantics.

## Approach and stages
One PR, two stages built in order; each stage has its own tests.

Stage 1, native (Rust), unchanged from round 1 (Gate 1 confirmed the premises and the ordering):
- New `src-tauri/src/quick_chat_window.rs`, shaped like quick_chat_shortcut.rs: commands exist on every target and answer `unavailable` off desktop; `imp` is `#[cfg(desktop)]`.
  - Static `COMPACT: Mutex<State { prior: Option<Prior>, last: Option<LastCompact> }>`, poison recovery as quick_chat_shortcut.rs:136-138. `Prior { outer_pos: Physical, inner_size: Physical, maximized, fullscreen }`; `LastCompact { outer_pos: Physical, inner_logical: Logical }`.
  - Trait `CompactWindow` (getters is_fullscreen, is_maximized, is_minimized, outer_position, inner_size, outer_size, current_monitor, available_monitors; setters set_fullscreen, unmaximize, maximize, minimize, unminimize, set_position, set_size, set_focus) for `WebviewWindow<R>`; a fake in tests, as `Revealable`.
  - Pure `clamp(outer_pos, inner, frame, work_area)`, frame = outer_size - inner_size (set_size is inner, set_position outer: tauri-runtime-wry 2.12.5 lib.rs:3420-3437); `center(inner, frame, work_area)`; `monitor_containing(point, monitors)`.
  - enter: (1) prior Some: only set_focus, return. (2) unminimize if minimized. (3) fullscreen: set_fullscreen(false). (4) then read maximized; if true unmaximize. (5) read outer_position + inner_size as Prior. (6) target = last (scaled by the monitor containing it, fallback current) clamped, else 420x640 logical x current scale, centered. (7) set_position then set_size. (8) set_focus. (9) store Prior. Each step logs and continues (quick_chat_shortcut.rs:416-430).
  - leave(minimize): prior None: no calls, Ok. Else record `last` only when not minimized, maximized or fullscreen; unmaximize if maximized; clamp prior to the monitor containing its center; set_position, set_size, maximize if prior.maximized, set_fullscreen(true) if prior.fullscreen, minimize last if asked; clear prior.
  - Errors `WindowError { NoWindow, Unavailable }` serialized `{kind}` like ShortcutError.
- quick_chat_shortcut.rs: `pub(super) fn on_press(window, notify)` = reveal then notify; the `Adapter::register` handler (:353-357) emits `QUICK_CHAT_EVENT = "risu-quick-chat"` with `()`. Module doc (:1-3) updated. Single-instance callback (lib.rs:935-941) stays reveal-only.
- lib.rs: `mod quick_chat_window;` and two entries in `generate_handler!` (:992), not cfg-gated. tauri.conf.json: delete `"minHeight": 500` (:71).

Stage 2, page (TS/Svelte):
- New `src/ts/quickChat/compactNative.ts`: `compactEnter(call)`, `compactLeave(call, minimize)` on the `NativeCall` seam (shortcutNative.ts:8,61); exports `QUICK_CHAT_EVENT`.
- New leaf `src/ts/quickChat/compactLayer.ts` (imports nothing app-side): `compactLayerShown(): boolean` and `setCompactLayerShown(v)`. Read by hotkey.ts; written only by the controller.
- New `src/ts/quickChat/compactController.svelte.ts`: `createCompactController({ call, listen, isDesktop, enterHybrid, openFull, coveringShown })`, `$state({ shown, busy })`.
  - `onPress()`: busy: ignore. shown: `focusComposer()`. Else: Q2 guard (R9), covering guard `coversPage(get(alertStore).type) || taskShown()` (alertEscape.ts, alertTask.svelte.ts; the same predicate AlertInertScope.svelte:15 uses) (R10), Q5 guard (pending). Then `enterQuickChatConversation()`; declined stops (window stays revealed full). Then `compactEnter`; failure stays full. Then `show()`.
  - `show()`: blur `document.activeElement` when it lies outside the compact root (so a chain field commits on its own blur before the chain goes inert), `shown = true`, `setCompactLayerShown(true)`, `registerShell(token)` (patternFocus.ts:204; no element, so Sidebar's onShellOpen at Sidebar.svelte:200-205 does not close an overlay sidebar), `window.addEventListener('keydown', onCompactKey, true)`, then focus the composer.
  - `hide()`: the reverse: remove the listener, release the shell, `setCompactLayerShown(false)`, `shown = false`. Idempotent.
  - `onCompactKey(ev)`: acts only on `ev.key === 'Escape'`. If a covering alert or task is shown: return untouched (hotkey.ts:117-134 and :357-371 answer the alert). If `ev.isComposing || ev.keyCode === 229`: return untouched (the IME takes it; hotkey's Settings close is gated, below). Else `preventDefault`, `stopPropagation`, `stopImmediatePropagation`, and `dismiss()` unless `ev.repeat`.
  - Listener ordering (REOPENED): `captureKeydown` is registered on window capture at `initHotkey()` (hotkey.ts:110, called at main.ts:53 at module load), so it runs first; it only records the blocked state and stops repeated Enter/Space on controls (hotkey.ts:53-64), never Escape. Shell listeners of sheets/drawers/dialogs mounted earlier (ShellSheet.svelte:208-218, HomeDrawer.svelte:88-98, CharacterLogDialog, PromptDiffModal, RealmPopUp ...) also run before ours but return at `!isTopmostShell(token)` because compact registered last (patternFocus.ts:220-222); their `watchFocus` and `trapTab` stand down for the same reason (patternFocus.ts:172-186). Our stopPropagation at window capture keeps the event from document (hotkey.ts:111) and from window bubble listeners (Sidebar.svelte:165-170).
  - `dismiss()`: `hide()`, then `compactLeave(true)`. `openFull()`: `hide()`, `compactLeave(false)` (rejection logged), then `openFull` navigation (below). `leaveCompact(kind)` exported for C3.
  - `start()` registers `listen(QUICK_CHAT_EVENT, onPress)`; called beside `startQuickChatShortcut` at bootstrap.ts:509-511. A press before this listener exists only reveals (C1 fallback, accepted).
- Open full chat navigation (R11, F1, F5), new `openFullChat()` in hybridEntry.ts, in this order: `settingsOpen.set(false)` (stores.svelte.ts:53; the raw close hotkey.ts:375 and Sidebar.svelte:68/296 use; NOT `settingsShellEscape`, whose handler runs `settingsShellBackStep`, which closes only a search or a sub-level or goes to the phone index first, settingsNavigation.ts:49-63, 98-102); `closeStudio()` (studioScreen.svelte.ts:223-226; its `studioOpen.set(false)` flushes the Studio fields with 'leave', studioOpen.ts:9-15, which is Studio's unsaved-change step MC-13117 keeps; NOT `leaveStudio`, which may reopen Settings, studioBack.svelte.ts:55-64); `charGridOpen.set(false)` (charGridOpen.ts:6, App.svelte:327); `PlaygroundStore.set(0)` (stores.svelte.ts:69; DefaultChatScreen.svelte:657-659 renders UtilityScreen only at 0; ShellSidebar.svelte:591 and Sidebar.svelte:279 precedent); `selectedCharID.set(-1)` (PlusSheet.svelte:323 precedent; the chat stays saved); `openUtilityScreen()` (hybridEntry.ts:51-53).
- hybridEntry.ts: `enterQuickChatConversation()` lazy-imports the engine like `openUtilityEntry` (:33-43), runs `enterUtilityMode('hybrid', () => alertConfirm(language.utility.newConversationConfirm))`, and on true applies the R1 binding rule (no "just switched" condition).
- hotkey.ts Escape block (:372): `if(get(settingsOpen) && !compactLayerShown())`. This covers an alert answered by Escape over compact and a composing Escape, which otherwise run `settingsOpen.set(false)` under the compact layer. The `alertStore.set` close at :370 is unchanged.
- bootstrap.ts: at :144 replace `appWindow?.maximize()` with `const bootWindow = maximizeAtBoot(appWindow, call)`; immediately before `await changeFullscreen()` at :245 add `await bootWindow`. `maximizeAtBoot` never rejects: with no window it resolves at once with no IPC; else `compactLeave(false)` (rejection logged), then `maximize()` (rejection logged), then resolves. Final order on every boot: leave, maximize, `changeFullscreen` (util.ts:376-388 reads `isFullscreen` and reconciles to `db.fullScreen`), so the DB fullscreen setting always wins over a restored prior.
- New `src/lib/Utility/utilityDraft.svelte.ts` (`utilityDraft = $state({ text: '' })`); UtilityScreen replaces its local `draft` (:87).
- New `src/lib/QuickChat/QuickChatCompact.svelte`: `role="dialog" aria-modal="true" tabindex="-1"`, `fixed inset-0`, theme tokens only; header (assistant name via `findAssistant`, fallback `language.utility.titleHybrid`; `AllowanceChip`; Open full chat; close), last 10 turns plain text with waiting/stopped/failed states from `language.utility.*`, textarea `bind:value={utilityDraft.text}` whose `onkeydown` sends on Enter with no Shift/Ctrl/Alt/Meta and `!isImeComposing(event)` (src/ts/ime/compositionGuard.ts:2). No root `onkeydown` Escape (the controller's window listener owns it). `send()`: `parseUtilityLine` (R8), `sendUtility(utilitySelection.presetId, text)`, refused keeps text (UtilityScreen.svelte:297-305). `holdUtilityQuestions(alertConfirm)` at init (utilityQuestions.svelte.ts:45-47).
- App.svelte: inside the first `AlertInertScope` (:222-351) wrap the screen chain in `<div style="display: contents" inert={controller.shown}>` (pattern :344) and render `{#if controller.shown}<QuickChatCompact/>{/if}` after it, still inside the scope. Mounted only while shown, so an inert set that an underlying HomeDrawer took at its open (homeLayer.ts:2-13 via HomeDrawer.svelte:83) never includes it. AlertComp/ToastHost (:355-426) stay above.
- areaParts.ts census names `quick-chat-compact`, `-turns`, `-input`. en.ts + 7 locales (translator; ui-copy rules): `quickChatCompactLabel`, `quickChatOpenFull`, `quickChatClose`, `quickChatComposerHint`, `quickChatCommandsInFull`.

## Expected files
New: src-tauri/src/quick_chat_window.rs; src/ts/quickChat/compactNative.ts, compactLayer.ts, compactController.svelte.ts (+ tests); src/lib/QuickChat/QuickChatCompact.svelte (+ tests); src/lib/Utility/utilityDraft.svelte.ts.
Changed: src-tauri/src/quick_chat_shortcut.rs, src-tauri/src/lib.rs, src-tauri/tauri.conf.json, src/ts/bootstrap.ts, src/ts/hotkey.ts (one gate), src/lib/Utility/hybridEntry.ts, src/lib/Utility/UtilityScreen.svelte, src/App.svelte, src/ts/themePack/areaParts.ts, src/lang/en.ts + 7 locales, src/ts/tauriCapabilities.test.ts.
Not changed: src-tauri/capabilities/*.json, Cargo.toml/Cargo.lock, package.json, patternFocus.ts, settingsNavigation.ts, studio modules.
Estimate: about 680 LOC application (Rust 260, TS/Svelte 390, copy 30), about 950 LOC tests.

## Invariants and compatibility
- S1 No capability JSON change; the page gains no window setter or global-shortcut permission (core:window default is getters only; migrated.json:10-11 grants maximize and set-fullscreen only).
- S2 The shortcut handler carries no payload; the page receives only the unit event; a page self-emit equals calling the enter command.
- S3 The new commands take no geometry from the page.
- W1 One conversation owner (`utilityConversation` via `sendUtility`/`stopUtility`). W2 Dismissing never stops or alters a run. W3 The full composer keeps Send-button-only sending.
- W4 The underlying chain stays mounted and unchanged while compact is shown and after dismiss: no key reaching compact (Escape from any focus, a composing Escape, an Escape that answers an alert over compact, Tab) closes or changes Settings, Studio, a sheet, a drawer or a dialog underneath.
- W5 While shown, compact is the topmost pattern shell; on hide, its shell entry and window listener are gone, so underlying shells resume.
- No persisted data or format change; bounds stay device-local and out of `.bin`/`.rtb` (MC-175/223/350 untouched). Android/web: commands answer `unavailable`; the controller starts only when `isTauriDesktop`.

## Acceptance scenarios
A1 Press from any full screen with the open conversation in Hybrid: about 420x640 logical, centered in the work area, compact shown.
A2 Press with a locked Utility conversation: the existing confirm in the full window; declined changes nothing; accepted gives an empty Hybrid with the default assistant bound, then compact.
A2b Press with an empty, unlocked, unbound Hybrid already open (e.g. restored at boot): no confirm, default bound, compact. An empty Hybrid with an assistant bound, or a Hybrid with turns: binding unchanged.
A3 Repeat press while compact: focus only, bounds unchanged, no second run.
A4 Escape or close: prior bounds, maximized and fullscreen restored, the prior full screen shown unchanged (including Settings with an open search, a sheet or a drawer), then minimized; a live run keeps streaming and saves once. Holds after a click on non-focusable compact content and with focus on body.
A4b An alert over compact answered with Escape: the alert closes, compact and Settings underneath stay. A composing Escape changes nothing.
A5 Stop in compact cancels the same run.
A6 Open full chat from each underlying screen (Playground, Settings, Studio, grid, RP chat, Home): window restored (not minimized), the Hybrid screen shows the same conversation and draft; Studio fields flushed.
A7 Second compact after a user resize/move: those bounds, clamped. A8 User maximizes compact, then Escape: prior restored, last not overwritten.
A9 Enter sends, Shift+Enter newline, Enter or Escape during IME composition does neither. A10 Reload while compact: boot leaves compact, maximizes, then the DB fullscreen setting applies. A11 Cap or delete-oldest question during a compact run is shown and answerable. A12 Height drags below 500 px.
A13 Tab moves between compact controls while a sheet is open underneath.

## Required tests
Every "NEW RULE" row is DESIGNED, NOT DEMONSTRATED: its red-before-green comes from the named mutant against an implementation lacking that one rule, not from an import failure on the base. Escape rows use the real `initHotkey()` with the harness of src/ts/hotkey.settingsEscape.test.ts (built like the real producer, MC-329).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| RW1 | clamp: fits, oversize shrinks, off-edges moved in, negative multi-monitor coords, frame counted | NEW RULE | M4 | pure Physical rects |
| RW2 | first compact 420x640 logical at 1.0 and 1.5, centered in work area | NEW RULE | M5 | FakeWindow, taskbar-offset work area |
| RW3 | enter from maximized: unmaximize, read, set_position, set_size, set_focus | NEW RULE | M1 | FakeWindow log |
| RW4 | enter from fullscreen over maximized; leave re-maximizes then re-fullscreens | NEW RULE | M2 | FakeWindow |
| RW5 | repeat enter: only set_focus | NEW RULE | M7 | FakeWindow |
| RW6 | leave(true): last logical, restore, maximize, minimize last; cleared | NEW RULE | M3 | FakeWindow |
| RW7 | leave while user-maximized: unmaximize first, last kept | NEW RULE | M6 | FakeWindow |
| RW8 | leave without enter: zero calls | NEW RULE | M8 | FakeWindow |
| RW9 | second enter uses last clamped; removed monitor falls back | NEW RULE | M4/M9 | 2 then 1 monitors |
| RW10 | failed step still runs the rest | NEW RULE | M10 | failing FakeWindow |
| RW11 | on_press: reveal then notify once; rt9 stays | regression reproducer on 8b8335347 (handler never notifies); DESIGNED, NOT DEMONSTRATED; weak (seam absent on base), declared | M11 | FakeWindow + counter |
| RW12 | commands with no main window answer NoWindow | compatibility guard (passes after only) | none | mock_builder as rt11 |
| T1 | press, mode hybrid: no confirm, enter invoked, shown | NEW RULE | M12 | fake call/listen |
| T2a | locked Utility: confirm once; no: no invoke; yes: hybrid, default bound, invoke | NEW RULE | M13 | synthetic DBState assistants |
| T2b | already Hybrid, empty, unlocked, unbound, default exists: no confirm, default bound | NEW RULE | M42 | same |
| T2c | empty Hybrid with another assistant bound: unchanged; Hybrid with turns: unchanged | NEW RULE | M14, M43 | same |
| T2d | no default assistant: stays unbound, compact still shown | NEW RULE | M44 | same |
| T3 | press while shown focuses only; two presses during a pending confirm: one confirm | NEW RULE | M15 | deferred confirm |
| T3b | covering alert or task shown at press: no enter IPC, not shown (R10); hybridEntryVisible false: same (R9) | NEW RULE | M45 | alertStore 'ask'; taskShown |
| T4 | enter IPC rejects: shown stays false, no shell registered | NEW RULE | M16 | rejecting call |
| T5 | dismiss: hidden, then leave(true); runId kept; stopUtility not called | NEW RULE | M17 | running engine seam |
| T6a | openFull from Playground (PlaygroundStore 2): store 0, utilityOpen true | NEW RULE | M32 | real stores |
| T6b | openFull from Settings with the search open and a registered shell back handler: settingsOpen false in one call; the handler not called | NEW RULE | M33 | settingsSearchState open; setShellBackHandler spy |
| T6c | openFull from Studio: studioOpen false; a registered Studio field flushed with 'leave'; settingsOpen not reopened when settingsReturn set | NEW RULE | M34 | fieldFlush registry entry; studioScreen.settingsReturn |
| T6d | openFull from grid: charGridOpen false | NEW RULE | M35 | real store |
| T6e | openFull from RP chat: selectedCharID -1 | NEW RULE | M36 | real store |
| T6f | openFull from Home: leave(false) called (not true) before navigation; same conversationId; utilityDraft.text kept; navigation still runs when leave rejects | NEW RULE | M18 | rejecting call variant |
| T7 | maximizeAtBoot: with a deferred leave, maximize is not called until leave resolves; the returned promise settles only after maximize settles; leave rejects: maximize still runs; maximize rejects: promise resolves; no window: neither, resolves | regression reproducer on base for the order half (base issues maximize with no leave); DESIGNED, NOT DEMONSTRATED; weak (seam absent on base), declared | M19, M46 | fake window + deferred call |
| T8 | show(): a focused input outside the compact root receives blur before the chain wrapper is inert | NEW RULE | M47 | jsdom input with blur spy |
| C1 | Enter sends once; Shift+Enter, isComposing, keyCode 229, Ctrl+Enter do not | NEW RULE | M20, M21 | mount, keydown |
| C2a | real initHotkey, Settings open, compact shown, focus on body: Escape on body dismisses (leave(true)); settingsOpen still true | NEW RULE | M22, M37 | hotkey.settingsEscape harness |
| C2b | root has tabindex -1: `root.focus()` makes it activeElement (the click-then-Escape path); Escape on root: same result as C2a | NEW RULE | M41 | same |
| C2c | composing Escape (isComposing, then keyCode 229) on the textarea: compact stays, settingsOpen stays true | NEW RULE | M23, M39 | same |
| C2d | 'normal' alert over compact, Escape: alert cleared, compact shown, settingsOpen true | NEW RULE | M38, M39 | alertStore normal |
| C2e | a shell registered before compact (listener shaped like HomeDrawer.svelte:88-98, real registerShell/isTopmostShell): Escape dismisses compact, the shell's close not called | NEW RULE | M40 | real patternFocus |
| C2f | after dismiss, the same Escape reaches the document handler again (settingsOpen closes) and hasOpenShell() is false | NEW RULE | M48 | same |
| C3 | Stop shows while running and calls stopUtility | NEW RULE | M24 | |
| C4 | `<b>x</b>` renders as text; assistant name shown | compatibility guard (same policy as UtilityScreen; passes before and after for UtilityScreen) | none | |
| C5 | compact mounted: heldUtilityPrompts() non-null; null after destroy | NEW RULE | M25 | |
| C6 | slash line not sent, note shown, text kept | NEW RULE | M26 | |
| C7 | UtilityScreen: draft survives unmount/remount; Enter still inserts a newline | regression reproducer for the remount half on base (local draft lost); Enter half compatibility guard; DESIGNED, NOT DEMONSTRATED | M27 | existing UtilityScreen harness |
| C8 | App: shown makes the chain wrapper inert and mounts the layer; hidden unmounts it | NEW RULE | M28 | |
| C10 | DefaultChatScreen with PlaygroundStore 2 and selectedCharID -1: after openFullChat(), UtilityScreen is rendered, not PlaygroundMenu | NEW RULE | M32 | harness of HomeShell.utility.svelte.test.ts / DefaultChatScreen.themeGate.svelte.test.ts |
| C11 | shell registered before compact with real trapTab: Tab from the composer is not prevented and focus is not moved into the inert shell | NEW RULE | M40 | real patternFocus |
| G1 | tauri.conf.json has no minHeight, minWidth 300 | regression reproducer on base (minHeight 500 present); DESIGNED, NOT DEMONSTRATED | M29 | real file |
| G2 | no capability grants the five window setters | compatibility guard (passes before and after) | M30 | real capability files |
| G3 | both commands in generate_handler; event name equals TS `QUICK_CHAT_EVENT` | compatibility guard (passes after only) | M31 | real lib.rs, as nativeReplyCommands.test.ts:44 |
Existing suites that must stay green: src/ts/hotkey.settingsEscape.test.ts, hotkeyEscape.test.ts, hotkey.coveringAlertKeys.test.ts, src/lib/keyListenersUnderAlert.svelte.test.ts (the hotkey.ts gate is a no-op while compact is hidden).
Commands: `cargo test --lib --locked quick_chat` (src-tauri); targeted vitest for quickChat, QuickChatCompact, UtilityScreen, hybridEntry, DefaultChatScreen, App, hotkey*, tauriCapabilities, themePack census, locale parity; `pnpm check`.

## Mutants to kill
M1 skip unmaximize before reading Prior (RW3). M2 read maximized before leaving fullscreen (RW4). M3 minimize before restore (RW6). M4 clamp with inner extents (RW1, RW9). M5 default size not scaled (RW2). M6 record last while maximized (RW7). M7 repeat enter re-saves Prior (RW5). M8 leave without Prior sets size (RW8). M9 no monitor fallback (RW9). M10 `?` early return on a step error (RW10). M11 notify before reveal, or none (RW11). M12 enter not invoked when already hybrid (T1). M13 confirm skipped when locked (T2a). M14 default bound onto a conversation with turns (T2c). M15 busy guard removed (T3). M16 shown set before the IPC result (T4). M17 dismiss calls stopUtility (T5). M18 openFull minimizes, or skips navigation on leave rejection (T6f). M19 maximize before leave (T7). M20 IME check removed (C1). M21 Shift+Enter sends (C1). M22 no stopPropagation on Escape (C2a). M23 composing Escape dismisses (C2c). M24 Stop calls another function (C3). M25 no holdUtilityQuestions (C5). M26 slash line sent (C6). M27 UtilityScreen keeps a local draft (C7). M28 wrapper not inert (C8). M29 minHeight restored (G1). M30 a capability adds core:window:allow-set-size (G2). M31 command entry cfg-gated or removed (G3).
New: M32 openFull omits `PlaygroundStore.set(0)` (T6a, C10). M33 openFull closes Settings through `settingsShellEscape` (T6b). M34 openFull omits `closeStudio`, or uses `leaveStudio` (T6c). M35 omits `charGridOpen.set(false)` (T6d). M36 omits `selectedCharID.set(-1)` (T6e). M37 Escape handled only by a root `onkeydown` (C2a body case). M38 compact listener ignores the covering-alert check (C2d). M39 hotkey.ts Settings close not gated by `compactLayerShown()` (C2c, C2d). M40 compact not registered as a shell (C2e, C11). M41 root without tabindex -1 (C2b). M42 default bound only when the mode was switched (T2b). M43 default bound over an already bound assistant (T2c). M44 `setUtilityAssistant(undefined/null)` attempted or compact refused when no default exists (T2d). M45 covering or visibility guard removed (T3b). M46 `maximizeAtBoot` resolves before maximize settles (T7). M47 no blur before inert (T8). M48 hide() leaves the listener or shell registered (C2f).
Accepted survivor: removing `await bootWindow` before `changeFullscreen` in bootstrap.ts is not killable by a unit test without mounting `loadData`; Gate 2 diff review and PC9b cover it.

## Risks and trade-offs
- Visible flash on press from minimized: reveal (C1) restores the maximized window, then enter shrinks it. Accepted; PC row records it.
- WebView2 may throttle a minimized page; generation continuing is asserted only by PC4. `backgroundThrottling` is UNVERIFIED for WebView2; not added without a failing PC4.
- Narrow width flips `DynamicGUI` (stores.svelte.ts:20) under the hidden chain. With compact registered as a shell, a layout re-evaluation can also close an open overlay sidebar (Sidebar.svelte:182-186). Layout otherwise restores on dismiss; PC7/PC9 watch for a reset sidebar.
- Registering compact as a shell holds a modal layer (patternFocus.ts:206), so toast timers pause while compact is shown; toasts finish after dismiss. Shortcut keys gated by `hasOpenShell()` (shellJumpKeys.ts:65,105; shellSidebarKeys.ts:48,73; ChatShell.svelte:954) stand down while compact is shown, which narrows the round-1 "document hotkeys act on the hidden chain" risk; the remaining document hotkeys (hotkey.ts:136-348) still fire, accepted for C2.
- Window-capture listeners active only mid-drag (Scrubber, dragSession, listDrag, GreetingCards, railBinding) can still act on Escape if a drag is in progress at press time. Not reachable by normal use; not guarded.
- Overlays in the second AlertInertScope (App.svelte:360 onward, e.g. Realm pop-ups) render above compact if already open at press. Not guarded in C2.
- Boot: on a reload while compact with fullscreen on, leave re-sets fullscreen and the boot then calls maximize on a fullscreen window before `changeFullscreen` reconciles (INFERRED harmless; PC9b verifies).
- F6: if the confirm is accepted (a fresh Hybrid created) and `compactEnter` then fails, the window stays full with the new conversation and no Hybrid screen shown. Accepted; one line in the PR body.
- Unmaximize-then-read assumes synchronous restore geometry on Win32 (INFERRED); PC1/PC2 verify.
- F3 trade-off: a user who explicitly unbound the assistant in an empty Hybrid gets the default bound on the next press; the conversation is still unlocked, so they can change it.
- Gate 2: the shortcut handler is C1's opus-reviewed boundary; the change is one unit emit. A fresh native reviewer with S1-S3 and W4/W5 named. Not a critical contract (Gate 1 (i) agrees).

## Finding dispositions
Changes from round 1:
- F1 ADDRESSED. `PlaygroundStore.set(0)` added to the Open full sequence, with every close call named and ordered (Approach, "Open full chat navigation"). T6 split into T6a Playground, T6b Settings, T6c Studio, T6d grid, T6e RP chat, T6f Home/common; C10 adds the render-level check against DefaultChatScreen.svelte:657-672. Mutants M32-M36.
- F2 ADDRESSED. Escape moved to a window capture listener installed by `show()` and removed by `hide()`; root `tabindex="-1"`; ordering against `captureKeydown` (hotkey.ts:53-64, 110) and the document handler (hotkey.ts:111) stated in Approach. Two gaps found while tracing the fix are closed in the same change: (a) sheets/drawers/dialogs left open underneath register their own window-capture Escape and Tab handlers earlier than ours (ShellSheet.svelte:208-218, HomeDrawer.svelte:88-98) and would close themselves or trap Tab, so compact registers as the topmost shell (W5, C2e, C11); (b) an Escape that answers an alert shown over compact, or a composing Escape, still reaches hotkey.ts:372-377 and closes Settings, so that branch is gated by `compactLayerShown()` (C2c, C2d). Tests use the real `initHotkey` with body-focus and root-focus (click) cases.
- F3 ADDRESSED as the orchestrator's reading: bind when Hybrid, empty, unlocked and unbound after entry, switched or not (R1, T2b-T2d, M42-M44). Reason: MC-13110 "starts a new chat with the default assistant" describes a chat with no assistant chosen yet; an empty unbound Hybrid is that state. `setUtilityAssistant` refuses when locked or not Hybrid (utilityConversation.svelte.ts:405-407), so the rule cannot touch a conversation with turns. Trade-off in Risks.
- F4 ADDRESSED. Boot order made deterministic: leave, maximize, `changeFullscreen` (await before util.ts reconciliation); T7 now asserts maximize waits for a slow leave and the promise waits for maximize (M46). The pre-listener press stays an accepted C1 fallback (Approach, `start()`). Bootstrap wiring survivor named in Mutants.
- F5 ADDRESSED. `settingsOpen.set(false)` chosen; `settingsShellEscape` rejected because its step closes only a search, a sub-level or goes to the phone index first (settingsNavigation.ts:49-63). Studio uses `closeStudio()`, not `leaveStudio()`. T6b/T6c, M33/M34. Added T8: the controller blurs a focused chain field before inerting it, so its own commit-on-blur runs (Settings' Escape handler blurs for the same reason, settingsNavigation.ts:93-97).
- F6 ADDRESSED: one line in Risks, carried to the PR body.

## Premises
REOPENED this round: hotkey.ts:53-64 (captureKeydown ignores Escape), :107-134, :357-379; main.ts:53 initHotkey at module load; DefaultChatScreen.svelte:657-672; settingsNavigation.ts:44-102; SettingsShell.svelte:65-80; settingsBack.ts:12-18; patternFocus.ts:66-94, 130-222; HomeDrawer.svelte:83-104; ShellSheet.svelte:200-224; Sidebar.svelte:98-106, 165-206; homeLayer.ts:2-13; App.svelte:60-64, 222-360; AlertInertScope.svelte:15; utilityConversation.svelte.ts:371-374, 401-413, 452-467, 2027-2046; hybridEntry.ts:1-131; bootstrap.ts:97, 129-144, 241-249, 505-511; util.ts:376-388; studioOpen.ts:9-21; studioScreen.svelte.ts:223-226; studioBack.svelte.ts:55-68; riskyConfirm.svelte.ts:1-59; assistantModel.ts:90-98 (`defaultAssistant()` has no caller today); charGridOpen.ts:6; stores.svelte.ts:41, 53, 69.
INHERITED FROM ROUND 1 (Gate 1 CONFIRMED): P1 Cargo.lock tauri 2.12.7 / tauri-runtime-wry 2.12.5 / tao 0.37.3; P2 `Monitor::work_area()` and its rcWork impl; P3 core:window default getters only; P4 inner set_size, outer set_position; P5 reveal-only C1 handler and single-instance path; P7 UtilityScreen local draft and Enter newline; P8/P9 engine prompts and no C3 trigger.
INHERITED FROM SIZING: P10 programmatic set_size below minHeight works (C0-SPIKE 5.5); P11 CDP-only PC tooling limits (MEMQC 7.7).

## Open items
Q5 (product, new) The welcome flow (`!didFirstSetup`, App.svelte:304) or the Custom GUI settings menu (`CustomGUISettingMenuStore`, App.svelte:300) replaces the whole screen chain, so Open full chat cannot show Hybrid over it. Recommended: treat both as "Utility unavailable" under MC-13115, so the press only reveals. Alternative: Open full chat also closes the Custom GUI menu (the welcome flow cannot be closed). Affects only the press guard (T3b gets one case); everything else can be implemented now.
D1 DESIGN DEFAULT: bounds in-session only (localStorage key would be needed across restarts, as shortcutPrefs.ts:6). D2 DESIGN DEFAULT: the shared draft survives Back/reopen within a session.
PC rows (one device-runner session, release build, synthetic profile, CDP; press emulated by a page emit of `risu-quick-chat` plus read-only Win32 placement reads):
- Runnable: PC1 enter from maximized; PC2 Escape restores then minimizes; PC2b Escape after clicking compact text with Settings (search open) underneath: Settings unchanged; PC4 mock slow stream continues while minimized and saves once; PC5 Stop; PC6 repeat press; PC7 Open full from Playground, Settings, Studio and an RP chat keeps conversation and draft; PC8 confirm and decline; PC9 reload while compact; PC9b reload while compact with fullscreen on: ends fullscreen per setting; PC15 cap question in 420x640; PC16 fullscreen setting on; PC17 press with a sheet open underneath: Tab and Escape act on compact only.
- Asked right before they run (MC-12856): PC3 user resize/move remembered; PC10 drag height below 500; PC11 real chord from background; PC14 user maximize while compact.
- NOT RUN candidates: PC12 real Korean IME (CDP imeSetComposition row runnable); PC13 DPI change, second monitor, monitor removal.
No location survey needed. Artifacts: this file only (C:\Users\yor42\AppData\Local\Temp\risu-c2quick\PLAN-r2.md).

## Ruling on Q5 (2026-12-18)
MC-13118: welcome flow or Custom GUI menu underneath: the press only reveals (recommendation taken).

## Gate 1 dispositions (orchestrator, 2026-12-18)
Round 1 [REJECT] F1-F6 resolved in revision 2. Round 2 [EDITORIAL] (C:\Users\yor42\AppData\Local\Temp\risu-c2quick\GATE1-r2.md), accepted as follows:
- N1 fix in this PR: the MC-13118 guard (`!didFirstSetup` welcome flow, `CustomGUISettingMenuStore` open) joins the press guards in `onPress()`, with a T3b case for each and mutant M32 (guard removed).
- N2 fix in this PR: `show()` re-checks `coversPage(get(alertStore).type) || taskShown()` after the awaits; when covered it calls `compactLeave(false)` and does not show (T3c, mutant M33).
- N3: the controller singleton is `quickChatCompact`, exported from compactController.svelte.ts and started at bootstrap.
- N4 (a) the compact layer states its z-index: above the chain, below AlertComp/TaskHost. (b)-(d) known limitations, listed in the PR body.
Gate 1 passed at round 2. Round count for Gate 1: one substantive [REJECT].
