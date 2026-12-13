STATUS: NOT RUN: INFEASIBLE (guard refused Wi-Fi enable, exit 89 DZ-8)

# runC, #1798 / MC-10406 plain-HTTP Chrome row, phone 1 (29f3cde9193f7ece)

## Summary
The row did not run. The only allowed Wi-Fi enable form, `shell svc wifi enable`, was refused by adbg with exit 89. No variant was tried. No Chrome launch, no fixture push, no import/export/restore happened. No aead note observed.

## Evidence (commands, all with --log runC\adb-commands.log)
1. `adbg net-status --serial 29f3cde9193f7ece` -> `wifi_enabled=off associated=no validated=no` (exit 0).
2. `adbg ... --own-ports 6270,6271 --own-package io.github.yor42.risutanium -- reverse --list` -> empty, exit 0.
3. lease-renew dp1-n9 -> status granted.
4. Host server: spawned via node child_process.spawn (shell:false, cwd websrv, PORT=6271), PID 49712 (pids.txt). Log: "HTTP server is running. http://localhost:6271/" (SSL setup errors, fell back to HTTP). Host check: http://172.30.1.65:6271/ -> 200; http://172.30.1.27:6271/ -> 200 (Windows firewall did not block from the host itself; phone reachability not tested).
5. `adbg ... -- shell svc wifi enable` -> `adbg: danger zone DZ-8 (network on) ... refused, not sent; stop and tell the parent (never retry a variant)`; exit 89.
6. Polled net-status 12 times, 3 s apart, after the refusal: every read `wifi_enabled=off associated=no validated=no`.

## Rows
- Row #1798 aead worker note (steps 2-5): NOT RUN: INFEASIBLE. Steps 3 (boot check), 4 (typed-JS route), 5 (import/export/restore) not attempted.

## Cleanup
- Server PID 49712 stopped (confirmed not running). websrv\save scratch removed (websrv now holds dist only).
- Nothing pushed to or downloaded on the phone; Chrome never launched; no svc wifi disable needed (Wi-Fi never turned on).
- End: net-status `wifi_enabled=off associated=no validated=no`; `reverse --list` empty (exit 0); `forward --list` empty (exit 0).
- Lease: not released, renewer untouched. No pm clear, no reset helper.
