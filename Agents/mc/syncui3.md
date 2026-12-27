# #410 S7 rulings, PR 3 (ticket session syncui3, 2026-12-27)

Source: maintainer answers through AskUserQuestion in the syncui3 session, 2026-12-27. Ticket #2587 (#410 stage S7). MC block 17170..17179. Quoted text is the option the maintainer picked.

### MC-17170 — #2587: D13 runs with MEGA and Dropbox, by the maintainer, as soon as the test app is built, 2026-12-27

Kind: product ruling

- Ruling, when: "Once the app is built": "I first try the test app and the sheet on this PC, then give you the folder to copy to both PCs."
- Ruling, second app: "Dropbox".
- Ruling, accounts: "I do all of it": "You use your own accounts and make one new empty folder, risu-test, in each app. I only read and write inside the paths of risu-test that you give me."
- Effect: the session installs no sync app, signs in nowhere and touches no other folder. MC-16930 stays: the row is not shown before D13 passed.
- Rejected: another day; skipping the test; Google Drive or Syncthing as the second app; separate test accounts; hands off entirely.

### MC-17171 — #2587: the D13 test app may be built once with 11 GB of free memory, 2026-12-27

Kind: scope cut

- Ruling: "Build now with 11 GB": "A one-time exception. I use at most 4 build jobs and stop the build by itself if free memory drops below 3 GB."
- Bounds: this one build of this ticket. The 14 GB rule of the shared build slot is unchanged for every other build. Nothing is deferred, so there is no follow-up issue.

### MC-17172 — #2587: D13 runs with MEGA only, 2026-12-27

Kind: product ruling

- Ruling (typed by the maintainer in the session, not through AskUserQuestion): "Dropbox isn't installed, so I think we should only run mega."
- Effect: replaces "Dropbox" in MC-17170 and the "one other real sync app" of MC-16930 as a condition of PR 3. The sync folder ships tested with MEGA only.
- Known gap: how Dropbox, Google Drive, Syncthing or a network share carry a move, or files kept online only, is not tested. The records say so.

### MC-17173 — #2587: the sync folder ships without a repeat of D13 step 7, 2026-12-27

Kind: product ruling

- Question: Gate 2 of PR #3074 found that D13 step 7 deleted no unused file, because the sheet could not cause a delete. The session offered to repeat only that step.
- Ruling: "Skip it, ship as is": "The row goes to users without this test. The records will say that deleting unused files was never tested with a real sync app. The risk: a wrong or half-carried delete would first show up on a user's PC."
- Effect: replaces step 7 as a pass condition of D13 (MC-16930, MC-17170). The gap is named in `S7-D13.md`, the handoff and the PR. No follow-up issue: nothing is known to be broken.
- Rejected: repeating step 7 with MEGA before the release.
