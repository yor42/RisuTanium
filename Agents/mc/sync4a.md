# #410 S4a sync folder rulings (ticket session sync4a, 2026-12-22)

Source: maintainer answers through AskUserQuestion in the sync4a session, 2026-12-22, to the open questions of `Agents/stages/410/PLAN-S4a.md` r1. Ticket #410 stage S4a (#2583). MC block 15340..15349 (15349 unused so far).

### MC-15340 — #410 S4a: the pull shows the low-space warning before it writes, 2026-12-22

Kind: product ruling

- Ruling: the pull's pre-checks end with the MC-12973 low-space warning (Continue / Cancel), estimated as the additive bytes plus the stage, before anything is written. It ships in S4a, not S6.
- Rejected: deferring it to S6; no warning for a pull.

### MC-15341 — #410 S4a: delivered as one PR with two commits, each with its own Gate 2, 2026-12-22

Kind: product ruling

- Ruling: with the plan at about 6,950 lines against the design row's 1,100-1,400, S4a stays one PR closing #2583, built as two commits: S4a-1 (Rust and the native layer: pending pull record, stage, coalesced reads, commands, TS wrappers, fake) and S4a-2 (the TS pull: tree walk, checks, classification, additive phase, E-2/E-3). One Gate 1 covers the plan; each commit gets its own Gate 2 with a size check.
- Rejected: two PRs (a separate S4a-2 ticket); one PR with a single Gate 2.

### MC-15342 — #410 S4a: a target key this PC cannot store stops the pull before it writes, 2026-12-22

Kind: product ruling

- Ruling: when the target snapshot holds an asset key this PC's store cannot hold (outside `assets/`, or refused by this platform's key rules) or an inlay id with no usable meta key, the pull stops as damaged before any write and names the key(s) and their count. The way out is item 18 (Keep this PC's data and publish it).
- Rejected: skipping and naming the item while pulling the rest (the pulled units would reference an asset this PC does not hold, and a later push could publish a state without it); deferring the behaviour to a later stage.

### MC-15343 — #410 S4a: target asset keys that differ only by letter case stop the pull on every desktop, 2026-12-23

Kind: product ruling

- Ruling: when two target asset keys differ only by letter case (for example `assets/Pic.png` and `assets/pic.png`), the pull treats them as keys this PC cannot hold under MC-15342: it stops as damaged before any write and names both keys. This applies on every desktop, Linux included, with no OS check.
- Rejected: stopping only on case-insensitive file systems (Windows, default macOS); deferring it to S4b; no special handling.

### MC-15344 — #410 S4a: a target asset key that collides as file versus folder stops the pull, 2026-12-23

Kind: product ruling

- Ruling: when a target asset key collides as file versus folder with another target key or with a key this PC already holds (for example `assets/a` beside `assets/a/b.png`), the pull takes the MC-15342 stop: damaged before any write, naming the key(s). The comparison uses the MC-15343 whole-key fold on every desktop, so Linux also stops on pairs that collide only on a case-insensitive file system.
- Rejected: exact-name comparison only; deferring local-file collisions to a later stage.

### MC-15345 — #410 S4a: the key collision fold also folds Unicode normalization, 2026-12-23

Kind: product ruling

- Ruling: the collision check of MC-15343 and MC-15344 folds each key with Unicode NFC normalization before lowercasing (as `workspacePathKey` does), so keys that differ only by normalization stop like case pairs, on every desktop. It ships in S4a.
- Rejected: deferring normalization pairs; no normalization handling.

### MC-15346 — #410 S4a: a target asset key that names a folder on this PC stops the pull before it writes, 2026-12-23

Kind: product ruling

- Ruling: when a target asset key names a folder under `assets/` on this PC that the store does not list (for example a folder left empty after its files were removed, or one holding only writer temps), the pull takes the MC-15342 stop before `pull_begin`, found by a native folder probe in step 1.6a, naming the key. It ships in S4a.
- Rejected: a named known limitation (an io stop after `pull_begin`, whose pending pull would also block this PC's pushes); never handling it.

### MC-15347 — #410 S4a: one PR with two commits stays at about 9,000 lines, 2026-12-23

Kind: product ruling

- Ruling: with the plan re-estimated at about 9,000 lines after Gate 1 rounds 1-2 and MC-15342..15346, MC-15341's shape stays: one PR, commits S4a-1 (about 3,850) and S4a-2 (about 5,150), each with its own Gate 2 and a 1.5x size trigger that asks the maintainer.
- Rejected: two PRs.

### MC-15348 — #410 S4a-1: over the size trigger, the generated vectors are compacted and the PR continues, 2026-12-23

Kind: product ruling

- Ruling: S4a-1 measured 9,620 added lines at its first Gate 2 (production 2,083, hand-written tests and fake 4,224, generated `syncVectors.json` 3,313) against the MC-15347 trigger of 5,775. The generated decision cases are compacted to the same coverage (shared fixtures, no repeated record bytes, target under about 1,000 JSON lines) before the Gate 2 re-check, and S4a continues as one PR with two commits.
- Rejected: accepting the size unchanged; splitting S4a-2 into a second PR.
