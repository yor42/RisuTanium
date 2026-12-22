# MC entries from nodes3a2 (Node always-on S3a-2, page half of #2452)

Block MC-14950..MC-14959 (lane A). Lane A folds this file into Maintainer-Context. MC-14957..MC-14959 unused.

### MC-14950 — A scheduled reply whose schedule or conversation was deleted is discarded with one notice, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering SIZING-S3a Q3 and its refinement O-1. Offered "Discard with one notice (Recommended)", "Keep until a restore", "Not in this ticket, build later" and "Never / not wanted"; the maintainer chose the first, then, for the scope, "Only deleted schedule or conversation (Recommended)". A Node page consumes such a waiting reply (`as=deliver`) after one notice only when the schedule list is readable with no unreadable entry and none holds the id, or the conversation is absent or tombstoned and not a placeholder, and only on a tree proven current (`withCurrentTree`). Read-only, workspace-bound, too-large (`full`) and placeholder holds stay held, as on Android.

### MC-14951 — A back-to-back run before any page opens does not see the earlier reply (limitation L-i accepted), 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering SIZING-S3a Q4. Offered "Accept it (Recommended)", "Build a pending overlay now", "Not in this ticket, build later" and "Never / not wanted"; the maintainer chose to accept it. Android behaves the same; the runner self-import follow-up (#2570, MC-14631) narrows it later. No overlay is built.

### MC-14952 — A Node backup warns about scheduled replies still waiting on the server, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering SIZING-S3a Q5. Offered "Yes, in this PR (Recommended)", "Not in this ticket, build later" and "Never / not wanted"; the maintainer chose the first. The export runs one intake pass and then names what is still waiting, in the server wording ("the server holds"), with an unchecked variant when the check cannot run. An intake that has not decided yet is never read as "nothing is held".

### MC-14953 — An unreadable runner binding counts as "not the runner" for storage writes, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering plan item O-2. Offered "Keep saves working (Recommended)", "Refuse all writes (fail closed)" and "Not in this ticket, build later"; the maintainer chose the first. The runner-key storage-write block treats an I/O-unreadable binding as not the runner and logs once, so attended saves never stop because of it. The `${NAME}` substitution refusal (O-3) answers the coded 400 on an unreadable binding; that stays within MC-14660.

### MC-14954 — If the P-1 probe cannot run, the runner-key write block moves to a follow-up; the probe ran, so it ships, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering plan item O-4. Offered "Move it to a follow-up ticket (Recommended)", "Ship it unprobed" and "Never / not wanted"; the maintainer chose the first as the fallback. Deferred part: the whole write block (`runnerWriteGuard.cjs` and its handler sites). Follow-up condition: only if the probe could not run. The probe did run (`%TEMP%\nodes3a2\probe\P1-RESULT.md`: 30 min idle, descending edits, guard on and an empty store, zero runner write-class requests, zero 403), so the block ships in this PR. Phase B2 (a parking restore) was not exercised; the S4a soak owns it.

### MC-14955 — #2614 items I-17 and I-18 are built later with S3b-2, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering plan item O-5. Offered "Build later with S3b-2 (Recommended)", "Include in this PR" and "Never / not wanted"; the maintainer chose the first. Deferred: I-17 (a run failure names its slot and attempt; waits on the journal run-id survey) and I-18 (the claim answer carries remaining day tokens). Follow-up: S3b-2 (#2454).

### MC-14956 — Plugin-model schedules are skipped before the claim on the Node runner; real support is a follow-up, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion), answering Gate 1 r2 finding F6. Offered "Skip before start; build later (Recommended)", "Honour a grant from an attended page" and "Never / not wanted"; the maintainer chose the first. A Node-runner schedule whose model is a plugin-added provider is recorded `skipped` with reason `runner-plugin-model` before the claim, because the plugin `provider` consent is a browser-local prompt that a headless runner cannot answer. Deferred: running plugin models on the Node runner. Follow-up issue filed at PR time. Plugin models are never refused anywhere else (MC-14640 stands).
