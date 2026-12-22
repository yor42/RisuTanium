# MC entries: store2merge (#2571)

Block MC-14665..MC-14674 (lane A). Lane A folds this file into Maintainer-Context. Block fully used.

### MC-14665 — Conversation fast-forward merge takes a peer's change only where this page did not change the same conversation, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), at sizing of #2571 (`Agents/stages/2571/SIZING.md`). The store2 fast-forward takes a peer's change to a saved Utility conversation (added, removed, turns appended, record changed) when this page has not changed that conversation relative to the acknowledged encoding, instead of parking (MC-14635, D0 follow-up 18). No storage format change.

### MC-14666 — A conversation both sides changed still parks; the keep-mine/theirs/copy row is not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Park as today; ask-row later (Recommended)", "Add the conflict row in this ticket" and "Never ask; park always"; the maintainer chose the first. Deferred part: a conflict row (keep mine, keep theirs, keep both as a copy) for a conversation both pages changed. Follow-up issue: to be filed by lane A at fold.

### MC-14667 — Delete versus edit of one conversation still parks; handling is not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). A deletion by one page merges only when the other page did not change that conversation; delete-versus-edit parks as today. Deferred part: a rule for delete-versus-edit. Follow-up issue: to be filed by lane A at fold.

### MC-14668 — A conversation this page holds as an unreadable placeholder, changed or removed by the peer, parks; the merged list keeps base order with peer-added conversations appended, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended options). Data a build cannot read is kept and never overwritten (MC-350), so such a conversation parks the fast-forward as today. After a merge the list keeps base order, peer-added conversations are appended at the end and conversations only this page added keep their place.

### MC-14669 — After a take, the open conversation view reloads silently, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). When the fast-forward takes a peer's change to a conversation, the open view of that conversation reloads from the merged saved copy through the existing reload used for scheduled-run delivery, unless a reply is running or being prepared (then it stays until reopened). No new strings.

### MC-14670 — Peer pages with an unreadable or duplicate conversation still park every conversation change; better handling is not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Safe direction, same behaviour as today. Deferred part: merging around an unreadable or duplicate-id conversation. Follow-up issue: to be filed by lane A at fold.

### MC-14671 — A conversation with a live run or a preparing view parks the merge for that conversation, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 1 r1 of #2571 (F3, `Agents/stages/2571/g1-r1.md`, `adv-r1.md`). A conversation that has a reply running or being prepared on this page counts as changed on this page, so a peer change to it parks as today until the page is idle (the rule the schedule import already uses). Offered "Park while busy (Recommended)", "Wait, then merge" and "Take anyway". Waiting for the reply to end instead of parking is not in this ticket, build later.

### MC-14672 — A taken peer deletion clears the open view like a local delete and blocks re-saving that id, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 1 r1 (F1/F2). When the fast-forward takes a peer's deletion of a conversation that is open on this page, the view closes as for a local delete and the id is tombstoned so a later send cannot re-create it; a peer-added id this page has tombstoned parks. No new strings.

### MC-14673 — Two pages importing the same scheduled reply on one revision still park the page that commits second; a turn-id convergence rule is not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after the Gate 1 challenge (F4). The merge ends the parks of non-racing imports only (D0 L-l is narrowed, not ended); S4b proceeds with the residual disclosed. Deferred part: a turn-id-based rule so racing identical imports converge. Follow-up issue: to be filed by lane A at fold.

### MC-14674 — The merged conversation list follows the peer's order; a conversation only this page added keeps its place after its predecessor, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 1 r3 of #2571 (F1, `Agents/stages/2571/g1-r3.md`). It amends the order wording of MC-14668 (base order, peer-added appended): with that rule two idle pages that each add a conversation within one save window keep committing mirror orders forever. The merged list takes the peer's order for every conversation the peer holds, and each conversation only this page added stays after its predecessor in this page's list, so a fast-forward over a peer-only change ends with no commit. Offered "Follow the peer's order (Recommended)", "Keep MC-14668 literally; park on concurrent adds" and "Keep MC-14668 literally anyway". Order is invisible to people (history sorts by update time).

### MC-14672 addendum — A confirmed single delete deletes the conversation as it is when the person answers; delete-all and delete-oldest delete only what was confirmed, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after the Gate 1 escalation (`Agents/stages/2571/adv2.md`, B2/MQ1). When a peer change to conversation X is merged while this page's "Delete X?" confirm is open and the person says Yes, X is deleted as it is now. Delete-all and delete-oldest re-read the list after their confirm, so they must not delete a conversation merged in during the dialog. The block MC-14665..14674 is full: lane A assigns an ID at fold (this entry is numbered by the main entry it amends).
