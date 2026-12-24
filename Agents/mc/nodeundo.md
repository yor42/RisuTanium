# nodeundo (#2823) decisions

Block MC-16040..16049, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16040 — The changed-files notice points to "Recent folder changes"; closing it no longer ends Undo; amends MC-15721 and MC-15723, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2823. The list built in #2831 (MC-15860) shows every run the folder change log still holds, scheduled runs included, so the notice's line "Closing this ends Undo" was no longer true. Offered "Point to the list", "Remove the line" and "Not in this ticket, build later", the maintainer chose the first: the notice says the run can also be undone later in the assistant's settings, under Recent folder changes, and the dialog's line about runs it does not list points there too. Undo for a run lasts until the change log evicts it. The rest of MC-15723 (one notice, Review, the dialog) stands.

### MC-16041 — Scheduled runs in "Recent folder changes" carry a "Scheduled run" label and "Undo this run", 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2823. Offered "Label and 'Undo this run'", "Only change the button", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: a scheduled run, finished or failed, is labelled "Scheduled run", one-file rows included, and its group button reads "Undo this run". Chat replies keep "Undo this reply".

### MC-16042 — The Korean "Undo this run" button reads "이 실행 되돌리기", 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion; not the recommended option), #2823 Gate 2 r1 finding E3. "이 실행 실행 취소" repeated 실행 and read like a typo. Offered "이 예약 실행의 변경 취소", "이 실행 되돌리기" and "이 실행 실행 취소", the maintainer chose the second. It applies to `utility.manager.nodeUndoThisRun` only; the other buttons keep "실행 취소".
