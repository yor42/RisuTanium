# #3095 rulings (ticket session syncsaf, 2026-12-28)

Source: maintainer answers through AskUserQuestion in the syncsaf session, before Gate 1. MC block 17320..17329. Quoted text is the option the maintainer picked.

### MC-17320 — #3095: a phone deletes the old password's key file after a password change, 2026-12-28

Kind: product ruling

- Question: may a phone delete the old password's key file from the sync folder after a password change? While that file stays, the old password still opens the folder.
- Ruling: "Delete it, as PCs do (Recommended)": "The old password stops working once the sync app has carried the change. The engine already refuses to delete the newest or the last key file. Risk: this is the one kind of shared file a phone may delete."
- Effect: the engine's guard against deletes on a phone (MC-17280) lets the removal of old key files through. The same removal also runs after an unlock that finds an older key file.
- Rejected: "Leave it to a PC"; "Let the user choose, with a warning".
- Related: MC-14742, MC-14745, MC-14747 (which key files may go), MC-17280.

### MC-17321 — #3095: a phone skips a file whose name has no text form, 2026-12-28

Kind: product ruling

- Question: the issue says that a file name without a text form (broken characters, or more than 8,192 characters) stops the sync; the plan skips the file. The app never makes such a name.
- Ruling: "Skip it (Recommended)": "Sync goes on and the file is left alone. PCs do not stop for such a file either. The phone would not show that the file is there."
- Replaces the words "a name without a text form" in #3095 and "The sync sink must refuse both" in `Agents/stages/2588/SIZING.md` section 2. A missing size still stops the run.
- Rejected: "Stop the sync".
