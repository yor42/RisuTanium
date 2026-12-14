STATUS: RAN (3/3 rows)

# R7 result
Browser: Samsung Internet com.sec.android.app.sbrowser (SamsungBrowser/16.2, Chrome/92). Chrome absent; Firefox (org.mozilla.firefox) also present, not used.
Start: net-status wifi_enabled=off associated=no validated=no. reverse --list empty at start. `reverse tcp:6319 tcp:6319` exit 0. Server PID in pids.txt, log probe.out. (Note: the PC-side check GET / before phone use did not hit /seen.)
Command shape: adbg ... -- shell 'am start -a android.intent.action.VIEW -d <url> com.sec.android.app.sbrowser', all exit 0 (full log adb-commands.log).

| URL | evidence | JSON observed (screen and server /seen agree) |
|---|---|---|
| http://127.0.0.1:6319/ | u1.png | isSecureContext true, subtle "object", randomUUID "function" |
| http://0.0.0.0:6319/ | u2.png | isSecureContext false, subtle "undefined", randomUUID "undefined" |
| http://[::ffff:127.0.0.1]:6319/ | u3.png (browser normalized href to [::ffff:7f00:1]) | isSecureContext false, subtle "undefined", randomUUID "undefined" |

Observation: both non-localhost loopback forms (0.0.0.0 and IPv4-mapped IPv6) loaded through reverse 6319 alone, Wi-Fi off, and gave isSecureContext=false. Guard accepted the bracketed form (exit 0).
Screenshots read: each showed only the browser with the probe page, no other app.
Cleanup: force-stop sbrowser exit 0; reverse --remove tcp:6319 exit 0; reverse --list empty; net-status off/no/no at end; server PID killed (port 6319 only TIME_WAIT). DevTools forward 6318 not used. RisuTanium app not touched.
Note: first attempt with a PowerShell helper dropped `--list`/args (guard exit 97, nothing executed on phone); re-ran with corrected quoting.
