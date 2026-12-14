NOT RUN (no browser booted the app). Run R8, Note 9 phone 2 (2ac80128013f7ece). Date 2026-12-14.

Guard form: node adbg.mjs --serial 2ac80128013f7ece --log R8\adb-commands.log --own-ports 6318,6319 --own-package io.github.yor42.risutanium -- <args>. Full list in adb-commands.log.

## Setup
- net-status start: wifi_enabled=off associated=no validated=no.
- reverse --list at start: empty. `reverse tcp:6319 tcp:6319` exit 0 (output "6319"); list then shows "UsbFfs tcp:6319 tcp:6319" (mine only).
- PC check: http://127.0.0.1:6319/__wrap.html returned 200.

## Firefox (org.mozilla.firefox)
- `shell am start -a android.intent.action.VIEW -d http://0.0.0.0:6319/__wrap.html org.mozilla.firefox` exit 0.
- s1.png: URL bar shows 0.0.0.0:6319/__wrap.html, a "Set Firefox as your default browser app?" sheet over the page. I tapped Cancel (265,1952), taken from this screenshot.
- s2.png and s3.png (after Try Again tap at 540,1493, reverse still listed): Firefox error page "Unable to connect". Not tweaked further. Firefox did not load the wrapper.

## Samsung Internet (com.sec.android.app.sbrowser)
- `shell am force-stop org.mozilla.firefox`, then `shell am start -a android.intent.action.VIEW -d http://0.0.0.0:6319/__wrap.html com.sec.android.app.sbrowser` exit 0.
- s4.png (about 10 s): wrapper loaded. Top line "secure=false subtle=undefined", URL line http://0.0.0.0:6319/__wrap.html, three buttons (feed lib485.bin..., phases, feed last export). The iframe area below is a solid dark navy block (no app UI).
- s5.png (about 25 s): unchanged, dark navy block.
- s6.png (about 55 s, after tapping "phases" at 631,302 from the screenshot): the output line reads "no __risuImportPhases". Iframe still solid dark navy.
- Observation: the app inside the iframe did not boot in Samsung Internet; no error text visible. The insecure context itself was confirmed (secure=false, subtle=undefined).

## Rows not run
Steps (1) password and first-life wizard, (2) .bin import and sha256 note, (3) .rtb sealed export and aead note, (4) restore with wrong then right password: NOT RUN, because the app never rendered in either browser. No aead/sha256 ring lines exist. No criterion of the pass list was observed.

## Cleanup
- force-stop of firefox and sbrowser done (exit 0); `reverse --remove tcp:6319` exit 0; `reverse --list` empty; net-status end: wifi_enabled=off associated=no validated=no.
- Server on 6319 untouched. No forward on 6318 made. No files pushed to the phone.

## Interpretation (kept apart)
Possible causes, unverified: Samsung Internet 16.2 (Chrome 92) lacks a feature the build needs; Firefox may refuse the 0.0.0.0 host. Not investigated, per brief.
