STATUS: COMPLETE - 0 items to ask

# Grilling #2983 (MC-778), base d62b8090d plus the uncommitted sizing, plan-r1 and reproducer

## Summary
No product or error-behaviour choice is left that the maintainer needs to answer. MC-16830 settles the main points. Every place where the plan goes past what the maintainer was told is rare and loses no file, so each gets at most a line in the PR text (REVIEW-RULE points 2 and 3). This is not a gate verdict. No test was run, no tracked file was changed, and no pnpm was called. The plan's measurements and its "victims are a prefix of today's" argument were not re-checked. That is Gate 1 work.

## Items to ask
Count: 0 raw, 0 listed, COMPLETE.

## Settled by the records
| Point | Record |
|---|---|
| An undone change and its Undo count as one. About 100 entries and 100 MiB is accepted, also on a Node server with an operator limit. | MC-16830 |
| Undoing an Undo costs one like any change. In the plan, pressing Undo and redo back and forth therefore costs one old change per redo. | MC-16830 |
| New AI changes still push out the oldest. | MC-16830, MC-16630 |
| Undone changes do not leave ahead of others. "Undone changes go first" was offered and not chosen. | MC-16830 |
| An open panel reserves nothing. A late answer restores nothing and says so. | MC-16630, MC-16631 |
| The person's own content is saved before "Restore anyway". The plan keeps that copy at least as long as today. The record says nothing about how long, but keeping it shorter would lose saved content, so there is no choice to offer. | MC-8008 item 2 |
| An Undo stays an undoable entry. | MC-8009 item 4 |
| MC-8001's count and byte caps are amended. The 5 MiB per copy and 30 days stand. | MC-16830, MC-8001 |

## Plan against what MC-16830 told the maintainer
| # | Difference | What the person sees | Reach | Needs |
|---|---|---|---|---|
| 1 | Above: up to 150 entries, not 100, when the history is undone moves (up to 3 x N on a server with a raised limit). Undoing a move writes two records (plan, "Why the bound holds"). | A longer list. Copies stay within 2 x B. Nothing is lost. | Rare: needs most of the 50 changes to be moves, all undone. | PR line (the plan already has it under Open items). |
| 2 | Below: an Undo can still push out the oldest entries when all copies would pass 2 x B (plan, "Exception"). | An old change of another reply loses its Undo. Never more than today. | Rare. Edits give an Undo copy about the size of the change's copy, so it takes something like undoing creates of very large files, over 50 MiB of them. | PR line (in the plan's known limitations). |
| 3 | A history full by bytes with undone large creates: when a create leaves, its Undo copy starts to count, so one AI change can remove several entries. | Several old changes lose Undo at once. Never more than today. | Rare. | PR line (already there). |
| 4 | An undone change that leaves frees no slot, because its Undo takes it over. One new AI change can remove the old "undone" row and also one other change's Undo. | An old undone row disappears and the next oldest change loses its Undo. | Occasional, on a full history. This is "count as one change" plus "oldest first", and "Undone changes go first" was not chosen. | Nothing. At most half a line in the PR text: the pair is as new as its Undo. |
| 5 | Undo a whole reply, redo it file by file, and later one AI change ends "Undo this reply" for several files at once. | Each file can still be undone from its redo entry. | Rare. | PR line (already there). |
| 6 | The lists lose their number limit, so they can show up to about 100 rows (150 with moves; about 1000 to 1500 on a server set to 500). The list in the workspace manager is inline, above Skills (WorkspaceManager.svelte, the `workspace-folder-recent` list). The assistant's Node list is inline too (ManagerAssistantWorkspaceUndo.svelte). The granted-folder list is behind a toggle (ManagerFolderUndo.svelte), and step buttons only use the list for lookup (ToolStepList.svelte). | More scrolling. A cut list would hide Undo buttons on kept changes. | Normal on a full history after Undos. It follows from "100 entries", which the maintainer was told. | Nothing to ask. One PR line that the lists show every kept change. |
| 7 | A build of 0.1.4 or 0.1.5, or an old Node page or runner, trims a longer history back to 50. | Old Undo entries are gone. No file changes. | Rare (stale page after a server update, or a desktop downgrade). | PR line (the plan has the Node case). |
| 8 | Outside edits that turn redos into marks can add entries without a slot. A Node page does not see another page's running Undo (unchanged). | Nothing visible, or as today. | Rare. | PR line (already there). |

## Other places checked
- `utility.workspaces`/manager `autoUndo` ("Each new file uses one of the 50 Undo slots shared by all folders..."): still true, since a new file still takes a slot. Nothing.
- `nodeWorkspaceHelp`, `folderRemoveConfirm`, `folderUndoChangesGone`, `folderUndoOlderGone`: still true as read. Nothing.
- docs/wiki/Hybrid-Folder-Tools.md, Undo, Limits: "at most 50 changes and 50 MiB" is false for the new behaviour, and the plan fixes it. Writer's note, not a question: rewrite that sentence instead of appending to it, so "at most 50" and "can show more than 50" do not stand side by side.
- server/node/readme.md, "Undo history": the plan's added sentence covers the operator. The environment-variable line for `RISU_WORKSPACE_UNDO_MAX_*` states defaults and ranges, which do not change. Nothing.
- Age limit: a change can leave by age while its younger Undo stays. Unchanged from today. Nothing.

## Sources read
sizing.md, plan-r1.md, Agents/mc/undoroom.md, Agents/mc/folderfix.md, MC-8001, MC-8008, MC-8009, REVIEW-RULE.md, folderUndoPlan.ts (classification to `olderGoneRuns`), folderUndo.ts (limits, caps link, lists, boot), the four screens (the two Manager ones whole, the other two in the undo parts), nodeWorkspaceUndoList.ts, the wiki and readme Undo parts, the named en.ts strings.
