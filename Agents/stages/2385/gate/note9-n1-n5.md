PASS: N1 to N5 all ran and met their pass lines on Note 9 29f3cde9193f7ece.

## Summary
Issue #2385, request vnemotion-n2, debug APK SHA-256 5abbd0ef25994b42f37bc108f7416d1ba9cf77e8e2261f6ba0dd28b5fe8548a0 (commit 062ac6d34; installed and read back by the orchestrator, see runP\adb-commands.log). Synthetic data only. No process death, crash or OOM of the app seen. One Wi-Fi window, opened 15:36:17 and closed before 15:39:30 (phone local time). The lease is not released and the end helper was not run.

| Row | Screen | Build | Verdict | Deaths | Evidence (runP\) |
|---|---|---|---|---|---|
| N1 setup | Manager, Assistants, Emotion images | 062ac6d34 | PASS | 0 | n1-section.png, n1-default.png, n1-pick.png, n1-novel.png |
| N2 first use and download | Side chat, novel view | same | PASS | 0 | n2-first.png, n2-happy.png |
| N3 no network | same | same | PASS | 0 | n3-lost.png, n3-file.png, n3-party.png, mock.log |
| N4 view switch | chat view, then novel view | same | PASS | 0 | n4-chat.png, n4-novel.png |
| N5 restart | same, after force-stop | same | PASS | 0 (only the run's own force-stop) | n5-before.png, n5-after.png |

## Times and emotions (observations)
Measured in the page: a MutationObserver (runP\obs.js) logged the novel picture's aria-label and text with Date.now().

| Row / message | Reply on screen to picture change | Picture shown |
|---|---|---|
| N2 "party", first reply | 27.8 s (28.3 s after Send) | default ("Done") until then, then happy |
| N2 "party", second | 0.28 s | happy |
| N3 "lost" | 0.24 s | sad |
| N3 "file" | 0.22 s | sad |
| N3 "party" | 0.25 s | happy |
| N5 "lost" after restart | 7.7 s | sad |

## Commands
Every adb call went through runP\g.sh, which runs lease-renew and then the guard with `--serial 29f3cde9193f7ece --own-ports 6271,6272 --own-package io.github.yor42.risutanium`. The full intent and exit record is runP\adb-commands.log. The token was never printed or written.

### Start
- `g.sh verb net-status`: `wifi_enabled=off associated=no validated=no`, exit 0.
- `g.sh adb reverse --list` and `forward --list`: both empty, exit 0.
- `g.sh verb offset --state C:/.../runP/state.json --x 0 --y 63`: `offset x=0 y=63`, exit 0 (see disclosure 1).
- `node mock.mjs 6272 runP\mock.log` in the background, PID 8960.
- `fresh.sh n0 synthetic`: pm clear, onboarding restore, `file-chooser ok name=synthetic.bin size=953`, ended "n0 import of synthetic done 15:26:51" (see disclosure 2). n0-imported.png shows the home screen with "Characters (1)".
- `g.sh adb reverse tcp:6272 tcp:6272`; `reverse --list`: `UsbFfs tcp:6272 tcp:6272`.

### N1
- Commands: `g.sh adb shell input tap/text/keyevent`, targets located by runP\tap.sh (element rect times DPR 2.625, plus y 63), screenshots at each step. Images: runP\mkpng.mjs made 256x384 solid PNGs (default grey, happy yellow, sad blue, neutral green), supplied as in-page `File`s by runP\hook.js (standing CDP route, MC-10710); `__pickLog` = default, happy, sad, neutral.
- Created task preset MiraPreset with model "Custom API" (the fixture's loopback connection), assistant Mira from it, the default image, three emotion images, method "On this device".
- Observed (n1-section.png): method "On this device"; the note "Downloads a model of about 135 MB once, starting with the first reply. Images change once it has finished. Replies stay on this device."; three rows happy, sad, neutral with their colours and "Change image" / "Remove"; nothing cut off or overlapping in that section.
- Setup needed beyond the brief's text: (a) Mira was disabled in the side chat assistant list until she had a persona; typed "Cheerful" in her Persona field. (b) Turned on "Iris assistant" (Settings, Accessibility), which gives Hybrid home its "General side chat" button. Then chose Mira in "Side chat assistant" (n1-pick.png, n1-novel.png: Mira, grey default image, aria-label "Idle").

### N2
- `tfCache` before: `[]`. App pid 30163. `dumpsys meminfo` saved to meminfo-before-n2.txt.
- `wifi-window open ... --minutes 20`: `wifi-window open ... prior=off endsAt=2026-12-26T06:56:16.592Z`, exit 0. net-status at 15:36:29: `wifi_enabled=on associated=yes validated=yes`.
- `send.sh party` (tap textarea, `input text party`, Back, tap Send). mock.log: one request, `classifier:false`.
- Reply appeared 15:36:49 with the picture on the default. `caches.open('tfCache')` (runP\cache.js): tokenizer files at 15:36:56; `onnx/model_quantized.onnx` 118308185 bytes, tokenizer.json 17082730 bytes present by 15:37:05 (all from huggingface.co/Xenova/multilingual-e5-small). Picture changed to happy at 15:37:17, on the first reply.
- Second "party" after the download: happy, 0.28 s after the reply.
- Reply text: the expected fake reply, with the known `<think>CANARY...` block. No message about emotions or errors on screen.
- `cap.sh n2`; `wifi-window close`: `wifi-window closed ... prior=off`, exit 0; net-status `off / no / no`; `wifi-window status`: none.

### N3
- n3.sh lost, file, party (send, event slice, screenshot, net-status, mock.log tail). net-status read `off / no / no` before the row and after each message.
- mock.log: exactly one request per message (lines 3, 4, 5: lost 06:40:02Z, file 06:40:31Z, party 06:40:57Z), all `classifier:false`.
- Pictures: sad, sad, happy (times above). Reply text on screen matched the fake reply each time (first sentence shown, "Next line"). For "file" the picture went to the status states and then back to sad.
- `dumpsys meminfo` after: meminfo-after-n3.txt.

### N4
- Tap "Chat view", screenshot, tap "Novel view", wait 8 s, screenshot. aria-label `["happy"]`, same yellow picture as before. mock.log stayed at 5 lines.

### N5
- `am force-stop`; net-status `off / no / no`; `am start -n .../.MainActivity`; `fwd.sh` (pid 12670); General side chat, Novel view.
- Before sending: grey default picture, aria-label "Done", text of the last reply; tfCache still held the four entries with the same sizes (n5-before.png).
- `send.sh lost`: reply, then sad 7.7 s later. Wi-Fi off before and after. mock.log 6 lines, the last "lost", `classifier:false`.

### End
- `cap.sh end`; `am force-stop`; `forward --remove tcp:6271`; `reverse --remove tcp:6272`; `forward --list` and `reverse --list` empty; net-status `off / no / no` at 15:43; `wifi-window status` none; `pidof` exit 1 (no process).
- Fake server: checked that PID 8960's command line was `mock.mjs 6272`, then stopped it. Its background task therefore reports "failed, exit 127".

## Deaths, crashes, memory
- Observed: app pid 30163 was the same before N2 and before the N5 force-stop; pid 12670 from the restart to the end. The only `am_kill` for the app in the event captures is the run's own "stop io.github.yor42.risutanium". The three main-log captures have no OutOfMemory, FATAL EXCEPTION, V8 OOM or app ANR line.
- The crash buffer is byte-identical in all three captures (MD5 806c818d3c2836ad0076a353d2b2c6b0). Its latest lines are stamped 12-26 06:41:10, and they were already there in the first capture at 15:39:30, so they predate this run.
- Coverage limit: the line-capped captures each cover only about one to three minutes; they are not a continuous log of the run.
- meminfo (app package process), TOTAL PSS / Native Heap / Graphics / SWAP PSS in KB: before N2 298034 / 50560 / 79475 / 67; after N3 250936 / 20084 / 75657 / 78107. Interpretation, not verified: this does not include the separate WebView renderer process, so it says little about the model's memory.

## Observations outside the pass lines
- Chat view header (n4-chat.png): with Mira's image at the left, the close (X) button wraps to its own line below the title. Not checked against the base build.
- After the restart the novel view showed the default picture, not the last emotion, until the next reply (n5-before.png). No judgement on whether that is intended.

## Disclosures
1. The first `verb offset` call exited 1 on the host: I passed a Git Bash `/c/...` state path, so Node could not write state.json.tmp. I re-issued the same call once with a `C:/` path. No guard refusal.
2. The first `fresh.sh n0` stopped at "MISSING TEXT ... No saved data was found"; the screenshot was blank and `dumpsys power` showed Dozing. I sent KEYCODE_WAKEUP, confirmed the expected onboarding dialog (n0-wake.png), added one WAKEUP line to runP\fresh.sh and re-ran it (a second pm clear of synthetic data).
3. While navigating, one tap opened Settings, Persona (the Home persona button matched "Synthetic"); closed without edits. I also opened the Synthetic character's chat and sent nothing there.
4. In-page scripts used: the file-input hook, a read-only observer, cache and element queries, and `scrollIntoView`. No app data or setting was written by script.
5. New helper files in runP: tap.sh, send.sh, n3.sh, obs.js, cache.js, hook.js, mkpng.mjs and the PNGs. No repository file was edited.
