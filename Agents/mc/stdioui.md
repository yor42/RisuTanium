# MC entries from stdioui (#2174 UI stage)

Block MC-13900..MC-13909 (named as the next free block in lane A's staging brief, 2026-12-20). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-20, unless tagged otherwise.

### MC-13900 — The remembered-programs list stays a later ticket, 2026-12-20

**Maintainer ruling** (stdioui session). Verified again on origin/main 362f453f2: no screen lists or revokes remembered stdio approvals; only a backup restore clears the workspace rows. The UI stage records this and adds no list; MC-13814 stands. A follow-up issue carries the list.

### MC-13901 — #2174 is complete after the UI stage, 2026-12-20

**Maintainer ruling** (stdioui session). The UI stage is the last stage of #2174 (S3 to S5 were dropped by MC-13810), so its PR closes #2174.

### MC-13902 — The stdio consent is its own dialog; Remember is the visible default but not focused, 2026-12-20

**Session decision under MC-13811** (not a new product choice). The prompt is a dedicated `stdioConsent` alert, wide, with the program details in a box that scrolls inside half the screen so the question and the buttons stay in view. Remember carries the confirm style; no button takes focus, so a stray Enter answers nothing. This session and Once carry one help line each. The disclosure sentence also appears as a note in the stdio server editor, next to the Filesystem starter note of MC-13813. The `||` neutralizer of the select prompt is gone: arguments reach the dialog exactly as quoted.
