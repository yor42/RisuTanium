# Stage handoff: #2626 per-workspace Undo caps on Node

Branch `claude/undocaps` from fe7c041d2; one PR, closes #2626. Tier 2: it changes which stored Undo copies are evicted. One stage, nothing follows in this ticket.

## Outcome
- On a Node server each assistant workspace keeps its own Undo copies: 50 changes, 50 MiB, 30 days. One assistant or scheduled run no longer evicts another assistant's copies.
- Desktop and Android share the journal code and keep the shared caps; `selectCaps` is not edited.
- `utility.manager.nodeWorkspaceHelp` says so in English and 7 locales.

## Mechanism
- `selectWorkspaceCaps` (`folderUndoPlan.ts`) groups the index by `ws` and runs `selectCaps` on each group. Grant entries (`ws` null) are one group.
- `capsOf` (`folderUndo.ts`) picks it when the journal is shared (`conditionalWrites`, Node only). Both callers use it: the caps link after a write and the launch work.
- No new index field or version, no server change.

## Decisions
MC-16150 to MC-16153 (`Agents/mc/undocaps.md`). MC-16154..16159 unused.

## Gates and tests
- `PLAN.md` with `ADDENDUM.md` (the addendum wins). Gate 1 r1 [EDITORIAL] (`g1-r1.md`), Gate 2 r1 [EDITORIAL] (`g2-r1.md`), re-check of the test corrections [APPROVE] (`g2-r2.md`).
- Base check in a scratch copy: the five regression tests fail on the base code. Mutants M1 to M11 are each killed.
- Live PC rows L1 to L6 (`rows.md`), no paired runner.
- `pnpm check` and the full suite: PR CI, not run locally (free RAM below this PC's limit for heavy jobs).

## Known limitations
- A page still on the old version, or a server rolled back to it, trims all assistants to the old shared limit (MC-16153). A schedule runner started separately also needs a restart after the update.
- No total limit (MC-16151): at most about 4.9 GiB with 100 full assistants, plus copies left by deleted assistants until the 30-day limit is applied at a page load.
- The index file is rewritten on each change, so it grows with the number of assistants with full histories (about 3 MB at 100, an estimate).

## Leftovers
- #2879: operator-settable Undo limits (MC-16152, scope cut).
- For lane A: carry the release note in the PR body into the next release's notes.
