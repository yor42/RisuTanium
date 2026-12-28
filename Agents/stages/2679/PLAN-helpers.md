# Plan #2679, second half: helpers use the assistant's folders

Tier 1: opt-in feature, no new saved permission, setting or format. One `opus-reviewer` review, because the permission gate changes. Rulings: MC-17350 (read and change), MC-17351 (no new switch), MC-17240, MC-14243, MC-17060.

## Mechanism

- A helper is a child `ToolLoopState` (`utility/subRun.ts`). It gets a new scope kind, `helper`: the pure tools plus the folder tools, and only those the root itself advertises. So a schedule's missing `folder_delete` is missing for its helpers too. It takes the root's own `folder` or `grants` objects. `readOnly` keeps its meaning for tool-free loops.
- The gate lets a helper call the pure tools and `internal:folder`, nothing else. Every later check is the one the parent's call passes.
- What belongs to the reply is kept on the root: journal and log run id, "this reply" allowances, the change count, the changed-file ledger, the authority ceiling, the conversation, the wait hook. Already on the root: Stop, rounds, budget, dispatch gate, approver, unattended seam, auto-approve.
- A helper's folder steps go to the root's step hook, with their Undo.
- The parent is told which files a helper changed, also when the helper failed or ran out of rounds, so it does not repeat them.
- Texts: the helper's system text, the description of `delegate_task` when folders are held, and the strings `subTasksHelp`, `helpScheduledRuns`, `cardFilesNote`, `cardFilesNoteDesktop`.

## Facts

- Calls of one round run one after another in every provider loop, so helpers of one reply do not overlap. Two runs at once use the folder's existing write lock and journal.
- Helpers exist only without a workspace; that stays. No server, app-data, checklist, reminder or delegation tool for a helper.

## Required tests (R = fails before, G = compatibility guard)

1. R: a helper reads and writes in a granted folder; the entry is journaled under the root's run id and conversation.
2. R: the change count is shared, in both directions; a "this reply" answer given in a helper covers the parent and the other way round.
3. R: the ceiling and the changed-file ledger of the root judge a helper's call.
4. R: the folder steps reach the root's step hook with `undo`; pure steps do not.
5. G: without a folder, a helper has exactly the four pure tools and the old text; every other tool is refused, folder tools included.
6. R: a tool the root does not advertise (`folder_delete` in a schedule) is neither offered to a helper nor run.
7. R: access removed or Stop during a helper refuses its next call.
8. R: in an unattended run a change no permission covers takes the policy, is reported once and opens no dialog; with an approver it is put to it.
9. R: the parent's result names the changed files on success, failure and cap.

Mutants: drop `rootOf` at each of the moved places, drop the filter by the root's advertised set, widen the gate line, drop the step forwarding.
