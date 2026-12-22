# MC entries from folderD (#2675, assistant folders stage D: file changes and deletes on folder grants)

Block MC-15350..MC-15359 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15350 — The phone folder note fix (#2722) ships in the stage D PR, 2026-12-22

Kind: scope cut

- Tag: maintainer answer (AskUserQuestion). Related: #2675, #2722, #2706, MC-058.
- Asked: whether #2722 (the "Folder on this phone" note, en.ts `folderPhoneNote`, still says assistants can only read the folder, although workspace chats create, change, move and delete files there since #2706) is folded into the stage D PR, which edits the same 8 locale files. Offered "Include in this PR (same area, small)", "Not in this ticket, build later". Answer: **include in this PR.** The note is reworded per docs/workflow/ui-copy.md, the translator updates the 7 locales, and the PR closes #2722. Deferred: nothing.
- Outcome: superseded before merge. PR #2743 fixed and closed #2722 first ("Assistants can read and change files in this folder.", all 8 locales); the stage D rebase kept main's wording, so this PR carries no `folderPhoneNote` change and does not close #2722.

### MC-15351 — Three Gate 2 advisories are fixed in the stage D PR, 2026-12-23

Kind: scope cut

- Tag: maintainer answer (AskUserQuestion, multi-select). Related: #2675, MC-14243, MC-14399, MC-058.
- Asked: which non-blocking Gate 2 advisories of stage D are fixed in this PR. Answer: **all three offered**: (1) a test row pinning that the manager's "Remove all" ends the grants' live "this reply" allowances; (2) a test row pinning that a grant delete "always" re-checks the switch epoch after the save and records a single approval when it moved; (3) the Japanese grant notes reword the "remove it" verb so it cannot read as "delete". Deferred: none.
