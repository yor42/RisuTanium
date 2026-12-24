# Addendum to PLAN.md after Gate 1 r1 [EDITORIAL] (reports/g1-r1.md)

Accepted corrections; where they differ from PLAN.md, this file wins.
- E-1: I2 reads "given that an undo entry or mark and the steps it reverses share a `ws`, which every Node writer guarantees, an index `selectCaps` leaves alone is left alone by `selectWorkspaceCaps`". Any code comment, test title or PR text built on I2 carries that premise. P4 generates only such indexes.
- E-2: release note ends "Reload open tabs after updating, and restart the schedule runner if you run it separately; a page still on the old version can trim Undo history to the old shared limit." Rolling the server back does the same (known limitation).
- I-1 adopted, new test T7 (guard, `folderUndoShared.test.ts`): on the Node store an entry pinned by an open Undo choice survives the caps link while it is the oldest of its own full workspace. Bind `ws1` in the way the file's other tests do, write `a.md`, change the file so `precheckFolderUndo` answers `choose`, plant 49 done entries of the same ws after it, write once more. The pinned entry and its copy stay and the next oldest goes. Cancel the ticket at the end.
- New mutant M11: `capsOf` passes `new Set()` in the shared branch only. Must fail T7.
- D1 is dropped (I-2: measured 2.0 ms for 5,001 entries).
