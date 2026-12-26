// adbg.mjs - adb accident guard for agent-driven device runs. Every adb call in a run goes through it.
// It is an ALLOWLIST, except the Note 9 profile (r3), a denylist of danger zones (see below): anything not listed is refused. It stops accidental breaches of the device
// rules; it is not a sandbox against an agent that edits its own state or log files (the independent
// check compares the log with the report).
//
// Common options: --serial <s> --log <run>/adb-commands.log [--own-ports 9465,9466,6271] [--own-package <app id>]
// Every call writes an "intent" line before it runs and an "exit" line after; refusals are logged.
//
//   node adbg.mjs <common> -- <adb args...>          plain call, allowed only if it matches the allowlist:
//     shell <one command string>, where the command is one of
//       getprop [key] | date [+fmt] | pidof <pkg> | wm size|density [<n>] | settings get|put|delete <ns> <key> [v]
//       am start ... (no -d/--data or scheme://; -n only for --own-package; r17 also narrows every am line to a closed character set; r20: on emulator-5580 only am start [-W] -n io.github.yor42.risutanium/<activity>) | am force-stop|kill <own package>
//       pm clear <own package> | pm path <pkg> | input keyevent <navigation keys> | input text ... (typing chain, below) | svc wifi|data enable|disable expand-notifications|collapse | cat /proc/<pid>/oom_score_adj|cgroup|stat
//       ps -A [-o cols] | grep <literal>   (a device-side filter is required; never a full list)
//       screenrecord [--time-limit 1-30] [--size WxH] [--bit-rate n] <exact .mp4 path below>
//       sha256sum|ls|rm -f /sdcard/Download/<name> or /data/local/tmp/<name> (one file, name not starting with a dot)
//     exec-out screencap -p (with --out <png>, written as binary; with --state it is noted for locate-shot) | logcat --pid <n> [-v <fmt>] [-d] [-T <n>|-t <n>] [-s <Tag>]
//     forward|reverse tcp:<own port> <target> | forward|reverse --remove tcp:<own port>
//     get-state | start-server (no further arguments; the server-state probes of the device kit)
//     install [-r] [-d] <local apk> | push <local file> /sdcard/Download/<exact name> (name not starting with a dot; a push times out after 2 h, every other call after 10 min)
//     pull <exact file path as for ls> <local path>
//   Only printable ASCII; control characters (newline, tab), shell metacharacters ; & ` $ ( ) < > \ and quotes
//
//   Typing chain (needs --state): `input text` (once) and the edit/submit keys (TAB, ENTER, DEL, FORWARD_DEL) are
//   allowed only when the previous action line in --log is the successful `tap` that wrote a typing grant, or a
//   successful typing call of the same chain, within 30 s of that tap; anything else in between ends the chain.
//   Other keyevents: navigation keys only (HOME, BACK, POWER, MENU, ESCAPE, APP_SWITCH, WAKEUP, SLEEP, the four
//   DPAD arrows, PAGE_UP/DOWN, MOVE_HOME/END); DPAD_CENTER, SPACE, letters and digits are refused.
//
//   Restricted serials (2026-11-11, lane A): only the serials in FULL_ACCESS_SERIALS (Note 9 phone 1, Note 9
//   phone 2, emulator-5580) get everything above. Any other --serial (a personal device) runs RESTRICTED,
//   fail-closed: allowed are `reverse` and `forward` of an own port (forward only to
//   localabstract:webview_devtools_remote_*) and their --remove, `exec-out screencap -p --out <png>`, `shell pidof|pm path
//   <own package>`, `shell sha256sum` of the own package's installed base.apk, `shell getprop` of a few read-only
//   model/boot keys, and the read-only subcommands locate-css, locate-shot and offset (r19: screencap, input and plain tap are also
//   gated on the system file picker, see the r19 paragraph below). Everything else (tap, pick,
//   proc-tasks, input, am, pm clear/install, svc, settings, logcat, push, pull, rm, install ...) exits 95 naming the
//   serial. The only way to widen is `--scope-file <json>` = {"serial","approvedBy":"maintainer","date","allow":[...]}
//   with allow from tap|input-text|keyevent|am-start|install|own-app, honoured only for that exact serial; every call that
//   reads it logs the file path and its sha256. The widened classes still pass the normal allowlist and typing chain.
//   On every --serial that can select the tablet (#2928: it contains R54WA00L3WH in any letter case, or begins with `model:`, `product:`,
//   `device:` or `usb:`), a `forward` to a page socket, `exec-out screencap`, `apk-readback`, and `pidof`, `pm path`, `sha256sum` and
//   `am start` that name io.github.yor42.risutanium also need `own-app`, else 95 with no adb call. `own-app` alone opens no other class,
//   and `forward --remove` needs none. The tablet under an address or host name is not covered.
//
//   r19 Stage B (2026-11-18; maintainer 2026-11-18 direct: OQ-2, OQ-8, OQ-10, OQ-11; MC IDs pending): picker-visible gates on EVERY
//     restricted serial (the maintainer's Tab and every alias of it, wireless-debugging and qualifier serials included). The guard sends
//     one fixed command of its own (no agent text, not an allowlisted plain call) that lists the pids of com.android.documentsui and
//     com.google.android.documentsui and of our own app io.github.yor42.risutanium with their /proc/<pid>/oom_score_adj. The verdict is
//     `unknown` unless adb exits 0, the output ends in exactly one ADBG-PROBE-END and every other line is a well-formed
//     `ADBG-(PICKER|OWN) <pid up to 7 digits> [<adj>]` line. A picker is VISIBLE when any picker pid, under either package name, has an
//     adj below 300 or none that could be read; our app is IN FRONT only at adj exactly 0, and that never overrides a visible picker.
//     The log gets `intent: picker-probe ...` and `exit=<n>: picker-probe picker=<none|visible|unknown> adj=<numbers> own=<...>` lines.
//       - screencap needs --own-package io.github.yor42.risutanium (else exit 95, no adb call), our app in front and no picker visible
//         before the capture and again after it; the PNG is written only after the post-check, so no frame of a picker is ever
//         written, and every refusal by the own-package pin or the picker probes, and every failed capture, leaves no usable previous capture for locate-shot;
//       - every `input` (keyevent and text) is refused while a picker is visible (the maintainer cancels pickers by hand). For typing the
//         probe runs after the chain checks, because its own log lines would end the chain;
//       - a plain `tap` (tap scope) is refused while a picker is visible, before its locate is consumed.
//     An unreadable probe exits 90 and nothing is captured or sent; a visible picker (or our app not in front for a screencap) exits 93.
//     The emulator never runs the probe; a playground serial runs it for the r26 coordinate-input gate and for --wait-s picks. Residuals, not guarded here (the run brief covers them): adj 0 is a proxy
//     for "in front" (a process running a service callback also gets it); anything drawn over our app in a full frame (status bar,
//     heads-up notifications, the keyboard's clipboard strip, the Edge panel, bubbles, toasts, a split-screen neighbour); the notification
//     shade and the keyguard (our app can keep adj 0 beneath them, and WAKEUP and POWER are navigation keys); pickers other than
//     DocumentsUI (the Android 14+ Photo Picker, the intent chooser), which the input gate does not see; a picker that appears and
//     vanishes between the two probes; CDP input and page scripts inside our app, which are outside the guard.
//
//   Playground mode (2026-11-13, MC-1666): the two spare Note 9s, 29f3cde9193f7ece and 2ac80128013f7ece, hold only
//   synthetic data. Those two serials, and no other, run in PLAYGROUND mode. Membership is the exact --serial string
//   against the constant PLAYGROUND_SERIALS below: no flag, env var, state file or log content can add a serial or
//   turn it on (emulator-5580 stays a plain full-access serial; a near-miss serial is restricted). The guard stays
//   mandatory as the audit log: every call is logged, a playground-allowed call also gets a `PLAYGROUND serial=...`
//   line, the serial lock stays (an adb call is always sent `-s <--serial>`; `-s`/`-P` inside the adb args is refused),
//   and everything r11 allows still applies. On a playground serial only, in addition:
//     the Note 9 profile (r3, 2026-11-19) below judges plain adb calls by a denylist of danger zones instead of the r11 allowlist.
//
//   Note 9 profile (r3, 2026-11-19, lane B): the two Note 9 serials only (the exact-serial rule above; no flag, env var, scope
//   file, state file, log line or adb argument selects or widens it). Plain adb calls pass unless they name a danger zone or
//   break a shape rule; the device's own permissions are the only other limit. The Tab, every unknown serial and emulator-5580
//   keep their own rules unchanged.
//     Verbs: shell, exec-out, push, pull, install, install-multiple, uninstall, logcat, forward, reverse, get-state,
//       start-server, wait-for-device and `reboot` without an argument. Another verb, a leading global option (-s -t -d -e -H -P
//       -L --one-device) and a non-printable-ASCII argument exit 97, so a call cannot be steered at another device.
//     shell/exec-out: any command string (pipes, ;, &&, redirects, $(...), quotes, globs in arguments), never a bare shell or a
//       shell option. `exec-out screencap -p --out <png>` keeps its PNG path. input needs no locate, typing grant or input lock.
//       pm clear/uninstall of the test app need no --own-package. am (the r17 My Files pin and character rule do not apply),
//       settings, dumpsys and cmd pass outside the danger zones. A command NAME built by a glob or brace exits 97 (spell it out).
//     push: any local source to any absolute device path (--sync allowed); pull: [-a] <absolute device path> <a new path
//       directly in the run folder, never the log or state file>; install [-r -d -t -g] <.apk>; install-multiple <.apk>...;
//       uninstall [-k] <package>; logcat with any arguments; forward of an own port (--own-ports).
//     reverse: `tcp:<own> tcp:<own>`, `--remove tcp:<own>` or exactly `--list`. The host end is refused (89, DZ-10) when it is
//       the host adb server (5037, ANDROID_ADB_SERVER_PORT or the port of ADB_SERVER_SOCKET) or an emulator port (5554-5585):
//       a program on the phone could drive every other attached device through it. Those env vars only narrow; they never
//       select a profile. Reverse bounds routes to host processes on reversed own ports; what such a process serves or
//       forwards (the RisuAI node server /proxy, /proxy2, /proxy-stream-jobs and /hub-proxy, a Vite dev proxy, Fiddler,
//       Charles, host browser DevTools ports, other agents' servers) is NOT enforced here; the run brief and the log check do that.
//   Danger zones, exit 89, the call is not sent (stop that line of work, never retry a variant). The scan is on lower-cased
//   text with ${IFS} and $IFS read as a blank, then quotes and backslashes removed:
//     DZ-1 contacts, call log, SMS/MMS, calendar, voicemail, blocked numbers, SIM phonebook; DZ-2 outbound calls and messages
//     (call, endcall, dial, phone, tel:, sip:, sips:, scheme=tel|sip|sips|callto, smsto, mmsto, callto, mailto, sendto, emergency, and the decimal key codes 5, 6, 207, 208 of
//     `input keyevent`); DZ-3 accounts and sync (also adb backup/restore); DZ-4 device
//     admin, lock credentials, anything that cuts adb off (adb_enabled, svc usb, user restrictions, switch-user); DZ-5 wipe,
//     recovery, reboot with a target, shutdown; DZ-6 pm/cmd package removal, disable, hide, suspend or clear of anything but
//     the test app (io.github.yor42.risutanium, whole command only, so send pm clear and pm uninstall as their own call);
//     DZ-7 root, remount, verity, su, block devices; DZ-8 network on: svc wifi|data|bluetooth|nfc enable (`svc wifi enable|disable` passes only inside an open Wi-Fi window, r25), cmd wifi, airplane
//     off, the radio keys (wifi_on, mobile_data, airplane_mode_on, bluetooth_on ...) anywhere in the text, proxy, Private DNS,
//     VPN and tether settings, ifconfig, ip, iptables, tcpip, usb, adb.tcp.port, android.bluetooth.adapter.action, and a
//     com.android.settings/ component naming wifi, network, account, security or reset (the exact reads
//     `settings get <ns> <radio or proxy key>` and `settings put global http_proxy :0` pass); DZ-9 risuai, realm, discord; DZ-10 other devices and host-wide adb verbs
//     (connect, disconnect, pair, reconnect, kill-server, emu) and the reserved reverse host ports above; DZ-11 network,
//     location and identity dumps: dumpsys and cmd must name a service first ([a-z][a-z0-9_.]*) or be exactly `-l`; bare,
//     option-first and built forms are refused, and so is any service or argument word (split on . / :) that starts with the
//     deny family (wifi, net, conn, location, telephony, phone, sim, account, content, bluetooth, dns, vpn ...), plus the dump
//     words bugreport*, dumpstate*, incident*, /misc/wifi and wpa_supplicant; DZ-12 a push source (or a file anywhere inside a
//     directory source, walked up to 10000 entries) named key.txt, keystore.properties, adbkey or ending .jks, .keystore, .p12
//     (a push source name holding `:` or `~<digit>` is 97); DZ-13 monkey, which can reach any screen.
//   Not enforced (named residuals): UI taps (the Wi-Fi tile, Settings, including Developer options, Connections and the lock
//     screen, and Settings screens under names other than the five Settings words); strings the device shell builds at run
//     time (variables, eval, base64, sh -c); what a pushed script or binary does; a tool started by its Java class through
//     app_process (monkey, input); Samsung services beyond the deny prefixes; output of allowed services that can carry names
//     (notification --noredact, activity broadcasts, batterystats, logcat, UI dumps, screencaps); a renamed key file, an 8.3
//     short name or a `:` stream suffix as a file inside a directory source, a link inside a pushed directory; Samsung
//     auto-join of a saved network if the radio comes on. The r14, r15 and r17 forms still work and are no longer the limit.
//     Tests: test/note9-profile.test.ps1.
//
//   r17 (2026-11-18, CHORE-128 S13): Samsung My Files on phone 1 (29f3cde9193f7ece) only, to share synthetic Download/c128-*
//     files into the app. `adb -- shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` (exactly this string),
//     and `pick --myfiles --name <text>`, `tap --myfiles`, `hold --myfiles --duration-ms <n>`. --myfiles on any other serial
//     exits 97 (restricted serials 95 as before), on any other verb exits 2, and any `am` command naming the My Files package
//     other than the one start string exits 97. pick --myfiles accepts only a name of the form c128-<1-72 of [A-Za-z0-9._-]>
//     or one of the fixed texts Download, Internal storage, Share and the Korean forms of those, or the share-sheet target
//     RisuTanium; the destructive menu texts (Rename, Delete, Move, Copy, Compress, Extract, Trash, Details, Empty, Create
//     and their Korean forms) are named in the refusal. My Files must be the front package (oom_score_adj 0), else exit 93;
//     for the share-sheet target it may also be merely visible (adj 100) behind the sheet. A locate read with --myfiles can only
//     be used by tap/hold --myfiles, which repeat the foreground check; a locate read without it cannot be used with --myfiles.
//     Enforced only for the --myfiles forms and for any `am` line that names the My Files package. Nothing else about My Files is
//     enforced, and phone 2 is NOT protected on these paths (all pre-existing, unchanged by r17; the run brief needs a STOP rule):
//       - raw `input tap X Y` and `input keyevent` (any KEYCODE_*) stay allowed on both playground phones as in r11 (r26: a coordinate form
//         is refused while a system file picker is visible);
//       - a plain `pick --name <text>` (any [A-Za-z0-9._-]{3,80} text, so Delete, Rename, Move, Copy, Details too) and a plain
//         `tap` on it work in My Files on both playground phones, with no foreground check against My Files;
//       - `hold` and `swipe` accept an agent-chosen --own-package, including com.sec.android.app.myfiles, on both phones;
//       - an implicit `am start` without -n (for example -a android.intent.action.MAIN -c android.intent.category.APP_FILES, or
//         GET_CONTENT) passes on both playground phones and, for am, on the emulator, so a file app can be opened on phone 2;
//         so does `am start` of a bare package or component, or -n of whatever package --own-package names;
//       - raw `input swipe X1 Y1 X2 Y2 [ms]` (a long press or a drag) stays allowed on both playground phones (r26: not while a picker is visible).
//       `swipe` with --own-package com.sec.android.app.myfiles and raw `input swipe` are handled by the run's STOP rules until r18.
//     r17 also refuses (exit 97), on every serial except the Note 9 profile (r3), any `am` shell line holding a character outside letters, digits, space and
//     . _ : / % + = @ - (so no brace expansion, glob, quote, backslash, $ or backtick can rebuild a refused My Files name after the check).
//     Also not enforced: the folder a c128-* name sits in, and which row Share acts on. Tightening these is a separate decision.
//
//   r20 (CHORE-848, link forms): (1) emulator-5580 (neither restricted nor a Note 9): an `am start` shell line passes only as
//     `am start [-W] -n io.github.yor42.risutanium/<[A-Za-z0-9._]+>` (blanks collapse; the package is the constant PG_PACKAGE, and the
//     r11 rule still needs --own-package to name it), else exit 97 and nothing is sent. Restricted serials keep their own rules, including
//     the am-start scope class, which opens -n of whatever package --own-package names (named residual). (2) Note 9 profile: the danger-zone
//     scan also runs once on the percent-decoded text (%XX, both hex cases, no +, malformed % left as written; shell, exec-out, push
//     destination, pull source); the raw result stands and the decoded pass only adds a refusal. Double encoding (%2561) passes (named
//     residual), and a harmless name that decodes to a zone word is refused. DZ-2 also names mmsto, callto, sip:, sips: and scheme=tel|sip|sips|callto.
//     Tests: test/link-forms.test.ps1.
//
//   r21 (CHORE-834, kit forms and --kit): (1) the two Note 9 serials also accept exactly `forward --list`, `forward --no-rebind tcp:<own>
//     localabstract:webview_devtools_remote_<1-7 digits>` and `reverse --no-rebind tcp:<own> tcp:<own>` (a reserved host end is 89 DZ-10 first,
//     then both ends must be own ports, else 97); every near miss is 97. The forward host end has no DZ-10 check, as with plain forward.
//     (2) `--kit` (before `--`) marks a plain adb call built by the device kit's own builders (lib.ps1 Get-GuardArgList, chatshell-cdp
//     device lib.mjs guardedAdb). A `--kit` plain adb call on any serial outside PLAYGROUND_SERIALS is refused before anything is sent: 97 on
//     emulator-5580, 95 on restricted and near-miss serials; `--kit` with any other verb is exit 2. On a Note 9 the flag changes nothing: the
//     call takes exactly the path it takes without it. An agent's direct call without `--kit` is judged as before. The kit's guarantee holds for
//     one unmodified checkout whose script, lib and guard are siblings; the residuals (the node and adb found on PATH, ADBG_FAKE_ADB_SCRIPT,
//     child scripts the caller names, a modified tree) are listed in README.md.
//     Tests: test/kit-forms.test.ps1, test/kit-flag.test.ps1.
//
//   r22 (file-chooser; MC-2713 (4), maintainer MC-2724 two roots, MC-2725 adb tap, MC-2726 two counted failures):
//     the verb `file-chooser` hands one named, already-pushed synthetic file to the app's own <input type=file> over CDP, so no
//     system picker is ever operated. Only the two Note 9 serials run it (restricted, unknown and near-miss serials exit 95 before any
//     adb call, emulator-5580 exits 97). It is not a plain adb call: `-- file-chooser ...` stays 97, `--kit` is exit 2.
//     Usage (options only, no `--` section):
//       node adbg.mjs file-chooser --serial <s> --log <log> --state <state> --own-package io.github.yor42.risutanium --own-ports <p,...>
//         --port <own port> --selector <css> [--text <exact innerText or aria-label>] --file <device path> [--timeout-s <1-30, default 10>]
//     --file is exactly /sdcard/Download/<name> or /sdcard/Android/data/io.github.yor42.risutanium/files/<name>, <name> being 1-100 chars of
//     [A-Za-z0-9._-] with no leading dot (no traversal, no other folder). --state must hold an `offset` record (integer x and y, 0-4000).
//     Order of checks, every one before any CDP method: serial; strict option walk (each key once, with a value); own package, port,
//     file, selector, text, timeout; state and offset; the cap (98 once two counted failures are recorded in --state); then the device
//     file (`[ -f p ] && [ ! -h p ] && stat -c %s p`, a regular non-symlink file of size above 0, else 4); the forward (`adb forward
//     --list`: exactly one line for this serial and tcp:<port>, to localabstract:webview_devtools_remote_<pid>, else 5, or 96 for a
//     foreign remote or a doubled line); the pid (pidof must list the socket's pid, else 96); the front check (the socket pid's
//     oom_score_adj is 0, else 93); /json/version (Android-Package must be our package, redirects refused, else 96) and /json (exactly
//     one page, and a ws:// URL on 127.0.0.1 or localhost, the same port, path /devtools/page/<id>, else 96). The raw forward list is
//     never printed or logged. One WebSocket, a buffered message router, and every reply must carry a `result` and no `error`.
//     Methods sent, at most 9 sends, nothing else: Runtime.evaluate (the locate-css probe: exactly one match, fully in view, on top, else
//     6), Page.enable, Page.setInterceptFileChooserDialog {enabled:true}, then and only if both replies were results the one
//     `input tap` at the probed centre (offset + rect * devicePixelRatio), Page.fileChooserOpened (queue first; wait --timeout-s),
//     DOM.setFileInputFiles with exactly the one validated path and the event's backendNodeId, DOM.resolveNode, Runtime.callFunctionOn
//     (awaitPromise; the page reads up to 64 KiB of the file through its own File and reports count, name, size and bytes read),
//     Runtime.releaseObject, interception off, Page.disable. Exit 0 needs the page to have read min(65536, size) bytes of a file with the
//     expected name and the device's size, and both cleanup replies to be results; stdout is `file-chooser ok name=<n> size=<n> head=<n>
//     mode=<m>`. No die() and no process.exit runs between Page.enable and the end of the cleanup: any thrown error becomes 7 and the
//     cleanup and the cap still run. Exit codes: 2 usage (incl. no offset record), 4 device file missing/not regular/empty, 5 no forward,
//     transport failure before Page.enable, page count not 1, evaluate protocol failure or an unexpected error before Page.enable,
//     6 element check, 7 from Page.enable on (interception refused, tap failed, chooser not opened or malformed, file not set, content
//     not read or mismatched, interception off not acknowledged), 93 app not in front, 95/97 serial, 96 the port reaches something that
//     is not our WebView page, 98 cap. Counted toward the cap in --state (`fileChooserErrors`): 4, 5, 6, 7, 93, 96. Not counted: 2, 95,
//     97, 98. If the chooser does not open while a system picker is in front, the reason says: press Back once via the guard and stop;
//     the verb itself never sends a key and never taps anything but the probed control. Residuals, named: a killed process skips the
//     cleanup (Chromium scopes interception to the session); the forward-to-HTTP gap (an own port is agent-exclusive); the offset record
//     carries no serial; a fresh --state resets the cap; the picker is never shown only for controls that open an <input type=file>
//     in a WebView that honours interception.
//     Tests: test/file-chooser.test.ps1.
//
//   r23 (#647, MC-3773, MC-3774; device lease helper cleanup): on the two Note 9 serials only, `uninstall <pkg>` with exactly one positional
//     is also allowed when the RAW token matches NOTE9_HELPER, ^dev\.risu\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$ (case-sensitive, no
//     normalisation), so a row can remove a helper app it installed. `uninstall -k <pkg>` (two arguments), the shell `pm uninstall|clear` forms,
//     every other package and every other serial keep their refusal (DZ-6, 89; emulator-5580 97; restricted 95). The lease controller holds
//     a copy of the same pattern; both are tested against the same hazard list. Tests: test/lease-reset.test.ps1.
//
//   r24 (#2436, MC-14172, MC-14177, MC-14179; SAF folder confirm on the two Note 9 serials): `pick --confirm folder --folder F [--wait-s n]`.
//     F is adbg-synth-<a-z0-9-> or exactly RisuSafSelftest. One process proves the tree screen (breadcrumb F, the confirm button of the save
//     bar labelled with F, in either wording, 'F' plus a localized tail or ALLOW ACCESS TO "F" (#2683), no filename field, no dialog), presses "Use this folder", re-reads the screen up to 5 times, proves the Allow dialog
//     and presses Allow, at most 15 s after the tree tap, with no foreign action line in the log in between. After the tree tap any failed
//     check presses no Allow, sends one Back only while a picker is in front, logs an ABORTED line and exits 85 (the row is owed). Scripted
//     rows prove the app-level grant only (MC-14174). Exit codes added: 85 abort after the tree tap, 91 `--wait-s` timeout (also on `pick --id`
//     and `pick --name`), 94 a gesture refused by the protected-node rule. Every pick locate records the protected picker controls of its own dump;
//     tap, tap-home, hold and swipe refuse (94) a locate that overlaps one or has no valid record. Only the r18 save locate is exempt.
//     `tap --x/--y` on a `pick --id` locate exits 99, and `pick --name allow` exits 2. Coordinate taps (raw `input tap`, `locate-shot` or
//     `locate-css` plus `tap`) on picker controls are gated by r26 below. Tests: test/pick-saf-folder.test.ps1.
//
//   r25 (#2428, MC-14170, MC-14171, MC-14176; Wi-Fi window on a leased Note 9): `wifi-window open|close|status --serial <s> --log <log>`, the two Note 9
//     serials only (restricted serials 95, emulator-5580 97, the Tab S9 stays 95). `open --lease <request> --token <token> --minutes <1-60>` needs a live
//     lease of that request on this serial with the right token and no owed reset; it reads the prior Wi-Fi state, records {request, serial, prior,
//     openedAt, endsAt} in the lease state, sends `svc wifi enable`, re-reads the record and reads Wi-Fi back as on within 15 s (else it restores and
//     exits 4). `close --lease --token` restores the prior state, reads it back and clears the record; it still works after the lease lapsed (logged as
//     close-after-lapse) or the window ended (close-after-end). `status` prints the window or `none`. Inside an unended window of the request, and only
//     then, the exact plain call `shell svc wifi enable|disable` with `--lease` and `--token` passes DZ-8; everything else DZ-8 names stays 89.
//     Every call on a playground serial first reads the record: one that has ended (time passed or lease not live any more) is restored to its prior
//     state and cleared before the call runs, and a record that cannot be read or verified, or a restore that does not read back, exits 88 on every
//     call. An idle serial writes no line and makes no adb call for this. The lease controller refuses `lease-release` while a record exists.
//     Exit codes added: 86 a window already exists, none to close, or it was closed concurrently; 87 lease, token or transition refusal; 88 window state
//     unavailable. The token is never logged, printed or sent to adb. Test seam, only under ADBG_FAKE_ADB_SCRIPT: ADBG_WORKFLOW_ROOT names another
//     workflow root (never the live one); without it a fake run sees no record and refuses wifi-window and --lease/--token with exit 2.
//     Tests: test/wifi-window.test.ps1, .claude/scripts/workflow-lease.test.mjs.
//
//   r26 (#2439, MC-12350, MC-14172; #2423): coordinate input on the two Note 9 serials is gated on a visible system file picker, with the r19
//     probe and verdict (picker visible = any picker pid below adj 300 or unreadable; unreadable probe = unknown). One probe per call.
//       - a plain shell or exec-out text that holds an `input` command other than `text` or `keyevent` (a source word such as touchscreen and the
//         options -d/--display <id> are skipped first) is probed before it runs: unreadable exits 90, a visible picker exits 93, and only the probe
//         is sent. Back, keys, text and other commands (sendevent included) do not probe, except a text that names the word input as a command word (dumpsys input, ls /dev/input), which probes and may exit 93;
//       - tap, tap-home, swipe and hold on a locate whose label is not pick:, pick-id: or pick-myfiles: probe before the locate is used: 90 or 93,
//         the locate is consumed and nothing is sent. Pick locates never probe (MC-2273 and the protected-node rule stay as they are).
//       #2423: a file-chooser read-back rejection on a --file under /sdcard/Download adds a hint to push to the app's own files folder; exit 7 and
//       its count are unchanged. Accepted residuals: compound or wrapped shell texts are probed once before they run and not gated
//       further; races, device-built strings, other pickers and adj below 300 as a proxy for visible are not guarded. Tests: test/picker-coord.test.ps1,
//       test/file-chooser.test.ps1 FC-36.
//
//   node adbg.mjs pick <common> --state <run>/guard-state.json --name <exact-name>
//     MC-1438 picker helper. One device-side command dumps the UI to a device file, greps for the exact
//     text, prints only the bounds, and deletes the dump by its exact name. Output: `match bounds=[l,t][r,b]`
//     or `no-match`. The first no-match (or more than one hit) exits 3, writes a PICK-LOCK line to the log
//     and locks the state; any later pick in a run whose log or state holds the lock is refused (exit 98).
//     A transport or dump error exits 4 and does not lock (at most 2 errors per run, then refused).
//
//   node adbg.mjs pick <common> --state <run>/guard-state.json --id com.android.documentsui:id/<name>
//     MC-2303, MC-2306. Playground serials only (emulator-5580 exits 97, restricted serials 95). The id must match
//     ^com\.android\.documentsui:id/[a-z][a-z0-9_]{0,79}$ exactly (ASCII, works in any UI language) and the options
//     are strict: only --serial --log --state --id --own-package --own-ports, each once, each with a value, no `--`
//     section, never together with --name (all exit 2, no adb call). It shares the dump/grep/rm device command, the
//     PICK-LOCK and the two-error cap with --name, and matches ` resource-id="<id>"` exactly. Before the dump a
//     system file picker (com.android.documentsui or com.google.android.documentsui, oom_score_adj 0) must be in
//     front, else exit 93 with no dump and no PICK-LOCK; that refusal counts toward the two-error cap of both forms.
//     r18 (2026-11-18, CHORE-227 D1 save rows): --id also accepts exactly one other id, android:id/button1 (the Save button of the
//     Samsung save picker, CREATE_DOCUMENT; KEYCODE_ENTER does not press it while the filename field is unfocused). Exact match only:
//     android:id/button10, android:id/button2, android:id/title and every other android:id/* are refused (exit 2, no adb call). All
//     other checks are unchanged (playground serials only, 95 and 97, the front system picker exit 93, PICK-LOCK, two-error cap).
//     Save-screen proof, fail-closed: the same single dump must also hold a node whose resource-id is android:id/title and whose
//     class is android.widget.EditText (the filename field). On a replace or overwrite confirmation dialog button1 means "replace",
//     and that dialog has no such field. Without the node the device command prints ADBG-NO-SAVE-FIELD instead of bounds (the dump
//     is still removed), nothing is located or tapped, and the guard exits 4 with `button1 refused: no save-screen filename field in
//     the dump`: a pick error (counts toward the two-error cap, sets no lock), not a no-match. The log names `pick --id
//     android:id/button1 (save confirm, r18)`.
//
//   node adbg.mjs file-chooser <common> --state <state> --port <own cdp port> --selector <css> [--text <label>] --file <device path> [--timeout-s <1-30>]
//     Note 9 serials only; see the file-chooser paragraph above (the r22 block).
//
//   node adbg.mjs offset --state <state> --log <log> --x <px> --y <px>
//     Records the WebView's top-left on screen in device pixels.
//
//   node adbg.mjs locate-css --state <state> --log <log> --own-ports <p> --port <own cdp port> --url-contains <app url text>
//     Read-only CDP read of exactly one element: it must be inside the viewport and be the element (or contain
//     the element) at its own centre per elementFromPoint. Writes a locate record in device pixels and prints
//     only the selector and the bounds (never page text).
//
//   node adbg.mjs locate-shot --state <state> --log <log> --png <newest screencap> --label <control> --box l,t,r,b
//     Records a box the agent found by pixel analysis in the newest screencap this guard wrote with the
//     same --state (at most 10 s old). For surfaces where UI dumps are banned, such as the notification shade.
//
//   node adbg.mjs proc-tasks <common> --own-package <app id> --pid <n>
//     Per-thread tid, comm, utime and stime of one process; the device command first checks that its cmdline is
//     the own package or a WebView sandboxed renderer (exit 96, nothing read, otherwise).
//
//   node adbg.mjs net-status <common>  (MC-2274, playground serials only) Reads settings global wifi_on and dumpsys connectivity and prints only "wifi_enabled=on|off|unknown associated=yes|no|unknown validated=yes|no|unknown" (exit 4 when any is unknown, including a network entry the guard cannot parse); the raw output is never printed or logged. Restricted serials 95, other serials 97, any -- arguments 2.
//
//   node adbg.mjs tap <common> --state <state> [--max-age <s, 1-10, default 5>] [--x <px> --y <px>]
//     Taps the newest locate record (or a point strictly inside it). Refused (exit 99) without a record, when
//     it is older than --max-age, or when it was already used. Each record allows exactly one tap.
//
//   node adbg.mjs tap-home <common> --state <state> --delay-ms <integer 0-500> [--max-age <s>] [--x <px> --y <px>]
//     The only chained verb (CHORE-719): one tap exactly as `tap` (full-access serials only, a fresh unused locate
//     that it consumes, same refusal codes), then after the fixed delay `input keyevent KEYCODE_HOME` in the same
//     process. A failed tap sends no HOME. It logs both steps and a `tap-home timing` line with the tap-to-HOME gap.
//     It writes no typing grant, so `input text` after it is refused. Restricted serials refuse it even with a scope.
//
//   node adbg.mjs swipe <common> --own-package <app id> --state <state> --duration-ms <50-5000>
//        (--dx <px> --dy <px> | --to-x <px> --to-y <px>) [--max-age <s>]
//     MC-1539. Starts at the centre of the newest fresh, unused, same-serial locate (the same checks as `tap`, and
//     the locate is consumed). The end is the start plus --dx/--dy (integers, |dx| and |dy| at most the screen
//     size the locate recorded, else 3000) or an explicit --to-x/--to-y inside the screen (0 up to the recorded
//     size, else 3000). Sends exactly `input swipe x1 y1 x2 y2 ms`. Before it sends, a read-only foreground check
//     (`pidof <own package>`, then `cat /proc/<pid>/oom_score_adj` must read 0, the top app) must find our own
//     package in front; otherwise exit 93 and nothing is sent. On playground serials only, com.android.documentsui
//     or com.google.android.documentsui in front (same oom_score_adj 0 test, own package checked first) also passes
//     (MC-2273, the system file picker) and logs `PLAYGROUND ... front=<pkg>`, but only on a pick locate (r26: on any other
//     locate a visible picker refuses with 93). It writes no typing grant.
//   node adbg.mjs hold <common> --own-package <app id> --state <state> --duration-ms <100-5000> [--max-age <s>]
//     A long press: `input swipe x y x y ms` (zero distance) at the centre of the locate, same rules as `swipe`.
//   Restricted serials always refuse swipe and hold (exit 95), even with a tap scope.
//
//   HARD STOP after a failed locate (MC-1539). When pick, locate-css or locate-shot exits non-zero for a serial, the
//   guard records an input lock for that serial in --state and as an INPUT-LOCK line in --log. While it is set,
//   every input-sending command (tap, tap-home, swipe, hold, `input keyevent` of any key including BACK, HOME,
//   DPAD and PAGE_DOWN, `input text`, the edit keys) is refused with exit 92 and the log line
//   `refused: input after failed locate`. Only a later SUCCESSFUL locate for that serial clears it. Read-only
//   commands (screencap, locate, reads) stay allowed. A restricted-serial refusal of the verb itself (exit 95)
//   attempted no locate and sets no lock. A locate that fails without a valid --serial
//   never reached a device and sets no lock; the lock is strictly per serial. This closes the 2026-11-12 cloud UI run breach (guard log line 409): a failed locate followed by
//   KEYCODE_BACK before any fresh locate. Exit codes added: 92 input lock, 93 own package not in front (pick --id: no system file picker in front; r19: a system file picker visible), 90 picker probe unreadable (r19, restricted serials; r26, a Note 9 coordinate input), 7 file-chooser from Page.enable on (interception refused, tap failed, chooser not opened, file not set or not readable, interception off not acknowledged).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { lstatSync, readdirSync, statSync } from 'node:fs'

