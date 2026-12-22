# MC entries from folderB (#2673, access-manager stage B: assistant folder access section and chat lines)

Block MC-15180..MC-15189 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15180 — The add form pre-checks Discover and Read, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2673, #2636, MC-14947.
- Asked: which rights are pre-checked when a folder is added to an assistant. Offered "Discover + Read (Recommended)", "Read only", "Not in this ticket, build later". Answer: **Discover + Read.** Read alone cannot list or search, so an assistant could not find files by default. A write right still forces Read (D-07). A re-pick starts from the row's current rights.

### MC-15181 — Duplicate folder names are refused ignoring case, across all of the assistant's rows, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2673, MC-14947, MC-15010.
- Asked: how strict the duplicate-name check is at add. Offered "Ignore case, all rows (Recommended)", "Exact match only", "Not in this ticket, build later". Answer: **ignore case, all rows.** "Notes" and "notes" are the same name for one assistant. An unedited label equal to another row's name counts too. The row being replaced is excluded.

### MC-15182 — "Choose again" that returns another folder becomes an add form, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2673, MC-12540, MC-14947.
- Asked: what happens when a row's "Choose again" picks a different folder. Offered "Becomes an add form (Recommended)", "Refuse", "Not in this ticket, build later". Answer: **becomes an add form** for the new folder; the old row stays untouched. Only the same folder is a re-pick that keeps the name.

### MC-15183 — The bind confirm shows the folder line when folder access is unknown, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2673, MC-14946.
- Asked: what the bind confirm does when the app cannot tell whether the assistant holds folder access (list failed or not loaded yet). Offered "Show the folder line (Recommended)", "Leave it out", "Not in this ticket, build later". Answer: **show the line.** The line is consent information, so an extra line is harmless and a missing one hides a consequence. Off desktop the line is never shown.
