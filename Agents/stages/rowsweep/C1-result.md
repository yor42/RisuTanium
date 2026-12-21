STATUS: done (observations only; C1/C2/C3/C4 could not exercise speaking, see C0)

# Run C1 result (phone 2 2ac80128013f7ece, synthetic data, 2026-12-21 13:15-13:23 phone)
All adb through adbg via wrapper g.ps1 (lease-renew before every call, all renew=0, no refusals, all exit 0). Log: runC\c1-adb.log. Wi-Fi: net-status start 13:15 and end 13:23 `wifi_enabled=off associated=no validated=no`. forward --list: 6311->3197 (older run, untouched), 6312->webview_devtools_remote_14987 (pid unchanged, pidof 14987), plus a 6271 forward on serial 29f3cde9193f7ece (not ours, not touched). Reverse 6320 left in place. Screens in C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep\runC (c-NN.png). Screen was off at start; KEYCODE_WAKEUP sent.

## C0 environment (c0-out.txt, c0-out2.txt; js c0.js)
- typeof window.speechSynthesis = "undefined"; typeof window.SpeechSynthesisUtterance = "undefined" (so voices count and names: not readable, no object). Bare `speechSynthesis` reference throws ReferenceError (first attempt, exit 4; adapted with typeof/window guards).
- typeof AudioContext = "function"; webkitAudioContext "undefined"; new AudioContext().state = "running" (created inside the evaluate, closed).
- navigator.userActivation: {isActive:false, hasBeenActive:true}. document.visibilityState: "hidden" on first read (screen was off), "visible" after wake.

## C1 (#2372 HV-TTS-06) Observation
Path: Home Hybrid tab -> Manage presets (c-06) -> Assistants tab (c-07) -> New assistant -> Blank (c-08, c-09) -> name "Synthetic assistant", Preset "Synthetic Preset B" -> Create assistant (c-12). About 20 steps incl. scrolling; Voice section reached (c-15).
- Voice select options listed: "Not set up", "Off", "Device default (not set)" only; no named device voice (c-16). Chose "Device default (not set)"; the Read replies select then showed "On demand" (c-17); chose "After each reply" (c-18). Quick Chat select changed Off -> On demand on its own after the voice choice (c-17/c-18).
- "Start Hybrid chat" was disabled ("Add a persona to this assistant or its preset to start a Hybrid chat.", c-14); I typed "Synthetic persona" into the assistant's Persona field through the UI (c-20), then Start Hybrid chat enabled (c-21) and opened the Hybrid conversation with Task preset "Synthetic assistant" (c-22).
- Sent "Synthetic speak one" at 13:19:43.5 (poll file c1-poll.txt, 0.7 s polls, ~45 s). 13:19:44-13:19:51 page shows "Reply in progress" with a Stop button. First poll with the reply: 13:19:52.069 ("Synthetic reply one" and a "Read aloud" button). From the reply on, every poll to 13:20:28 shows speechSynthesis undefined (speaking/pending null) and the visible notice "No voice is set up for this assistant." with a "Set up voice" button (screenshot c1-t12.png at 13:19:58; also c1-t3/t7/t10/t14/t17/t22.png). The notice stayed on screen (still there in c3-t11, c2-reopen, c4-after).
- Speaking was never true (the speech API object does not exist in this WebView). Notice count: one text "No voice is set up for this assistant." per reply card.

## C3 (#2372 bar Stop during auto) Observation
Sent "Synthetic speak three" 13:20:55.9 (c3-poll.txt). Reply at about 13:21:05; speaking never true (0 polls with speaking true), no reading bar seen in c3-t11.png (only per-reply Read aloud buttons, the "No voice is set up" notice on the new reply). Global Stop on a reading bar: not present, nothing tapped. C3 NOT EXERCISED (no speaking state to stop).

## C2 (#2372 hidden app during auto read) Observation
Sent "Synthetic speak two" 13:21:40.6 (c2-poll.txt). Reply appeared at about 13:21:49; speaking never true, so "press HOME 3 s after speaking starts" had no trigger; HOME (KEYCODE_HOME) pressed at 13:21:53.3 (about 4 s after the reply) for a hidden-state record. Polling through CDP continued every ~0.9 s for 18 s while hidden (vis "hidden", 13:21:53-13:22:11): CDP did not stall; speechSynthesis undefined, speaking/pending null throughout. Reopened with `am start` at 13:22:14.9 (output "Activity not started, its current task has been brought to the front", exit 0): vis "visible", conversation shows "You Synthetic speak two" / "Assistant Synthetic reply one", the same "No voice is set up" notice (c2-reopen.png). C2 as designed NOT EXERCISED (nothing was speaking).

## C4 (#2369 manual Read aloud, AudioContext) Observation
Tapped Read aloud on the latest completed reply (element seen in c2-reopen.png) at 13:22:23.3. 5 polls over 4 s (c4-poll.txt): speechSynthesis undefined, speaking/pending null, notice unchanged ("No voice is set up for this assistant."), no new notice text; c4-after.png shows no visible change. Post-tap state read: audio elements in document = 0; AudioContext type "function" (instances created by the page are not observable without wrappers, none injected). Server voice: no speech server exists, OWED. AudioContext creation by the page: not observable, OWED.

## DV-11 (#2305)
- `shell run-as io.github.yor42.risutanium ls no_backup` -> exit 0, output names: `exit-record`, `sched` (dv11-a.txt).
- `shell bmgr list transports` -> exit 0, output: `com.android.localtransport/.LocalTransport`, `com.google.android.gms/.migrate...D2dTransport` (full: `com.google.android.gms/.backup.migrate.service.D2dTransport`), and `* com.google.android.gms/.backup.BackupTransportService` (starred = current) (dv11-b.txt). No backup or restore run.

## State left in place
App running pid 14987 on the Hybrid conversation (3 turns), created assistant "Synthetic assistant" (preset Synthetic Preset B, persona "Synthetic persona", Voice Device default (not set), Read replies After each reply, Quick Chat On demand). forward tcp:6312 and reverse tcp:6320 in place. Mock log grew by the three sends (not read). No helper start/end, no pm clear, no lease release, no notification dumpsys, no settings or radio taps.
