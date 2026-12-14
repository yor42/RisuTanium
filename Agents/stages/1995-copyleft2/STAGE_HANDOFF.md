# #1995 copyleft2 (German register and handoff refresh) stage handoff, 2026-12-14

Branch `claude/copyleft2` on origin/main 21e8cd733, one PR, `Refs #1995` (the issue stays open). No new MC ruling.

## What this PR does
- PR 2: converts 191 remaining German du-register values in `src/lang/de.ts` to Sie, after the maintainer approved converting all held du blocks (MC-11622, MC-11773; AskUserQuestion, 2026-12-14). Values only; no key, interpolation, English or other-locale change; file line endings unchanged (LF in the tree).
- PR 3: refreshes `docs/workflow/ui-copy-handoff.md` (class rows for E7, E6L, E6S and E1 tail, the E1 sentence, resume steps, what remains for #1995).

## Evidence
- Count before the change, heuristic word markers on `de.ts`: 592 lines Sie only, 76 du only, 7 both (audit's 636/93/8 used an unrecorded marker list).
- Translator diff checked by script against the base: 182 changed lines, 0 key or token (interpolation, tag) differences. Gate 2 round 1 ([REJECT], fresh native Sonnet reviewer) found nine du imperatives the translator missed; fixed by the orchestrator (191 lines). Round 2 [EDITORIAL]: three terse `v2Set*Desc` labels ('Setze ...') left as is.
- `node node_modules/vitest/vitest.mjs run src/lang`: 17 files, 320 tests pass. No TS changed, so no `pnpm check`.
- Not native-speaker verified. Flags for a native German reader: `introText` ("Hallo, Sie."), the `Gehen Sie zu` and `Springen Sie zu` labels, `skillReadNotice` (text addressed to the AI model, now Sie).

## Open items
See "What remains before #1995 can close" in the handoff doc.
