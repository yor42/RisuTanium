# MC block 6410-6419 (DQ-R15 device session, 2026-12-01)

Related: MC-6300 (WAKE_LOCK), MC-5242 (Wi-Fi off is the network block), MC-5572, MC-2776. Findings: `Agents/Findings-2026-12-01-dq-r15-device.md`.

## MC-6410 (2026-12-01, maintainer, brief; personal device)
DQ-R15 runs a normal release APK of `origin/main` `a6f0884fa` on phone 2 (Galaxy Note 9) only. Fold 7 is never touched and the Tab S9 is not part of this run. One device session, one phone lease, one device-runner at a time; the runners record and lane A judges.

## MC-6411 (2026-12-01, maintainer, AskUserQuestion; personal device)
Row D4 (stage C: USB unplugged, screen off at least 5 minutes during a native copy) needs a physical cable pull on phone 2. Asked with AskUserQuestion at about 12:50; the maintainer chose "Skip D4". D4 as specified is not run in DQ-R15; the plugged screen-off and screen-on observations from the same dispatch are recorded as extra, not as the D4 result. Not chosen: unplug now.

## MC-6412 (2026-12-01, device session; deviation)
The helper `workflow-device-reset.mjs end` was run without a prior `start` for this request, so it stopped with "no start baseline" and the lease was released without `--clean` (`needsReset: true`, `released-unchecked`). The next holder of phone 2 owes a reset.

## MC-6413 (2026-12-01, device session; observation)
The guard's `am kill io.github.yor42.risutanium` exits 0 but did not end the process in run1b arm B (pid 30591) or run4 D9 (pid 2199). `am force-stop` was used for the real kill in D9 (a deviation from the brief, which allows it only after a refusal). Observation only.
