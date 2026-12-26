STATUS: 5 items need the maintainer (1 to 5, ranked); 1 factual error and 3 smaller inaccuracies in the plan

# Grill r1, #2939, PLAN-r1, base 275817092

## Summary
- OQ1 and OQ2 are both reachable. I agree with both recommendations, but OQ1's "no text is lost" is wrong: a restore point expires.
- Three outcomes the plan decides without a ruling: a rewrite with the same text counts as a change (item 2), the settings row does not say what differs (item 3), and a rename against an edit is asked and can leave "(Copy)" on a free name (item 4).
- Scope of checking: source reading only. No tests, no live run. Likelihoods are judgement, not measured.

## Findings: items for the maintainer

### 1. OQ1: a file a deny rule blocks, changed in both tabs
- Situation: a rule blocks exactly `keys.txt`. Both tabs changed it. A "keys (Copy).txt" would be readable by the assistant.
- Reachable: yes, rare. The user has no text editor for workspace files (`WorkspaceManager.svelte` only adds, imports and deletes), so it needs a re-import in both tabs, or one tab adding the rule while the other tab's content changes. Exact and `*.txt`-free patterns are the escaping ones (`patternCovers` in `workspacePolicy.ts`).
- Plan now: no copy. This tab's version keeps the name, the other tab's goes to a restore point.
- Fact the question must carry: a restore point is temporary. The list holds 20 entries (`RETAINED_MAX`, `commitKey.ts`); ordinary saves add one at most every 5 minutes (`ADMISSION_INTERVAL_MS`, `commit.ts`) and push the oldest out (`nextRetained`). Rows are shown as a date only (`rowLabel`, `storeRestore.ts`), and restoring one rolls back everything. Also, this is the reverse of MC-16541: here the name holds this tab's text, not the other tab's.
- Options. The plan's a, b, c are not complete:
  - a. No copy, restore point (recommended, agree). Say plainly that it lasts only until newer restore points replace it.
  - b. Copy and add it to the denied paths.
  - c. Copy without protection.
  - d. (missing) Offer only keep mine / keep theirs for this row, so nothing promises that both are kept.
- Already settled: no. MC-16541 says copy, and no ruling covers a blocked path. MC-16543 uses a restore point for settings only.

### 2. A file written again with the same text counts as changed
- Situation: (a) tab 1 deletes `spec.md`; tab 2 adds the same folder or zip again with "replace". `spec.md` comes back. (b) Tab 1 edits `spec.md`; tab 2 re-adds the old, unchanged copy. A conflict row appears although tab 2 changed no text, and keep both makes a "(Copy)" holding the old text. A whole deleted workspace also returns this way.
- Likelihood: low to moderate. Re-adding a folder is normal, and every write sets a new `mtime` even when the text is identical (`commitWorkspaceChange`; `importPickedFiles` writes unconditionally).
- Plan now: "changed" means any field differs, `mtime` included (step 1). Only the mine-against-theirs test ignores `mtime`.
- Options:
  - a. (recommended) Same path, same text and same unknown fields is not a change, against base as well as between tabs.
  - b. Keep the plan: writing a file again is intent, so it beats a delete and can be asked about.
  - c. Count it against a delete only, not against an edit.
- Already settled: no. MC-16541 and MC-16542 say "changed" without defining it.

### 3. The settings row does not say what differs, and keep mine / keep theirs can drop safety rules
- Situation: the dialog shows "Workspace W: settings" and three choices. One tab added a deny rule; the other renamed the workspace or turned on a memory switch. The user cannot tell which side holds what. Keep mine or keep theirs then drops the other side's deny rules, hooks, servers or scripts with no restore point.
- Likelihood: low (both tabs must change settings of the same workspace). Consequence: a lost block rule, unnoticed.
- Plan now: name only. The one note text describes keep both.
- Options:
  - a. Name only, as conversation rows show a title only.
  - b. (recommended) The row also lists which parts differ (name, skills, servers, blocked tools and paths, hooks, scripts, memory). Costs extra strings in 7 locales.
  - c. As a, plus one sentence in the note that keep mine / keep theirs drops the other tab's rules.
- Already settled: partly. MC-16543 settles one row, taken whole, keep both preselected. It does not say what the row shows.

