# #2924 + #2580 sizing: one speaker for Quick Chat and the Hybrid screen, and the tray signal

Date 2026-12-27. Base 160e51bcb. **Tier 2**: it changes the playback and cancel lifecycle, a critical contract in `.claude/workflow-policy.json`. Both issues fit one PR; the tray signal has two consumers here (voice, notices). No persisted format changes are expected.

## Settled (Agents/mc/speakerown.md, all product rulings)
MC-16970 default off; MC-16971 closing Quick Chat stops the sound and settles that reply; MC-16972 read only where the chat shows; MC-16973 notices follow the tray; MC-16974 Read aloud button and notice row in Quick Chat; MC-16975 a running reading survives a move between the two surfaces.

## Facts from source
1. There is one desktop window. Quick Chat is a layer in the same page (`App.svelte`), drawn over the screens, which become inert. `UtilityScreen` may stay mounted below it. Quick Chat exists only in the Tauri desktop app.
2. `readAloudState.svelte.ts` already holds one `live` reading and one `early` work item per page. What is missing is who owns it: `UtilityScreen` attaches the listener, ends the reading with `attachAutoReading`'s detach and `leaveReading`, and watches the context.
3. `utilityConversation.svelte.ts` emits `final` and `streaming` only for sends with surface `hybrid` (`deliverFinal`, `announceStream`). Quick Chat calls `sendUtility` without a surface. `SideChatLayer` sends as `hybrid`, and `SideChatNovel` listens to the same events for its emotion image: a widened event must not change it.
4. The voice file already stores a `quickChat` level per assistant (default `manual`). `resolveVoice` applies it as a ceiling for the surface `quick-chat`. `autoRead.ts` and `readAloud.ts` pass `hybrid` as a constant, and `prepareVoice` checks the opt-in on `binding.mode` before it resolves. The settings select offers Off and On demand only and shows stored higher levels as "kept".
5. Close to the tray calls `Effects::hide` (`desktop_shell.rs`). Shown again: `Effects::show`, and `quick_chat_shortcut::reveal_main_window` (tray click, chord, second launch, macOS reopen). Quit hides as well. A login start creates the window hidden, and a reloaded page knows nothing, so the page must also be able to ask for the state.
6. Measured (#2580): in the tray `visibilityState` stays `visible`, no `visibilitychange` comes, timers are not slowed.
7. Page notices that ask for visibility: `chatOnScreen.svelte.ts` (`isPageVisible`, used by reply notices and marks), `reminderTimer.ts` (on Windows the host's `visible` already covers it; elsewhere not), and the needs-you notice through `createPageRunKeepAlive` (`isHidden`, `onVisibility`), whose handle also controls the keep-alive and the save hold.

## Corrected after the design pass (source reopened by the designer)
- Fact 1: `UtilityScreen` also stays mounted behind Settings, Studio and the manager, which hide the chat surface with `display: none`. A reply that finishes there is read today. MC-16972 therefore changes that behavior.
- Fact 5: the chord and the tray's Quick chat item call `reveal` directly, not `reveal_main_window`, so the signal sits in the window's show step.
- Fact 7: `notifyReply` posts nothing without the Android host. The desktop notice of a waiting question is `utilityWaitingNotice.ts`, not the needs-you notice of the keep-alive, and it is posted only for a question that no screen can ask.
- Voice files exist since 0.1.4, not 0.1.3.

## Must not change
Save on hide, `hiddenReplySaveGuard`, the scheduled-run gates (`scheduledRun.ts`), sync and indexing read `visibilityState` themselves and keep doing so. A run in the tray must go on.

## Failure scenarios the plan must answer
- Quick Chat opens or expands during preparing, early and ordinary automatic reading, and during a manual reading: one session, no second request.
- The compact layer mounts before or after the full screen unmounts or mounts (`openFull` hides the layer, awaits the native call, then opens the screen): no gap may end a reading that MC-16975 keeps, and no gap may leave a reading without a Stop.
- Closing Quick Chat while `UtilityScreen` is mounted below: MC-16971 still holds.
- Tray close during preparing, early, playing, manual; a reply that ends in the tray; shown again: silent, and Read aloud works.
- A minimized window is not the tray: the full screen keeps reading (MC-14182 item 3).
- A tray event that is lost, or comes before the page listens.

## Not covered
Two browser pages of a Node server each read only replies they sent; they do not share a speaker. macOS and Linux tray are not tested on hardware.
