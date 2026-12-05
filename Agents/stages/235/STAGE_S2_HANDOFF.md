# #235 STAGE_S2_HANDOFF: comment and doc path sweep (2026-12-05)

Branch `claude/235-s2` (Refs #235; lane A closes). MC-7750..7752 in `Agents/mc/235-s2.md`.

Done: repointed stale path mentions of the 11 moved token/parts files to `src/ts/themePack/reference/<area>/<file>` in 7 Markdown docs, 10 CSS/MJS comments and the CI/Docker/AGENTS wording ("src imports/bundles docs/design" became "tests read its theme sheets, validator scripts and fixtures"). 34 lines changed, 27 files-lines pairs 1:1 (insertions = deletions). No code, regex, ci-relevance rule, `.dockerignore` entry or codeql ignore changed; codeql comment was already accurate and is untouched. `bundled/` and `goldens/` READMEs, `index.ts`, `shapeMode.ts`, `stateAttributes.ts` and `packlint-studio.mjs` name only files that stayed in `docs/design` (THEMING.md, theme sheets, lib.mjs) or bare names: no edit needed.

Exceptions (old paths remain on purpose): dated records `docs/design/{DECISIONS,settings/DECISIONS-settings}.md`, `*/THEME_AUDIT.md`, `*/SLICE*_SPEC.md`, `settings/research/*`, `patterns/WARNINGS_AND_PROGRESS.md`; theme sheets `docs/design/*/themes/*.css` (bundled bytes); `Agents/**` history. THEMING.md carries a note about the move.

O1: `.dockerignore` `!docs/design` is unneeded after S1 (evidence in MC-7751). Not changed; follow-up ticket if wanted.

CI: `.github/**`, `src/styles/*.css` and `docs/design` non-Markdown files trigger the heavy jobs; Markdown-only and `Agents/**` changes would not.

Verification and gate: see the PR body.

Independent check (doc-verifier, fresh): claims 1 (comment/doc only), 2 (paths and links resolve), 3 (new wording true) PASS; claim 4 minor: `patterns/MOTION_CONTRACT.md` lines 5 and 26 keep bare `theme/nexus-tokens.css` (dated spec, listed with the exceptions). Tests: themePack + styles/tests 6868 passed (packBase.svelte.test.ts cannot load in a junction worktree, CI runs it), localeParity/fieldRegistry/StudioPresetAdvancedForm.provider 403 passed, ci-relevance.test.sh ran, svelte-check 0 errors.
