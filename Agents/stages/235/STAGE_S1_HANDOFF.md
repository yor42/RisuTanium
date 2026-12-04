# #235 STAGE_S1_HANDOFF: move stage (2026-12-05)

Completed: S1 on branch `claude/235-s1` (Refs #235). MC-7730..7733 in `Agents/mc/235-s1.md`.

Done: 11 files moved byte-identically (renames 100%, blobs equal) from `docs/design` to `src/ts/themePack/reference/<sub-path>` (the three `parts-*.json` from `studio/checks/th/` to `reference/studio/`). Repointed: `tokens.ts`, `packColours.ts`, `tileColours.ts`, `vitest.config.ts` css.include, 7 validator `.mjs` readers through new `docs/design/token-reference.mjs` (throwing reader), `theme/nexus.css`, 20 mockup pages (41 links), 9 in-place-reading tests, 5 app-source walkers (closed-set exclusion). New: `tokenReference.test.ts` (T1-T5, sha256 pin, closed set, no docs/design import), `tokenReference.test-helpers.ts`. Home comment fix in both mirrors.

Tests: 3 targeted runs by Gate 2, 949 + 1293 + 1040 tests passed; `pnpm check` 0 errors; run.mjs results.json byte-equal to base (sha256 6B02E80F...FD03, exit 1 on both, 280 pre-existing failures). Mutants M1-M12b killed (M-extra: two survivors recorded in MC-7733). Gates: Gate 1 EDITORIAL (opus-reviewer, A1-A6), Gate 2 EDITORIAL (opus-reviewer, one comment fixed).

Unresolved: none blocking. CI must run `packBase.svelte.test.ts`.

Next stage S2 (Tier 0): comment and doc path sweep (ci.yml, ci-relevance.sh, .dockerignore, codeql, THEMING.md and *.md path mentions, bundled/ and goldens/ READMEs, AGENTS.md wording, remaining comment-only mentions in `src/styles/*.css`, `themePack/{index,shapeMode,stateAttributes}.ts`, `packlint-studio`/`run.mjs` comments). Open item O1: whether `.dockerignore` `!docs/design` can go. Starts only after the maintainer is asked (MC-3621/3622).