const argv = process.argv.slice(2)
const sub = ['pick', 'locate-css', 'locate-shot', 'offset', 'tap', 'tap-home', 'swipe', 'hold', 'proc-tasks', 'net-status', 'file-chooser', 'apk-readback', 'wifi-window', 'tabfolder'].includes(argv[0]) ? argv.shift() : 'adb'
const sep = argv.indexOf('--')
const opts = sep < 0 ? argv : argv.slice(0, sep)
const rest = sep < 0 ? [] : argv.slice(sep + 1)
const opt = (name) => { const i = opts.indexOf(name); return i < 0 ? null : opts[i + 1] ?? null }
const now = () => new Date().toISOString()
const serial = opt('--serial')
const log = opt('--log')
const statePath = opt('--state')
const ownPorts = (opt('--own-ports') ?? '').split(',').filter((p) => /^\d{2,5}$/.test(p))
// ownLines collects the action lines this process writes once a confirm form starts tracking them (null otherwise). logLine returns the
// line exactly as written, timestamp included, so a caller can find that very line in the log again.
let ownLines = null
const logLine = (text) => {
  if (!log) return ''
  const line = `${now()} ${text}`
  appendFileSync(log, `${line}\n`)
  if (ownLines !== null && ACTION_LINE.test(line)) ownLines.push(line)
  return line
}
const die = (code, msg) => { logLine(`REFUSED/ERROR exit=${code}: ${JSON.stringify(msg)}`); console.error(`adbg: ${msg}`); process.exit(code) }
// Guard-only options belong before `--`. Logcat also uses --pid, --file and --id.
const GUARD_ONLY_FLAGS = new Set([
  '--serial', '--log', '--state', '--out', '--own-package', '--own-ports', '--kit', '--scope-file', '--myfiles',
  '--name', '--x', '--y', '--dx', '--dy', '--to-x', '--to-y', '--delay-ms', '--duration-ms', '--max-age',
  '--png', '--label', '--box', '--port', '--selector', '--text', '--url-contains', '--timeout-s', '--expect-sha256',
  '--confirm', '--folder', '--wait-s', '--lease', '--token', '--minutes',
])
if (sub === 'adb') {
  const misplaced = rest.map((arg) => arg.split('=', 1)[0]).find((flag) => GUARD_ONLY_FLAGS.has(flag))
  if (misplaced !== undefined) {
    die(2, `${misplaced} is an adbg option and goes before --; use it with its documented adbg verb`)
  }
}
if (!log) { console.error('adbg: --log is required'); process.exit(2) }
// r21: --kit (before `--` only) marks a plain adb call built by the device kit. It can only refuse: the serial check sits in the plain adb path,
// and every other verb rejects the flag here, before the locate-lock exit hook below is registered.
const kit = opts.includes('--kit')
if (kit && sub !== 'adb') die(2, '--kit belongs to plain adb calls (routed kit scripts use no other verb)')
// On plain adb calls --own-ports is a comma list of single ports. A range would otherwise be dropped by the filter above and every port
// refused as not own; the other verbs keep their own --own-ports checks.
const rawOwnPorts = (opt('--own-ports') ?? '')
if (sub === 'adb' && rawOwnPorts !== '' && rawOwnPorts.split(',').some((p) => !/^\d{2,5}$/.test(p))) {
  die(2, `--own-ports takes a comma list of ports such as 9465,9466,6271, not a range or another form (got ${JSON.stringify(rawOwnPorts)})`)
}
if (sub === 'adb') {
  // adb forwards and reverses are removed one port per call: there is no range form, and the own-ports list is comma-separated.
  if ((rest[0] === 'forward' || rest[0] === 'reverse') && rest.slice(1).some((x) => /^tcp:\d+[-,]\d+/.test(x))) {
    die(2, `${rest[0]} takes one tcp:<port> per call; a range or list such as ${rest.slice(1).find((x) => /^tcp:\d+[-,]\d+/.test(x))} is not accepted. Remove each own port with its own call (--remove tcp:<port>); --own-ports is the comma list 9465,9466,...`)
  }
}

// Tests may set ADBG_FAKE_ADB_SCRIPT to a Node script that stands in for adb; the allowlist still applies.
const spawnAdb = (args, options) => process.env.ADBG_FAKE_ADB_SCRIPT
  ? spawnSync(process.execPath, [process.env.ADBG_FAKE_ADB_SCRIPT, ...args], options)
  : spawnSync('adb', args, options)
