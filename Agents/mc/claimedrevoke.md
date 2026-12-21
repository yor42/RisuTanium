# MC entries from claimedrevoke (#2424)

Block MC-14160..MC-14169 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14160 — A person who deletes or moves a running scheduled run's conversation stops it quietly, 2026-12-21

**Maintainer ruling.** Kind: product ruling. Asked what should happen to a scheduled run in flight when the person deletes its conversation or moves it into a workspace, the maintainer chose "Stop it quietly (Recommended)". The arm sweep in the content reconcile keeps nulling such an id; the run ends as `failed: stopped` with no toast, like a person's own stop or delete (MC-14045). Only the reconcile's own refusals (a final prepare refusal, an invalid-entry answer) wait while the merged ledger shows the id `claimed`.

### MC-14161 — Fix (a), a claimed-check in the reconcile, not a transient refusal from prepare, 2026-12-21

**Orchestrator record** (not a maintainer ruling; Kind: scope cut, bounded to #2424). The reconcile holds a content revocation while the merged ledger's newest entry for the id is `claimed`, and revokes in the first round that reads it terminal. The alternative (b), a new transient refusal in `schedulePrepare`, was not taken: it would couple to #2427's exhaustive refusal group and cover only `no-slots`. The post-spy integration (`installRunNotices` with a failing request posting once) and the post-spy half of the stop guard wait for #2427 to merge; the issue's clause stays owed; it moves to follow-up issue #2433, to land after #2427 merges.
