# #3110 rulings (ticket session syncover, 2026-12-29)

Source: maintainer answers through AskUserQuestion in the syncover session, before Gate 1. MC block 17590..17599. Quoted text is the option the maintainer picked.

### MC-17590 — #3110: the overlap warning at the sync folder pick is corrected on PCs and phones, 2026-12-29

Kind: product ruling

- Question: the warning says "The app also uses this folder for a workspace. Tools there can read and change the sync files." The second sentence is untrue since MC-14393. PCs and phones share the text.
- Ruling: "Correct it everywhere (Recommended)": "PC users see the new text too; only the words change there. It also tells you when a workspace stops working. All 8 languages are updated."
- The text shown with it: "This folder overlaps a folder that a workspace or an assistant uses." / "The app's folder tools can't use anything in the sync folder. If a workspace's or assistant's folder is the sync folder or is inside it, the tools stop working there."
- Rejected: "Only on phones"; "Keep the old text".
- Related: MC-14393, MC-17521.

### MC-17591 — #3110: Cancel on the warning after a sync folder pick undoes the choice, on PCs and phones, 2026-12-29

Kind: product ruling

- Question: the folder is already saved when the warning appears, so after Cancel it is still the sync folder and the app's folder tools are blocked in it.
- Ruling: "Include in this PR (Recommended)": "If you had no sync folder before, Cancel forgets the one you just chose, on PCs and phones. No files are touched. This is a small change to what PCs do. If you were replacing an existing sync folder, Cancel does not bring the old one back."
- Derived, not ruled: the same screen also shows the whole-drive and downloads warnings on PCs, and its Cancel does the same there. "Choose another" followed by a cancelled folder picker counts as Cancel.
- Rejected: "Phones only, in this PR"; "Not in this ticket, build later"; "Never / not wanted".

### MC-17592 — #3110: a folder turned down with "Choose another" is also forgotten when the next folder is refused, 2026-12-29

Kind: product ruling

- Question: no sync folder yet; folder A is chosen and turned down with "Choose another", and the next folder is refused. Today A stays the sync folder.
- Ruling: "Forget folder A (Recommended)": "Include in this PR, about 4 lines. Works like Cancel: the app forgets A and shows why the second folder was refused. No files are touched, and you can choose again. Same on PCs and phones."
- Rejected: "Keep folder A".
- Extends MC-17591.

### MC-17593 — #3110: a workspace whose folder is the sync folder says so, instead of "can't be found", 2026-12-29

Kind: product ruling

- Question: when a workspace's folder is the sync folder or lies inside it, the workspace page says "The folder can't be found. Choose it again.", on phones (seen on a Note 9) and, from the code, on PCs. The folder is there; only the tools are kept out of it.
- Ruling: "Fix it in this PR (Recommended)": the page shows the existing sentence "This folder overlaps the app's sync folder, so it can't be used. Choose a different folder." on PCs and phones.
- Rejected: "Not in this ticket, build later"; "Leave it as it is".