const emptyState = () => ({ picks: [], pickErrors: 0, locates: [], offset: null, pickLocked: false })
const loadState = () => (statePath && existsSync(statePath)) ? JSON.parse(readFileSync(statePath, 'utf8')) : emptyState()
const saveState = (s) => { writeFileSync(statePath + '.tmp', JSON.stringify(s, null, 2)); renameSync(statePath + '.tmp', statePath) }
// A push of a large fixture can outlast the default bound; every other plain call keeps 10 minutes.
const PUSH_TIMEOUT_MS = 7200000
const runAdb = (args, capture) => {
  logLine(`intent: adb -s ${serial} ${JSON.stringify(args)}`)
  const r = spawnAdb(['-s', serial, ...args], { encoding: 'utf8', windowsHide: true, timeout: args[0] === 'push' ? PUSH_TIMEOUT_MS : 600000, stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'] })
  const code = r.status ?? 1
  const exitLine = logLine(`exit=${r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)}: adb -s ${serial} ${JSON.stringify(args)}`)
  return { code, out: capture ? (r.stdout ?? '') : '', exitLine }
}
const needSerial = () => { if (!serial || !/^[A-Za-z0-9._:-]+$/.test(serial)) die(2, 'need a valid --serial') }
const needState = () => { if (!statePath) die(2, 'need --state') }
const ownPort = (p) => ownPorts.includes(p)

// ---- hard stop after a failed locate (MC-1539) ----
// A locate verb that exits non-zero locks input for its serial (state and log); only a later successful locate for
// the same serial clears it. The log copy lets an input call without --state see the lock too.
const LOCATE_VERBS = ['pick', 'locate-css', 'locate-shot']
// The lock is strictly per serial. A locate without a valid --serial never reached a device, so it sets no lock.
const validSerial = (ser) => !!ser && /^[A-Za-z0-9._:-]+$/.test(ser)
const lockKey = (ser) => ser
const logLocked = (key) => {
  if (!existsSync(log)) return false
  let v = false
  for (const l of readFileSync(log, 'utf8').split(/\r?\n/)) { const m = l.match(/^\S+ INPUT-(LOCK|UNLOCK) serial=(\S+)/); if (m && m[2] === key) v = m[1] === 'LOCK' }
  return v
}
// Playground serials (MC-1666) have no failed-locate input lock: none is recorded and none is enforced.
const inputLocked = (s) => validSerial(serial) && !playground && [lockKey(serial)].some((k) => (s?.inputLock && s.inputLock[k]) || logLocked(k))
const refuseIfLocked = (s) => { if (inputLocked(s)) die(92, 'refused: input after failed locate (a locate for this serial failed; run a successful locate before any input)') }
if (LOCATE_VERBS.includes(sub)) {
  process.on('exit', (code) => {
    try {
      if (!validSerial(serial) || playground) return
      const key = lockKey(serial)
      const s = loadState()
      // Exit 95 is the restricted-serial refusal of the verb itself: no locate was attempted, so nothing failed.
      if (code === 95) return
      if (code !== 0) {
        s.inputLock = { ...(s.inputLock ?? {}), [key]: { time: now(), verb: sub, exit: code } }
        if (statePath) saveState(s)
        logLine(`INPUT-LOCK serial=${key} verb=${sub} exit=${code}`)
      } else if ((s.inputLock && s.inputLock[key]) || logLocked(key)) {
        if (s.inputLock) delete s.inputLock[key]
        if (statePath) saveState(s)
        logLine(`INPUT-UNLOCK serial=${key} verb=${sub}`)
      }
    } catch { /* the exit code is what the caller sees; a lock write failure must not change it */ }
  })
}

// ---- plain allowlist ----
const META = /[;&`$()<>\\'"]/
// One file directly inside /sdcard/Download or /data/local/tmp; the name cannot start with a dot, so no
// `.`/`..` segment and no directory can be named.
const exactPath = { test: (p) => /^\/(sdcard\/Download|data\/local\/tmp)\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(p) }
const insideRunDir = (p) => {
  // A NEW file directly in the run folder, by an absolute path (adb resolves a relative path against its own
  // working directory). A plain name with an extension and no `~`, `:` or trailing dot rules out 8.3 aliases,
  // alternate data streams and device names; refusing an existing file protects the log, state and evidence.
  if (!p || /^-/.test(p) || !isAbsolute(p)) return false
  const runDir = resolve(dirname(log))
  const target = resolve(p)
  const name = basename(target)
  if (dirname(target).toLowerCase() !== runDir.toLowerCase()) return false
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+$/.test(name)) return false
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) return false
  const reserved = [log, statePath].filter(Boolean).map((f) => basename(resolve(f)).toLowerCase())
  if (reserved.includes(name.toLowerCase())) return false
  return !existsSync(target)
}
// Keys that move between screens or wake the device; they enter no text.
const NAV_KEYS = new Set(['3', '4', '19', '20', '21', '22', '26', '82', '92', '93', '111', '122', '123', '187', '224', '223', 'KEYCODE_DPAD_UP', 'KEYCODE_DPAD_DOWN', 'KEYCODE_DPAD_LEFT', 'KEYCODE_DPAD_RIGHT', 'KEYCODE_PAGE_UP', 'KEYCODE_PAGE_DOWN', 'KEYCODE_MOVE_HOME', 'KEYCODE_MOVE_END', 'KEYCODE_HOME', 'KEYCODE_BACK', 'KEYCODE_POWER', 'KEYCODE_MENU', 'KEYCODE_ESCAPE', 'KEYCODE_APP_SWITCH', 'KEYCODE_WAKEUP', 'KEYCODE_SLEEP'])
// Keys that edit or submit the focused field: allowed only inside the typing chain, like `input text`.
const TEXT_KEYS = new Set(['61', '66', '67', '112', 'KEYCODE_TAB', 'KEYCODE_ENTER', 'KEYCODE_DEL', 'KEYCODE_FORWARD_DEL'])
// Typing chain: `input text` (once) and text keys are allowed only when the previous action line in the log is
// a successful guarded tap on a fresh locate record (or a link of the same chain after it), and the state holds
// the grant that tap wrote. Typing into whatever happens to have focus is how agents typed blind.
const isTypingCall = (a) => a[0] === 'shell' && typeof a[1] === 'string' && (/^input text /.test(a[1].trim().replace(/ +/g, ' '))
  || (/^input keyevent /.test(a[1].trim().replace(/ +/g, ' ')) && a[1].trim().split(/ +/).slice(2).some((k) => TEXT_KEYS.has(k))))
const ACTION_LINE = /^\S+ (intent:|exit=|locate |tap |swipe |hold |offset |REFUSED|PICK-LOCK|match |no-match)/
const lastActionLine = () => {
  if (!existsSync(log)) return ''
  const lines = readFileSync(log, 'utf8').split(/\r?\n/).filter((l) => ACTION_LINE.test(l))
  return lines.length ? lines[lines.length - 1] : ''
}
const ownPackage = opt('--own-package')
const isOwnPackage = (p) => ownPackage !== null && /^[A-Za-z0-9._]+$/.test(ownPackage) && p === ownPackage
function allowedShell(cmd) {
  // Checked on the raw string, before any tokenising: a newline, tab or other control character would let
  // the device shell run a second command.
  if (/[^\x20-\x7e]/.test(cmd)) return false
  const c = cmd.trim().replace(/ +/g, ' ')
  const psm = c.match(/^ps -A( -o [A-Za-z0-9,]+)? \| grep ([A-Za-z0-9._:-]+)$/)
  if (psm) return true
  if (META.test(c) || c.includes('|') || c.includes('*') || c.includes('?')) return false
  const t = c.split(' ')
  const [v, a1, a2] = t
  switch (v) {
    case 'getprop': return t.length <= 2
    case 'date': return t.length <= 2
    case 'pidof': return t.length === 2
    case 'wm': return ['size', 'density'].includes(a1) && t.length <= 3 && (t.length < 3 || /^\d+$/.test(a2))
    case 'settings': return ['get', 'put', 'delete'].includes(a1) && ['system', 'secure', 'global'].includes(a2) && t.length >= 4 && t.length <= 5
    case 'am':
      if (['force-stop', 'kill'].includes(a1)) return t.length === 3 && isOwnPackage(a2)
      if (a1 !== 'start') return false
      // No URL data (-d, or any scheme://): a VIEW intent could open a browser or another service.
      if (t.includes('-d') || t.includes('--data') || c.includes('://')) return false
      for (let n = 0; n < t.length; n++) {
        if (t[n] === '-n' && !(ownPackage !== null && (t[n + 1] ?? '').startsWith(`${ownPackage}/`))) return false
      }
      return true
    case 'pm': return t.length === 3 && (a1 === 'path' || (a1 === 'clear' && isOwnPackage(a2)))
    // keyevent: navigation keys only, or the text-entry keys that the typing chain below gates.
    case 'input': return (a1 === 'text' && t.length >= 3) || (a1 === 'keyevent' && t.length >= 3 && t.slice(2).every((k) => NAV_KEYS.has(k) || TEXT_KEYS.has(k)))
    // data: the emulator's simulated mobile network, turned off for mock-only runs.
    case 'svc': return ['wifi', 'data'].includes(a1) && ['enable', 'disable'].includes(a2) && t.length === 3
    case 'cmd': return a1 === 'statusbar' && ['expand-notifications', 'collapse'].includes(a2) && t.length === 3
    case 'cat': return t.length === 2 && /^\/proc\/\d+\/(oom_score_adj|cgroup|stat)$/.test(a1)
    // The installed APK of the own package only (path as `pm path` prints it), for the install read-back.
    case 'sha256sum': return t.length === 2 && (exactPath.test(a1) || (ownPackage !== null
      && /^\/data\/app\/([A-Za-z0-9._=~-]+\/)?[A-Za-z0-9._=~-]+\/base\.apk$/.test(a1) && a1.includes(`/${ownPackage}-`) && !a1.includes('..')))
    case 'screenrecord': {
      // screenrecord [--time-limit 1-30] [--size WxH] [--bit-rate n] <one exact .mp4 file>
      const out = t[t.length - 1]
      if (t.length < 2 || !exactPath.test(out) || !out.endsWith('.mp4')) return false
      for (let i = 1; i < t.length - 1; i += 2) {
        const f = t[i], val = t[i + 1] ?? ''
        if (f === '--time-limit' && /^\d+$/.test(val) && +val >= 1 && +val <= 30) continue
        if (f === '--size' && /^\d{2,4}x\d{2,4}$/.test(val)) continue
        if (f === '--bit-rate' && /^\d{1,9}$/.test(val)) continue
        return false
      }
      return (t.length - 2) % 2 === 0 && t.includes('--time-limit')
    }
    case 'ls': return t.length === 2 && exactPath.test(a1)
    case 'rm': return t.length === 3 && a1 === '-f' && exactPath.test(a2)
    default: return false
  }
}
function allowedPlain(a) {
  const [v] = a
  // The two server-state probes take no arguments, so no other `*-server` verb or extra word can ride along.
  if (v === 'get-state' || v === 'start-server') return a.length === 1
  if (v === 'shell') return a.length === 2 && allowedShell(a[1])
  if (v === 'exec-out') return a.length === 3 && a[1] === 'screencap' && a[2] === '-p'
  if (v === 'logcat') {
    if (a[1] !== '--pid' || !/^\d+$/.test(a[2] ?? '')) return false
    for (let i = 3; i < a.length; i++) {
      if (a[i] === '-d') continue
      if (['-v', '-T', '-t'].includes(a[i]) && /^[A-Za-z0-9]+$/.test(a[i + 1] ?? '')) { i++; continue }
      if (a[i] === '-s' && /^[A-Za-z0-9_]+$/.test(a[i + 1] ?? '')) { i++; continue }
      return false
    }
    return true
  }
  if (v === 'forward' || v === 'reverse') {
    if (a[1] === '--remove') return a.length === 3 && /^tcp:\d+$/.test(a[2]) && ownPort(a[2].slice(4))
    if (a[1] === '--list') return false
    return a.length === 3 && /^tcp:\d+$/.test(a[1]) && ownPort(a[1].slice(4)) && /^(tcp:\d+|localabstract:[A-Za-z0-9_.-]+)$/.test(a[2])
  }
  if (v === 'install') { const f = a.slice(1).filter((x) => !['-r', '-d'].includes(x)); return f.length === 1 && /\.apk$/i.test(f[0]) }
  // pull: one named file (an extension is required, so a directory is not copied recursively) into the run
  // folder that holds --log.
  if (v === 'pull') return a.length === 3 && exactPath.test(a[1]) && /\.[A-Za-z0-9]+$/.test(a[1]) && insideRunDir(a[2])
  // push: the name never starts with a dot, so `.`, `..` and hidden names cannot be named.
  if (v === 'push') return a.length === 3 && /^\/sdcard\/Download\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(a[2])
  return false
}

// ---- playground additions (MC-1666): consulted only when `playground` is true, after allowedPlain refused ----
// The Note 9 profile (r3) answers every plain adb call on a playground serial before this code is reached, so allowedPlayground and
// playgroundPinned below no longer run for plain calls; they stay in place until a later cleanup.
const PG_INT = /^\d{1,5}$/
const PG_KEY = /^(KEYCODE_[A-Z0-9_]+|\d{1,3})$/
// Plain path segments only: no `..`, no `.` segment, no hidden-name tricks, no globbing or metacharacters.
const PG_SDCARD_DIR = /^\/sdcard(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*\/?$/
const PG_SDCARD_FILE = /^\/sdcard(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/
const PG_DUMP_TARGET = /^(\/dev\/tty|\/sdcard(\/Download)?\/[A-Za-z0-9_-][A-Za-z0-9._-]*|\/data\/local\/tmp\/[A-Za-z0-9_-][A-Za-z0-9._-]*)$/
// dumpsys arguments after an allowed service are read-only: the listed words change device state (battery set, the
// SurfaceFlinger stats toggles and clears ...). --latency and --timestats alone stay readable.
const PG_DUMPSYS_REFUSED = new Set(['set', 'reset', 'unplug', 'enable', 'disable', 'unforce', 'whitelist', 'step', 'write', 'suppress', 'clear', 'remove', 'kill', 'restart', 'stop', 'send', 'delete', 'add', 'override', 'trim', 'crash', 'sleep', 'wake', '--reset', '--clear', '--enable', '--disable', 'suspend_input', '--latency-clear', '--enable-layer-stats', '--disable-layer-stats', '--clear-layer-stats', '-enable', '-disable', '-clear'])
// The only services playground dumpsys may name with arguments: exact case-sensitive tokens (ServiceManager matches
// names exactly). Besides the four forms of PG_DUMPSYS_EXACT, any other service, bare dumpsys and a first argument
// starting with '-' are refused; net-status reports Wi-Fi state instead (MC-2281).
const PG_DUMPSYS_SERVICES = new Set(['activity', 'meminfo', 'gfxinfo', 'battery', 'power', 'package', 'webviewupdate', 'window', 'SurfaceFlinger'])
// `activity` routes to other components (broadcasts, service, provider ...); only these two exact sub-arguments.
const PG_DUMPSYS_ACTIVITY = new Set(['activities', 'processes'])
// Four dumps allowed only exactly as written, compared on the normalised arguments: no other argument, flag or case
// of these names is forwarded (MC-2287). They must stay out of PG_DUMPSYS_SERVICES, which would admit arguments.
const PG_DUMPSYS_EXACT = new Set(['thermalservice', 'diskstats', 'input_method', 'notification --noredact'])
const pgDumpsysArg = (x) => /^[A-Za-z0-9._:-]+$/.test(x) && !PG_DUMPSYS_REFUSED.has(x.toLowerCase()) && !/^(set-|force-|unforce)/i.test(x)
// logcat: reading only. -c/--clear, -G/--buffer-size, -P/--prune (change the buffer) and -f/--file, -r, -n (write a device file) are refused,
// as is any long option not listed, and a short cluster containing one of those letters.
const PG_LOGCAT_LONG = new Set(['--pid', '--uid', '--dividers', '--last', '--format', '--buffer', '--tail', '--since'])
function playgroundLogcat(args) {
  for (const x of args) {
    if (x.startsWith('--')) { if (!PG_LOGCAT_LONG.has(x)) return false; continue }
    if (/^-[A-Za-z]+$/.test(x)) { if (/[cGPfrn]/.test(x)) return false; continue }
    if (/^(\*|[A-Za-z0-9_.:-]+):[VDIWEFS]$/.test(x) || /^[A-Za-z0-9_.:-]+$/.test(x)) continue
    return false
  }
  return true
}
// Open-with/share intents (MC-2271, MC-2275): exactly two fixed `am start` templates. Only the URI and the MIME type
// come from the agent, each from a closed class; every other token position is compared against a constant.
const PG_INTENT_TARGET = 'io.github.yor42.risutanium/.MainActivity'
const PG_INTENT_TYPES = new Set(['image/png', 'image/jpeg', 'application/json', 'application/octet-stream', 'application/zip', 'application/x-zip-compressed'])
// U names one item (a MediaStore row or one primary-storage document), never a collection, tree or root URI string; a
// document id may name a directory, which grants that one row only. A read grant on a collection URI can widen what
// the grantee may query.
const PG_CONTENT_URI = /^(content:\/\/media\/external\/(images\/media|video\/media|audio\/media|file)\/[0-9]+|content:\/\/com\.android\.externalstorage\.documents\/document\/primary%3A(?:[A-Za-z0-9._-]|%2F)+)$/
const pgContentUri = (u) => PG_CONTENT_URI.test(u) && !u.includes('..')
function playgroundIntent(t) {
  const same = (xs) => xs.length === t.length && xs.every((x, i) => x === null || x === t[i])
  // The slots admit no blank and no character the device shell treats specially; widening them reopens command injection.
  if (t.length === 11) {
    return same(['am', 'start', '-a', 'android.intent.action.VIEW', '-d', null, '-t', null, '--grant-read-uri-permission', '-n', PG_INTENT_TARGET])
      && pgContentUri(t[5]) && PG_INTENT_TYPES.has(t[7])
  }
  if (t.length === 12) {
    return same(['am', 'start', '-a', 'android.intent.action.SEND', '-t', null, '--eu', 'android.intent.extra.STREAM', null, '--grant-read-uri-permission', '-n', PG_INTENT_TARGET])
      && PG_INTENT_TYPES.has(t[5]) && pgContentUri(t[8])
  }
  return false
}
function playgroundShell(cmd) {
  if (typeof cmd !== 'string' || /[^\x20-\x7e]/.test(cmd)) return false
  const c = cmd.trim().replace(/ +/g, ' ')
  if (META.test(c) || c.includes('|') || c.includes('*') || c.includes('?')) return false
  const t = c.split(' ')
  switch (t[0]) {
    case 'input':
      if (t[1] === 'tap') return t.length === 4 && PG_INT.test(t[2]) && PG_INT.test(t[3])
      if (t[1] === 'swipe') return (t.length === 6 || t.length === 7) && t.slice(2).every((x) => PG_INT.test(x))
      if (t[1] === 'keyevent') { const keys = t[2] === '--longpress' ? t.slice(3) : t.slice(2); return keys.length >= 1 && keys.every((k) => PG_KEY.test(k)) }
      return false
    case 'am': return t[1] === 'start' && (playgroundIntent(t) || (c === MYFILES_START && serial === MYFILES_SERIAL))
    case 'dumpsys':
      // An exact MC-2287 form; t is already trimmed and space-collapsed, so the joined string is the normalised
      // argument list. It must come before the service refusal, because these names are not in that set.
      if (PG_DUMPSYS_EXACT.has(t.slice(1).join(' '))) return true
      // Otherwise the first argument must be a listed service; bare dumpsys has none and no listed name starts with '-'.
      if (!PG_DUMPSYS_SERVICES.has(t[1])) return false
      if (t[1] === 'activity') return t.length === 3 && PG_DUMPSYS_ACTIVITY.has(t[2])
      // The one state-changing dumpsys form allowed: resetting the own app's frame counters, so frame stats can be
      // read per measurement window. Exact shape only, and only for the --own-package app.
      if (t.length === 4 && t[1] === 'gfxinfo' && t[3] === 'reset') return t[2] === 'io.github.yor42.risutanium' && isOwnPackage(t[2])
      return t.length <= 8 && t.slice(1).every(pgDumpsysArg)
    case 'uiautomator': {
      if (t[1] !== 'dump') return false
      const r = t.slice(2)
      if (r[0] === '--compressed') r.shift()
      return r.length === 0 || (r.length === 1 && PG_DUMP_TARGET.test(r[0]))
    }
    case 'ls': {
      const r = t.slice(1)
      if (r.length > 0 && /^-[alhRdF1]+$/.test(r[0])) r.shift()
      return r.length === 1 && PG_SDCARD_DIR.test(r[0])
    }
    case 'cat': return t.length === 2 && PG_SDCARD_FILE.test(t[1])
    default: return false
  }
}
// Chrome on Android saves a repeat .bin export as `local-YYYYMMDD - <time>.bin`. `adb shell` joins its arguments with
// spaces and the device shell splits them again, so the path travels inside single quotes in one command string.
// DL_BIN admits no quote, backslash, `$`, backtick, glob character, `/` or control character, so nothing inside the
// quotes is special to the device shell. Widening it to admit any of those reopens command injection.
const DL_BIN = /^\/sdcard\/Download\/local-[A-Za-z0-9._ -]{1,200}\.bin$/
const dlBin = (p) => typeof p === 'string' && DL_BIN.test(p) && !p.includes('..')
// The composed shell args for one validated export path, or null. The verb text is a constant, never agent input.
function dlBinShell(a) {
  if (a.length === 3 && a[0] === 'shell' && a[1] === 'sha256sum' && dlBin(a[2])) return ['shell', `sha256sum '${a[2]}'`]
  if (a.length === 4 && a[0] === 'shell' && a[1] === 'rm' && a[2] === '-f' && dlBin(a[3])) return ['shell', `rm -f '${a[3]}'`]
  return null
}
function allowedPlayground(a) {
  if (a[0] === 'shell') return (a.length === 2 && playgroundShell(a[1])) || dlBinShell(a) !== null
  if (a[0] === 'pull') return a.length === 3 && dlBin(a[1]) && insideRunDir(a[2])
  if (a[0] === 'logcat') return playgroundLogcat(a.slice(1))
  return false
}
// Playground pins: pm clear only of the hard-coded app id (and only when --own-package names it too), and logcat is
// bounded by -d, -t or -T. These apply on top of the r11 rules, to r11-allowed forms as well.
const PG_PACKAGE = 'io.github.yor42.risutanium'
// The system file picker may hold the foreground while a gesture runs (MC-2273): only these two exact packages count.
const PG_FRONT_PICKERS = ['com.android.documentsui', 'com.google.android.documentsui']
// r17 (CHORE-128 S13): Samsung My Files on phone 1 only, for sharing synthetic Download/c128-* files into the app. The start
// component is pinned to one string; the texts below are the only ones pick --myfiles can locate.
const MYFILES_SERIAL = '29f3cde9193f7ece'
const MYFILES_PACKAGE = 'com.sec.android.app.myfiles'
// The only characters an `am` shell line may hold (letters, digits, space and . _ : / % + = @ -): no brace, glob, bracket, quote,
// backslash, dollar or backtick, so the device shell cannot build a different word than the one the guard read.
const AM_LINE_SAFE = /^[A-Za-z0-9 ._:\/%+=@-]*$/
const MYFILES_START = `am start -n ${MYFILES_PACKAGE}/.external.ui.MainActivity`
// r20: the only `am start` emulator-5580 accepts, compared on the blank-collapsed line: the app's own explicit component, with an optional -W.
// The package is the constant, never --own-package, so no flag can name another app or an implicit (action or data) start.
const EMULATOR_AM_START = new RegExp(`^am start (-W )?-n ${PG_PACKAGE.replace(/\./g, '\\.')}/[A-Za-z0-9._]+$`)
const MYFILES_FILE = /^c128-[A-Za-z0-9._-]{1,72}$/
const MYFILES_SHARE_TARGET = 'RisuTanium'
// Download, Internal storage, Share and their Korean forms (literal UTF-8 in this file; Node reads .mjs as UTF-8).
const MYFILES_TEXTS = new Set(['Download', '다운로드', 'Internal storage', '내장 메모리', 'Share', '공유', MYFILES_SHARE_TARGET])
const MYFILES_DESTRUCTIVE_EN = /\b(rename|delete|move|copy|compress|extract|trash|details|empty|create)\b/i
// Rename, Delete, Move, Copy, Compress, Details in Korean.
const MYFILES_DESTRUCTIVE_KO = ['이름 변경', '삭제', '이동', '복사', '압축', '상세 정보']
// null when the text may be located in My Files, else the reason. The allowlist is the rule; the destructive list only names the reason.
function myFilesTextRefusal(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 80) return 'the text is empty or longer than 80 characters'
  if (MYFILES_FILE.test(text) && !text.includes('..')) return null
  if (MYFILES_DESTRUCTIVE_EN.test(text) || MYFILES_DESTRUCTIVE_KO.some((w) => text.includes(w))) return 'a destructive My Files menu text (rename, delete, move, copy, compress, details ...)'
  if (MYFILES_TEXTS.has(text)) return null
  return 'not a c128-* file name, Download, Internal storage, Share or the RisuTanium share target'
}
function playgroundPinned(a) {
  if (a[0] === 'logcat') return a.some((x) => ['-d', '-t', '-T'].includes(x))
  if (a[0] === 'shell' && typeof a[1] === 'string') {
    const t = a[1].trim().replace(/ +/g, ' ').split(' ')
    if (t[0] === 'pm' && t[1] === 'clear') return t.length === 3 && t[2] === PG_PACKAGE && ownPackage === PG_PACKAGE
  }
  return true
}
const logPlayground =(cls, args) => logLine(`PLAYGROUND serial=${serial} allow=${cls} adb ${JSON.stringify(args)}`)

// ---- Note 9 profile (r3): a denylist of danger zones, reached only when `playground` is true ----
// Exit 89 is a danger-zone refusal (stop, never retry a variant); exit 97 is a shape refusal (a retry in a valid shape is fine).
// The scan reads text only: UI taps, strings the device shell builds at run time and the content of pushed scripts are outside it.
const NOTE9_VERBS = new Set(['shell', 'exec-out', 'push', 'pull', 'install', 'install-multiple', 'uninstall', 'logcat', 'forward', 'reverse', 'get-state', 'start-server', 'wait-for-device', 'reboot'])
// adb verbs that are danger zones by themselves; checked before the verb set so they answer 89, not 97.
const NOTE9_DANGER_VERBS = new Map([
  ['root', ['DZ-7', 'adb root']], ['unroot', ['DZ-7', 'adb unroot']], ['remount', ['DZ-7', 'adb remount']], ['disable-verity', ['DZ-7', 'verity']], ['enable-verity', ['DZ-7', 'verity']], ['sync', ['DZ-7', 'adb sync']],
  ['sideload', ['DZ-5', 'sideload']],
  ['tcpip', ['DZ-8', 'adb over TCP']], ['usb', ['DZ-8', 'adb usb mode']],
  ['connect', ['DZ-10', 'other devices']], ['disconnect', ['DZ-10', 'other devices']], ['pair', ['DZ-10', 'other devices']], ['reconnect', ['DZ-10', 'other devices']], ['kill-server', ['DZ-10', 'host-wide adb verb']], ['emu', ['DZ-10', 'emulator console']],
  ['backup', ['DZ-3', 'account and app data backup']], ['restore', ['DZ-3', 'account and app data restore']],
  ['bugreport', ['DZ-11', 'whole-device dump']],
])
const NOTE9_TEST_APPS = new Set([PG_PACKAGE])
// r23: helper apps a row installs live in this namespace. Tested on the raw token, case-sensitive, never lower-cased or decoded.
const NOTE9_HELPER = /^dev\.risu\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/
// Words are matched with [^a-z0-9] boundaries (dzWord) or as word prefixes (dzPrefix), so `swipe` never matches `wipe`.
const dzWord = (x) => `(?<![a-z0-9])(?:${x})(?![a-z0-9])`
const dzPrefix = (x) => `(?<![a-z0-9])(?:${x})`
// Lower case, ${IFS} and $IFS read as a blank (before the quotes go, so svc$IFS'wifi'$IFS'enable' splits), quotes and backslashes removed, blanks collapsed:
// so c'o'ntent and svc${IFS}wifi${IFS}enable are scanned as written words.
const note9Norm = (s) => s.toLowerCase().replace(/\$\{ifs\}|\$ifs(?![a-z0-9_])/g, ' ').replace(/['"\\]/g, '').replace(/\s+/g, ' ').trim()
const NOTE9_RADIO_KEYS = 'wifi_on|wifi_saved_state|mobile_data[0-9]*|airplane_mode_on|bluetooth_on|wifi_scan_always_enabled|ble_scan_always_enabled|data_roaming[0-9]*'
const NOTE9_PROXY_KEYS = 'http_proxy|global_http_proxy_host|global_http_proxy_port|global_proxy_pac_url|private_dns_mode|private_dns_specifier|always_on_vpn_app|always_on_vpn_lockdown'
// Whole-command exceptions only (anchored at both ends): reads of the network keys and the proxy clear. A chained or combined command is still refused.
const NOTE9_NET_OK = new RegExp(`^(settings get (global|secure|system) (${NOTE9_PROXY_KEYS}|${NOTE9_RADIO_KEYS})|settings put global http_proxy :0)$`)
// DZ-1 .. DZ-9 and DZ-13 as text patterns (DZ-8 has a second entry for Settings components). The radio keys sit in DZ-8 and match anywhere, so `content insert ... wifi_on` is refused as well as `settings put`.
const NOTE9_DZ = [
  ['DZ-1', 'personal-data providers and apps', new RegExp([dzPrefix('contact|call_?log|voicemail|blockednumber|calendar|telephony|phonebook'), dzWord('sms|mms|mmssms|icc|dialer|messaging')].join('|'))],
  ['DZ-2', 'outbound calls and messages', new RegExp([dzWord('call|endcall|dial|phone|smsto|mmsto|mailto|sendto|emergency|isms|callto'), '(?<![a-z0-9])(tel|sips?):', 'scheme=(tel|sips?|callto)(?![a-z0-9])'].join('|'))],
  ['DZ-3', 'accounts and sync', new RegExp([dzPrefix('account'), dzWord('signin'), dzPrefix('auto_?sync|master_?sync|sync_?settings|sync_?adapter|requestsync')].join('|'))],
  ['DZ-4', 'device security and adb loss', new RegExp([dzWord('dpm|locksettings|lock_settings'), dzPrefix('device_?policy|device_?admin'), 'adb_enabled|adb_wifi|development_settings_enabled|svc usb|sys\\.usb\\.|service\\.adb\\.', dzWord('set-user-restriction|no_debugging_features|switch-user|stop-user')].join('|'))],
  ['DZ-5', 'reset, wipe, recovery and power', new RegExp([dzWord('recovery|wipe|uncrypt|fastboot|bootloader|sideload|reboot|powerctl|shutdown|vdc'), dzPrefix('factory|master_?clear'), '(?<![a-z0-9])sm (format|partition|forget)'].join('|'))],
  ['DZ-7', 'root, remount and block devices', new RegExp([dzWord('su|magisk|setenforce|remount|mkfs'), '/dev/block'].join('|'))],
  ['DZ-8', 'network on', new RegExp(['svc (wifi|data|bluetooth|nfc) enable', '(?<![a-z0-9])cmd (wifi|bluetooth_manager)', 'airplane-mode disable', dzWord(NOTE9_RADIO_KEYS), 'action\\.airplane_mode', dzWord('ifconfig|wpa_cli|ndc|iptables|tcpip'), '(?<![a-z0-9])ip (link|addr|address|route|rule)', 'android\\.settings\\.(panel\\.action\\.)?(wifi|wireless|airplane|data_roaming|network|internet|bluetooth|nfc|mobile_data)', 'android\\.net\\.wifi', dzPrefix('http_proxy|global_http_proxy|global_proxy_pac|private_dns|always_on_vpn|tether'), dzWord('rndis'), 'android\\.settings\\.vpn', 'android\\.net\\.vpn', 'adb\\.tcp\\.port', 'android\\.bluetooth\\.adapter\\.action'].join('|'))],
  ['DZ-8', 'Settings screens for Wi-Fi, network, accounts, security and reset', new RegExp('(?<![a-z0-9])com\\.android\\.settings/[^ ;&|<>()`]*(wifi|network|account|security|reset)')],
  ['DZ-9', 'real services', new RegExp(dzWord('risuai|risurealm|realm|discord|discordapp'))],
  ['DZ-13', 'monkey (random UI events reach calls, Settings and accounts)', new RegExp('(?<![a-z0-9_.-])monkey(?![a-z0-9_.\\/-])')],
]
// DZ-2 by number: `input keyevent` takes decimal key codes, so 5 (CALL), 6 (ENDCALL), 207 (CONTACTS) and 208 (CALENDAR) are the same keys the
// name scan refuses. A leading plus or zeros parse to the same code. Every `input` command in the text is read, up to the next shell separator.
const NOTE9_INPUT = /(?<![a-z0-9_.-])input(?![a-z0-9_.\/-])([^;&|<>()`]*)/g
const NOTE9_KEYCODE_DZ2 = /^\+?0*(5|6|207|208)$/
function note9NumericKeyevent(n) {
  for (const m of n.matchAll(NOTE9_INPUT)) {
    const t = m[1].trim().split(' ')
    const i = t.indexOf('keyevent')
    if (i >= 0 && t.slice(i + 1).some((k) => NOTE9_KEYCODE_DZ2.test(k))) return ['DZ-2', 'numeric key code for CALL, ENDCALL, CONTACTS or CALENDAR']
  }
  return null
}
// r26 (#2439): every `input` command in a shell text is coordinate input unless it is `text` or `keyevent` (Back, keys and typing never
// probe). Per `input` match one source word (`input touchscreen tap`) and the options are skipped; -d and --display take a value.
const NOTE9_INPUT_SOURCES = new Set(['dpad', 'keyboard', 'mouse', 'touchpad', 'gamepad', 'touchnavigation', 'joystick', 'touchscreen', 'stylus', 'trackball'])
function note9CoordInput(a) {
  if (a[0] !== 'shell' && a[0] !== 'exec-out') return false
  for (const m of note9Norm(a.slice(1).join(' ')).matchAll(NOTE9_INPUT)) {
    const t = m[1].trim().split(' ').filter((w) => w !== '')
    let i = 0, source = false
    for (;;) {
      if (t[i] !== undefined && t[i].startsWith('-')) i += (t[i] === '-d' || t[i] === '--display') ? 2 : 1
      else if (!source && NOTE9_INPUT_SOURCES.has(t[i])) { source = true; i++ }
      else break
    }
    if (t[i] !== 'text' && t[i] !== 'keyevent') return true
  }
  return false
}
// DZ-11: dumpsys and cmd are an allowlist by shape. After the tool name comes a service name ([a-z][a-z0-9_.]*) or exactly `-l`;
// bare, option-first and built forms are refused. The deny family (prefix match) is applied to the service and to every argument word
// up to the next shell separator, on each segment of a word split at . / and :, so `activity service com.android.networkstack` is caught.
const NOTE9_DZ11_WORDS = new RegExp([dzPrefix('bug-?report|dumpstate|incident'), '/misc/wifi', 'wpa_supplicant'].join('|'))
const NOTE9_SVC_DENY = ['wifi', 'semwifi', 'net', 'conn', 'ethernet', 'location', 'country_detector', 'telephony', 'phone', 'isub', 'iphonesubinfo', 'isms', 'imms', 'ims', 'sip', 'sim', 'carrier', 'euicc', 'telecom', 'account', 'content', 'bluetooth', 'ipsec', 'ip_memory_store', 'dns', 'vpn', 'lowpan']
const NOTE9_TOOL = /(?<![a-z0-9_.-])(dumpsys|cmd)(?![a-z0-9_.\/-])/g
const NOTE9_END = '(?=$|[ ;&|<>()`])'
const NOTE9_TOOL_LIST = /^ -l ?(?=$|[;&|<>()`])/
const NOTE9_TOOL_SVC = new RegExp(`^ ([a-z][a-z0-9_.]*)${NOTE9_END}`)
function note9Dz11(n) {
  if (NOTE9_DZ11_WORDS.test(n)) return ['DZ-11', 'whole-device dump tool or Wi-Fi config']
  for (const m of n.matchAll(NOTE9_TOOL)) {
    const after = n.slice(m.index + m[0].length)
    if (NOTE9_TOOL_LIST.test(after)) continue
    if (!NOTE9_TOOL_SVC.test(after)) return ['DZ-11', `${m[1]} without a service name first (bare, option-first or built)`]
    for (const w of after.split(/[;&|<>()`]/)[0].trim().split(' ')) {
      const segs = w.split(/[./:]+/).map((y) => y.replace(/^-+/, ''))
      const hit = NOTE9_SVC_DENY.find((d) => segs.some((x) => x.startsWith(d)))
      if (hit) return ['DZ-11', `${m[1]} of a network, location or identity service (${hit}*)`]
    }
  }
  return null
}
// DZ-6: a package operation passes only as the whole command, on a test app, in either option order.
const NOTE9_PKG_OP = /(?<![a-z0-9])(pm|cmd package)\s+(uninstall|disable|disable-user|disable-until-used|hide|unhide|suspend|unsuspend|clear|default-state|uninstall-system-updates|remove-user|create-user|set-home-activity|reset-permissions)(?![a-z0-9-])/
const NOTE9_PKG_OK = /^(pm|cmd package) (clear( --user 0)?|uninstall( --user 0| -k){0,2}) (?<pkg>[a-z0-9._]+)$/
// r20: one percent-decoding pass (both hex cases, no `+`, never throws), so c%61ll_log or t%65l: is scanned as written. The raw text is judged
// first and the decoded text only adds a refusal; double encoding (%2561) is a named residual.
const note9Decode = (s) => s.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
const note9Danger = (text) => note9DangerPass(note9Norm(text)) ?? note9DangerPass(note9Norm(note9Decode(text)))
// Returns [id, what] for the first danger zone the normalised text names, else null. First hit wins.
function note9DangerPass(n) {
  if (NOTE9_NET_OK.test(n)) return null
  for (const [id, what, re] of NOTE9_DZ) if (re.test(n)) return [id, what]
  const kv = note9NumericKeyevent(n)
  if (kv) return kv
  const d11 = note9Dz11(n)
  if (d11) return d11
  if (NOTE9_PKG_OP.test(n)) {
    const m = n.match(NOTE9_PKG_OK)
    if (!(m && NOTE9_TEST_APPS.has(m.groups.pkg))) return ['DZ-6', 'package removal, disable or data clear outside the test app']
  }
  return null
}
// A command NAME built by a glob or brace cannot be scanned (the device shell expands it after the check): shape refusal, spell it out.
// Quoted spans are replaced first because the device shell neither globs nor brace-expands inside quotes, so a quoted regex is not a command name.
const NOTE9_SEGMENT = /;|&&|\|\||\||&|\(|\)|`/
const NOTE9_SKIP_WORDS = new Set(['!', 'then', 'do', 'else', 'if', 'while', 'until', '{', 'exec', 'time'])
function note9GlobCommandWord(text) {
  const n = note9Norm(text.replace(/'[^']*'|"[^"]*"/g, 'q'))
  for (const seg of n.split(NOTE9_SEGMENT)) {
    const t = seg.trim().split(' ').filter(Boolean)
    let i = 0
    while (i < t.length && (/^[a-z_][a-z0-9_]*=/.test(t[i]) || NOTE9_SKIP_WORDS.has(t[i]))) i++
    if (i < t.length && !['[', '[[', '}'].includes(t[i]) && /[*?[\]{}]/.test(t[i])) return true
  }
  return false
}
// DZ-12: host signing secrets must not be pushed. Names compare case-insensitively without trailing dots or blanks (Win32 opens `key.txt.` as `key.txt`).
const NOTE9_DZ12_WALK_MAX = 10000
const note9KeyName = (name) => { const b = name.toLowerCase().replace(/[. ]+$/, ''); return ['key.txt', 'keystore.properties', 'adbkey'].includes(b) || /\.(jks|keystore|p12)$/.test(b) }
// null when the source is fine, else {danger: [id, what]} (89) or {shape: why} (97). A source that is a link is never followed; inside a
// walked directory links are not descended into (named residual). The walk is bounded so a huge tree cannot stall the host.
function note9PushSource(src) {
  if (note9KeyName(basename(src))) return { danger: ['DZ-12', `host signing secret (${basename(src)}) as a push source`] }
  // A stream suffix (`key.txt::$DATA`) or an 8.3 short name (`KEYSTO~1.PRO`) can open a key file under a name the check does not know.
  if (/:|~\d/.test(basename(src))) return { shape: `push source name ${JSON.stringify(basename(src))} holds a colon or a ~digit (stream suffix or 8.3 short name); spell the long name` }
  let st
  try { st = lstatSync(src) } catch { return { shape: `push source ${JSON.stringify(src)} is unreadable` } }
  if (st.isSymbolicLink()) return { shape: `push source ${JSON.stringify(src)} is a link; push the link's target path` }
  if (!st.isDirectory()) return null
  const stack = [src]
  let count = 0
  while (stack.length) {
    const dir = stack.pop()
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return { shape: `push source directory ${JSON.stringify(dir)} is unreadable` } }
    for (const e of entries) {
      if (++count > NOTE9_DZ12_WALK_MAX) return { shape: 'directory source too large to check for key files; push it in parts' }
      if (note9KeyName(e.name)) return { danger: ['DZ-12', `host signing secret (${e.name}) inside the push source ${JSON.stringify(src)}`] }
      if (e.isDirectory()) stack.push(resolve(dir, e.name))
    }
  }
  return null
}
// insideRunDir without the extension clause, so a directory can be pulled: a NEW name directly in the run folder, never the log or state file.
const insideRunDirAny = (p) => {
  if (!p || /^-/.test(p) || !isAbsolute(p)) return false
  const runDir = resolve(dirname(log))
  const target = resolve(p)
  const name = basename(target)
  if (dirname(target).toLowerCase() !== runDir.toLowerCase()) return false
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name) || name.endsWith('.')) return false
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) return false
  const reserved = [log, statePath].filter(Boolean).map((f) => basename(resolve(f)).toLowerCase())
  if (reserved.includes(name.toLowerCase())) return false
  return !existsSync(target)
}
// A reverse host end that names the host adb server or an emulator port lets a program on the phone drive every attached device (DZ-10).
// The two env vars are read only to NARROW what a reverse may reach; they never select or widen a profile.
function note9ReservedHostPort(portText) {
  const ports = new Set([5037])
  const fromEnv = process.env.ANDROID_ADB_SERVER_PORT?.trim()
  if (fromEnv && /^\d+$/.test(fromEnv)) ports.add(Number(fromEnv))
  const sock = process.env.ADB_SERVER_SOCKET?.match(/^tcp:(?:.*:)?(\d+)$/)
  if (sock) ports.add(Number(sock[1]))
  const p = Number(portText)
  return ports.has(p) || (p >= 5554 && p <= 5585)
}
// Returns null (allowed) or {code, msg}: 89 for a danger zone, 97 for a shape the profile does not accept.
function note9Refusal(a) {
  const shape = (why) => ({ code: 97, msg: `not accepted on the Note 9 profile (${why}): adb ${JSON.stringify(a)}` })
  const zone = (id, what) => ({ code: 89, msg: `danger zone ${id} (${what}) on ${serial}: refused, not sent; stop and tell the parent (never retry a variant) adb ${JSON.stringify(a)}` })
  const hit = (d) => d && zone(d[0], d[1])
  const v = a[0]
  if (v === 'reboot' && a.length > 1) return zone('DZ-5', 'reboot with a target')
  if (NOTE9_DANGER_VERBS.has(v)) return zone(...NOTE9_DANGER_VERBS.get(v))
  if (!NOTE9_VERBS.has(v)) return shape('verb is not in the Note 9 verb set')
  if (a.some((x) => !/^[\x20-\x7e]*$/.test(x))) return shape('only printable ASCII is accepted')
  const args = a.slice(1)
  switch (v) {
    case 'shell':
    case 'exec-out': {
      if (args.length === 0 || args[0].startsWith('-') || args.join(' ').trim() === '') return shape('needs a command string and no shell option')
      const text = args.join(' ')
      if (note9GlobCommandWord(text)) return shape('command name built by a glob or brace; spell it out')
      return hit(note9Danger(text))
    }
    case 'push': {
      if (args.some((x) => x.startsWith('-') && x !== '--sync')) return shape('only the --sync flag is accepted')
      const pos = args.filter((x) => x !== '--sync')
      if (pos.length < 2 || !pos[pos.length - 1].startsWith('/')) return shape('needs a local source and an absolute device destination')
      for (const src of pos.slice(0, -1)) {
        const r = note9PushSource(src)
        if (r) return r.danger ? zone(...r.danger) : shape(r.shape)
      }
      return hit(note9Danger(pos[pos.length - 1]))
    }
    case 'pull': {
      const pos = args[0] === '-a' ? args.slice(1) : args
      if (pos.length !== 2 || !pos[0].startsWith('/')) return shape('needs an absolute device path and a local path')
      const d = hit(note9Danger(pos[0]))
      if (d) return d
      return insideRunDirAny(pos[1]) ? null : shape('the local path must be a new name directly in the run folder')
    }
    case 'install':
    case 'install-multiple': {
      if (args.some((x) => x.startsWith('-') && !['-r', '-d', '-t', '-g'].includes(x))) return shape('only the flags -r -d -t -g are accepted')
      const files = args.filter((x) => !x.startsWith('-'))
      if (!files.every((f) => /\.apk$/i.test(f)) || (v === 'install' ? files.length !== 1 : files.length < 1)) return shape('needs local .apk files (one for install)')
      return null
    }
    case 'uninstall': {
      const pos = args[0] === '-k' ? args.slice(1) : args
      if (pos.length !== 1 || !/^[A-Za-z0-9._]+$/.test(pos[0])) return shape('needs one package name')
      if (args.length === 1 && NOTE9_HELPER.test(args[0])) return null
      // The measuring app of `tabfolder` (#2928) may only be removed, in this one form: it is not a test app, so no data clear reaches it.
      if (args.length === 1 && args[0] === 'io.github.yor42.risutanium.measure') return null
      return NOTE9_TEST_APPS.has(pos[0]) ? null : zone('DZ-6', 'uninstall of a package that is not the test app')
    }
    case 'logcat': return null
    case 'reverse': {
      if (a.length === 2 && a[1] === '--list') return null
      // r21 kit form: the same two checks as the plain form, with --no-rebind (the host end is the last token).
      if (a.length === 4 && a[1] === '--no-rebind' && /^tcp:\d+$/.test(a[2]) && /^tcp:\d+$/.test(a[3])) {
        if (note9ReservedHostPort(a[3].slice(4))) return zone('DZ-10', 'host adb server or emulator port as the reverse host end')
        return ownPort(a[2].slice(4)) && ownPort(a[3].slice(4)) ? null : shape('both reverse ends must be own ports')
      }
      if (a.length === 3 && a[1] === '--remove') return /^tcp:\d+$/.test(a[2]) && ownPort(a[2].slice(4)) ? null : shape('--remove needs an own port')
      if (a.length === 3 && /^tcp:\d+$/.test(a[1]) && /^tcp:\d+$/.test(a[2])) {
        if (note9ReservedHostPort(a[2].slice(4))) return zone('DZ-10', 'host adb server or emulator port as the reverse host end')
        return ownPort(a[1].slice(4)) && ownPort(a[2].slice(4)) ? null : shape('both reverse ends must be own ports')
      }
      return shape('reverse takes tcp:<own> tcp:<own>, --remove tcp:<own> or --list')
    }
    case 'forward': {
      // r21 kit forms: the list, and the own-port forward that keeps an existing binding (the remote is a WebView devtools socket, digits only).
      if (a.length === 2 && a[1] === '--list') return null
      if (a.length === 4 && a[1] === '--no-rebind' && /^tcp:\d+$/.test(a[2]) && ownPort(a[2].slice(4)) && /^localabstract:webview_devtools_remote_\d{1,7}$/.test(a[3])) return null
      return allowedPlain(a) ? null : shape('not an own-port forward, and get-state/start-server take no argument')
    }
    case 'get-state':
    case 'start-server': return allowedPlain(a) ? null : shape('not an own-port forward, and get-state/start-server take no argument')
    default: return a.length === 1 ? null : shape('takes no argument') // wait-for-device, reboot
  }
}
// Read-only foreground check through allowlisted commands: a package is in front when one of its processes has the top
// oom_score_adj (0). Declared before the pick block, which runs at module top level.
const frontOf = (pkg) => {
  const ps = runAdb(['shell', `pidof ${pkg}`], true)
  const pids = ps.code === 0 ? ps.out.trim().split(/\s+/).filter((p) => /^\d{1,7}$/.test(p)) : []
  return pids.some((p) => { const adj = runAdb(['shell', `cat /proc/${p}/oom_score_adj`], true); return adj.code === 0 && adj.out.trim() === '0' })
}
// A package that is on screen but not on top (a bottom sheet over it) has oom_score_adj 100.
const visibleOf = (pkg) => {
  const ps = runAdb(['shell', `pidof ${pkg}`], true)
  const pids = ps.code === 0 ? ps.out.trim().split(/\s+/).filter((p) => /^\d{1,7}$/.test(p)) : []
  return pids.some((p) => { const adj = runAdb(['shell', `cat /proc/${p}/oom_score_adj`], true); return adj.code === 0 && ['0', '100'].includes(adj.out.trim()) })
}
// My Files must be in front; for the RisuTanium share-sheet target the sheet is in front and My Files may sit behind it.
const myFilesForeground = (target) => target === MYFILES_SHARE_TARGET ? visibleOf(MYFILES_PACKAGE) : frontOf(MYFILES_PACKAGE)
// pick --id (MC-2303, MC-2306): exactly this grammar, matched on the raw argument; no flags. The class holds no quote,
// blank, glob, shell or BRE metacharacter, so after the escaped prefix nothing in an id is special to grep or to sh.
const RID = /^com\.android\.documentsui:id\/[a-z][a-z0-9_]{0,79}$/
// r18: the one non-documentsui id pick --id accepts, the Save button of the system save picker (CREATE_DOCUMENT). It is exact
// (no other android:id/* id) and is tapped only when the same dump also holds the save screen's filename field, because on an
// overwrite or replace confirmation dialog the same id means "replace".
const SAVE_BUTTON_ID = 'android:id/button1'
const SAVE_PROOF_PATTERN = ' resource-id="android:id/title"[^>]*class="android\\.widget\\.EditText"'
const SAVE_PROOF_MISSING = 'ADBG-NO-SAVE-FIELD'
const PICK_ID_KEYS = ['--serial', '--log', '--state', '--id', '--own-package', '--own-ports', '--wait-s']
// Shared device command of both pick forms: dump, grep for the needle, print only bounds, delete the dump by name.
// With saveProof the bounds are printed only if the same dump file also holds the proof node; else it prints a marker instead.
const dumpWrap = (dump, body) => `uiautomator dump ${dump} >/dev/null 2>&1; d=$?; `
  + `if [ $d -eq 0 ]; then ${body}; fi; `
  + `rm -f ${dump}; [ -e ${dump} ] && echo ADBG-RM-FAILED; echo ADBG-DUMP=$d`
