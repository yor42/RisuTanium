### MC-15260 — Delete versus edit of one conversation: the edit wins, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), at sizing of the store2c batch (#2700). When one page deleted a saved Utility conversation and the other page changed it relative to the acknowledged encoding, the store2 fast-forward keeps the changed conversation on both pages and the deletion is undone, instead of parking (replaces the park MC-14667 left). No data is lost and no new strings. Offered "Include: edit wins (Recommended)", "Include: delete wins", "Not in this ticket, build later" and "Never / not wanted".

### MC-15261 — The merge goes around a peer's unreadable or duplicate-id conversation, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), at sizing of the store2c batch (#2701). When a page holds an unreadable or duplicate-id conversation, the other conversations merge as usual; the unreadable or duplicate one is kept byte for byte (MC-350, MC-14668) and only a change that touches it parks. Replaces the park-everything behaviour MC-14670 left. Offered "Include: merge around (Recommended)", "Not in this ticket, build later" and "Never / not wanted".

### MC-15262 — The both-changed conflict row is built after S4b, in its own ticket, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), at sizing of the store2c batch. The keep-mine/keep-theirs/keep-both-as-a-copy row (MC-14666) is new UI with strings in all 8 locales and is unreachable from the Node UI until S4b (#2455), so it is not in this batch. Deferred part: the conflict row, follow-up #2699, after #2455 merges so it can be live-checked. A conversation both pages changed still parks until then. Offered "Not in this ticket, build later, after S4b (Recommended)", "Include in this PR" and "Never / not wanted".

### MC-15263 — A peer's edited copy of a conversation this page deleted lifts this page's tombstone and is taken, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after the store2c plan r1 (OQ2). For MC-15260 (edit wins) the deleting page takes the peer's changed copy back and lifts its tombstone; a peer add of an id this page tombstoned is taken instead of parked, which replaces that clause of MC-14672. A conversation busy here still waits (MC-15122). Offered "Lift tombstone, take it (Recommended)", "Edit wins one way only", "Not in this ticket, build later" and "Never / not wanted".

### MC-15264 — A plugin write may carry a character with a refused chats shape only when the page already holds that id with a refused shape, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after the store2c plan r1 (OQ1, #2709 N4). Narrows MC-15123: a plugin write of a character whose `chats` or messages have a shape the store2 codec refuses is accepted when this page already holds that character id with a refused shape; the save keeps skipping it, reports it and keeps its last saved copy. Any other refused shape is still refused. Offered "Accept if already broken (Recommended)", "Only the identical object", "Not in this ticket, build later" and "Never / not wanted".

### MC-15265 — A late usage estimate of a run aborted by a delete may count in the copy a peer's edit restored, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 2 r2 of store2c (F2, `Agents/stages/2665/store2c/g2-r2.md`). When this page deleted a conversation mid-reply and a peer's edit restores it (MC-15260, MC-15263), the restore waits until the aborted run has ended, so its settled turn is never written. A token-usage estimate of that run that resolves after the restore is written to the restored copy's usage: those tokens were really spent, and no turn content is affected. The delete's guarantee covers turns, not that estimate. Offered "Let it count (Recommended)", "Block it in this PR" and "Let it count; block later".

### MC-15266 — MC-15265 covers every late usage write and the last-prompt record of a run aborted by a delete, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 2 r3 of store2c (E-r3-1). Widens MC-15265: besides the usage estimate, a sub-task's reported usage and, when the person reopened the conversation in that window, the stored last prompt of the aborted run may land in the copy a peer's edit restored. Settled turns never do. Offered "Yes, cover both (Recommended)", "Usage yes, last prompt no" and "Usage yes; prompt later".
