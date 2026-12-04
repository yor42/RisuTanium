# #1253 Iris lorebook folder edits: stage handoff

Follow-up to Iris I3 (#1245, PR #1258), parent #1208. Branch `claude/1253-lore-folders`, base origin/main `215978d8f`. Decisions: MC-7240..7242 in `Agents/mc/1253-lore-folders.md`; MC-7060..7069 still apply.

## What shipped

- **Operations (MC-7241).** The lorebook propose tool takes a new `addFolder` op (top level or nested, with an optional model-chosen `ref`), a folder rename (a `change` of a folder's name), a `folder` destination on `add` and `move` (an existing folder by index, a folder created earlier on the card by `ref`, or the top level), whole-folder moves with their subtree (never into themselves or into a folder created inside them), and a folder `delete` allowed only when the folder is empty after the card's earlier rows (MC-7240; checked in both `planLore` and the builder). Every row is still one `objEdit`, one Studio History step, inside `runIrisTransaction` with the closing verify.
- **Format.** An Iris folder row is the Studio `loreAddFolder` literal with the drawn key, plus `comment` and, when nested, `folder` appended last. Membership lives only in the child's `folder` field; subtrees stay contiguous. No storage-format change, no migration (MC-350).
- **Identity.** Existing folders are found by their unique folder key; a folder key that two rows share is refused. Apply draws the new folder keys once and hands the same keys to the dry run and to the writes. Folder keys never reach the model: not in the read tool, labels, card or refusal texts.
- **Read tool.** `iris-read-lorebook-entries` shows a folder's member count and contents and each row's parent by name and index, never a key.
- **Card (MC-7242).** Create-folder, rename (Before/After), delete-folder (with its own note) rows; move rows show From and To, each as folder (or top level) then position. 12 new `language.iris` keys, `listPositionIn` removed; all 7 locales by the translator. Korean values are provisional for the maintainer.
- **Plan fix.** `applyDrafts` keeps a tag stack so each row of a moved block keeps its own tag.

## Known limitations

- Added entries and created folders land at the end of their container; move them in a later card.
- A row created earlier on the same card cannot be targeted; its containment is set when it is created.
- Folders that share a key cannot be a target, anchor or destination; handle them in Studio.
- A whole-folder move whose folder the user renamed after the read is not stale, because it is resolved by key.
- An id-less entry inside a folder an earlier row moved is refused with the target-lost message.
- `risu-list-character-lorebooks` (shared upstream-shaped tool) still returns folder keys; a key cannot be passed back in.
- MC-6968 / MC-7069 rollback effects unchanged.

## Device rows owed (Note 9 at 360 CSS px; synthetic data; not run; no Tab S9, no Fold 7)

- **F-1 card readability:** a 10-row folder card (create, nested create, rename, two cross-folder moves, a whole-folder move, an empty-folder delete, adds into a created folder). From/To lines readable and wrapped, Apply and Discard reachable without horizontal scrolling. Screenshot.
- **F-2 Apply and Undo round trip:** with Studio open on Lorebook, Apply that card; Studio shows the new tree (folders nested, entries inside); Studio > History has one step per row; Undo each and the exact old list returns. Repeat with Studio off.
- **F-3 plain persona:** with the plain persona, folder rows and notes show no "Iris".

## Next

- I5 (optional): modules.
