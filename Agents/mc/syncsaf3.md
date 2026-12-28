# #3107 rulings (ticket session syncsaf3, 2026-12-28)

Source: maintainer answers through AskUserQuestion in the syncsaf3 session, before Gate 1. MC block 17360..17369. Quoted text is the option the maintainer picked.

### MC-17360 — #3107: on a phone, a sync folder that overlaps an assistant's folder is refused for now, 2026-12-28

Kind: scope cut

- Question: PCs allow a sync folder inside a folder given to an assistant, and the assistant's tools skip the sync part (MC-14393). Phones do not have that skip yet. What if the two overlap on a phone?
- Ruling: "Later, refuse for now (Recommended)": "This PR refuses the overlap in both directions and says how to solve it. You would keep the sync folder outside the assistant's folder. I file an issue to make phones work like PCs. Recommended only because it keeps this PR smaller."
- Deferred part: allow the overlap on phones as on PCs, with the tools skipping the sync part. Follow-up issue: #3110.
- Answers the question MC-14011 left open, for this ticket only.
- Rejected: "Include in this PR"; "Never".

### MC-17361 — #3107: the lost-access message says to choose the same folder again, or to forget it first, 2026-12-28

Kind: product ruling

- Question: a phone lost access to its sync folder and the person then chooses a different folder. The app accepts it, asks for a password and only then says that the old folder must be forgotten first.
- Ruling: "Explain it up front (Recommended)": "The lost-access message says: choose the same folder again; to use a different one, forget this folder first. Text only. Someone who picks a different folder anyway still gets the late refusal."
- Rejected: "Ask \"Use this folder instead?\""; "Leave it as planned".

### MC-17362 — #3107: a phone deletes the old key file at the next opening with the new password, 2026-12-28

Kind: product ruling

- Question: Android cannot guarantee that the new key file is stored before the old one is deleted. A power cut at that moment can leave a sync folder that no password opens.
- Ruling: "At the next sync (Recommended)": "The phone keeps the old key file until the folder is next opened with the new password, then deletes it. The app already has this step. Cost: the old password also works until then."
- Derived by the plan, not ruled: an opening within the first 2 minutes after the change does not delete the old key file yet, because the new file may still not be stored then. A later opening does.
- Amends the timing in MC-17320, for phones only. That a phone may delete the old key file still holds. PCs keep what they do.
- Rejected: "At once, with a warning"; "At once, no text".

### MC-17363 — #3107: phones never get "Save the list of deletes", 2026-12-28

Kind: product ruling

- Ruling: "Never on phones (Recommended)": "The button stays hidden on phones for good. PCs keep it."
- Reason: it needs the PC's save window, and phones never delete old packs (MC-17280), so their list would hardly contain anything.
- Rejected: "Later, in #3097"; "Include in this PR".

### MC-17364 — #3107: a phone refuses a whole memory card or USB drive as the sync folder, 2026-12-28

Kind: product ruling

- Question (from Gate 1): PCs allow a whole drive as the sync folder (MC-13050, which names no platform). On phones the app's folder access works only in a folder on a card or drive, and Android 11 and later refuse the top level of most cards in the folder picker.
- Ruling: "Never on phones (Recommended)": "The app refuses it with a short text: choose a folder on the phone, the card or the drive. You make a folder on the card and pick that."
- MC-13050 stays as it is for PCs.
- Rejected: "Later, own issue"; "Include in this PR".

### MC-17365 — #3107: the line "Keep the app open" during a Sync on a phone comes with #3097, 2026-12-28

Kind: scope cut

- Measured (device row N8, Note 9, 4 GB of made-up pictures): with the screen off and on battery the upload stood still for at least 11 of 12 minutes. It went on by itself after the screen came on, finished, and the next Sync said "Up to date.".
- Ruling: "Later, in #3097 (Recommended)": "I add it to #3097 with the measured numbers. That ticket writes the line together with the other phone texts, before any user sees the feature. It can also look at keeping the screen on during a Sync, as the app already does while restoring a backup."
- Deferred part and its issue: the text on the progress card, and the look at keeping the screen on, are in #3097.
- Rejected: "Now, in this PR"; "Never".
