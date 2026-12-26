# tabfolder (#2928) decisions

Blocks MC-16440..16449 and MC-16810..16819, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16440 — Tab S9 checks are isolated by one test folder, the device guard and a separate test app, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling, 2026-12-25, recorded in issue #2928 (asked by lane A before this session started). Related: MC-2776, MC-1683, MC-15037.
- What was decided: agents run the import, export and workspace checks on the Tab S9 inside one dedicated test folder, enforced by the device guard, with a separate test app beside the maintainer's own RisuTanium. No second Android user is created. The Fold 7 stays untouched.
- Limit named in the issue: the guard stops mistakes. It is not a lock by Android: anything with USB debugging access can reach shared storage.

### MC-16441 — Once built and tested, the Tab S9 folder checks run without asking each time, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling, 2026-12-25, recorded in issue #2928 (asked by lane A before this session started). Amends MC-2776 for these checks only.
- What was decided: once the guard profile of #2928 is built and tested, agents may use the tablet for these checks whenever it is connected and unlocked, without asking each time. Until then, and for everything outside these checks, every tablet run is still asked (MC-2776).
- Derived (lane A's staging, not the maintainer's words): the standing permission starts when the #2928 PR is merged. The Wi-Fi window of #2437 is outside it and stays asked (MC-15074).

### MC-16442 — The tablet test-folder guard may read lock, front-window and picker screen state on the Tab S9, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Allow for this guard (Recommended)", "Lock and front app only" and "Do not allow", the maintainer chose the first. Amends MC-1485 ("no dumpsys, full dumps") for this guard only; the old rule stays for everything else on the tablet.
- What was decided: only the few fixed readings these checks need, only inside this guard. Names are filtered on the tablet and never reach an agent or a log. Stated in the question: a screen dump can briefly interrupt accessibility services.

### MC-16443 — A tablet check may start from the home screen or the test app, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Home screen or test app (Recommended)" and "Only when test app is open", the maintainer chose the first.
- What was decided: the test app opens by itself when the tablet is unlocked on the home screen. The guard never wakes or unlocks the tablet and never changes a setting. If the screen is dark, locked or showing another app, nothing happens. After a refusal there is one retry 30 minutes later, then the agent stops.

### MC-16444 — The test app may be online with its normal start traffic during tablet checks, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Normal start traffic is fine (Recommended)" and "Only with Wi-Fi off", the maintainer chose the first. Amends MC-1485 ("Wi-Fi off via the guard") for these checks only.
- What was decided: the update check and the home page preview that every install sends are accepted, with made-up data and no keys. The guard has no way to press Realm, Discord, link or update buttons.

### MC-16445 — On the Tab S9 the guard may press "Use this folder" and "Allow" for the test app and test folder only, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Yes, this app and folder only (Recommended)" and "No, I press it myself", the maintainer chose the first. Extends MC-14172 and MC-14179 (Note 9 serials) to this one case; their proofs apply.
- What was decided: only for RisuTanium Measure and the folder RisuSafSelftest, after proving the right screen. If the wrong folder was ever granted, the guard makes the app drop its folder access. Reason: every import makes the app forget its folder access, so allowing it one time is not enough.

### MC-16446 — A short measuring visit on the tablet comes before the guard is built, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Short visit first (Recommended)" and "Everything in one later visit", the maintainer chose the first.
- What was decided: the maintainer opens three file pickers and the Allow dialog by hand, and a small read-only tool records their layout without any names. The proof run is a second, later visit. This answer settles the order only: the maintainer is asked again for a time before anything touches the tablet (MC-2776).

### MC-16447 — Installing new test builds on the tablet without asking is part of #2928, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion), #2928. Offered "Include in this PR", "Not in this ticket, build later (Recommended)" and "Never / not wanted", the maintainer chose the first.
- What was decided: the guard gets an install step that must first prove the file is the test app and not the maintainer's own RisuTanium.

### MC-16448 — The workspace check goes through the app's own file commands, with the gap written down, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Yes, with the gap written down (Recommended)" and "No, test the full path", the maintainer chose the first.
- What was decided: create, read, change and delete run through the app's internal file commands on Android 16, checked from outside by the guard. The docs state that this does not test the approval question in the app or the assistant's tools.

### MC-16449 — The guard may decline the test app's update offer, and may close the test app, 2026-12-25
Kind: product ruling
- Tag: decisions. Two maintainer rulings (AskUserQuestion, recommended options), #2928, recorded in one entry because the block has one id left.
- 1. Update offer. Offered "Yes, decline only (Recommended)" and "No, I answer it myself", the maintainer chose the first. The guard may press "Not now" and then "Remind in 1 week", only in RisuTanium Measure. It can never press "Download and install". Amends MC-16444 ("no way to press update buttons") for these two presses only.
- 2. Closing the test app. Offered "Yes, both cases (Recommended)", "Only at the start of a check" and "No, never", the maintainer chose the first. Every check starts by closing the test app and opening it again. If a check goes wrong while a file or folder screen is open, the guard closes the test app even when another app is in front, because only that ends an open folder request. This is the one exception to MC-16443 ("showing another app, nothing happens"). No other app is ever closed. Stated in the question: an Android file screen may stay open, and the maintainer then presses Back.
- The same questions set the first measuring visit (MC-16446) to "Now", with the full list of hand steps given beforehand.

### MC-16810 — The tablet guard stops honest mistakes and is not built out against an attacker, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (chat), #2928. Extends MC-16440 ("the guard stops mistakes"). Related: MC-16770.
- What the maintainer said: the adversarial reviewer may be assuming that agents actively try to attack the tablet; this deserves a caution not to overdo the guard. Their example: several rounds of adversarial review once made the theme pack validator reject almost every theme. No separate pass on that validator or on the Note 9 guard is wanted.
- Derived (this session's application, not the maintainer's words): cases that need a deliberate workaround or a same-second race get at most one line in the docs, and a refusal of ordinary use counts as a defect.

### MC-16811 — The Android save screen fix for .rtb and the other own formats is part of #2928, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2928. Offered "Fix it in this PR (Recommended)", "Separate ticket first" and "Do not fix it", the maintainer chose the first.
- What was decided: on Android the save screen for .rtb and the app's other own formats with the same cause opens in the last used folder, as it does for .bin. File contents do not change. Cause: Android knows no file type for these extensions, so the save screen matched no storage place and fell back to Downloads (Android 10 and 16 source; seen on a Note 9).
