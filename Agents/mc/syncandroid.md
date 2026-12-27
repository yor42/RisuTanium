# #2588 rulings (ticket session syncandroid, 2026-12-28)

Source: maintainer answers through AskUserQuestion in the syncandroid session, 2026-12-28, after the sizing (`Agents/stages/2588/SIZING.md`) and before any plan. MC block 17280..17289. Quoted text is the option the maintainer picked.

### MC-17280 — #2588: the sync folder comes to Android in 3 PRs, and phones never delete old packs, 2026-12-28

Kind: product ruling

- Ruling: "Build, in 3 PRs (Recommended)": "Off by default; the user switches it on after one clear warning. PR 1: folder access. PR 2: folder pick, saved keys, interrupted syncs. PR 3: the visible row, after a test with a real sync app. Phones upload and take over data, but never delete old packs; the PCs do that. With phones only, old packs stay in the folder."
- Shown with the question: it only helps people whose sync app keeps a real folder on the phone; a real sync app on a phone, Android 11 or newer and memory with a large library were not tested.
- Rejected: "Build, phones delete too"; "Not now, build later"; "Never / not wanted".
- Derived, not ruled: the folder is reached through the folder picker, as MC-199 item 3 ("no all-files permission") already says. Stage issues: #3095, #3096, #3097.

### MC-17281 — #2588: a phone sends its API keys unlocked inside the sealed sync folder, 2026-12-28

Kind: product ruling

- Ruling: "Send them, sealed (Recommended)": "The phone unlocks its keys and puts them in the folder, encrypted with the folder password, as PCs already do. Every device gets the same keys, and existing desktop versions keep working. Changes the second half of your earlier ruling."
- Amends MC-12979 item 7, for the sync folder only: "Android-wrapped keys stay per PC" no longer holds. UI preferences and plugin permissions still stay per device.
- Reason: an upload as built today would carry keys that only that phone can open, and a pull would replace a PC's own keys with them (traced in source, not run).
- Rejected: "Keep them on the phone"; "Let the user choose".

### MC-17282 — #2588: MEGA is the first sync app to test on a phone, 2026-12-28

Kind: product ruling

- Asked which sync app the maintainer uses or would use on the phone, "I would test with that one first", the maintainer chose "MEGA".
- Not chosen: "Syncthing-Fork"; "FolderSync or Autosync"; "None of these".
