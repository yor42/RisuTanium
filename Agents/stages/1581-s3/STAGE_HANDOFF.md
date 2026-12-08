# #1581 S3 stage handoff: Playground shortcut on Home

- PR: branch `claude/1581-s3` (Refs #1581, ticket stays open).
- Decision: MC-9520 (mid/wide only, labelled button beside Characters, reuses `language.playground.playground`; no new string, no new design part).
- Changed: `src/lib/UI/Home/HomeShell.svelte` (button, `openPlayground`), `HomeShell.layout.svelte.test.ts` (T-A2d, T-A2e), `Agents/mc/1581-s3.md`.
- Tests: Home folder 38 files/582 tests; layout 96; areaParts, homeParts, localeParity, StudioPresetAdvancedForm.provider, fieldRegistry (8 files/420); readFileSync scanners (4 files/76); svelte-check 0 errors.
- Not changed: HomeJumpRow (phone keeps the drawer entry), HomeModeSwitcher, homeSwitcher.ts.
- Owed: device rows, tap to Playground and back lands on Home (phone via drawer, mid).
- Next stages (S1, S2, S4-S6) are independent of this one; start only after the maintainer is asked.