### 4. One tab renamed a file, the other edited its text
- Situation: the assistant in tab 2 renames `draft.md` to `final.md`; tab 1 edits `draft.md`. The user gets a row. Keep both gives the other tab's state plus "final (Copy).md" (or "draft (Copy).md"), although one of the two names is free and the two changes do not overlap. When the other tab only renamed, keep both leaves the old text under the new name beside the edited copy.
- Likelihood: low. Only the assistant's `move_file` renames a file (`workspaceclient.ts`); the UI has no rename.
- Plan now: a row (P3).
- Options:
  - a. (recommended) Merge silently: the new name with the new text. Each side's one change is kept and nothing is duplicated.
  - b. Keep the row (the plan).
- Already settled: arguably. MC-16541 says a file both tabs changed is a row, which favours b. MC-16540 says changes that do not touch the same thing merge. The maintainer was not shown this case. If the Orchestrator reads MC-16541 as covering it, drop the question.

### 5. OQ2: a file renamed in one tab onto a name the other tab used
- Situation: the assistant renames `a.md` to `notes.md` in one tab; the other tab creates or imports `notes.md`.
- Reachable: yes, rare (needs `move_file`; with `overwrite` it also deletes the destination first).
- Plan now: one row for the group. Keep theirs also gives the renamed file its old name back.
- Options:
  - a. (recommended, agree) The same row.
  - b. No question, this tab's file gets "(Copy)".
- Completeness: enough as a question. Under a, the option text should tell the maintainer two consequences: keep both brings the old name `a.md` back next to "notes (Copy).md" with the same text, so one document appears twice; and one answer covers every file of the group, so keep mine can drop a second file or edit (plan R5).
- Already settled: no.

## Settled or no real choice (no question needed)
- A deleted file or workspace comes back, without a message, also on the tab where the delete was just confirmed as "final and cannot be undone" (`deleteWorkspaceConfirm`). A rename, a memory switch or a preset pick is enough to revive a whole workspace with all its files. MC-16542 and MC-16540.
- A workspace that returns has lost its script approvals and "always allow" tool grants, because the deleting page removes them from the shared store at once (`deleteWorkspaceNow`). MC-16543 (no approval is created).
- Each script holds one approved version; keeping the other version asks for approval again. MC-16543.
- Keep both on settings applies this tab's settings, so the other tab's deny rules do not apply. MC-16543; the note says so.
- Keep mine / keep theirs drop a version with no restore point, and closing the tab with the dialog open loses this page's version (R1, R2). Same as other rows (MC-2028, MC-16341).
- A running reply may overwrite the other tab's text after the merge (R3, R4). MC-16349 accepts it; its wording covers the take, and the plan extends it to the merge by analogy. A reply writing the row's file makes the dialog come back after Apply.
- Importing different folders in both tabs can give hundreds of rows, and keep both can double the files. MC-16541, MC-16544; "Same choice for all" exists (`PeerConflicts.svelte`).
- A deny rule does not follow a rename made at the same time (R6); the same happens in one tab. No new rule needed.
- A "(Copy)" of AGENTS.md or SKILL.md is not used as instructions (R8). Follows from MC-16541.
- Two new workspaces with the same default name are both kept. MC-16540.
- Older builds beside this one stop as today (P16). Desktop and Android have no take (`bootDispatch.ts` wires `fastForward` for `node` only), so folder bindings are not affected.

## Factual errors and inaccuracies in the plan
1. `PLAN-r1.md:313` (OQ1 a) "No text is lost": not true over time, see item 1. `:103-104` and `:114` rest on the same restore point; the note does not say it expires (that limit is the same for the existing settings rows).
2. `PLAN-r1.md:45` against `:46` and `:85`: "changed" counts `mtime`, the fingerprint does not. A row can exist where this tab's fingerprint equals base.
3. `PLAN-r1.md:123` (P3): the copy is "named after this page's name" but always gets "(Copy)" (`:100`), even when that name is free.
4. Unspecified, not wrong: `:80` does not say which tab's workspace name labels a row when the names differ (the settings row is exactly where they may).

Line citations spot-checked and correct: `ff/prepare.ts:198`, `:1217-1238`; `workspaceModel.svelte.ts:134`, `:229`, `:341`.

## Uncertain
- Whether an assistant tool call can reach a denied path by any route was not traced (item 1 assumes it cannot).
- Live dialog behaviour with many rows was not observed.
