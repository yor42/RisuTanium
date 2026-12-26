# tabwifi (#2437) decisions

Block MC-16950..16959, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16950 — No Wi-Fi window on the Tab S9: #2437 is dropped, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2437. Offered "Drop it (Recommended)", "Build it as ruled" and "Not now, build later", the maintainer chose the first. Replaces MC-15074 ("build it") and ends the deferral of MC-14171. Related: MC-14170, MC-2776, MC-16444, MC-1485.
- What was decided: the device guard gets no way to switch Wi-Fi on the Tab S9. It keeps refusing `svc` there (exit 95), with or without a scope file. The Note 9 window (MC-14170) is unchanged.
- Stated in the question: no check was found that needs it. The only owed row that names it, DV-16 on Android 16 (#2305), needs a working network, which the tablet normally has; the test-folder checks run with normal Wi-Fi (MC-16444). If the PC or the cable stopped while Wi-Fi was off, the guard could switch it back on only at its next command with the tablet connected.
- Derived (this session's reading, not the maintainer's words): DV-16 on Android 16 no longer waits for a guard change to the Wi-Fi rules. It still needs the maintainer's yes for the run (MC-2776), a validated network and a mock server reached through `reverse`; the lateness is the mock's arrival time behind the slot. Whether the tablet's restricted scope is enough to install and set up that run was not tested.
- Derived: MC-1485 lists "Wi-Fi off via the guard" for tablet runs. The guard has no way to do that and gets none here; where a run needs Wi-Fi off, the maintainer switches it by hand, as in the 2026-11-30 look (MC-5979). Whether that line of MC-1485 still applies was not asked.
