# Scheduled runs held back on Android 16 (#3147, session schedidle, 2026-12-30)

Source: maintainer answers through AskUserQuestion in the schedidle session. MC block 17650..17659. Quoted text is the option the maintainer picked.

### MC-17650 — #3147: tablet test of the battery setting "Unrestricted", with a night, 2026-12-30

Kind: product ruling

- Question: may the session test on the Tab S9 why scheduled messages stop once the app has been hidden? Only the test app "RisuTanium Measure", made-up data. The session installs a test build, opens the app, types and taps in it, sets scheduled messages and one reminder, and presses Home. About 50 minutes with the battery setting as it is, then the maintainer chooses "Unrestricted" by hand and the same 50 minutes run again. The maintainer sets it back by hand at the end; the test messages are deleted and the test app stays. If the app gets a notice about the setting, one more test build is installed later to check the notice and its button (about 15 minutes). The night variant leaves "Unrestricted" on while the tablet is unplugged from evening to morning.
- Ruling: "Yes, with the night (Recommended)". It covers these runs only; every other tablet run is still asked (MC-2776).
- Rejected: "Yes, daytime only"; "No tablet test".

### MC-17651 — #3147: the default limit for late scheduled runs stays 15 minutes, 2026-12-31

Kind: product ruling

- Question: should the default late limit stay at 15 minutes? A run that Android delivers later is marked as missed instead of sent. In the unplugged night with "Unrestricted" the four runs came 9:27, 9:27, 5:42 and 0:42 late. By Android's source a run set hours ahead can come up to 60 minutes late; one night on one tablet did not show that. The limit can already be changed under "Limits".
- Ruling: "Keep 15 minutes (Recommended)".
- Rejected: "Raise it to 60 minutes"; "Decide later".
