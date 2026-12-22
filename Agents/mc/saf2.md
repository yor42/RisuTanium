# MC entries from #1920 stage S2 (block MC-14730..14739)

### MC-14730 — S2: an Android restore clear treats a `folder-unsupported` forget as cleared, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: `Agents/stages/1920/S2_PLAN.md` OQ-1. Related: MC-14011 (A6), MC-8005.

Question: on Android, a `.rtb`/`.bin` restore clears folder bindings; what happens when the native forget answers `folder-unsupported` because the SAF plugin failed to register at start?
Answer (maintainer): **Treat as cleared** (recommended). The restore clear writes the empty binding record; the next load whose plugin works retains `[]`, which drops the native rows. Every other forget failure still writes nothing and surfaces the error, as on desktop.

### MC-14731 — S2: the unreadable-store pick message points to removing the folder from each workspace, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S2_PLAN OQ-2. Amends the copy tail of MC-13158(2).

MC-13158(2)'s message ends "Use Forget all folders first", but no "Forget all folders" control exists. Answer (maintainer): **reword to an existing path** (recommended): the message tells the user to remove the folder from each workspace and try again. The behaviour of MC-13158(2) (no picker opens while the store is unreadable or newer) is unchanged. A dedicated control is MC-14732.

### MC-14732 — S2 does not build a "Forget all folders" control, 2026-12-22

- Kind: scope cut (decided only to bound S2; the deferred part is an Android "Forget all folders" control; follow-up issue #2593)
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22, option "reword", which recommended the control as build-later). Source: S2_PLAN OQ-2.

### MC-14733 — S2: a revoked folder grant reads like a missing folder, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22). Source: S2_PLAN OQ-3. Related: SZ §7, MC-8009(4).

When Android has removed access to a bound folder (`root-revoked`), the user sees the missing-folder text ("The folder can't be found. Choose it again."), not a distinct message. `folderApproval.ts` maps `root-revoked` like `root-missing`.

### MC-14734 — #1920 closes with the S2 PR; S3 and S4 become their own issues, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22), applying lane A's relayed sizing-closure rule of 2026-12-22.

The S2 PR carries `Closes #1920`. Stages S3 (writes and undo) and S4 (closeout) are filed as #2591 and #2592, which reference #1920 and depend on S2; the PR body lists them.

### MC-14735 — S2 builds the Android "Forget all folders" control; supersedes MC-14731 and MC-14732, 2026-12-22

- Kind: product ruling
- Tag: maintainer ruling (AskUserQuestion, 2026-12-22), after Gate 1 round 1 F1 (`Agents/stages/1920/S2_GATE1_r1.md`). Supersedes MC-14731 and MC-14732; #2593 is built in S2 and closes with the S2 PR.

Gate 1 found that removing a folder from each workspace cannot repair an unreadable or newer native store: `forget`/`retain` refuse on such a store, and only `forget_all` replaces it. S2 therefore adds a "Forget all folders" control, with a confirm, in the Android workspace folder section; it runs `forget_all` and then reconciles bindings. The MC-13158(2) message points to it, as originally worded. Replacing a newer-version store through this explicit, confirmed user action is accepted (MC-13158(2) already named it).