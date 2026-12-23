# MC entries from folderE2 (#2677, assistant folders stage E2: auto-create opt-in and card skip for new files)

Block MC-15510..MC-15519 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15510 — A native refusal of an uncarded new file stops auto-create for the rest of the reply, 2026-12-23

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2677, #2636, MC-12923, MC-12926, MC-14941, MC-14945.
- Asked: the app skipped the approval card for a new file (auto-create), but the native layer then refuses the write because its per-run count or rules disagree with the app's copy. Offered "Refuse, ask next time (Recommended)", "Show the card now" (fall back to the card inside the same tool call), "Plain error" (the generic refused-write text). Answer: **Refuse, ask next time.** Nothing is written; the assistant is told the new file needs the user's approval and to call the tool again; for the rest of that reply every new file on that folder grant shows the usual card. Nothing is retried silently.