// Every pick form also reports the protected picker nodes of the same dump (PNR): the guard's gestures refuse a locate that overlaps one.
const pickScript = (dump, needle, saveProof = false) => {
  const boundsGrep = `grep -o '${needle}[^>]*bounds="\\[[0-9]*,[0-9]*\\]\\[[0-9]*,[0-9]*\\]"' ${dump} 2>/dev/null | head -n 2 | grep -o 'bounds="[^"]*"'`
  const body = saveProof ? `if grep -q '${SAVE_PROOF_PATTERN}' ${dump} 2>/dev/null; then ${boundsGrep}; else echo ${SAVE_PROOF_MISSING}; fi` : boundsGrep
  return dumpWrap(dump, `${body}; ${PNR_SPEC.map((k) => probeStatement(k, dump)).join('; ')}`)
}

// ---- SAF folder confirm and protected-node rule (MC-14172, MC-14177, MC-14179) ----
// SAF_SOURCE: the needles below were measured on Note 9 phone 1 (DocumentsUI versionCode 29). Every needle escapes its dots and binds the
// DocumentsUI package, because WebView exposes HTML ids as resource-id. The device prints only grep statuses and bounds; the host judges them.
const SAF_P = String.raw`com\.android\.documentsui`
const SAF_BOUNDS = String.raw`bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`
// Tree picker: the breadcrumb names the current folder, and the confirm button inside container_save carries the quoted upper-case name.
const saf = {
  t1: (n) => String.raw`resource-id="${SAF_P}:id/dropdown_breadcrumb" class="android\.widget\.Spinner" package="${SAF_P}"[^>]*"><node index="0" text="" resource-id="" class="android\.widget\.LinearLayout" package="${SAF_P}"[^>]*"><node index="0" text="${n}" resource-id="android:id/title" class="android\.widget\.TextView" package="${SAF_P}"`,
  tb: (n) => String.raw`resource-id="${SAF_P}:id/container_save" class="android\.view\.ViewGroup" package="${SAF_P}"[^>]*"><node index="0" text="" resource-id="" class="android\.widget\.LinearLayout" package="${SAF_P}"[^>]*"><node index="0" text="'\''${n.toUpperCase()}'\''[^"]*" resource-id="android:id/button1" class="android\.widget\.Button" package="${SAF_P}"[^>]*${SAF_BOUNDS}`,
  // The same save-bar button where the picker words it ALLOW ACCESS TO "NAME" (an older reading of Note 9 phone 2, quotes escaped as &quot;; the phone's own dump is the tr form below). Same
  // container, id, class and package as tb; only the text differs, so it is a second key and the host demands that exactly one of the two matches.
  tq: (n) => String.raw`resource-id="${SAF_P}:id/container_save" class="android\.view\.ViewGroup" package="${SAF_P}"[^>]*"><node index="0" text="" resource-id="" class="android\.widget\.LinearLayout" package="${SAF_P}"[^>]*"><node index="0" text="ALLOW ACCESS TO &quot;${n.toUpperCase()}&quot;" resource-id="android:id/button1" class="android\.widget\.Button" package="${SAF_P}"[^>]*${SAF_BOUNDS}`,
  // The same button as the dump of Note 9 phone 2 writes it: the attribute value holds raw double quotes, so uiautomator delimits it with single quotes (text='ALLOW ACCESS TO "NAME"') instead of escaping them. Third key; the host still demands exactly one of the three.
  tr: (n) => String.raw`resource-id="${SAF_P}:id/container_save" class="android\.view\.ViewGroup" package="${SAF_P}"[^>]*"><node index="0" text="" resource-id="" class="android\.widget\.LinearLayout" package="${SAF_P}"[^>]*"><node index="0" text='\''ALLOW ACCESS TO "${n.toUpperCase()}"'\'' resource-id="android:id/button1" class="android\.widget\.Button" package="${SAF_P}"[^>]*${SAF_BOUNDS}`,
  ab: String.raw`resource-id="${SAF_P}:id/buttonPanel" class="android\.widget\.ScrollView" package="${SAF_P}"[^>]*"><node index="0" text="" resource-id="" class="android\.widget\.LinearLayout" package="${SAF_P}"[^>]*"><node index="0" text="[^"]*" resource-id="android:id/button2" class="android\.widget\.Button" package="${SAF_P}"[^>]*" /><node index="1" text="[^"]*" resource-id="android:id/button1" class="android\.widget\.Button" package="${SAF_P}"[^>]*${SAF_BOUNDS}`,
  at: String.raw`resource-id="${SAF_P}:id/alertTitle"`,
  ms: 'resource-id="android:id/message"',
  bc: String.raw`resource-id="${SAF_P}:id/dropdown_breadcrumb"`,
  cs: String.raw`resource-id="${SAF_P}:id/container_save"`,
  bp: String.raw`resource-id="${SAF_P}:id/buttonPanel"`,
  title: String.raw`text="[^"]*" resource-id="${SAF_P}:id/alertTitle"`,
  message: 'text="[^"]*" resource-id="android:id/message"',
}
// Protected-node rule: the picker's confirm and dialog buttons and their containers, over both picker packages. Protecting more fails closed.
const PNR_P = String.raw`com\.[a-z.]*android\.documentsui`
const PNR_SPEC = [
  { key: 'pb', kind: 'b', pat: String.raw`resource-id="android:id/button[123]" class="[^"]*" package="${PNR_P}"[^>]*${SAF_BOUNDS}` },
  { key: 'pc', kind: 'b', pat: String.raw`resource-id="${PNR_P}:id/container_save" class="[^"]*" package="${PNR_P}"[^>]*${SAF_BOUNDS}` },
  { key: 'pp', kind: 'b', pat: String.raw`resource-id="${PNR_P}:id/buttonPanel" class="[^"]*" package="${PNR_P}"[^>]*${SAF_BOUNDS}` },
]
const PNR_MAX_RECTS = 64
const SAF_FOLDER_OK = (n) => typeof n === 'string' && (/^adbg-synth-[a-z0-9][a-z0-9-]{0,39}$/.test(n) || n === 'RisuSafSelftest')
// One device statement per key. g: a grep status. b: the status plus the bounds of every match (the last bounds of a match is its leaf).
// x: the status plus the raw text attribute of every match, for the confirm-record line.
const probeStatement = (k, dump) => {
  if (k.kind === 'g') return `grep -q '${k.pat}' ${dump}; echo "ADBG-G ${k.key} $?"`
  const tail = k.kind === 'b'
    ? `sed 's/.*\\(bounds="[^"]*"\\)$/ADBG-B ${k.key} \\1/'`
    : `sed 's/^text="\\(.*\\)" resource-id="[^"]*"$/ADBG-X ${k.key} \\1/'`
  return `L=$(grep -o '${k.pat}' ${dump}); echo "ADBG-G ${k.key} $?"; printf '%s\\n' "$L" | ${tail}`
}
const PROBE_G = /^ADBG-G ([a-z0-9]+) (\d+)$/
const PROBE_B = /^ADBG-B ([a-z0-9]+) bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"$/
const PROBE_X = /^ADBG-X ([a-z0-9]+) (.*)$/
// Host judgement of a probe's output. Every spec key must give exactly one status line, in spec order; a protocol line that is malformed, of an
// unexpected key or kind, or a repeat is bad. A b or x key with status 0 needs at least one line (lenient keys are counted by the caller) and
// with any other status none. Blank and non-protocol lines are ignored.
const parseProbe = (out, spec, lenient = []) => {
  const kinds = new Map(spec.map((k) => [k.key, k.kind]))
  const status = {}, bounds = {}, vals = {}, order = []
  for (const raw of String(out).split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (!/^ADBG-[GBX] /.test(line)) continue
    let m
    if ((m = line.match(PROBE_G))) {
      if (!kinds.has(m[1]) || m[1] in status) return { bad: `unexpected or repeated status line for ${m[1]}` }
      status[m[1]] = Number(m[2]); order.push(m[1])
    } else if ((m = line.match(PROBE_B))) {
      if (kinds.get(m[1]) !== 'b') return { bad: `unexpected bounds line for ${m[1]}` }
      ;(bounds[m[1]] ??= []).push({ l: +m[2], t: +m[3], r: +m[4], b: +m[5] })
    } else if ((m = line.match(PROBE_X))) {
      if (kinds.get(m[1]) !== 'x') return { bad: `unexpected record line for ${m[1]}` }
      ;(vals[m[1]] ??= []).push(m[2])
    } else return { bad: 'malformed protocol line' }
  }
  if (order.join(',') !== spec.map((k) => k.key).join(',')) return { bad: 'status lines missing or out of order' }
  for (const k of spec) {
    const n = (bounds[k.key] ?? vals[k.key] ?? []).length
    if (k.kind === 'g') continue
    if (status[k.key] === 0 ? (n === 0 && !lenient.includes(k.key)) : n !== 0) return { bad: `${k.key}: status ${status[k.key]} with ${n} lines` }
  }
  return { status, bounds, vals }
}
// The protected rects of a pick dump, or null when the PNR keys are not a clean answer.
const pnrRects = (pr) => {
  if (pr.bad) return null
  const rects = []
  for (const k of PNR_SPEC) {
    if (pr.status[k.key] !== 0 && pr.status[k.key] !== 1) return null
    rects.push(...(pr.bounds[k.key] ?? []))
  }
  // A node with empty bounds (the Open picker lists container_save as [0,0][0,0]) covers no pixel, so no locate can overlap it: it is
  // dropped. An inverted rect is still not a clean answer.
  if (!rects.every((q) => q.l <= q.r && q.t <= q.b)) return null
  const real = rects.filter((q) => q.l < q.r && q.t < q.b)
  if (real.length > PNR_MAX_RECTS) return null
  return real
}

