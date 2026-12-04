# #235 STAGE_HANDOFF: sizing stage (2026-12-04)

Completed: sizing packet `Agents/stages/235/sizing.md` (docs-only PR, branch `claude/235-sizing`, Refs #235). MC-7660..7662 in `Agents/mc/235.md`.

Decisions: tokens and Studio part JSONs only move (MC-7660); mockup links are repointed (MC-7661); destination `src/ts/themePack/reference/` (MC-7662, session choice).

Changed files: the three files above. No application code.

Tests: none run (documentation only; CI skips it).

Unresolved: none blocking. Lane A to decide whether to queue S3 (theme sheets, validators, THEMING.md) as a separate ticket.

Next stage S1 (Tier 2): start only after the maintainer is asked (MC-3621/3622). Instructions: new worktree from origin/main; read sizing.md sections 2 to 5; designer plan + required tests (sha256 guard, no-docs-design-token-import guard, mutants); git mv 11 files; edit the 3 importers, 11 tests, 6 `.mjs` reads, vitest css include, 20 mockup links; fix the `--nexus-danger-rgb` comment in `registries/home.ts` and `home/registry-home.mjs` after re-reading #109/#115; targeted tests: parity, corpusGolden, goldenPacks, bundledArchive, packRules, appThemeNames, readerDelegation, partValueRule, escapeRoute, schemeReads, homeTokens, settingsTokens, packBase; `pnpm check`. Rebase on origin/main before push; #207/#231 share `tokens.ts`, `packRules.test.ts`, `registries/*`, `src/styles/*-tokens.css`.
Then S2 (Tier 0): comment and doc path sweep.
