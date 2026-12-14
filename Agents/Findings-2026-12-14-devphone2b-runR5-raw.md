# R5 result (devphone2b, Note 9 phone 2, serial 2ac80128013f7ece)

STATUS: B5 STOPPED at the control (visible-page stats stayed 0/0/0); B7 NOT REACHED (no unsaved-edits confirm appeared). 

## Summary
- Build is the MEASURE + measure-feature release APK, NOT the normal build. `adbg apk-readback --expect-sha256 2A48...D6AB` printed `base_apk_sha256=2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab match=yes` (exit 0). Signed sha equals the dispatch value.
- Setup done: c664-scene.bin imported via CDP file-chooser (Characters 6 shown, s04.png), Model URL set to http://127.0.0.1:6317/v1/chat/completions and read back (s08.png/s09.png; Response Streaming = on), New chat screen (preview) switched ON (checkbox true, chat shown in new screen, s12-chat.png), Reply notifications read back false (already off).
- Start: net-status `wifi_enabled=off associated=no validated=no`; `reverse --list` empty at start (I created tcp:6317 only); forward tcp:6318 created by me to webview_devtools_remote_23379.
- Variants 1 and 2 of B5 NOT RUN (brief: stop B5 if the control stays 0).

## B5 step 1: control (visible page)
- BENCH handle: `window.__risuStageBench.store2PutStats()` (installStageBench in src/ts/android/stageBench.ts); it returns peekStore2PutBatchStats() (counts of the store2 unit-batch write path in tauriStore2Batch.ts).
- Save debounce in source: `debounceMs: 500` (src/ts/globalApi.svelte.ts, createSaveScheduler call).
- Action: opened C664 N30 chat, edited the last user message (pencil, appended " ctl1", Save) through CDP tap/insertText. Screenshot s14-ctl.png shows the message ending "marks [T5]. ctl1" (edit applied in UI).
- Readings (calls/units/staged/encodeMs/invokeMs), document.visibilityState = visible:
  - before edit (st1): 0/0/0/0/0
  - before Save: 0/0/0
  - t+1s, +3s, +6s, +10s, +12s after Save: 0/0/0 each
  - later read (~minutes after): 0/0/0
- Observation: counters stayed 0/0/0 on a visible page after a UI edit and a >10 s wait. Per the brief, B5 stopped here. Not checked: whether the edit itself persisted across a force-stop (not run). Interpretation left to the orchestrator; possible (unverified) readings: the chat-message save does not go through this counted batch path, or counters only count under another condition.

## B7 #276 notice attempt (best effort)
- Fixture f2like.rtb (250,907,524 B) pushed to /sdcard/Android/data/io.github.yor42.risutanium/files/f2like.rtb after `shell df` on that dir showed 100,615,832 KB available (push 8.2 s). Mock restarted with `--delay-ms 20000` (PID 41952, in pids.txt, killed by PID).
- Path: Settings > Backup & Files > "Load Backup Locally". Page was clean (the debounce had saved the earlier edit; no unsaved edit existed, I did not hand-edit state).
- Prompts observed in order (poll log b7-poll.log, 80 ms poll, screenshots b02-load.png, b04-agecfm.png, b05-memcfm.png):
  1. "Restore from a backup? All current data will be lost." NO/YES -> YES (file chooser then opened, intercepted by CDP, host path set)
  2. "Continue with the restore? All current data will be lost." NO/YES -> YES (first run of the script only polled; answered in the next run)
  3. Steps shown: Save your current data first, Check contents, Copy files.
  4. "Your current data was saved at 12/14/2026, 10:14:27 AM, which is later than this backup (11/21/2026, 8:37:59 AM) ... Continue?" -> YES
  5. "The saved data in this backup ... is about 77 MB ... may run out of memory ... Continue?" -> YES
  6. Copy files phase ran (0.0 / 214.2 MiB progress seen), then "Reading your save", "Checking the app" and the home page.
- No "Changes made in this tab since it last saved could not be saved first..." (store2RestoreUnsavedConfirm) confirm appeared at any point. Dirtying the page during Copy files was not possible (the restore dialog covers the app and chat cannot be sent from it; I did not use CDP to mutate state).
- Result: restore completed; home shows Characters (500) (b06-end.png). The profile is now the f2like fixture (synthetic), not the c664 scene. NOT REACHED: second unsaved-edits confirm, "Some images or chat media from the backup may already have been added..." notice (rtbRestoreCopiedKept) was not shown.

## Cleanup / end state
- mock killed by PID (41952; first mock PID 36064 killed earlier to change flags). Both pids in pids.txt.
- Removed by exact name: files/f2like.rtb and files/c664-scene.bin (shell rm, exit 0).
- `reverse --remove tcp:6317` (0), `forward --remove tcp:6318` (0), `reverse --list` empty, `net-status` end: `wifi_enabled=off associated=no validated=no`.
- No pm clear. Phone 1 not touched. App left running on home page.

## Files (all under R5)
s01-start.png (welcome with empty-profile notice), s02-restore.png, s03-after.png, s04.png (6 characters), s08-url.png, s09.png (URL set, mock-model), s11.png (Accessibility), s12-chat.png (new chat screen), s13-edit.png, s14-ctl.png, b01-backup.png, b02-load.png, b03-mid.png (mid-poll frame, may be superseded by later runs overwriting the same name), b04-agecfm.png, b05-memcfm.png, b06-end.png, b7-poll.log, adb-commands.log, mock.log, mock2.log, tools/*.mjs.
