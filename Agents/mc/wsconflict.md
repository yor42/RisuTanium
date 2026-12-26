Block MC-16540..16549. Raised in #2939 (a rule for workspaces both pages changed). Asked through AskUserQuestion on 2026-12-25, before the plan.

### MC-16540 — Workspace changes that do not touch the same thing merge without a question (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Merge silently", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when two tabs both changed the workspace list, changes to different workspaces, to different files of one workspace, and to files against settings merge with no message. Both tabs end with the same list. It replaces the stop MC-16345 left.
- Rejected: silent only for different workspaces; always asking.
- Related: `MC-16344`, `MC-16345`.

### MC-16541 — The same workspace file changed in both tabs is asked; keep both makes a "(Copy)" file (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Ask; both = second file", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: a file both tabs changed, or two files created under the same path, is a row in the existing conflict dialog (keep mine, keep theirs, keep both) that starts on keep both. After keep both the other tab's text stays under the name and this tab's text becomes a second file, "notes (Copy).md" for "notes.md".
- Extended on 2026-12-26 (maintainer answer via AskUserQuestion: "Ask after the reply", recommended; no free ID was left in the block): when a workspace question (file or settings row) is needed while a Hybrid reply runs in this tab, the question waits until the reply has ended, as conversation conflicts do. Until then the tab saves nothing. While no workspace question is needed, changes that do not overlap still merge at once; while one waits, the other tab's other changes wait with it. This narrows MC-16349 for workspace questions only: without a question, a change the other tab made is still taken while a reply here uses that workspace. Derived, not asked: the wait covers every reply on the page (Hybrid, Utility, scheduled, or one being prepared), as the same stop hits each of them. Reason: a tab with an open question counts as unable to save (#2235), which stopped the reply at its next tool step. Rejected: asking at once and letting the reply stop; leaving it to a follow-up ticket. Questions about a character, the settings or another conversation do not wait yet: the maintainer chose "Build later, file an issue" (AskUserQuestion, 2026-12-26), #3006.
- Rejected: always keeping both without a dialog.
- Related: `MC-2028`, `MC-2033`, `MC-2034`, `MC-16342`, `MC-16349`.

### MC-16542 — A workspace or file deleted in one tab and changed in the other stays (#2939)

Kind: product ruling

- Tag: decisions (part of the option chosen for MC-16541, which said so). Date: 2026-12-25. Sweep ref: none.
- Decided: the changed version stays and no question is asked, for a file and for a whole workspace, as for conversations.
- Rejected: a row with "keep the changed version" and "delete it".
- Related: `MC-15260`.

### MC-16543 — Workspace settings changed in both tabs are asked and taken whole from one tab (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Ask, one version whole", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: one row per workspace for its settings (name, skills, servers, blocked tools and paths, hooks, scripts). They are taken whole from one tab and never mixed. Keep both, preselected, uses this tab's settings and keeps the other tab's save as a restore point. A choice or merge never copies or creates an approval: a script or server runs only if that exact version is already approved.
- Rejected: merging parts and asking on overlap; stopping as today.
- Related: `MC-2033`.

### MC-16544 — A merge may take a workspace over its limits; only growth is refused after that (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Keep all, block growth", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: a merged result over 500 files, 25 MiB per workspace or 100 MiB in all is kept whole. New or larger files are refused until something is deleted, as the app already does for a workspace over a limit.
- Rejected: stopping the page, as conversations do under MC-16348.
- Related: `MC-16348`.

### MC-16545 — Keep both on a blocked file makes no copy but a restore point (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "No copy, restore point", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when a blocked path covers a file both tabs changed and would not cover its "(Copy)" name, keep both makes no copy. This tab's version keeps the name and the other tab's save is kept as a restore point. The row says that a restore point is temporary and that restoring it reverts everything saved after it.
- Rejected: only keep mine and keep theirs; a copy whose path is also blocked; a copy without protection.
- Extended the same day (maintainer answer via AskUserQuestion after Gate 1 round 1, 2026-12-25: "Ask, with a restore point", recommended): when a rename in one tab and a text change in the other would merge silently, but a blocked path covers the changed text where it is and would not cover it under the new name, the file is asked in this same row, with the restore point as keep both. Rejected: merging silently under the blocked name; merging silently and accepting that the assistant can read the text.
- Related: `MC-16541`, `MC-16543`.

### MC-16546 — The settings row lists the parts that differ (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "List the parts that differ", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the row for workspace settings names the parts that differ between the tabs, such as blocked paths or hooks.
- Rejected: the name with a fixed warning; the name only.
- Related: `MC-16543`.

### MC-16547 — A rename in one tab and a text change in the other merge without a question (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Merge silently", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the result is the new name with the new text. It narrows MC-16541, whose question is for changes that overlap.
- Exception: a text that a blocked path covers and would no longer cover under the new name is asked (`MC-16545`, extended).
- Rejected: asking as for the same file.
- Related: `MC-16540`, `MC-16541`.

### MC-16548 — Different files that want the same name are asked in one row (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Ask with the same row", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when a rename in one tab meets a name the other tab used, one row covers all files involved and lists their paths. One answer applies to all of them. Keep theirs gives the renamed file its old name back; keep both puts this tab's version in a "(Copy)" file, so a text can then exist twice.
- Rejected: keeping both without a question.
- Related: `MC-16541`.

### MC-16549 — Writing a file again with the same text is not a change (#2939)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "No, same text is no change", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: only a different text or name counts as a change of a file. Against such a rewrite the other tab's delete or edit applies without a question.
- Rejected: counting it always; counting it only against a delete.
- Related: `MC-16541`, `MC-16542`.
