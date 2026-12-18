# #2280 R-1a1 stage handoff: shared schedule list, state file and restore hooks (implemented, dormant)

Stage: implementation of R-1a1, one PR (`Closes #2280`). Branch `claude/r1a1`, based on origin/main `8b8bd50be`; the head commit is recorded in the PR. Paused on 2026-12-18 for the background-execution advisor review, then resumed the same day with a documentation-only amendment: record meanings, the hash spec, clear order with D1-2b, restore points, and no host owner.

## Completed
- Mechanism packet `inv1.md`; sizing `SIZING.md` (revision 1); plan `PLAN.md` (revision 3, designer).
- Gate 1, opus-reviewer, a fresh reviewer each round: `g1-r1.md` [REJECT] (F1 recovery coverage missing after MC-13402, F2 the lower bound untested), then `g1-r2.md` [EDITORIAL] E1-E9.
- Implementation in three stages (Sonnet coder): A modules, B the clear step and seven hooks, C registrations; the translator wrote the 7 locales.
- Gate 2, opus-reviewer: `g2-r1.md` [EDITORIAL] F1-F7. F1 (a ticket label in a comment) is fixed; the rest are records, kept below.
- Maintainer rulings in `Agents/mc/r1a1.md`: MC-13400 (the list is named "Reminders and scheduled runs"), MC-13401 (loading a restore point disarms), MC-13402 (a recovery install of a saved version disarms). MC-13403..13409 are unused.

## Architectural decisions
- The list and writer are action-neutral. `SCHEDULE_ACTIONS` is empty, so every item reads inert and only Delete works. R-1a adds `remind` and B-1a adds `run`, each as one table entry with its own rule module.
- State file `consent/schedule-state.json` (durable key). R-1a1 writes only `arms`. Arm writes are Tauri only and have no caller yet. Dormancy: a clear of an absent file writes nothing.
- The schedule clear is the first and fail-stop step on seven paths: in-app `.rtb`, boot `.rtb`, `.bin` page import, numbered-backup restore, boot `.bin`, restore point, and recovery installPick. It runs after the caller's last question and before D1-2b's never-stop clears, the `.rtb` four clears and the commit. Seal settlement follows the other seals of each path, except the clear's own failure, which releases. B-2a's due-copy invalidation and R-2's `clearReminders()` go inside this step.
- The hash is `sha256Hex(canonicalJson({hv:1, item minus {paused, updatedAt}, model?}))`. The caller supplies `model` (B-1a's `requestTargetIdentity`). Native code treats the hash as opaque.
- R-1a1 has no host field and no page-instance owner. B-1a owns the ledger owner, which is opaque and host-qualified.

## Tests
- Targeted run on the merged tree (`8b8bd50be` plus this change): 732 files, 16,653 passed, 73 skipped, 0 failed. `pnpm check`: 0 errors, 9 warnings, none from this change. localeParity 7/7.
- Mutants: stage A 19 killed (MS18 survives a single guard removal because the writer guards twice; removing both is killed). Stage B 36 of 36 killed. Stage C 9 killed; MS34b survives by design and is covered by the exclusion-list row.

## Known limitations and carry-forwards (Gate 1 round 2, Gate 2)
- E2: the boot `.bin` window between the asset copy and the inlay restore is not pinned by a test.
- T5c-L (ii) is not built; the busy re-check row covers that bound instead.
- E3: a durable write that answers `flushed:false` counts as written, with a console warning (the folderUndo precedent).
- E4: the foreign-marker question on `exit` entries follows the clear. E5: boot `.rtb` releases on every return.
- E7: the four `.rtb` clear-failure texts and D1-2b's `clearedNotImported` become inexact once arms exist; R-1a and B-1a revisit the copy.
- E8: an older build's restore replaces a newer state file and drops its ledger. A later state-file version must keep, readable by v1, what a restore must keep, or store it under another key.
- R6: the seal is one boolean, so a later release lifts a seal that an earlier throw kept.
- G2 F2: `updateSchedule` can throw through the caller's `change` callback; R-1a and B-1a wrap or document it.
- G2 F4: the exhaustive leave-out-sheet test doubled in size. G2 F5: full `.rtb` carriage is asserted at the store2 tree level.
- Fixture-only adaptations: `productionBootUi.test.ts` (throws `AppStoreUnavailableError`), `binLeaveOut.test.ts`, `dataLeaveOutSheet.test.ts`.
- G2 F7: the caller survey (OI-5) found no missed profile-replacing caller.

## Next stage instructions (R-1a #2192, B-1a #2194)
Read this file, `PLAN.md` (cut line in "Requirements and scope") and `Agents/mc/r1a1.md`. R-1a adds a `remind` rule, the Node `localStorage` arm store (its clear goes inside `disarmSchedulesForRestore`), `canNotify()`, the timer and the UI. B-1a adds a `run` rule, `requestTargetIdentity`, ledger semantics, `day`, `caps`, the in-flight set and the `release()` conversion of claimed entries. Neither changes the writer, the state file or the hook contracts. Each starts only after the maintainer is asked (MC-3621, MC-3622).
