STATUS: BLOCKED (no leg produced a usable observation; the fixture's model URL points at port 6271, not 6315)

# Run C1 result (phone 2, 2ac80128013f7ece, build 8ca3aeb8b)

## Summary
- Rows run: none to completion. L1 attempted twice (L1r1, L1r1b); both sends failed with `tcp connect error: Connection refused (os error 111)` and the mock on 6315 never received a chat request.
- Rows NOT RUN: L1 reps 2-3, L1b, L2, L3, L4 (the same blocker applies to all).
- Cause observed: the Custom API URL field in Settings > Chat Bot > Model reads `http://127.0.0.1:6271/v1/chat/completions` (read from the DOM; the key field was not read). The brief says 6315. 6271 is not one of my ports, so I stopped instead of editing the URL (hand-editing app state is forbidden) or binding 6271.
- Observation (not an interpretation): a device-side `nc` to 127.0.0.1:6315 through the guard did produce a `connect` line in the mock log, so the reverse 6315 itself worked.

## Preflight
- `net-status` start: `wifi_enabled=off associated=no validated=no`.
- `reverse --list` at start: empty (no foreign reverses).
- `apk-readback --expect-sha256 F732A2CB...5676A`: `match=yes`, exit 0.
- App pid 25347; DevTools forward `tcp:6316 localabstract:webview_devtools_remote_25347` (mine).
- Mock: first start via Bash background subshell (pid 50916, killed by me); second via run_in_background (pid 42196, pid file `mock.pid`, listed in `pids.txt`). Mock note: `--delay-ms` delays every endpoint including `/__ping` (a 3 s curl timeout was that delay, not a dead mock).
- WebView: innerWidth 411, DPR 2.625; the page-to-screen vertical offset is about 24 CSS px (status bar). All my CDP taps used page coordinates; CDP touch shows page pointer logic, not OS touch delivery.

## Settings (synthetic profile)
- Start values: Reply notifications OFF (unchecked), Response Streaming ON. Library: six characters; test chat opened from the landing "Continue your story" card (title `C664 N30 chat`).
- I set Reply notifications ON (screenshot `s8.png`: checkbox ticked) for the legs, then restored it OFF at the end (`s15.png` step; DOM read `false`). Response Streaming never changed (ON).
- Misfire: two of my CDP taps landed in the wrong screen (once the chat list, once a Settings Model picker). The picker opened (`s13.png`, list of providers and a "C664 N30's reply failed" notice) and I closed it with its back arrow; afterwards the Model still read "Custom API" (`s14.png` text read) and no provider was chosen.
- A tap while in the chat also opened chat `C664 N600` once (title read `C664 N600 chat`); no send happened there.

## L1 rep 1, attempt A (leg `L1r1`, mock `--delay-ms 3000 --chunk-delay-ms 1000`, HOME)
- Files: `leg-L1r1.txt`, `mock-L1r1.log`, `L1r1-hidden.png`, `L1r1-return.png`.
- Send via DOM click on `Send` at 08:13:25.461 (PC clock; device clock reads about 6 s behind PC), HOME at 08:13:26.203 (`exit=0`), hidden screenshot taken (launcher expected; file `L1r1-hidden.png`, I did not read it separately before the blocker became clear: UNVERIFIED for the launcher shot).
- After 45 s: logcat `NativeReplyNotices` showed exactly one line `12-14 08:13:22.069 25347 25347 I NativeReplyNotices: Reply notice posted natively` (device clock; about 08:13:28 PC time, i.e. about 3 s after the send).
- Notification counts: pkg 8 -> 10, `reply_chime_v1` 1 -> 3 (counts only).
- CDP while hidden: `visibilityState=hidden`, page answered, `[mock-reply]` markers 0.
- Mock log: only `connect` and the `/__ping` GET; zero chat requests.
- On return: the chat showed the Error dialog "C664 N30: C664 N30 chat / error sending request: client error (Connect): tcp connect error: Connection refused (os error 111)"; markers 0.
- Observation only: a native "reply" notice line exists for a send that failed to connect; it is a failure, not a reply (what text the notice carried was not read, by rule).

## L1 rep 1, attempt B (leg `L1r1b`, new mock pid 42196, same flags, HOME; supersedes nothing, A kept)
- Files: `leg-L1r1b.txt`, `mock-L1r1b.log`, `L1r1b-hidden.png`.
- Send 08:15:19.708, HOME 08:15:20.634 exit 0. After 45 s: logcat still only the same single 08:13:22.069 line (no new line for this send); pkg count 9 -> 10, chime count 2 -> 2; hidden `visibilityState=hidden`, markers 0; mock log had no chat request.
- On return the same Connection refused dialog appeared (text read via DOM; screenshot `s10.png` shows it plus the expanded error details).
- Reverse re-created once (`reverse --remove tcp:6315`, `reverse tcp:6315 tcp:6315`, list showed `UsbFfs tcp:6315 tcp:6315`); no change.

## Diagnosis reads
- `s10.png`: Error dialog, "Connection refused (os error 111)", Risu version 0.1.1-up2026.10.295, Android 10.
- DOM read of non-password inputs in Settings > Chat Bot > Model: one URL, `http://127.0.0.1:6271/v1/chat/completions` (second read after closing the picker gave the same). Format and key fields not read.

## STOP
Stopped at the first unexpected state per the common brief. Not done: any change to the URL, any use of port 6271, any further send.

## Teardown
- Mock killed by PID file (42196). `reverse --remove tcp:6315` and `forward --remove tcp:6316` exit 0. `reverse --list` after: empty. `net-status` end: `wifi_enabled=off associated=no validated=no`.
- Reply notifications restored OFF; Streaming ON unchanged. Two failure dialogs from the sends were dismissed with OK; one "reply failed" in-app notice may remain.
- Leftover notification entries from the two failed sends: package-wide count 10 at last read (baseline 8).
- No installs, no pm clear, no lease verbs, no notification text read.

## Evidence files (all under runC1)
`result.md`, `adb-commands.log`, `leg-L1r1.txt`, `leg-L1r1b.txt`, `mock-L1r1.log`, `mock-L1r1b.log`, `pids.txt`, screenshots `s0`..`s15`, `L1r1-hidden`, `L1r1-return`, `L1r1b-hidden`. Screenshots I read: s0, s1, s2, s3, s4, s5, s8, s10, s13. Not read: s6, s7, s9, s11, s12, s14, s15, L1r1-hidden, L1r1-return, L1r1b-hidden.

## Needed to proceed
Either the fixture model URL changed to `http://127.0.0.1:6315/v1/chat/completions` by the maintainer or orchestrator (or an explicit ruling allowing me to set that non-secret field), or a mock on a port the phone's URL expects that is also one of my own ports.
