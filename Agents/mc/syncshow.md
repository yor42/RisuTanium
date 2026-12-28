# #3097 rulings (ticket session syncshow, 2026-12-28)

Source: maintainer answers through AskUserQuestion in the syncshow session, before the plan. MC block 17520..17529. Quoted text is the option the maintainer picked.

### MC-17520 — #3097: the maintainer does the MEGA part of the phone test with their existing MEGA account, 2026-12-28

Kind: product ruling

- Question: the run with the real MEGA app on a Note 9 and on this PC needs the maintainer: install the app on the phone, sign in on both, link one new, empty test folder on each side both ways, and sign out and remove the app afterwards.
- First answer: "Yes, with a separate account (Recommended)": "I prepare everything first and then give you a short step list. The row is shown to users only after this run has passed."
- Ruling, changed by the maintainer in chat soon after: "my mega account is currently empty since a year back. only data it holds is synthetic data from PC sync run. so I'd like to use that." The rest of the first answer stands: the step list comes when all is ready, and the row is shown only after the run has passed.
- Derived, not ruled: the run uses a new, empty folder and leaves the data of the PC run alone; screenshots leave out the account page, and no record names the account.
- Shown with the question: it is not known whether a free MEGA account can sync a phone folder both ways.
- Rejected: "Another sync app instead"; "Not now".
- Related: MC-17282.

### MC-17521 — #3097: the sync folder's texts say "this device" on PCs and phones, 2026-12-28

Kind: product ruling

- Question: about 120 texts of the sync folder say "this PC" or "your PCs", which is wrong when one of the devices is a phone.
- Ruling: "\"This device\" everywhere (Recommended)": "One set of texts for PCs and phones: \"this device\", \"your devices\", \"the other device\". Desktop users see the new words too. Fewer texts to translate and keep correct. Things that only a PC does keep saying \"PC\"."
- Rejected: "\"This phone\" on phones, \"this PC\" on PCs".

### MC-17522 — #3097: the one warning before a phone chooses a sync folder, 2026-12-28

Kind: product ruling

- Ruling: "Yes, this text (Recommended)": "Names what can really happen, in three short points. Shown once before the folder is chosen, and again after \"Forget this folder\"."
- The text: "Use a sync app that keeps a real folder on this device and syncs it both ways." / "Let it finish before you choose the folder, and before and after each Sync. Choosing too early can stop sync on all devices. Syncing too early can make you choose whose data to keep, and the rest is lost." / "This device never removes old sync data. A PC does. Without one, the folder keeps growing."
- Rejected: "This text, plus a line after each upload"; "Shorter: only the first point".
- Related: MC-17060, MC-17280.

### MC-17523 — #3097: on phones the form for a new sync folder says to cancel if another device already syncs, 2026-12-28

Kind: product ruling

- Question: a folder that the sync app has not filled yet looks new. Setting it up stops sync on all devices until a new, empty folder is set up; no data on a device is lost.
- Ruling: "Yes, on phones (Recommended)": "One line on the form for a new folder: \"Already syncing on another device? Cancel and let your sync app finish first.\" PC screens stay as they are."
- Rejected: "Yes, on phones and PCs"; "No, the first warning is enough".

### MC-17524 — #3097: the progress card on a phone says what to avoid, 2026-12-28

Kind: product ruling

- Ruling: "Say what to avoid (Recommended)": "\"Don't lock the screen or switch to another app until this finishes. Other pages of this app are fine.\" Fits the button on the same card."
- Shown with the question: the app keeps the screen on by itself during a Sync.
- Settles the wording that MC-17365 left to #3097.
- Rejected: "Same words as the restore".

### MC-17525 — #3097: the warning on phones says "Tested with MEGA." if the test run passes, 2026-12-28

Kind: product ruling

- Ruling: "\"Tested with MEGA.\" (Recommended)": "Says only what we know. If the run shows that a paid plan is needed, the text says that too."
- Rejected: "Name several apps"; "Name none".
- Amends MC-16937 ("None, "your sync app""), for this one text on phones only. The question did not mention that ruling; its reason, no update when apps change, was shown as the reason for "Name none". Every other text still names no sync app.
- Related: MC-17282, MC-17520.
- Outcome, 2026-12-29: the run passed with a free account, so the sentence stays "Tested with MEGA." without a word about a plan.
