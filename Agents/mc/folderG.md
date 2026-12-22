# MC entries from folderG (#2674, assistant folders stage G: Undo of grant writes)

Block MC-15250..MC-15259 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15250 — A reply that changed several granted folders gets one Undo button per folder, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2674, #2636, MC-13511, MC-12541.
- Asked: how "Undo this reply" is offered in the step list when one reply changed files in two or more of the assistant's granted folders (the undo engine undoes one folder per run). Offered "One button per folder (Recommended)", "Only for one-folder replies", "Not in this ticket, build later", "Never / not wanted". Answer: **one button per folder.** The button reads "Undo this reply" when the reply changed one folder, and "Undo this reply in {folder name}" for each folder when it changed more.

### MC-15251 — A grant Undo refused for lost access gets its own line, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2674, MC-12541.
- Asked: whether a grant Undo refused because the assistant no longer has access to the folder keeps the generic workspace refusal line or gets its own, in this PR. Offered "Include in this PR (Recommended)", "Not in this ticket, build later", "Never / not wanted". Answer: **include in this PR**: "This assistant no longer has access to this folder. Add it again to undo its changes." (final wording follows docs/workflow/ui-copy.md).

### MC-15252 — Three Gate 2 advisories are fixed in the stage G PR, 2026-12-22

Kind: scope cut

- Tag: maintainer answer (AskUserQuestion, multi-select). Related: #2674, MC-13512.
- Asked: which non-blocking Gate 2 advisories of stage G are fixed in this PR. Answer: **all three offered**: (1) a grant Undo whose open failed for I/O or the run limit shows the matching existing line instead of the lost-access line; (3) the step list stops repeating a native grants-list call per step on each relist; (4) the manager row relists after an Undo made in the step list. Deferred: none of those. The fail-safe race between the last re-check and the pre-check (advisory 2) is recorded as a known limit, and the `utility-task` wording note goes to #2679.
