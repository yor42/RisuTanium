# MC entries from oncehidden (#2512, 2026-12-21)

Block MC-14410..MC-14419. Lane A folds these into Maintainer-Context.

### MC-14410 — A hidden Once run waits for a validated network by design; the sweep's DV-7/DV-9 failure was a test condition, 2026-12-21

Kind: product ruling

Cause (source plus the sweep's own dumpsys, `%TEMP%\risu-b715\rowsweep\runB\b2-jobsched-p3.txt` and `B2-result.md`): the native run job is registered with `NETWORK_TYPE_ANY` (`SchedPlatform.kt` `jobSpecFor`, `AndroidJobPort.schedule`). The sweep phone had Wi-Fi and mobile data off and reached the mock only through `adb reverse`, which is not a device network. The job read: `Required constraints: CONNECTIVITY`, `Unsatisfied constraints: CONNECTIVITY`, `ConnectivityController: No available networks`; `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end. Android therefore never started `SchedJobService`; the alarm firing every minute is the re-arm loop (`SchedAlarmReceiver` posts a re-arm; nothing is claimed while the job cannot run). `RUNNABLE` in the dumpsys line is the job's state, not readiness (`Ready: false`). The visibility, busy and no-sender checks in `SchedExecutor.runOne` were never reached. A hidden native run with a network already ran in #2393 D1 (Wi-Fi window, "Scheduled run failed / Synthetic run J" with the page hidden). #2344 Gate 1b (`Agents/stages/2344/g1b-r1.md` finding 2) and MC-13804 already recorded that every native run job needs a network.

Maintainer ruling (AskUserQuestion, "Keep the rule, prove it"): keep the network requirement; no app code change; record it as a best-effort limit (MC-13204); a hidden Once run on a phone with no validated internet connection ends `missed`.

Consequence: LAN-only, VPN-only and loopback endpoints without a validated internet connection do not run while the app is hidden. Not asked here whether to change that.

### MC-14411 — Device proof of a hidden run with a network is OWED until the guard can open a Wi-Fi window, 2026-12-21

Kind: scope cut

Deferred part: DV-7, DV-9, DV-13, DV-16 (Android 10) re-run on a leased Note 9 with a Wi-Fi window. The guard's Wi-Fi verb (#2428) is not merged, so a window needs the maintainer's hand; the ticket session leased phone 1, did not touch it, and released it. Android 16 stays OWED (no phone in the pool). Follow-up: re-run once #2428 merges, on a pure-main APK (also removes the sweep's scratch-patch caveat).
