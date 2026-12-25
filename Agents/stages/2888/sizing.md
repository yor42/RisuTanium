# Sizing packet: #2888 (orchestrator, 2026-12-25; base 66924a127)

Tier 2: the persisted Undo journal has to carry new knowledge. Changed contract: the device-local folder Undo journal (`consent/folder-undo/`).

## Trigger
`replyScope` (folderUndoPlan.ts) builds the reply from the entries that remain, so a trimmed reply reads "Restored X of X files".

## Premises read from source (recheck the load-bearing ones)
- `decodeIndex` is strict: `v` 1 or 2 only, exactly two top-level keys, a fixed entry key list. `v` above 2 is `newer`, which disables the journal (no Undo) in 0.1.3 and 0.1.4. Any extra key at `v` 1 or 2 makes the whole index `unreadable` there. So a new field or `v: 3` costs an older build, an old tab or a rolled-back server its Undo.
- An entry id is `<ms base36>-<16 hex>`; the decoder accepts any non-empty string, `idTime` reads only the part before the first `-`. Copy key = `p-<id>`. Ids are referenced by `undoOf` and by steps' `undo.id`, so they can't be rewritten.
- Removals: caps (`capsLink`, boot), age trim (boot only), `removeLink` (the write did not land), `resolveHeld` 'pre' (did not land), `removeOwnedEntries` (a whole workspace, subject or all grants). Only caps and trim take landed changes from a reply that keeps others. Operator limits (#2879) feed the same selectors.
- Several pages and the schedule runner write one journal on Node (conditional index writes with retry). An old tab or a runner on an old build can also trim (MC-16153, MC-16206).
- `precheckAt` runs the undo at once when every step is `ok`; the panel (`choose`) exists only for conflicts. A ticket pins the scope until execute or cancel.
- Surfaces: ToolStepList (workspace and grant replies), ScheduledRunUndoRow, ManagerAssistantWorkspaceUndo, all through `createFolderUndoController` and FolderUndoPanel.

## Mechanism candidates
A. Order number in the entry id (recommended). Each reply write's id gets a third part: how many landed (done) changes of the same owner, root and run came before it, computed inside the append link from the index just read, plus this page's memory of the run for the case where every earlier entry is already gone. The reply is known incomplete when its lowest remaining number is above 0. For: index stays v1/v2 and shipped builds keep it intact; atomic with the entry; it also detects a removal made by an old tab or old runner; no separate write. Old ids carry no number, so the app says nothing. Pending entries are not counted, so a write that never landed can't cause a false notice.
B. A sidecar key naming removed ids. Old builds ignore it, but it is a second write to order against the index, and an old tab's removals stay unknown.
C. `v: 3` or a new field. Disables Undo in shipped builds that meet the file.

## Settled product behaviour
MC-16310 (ask first, only when known, and repeat in the result) and MC-16311 (exact English notice), in `Agents/mc/undonote.md`. Journals written before this change: silence. Limits, eviction order and per-step Undo are out of scope.

## Questions the plan must answer
1. A mid-reply gap (oldest entries kept because pinned or reversed, a later one removed), and a reply whose older changes were undone one by one and then trimmed: is the notice true in each?
2. The confirm panel together with a conflict panel: one panel, not two in a row.
3. The refused, stopped, "Nothing was restored" and skipped-files results: where does the notice stand?
4. The reply was partly undone, then undone again; a run continued over an app update (some ids without a number).
5. Who else reads entry ids or copy keys (server key routes, backup, restore, runner write guard).