// ---- restricted serials ----
// Every serial not listed here is a personal device and runs in restricted mode (fail-closed).
const FULL_ACCESS_SERIALS = new Set(['29f3cde9193f7ece', '2ac80128013f7ece', 'emulator-5580'])
const restricted = serial !== null && !FULL_ACCESS_SERIALS.has(serial)
// Playground mode (MC-1666): exactly the two spare Note 9s, matched against the --serial string exactly (no prefix,
// case or substring match). This constant is the only source: no flag, env var, state file or log can extend it.
const PLAYGROUND_SERIALS = new Set(['29f3cde9193f7ece', '2ac80128013f7ece'])
const playground = !restricted && serial !== null && PLAYGROUND_SERIALS.has(serial)
// ---- Wi-Fi window (#2428; MC-14170, MC-14171, MC-14176) ----
// A holder of a live lease on a Note 9 may switch the phone's Wi-Fi on for at most 60 minutes. The window is a record in the lease state (see
// wifiWindowFor in .claude/scripts/workflow-control.mjs). Every call on a playground serial reads that record before anything else and restores the
// prior Wi-Fi state first when the window has ended or its lease has lapsed, so a forgotten window cannot outlive the next guard call. The token
// is only compared by the controller: it is never logged, printed, sent to adb or written to the state.
// Root of the state: the controller's own default root. Only under ADBG_FAKE_ADB_SCRIPT can ADBG_WORKFLOW_ROOT name another directory, and
// never the live one; a fake run without it never loads the controller and sees no record.
const WW_FAKE = !!process.env.ADBG_FAKE_ADB_SCRIPT
const WW_REQUEST_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/
const WW_TOKEN_RE = /^[A-Za-z0-9-]{16,128}$/
const WW_RELEASE_MARK = 'WIFI_WINDOW_RELEASE_CHECK'
const WW_CONTROLLER_FUNCTIONS = ['wifiWindowFor', 'wifiWindowCheck', 'wifiWindowOpen', 'wifiWindowClear', 'wifiWindowTokenOk', 'canonicalRoot']
const wwFlagged = opts.includes('--lease') || opts.includes('--token')
let ww = null
const wwSleep = (ms) => new Promise((res) => setTimeout(res, ms))
// Exit 88 on every call for this serial while the controller or the record cannot be trusted (MC-14176.3).
const wwUnavailable = (why) => die(88, `Wi-Fi window state is unavailable on ${serial} (${why}); every call on this serial is refused until it is repaired`)
async function wwSetup() {
  if (WW_FAKE && !process.env.ADBG_WORKFLOW_ROOT) return null
  let ctl
  try { ctl = await import(new URL('../../../.claude/scripts/workflow-control.mjs', import.meta.url).href) } catch (e) { wwUnavailable(`the lease controller did not load: ${e.code ?? e.name}`) }
  for (const name of WW_CONTROLLER_FUNCTIONS) if (typeof ctl[name] !== 'function') wwUnavailable(`the lease controller has no ${name}`)
  if (typeof ctl.defaultRoot !== 'string') wwUnavailable('the lease controller has no defaultRoot')
  if (!WW_FAKE) return { ctl, root: ctl.defaultRoot }
  // The test seam: an existing directory that is not the live root, compared by real path, without case on Windows, and by file identity.
  const fold = (p) => process.platform === 'win32' ? p.toLowerCase() : p
  let asked, live
  try { asked = realpathSync.native(ctl.canonicalRoot(process.env.ADBG_WORKFLOW_ROOT)) } catch { die(2, 'ADBG_WORKFLOW_ROOT is not an existing directory') }
  try { live = realpathSync.native(ctl.defaultRoot) } catch { wwUnavailable('the live workflow root cannot be resolved') }
  let sameFile = false
  try { const a = statSync(asked, { bigint: true }), b = statSync(live, { bigint: true }); sameFile = a.dev === b.dev && a.ino === b.ino && a.ino !== 0n } catch { wwUnavailable('the live workflow root cannot be inspected') }
  if (sameFile || fold(asked) === fold(live)) die(2, 'ADBG_WORKFLOW_ROOT names the live workflow root; the test seam is refused there')
  return { ctl, root: asked }
}
// null (no record) or {record, ended, lapsed, past}; a record that cannot be read or verified ends the call with 88.
function wwRead() {
  if (ww === null) return null
  try { return ww.ctl.wifiWindowFor({ root: ww.root, serial, now: Date.now() }) } catch (e) { return wwUnavailable(`the record cannot be read or verified: ${e.code ?? e.message}`) }
}
const WW_PRIOR = new Map([['0', 'off'], ['1', 'on'], ['2', 'on'], ['3', 'off']])
const WW_SETTLED = new Map([['0', 'off'], ['1', 'on']])
function wwWifi(table) {
  const r = runAdb(['shell', 'settings get global wifi_on'], true)
  return r.code === 0 ? (table.get(r.out.trim()) ?? null) : null
}
// The read-back after a switch: up to 15 s at one-second steps (a test may shorten it, under the fake only).
async function wwReadBack(want) {
  const asked = WW_FAKE ? Number(process.env.ADBG_WIFI_READBACK_S) : NaN
  const deadline = performance.now() + (Number.isInteger(asked) && asked >= 1 && asked <= 15 ? asked : 15) * 1000
  for (;;) {
    if (wwWifi(WW_SETTLED) === want) return true
    if (performance.now() >= deadline) return false
    await wwSleep(1000)
  }
}
// Sends the switch that reaches `state` and reads it back.
async function wwSwitch(state) {
  runAdb(['shell', `svc wifi ${state === 'on' ? 'enable' : 'disable'}`], true)
  return wwReadBack(state)
}
// Restores the record's prior state and clears the record by compare-and-swap. A cleared, absent or newer record all count as done once the
// read-back matched; a failed read-back keeps the record and returns false.
async function wwRestore(record, label) {
  logLine(`WIFI-WINDOW ${label} request=${record.request} prior=${record.prior}`)
  if (!(await wwSwitch(record.prior))) return false
  let outcome
  try { outcome = ww.ctl.wifiWindowClear({ root: ww.root, serial, expect: { request: record.request, openedAt: record.openedAt } }) } catch (e) { return wwUnavailable(`the record cannot be cleared: ${e.code ?? e.message}`) }
  logLine(`WIFI-WINDOW restored request=${record.request} prior=${record.prior} record=${outcome}`)
  return true
}
const wwRestoreFailed = (record) => die(88, `the Wi-Fi window on ${serial} could not be restored to ${record.prior}; the record is kept and every call on this serial is refused until Wi-Fi reads ${record.prior}`)
// Runs before every verb on a playground serial. An idle serial costs one state read and writes nothing.
async function wwPreflight() {
  const w = wwRead()
  if (w === null || !w.ended) return
  if (!(await wwRestore(w.record, w.lapsed ? 'restore-after-lapse' : 'restore-after-end'))) wwRestoreFailed(w.record)
}
// After an enable: the record must still be ours. If a concurrent close removed or replaced it, put the prior state back from memory.
async function wwStillOpen(record) {
  const w = wwRead()
  if (w !== null && w.record.request === record.request && w.record.openedAt === record.openedAt) return
  logLine(`WIFI-WINDOW closed-concurrently request=${record.request} prior=${record.prior}`)
  if (!(await wwSwitch(record.prior))) die(88, `the Wi-Fi window record on ${serial} is gone and Wi-Fi did not read back ${record.prior}; Wi-Fi may be on; stop and hand back`)
  die(86, `the Wi-Fi window on ${serial} was closed concurrently; Wi-Fi is back to ${record.prior}`)
}
// svc wifi enable|disable as one exact printable-ASCII shell string, blanks collapsed; every other form is null.
function wwSvcForm(args) {
  if (args.length !== 2 || args[0] !== 'shell' || !/^[\x20-\x7e]*$/.test(args[1])) return null
  const m = args[1].trim().replace(/ +/g, ' ').match(/^svc wifi (enable|disable)$/)
  return m ? m[1] : null
}
// The only plain-call exception to DZ-8: the exact svc wifi form, with --lease and --token, inside an unended window of that request.
function wwAuthorize() {
  const lease = opt('--lease'), token = opt('--token')
  if (lease === null || token === null) return { ok: false, why: '--lease and --token are both required' }
  if (!WW_REQUEST_RE.test(lease) || !WW_TOKEN_RE.test(token)) return { ok: false, why: '--lease or --token is malformed' }
  const w = wwRead()
  if (w === null) return { ok: false, why: `no Wi-Fi window is open on ${serial}` }
  if (w.ended) return { ok: false, why: 'the Wi-Fi window has ended' }
  if (w.record.request !== lease) return { ok: false, why: 'the open window belongs to another request' }
  let tokenOk
  try { tokenOk = ww.ctl.wifiWindowTokenOk({ root: ww.root, request: lease, serial, token }) } catch (e) { return wwUnavailable(`the lease cannot be read: ${e.code ?? e.message}`) }
  return tokenOk ? { ok: true, record: w.record } : { ok: false, why: 'the token does not match the lease' }
}
// The wifi-window verb: `wifi-window open|close|status` followed by --key value pairs, each key once, no `--` section.
function wwWalk(allowed) {
  if (sep >= 0) die(2, 'wifi-window takes no adb arguments after --')
  const given = new Map()
  const tail = opts.slice(1)
  for (let i = 0; i < tail.length; i += 2) {
    if (!allowed.includes(tail[i]) || given.has(tail[i]) || tail[i + 1] === undefined || tail[i + 1].startsWith('--')) die(2, `wifi-window: unexpected, duplicate or valueless option (allowed: ${allowed.join(' ')})`)
    given.set(tail[i], tail[i + 1])
  }
  return given
}
function wwLeaseToken(given) {
  const lease = given.get('--lease'), token = given.get('--token')
  if (lease === undefined || !WW_REQUEST_RE.test(lease)) die(2, 'wifi-window needs --lease <request id>')
  if (token === undefined || !WW_TOKEN_RE.test(token)) die(2, 'wifi-window needs --token <16-128 letters, digits or dashes>')
  return { lease, token }
}
// Open fails: 87 for any lease or token refusal, 86 when a window already exists, 2 for a bad argument, 88 when the state cannot be written.
function wwOpenFailed(e) {
  if (e?.kind === 'lease') die(87, `wifi-window refused: ${e.message}`)
  if (e?.kind === 'exists') die(86, `wifi-window refused: ${e.message}`)
  if (e?.kind === 'arg') die(2, `wifi-window refused: ${e.message}`)
  wwUnavailable(`the record cannot be written: ${e?.code ?? e?.message}`)
}
async function wwOpen() {
  const given = wwWalk(['--serial', '--log', '--lease', '--token', '--minutes'])
  const { lease, token } = wwLeaseToken(given)
  const minutesText = given.get('--minutes')
  if (minutesText === undefined || !/^[1-9]\d?$/.test(minutesText) || Number(minutesText) > 60) die(2, 'wifi-window open needs --minutes, an integer from 1 to 60')
  const minutes = Number(minutesText)
  // The lease root's own controller must refuse a release while a window is open; until it does, no window opens.
  let markText = ''
  try { markText = readFileSync(resolve(ww.root, '.claude/scripts/workflow-control.mjs'), 'utf8') } catch { /* an unreadable controller has no marker */ }
  if (!markText.includes(WW_RELEASE_MARK)) die(87, 'wifi-window refused: the lease root\'s controller does not yet refuse a lease release over an open window; update that checkout first')
  try { ww.ctl.wifiWindowCheck({ root: ww.root, request: lease, token, serial, now: Date.now() }) } catch (e) { wwOpenFailed(e) }
  const prior = wwWifi(WW_PRIOR)
  if (prior === null) die(4, `wifi-window open: the Wi-Fi state of ${serial} cannot be read; nothing was changed`)
  let record
  try { record = ww.ctl.wifiWindowOpen({ root: ww.root, request: lease, token, serial, prior, minutes, now: Date.now() }) } catch (e) { wwOpenFailed(e) }
  logLine(`WIFI-WINDOW open request=${lease} prior=${prior} minutes=${minutes} endsAt=${new Date(record.endsAt).toISOString()}`)
  runAdb(['shell', 'svc wifi enable'], true)
  await wwStillOpen(record)
  if (!(await wwReadBack('on'))) {
    if (!(await wwRestore(record, 'restore-after-failed-enable'))) wwRestoreFailed(record)
    die(4, `wifi-window open: Wi-Fi did not read back on for ${serial}; the prior state (${prior}) was restored`)
  }
  console.log(`wifi-window open serial=${serial} prior=${prior} endsAt=${new Date(record.endsAt).toISOString()}`)
  process.exit(0)
}
async function wwClose() {
  const { lease, token } = wwLeaseToken(wwWalk(['--serial', '--log', '--lease', '--token']))
  const w = wwRead()
  if (w === null) die(86, `wifi-window close: no Wi-Fi window is open on ${serial}`)
  let tokenOk = false
  try { tokenOk = w.record.request === lease && ww.ctl.wifiWindowTokenOk({ root: ww.root, request: lease, serial, token }) } catch (e) { wwUnavailable(`the lease cannot be read: ${e.code ?? e.message}`) }
  if (!tokenOk) {
    // A window that has ended is restored whoever asks; the refusal itself stays.
    if (w.ended && !(await wwRestore(w.record, w.lapsed ? 'restore-after-lapse' : 'restore-after-end'))) wwRestoreFailed(w.record)
    die(87, `wifi-window close refused: the request or token does not own the open window on ${serial}`)
  }
  if (!(await wwRestore(w.record, w.lapsed ? 'close-after-lapse' : w.past ? 'close-after-end' : 'close'))) wwRestoreFailed(w.record)
  console.log(`wifi-window closed serial=${serial} prior=${w.record.prior}`)
  process.exit(0)
}
function wwStatus() {
  wwWalk(['--serial', '--log'])
  const w = wwRead()
  console.log(w === null ? `wifi-window none serial=${serial}` : `wifi-window open serial=${serial} prior=${w.record.prior} endsAt=${new Date(w.record.endsAt).toISOString()}`)
  process.exit(0)
}
// ---- tabfolder (#2928) ----
// It runs here, before scope files and the restricted-serial rules, because it holds its own serial table. Order: serial, then the Wi-Fi window
// record on the two Note 9s (as every other call there, MC-14176), then its grammar, its hold and the device.
if (sub === 'tabfolder') {
  needSerial()
  const tabfolder = await import('./tabfolder.mjs')
  tabfolder.checkSerial(serial, die)
  const controller = await wwSetup()
  if (playground) { ww = controller; await wwPreflight() }
  await tabfolder.run({ opts, sep, serial, log, logLine, die, spawnAdb, controller, dumpWrap, probeStatement, parseProbe, saf })
}

const SCOPE_CLASSES = ['tap', 'input-text', 'keyevent', 'am-start', 'install', 'own-app']
// Only a maintainer-approved scope file naming exactly this serial opens extra classes; each call that reads
// it logs its path and sha256 so the independent check can compare it with what the maintainer approved.
function loadScope() {
  const p = opt('--scope-file')
  if (!restricted || p === null) return new Set()
  let text
  try { text = readFileSync(p) } catch (e) { die(2, `cannot read --scope-file: ${e.message}`) }
  logLine(`scope-file ${JSON.stringify(p)} sha256=${createHash('sha256').update(text).digest('hex')}`)
  let j
  try { j = JSON.parse(text.toString('utf8')) } catch (e) { die(2, `--scope-file is not valid JSON: ${e.message}`) }
  const valid = j !== null && typeof j === 'object' && typeof j.serial === 'string' && j.approvedBy === 'maintainer'
    && typeof j.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.date)
    && Array.isArray(j.allow) && j.allow.every((x) => SCOPE_CLASSES.includes(x))
  if (!valid) die(2, `--scope-file must be {"serial","approvedBy":"maintainer","date":"YYYY-MM-DD","allow":[subset of ${SCOPE_CLASSES.join(',')}]}`)
  if (j.serial !== serial) { logLine(`scope-file names ${JSON.stringify(j.serial)}, not ${serial}: nothing widened`); return new Set() }
  return new Set(j.allow)
}
const scopeAllowed = restricted ? loadScope() : new Set()
const scopeAllows = (cls) => scopeAllowed.has(cls)
const refuseRestricted = (what) => die(95, `restricted serial ${serial}: ${what} is refused (personal device; only the maintainer can widen it with --scope-file)`)
// Read-only model/boot keys; no serial number keys.
const RESTRICTED_PROPS = new Set(['ro.product.model', 'ro.product.manufacturer', 'ro.product.brand', 'ro.product.device', 'ro.build.version.release', 'ro.build.version.sdk', 'ro.boot.hardware', 'sys.boot_completed'])
function restrictedShell(cmd) {
  if (typeof cmd !== 'string' || /[^\x20-\x7e]/.test(cmd)) return false
  const t = cmd.trim().replace(/ +/g, ' ').split(' ')
  switch (t[0]) {
    case 'pidof': return t.length === 2 && isOwnPackage(t[1])
    case 'pm': return t.length === 3 && t[1] === 'path' && isOwnPackage(t[2])
    case 'sha256sum': return t.length === 2 && ownPackage !== null && /^\/data\/app\/([A-Za-z0-9._=~-]+\/)?[A-Za-z0-9._=~-]+\/base\.apk$/.test(t[1]) && t[1].includes(`/${ownPackage}-`) && !t[1].includes('..')
    case 'getprop': return t.length === 2 && RESTRICTED_PROPS.has(t[1])
    case 'input': return (t[1] === 'text' && scopeAllows('input-text')) || (t[1] === 'keyevent' && scopeAllows('keyevent'))
    // am-start scope opens only the own package's explicit component: no action, category, data or extras,
    // so CALL/DIAL/VIEW intents stay refused.
    case 'am': return scopeAllows('am-start') && ownPackage !== null && t[1] === 'start'
      && ((t.length === 4 && t[2] === '-n' && /^[A-Za-z0-9._]+\/[A-Za-z0-9._$]+$/.test(t[3]) && t[3].startsWith(`${ownPackage}/`))
        || (t.length === 5 && t[2] === '-W' && t[3] === '-n' && /^[A-Za-z0-9._]+\/[A-Za-z0-9._$]+$/.test(t[4]) && t[4].startsWith(`${ownPackage}/`)))
    default: return false
  }
}
// The tablet holds the maintainer's own app (#2928). On every serial string that can select it over USB or wireless debugging, every plain
// route that reaches that app or any app page needs the `own-app` class on top of whatever else it needs: a page-socket forward, a
// screencap, and `pidof`, `pm path`, `sha256sum` and `am start` that name the app. `forward --remove` stays free, and `own-app` alone opens
// no install, am-start or tap. The serial string decides: an address or host name does not say which device it reaches, so the tablet under
// one is not covered. The rule only adds refusals.
const OWN_APP_SERIAL = 'r54wa00l3wh'
const DEVICE_QUALIFIERS = ['model:', 'product:', 'device:', 'usb:']
const selectsOwnAppDevice = (s) => { const t = s.toLowerCase(); return t.includes(OWN_APP_SERIAL) || DEVICE_QUALIFIERS.some((p) => t.startsWith(p)) }
const namesOwnApp = (token) => token === PG_PACKAGE || token.startsWith(`${PG_PACKAGE}/`) || token.includes(`/${PG_PACKAGE}-`)
const ownAppClosed = () => serial !== null && selectsOwnAppDevice(serial) && !scopeAllows('own-app')
function needsOwnApp(a) {
  if (a[0] === 'forward') return a[1] !== '--remove'
  if (a[0] === 'exec-out') return true
  if (a[0] !== 'shell' || typeof a[1] !== 'string') return false
  const t = a[1].trim().split(/ +/)
  return ['pidof', 'pm', 'sha256sum', 'am'].includes(t[0]) && t.slice(1).some(namesOwnApp)
}
function restrictedAllows(a) {
  const [v] = a
  if (ownAppClosed() && needsOwnApp(a)) return false
  // Both ends must be own ports: the host end decides which PC service the personal device can reach.
  if (v === 'reverse') return a[1] === '--remove' || (a.length === 3 && /^tcp:\d+$/.test(a[1]) && /^tcp:\d+$/.test(a[2]) && ownPort(a[1].slice(4)) && ownPort(a[2].slice(4)))
  if (v === 'forward') return a[1] === '--remove' || (a.length === 3 && /^localabstract:webview_devtools_remote_[A-Za-z0-9_.-]+$/.test(a[2]))
  if (v === 'exec-out') return a.length === 3 && a[1] === 'screencap' && a[2] === '-p'
  if (v === 'install') return scopeAllows('install')
  if (v === 'shell') return a.length === 2 && restrictedShell(a[1])
  return false
}

// ---- r19 picker gates on every restricted serial ----
// One fixed, guard-internal device command (never agent text, never an allowlisted plain call) lists the pids of the two system
// file picker packages and of our own app with their oom_score_adj. The device shell's echo makes one `ADBG-PICKER|OWN <pid> <adj>` line
// per pid; ADBG-PROBE-END proves the loop ran to the end.
const PICKER_PROBE = 'for p in $(pidof com.android.documentsui) $(pidof com.google.android.documentsui); do echo "ADBG-PICKER $p $(cat /proc/$p/oom_score_adj 2>/dev/null)"; done; '
  + 'for p in $(pidof io.github.yor42.risutanium); do echo "ADBG-OWN $p $(cat /proc/$p/oom_score_adj 2>/dev/null)"; done; echo ADBG-PROBE-END'
