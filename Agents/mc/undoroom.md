# undoroom (#2983) decisions

Block MC-16830..16839, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16830 — An Undo takes no room in the Undo history: an undone change and its Undo count as one change, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2983. Offered "Undo takes no room (Recommended)", "Undone changes go first", "Warn before the Undo" and "Leave it as it is", the maintainer chose the first. The question stated the cost: the history can grow to about twice its limit (100 entries, about 100 MiB of copies), also on a Node server whose operator set the limit; undoing an Undo still counts as a normal change; new AI changes still push out the oldest. It amends MC-8001 for the count of changes and bytes, and it takes the place of the scope cut MC-16633. MC-16630 stays: an open panel reserves nothing.
