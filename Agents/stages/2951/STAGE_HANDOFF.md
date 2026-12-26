# Stage handoff: batch #2951 + #2938, PR #3019, 2026-12-26

- **State:** finished. PR #3019 closes both issues. There is no next stage.
- **Commits:** 3cb037e53 (Node server), 8ef0f0533 (app, texts, wiki), fa725fc26 (records). Gate 2 read 5f6c5fe78, which includes main at b10ed3a50. After that only these records and merges of main were added.
- **Reviews:** Gate 1 in four rounds (`gate1-r1.md` to `gate1-r4.md`), Gate 2 in one (`gate2-r1.md`, `[EDITORIAL]`: this file was out of date).

## Decisions
MC-16630 to MC-16639 in `Agents/mc/folderfix.md`.
- An open Undo panel reserves nothing. A late answer that lacks a change or a copy restores nothing and says so.
- "Undo this reply" restores a file fully or leaves it alone, together with files tied to it by a move or by another spelling of the name.
- The panel's buttons, title and sentence come from one field, `offer`: `restore-or-skip`, `skip`, `rest` or `close`.
- The Node server answers `not-exact` for a name in another letter case. It lists a folder only when another spelling answers too, or when the name has no ASCII letter.

The accepted plans are `plan-r2.md` (stages 1 to 3), `plan-r5-part.md` (per-file rule and new panel) and `plan-server-part.md`. `addendum.md` wins over all three. `plan-r1.md` and `plan-r4-part.md` are earlier versions that the gate reports refer to.

## Changed files
- App: `folderUndoPlan.ts`, `folderUndo.ts`, `folderUndoUi.ts`, `folderShare.ts`, `folderclient.ts`, `toolLoop.ts` (one text), `folderUndoRun.svelte.ts`, `FolderUndoPanel.svelte`, `src/lang/*.ts`
- Server: `server/node/workspaceFs.cjs`
- Wiki: `docs/wiki/Hybrid-Folder-Tools.md`, section Undo
- Tests: beside those files; new are `folderUndoLinuxDisk.test.ts` and `linuxDiskFs.ts`

## Test results
- CI on 5f6c5fe78: type check, build, all six unit test shards and the server smoke test passed.
- On the code before this PR, 67 of the 282 tests in five changed test files fail (Gate 2).

## Left open
- #2983: Undo's own entries can push other changes out of a full history (scope cut MC-16633).
- Not run yet: a real Linux Node server on a disk that ignores letter case (for example WSL with a folder on `C:`: rename `readme.md` to `README.md` by delete and create, then "Undo this reply"), and the changed-files panel on a phone with a synthetic folder.
- Known limitations are listed in the PR text.