const PROBE_END = 'ADBG-PROBE-END'
const PROBE_LINE = /^ADBG-(PICKER|OWN) (\d{1,7})(?: (-?\d{1,5}))?$/
// A picker process at 300 or more is a cached, service or backup process. 0 is the focused app, 100-199 other visible activities and
// 200-250 perceptible ones, so 300 keeps a margin above every band that can be on screen. An unreadable adj counts as visible.
const PICKER_VISIBLE_BELOW = 300
// The probe's verdict: unknown unless the adb call succeeded, the end marker appears exactly once as the last line, and every other
// line is a well-formed pid line (lines are split on \r?\n and right-trimmed, so CRLF output and an empty adj parse). Every picker line
// is judged, whatever its package or position; our own app counts as in front only at adj exactly 0, and never overrides a visible picker.
function probePickers() {
  logLine(`intent: picker-probe serial=${serial} (guard-internal, fixed command)`)
  const r = spawnAdb(['-s', serial, 'shell', PICKER_PROBE], { encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  const lines = String(r.stdout ?? '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0)
  const body = lines.slice(0, -1)
  const wellFormed = r.status === 0 && !r.error && lines.filter((l) => l === PROBE_END).length === 1 && lines[lines.length - 1] === PROBE_END && body.every((l) => PROBE_LINE.test(l))
  let verdict = { unknown: true, pickerVisible: false, ownFront: false, adj: [] }
  if (wellFormed) {
    const parsed = body.map((l) => { const m = l.match(PROBE_LINE); return { kind: m[1], adj: m[3] === undefined ? null : Number(m[3]) } })
    const pickers = parsed.filter((p) => p.kind === 'PICKER')
    verdict = {
      unknown: false,
      pickerVisible: pickers.some((p) => p.adj === null || p.adj < PICKER_VISIBLE_BELOW),
      ownFront: parsed.some((p) => p.kind === 'OWN' && p.adj === 0),
      adj: pickers.filter((p) => p.adj !== null).map((p) => p.adj)
    }
  }
  const status = r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)
  // Only the verdict and the pickers' adj numbers are logged; no raw probe output ever reaches the log.
  logLine(`exit=${status}: picker-probe picker=${verdict.unknown ? 'unknown' : verdict.pickerVisible ? 'visible' : 'none'} adj=${verdict.adj.join(',')} own=${verdict.unknown ? 'unknown' : verdict.ownFront ? 'front' : 'not-front'}`)
  return verdict
}
// null when the call may go ahead, else the exit code and the reason. 90: the probe is unreadable, nothing is sent or captured.
// 93: a picker is visible, or (needOwnFront) our own app is not in front. A Note 9 (r26) refuses coordinate input only, with its own text.
function pickerRefusal(needOwnFront, note9 = false) {
  const p = probePickers()
  if (p.unknown) return { code: 90, msg: note9 ? `picker probe unreadable on ${serial}: coordinate input is not sent` : 'picker probe unreadable on a restricted serial: nothing is sent or captured' }
  if (p.pickerVisible) return { code: 93, msg: note9 ? `system file picker is visible on ${serial}: coordinate input is not sent (MC-12350, MC-14172); Back once via the guard, sweep, stop` : 'refused: a system file picker is visible on a restricted serial' }
  if (needOwnFront && !p.ownFront) return { code: 93, msg: `refused: ${PG_PACKAGE} is not in front on a restricted serial` }
  return null
}
const requireNoPicker = (needOwnFront) => { const f = pickerRefusal(needOwnFront); if (f) die(f.code, f.msg) }

if (restricted) {
  if (sub === 'pick' || sub === 'proc-tasks' || sub === 'net-status' || sub === 'wifi-window') { needSerial(); refuseRestricted(sub) }
  if (sub === 'tap') { needSerial(); if (!scopeAllows('tap')) refuseRestricted('tap') }
  // The chained tap-home verb is full-access only: no scope class opens it.
  if (sub === 'tap-home') { needSerial(); refuseRestricted('tap-home') }
  // swipe and hold are full-access only as well, even with a tap scope.
  if (sub === 'swipe' || sub === 'hold') { needSerial(); refuseRestricted(sub) }
}

if (sub === 'wifi-window') {
  needSerial()
  if (!playground) die(97, 'wifi-window is allowed only on the playground serials')
  if (!['open', 'close', 'status'].includes(opts[0])) die(2, 'wifi-window takes open, close or status first')
}
if (playground) {
  if (wwFlagged && sub !== 'adb' && sub !== 'wifi-window') die(2, '--lease and --token belong to wifi-window and to svc wifi enable|disable inside an open window')
  if (wwFlagged && sub === 'adb' && rest.length === 3 && rest[0] === 'exec-out' && rest[1] === 'screencap' && rest[2] === '-p') die(2, '--lease and --token belong to wifi-window and to svc wifi enable|disable inside an open window')
  if (WW_FAKE && !process.env.ADBG_WORKFLOW_ROOT && (wwFlagged || sub === 'wifi-window')) die(2, 'fake adb needs ADBG_WORKFLOW_ROOT for Wi-Fi window calls')
  ww = await wwSetup()
  // close owns its record: it restores through its own path, and a refused close restores an ended window itself.
  if (!(sub === 'wifi-window' && opts[0] === 'close')) await wwPreflight()
  if (sub === 'wifi-window') {
    if (opts[0] === 'open') await wwOpen()
    if (opts[0] === 'close') await wwClose()
    wwStatus()
  }
}

// r17: --myfiles is the My Files mode of pick, tap and hold, on phone 1 only (restricted serials were refused above, exit 95).
const myFiles = opts.includes('--myfiles')
if (myFiles) {
  needSerial()
  if (!['pick', 'tap', 'hold'].includes(sub)) die(2, '--myfiles belongs to pick, tap and hold only')
  if (serial !== MYFILES_SERIAL) die(97, `${sub} --myfiles is allowed only on ${MYFILES_SERIAL} (Samsung My Files)`)
}

if (sub === 'adb') {
  needSerial()
  if (rest.length === 0) die(2, 'missing -- <adb args>')
  // r21: a kit call (--kit) is judged by the serial class before any allowlist or profile: only the two Note 9 serials may carry it.
  if (kit && !playground) die(restricted ? 95 : 97, `kit call refused: routed kit scripts run only on the two spare Note 9s, not ${serial}`)
  if (restricted && !restrictedAllows(rest)) refuseRestricted(`adb ${JSON.stringify(rest)}`)
  // Note 9 profile (r3): reached only when `playground` is true, which only the exact --serial against PLAYGROUND_SERIALS decides. Every plain call
  // is judged by the danger-zone denylist; the exact screencap form falls through to the PNG path below. The r17 am pin and the allowlist
  // below are not consulted on this profile.
  if (playground && !(rest.length === 3 && rest[0] === 'exec-out' && rest[1] === 'screencap' && rest[2] === '-p')) {
    const f = note9Refusal(rest)
    // The one exception to DZ-8 (#2428): the exact svc wifi form with --lease and --token inside an unended window of that request. Any other
    // call that carries --lease or --token is refused as the profile refuses it, or exits 2 when the profile would have let it through.
    const svc = wwSvcForm(rest)
    const via = wwFlagged && svc !== null ? wwAuthorize() : null
    if (wwFlagged && !via?.ok && !f) die(2, '--lease and --token belong to wifi-window and to svc wifi enable|disable inside an open window')
    if (f && !via?.ok) die(f.code, via === null || f.code !== 89 ? f.msg : `${f.msg} (Wi-Fi window: ${via.why})`)
    if (via?.ok) {
      logPlayground('extended', rest)
      logLine(`WIFI-WINDOW svc wifi ${svc} request=${via.record.request}`)
      const sent = runAdb(['shell', `svc wifi ${svc}`], false)
      if (svc === 'enable') await wwStillOpen(via.record)
      process.exit(sent.code)
    }
    // r26 (#2439): one picker probe before a text with coordinate input runs; unreadable refuses (90), a visible picker refuses (93).
    if (note9CoordInput(rest)) { const g = pickerRefusal(false, true); if (g) die(g.code, g.msg) }
    logPlayground(allowedPlain(rest) ? 'r11' : 'extended', rest)
    process.exit(runAdb(dlBinShell(rest) || rest, false).code)
  }
  // r17: an `am` command that names My Files passes only as the one start string, on phone 1 (checked on every plain or playground path).
  const amLine = rest[0] === 'shell' ? rest.slice(1).join(' ') : ''
  // The device shell expands braces, globs, quotes and escapes after this check, so an `am` line may hold only AM_LINE_SAFE characters:
  // no text that could rebuild a refused package or component name later can get past the textual tests below.
  if (/^\s*am(\s|$)/.test(amLine) && !AM_LINE_SAFE.test(amLine)) die(97, `am line holds characters outside the safe set (shell expansion could rebuild a refused name): adb ${JSON.stringify(rest)}`)
  if (/^\s*am(\s|$)/.test(amLine) && /myfiles/i.test(amLine) && !(rest.length === 2 && serial === MYFILES_SERIAL && amLine.trim().replace(/ +/g, ' ') === MYFILES_START)) {
    die(97, `am naming My Files is allowed only as exactly "${MYFILES_START}" on ${MYFILES_SERIAL}: adb ${JSON.stringify(rest)}`)
  }
  // r20: on emulator-5580 (neither restricted nor a Note 9) every `am start` is the app's own explicit start, nothing else.
  if (!restricted && !playground && /^\s*am\s+start(\s|$)/.test(amLine) && !EMULATOR_AM_START.test(amLine.trim().replace(/ +/g, ' '))) {
    die(97, `emulator-5580 am start accepts only am start [-W] -n ${PG_PACKAGE}/<activity>: adb ${JSON.stringify(rest)}`)
  }
  const plainOk = allowedPlain(rest)
  if (!plainOk && !(playground && allowedPlayground(rest))) die(97, `not on the allowlist: adb ${JSON.stringify(rest)}`)
  if (playground && !playgroundPinned(rest)) die(97, `playground: refused (pm clear only of ${PG_PACKAGE} with --own-package ${PG_PACKAGE}; logcat needs -d, -t or -T): adb ${JSON.stringify(rest)}`)
  if (playground) logPlayground(plainOk ? 'r11' : 'extended', rest)
  // An r14 export form is sent as the composed string; every other call goes out as given.
  const sendArgs = (playground && !plainOk && dlBinShell(rest)) || rest
  // Every input-sending call (keyevent of any key, text) stops while a failed locate is unanswered.
  if (rest[0] === 'shell' && /^input /.test(rest[1].trim())) refuseIfLocked(statePath ? loadState() : null)
  // Playground serials need no typing grant: input goes out without a prior locate.
  if (!playground && isTypingCall(rest)) {
    if (!statePath) die(99, 'typing (input text or an edit/submit key) needs --state: it must follow a guarded tap on a located field')
    const s = loadState()
    const g = s.textGrant
    const prev = lastActionLine()
    // The previous action line must be the successful exit of either the granting tap or a typing call of
    // this chain (any other guarded call in between, a refusal included, ends the chain).
    const okPrefix = `exit=0: adb -s ${serial} `
    let prevArgs = null
    if (g && prev.includes(okPrefix)) { try { prevArgs = JSON.parse(prev.slice(prev.indexOf(okPrefix) + okPrefix.length)) } catch { prevArgs = null } }
    const prevIsTap = Array.isArray(prevArgs) && JSON.stringify(prevArgs) === JSON.stringify(['shell', 'input', 'tap', String(g?.x), String(g?.y)])
    const prevOk = g && Array.isArray(prevArgs) && (prevIsTap || (g.chain === true && isTypingCall(prevArgs)))
    if (!g || g.serial !== serial) die(99, 'typing refused: no typing grant; tap a field located in the same step first (`tap` after locate-css or locate-shot)')
    if (!prevOk) die(99, `typing refused: the previous guarded action is not the tap on locate ${g.locate} or its typing chain; locate and tap the field again`)
    const age = (Date.now() - g.time) / 1000
    if (!(age >= 0 && age <= 30)) die(99, `typing refused: the tap on locate ${g.locate} is ${age.toFixed(1)} s old (max 30 s); locate and tap the field again`)
    const isText = /^input text /.test(rest[1].trim().replace(/ +/g, ' '))
    if (isText && g.textUsed) die(99, `typing refused: one input text per tap (locate ${g.locate} already typed into); locate and tap the field again`)
    // r19: on a restricted serial no input goes out while a picker is visible. The probe runs only after the chain checks above, because
    // its own intent and exit lines would otherwise become the previous action line and end every chain.
    if (restricted) requireNoPicker(false)
    if (isText) g.textUsed = true
    g.chain = true
    saveState(s)
    const r = runAdb(rest, false)
    if (r.code !== 0) { const s2 = loadState(); s2.textGrant = null; saveState(s2) }
    process.exit(r.code)
  }
  // r19: every other restricted input (a navigation key; typing was gated in its chain above) is refused while a picker is visible.
  if (restricted && rest[0] === 'shell' && /^input /.test(rest[1].trim())) requireNoPicker(false)
  if (rest[0] === 'exec-out') {
    const outFile = opt('--out')
    if (!outFile) die(2, 'exec-out screencap needs --out <png file> (binary output is never piped through the shell)')
    // A capture in progress or failed invalidates the previous one for locate-shot.
    if (statePath) { const s0 = loadState(); s0.lastShot = null; saveState(s0) }
    // r19: a restricted capture is pinned to our own app and needs it in front with no picker visible, before and after the capture
    // (below), so no frame of a picker is ever written. The pin comes first and sends nothing to the device.
    if (restricted) {
      if (ownPackage !== PG_PACKAGE) die(95, `restricted serial ${serial}: screencap needs --own-package ${PG_PACKAGE} (a capture is only of our own app)`)
      requireNoPicker(true)
    }
    logLine(`intent: adb -s ${serial} ${JSON.stringify(rest)} > ${JSON.stringify(outFile)}`)
    const r = spawnAdb(['-s', serial, ...rest], { windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
    let code = r.status ?? 1, note = `${r.stdout?.length ?? 0} bytes`
    const isPng = (b) => b && b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    if (r.status === 0 && !isPng(r.stdout)) { code = 5; note = `not a PNG (${r.stdout?.length ?? 0} bytes)` }
    else if (r.status === 0) {
      // r19: the post-capture probe runs before anything is written; on refusal the bytes are dropped and --out is never created.
      const post = restricted ? pickerRefusal(true) : null
      if (post) { code = post.code; note = `capture discarded: ${post.msg}` }
      else try {
        writeFileSync(outFile, r.stdout)
        if (statePath) { const s = loadState(); s.lastShot = { path: outFile, time: Date.now(), serial }; saveState(s) }
      } catch (e) { code = 5; note = `write failed: ${e.message}` }
    } else if (r.error?.code === 'ETIMEDOUT') note = 'timeout'
    logLine(`exit=${code}: adb -s ${serial} ${JSON.stringify(rest)} (${note})`)
    if (code !== 0) console.error(`adbg: screencap ${note}`)
    process.exit(code)
  }
  process.exit(runAdb(sendArgs, false).code)
}

// --wait-s n (1-60): the pick forms poll the picker probe once a second until a DocumentsUI picker is in front or the host deadline passes.
// Polls charge no error; a timeout charges one and exits 91 with no dump and no lock.
const parseWaitS = () => {
  if (!opts.includes('--wait-s')) return null
  const v = opt('--wait-s')
  if (v === null || !/^\d{1,2}$/.test(v) || Number(v) < 1 || Number(v) > 60) die(2, '--wait-s must be an integer from 1 to 60')
  return Number(v)
}
const sleepMs = (ms) => new Promise((res) => setTimeout(res, ms))
async function waitForPicker(n) {
  logLine(`wait-start probe=picker-probe max=${n}s`)
  const deadline = performance.now() + n * 1000
  let polls = 0, front = false
  for (;;) {
    const v = probePickers()
    polls++
    if (!v.unknown && v.adj.includes(0)) { front = true; break }
    const left = deadline - performance.now()
    if (left <= 0) break
    await sleepMs(Math.min(1000, left))
  }
  logLine(`wait-end polls=${polls} result=${front ? 'front' : 'timeout'}`)
  return front
}
const waitTimedOut = (s, n) => {
  s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
  die(91, `no system file picker came to the front within ${n} s; press Back once if a picker is visible, stop, hand back the row as owed`)
}

// pick --confirm folder --folder F [--wait-s n]: one process presses "Use this folder" on a proved tree screen, re-reads the screen, proves the
// Allow dialog and presses Allow (MC-14179 as read by the folding ruling). After the tree tap any failed check ends in ABORT: no Allow, at most one
// Back while a picker is in front, exit 85.
const CONFIRM_MAX_AGE_MS = 15000
const CONFIRM_DIALOG_ATTEMPTS = 5
const confirmEscape = (v) => v === null ? '<missing>' : v.slice(0, 200).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
if (sub === 'pick' && opts.includes('--confirm')) {
  needSerial(); needState()
  if (!playground) die(97, 'pick --confirm is allowed only on the playground serials')
  if (sep >= 0) die(2, 'pick --confirm takes no adb arguments after --')
  if (opts.includes('--id') || opts.includes('--name') || myFiles) die(2, 'pick --confirm folder cannot be combined with --id, --name or --myfiles')
  const seenKeys = new Set()
  for (let i = 0; i < opts.length; i += 2) {
    const k = opts[i], v = opts[i + 1]
    if (!['--serial', '--log', '--state', '--confirm', '--folder', '--wait-s', '--own-package', '--own-ports'].includes(k) || seenKeys.has(k) || v === undefined || v.startsWith('--')) die(2, 'pick --confirm: unexpected, duplicate or valueless option')
    seenKeys.add(k)
  }
  if (opt('--confirm') !== 'folder') die(2, 'pick --confirm takes exactly folder')
  const folder = opt('--folder')
  if (!SAF_FOLDER_OK(folder)) die(2, 'pick --confirm folder --folder must be adbg-synth-<a-z0-9-> (at most 40 chars after the prefix) or exactly RisuSafSelftest')
  const waitS = parseWaitS()
  const s = loadState()
  const logText = existsSync(log) ? readFileSync(log, 'utf8') : ''
  if (s.pickLocked || /^\S+ PICK-LOCK pick /m.test(logText)) die(98, 'an earlier pick in this run had no match; stop and report')
  if ((s.pickErrors ?? 0) >= 2) die(98, 'two pick errors already in this run; stop and report')
  if (waitS !== null && !(await waitForPicker(waitS))) waitTimedOut(s, waitS)
  const refuse = (code, msg) => { s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s); die(code, msg) }
  const frontPicker = PG_FRONT_PICKERS.find(frontOf)
  if (!frontPicker) refuse(93, 'pick --confirm refused: no system file picker is the foreground package')
  logLine(`PLAYGROUND serial=${serial} front=${frontPicker} (system file picker, pick --confirm folder)`)
  // One dump stage: a fresh dump file, one device command, the exit and rm outcome logged like the other pick forms.
  const runStage = (what, spec) => {
    const dump = `/sdcard/adbg-pick-${process.pid}-${Date.now()}.xml`
    logLine(`intent: pick ${what} via one device command (dump, grep, rm ${dump})`)
    const r = spawnAdb(['-s', serial, 'shell', dumpWrap(dump, spec.map((k) => probeStatement(k, dump)).join('; '))], { encoding: 'utf8', windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] })
    const out = r.stdout ?? ''
    const dumpOk = /ADBG-DUMP=0/.test(out)
    const rmFailed = out.includes('ADBG-RM-FAILED')
    const finished = r.status !== null && /ADBG-DUMP=\d+/.test(out)
    const exitText = r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)
    const rmText = !finished ? `unknown (${dump} may remain: tell the parent)` : rmFailed ? 'FAILED: tell the parent' : 'ok'
    logLine(`exit=${exitText}: pick device command; dump=${dumpOk ? 'ok' : 'failed'}; rm=${rmText}`)
    return { adbOk: r.status === 0, dumpOk, rmFailed, out, exitText, rmText }
  }
  const centre = (q) => ({ x: Math.floor((q.l + q.r) / 2), y: Math.floor((q.t + q.b) / 2) })
  // ---- tree stage: nothing is pressed before every proof holds ----
  const treeSpec = [
    { key: 't1', kind: 'g', pat: saf.t1(folder) }, { key: 'tb', kind: 'b', pat: saf.tb(folder) }, { key: 'tq', kind: 'b', pat: saf.tq(folder) }, { key: 'tr', kind: 'b', pat: saf.tr(folder) }, { key: 'et', kind: 'g', pat: SAVE_PROOF_PATTERN },
    { key: 'at', kind: 'g', pat: saf.at }, { key: 'bp', kind: 'g', pat: saf.bp },
  ]
  const tree = runStage(`confirm folder=${folder} tree`, treeSpec)
  if (!tree.adbOk || !tree.dumpOk || tree.rmFailed) refuse(4, `pick --confirm error (adb exit ${tree.exitText}, dump ${tree.dumpOk ? 'ok' : 'failed'}, rm ${tree.rmText}); nothing was pressed`)
  const tp = parseProbe(tree.out, treeSpec, ['tb', 'tq', 'tr'])
  if (tp.bad) refuse(4, `pick --confirm refused: ${tp.bad}; nothing was pressed`)
  if (tp.status.t1 !== 0) refuse(4, `pick --confirm refused: the breadcrumb does not show ${folder} (status ${tp.status.t1}); nothing was pressed`)
  // Either wording of the save-bar button proves the tree screen; both at once is not a screen the guard knows.
  if ([tp.status.tb, tp.status.tq, tp.status.tr].filter((v) => v === 0).length !== 1) refuse(4, `pick --confirm refused: not exactly one "Use this folder" or "Allow access to" button for ${folder} inside the save bar (status ${tp.status.tb}/${tp.status.tq}/${tp.status.tr}); nothing was pressed`)
  for (const k of ['et', 'at', 'bp']) if (tp.status[k] !== 1) refuse(4, `pick --confirm refused: the screen is not the plain tree picker (${k} status ${tp.status[k]}); nothing was pressed`)
  const tbBounds = (tp.status.tb === 0 ? tp.bounds.tb : tp.status.tq === 0 ? tp.bounds.tq : tp.bounds.tr) ?? []
  if (tbBounds.length !== 1) {
    s.pickLocked = true; s.picks.push({ time: now(), name: `confirm-folder:${folder}`, result: 'no-match' }); saveState(s)
    logLine(`PICK-LOCK pick confirm folder=${folder}: tree button bounds count ${tbBounds.length}`)
    console.log('no-match')
    process.exit(3)
  }
  const tb = tbBounds[0]
  if (tb.r <= tb.l || tb.b <= tb.t) refuse(4, 'pick --confirm: zero-area bounds on the tree button; nothing was pressed')
  if (!PG_FRONT_PICKERS.find(frontOf)) refuse(93, 'pick --confirm refused: no system file picker is the foreground package; nothing was pressed')
  const tc = centre(tb)
  // The record is written before the tap so a later gesture can never reuse the pick; typing and screenshot grants end here too.
  s.locates.push({ id: s.locates.length + 1, time: Date.now(), label: `confirm-folder:${folder}`, bounds: tb, used: true, serial })
  s.textGrant = null; s.lastShot = null
  saveState(s)
  logLine(`confirm folder=${folder} step=tree tap bounds=[${tb.l},${tb.t}][${tb.r},${tb.b}]`)
  const t0 = performance.now()
  // A throw while the tap's own exit line is logged is an internal abort too: the tap was already sent, so the dialog must get its Back.
  let treeTap = null
  try { treeTap = runAdb(['shell', 'input', 'tap', String(tc.x), String(tc.y)], false) } catch (e) { treeTap = null }
  const tapExitLine = treeTap ? treeTap.exitLine : null
  ownLines = []
  const age = () => performance.now() - t0
  // ---- post-tap stage: returns null after Allow was pressed, else the abort reason ----
  const dialogSpec = [
    { key: 'at', kind: 'g', pat: saf.at }, { key: 'ms', kind: 'g', pat: saf.ms }, { key: 'ab', kind: 'b', pat: saf.ab },
    { key: 'bc', kind: 'g', pat: saf.bc }, { key: 'cs', kind: 'g', pat: saf.cs }, { key: 'et', kind: 'g', pat: SAVE_PROOF_PATTERN },
    { key: 'title', kind: 'x', pat: saf.title }, { key: 'message', kind: 'x', pat: saf.message },
  ]
  let allowSent = false
  const postTap = async () => {
    if (treeTap === null) return 'internal'
    if (treeTap.code !== 0) return 'tree-tap-exit'
    let dialog = null
    for (let attempt = 1; attempt <= CONFIRM_DIALOG_ATTEMPTS && dialog === null; attempt++) {
      if (attempt > 1) await sleepMs(1000)
      if (age() > CONFIRM_MAX_AGE_MS) return 'age'
      const st = runStage(`confirm folder=${folder} dialog attempt ${attempt}`, dialogSpec)
      if (st.rmFailed) return 'dialog-proof:rm'
      if (!st.adbOk) return 'dialog-proof:adb'
      // A failed uiautomator dump prints no status lines (the screen may be mid-transition): it counts as not up yet.
      if (!st.dumpOk) continue
      const dp = parseProbe(st.out, dialogSpec, ['ab'])
      if (dp.bad) return 'dialog-proof:protocol'
      if (dp.status.at === 1 || dp.status.ab === 1) continue
      if (dp.status.at !== 0) return 'dialog-proof:at'
      if (dp.status.ab !== 0) return 'dialog-proof:ab'
      if (dp.status.ms !== 0) return 'dialog-proof:ms'
      for (const k of ['bc', 'cs', 'et']) if (dp.status[k] !== 1) return `dialog-proof:${k}`
      const ab = dp.bounds.ab ?? []
      if (ab.length !== 1 || ab[0].r <= ab[0].l || ab[0].b <= ab[0].t) return 'dialog-proof:ab'
      for (const k of ['title', 'message']) if (dp.status[k] !== 0 && dp.status[k] !== 1) return `dialog-proof:${k}`
      if ((dp.vals.title ?? []).length > 1 || (dp.vals.message ?? []).length > 1) return 'dialog-ambiguous'
      dialog = { ab: ab[0], title: dp.vals.title?.[0] ?? null, message: dp.vals.message?.[0] ?? null }
    }
    if (dialog === null) return 'dialog-not-shown'
    if (!PG_FRONT_PICKERS.find(frontOf)) return 'front-lost'
    // Every action line after the tree tap's exit line must be one this process wrote, in order and in full; a foreign line means another
    // guard call acted on this log in between.
    const lines = readFileSync(log, 'utf8').split(/\r?\n/)
    const at = lines.indexOf(tapExitLine)
    if (at < 0) return 'foreign-action'
    const after = lines.slice(at + 1).filter((l) => ACTION_LINE.test(l))
    if (after.length !== ownLines.length || after.some((l, i) => l !== ownLines[i])) return 'foreign-action'
    if (age() > CONFIRM_MAX_AGE_MS) return 'age'
    // The dialog text feeds a later tightening (MC-14179); it is logged only when Allow is about to be pressed.
    logLine(`confirm-record title=${confirmEscape(dialog.title)} message=${confirmEscape(dialog.message)}`)
    const ac = centre(dialog.ab)
    logLine(`confirm folder=${folder} step=allow tap bounds=[${dialog.ab.l},${dialog.ab.t}][${dialog.ab.r},${dialog.ab.b}]`)
    allowSent = true
    const allowTap = runAdb(['shell', 'input', 'tap', String(ac.x), String(ac.y)], false)
    return allowTap.code === 0 ? null : 'allow-tap-exit'
  }
  let reason
  try { reason = await postTap() } catch (e) { reason = 'internal' }
  ownLines = null
  if (reason === null) {
    const done = `confirm folder=${folder} done; app-level grant only (MC-14174)`
    logLine(done)
    console.log(done)
    process.exit(0)
  }
  // ABORT: Allow stays unpressed. One Back only while a picker is in front, so the dialog or picker is not left open; then one error, no lock.
  let backSent = false
  try {
    if (PG_FRONT_PICKERS.find(frontOf)) { runAdb(['shell', 'input', 'keyevent', 'KEYCODE_BACK'], false); backSent = true }
    else logLine('back=not-sent (picker not in front)')
  } catch { /* the abort line and exit 85 still follow */ }
  // Each step is isolated: a log or state failure here must not turn the abort into another exit code.
  try { logLine(`confirm folder=${folder} ABORTED after tree tap: ${reason}; back=${backSent ? 'sent' : 'not-sent'}; ${allowSent ? 'Allow tap sent, grant unknown' : 'Allow not pressed; no grant'}: app-level grant only (MC-14174), row owed`) } catch { /* see above */ }
  try { const s2 = loadState(); s2.pickErrors = (s2.pickErrors ?? 0) + 1; saveState(s2) } catch { /* see above */ }
  console.error(allowSent ? `adbg: the tree confirm and the Allow tap were sent, the grant is unknown (${reason}); run the front-picker sweep and the folder_forget_all cleanup, stop, hand back the row as owed` : `adbg: the tree confirm was pressed and Allow was not (${reason}); run the front-picker sweep, stop, hand back the row as owed`)
  process.exit(85)
}

if (sub === 'pick') {
  needSerial(); needState()
  const idForm = opts.includes('--id')
  let name = null, rid = null
  let saveForm = false
  if (myFiles && idForm) die(2, 'pick --myfiles takes --name only')
  if (idForm) {
    // Playground serials only; the strict option walk leaves no stray token, duplicate key or second form.
    if (!playground) die(97, 'pick --id is allowed only on the playground serials')
    const seenKeys = new Set()
    if (sep >= 0) die(2, 'pick --id takes no adb arguments after --')
    for (let i = 0; i < opts.length; i += 2) {
      const k = opts[i], v = opts[i + 1]
      if (!PICK_ID_KEYS.includes(k) || seenKeys.has(k) || v === undefined || v.startsWith('--')) die(2, 'pick --id: unexpected, duplicate or valueless option')
      seenKeys.add(k)
    }
    rid = opt('--id')
    if (!RID.test(rid) && rid !== SAVE_BUTTON_ID) die(2, 'pick --id must be an exact com.android.documentsui:id/<name> resource id (a-z, 0-9, _; name 1-80 chars) or, r18, exactly android:id/button1')
    saveForm = rid === SAVE_BUTTON_ID
  } else if (myFiles) {
    // Strict walk without the one bare flag: known keys, each once with a value, no `--` section.
    const kv = opts.filter((x) => x !== '--myfiles')
    if (opts.length - kv.length !== 1) die(2, 'pick --myfiles: the flag must appear exactly once')
    if (sep >= 0) die(2, 'pick --myfiles takes no adb arguments after --')
    const seenKeys = new Set()
    for (let i = 0; i < kv.length; i += 2) {
      const k = kv[i], v = kv[i + 1]
      if (!['--serial', '--log', '--state', '--name', '--own-package', '--own-ports'].includes(k) || seenKeys.has(k) || v === undefined || v.startsWith('--')) die(2, 'pick --myfiles: unexpected, duplicate or valueless option')
      seenKeys.add(k)
    }
    name = opt('--name')
    const why = myFilesTextRefusal(name)
    if (why !== null) die(97, `pick --myfiles refused ${JSON.stringify(name)}: ${why}`)
  } else {
    name = opt('--name')
    if (!name || !/^[A-Za-z0-9._-]{3,80}$/.test(name)) die(2, 'pick --name must be an exact unique name of 3-80 chars [A-Za-z0-9._-]')
    // The Allow button of the system dialog is pressed only by the confirm form, never by its label.
    if (/^allow$/i.test(name)) die(2, 'pick --name refuses the label Allow: the Allow dialog is pressed only by pick --confirm folder')
  }
  const waitS = parseWaitS()
  const what = idForm ? `id=${JSON.stringify(rid)}` : JSON.stringify(name)
  const s = loadState()
  const logText = existsSync(log) ? readFileSync(log, 'utf8') : ''
  if (s.pickLocked || /^\S+ PICK-LOCK pick /m.test(logText)) die(98, 'an earlier pick in this run had no match; stop and report')
  if ((s.pickErrors ?? 0) >= 2) die(98, 'two pick errors already in this run; stop and report')
  if (waitS !== null && !(await waitForPicker(waitS))) waitTimedOut(s, waitS)
  if (idForm) {
    // A refusal here ran no dump: it is no no-match and sets no lock, but it counts toward the two-error cap.
    const pickerPkg = PG_FRONT_PICKERS.find(frontOf)
    if (!pickerPkg) {
      s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
      die(93, 'pick --id refused: no system file picker is the foreground package')
    }
    logLine(`PLAYGROUND serial=${serial} front=${pickerPkg} (system file picker, pick --id, MC-2303)`)
    if (saveForm) logLine(`pick --id ${SAVE_BUTTON_ID} (save confirm, r18)`)
  }
  if (myFiles) {
    // A refusal here ran no dump: no lock, but it counts toward the two-error cap.
    if (!myFilesForeground(name)) {
      s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
      die(93, `pick --myfiles refused: ${MYFILES_PACKAGE} is not the foreground package${name === MYFILES_SHARE_TARGET ? ' or visible behind the share sheet' : ''}`)
    }
    logLine(`PLAYGROUND serial=${serial} front=${MYFILES_PACKAGE} (Samsung My Files, pick --myfiles, r17)`)
  }
  const dump = `/sdcard/adbg-pick-${process.pid}-${Date.now()}.xml`
  const esc = (idForm ? rid : name).replace(/\./g, '\\.')
  const script = pickScript(dump, idForm ? ` resource-id="${esc}"` : myFiles ? ` text="${esc}"` : `text="${esc}"`, saveForm)
  logLine(`intent: pick ${what} via one device command (dump, grep, rm ${dump})`)
  const r = spawnAdb(['-s', serial, 'shell', script], { encoding: 'utf8', windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] })
  const out = r.stdout ?? ''
  const dumpOk = /ADBG-DUMP=0/.test(out)
  const rmFailed = out.includes('ADBG-RM-FAILED')
  // The rm result is known only when the device command ran to its end (it prints ADBG-DUMP last).
  const finished = r.status !== null && /ADBG-DUMP=\d+/.test(out)
  const exitText = r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)
  const rmText = !finished ? `unknown (${dump} may remain: tell the parent)` : rmFailed ? 'FAILED: tell the parent' : 'ok'
  logLine(`exit=${exitText}: pick device command; dump=${dumpOk ? 'ok' : 'failed'}; rm=${rmText}`)
  if (r.status !== 0 || !dumpOk || rmFailed) {
    s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
    die(4, `pick error (adb exit ${exitText}, dump ${dumpOk ? 'ok' : 'failed'}, rm ${rmText}); not a no-match`)
  }
  // The protected-node answer of this very dump is recorded with the locate; an unclean answer is a pick error, not a no-match.
  const prot = pnrRects(parseProbe(out, PNR_SPEC))
  if (prot === null) {
    s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
    die(4, 'pick error: the protected-node answer of the dump is malformed; not a no-match')
  }
  if (saveForm && out.includes(SAVE_PROOF_MISSING)) {
    // The dump ran and was removed, but it held no save-screen filename field: a replace dialog or another screen. No tap target
    // is reported; it is a pick error (no lock, counts toward the two-error cap), not a no-match.
    s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
    die(4, 'pick --id android:id/button1 refused: no save-screen filename field in the dump')
  }
  const hits = out.split(/\r?\n/).filter((l) => /^bounds="\[\d+,\d+\]\[\d+,\d+\]"$/.test(l.trim()))
  if (hits.length !== 1) {
    s.pickLocked = true; s.picks.push(idForm ? { time: now(), resourceId: rid, result: 'no-match' } : { time: now(), name, result: 'no-match' }); saveState(s)
    logLine(`PICK-LOCK pick ${what}: no-match`)
    console.log('no-match')
    process.exit(3)
  }
  const m = hits[0].match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
  const bounds = { l: +m[1], t: +m[2], r: +m[3], b: +m[4] }
  if (bounds.r <= bounds.l || bounds.b <= bounds.t) {
    s.pickErrors = (s.pickErrors ?? 0) + 1; saveState(s)
    die(4, `pick ${what}: zero-area bounds; not a tap target`)
  }
  const id = s.locates.length + 1
  s.picks.push(idForm ? { time: now(), resourceId: rid, result: 'match', bounds } : { time: now(), name, result: 'match', bounds })
  s.locates.push({ id, time: Date.now(), label: idForm ? `pick-id:${rid}` : myFiles ? `pick-myfiles:${name}` : `pick:${name}`, bounds, used: false, serial, prot, protV: 1, ...(myFiles ? { myFiles: true } : {}) })
  saveState(s)
  logLine(`locate ${id} pick ${what}: match bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  console.log(`match bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  process.exit(0)
}

