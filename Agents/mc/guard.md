# MC entries from guard (#2324, record-shape guard)

Block MC-13610..MC-13619 (lane A). Lane A folds these into Maintainer-Context. Both entries are **session decisions** (engine mechanism, no user-visible behavior today); neither is a maintainer ruling. Authority: MC-13207 (D1-DESIGN:312), MC-350.

### MC-13610 — The record-shape guard refuses on write and never strips; it judges member names only, 2026-12-19

**Session decision.** A schedule record (a list entry at any depth, the state file including its ledger entries, run entries, arms and day) never carries a member whose name, lowercased with non-alphanumerics removed, contains `grant`, `handle`, `alias` or `approv`. The guard lives on the write paths and is a pure module (`scheduleRecordGuard.ts`, no imports, so the restore step's module graph stays clean). It judges names, never values, and not the ids that key `arms` and `ledger`. A write is refused when it introduces such a path that the stored value did not already have: `createSchedule` and `updateSchedule` answer `forbidden-member`; the state file's single write function throws before any byte is written, so every step answers its existing `failed`. A member a newer build stored stays as stored, is never stripped, and never blocks an unrelated write (MC-350). Reason for refuse over strip: stripping rewrites a newer build's data and hides the defect; a refusal is visible in tests and logs, and nothing writes such a member today.
**Known limit.** A child added under a kept forbidden-named member is not itself judged (only names are). Recorded, not fixed: it needs a newer build that already stored such a member. Likewise a kept member that a write copies or moves to another path (a stranded claim copied into `prior`, an array index shift) counts as introduced and the write answers `failed`; the next resolve of the abandoned claim recovers. Member names containing `/` can collide in the path strings. All three need a newer build that already stored a forbidden-named member.

### MC-13611 — The forbidden-name list is a substring match and is the place to extend, 2026-12-19

**Session decision.** The four fragments are in `FORBIDDEN_FRAGMENTS`. A later run kind that needs a legitimate member containing one of them (for example `handler`) must rename it or ask the maintainer; widening the list is a one-line change with its mutant.
