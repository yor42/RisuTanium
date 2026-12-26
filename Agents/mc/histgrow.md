Block MC-16730..16739. Raised in #2990 (Studio History: restore lines and reverts multiply the saved ops). Asked through AskUserQuestion.

### MC-16730 — Asset steps are fixed together with the object lists (#2990)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Include in this PR", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the #2990 PR makes a revert save only its net change for asset rows, folders, text chains and portraits too, not only for the object lists. Reverts alone grow the asset chains the same way (5 changes became over 100,000 after 16 reverts, measured).
- Rejected: only the object lists in this PR with a follow-up issue for assets; accepting the asset growth as a limit.
- Related: `MC-350`.

### MC-16731 — A revert that changes nothing leaves a re-typed option in Deleted items (#2990)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Accept and document it", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: an onboarding answer option is removed, the same one is typed again, and a revert past both changes nothing else. The revert does nothing (MC-1328), so the removed option stays listed in Deleted items as before the click, and Restore on it adds a second copy. Undo is there. The PR names it as a known limit.
- Rejected: hiding a removed option while its question holds an equal one, in this PR or in a follow-up issue.
- Related: `MC-1328`, `MC-16600` (the same answer for restore lines), `MC-16335`.

### MC-16732 — Undo stops at a revert when nothing of its net change can apply (#2990)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Undo stops with the message", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: a revert past a description edit and two lorebook edits that cancel out saves only the description change. When the description is then changed outside Studio, nothing of the step can apply, so Undo stops there with the existing message, and older steps cannot be undone until the description matches again. Before, the two cancelled edits applied, so Undo reported success, undid nothing and moved on. The PR names the change.
- Rejected: an extra rule or marker that keeps Undo moving on; a follow-up issue for a way past any step that cannot be undone.
- Related: `MC-1211`, `MC-1365`, `MC-350`.

### MC-16733 — After a change outside Studio, only the net change of a saved revert counts (#2990)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Only the net change counts", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: Undo, Redo and revert look only at what a saved revert or restore step really changed. Edits that cancelled each other out no longer block or carry a step. After a change made outside Studio the answer may therefore differ from earlier builds: Undo can stop where it moved on (MC-16732), and a revert past an earlier revert can go through, keeping the outside change, where it was refused. Every row, field and file that is really changed is still checked, and an outside change is never overwritten unnoticed. The PR names the differences.
- Rejected: saving extra data about the cancelled edits to keep today's answers, with the simpler rule as a follow-up; treating every difference after an outside change as a defect.
- Related: `MC-16732`, `MC-1211`, `MC-1365`, `MC-350`.