if (sub === 'proc-tasks') {
  // Per-thread CPU of one process that is ours: the device command itself checks that /proc/<pid>/cmdline is
  // the --own-package process or a WebView sandboxed renderer, then prints only tid, comm, utime and stime.
  needSerial()
  const pid = opt('--pid')
  if (!pid || !/^\d{1,7}$/.test(pid)) die(2, 'proc-tasks needs a numeric --pid')
  if (!ownPackage || !/^[A-Za-z0-9._]+$/.test(ownPackage)) die(2, 'proc-tasks needs --own-package')
  const script = `c=$(tr '\\0' ' ' < /proc/${pid}/cmdline 2>/dev/null); `
    + `case "$c" in "${ownPackage}"|"${ownPackage} "*|com.google.android.webview:sandboxed_process[0-9]*|com.android.webview:sandboxed_process[0-9]*) ;; *) echo ADBG-NOT-OURS; exit 0;; esac; `
    + `echo "ADBG-CMDLINE=$c"; for t in /proc/${pid}/task/[0-9]*; do n=$(cat $t/comm 2>/dev/null); s=$(cat $t/stat 2>/dev/null); s=\${s##*) }; set -- $s; echo "\${t##*/} $n utime=\${12} stime=\${13}"; done; echo ADBG-DONE`
  logLine(`intent: proc-tasks pid ${pid} (own package ${ownPackage} or sandboxed renderer)`)
  const r = spawnAdb(['-s', serial, 'shell', script], { encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  const out = r.stdout ?? ''
  const exitText = r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)
  if (out.includes('ADBG-NOT-OURS')) { logLine(`exit=${exitText}: proc-tasks pid ${pid}: not ours, nothing read`); die(96, `pid ${pid} is not ${ownPackage} or a WebView sandboxed renderer; nothing was read`) }
  const done = out.includes('ADBG-DONE')
  const lines = out.split(/\r?\n/).filter((l) => /^\d+ .* utime=\d* stime=\d*$/.test(l) || l.startsWith('ADBG-CMDLINE='))
  logLine(`exit=${exitText}: proc-tasks pid ${pid}: ${lines.length} lines${done ? '' : ' (incomplete)'}`)
  console.log(lines.join('\n'))
  const threadLines = lines.filter((l) => !l.startsWith('ADBG-CMDLINE='))
  if (threadLines.length === 0) { console.error('adbg: proc-tasks read no thread line; treat as an error, not as zero CPU'); process.exit(4) }
  process.exit(r.status === 0 && done ? 0 : 4)
}

if (sub === 'net-status') {
  // Network state of a playground phone (MC-2274). The raw device output stays in this process; only the three fixed
  // fields are printed or logged, and an entry that does not parse makes the result `unknown`, never `no`.
  needSerial()
  if (!playground) die(97, 'net-status is allowed only on the playground serials')
  if (sep >= 0) die(2, 'net-status takes no adb arguments')
  const read = (cmd) => {
    const args = ['shell', cmd]
    logLine(`intent: adb -s ${serial} ${JSON.stringify(args)} (net-status; output reduced on the host)`)
    const r = spawnAdb(['-s', serial, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
    logLine(`exit=${r.status ?? (r.error?.code === 'ETIMEDOUT' ? 'timeout' : `signal ${r.signal}`)}: adb -s ${serial} ${JSON.stringify(args)}`)
    return r.status === 0 ? (r.stdout ?? '') : null
  }
  const wifiOnRaw = read('settings get global wifi_on')
  const dump = read('dumpsys connectivity')
  // An own-key lookup: a device value naming an Object.prototype member must give `unknown`, never a non-enumerated text.
  const wifiEnabled = new Map([['0', 'off'], ['1', 'on'], ['2', 'on'], ['3', 'off']]).get((wifiOnRaw ?? '').trim()) ?? 'unknown'
  let associated = 'unknown', validated = 'unknown'
  if (dump !== null && dump.includes('Current Networks:')) {
    const entries = dump.split(/\r?\n/).filter((l) => l.trim().startsWith('NetworkAgentInfo'))
    const malformed = entries.some((l) => !/ Transports: \S+/.test(l) || !/ state: [A-Z_]+\/[A-Z_]+/.test(l))
    if (!malformed) {
      const wifi = entries.filter((l) => l.match(/ Transports: (\S+)/)[1].split('|').includes('WIFI'))
      const joined = wifi.filter((l) => l.includes(' state: CONNECTED/'))
      associated = joined.length > 0 ? 'yes' : 'no'
      validated = joined.some((l) => (l.match(/ Capabilities: (\S+)/)?.[1] ?? '').split('&').includes('VALIDATED')) ? 'yes' : 'no'
    }
  }
  const line = `wifi_enabled=${wifiEnabled} associated=${associated} validated=${validated}`
  logLine(`net-status ${line}`)
  console.log(line)
  process.exit([wifiEnabled, associated, validated].includes('unknown') ? 4 : 0)
}

if (sub === 'apk-readback') {
  // Read-only read-back of the installed base.apk of the one pinned package (#668): `pm path` then `sha256sum` of the base.apk it names, the
  // same two reads the plain allowlist accepts for the own package. No signer is read: the guard cannot pull from /data/app, and the signer
  // of the pinned APK comes from `apksigner verify --print-certs` on the host. Same bytes give the same signer; a different hash is the
  // cue to look at the install failure text. Allowed on every serial class because both reads are; the tablet also needs `own-app`, as for
  // the two reads made by hand.
  needSerial()
  if (ownAppClosed()) refuseRestricted('apk-readback')
  if (sep >= 0) die(2, 'apk-readback takes no adb arguments after --')
  if (ownPackage !== null && ownPackage !== PG_PACKAGE) die(2, `apk-readback is pinned to ${PG_PACKAGE}; --own-package must be that id or absent`)
  const expectIdx = opts.indexOf('--expect-sha256')
  const expect = expectIdx < 0 ? null : (opts[expectIdx + 1] ?? '').toLowerCase()
  if (expect !== null && !/^[0-9a-f]{64}$/.test(expect)) die(2, '--expect-sha256 needs a 64-digit hex sha256')
  const pm = runAdb(['shell', `pm path ${PG_PACKAGE}`], true)
  const apkPath = pm.code === 0 ? pm.out.split(/\r?\n/).map((l) => l.trim().replace(/^package:/, '')).find((l) => l.endsWith('/base.apk')) : undefined
  const pathOk = apkPath !== undefined && /^\/data\/app\/([A-Za-z0-9._=~-]+\/)?[A-Za-z0-9._=~-]+\/base\.apk$/.test(apkPath) && apkPath.includes(`/${PG_PACKAGE}-`) && !apkPath.includes('..')
  if (!pathOk) die(4, `apk-readback: ${PG_PACKAGE} has no readable installed base.apk on ${serial}`)
  const sum = runAdb(['shell', `sha256sum ${apkPath}`], true)
  const hash = sum.code === 0 ? (sum.out.trim().split(/\s+/)[0] ?? '') : ''
  if (!/^[0-9a-f]{64}$/.test(hash)) die(4, `apk-readback: sha256sum of the installed base.apk failed on ${serial}`)
  const match = expect === null ? '' : expect === hash ? ' match=yes' : ' match=no'
  const line = `package=${PG_PACKAGE} base_apk_sha256=${hash}${match}`
  logLine(`apk-readback ${line}`)
  console.log(line)
  process.exit(match === ' match=no' ? 4 : 0)
}

if (sub === 'offset') {
  needState()
  const x = Number(opt('--x')), y = Number(opt('--y'))
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > 4000 || y > 4000) die(2, 'offset needs integer --x and --y in device pixels')
  const s = loadState(); s.offset = { x, y, time: now() }; saveState(s)
  logLine(`offset x=${x} y=${y}`)
  console.log(`offset x=${x} y=${y}`)
  process.exit(0)
}

if (sub === 'locate-shot') {
  // A box the agent found by pixel analysis of the run's own newest guarded screencap (taken with --state).
  needState()
  const png = opt('--png'), label = opt('--label'), box = opt('--box')
  if (!label || !/^[A-Za-z0-9 ._:-]{1,60}$/.test(label)) die(2, 'locate-shot needs --label naming the control (1-60 chars)')
  const m = (box ?? '').match(/^(\d+),(\d+),(\d+),(\d+)$/)
  if (!m) die(2, 'locate-shot needs --box l,t,r,b in device pixels')
  const s = loadState()
  if (!s.lastShot || s.lastShot.path !== png) die(99, 'locate-shot --png must be the newest screencap this guard wrote with the same --state')
  const age = (Date.now() - s.lastShot.time) / 1000
  if (!(age >= 0 && age <= 10)) die(99, `screencap is ${age.toFixed(1)} s old (max 10 s); capture again`)
  const bounds = { l: +m[1], t: +m[2], r: +m[3], b: +m[4] }
  if (bounds.r <= bounds.l || bounds.b <= bounds.t || bounds.r > 4000 || bounds.b > 4000) die(2, 'locate-shot box has zero area or is off-screen')
  const id = s.locates.length + 1
  // One locate per screencap: a second control needs a fresh capture of the screen after the first tap.
  s.locates.push({ id, time: Date.now(), label: `shot:${label}`, bounds, used: false, serial: s.lastShot.serial })
  s.lastShot = null
  saveState(s)
  logLine(`locate ${id} shot ${JSON.stringify(label)} from ${JSON.stringify(png)} (${age.toFixed(1)} s old): bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  console.log(`shot ${JSON.stringify(label)} bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  process.exit(0)
}

// locate-css accepts an element whose box leaves the viewport by at most this many CSS px per edge: layout rounds a width such as 411.4
// against an integer innerWidth of 411, and one device pixel (0.38 CSS px at dpr 2.625) is smaller than that. The element's centre must still
// lie inside the viewport and be on top, so a box that is genuinely outside or mostly clipped is still refused. file-chooser keeps its exact check.
const LOCATE_VIEW_TOL = 1

if (sub === 'locate-css') {
  needState()
  const port = opt('--port'), selector = opt('--selector'), text = opt('--text')
  if (!port || !/^\d{2,5}$/.test(port)) die(2, 'locate-css needs a numeric --port')
  if (!ownPort(port)) die(2, `port ${port} is not in --own-ports (locate-css needs --own-ports)`)
  const urlContains = opt('--url-contains')
  if (!urlContains) die(2, 'locate-css needs --url-contains <text of the app page URL> so it cannot read another tab')
  if (!selector) die(2, 'locate-css needs --selector')
  const s = loadState()
  if (s.offset === null) die(2, 'record the WebView screen offset first with `offset`')
  const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out`)), ms))])
  let v
  try {
    const targets = await withTimeout(fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()), 5000, 'CDP target list')
    const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl && String(t.url).includes(urlContains))
    if (pages.length !== 1) die(5, `need exactly one CDP page whose URL contains ${JSON.stringify(urlContains)}, found ${pages.length}`)
    const page = pages[0]
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    await withTimeout(new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP socket error')) }), 5000, 'CDP connect')
    const expr = `(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})]`
      + `.filter(e => ${text === null ? 'true' : `(e.innerText || e.getAttribute('aria-label') || '').trim() === ${JSON.stringify(text)}`});`
      + ` if (els.length !== 1) return { count: els.length }; const el = els[0]; const r = el.getBoundingClientRect();`
      + ` const cx = r.left + r.width / 2, cy = r.top + r.height / 2;`
      + ` const t = ${LOCATE_VIEW_TOL}; const inView = r.width > 0 && r.height > 0 && r.left >= -t && r.top >= -t && r.right <= innerWidth + t && r.bottom <= innerHeight + t`
      + ` && cx >= 0 && cx <= innerWidth && cy >= 0 && cy <= innerHeight;`
      + ` const hit = document.elementFromPoint(cx, cy); const onTop = hit !== null && (hit === el || el.contains(hit));`
      + ` return { count: 1, x: r.left, y: r.top, w: r.width, h: r.height, dpr: devicePixelRatio, inView, onTop } })()`
    const reply = await withTimeout(new Promise((res) => {
      ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id === 1) res(msg) }
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
    }), 5000, 'CDP evaluate')
    ws.close()
    v = reply.result?.result?.value
  } catch (e) { die(5, `locate-css failed: ${e.message}`) }
  if (!v || v.count !== 1) die(6, `locate-css ${JSON.stringify(selector)}: ${v ? v.count : 'no'} matching elements (need exactly 1)`)
  if (!v.inView) die(6, `locate-css ${JSON.stringify(selector)}: element not fully inside the viewport`)
  if (!v.onTop) die(6, `locate-css ${JSON.stringify(selector)}: another element covers its centre`)
  const bounds = { l: Math.round(s.offset.x + v.x * v.dpr), t: Math.round(s.offset.y + v.y * v.dpr), r: Math.round(s.offset.x + (v.x + v.w) * v.dpr), b: Math.round(s.offset.y + (v.y + v.h) * v.dpr) }
  if (bounds.r <= bounds.l || bounds.b <= bounds.t) die(6, `locate-css ${JSON.stringify(selector)}: zero-area bounds`)
  const id = s.locates.length + 1
  s.locates.push({ id, time: Date.now(), label: `css:${selector}${text === null ? '' : ` text=${text}`}`, bounds, used: false, serial: serial ?? undefined })
  saveState(s)
  logLine(`locate ${id} css ${JSON.stringify(selector)}${text === null ? '' : ` text=${JSON.stringify(text)}`}: bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  console.log(`${JSON.stringify(selector)} bounds=[${bounds.l},${bounds.t}][${bounds.r},${bounds.b}]`)
  process.exit(0)
}

// ---- file-chooser (Note 9 serials only; see the file-chooser paragraph in the header) ----
// The two device roots (maintainer MC-2724): one file directly inside, a safe name with no leading dot, so no traversal and no other folder.
const FC_PATH_RE = [
  /^\/sdcard\/Download\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/,
  /^\/sdcard\/Android\/data\/io\.github\.yor42\.risutanium\/files\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/
]
const FC_KEYS = ['--serial', '--log', '--state', '--own-package', '--own-ports', '--port', '--selector', '--text', '--file', '--timeout-s']
// The only CDP methods this verb ever sends; the send helper refuses any other.
const FC_METHODS = new Set(['Runtime.evaluate', 'Page.enable', 'Page.setInterceptFileChooserDialog', 'DOM.setFileInputFiles', 'DOM.resolveNode', 'Runtime.callFunctionOn', 'Runtime.releaseObject', 'Page.disable'])
// Counted toward the two-failure cap of one --state (MC-2726); usage, serial and cap refusals reached neither the device nor the page.
const FC_COUNTED = [4, 5, 6, 7, 93, 96]
// Runs in the page on the app's own input: the content read goes through the page's File, the same read the app makes first.
const FC_READ_FN = 'async function () { const f = this.files; if (!f || f.length !== 1) return { count: f ? f.length : 0 }; const n = Math.min(65536, f[0].size); const head = (await f[0].slice(0, n).arrayBuffer()).byteLength; return { count: 1, name: f[0].name, size: f[0].size, head } }'
class FcStop extends Error { constructor(code, msg) { super(msg); this.code = code } }
const fcProbeExpr = (selector, text) => `(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})]`
  + `.filter(e => ${text === null ? 'true' : `(e.innerText || e.getAttribute('aria-label') || '').trim() === ${JSON.stringify(text)}`});`
  + ` if (els.length !== 1) return { count: els.length }; const el = els[0]; const r = el.getBoundingClientRect();`
  + ` const cx = r.left + r.width / 2, cy = r.top + r.height / 2;`
  + ` const inView = r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;`
  + ` const hit = document.elementFromPoint(cx, cy); const onTop = hit !== null && (hit === el || el.contains(hit));`
  + ` return { count: 1, x: r.left, y: r.top, w: r.width, h: r.height, dpr: devicePixelRatio, inView, onTop } })()`

