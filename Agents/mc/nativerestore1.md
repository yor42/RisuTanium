# MC entries from nativerestore1 (#2503, stage F1 of the native .rtb restore copy loop)

Block MC-14400..MC-14409 (named in the ticket brief, 2026-12-21). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-21 (MC-778 grilling before Gate 1). Plan: `Agents/stages/2503/PLAN.md`; packet `Agents/stages/2396/SIZING-native-restore.md`.

### MC-14400 — A page reload mid-copy does not stop the native restore job, 2026-12-21

Kind: product ruling. The native restore copy keeps running when the page reloads. The new page finds the job through `status` without a token, shows that an earlier restore is still copying with a Stop control, commits nothing until the job ends and starts a new restore only after it ends (same-process reattach, as the native `.bin` import does).

### MC-14401 — Cancel stays locked during the native copy, 2026-12-21

Kind: product ruling. The native path keeps today's behaviour: Cancel is locked from copy start. The native `abort` command exists for the reload case (MC-14400) and fallbacks, not for a new Cancel button.

### MC-14402 — Running out of space during the native copy uses the existing write-failed message, 2026-12-21

Kind: product ruling. A native write failure, including no space, maps to the page's existing `write-failed` cause and `restoreWriteFailed` text. No new device-full copy.

### MC-14403 — A plan with any deflated asset entry runs whole on the JS loop until F4, 2026-12-21

Kind: product ruling. Until stage F4 (#2506) the native job takes only stored entries. If any planned asset entry is deflated, the entire copy runs on the page loop; native and page never split one restore. The fork's own writer stores assets uncompressed, so this should be rare.

### MC-14404 — F1 scope: stored plain entries, one fsync per file, 2026-12-21

Kind: scope cut. Decided only to bound #2503. F1 accepts method-0 entries from an unsealed source (deflated and sealed deferred to #2506 F4) and fsyncs each file as the F0 probe did, without the batched `sync_fs` commit of the native import. The batched commit is deferred to follow-up #2521, to be built only if F5 device rows show a need.

### MC-14405 — A source read that blocks forever cannot be aborted in F1, 2026-12-21

Kind: scope cut. Decided only to bound #2503. The native restore job exposes `idleMs` in its status so the page can show "not progressing", and records as an accepted limitation that a provider fd blocking inside a read cannot be interrupted: `copying` stays set and the sweep hold and export refusal stay until the process restarts. The bounded detach is deferred to #2522, to be built only if the F5 device rows (#2507) see a hang.

### MC-14406 — The two native copy runners stay separate until after F4, 2026-12-21

Kind: scope cut. The restore module copies the native import's job-slot pattern and adds abort, a per-worker panic halt, source release, an mtime stamp and a shared `AssetClaim` that keeps the two jobs from overlapping. Whether to converge them is deferred to #2523, after F4 (#2506).
