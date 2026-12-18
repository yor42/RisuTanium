# IMPL_HANDOFF: #2266 Hybrid v2 B1a (assistant memory store, writers, enable flow, delete step, backup contract)

Branch `claude/b1a`, base origin/main 62f014a5b, then origin/main merged in before the PR. Plan: `Agents/stages/2257/PLAN.md` rev 2 (B1a slice), rulings MC-13260 to MC-13269 (`Agents/mc/b1design.md`), MC-13231, MC-13232, MC-13234 (`Agents/mc/charterrec2.md`). This session used no MC IDs; its block MC-13350 to MC-13359 is free.

## Plan check

`git diff 0684680ae 62f014a5b -- src` was empty, so every citation in the plan held at the implementation base. No new Gate 1 was run (STAGE_HANDOFF step 2). The Gate 2 reviewer confirmed plan conformance.

## What shipped (dormant, MC-13264)

- New in `src/ts/process/utility/assistants/`:
  - `memoryModel.ts`: types, lenient reader (`absent` / `usable` / `inert`), caps, `memoryLeftOut`.
  - `memoryStore.ts`: copy-on-write writers returning reason codes.
  - `memoryEnable.ts`: `enableAssistantMemory(id, ask)` with the post-ask re-check.
  - `memoryLifecycle.ts`: idempotent `registerAssistantMemoryDeleteStep()`, band 200.
- Changed:
  - `assistantStore.ts`: `setAssistantMemory`.
  - `bootstrap.ts`: registration after the grants step, in its own try/catch.
  - `database.svelte.ts`: the `utilityMemory` field.
  - `settingsFields.ts`: `EXCLUDED_BY_NAME`.
  - `backuplocal.ts`: `.bin` strip and confirm.
  - `binLeaveOut.ts`, `dataLeaveOutSheet.ts`.
  - `importTree.ts`, `importStream.ts`, `storeImport.ts`: the page's value is kept on the whole and streamed paths.
- Locales: 4 `en.ts` keys plus the 7 locales.
- Tests: T-A1 to T-A12 per the plan.

## Gates and evidence

- Implementation: `sonnet-coder`. Its results:
  - 296 targeted tests pass.
  - `pnpm check` reports 0 errors.
  - MA1 to MA32 are all killed. MA17 is equivalent: there is no per-assistant choice storage to mutate.
  - T-A5 (a) goes red when the registration call is removed.
- Locales: `translator`. localeParity and pluralCounts pass (126 tests).
- Gate 2: `opus-reviewer` at xhigh, verdict [EDITORIAL], no substantive findings.
  - 570 targeted tests pass and svelte-check reports 0 errors.
  - 14 mutants were killed: 6 plan mutants re-run and 8 of its own.
  - The runtime import closure of `memoryLifecycle.ts` is clean.

## Deviations and known limitations (Gate 2 editorials)

- **E2 `describe`:** an id with only readable suppressions gives null rather than a "0 notes" line, consistent with MC-13269. An id with one unreadable suppression and no notes gives the no-count line, as the plan text says.
- **E3 backup confirm copy:** ".rtb backups include them" is true only of a full `.rtb`. The sibling strings for assistants and conversations already say this. It is a candidate for a cross-string copy follow-up.
- **E4 T-A5 (a):** the red run used the registration call removed, not a checkout of the base. The base failure is reasoned from the lazy mock: the registry reads `['grants:100']`.
  - T-A5 adds a `vi.mock` of `assistantDeleteSteps.ts` that pins one registry instance per file. MA6 still fails it.
- **E5 mutant pairings:**
  - MA21 is killed by T-A2 and T-A1, not by T-A8.
  - MA11 is killed by T-A10, not by T-A12.
- **Other coder choices:**
  - `removeAssistantMemory` on an inert container returns `container`, and the delete step treats exactly that reason as success.
  - `enableAssistantMemory` adds a `dismissed` result code.
  - An `editNote` "grows" when it has more code points than the old text.

## What B1b (#2267) needs

- Reader API: `readMemory(db.utilityMemory)` in `memoryModel.ts` gives the state.
  - `usable` holds the readable notes.
  - Suppressions and the legacy choice read as `include`, `exclude`, `absent` or `unreadable`.
  - `recallCount` is an integer from 1 to 32, otherwise it reads 8.
  - An inert container must give nothing.
- Scope: the B1b scope gate (`memoryScopeFor`) is not in B1a. B1a has no mode check anywhere. Lane A direction (2026-12-18): memory will later serve Utility too, so keep Hybrid-only gating in B1b's scope function and out of storage or names.
- Live flag: `setAssistantMemory` writes the assistant `memory` flag. `revalidate` must read the live flag and `assistantAcceptsWork`.
- Marker era: `markerEra` / `readMarkerEra` and `memorySources` / `memoryRecall` are untouched. They are B1b's, per PLAN section 2 B1b.
- Delete step: `invalidate` is a no-op because B1b builds its index per send. If B1b adds any cache, it must add invalidation to the step.

## Leftovers

- **E1 (for the B1c brief):** `createNote` and `editNote` trust a caller-supplied `author` and `now`. An invalid value stores a note that reads as unreadable. Either B1c callers pass a valid author and a finite time, or B1c adds the one-line refusal.
- **E3:** a copy follow-up across the "`.rtb` backups include them" sibling strings (optional, ui-copy).
- **New files are LF:** the repository is autocrlf, so the committed bytes match their neighbours.