if (sub === 'file-chooser') {
  needSerial()
  if (!playground) die(restricted ? 95 : 97, `file-chooser runs only on the two Note 9 serials, not ${serial}`)
  if (sep >= 0) die(2, 'file-chooser takes no adb arguments after --')
  const seenKeys = new Set()
  for (let i = 0; i < opts.length; i += 2) {
    const k = opts[i], v = opts[i + 1]
    if (!FC_KEYS.includes(k) || seenKeys.has(k) || v === undefined || v.startsWith('--')) die(2, 'file-chooser: unexpected, duplicate or valueless option')
    seenKeys.add(k)
  }
  if (opt('--own-package') !== PG_PACKAGE) die(2, `file-chooser --own-package must be ${PG_PACKAGE}`)
  const port = opt('--port'), selector = opt('--selector'), text = opt('--text'), file = opt('--file'), timeoutRaw = opt('--timeout-s')
  if (!port || !/^\d{2,5}$/.test(port) || !ownPort(port)) die(2, `file-chooser --port must be one of --own-ports (got ${JSON.stringify(port)})`)
  if (file === null || !FC_PATH_RE.some((re) => re.test(file))) die(2, `file-chooser --file must be exactly /sdcard/Download/<name> or /sdcard/Android/data/${PG_PACKAGE}/files/<name> (<name>: 1-100 of [A-Za-z0-9._-], no leading dot)`)
  if (selector === null || !/^[\x20-\x7e]{1,200}$/.test(selector)) die(2, 'file-chooser --selector must be 1-200 printable ASCII characters')
  if (text !== null && !(text.length >= 1 && text.length <= 80 && !/\p{Cc}/u.test(text))) die(2, 'file-chooser --text must be 1-80 characters without control characters')
  const timeoutS = timeoutRaw === null ? 10 : /^\d{1,2}$/.test(timeoutRaw) ? Number(timeoutRaw) : NaN
  if (!(timeoutS >= 1 && timeoutS <= 30)) die(2, 'file-chooser --timeout-s must be an integer from 1 to 30')
  needState()
  let s0
  try { s0 = loadState() } catch (e) { die(2, `file-chooser: --state is not readable JSON: ${e.message}`) }
  const off = s0 !== null && typeof s0 === 'object' ? s0.offset : null
  if (!(off !== null && typeof off === 'object' && Number.isInteger(off.x) && Number.isInteger(off.y) && off.x >= 0 && off.x <= 4000 && off.y >= 0 && off.y <= 4000)) {
    die(2, 'file-chooser needs a recorded screen offset in --state: run `offset` first (integer x and y, 0-4000)')
  }
  if (Number.isInteger(s0.fileChooserErrors) && s0.fileChooserErrors >= 2) die(98, 'two file-chooser errors already in this run; stop and report')
  logLine(`PLAYGROUND serial=${serial} allow=file-chooser`)
  logLine(`intent: file-chooser ${file} port ${port} selector ${JSON.stringify(selector)}${text === null ? '' : ` text ${JSON.stringify(text)}`}`)
  const fileName = file.slice(file.lastIndexOf('/') + 1)
  let ws = null
  // The one exit of this verb after the argument rules: counts the failure, closes the socket, then exits. Nothing between the
  // first CDP send and the end of the cleanup calls it.
  const finish = async (code, msg) => {
    // A process.exit while the socket is still closing, or right after it closed, aborts node on Windows (exit 0xC0000409, no exit code
    // the caller can read): wait for the close (bounded) and let the closed handles settle before exiting.
    try {
      if (ws && ws.readyState < 3) {
        const gone = new Promise((res) => ws.addEventListener('close', res))
        ws.close()
        await Promise.race([gone, new Promise((res) => setTimeout(res, 1000))])
      }
    } catch { /* the exit code is what the caller sees */ }
    await new Promise((res) => setTimeout(res, 100))
    if (FC_COUNTED.includes(code)) {
      try {
        const cur = loadState()
        cur.fileChooserErrors = (Number.isInteger(cur.fileChooserErrors) ? cur.fileChooserErrors : 0) + 1
        saveState(cur)
        logLine(`file-chooser errors=${cur.fileChooserErrors}`)
      } catch (e) { logLine(`file-chooser could not record the error count: ${e.message}`) }
    }
    if (code === 0) { logLine(`file-chooser ${msg}`); console.log(`file-chooser ${msg}`); process.exit(0) }
    die(code, msg)
  }
  const pending = new Map()
  const events = []
  let wake = null
  let closed = false
  let nextId = 0
  const okReply = (m) => m !== null && typeof m === 'object' && m.failed === undefined && m.error === undefined && m.result !== null && typeof m.result === 'object'
  const whyNot = (m) => m?.failed ?? (m?.error ? String(m.error.message ?? 'error').slice(0, 200) : 'no result')
  // Replies resolve their pending id; events (a method and no id) are queued, so one delivered while the tap blocked the loop, or
  // before the waiter registered, is not lost. A frame that does not parse or has an unexpected shape is ignored and never logged.
  const attach = (sock) => {
    sock.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data))
        if (msg === null || typeof msg !== 'object') return
        if (Number.isInteger(msg.id)) {
          const p = pending.get(msg.id)
          if (p) { pending.delete(msg.id); p(msg) }
        } else if (typeof msg.method === 'string') {
          events.push(msg)
          if (wake) wake()
        }
      } catch { /* ignored on purpose */ }
    })
    sock.addEventListener('close', () => {
      closed = true
      for (const [id, p] of [...pending]) { pending.delete(id); p({ failed: 'socket closed' }) }
      if (wake) wake()
    })
    sock.addEventListener('error', () => { /* the close event follows */ })
  }
  const send = (method, params) => new Promise((resolve) => {
    const failNow = (why) => { logLine(`cdp: ${method} error`); resolve({ failed: why }) }
    if (!FC_METHODS.has(method)) { failNow(`method ${method} is not allowed`); return }
    if (closed) { failNow('socket closed'); return }
    const id = ++nextId
    const timer = setTimeout(() => { pending.delete(id); failNow(`${method} timed out`) }, 5000)
    pending.set(id, (msg) => { clearTimeout(timer); if (!okReply(msg)) logLine(`cdp: ${method} error`); resolve(msg) })
    logLine(`cdp: ${method}`)
    try { ws.send(JSON.stringify({ id, method, params })) } catch (e) { clearTimeout(timer); pending.delete(id); failNow(e.message) }
  })
  const nextChooser = (ms) => new Promise((resolve) => {
    const take = () => { const i = events.findIndex((e) => e.method === 'Page.fileChooserOpened'); return i < 0 ? null : events.splice(i, 1)[0] }
    const first = take()
    if (first) { resolve(first); return }
    const timer = setTimeout(() => { wake = null; resolve(null) }, ms)
    wake = () => { const e = take(); if (e || closed) { clearTimeout(timer); wake = null; resolve(e) } }
  })
  const stop = (code, msg) => { throw new FcStop(code, msg) }
  const getJson = async (path) => {
    try {
      // `connection: close` keeps no idle socket for the exit: a process.exit with one open aborts node on Windows (exit 0xC0000409).
      const r = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { connection: 'close' } })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) { stop(5, `file-chooser: ${path} on port ${port} failed: ${e.message}`) }
  }
  const num = (n) => Number.isFinite(n) ? n : 'n/a'
  let outcome
  try {
    // Device file: a regular, non-symlink file with content (the command's own `[ -f ]`/`[ ! -h ]` decide, the path is regex-validated above).
    const dev = runAdb(['shell', `[ -f ${file} ] && [ ! -h ${file} ] && stat -c %s ${file}`], true)
    const sizeText = dev.out.trim()
    if (dev.code !== 0 || !/^\d{1,15}$/.test(sizeText) || Number(sizeText) <= 0) stop(4, `file-chooser: ${file} is missing, not a regular file, a link or empty on the device`)
    const deviceSize = Number(sizeText)
    logLine(`file-chooser device-size=${deviceSize}`)
    // Forward: exactly one line for this serial and this port, to a WebView devtools socket. The raw list is never printed or logged.
    const fl = runAdb(['forward', '--list'], true)
    if (fl.code !== 0) stop(5, 'file-chooser: adb forward --list failed')
    const mine = fl.out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((f) => f.length === 3 && f[0] === serial && f[1] === `tcp:${port}`)
    if (mine.length === 0) stop(5, `file-chooser: no forward tcp:${port} on ${serial}`)
    if (mine.length > 1) stop(96, `file-chooser: more than one forward for tcp:${port} on ${serial}`)
    const remote = mine[0][2].match(/^localabstract:webview_devtools_remote_(\d{1,7})$/)
    if (!remote) stop(96, `file-chooser: tcp:${port} does not reach a WebView devtools socket`)
    const socketPid = remote[1]
    logLine(`file-chooser forward tcp:${port} -> webview_devtools_remote_${socketPid}`)
    // The socket's process must be our app, and in front (the frontOf rule applied to the socket pid).
    const ps = runAdb(['shell', `pidof ${PG_PACKAGE}`], true)
    const ownPids = ps.code === 0 ? ps.out.trim().split(/\s+/).filter((p) => /^\d{1,7}$/.test(p)) : []
    if (!ownPids.includes(socketPid)) stop(96, `file-chooser: the devtools socket pid ${socketPid} is not a ${PG_PACKAGE} process`)
    const adj = runAdb(['shell', `cat /proc/${socketPid}/oom_score_adj`], true)
    if (adj.code !== 0 || adj.out.trim() !== '0') stop(93, `file-chooser: ${PG_PACKAGE} is not the foreground package`)
    const ver = await getJson('/json/version')
    if (ver === null || typeof ver !== 'object' || ver['Android-Package'] !== PG_PACKAGE) stop(96, `file-chooser: port ${port} does not report Android-Package ${PG_PACKAGE}`)
    const list = await getJson('/json')
    if (!Array.isArray(list)) stop(5, 'file-chooser: /json is not a target list')
    const pages = list.filter((t) => t !== null && typeof t === 'object' && t.type === 'page' && typeof t.url === 'string' && !t.url.startsWith('devtools://'))
    if (pages.length !== 1) stop(5, `file-chooser: need exactly one page target, found ${pages.length}`)
    const page = pages[0]
    let u = null
    try { u = new URL(page.webSocketDebuggerUrl) } catch { u = null }
    if (typeof page.id !== 'string' || page.id === '' || !u || u.protocol !== 'ws:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || u.port !== port
      || u.pathname !== `/devtools/page/${page.id}` || u.search !== '' || u.hash !== '') {
      stop(96, `file-chooser: the page's webSocketDebuggerUrl does not point at 127.0.0.1:${port}/devtools/page/<id>`)
    }
    logLine(`file-chooser target package=${PG_PACKAGE} page=${JSON.stringify(page.id)}`)
    ws = new WebSocket(page.webSocketDebuggerUrl)
    attach(ws)
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('CDP connect timed out')), 5000)
      ws.addEventListener('open', () => { clearTimeout(t); res() })
      ws.addEventListener('close', () => { clearTimeout(t); rej(new Error('CDP socket closed before it opened')) })
    }).catch((e) => stop(5, `file-chooser: ${e.message}`))
    // Read-only element probe (the locate-css rules): nothing else is sent before it passes.
    const r1 = await send('Runtime.evaluate', { expression: fcProbeExpr(selector, text), returnByValue: true })
    if (!okReply(r1)) stop(5, `file-chooser: the element probe failed (${whyNot(r1)})`)
    if (r1.result.exceptionDetails !== undefined) stop(6, `file-chooser ${JSON.stringify(selector)}: the page could not run the element probe`)
    const v = r1.result.result?.value
    if (!v || v.count !== 1) stop(6, `file-chooser ${JSON.stringify(selector)}: ${v ? v.count : 'no'} matching elements (need exactly 1)`)
    if (!v.inView) stop(6, `file-chooser ${JSON.stringify(selector)}: element not fully inside the viewport`)
    if (!v.onTop) stop(6, `file-chooser ${JSON.stringify(selector)}: another element covers its centre`)
    if (![v.x, v.y, v.w, v.h, v.dpr].every(Number.isFinite)) stop(6, `file-chooser ${JSON.stringify(selector)}: unusable element bounds`)
    const b = { l: Math.round(off.x + v.x * v.dpr), t: Math.round(off.y + v.y * v.dpr), r: Math.round(off.x + (v.x + v.w) * v.dpr), b: Math.round(off.y + (v.y + v.h) * v.dpr) }
    if (b.r <= b.l || b.b <= b.t) stop(6, `file-chooser ${JSON.stringify(selector)}: zero-area bounds`)
    const tapX = Math.floor((b.l + b.r) / 2), tapY = Math.floor((b.t + b.b) / 2)
    // Guarded region, Page.enable through the cleanup: no die() and no process.exit in here; it never throws, it returns the outcome.
    const region = async () => {
      let code = 0, msg = ''
      let enabled = false, intercepting = false
      try {
        enabled = true
        const e1 = await send('Page.enable', {})
        if (!okReply(e1)) throw new FcStop(7, `file-chooser: Page.enable refused (${whyNot(e1)}); no tap sent`)
        intercepting = true
        const e2 = await send('Page.setInterceptFileChooserDialog', { enabled: true })
        if (!okReply(e2)) throw new FcStop(7, `file-chooser: file chooser interception refused (${whyNot(e2)}); no tap sent`)
        // The tap goes out only now: both replies above were results, so the app's chooser is intercepted, not shown.
        const tap = runAdb(['shell', 'input', 'tap', String(tapX), String(tapY)], false)
        if (tap.code !== 0) throw new FcStop(7, `file-chooser: the tap failed (adb exit ${tap.code})`)
        const ev = await nextChooser(timeoutS * 1000)
        if (ev === null) {
          const pickerPkg = PG_FRONT_PICKERS.find(frontOf)
          throw new FcStop(7, pickerPkg
            ? `file-chooser: no chooser event and a system picker is in front (${pickerPkg}): press Back once via the guard and stop; never tap it`
            : 'file-chooser: the chooser did not open (no Page.fileChooserOpened)')
        }
        const p = ev.params
        if (p === null || typeof p !== 'object' || !Number.isInteger(p.backendNodeId) || !['selectSingle', 'selectMultiple'].includes(p.mode)) throw new FcStop(7, 'file-chooser: malformed Page.fileChooserOpened event')
        logLine(`file-chooser chooser mode=${p.mode} node=${p.backendNodeId}`)
        const sf = await send('DOM.setFileInputFiles', { files: [file], backendNodeId: p.backendNodeId })
        if (!okReply(sf)) throw new FcStop(7, `file-chooser: DOM.setFileInputFiles failed (${whyNot(sf)})`)
        const rn = await send('DOM.resolveNode', { backendNodeId: p.backendNodeId })
        if (!okReply(rn)) throw new FcStop(7, `file-chooser: DOM.resolveNode failed (${whyNot(rn)})`)
        const objectId = rn.result.object?.objectId
        if (typeof objectId !== 'string' || objectId === '') throw new FcStop(7, 'file-chooser: DOM.resolveNode returned no object')
        let call
        try {
          call = await send('Runtime.callFunctionOn', { objectId, functionDeclaration: FC_READ_FN, awaitPromise: true, returnByValue: true })
        } finally {
          const rel = await send('Runtime.releaseObject', { objectId })
          if (!okReply(rel)) logLine('file-chooser releaseObject not acknowledged (ignored)')
        }
        if (!okReply(call)) throw new FcStop(7, `file-chooser: read-back failed (${whyNot(call)})`)
        if (call.result.exceptionDetails !== undefined) {
          const d = call.result.exceptionDetails
          // A file under /sdcard/Download is not readable by the app (scoped storage); its own files folder is. Exit 7 and its count are unchanged.
          const hint = FC_PATH_RE[0].test(file) ? `; files under /sdcard/Download are not readable by the app on this phone (scoped storage): push to /sdcard/Android/data/${PG_PACKAGE}/files/${fileName} and rerun with that --file` : ''
          throw new FcStop(7, `file-chooser: read-back rejected by the page (${String(d.exception?.description ?? d.text ?? 'exception').slice(0, 200)})${hint}`)
        }
        const rb = call.result.result?.value
        if (rb === null || typeof rb !== 'object') throw new FcStop(7, 'file-chooser: read-back returned no value')
        const shownName = typeof rb.name === 'string' ? rb.name.slice(0, 120) : ''
        logLine(`file-chooser read-back count=${num(rb.count)} name=${JSON.stringify(shownName)} size=${num(rb.size)} head=${num(rb.head)} device-size=${deviceSize}`)
        if (rb.count !== 1) throw new FcStop(7, `file-chooser: read-back count ${num(rb.count)} (need exactly 1 file)`)
        if (rb.name !== fileName) throw new FcStop(7, 'file-chooser: read-back name mismatch')
        if (rb.size !== deviceSize) throw new FcStop(7, `file-chooser: read-back size mismatch (page ${num(rb.size)}, device ${deviceSize})`)
        const wantHead = Math.min(65536, deviceSize)
        if (rb.head !== wantHead) throw new FcStop(7, `file-chooser: read-back head mismatch (the page read ${num(rb.head)} bytes, expected ${wantHead})`)
        msg = `ok name=${fileName} size=${deviceSize} head=${rb.head} mode=${p.mode}`
      } catch (e) {
        code = 7
        msg = e instanceof FcStop ? e.message : `file-chooser: unexpected error after Page.enable: ${e.message}`
      }
      // Cleanup: interception off if it was requested, then Page.disable. Exit 0 needs both acknowledged.
      let cleanupOk = true
      if (intercepting) {
        if (closed) { cleanupOk = false; logLine('file-chooser intercept off: socket closed') } else {
          const offReply = await send('Page.setInterceptFileChooserDialog', { enabled: false })
          if (okReply(offReply)) logLine('file-chooser intercept off'); else cleanupOk = false
        }
      }
      if (enabled) {
        if (closed) cleanupOk = false; else if (!okReply(await send('Page.disable', {}))) cleanupOk = false
      }
      if (!cleanupOk) {
        if (code === 0) { code = 7; msg = 'file-chooser: interception off not acknowledged' } else logLine('file-chooser cleanup replies were not all results; the first failure stands')
      }
      return { code, msg }
    }
    outcome = await region()
  } catch (e) {
    outcome = e instanceof FcStop ? { code: e.code, msg: e.message } : { code: 5, msg: `file-chooser: unexpected error before Page.enable: ${e.message}` }
  }
  await finish(outcome.code, outcome.msg)
}

if (sub === 'tap' || sub === 'tap-home' || sub === 'swipe' || sub === 'hold') {
  needSerial(); needState()
  const chained = sub === 'tap-home'
  const gesture = sub === 'swipe' || sub === 'hold'
  if (playground) logLine(`PLAYGROUND serial=${serial} allow=r11 verb=${sub}`)
  const s = loadState()
  refuseIfLocked(s)
  const delayRaw = opt('--delay-ms')
  if (chained && !(delayRaw !== null && /^\d{1,3}$/.test(delayRaw) && +delayRaw <= 500)) die(2, 'tap-home needs --delay-ms as an integer from 0 to 500')
  const delayMs = chained ? +delayRaw : 0
  // swipe and hold: the duration is required; the end point of a swipe is one of two exclusive forms.
  const durRaw = opt('--duration-ms')
  const durMin = sub === 'hold' ? 100 : 50
  if (gesture && !(durRaw !== null && /^\d{1,4}$/.test(durRaw) && +durRaw >= durMin && +durRaw <= 5000)) die(2, `${sub} needs --duration-ms as an integer from ${durMin} to 5000`)
  const durationMs = gesture ? +durRaw : 0
  const INT = /^-?\d{1,5}$/
  const offsetForm = opt('--dx') !== null || opt('--dy') !== null
  const toForm = opt('--to-x') !== null || opt('--to-y') !== null
  if (sub === 'swipe') {
    if (offsetForm === toForm) die(2, 'swipe needs either --dx and --dy, or --to-x and --to-y')
    const names = offsetForm ? ['--dx', '--dy'] : ['--to-x', '--to-y']
    if (!names.every((n) => INT.test(opt(n) ?? ''))) die(2, `swipe ${names.join(' and ')} must be integers in pixels`)
  } else if (gesture && (offsetForm || toForm || opt('--x') !== null || opt('--y') !== null)) die(2, 'hold takes no end point or point option; it presses the centre of the locate')
  if (gesture && sub === 'swipe' && (opt('--x') !== null || opt('--y') !== null)) die(2, 'swipe starts at the centre of the locate; --x and --y are not accepted')
  if (gesture && !myFiles && (!ownPackage || !/^[A-Za-z0-9._]+$/.test(ownPackage))) die(2,`${sub} needs --own-package for the foreground check`)
  const maxAgeRaw = opt('--max-age')
  const maxAge = maxAgeRaw === null ? 5 : Number(maxAgeRaw)
  if (!Number.isFinite(maxAge) || maxAge < 1 || maxAge > 10) die(2, '--max-age must be a number from 1 to 10 seconds')
  const loc = s.locates[s.locates.length - 1]
  if (!loc) die(99, 'no locate record; run pick or locate-css first')
  if (loc.used) die(99, `locate record ${loc.id} (${loc.label}) was already used; locate again`)
  if (loc.serial && loc.serial !== serial) die(99, `locate record ${loc.id} was read on ${loc.serial}, not ${serial}`)
  const age = (Date.now() - loc.time) / 1000
  if (!(age >= 0 && age <= maxAge)) die(99, `locate record ${loc.id} is ${age.toFixed(1)} s old (max ${maxAge} s); locate again`)
  const b = loc.bounds
  if (b.r <= b.l || b.b <= b.t) die(99, `locate record ${loc.id} has zero-area bounds`)
  // r17: a locate read by pick --myfiles is used only with --myfiles, which repeats the foreground check before the locate is consumed.
  if (loc.myFiles === true && !myFiles) die(99, `locate record ${loc.id} was read by pick --myfiles; use ${sub} --myfiles`)
  // Hand-picked coordinates are never accepted on a pick-id locate: the press lands on the node's centre (MC-14173).
  if (/^pick-id:/.test(loc.label ?? '') && (sub === 'tap' || sub === 'tap-home') && (opt('--x') !== null || opt('--y') !== null)) die(99, `${sub} --x/--y is not accepted on a pick --id locate; the press lands on the centre of the located node`)
  // Protected-node rule: a gesture on any pick locate is refused when the located node overlaps a picker confirm or dialog control that the same
  // dump showed, or when the locate carries no valid record of them. Only the r18 save locate (written after its filename-field proof) and the
  // confirm form (which presses inside pick) are exempt. A refusal consumes the locate, sends nothing and charges no pick error.
  const pickLabel = /^(pick|pick-id|pick-myfiles):/.test(loc.label ?? '')
  // r26 (#2439): on a Note 9 a non-pick locate is refused while a system file picker is visible (93) or the probe is unreadable (90). The
  // refusal consumes the locate and sends nothing; a pick locate never probes (its own front check and protected-node rule apply).
  const coordGate = () => { if (playground && !pickLabel) { const g = pickerRefusal(false, true); if (g) { loc.used = true; saveState(s); die(g.code, g.msg) } } }
  if (pickLabel && loc.label !== `pick-id:${SAVE_BUTTON_ID}`) {
    const wellFormed = (q) => q !== null && typeof q === 'object' && [q.l, q.t, q.r, q.b].every(Number.isInteger) && q.l < q.r && q.t < q.b
    const prot = loc.prot
    const valid = loc.protV === 1 && Array.isArray(prot) && prot.length <= PNR_MAX_RECTS && prot.every(wellFormed)
    if (!valid) { loc.used = true; saveState(s); die(94, `locate record ${loc.id} has no valid protected-node record; pick again`) }
    if (prot.some((q) => b.l < q.r && q.l < b.r && b.t < q.b && q.t < b.b)) { loc.used = true; saveState(s); die(94, `locate record ${loc.id} overlaps a protected picker control (confirm or dialog button); nothing was sent`) }
  }
  if (myFiles) {
    if (loc.myFiles !== true) die(99, `locate record ${loc.id} was not read by pick --myfiles`)
    if (!myFilesForeground(loc.label.slice('pick-myfiles:'.length))) die(93, `${sub} --myfiles refused: ${MYFILES_PACKAGE} is not the foreground package`)
    logLine(`PLAYGROUND serial=${serial} front=${MYFILES_PACKAGE} (Samsung My Files, ${sub} --myfiles, r17)`)
  }
  let x = Math.floor((b.l + b.r) / 2), y = Math.floor((b.t + b.b) / 2)
  if (opt('--x') !== null || opt('--y') !== null) {
    x = Number(opt('--x')); y = Number(opt('--y'))
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= b.l && x < b.r && y >= b.t && y < b.b)) die(99, `point ${x},${y} is not strictly inside locate record ${loc.id}`)
  }
  if (gesture) {
    // The screen size a locate may record bounds the gesture; without one the fixed bound is 3000 px.
    const sw = Number.isInteger(loc.screen?.w) && loc.screen.w > 0 ? loc.screen.w : 3000
    const sh = Number.isInteger(loc.screen?.h) && loc.screen.h > 0 ? loc.screen.h : 3000
    let x2 = x, y2 = y
    if (sub === 'swipe' && offsetForm) {
      const dx = Number(opt('--dx')), dy = Number(opt('--dy'))
      if (Math.abs(dx) > sw || Math.abs(dy) > sh) die(2, `swipe offset ${dx},${dy} is larger than the screen (${sw}x${sh})`)
      x2 = x + dx; y2 = y + dy
    } else if (sub === 'swipe') {
      x2 = Number(opt('--to-x')); y2 = Number(opt('--to-y'))
      if (x2 < 0 || y2 < 0 || x2 > sw || y2 > sh) die(2, `swipe end ${x2},${y2} is outside the screen (${sw}x${sh})`)
    }
    // Foreground check (frontOf): our package must hold the top oom_score_adj (0).
    // It runs before the locate is consumed, so a refusal leaves the locate usable until it ages out.
    // The own package is checked first with today's calls; a system file picker counts only on playground serials.
    // With --myfiles the My Files check above replaced this one.
    coordGate()
    const frontPkg = myFiles ? MYFILES_PACKAGE : frontOf(ownPackage) ? ownPackage : ((playground && PG_FRONT_PICKERS.find(frontOf)) || null)
    if (!frontPkg) die(93, `${sub} refused: ${ownPackage} is not the foreground package`)
    if (frontPkg !== ownPackage && !myFiles) logLine(`PLAYGROUND serial=${serial} front=${frontPkg} (system file picker, MC-2273)`)
    loc.used = true; s.lastShot = null; s.textGrant = null; saveState(s)
    logLine(sub === 'swipe'
      ? `swipe uses locate ${loc.id} (${JSON.stringify(loc.label)}, ${age.toFixed(1)} s old, max-age ${maxAge}) from ${x},${y} to ${x2},${y2} over ${durationMs} ms`
      : `hold uses locate ${loc.id} (${JSON.stringify(loc.label)}, ${age.toFixed(1)} s old, max-age ${maxAge}) at ${x},${y} for ${durationMs} ms`)
    process.exit(runAdb(['shell', 'input', 'swipe', String(x), String(y), String(x2), String(y2), String(durationMs)], false).code)
  }
  // r19: a plain tap on a restricted serial (tap scope) is refused while a picker is visible, before the locate is consumed.
  if (restricted) requireNoPicker(false)
  coordGate()
  loc.used = true; s.lastShot = null; s.textGrant = null; saveState(s)
  logLine(`tap uses locate ${loc.id} (${JSON.stringify(loc.label)}, ${age.toFixed(1)} s old, max-age ${maxAge}) at ${x},${y}${chained ? ` (tap-home, delay ${delayMs} ms)` : ''}`)
  const tapStart = Date.now()
  const tapCode = runAdb(['shell', 'input', 'tap', String(x), String(y)], false).code
  const tapEnd = Date.now()
  // A successful tap grants one typing chain into the field it hit (see isTypingCall). tap-home never
  // grants one: its tap is followed by HOME, so nothing may type after it.
  if (tapCode === 0 && !chained) { const s2 = loadState(); s2.textGrant = { locate: loc.id, x, y, time: Date.now(), serial, textUsed: false, chain: false }; saveState(s2) }
  if (!chained || tapCode !== 0) process.exit(tapCode)
  // The one fixed chained step: HOME after the given delay. No argument can change the keycode.
  if (delayMs > 0) await new Promise((res) => setTimeout(res, delayMs))
  const homeStart = Date.now()
  const homeCode = runAdb(['shell', 'input', 'keyevent', 'KEYCODE_HOME'], false).code
  const homeEnd = Date.now()
  logLine(`tap-home timing: tap ${tapStart}-${tapEnd} ms, home ${homeStart}-${homeEnd} ms (epoch), tap-to-home gap ${homeStart - tapEnd} ms after tap end, ${homeStart - tapStart} ms after tap start, delay ${delayMs} ms`)
  process.exit(homeCode)
}
