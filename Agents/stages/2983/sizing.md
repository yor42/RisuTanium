# Sizing of #2983, 2026-12-26 (base d62b8090d)

**Tier 2:** the change decides which Undo entries and copies are kept or deleted (persisted GC lifecycle). The saved format does not change.

## Mechanism
- `runAction` in `folderUndo.ts` appends one entry per restored file with `undoOf` and, for a file that exists, a copy of the content it replaces. `capsLink` runs after the append and again after the entry is settled.
- `selectCaps` in `folderUndoPlan.ts` counts every done entry except marks and removes the oldest unprotected ones. The scope of a running Undo is protected (`pin`), so the changes of other replies go.
- `selectWorkspaceCaps` does the same per workspace on the Node server. `folderJournalAtBoot` applies the limits at launch.

## Measured on the base (default limits, real engine, write fake)
Reproducer: `src/ts/process/mcp/folder/tests/folderUndoRoom.test.ts`, 4 of 4 tests fail on the base.

| Case | Lost today |
|---|---|
| 20-file reply undone, three older 10-file replies | two of the older replies, whole |
| 5-file reply undone, nine older 5-file replies | the oldest reply, whole |
| 12 replies of one 4 MiB file, newest undone | the oldest reply (bytes limit) |
| two open panels, the 20-file one answered | the other panel's reply; its answer is `changes-gone` |

**How likely:** on every Undo once the history is full. The history fills at 50 changes or 50 MiB within 30 days over all workspaces.

## Decision
MC-16830 in `Agents/mc/undoroom.md`: an undone change and its Undo count as one change. Growth to about twice the limits is accepted. An Undo of an Undo counts as a normal change.

## Constraints
- 0.1.4 and 0.1.5 must read what this version writes, and the reverse. No format change; if one is needed, stop and ask.
- MC-16630: an open panel reserves nothing. New AI changes still push out the oldest.
- MC-8008 item 2: "Restore anyway" keeps a copy of the person's own content.
- An Undo entry must stay while a change it reverses stays (else the change reads as live again).
- `listFolderUndo` without `limit` lists as many as the limit keeps, "so every kept change can be undone from the list". A longer history touches this.
- Wiki: `docs/wiki/Hybrid-Folder-Tools.md`, section Undo, Limits.

## Size
`folderUndoPlan.ts` (selectors), a small part of `folderUndo.ts` (list limit, comments), tests, wiki. One stage.
