# #235 NEW-tokens-to-src: sizing packet (2026-12-04)

Ticket: yor42/RisuTanium#235. Base: origin/main 402c97415. Sizing only: no application code in this PR. Decisions: MC-7660, MC-7661 (maintainer, AskUserQuestion), MC-7662 (session design choices). Evidence commands are named per claim; every count below came from `git grep` / `Glob` in the worktree at that base.

## 1. Problem

`src` imports design reference files from `docs/design` (the mockup tree), so a CI relevance rule (`docs/design/*` is never "light") and the CodeQL/Docker carve-outs exist only to protect those imports. The ticket moves the files the app imports into `src`, leaving `docs/design` as mockups, specs and (for now) the reference validator.

## 2. Importers (complete census)

### 2.1 Non-test `src` imports of docs/design (runtime bundle, Vite `?raw` / JSON)

| Importer | Files imported |
|---|---|
| `src/ts/themePack/tokens.ts` | 8 CSS via `?raw`: `chat/theme-tokens.css`, `theme/nexus-tokens.css`, `studio/studio-tokens.css`, `studio/st4.css`, `settings/theme-tokens.css`, `home/home-tokens.css`, `theme/pattern-tokens.css`, `popups/overlay-tokens.css`; 3 JSON: `studio/checks/th/parts-{shell,tgb,lte}.json` |
| `src/ts/themePack/packColours.ts` | `chat/theme-tokens.css`, `theme/nexus-tokens.css` (`?raw`) |
| `src/ts/themePack/tileColours.ts` | same two |

`TOKEN_FILES` / `STUDIO_PARTS` (exported from tokens.ts) are consumed by `index.ts`, `appThemeNames.ts`, `registries/studio.ts` and 3 tests; they are keyed by the docs-relative path, so keeping the sub-paths keeps every key stable.

Comment-only mentions (no import): `src/styles/{home,settings}-tokens.css`, `{home,settings,studio}-pack-base.css`, `themePack/{index,shapeMode,stateAttributes}.ts`, `bundled/README.md`, `goldens/README.md`.

### 2.2 Tests that read the moved files in place (11 files)

`src/styles/tests/{homeTokens,settingsTokens,settingsRoles,packBase.svelte,shapeScale}.test.ts`; `src/ts/themePack/{appThemeNames,homeColourRoles,studioColourRoles,packRules,shapeMode,valueRules}.test.ts`. Tests importing `TOKEN_FILES` need no edit. In total 32 test files mention `docs/design` (`git grep -lE 'docs/design|DESIGN\b'` over src tests); the other 21 read theme sheets, validator `.mjs`, fixtures or THEMING.md, which stay (MC-7660).

### 2.3 Files in docs/design that read the moved files by relative path (6 `.mjs`)

The reference validator is read in place by the parity tests (`parity`, `partValueRule`, `readerDelegation`, `hostilePacks`, `escapeRoute`, `schemeReads`, `colourParity`...) and by `theme/checks/run.mjs`. These read the tokens with relative paths and break the day the tokens move:

- `chat/checks/th/packlint.mjs:108` (`../../theme-tokens.css`, `../../../theme/nexus-tokens.css`)
- `home/registry-home.mjs:21,174` (`home-tokens.css`, `../theme/nexus-tokens.css`)
- `settings/checks/th/packlint-settings.mjs:13`
- `studio/checks/th4/packlint-studio.mjs:15,29,112` (`../../st4.css`, `../../studio-tokens.css`, `parts-*.json`, `nexus-tokens.css`)
- `patterns/checks/{registry,sheet-height}.mjs` and `theme/checks/fixtures/benign.mjs` (named by `git grep`; read at plan time which of them touch a moved path versus only a comment)

### 2.4 Mockups that link the moved files (20 HTML, plus comments)

20 HTML pages carry `<link rel="stylesheet" href="../theme/nexus-tokens.css">`, `theme-tokens.css`, `home-tokens.css`, `st4.css` or (settings/slice5c2) `../theme/pattern-tokens.css`: chat hooks1/slice1-4/toggles (6), home (1), settings slice1-5c2 (9), studio slice1-4 (4), system-surfaces/android/mockup (1), counted by `git grep -lE '<link[^>]*(...)\.css' -- docs/design`. ~30 other CSS/JS/md files name the paths in prose or `@import`-style comments only; the functional ones are the HTML links. `docs/design/studio/st4.css` is also Studio slice 4's own stylesheet (`studio/slice4.html` links it), so moving it also needs that link repointed.

### 2.5 Build, CI and config

- `vitest.config.ts:46`: `css.include` regex `/docs\/design\/.+\.css/` keeps Vitest from emptying `?raw` CSS. The new location must be added (or the moved CSS imports return `''`, which `tokens.ts`'s `required()` sentinel check turns into a load-time throw, so a miss fails loudly rather than silently).
- `.github/scripts/ci-relevance.sh` (`docs/design/*` is never light) and its test `ci-relevance.test.sh:30-31`, the `ci.yml` header comment, `.dockerignore:43-44` (`!docs/design` re-include for the validator bundle), `.github/codeql/codeql-config.yml` (ignores `docs/design/**`). After a tokens-only move the theme sheets, validator `.mjs`, fixtures and THEMING.md are still read by tests in `docs/design`, so `docs/design/*` stays non-light and `!docs/design` stays in `.dockerignore`: **no behaviour change**, comments get re-worded in stage 2. Moved files under `src/` are heavy-CI by the existing `src/*` rule. CodeQL: the moved CSS/JSON are not code it scans; no change.
- `.dockerignore` comment says the validator bundles tokens "from docs/design (src/ts/themePack/tokens.ts)": reword only.
- No `package.json` script, `scripts/`, `server/` or Tauri config references the moved files (`git grep` over those roots: 0 hits). Agents/Tools harnesses read `docs/design/<area>/themes/*.css` only (stays).
- Vite `?raw` + JSON import: no config change beyond the vitest regex; `pnpm check:dist` is a release check on the built output, so a missing token fails at build via the same sentinel.
- Packaging side: `src/styles/{nexus,home,studio,pattern}-tokens.css` already exist with **different content** (the app's runtime bindings of the registry; `diff -q` DIFF for all four). The moved reference files must not land in `src/styles` or they collide by name (MC-7662).

### 2.6 Theme-pack registries and shared files

`src/ts/themePack/registries/{home,popups,settings,settings4,settings5a,settings5b,studio}.ts` read `TOKEN_FILES` through `tokens.ts` (`rootOf('home/home-tokens.css')`). Only `home.ts` and `registries/studio.ts` name moved paths textually. Shared with parallel tickets: #207 (CHORE-739, restore chat sheet rules once a protected sheet ships, theme-pack check) and #231 (three leftover token swaps in the new screens): possible shared files are `src/ts/themePack/{tokens.ts,packRules.test.ts,registries/*}`, `src/styles/*-tokens.css`, and `docs/design/chat/theme-tokens.css` / `docs/design/*/themes/*.css` (#207 sheets, #231 tokens). `gh pr list --state open` showed no open PR touching `themePack|docs/design|src/styles` at 2026-12-04; stage 1 rebases on origin/main right before push and serializes on any of the files above if lane A reports a collision.

## 3. Mechanism (stage 1)

`git mv` the 11 files to `src/ts/themePack/reference/<area>/<file>` keeping each file's sub-path (`reference/chat/theme-tokens.css`, `reference/theme/nexus-tokens.css`, `reference/studio/{studio-tokens,st4}.css`, `reference/settings/theme-tokens.css`, `reference/home/home-tokens.css`, `reference/theme/pattern-tokens.css`, `reference/popups/overlay-tokens.css`, `reference/studio/parts-{shell,tgb,lte}.json`; the `checks/th/` segment of the JSON is dropped because it is no longer a check directory). Byte-identical (LF/CRLF preserved; `git mv`, no content edit) so every validator verdict, golden and `TOKEN_FILES` string is unchanged. Update the three `?raw` importers, the 11 tests, the 6 validator `.mjs` reads (one shared constant for the reference directory), the vitest css include, and the 20 mockup links (relative `../../../src/ts/themePack/reference/...`), plus the stale-comment fix.

### 2.7 Stale comment

`src/ts/themePack/registries/home.ts:209` and `docs/design/home/registry-home.mjs:171` say the locked alias tokens' "sources" a pack sets include `--nexus-danger-rgb`. Evidence: `home-tokens.css` (docs copy 96, 123, 149-151) derives `--home-danger-edge`, `--home-danger-edge-strong` and `--home-danger-text` from `--home-danger-solid`, `--nexus-danger` is `var(--home-danger-solid)`, and `--nexus-danger-rgb` appears in no Home token (`git grep` of `--nexus-danger-rgb`: Home theme sheets set it, no Home token reads it). The rewritten comment names `--home-danger-solid` (and `--home-danger` as the settable channel, `HOME_SETTABLE` line 185/150) as the source. The reconciliation with #109/#115 is the "false since" in the issue; stage 1 re-reads both to confirm before wording. The issue's second note, re-judging X7, X8 and tok-danger-on-canvas against production Home sheets if Home packs are enabled in production, is conditional and out of scope; it stays on the issue.

## 4. Risks

| Risk | Mitigation |
|---|---|
| A moved file loses a byte (CRLF/LF) and a golden or parity verdict shifts | `git mv` only; run `corpusGolden`, `parity`, `goldenPacks`, `bundledArchive`, `packRules`, `appThemeNames`; byte-compare `git diff -M --stat` shows 100% rename |
| A reference `.mjs` still reads the old path | The six reads are enumerated; parity/`readerDelegation`/`partValueRule`/`escapeRoute`/`schemeReads` import the `.mjs` and fail at module load |
| `?raw` of CSS returns `''` under Vitest | vitest.config css include; `required()` sentinel throws on empty |
| Production build (`pnpm build`, `check:dist`) loses a token | sentinel throws at module load; CI build and release check cover it |
| Mockup renders break | 20 link edits; a node script checks each `href` resolves (stage 1 acceptance) |
| Name collision with `src/styles/*-tokens.css` | destination is `themePack/reference/`, not `src/styles` |
| Merge conflict with #207/#231 | file list in 2.6; rebase before push |
| Theme-pack installer checks | judged against the same strings, unchanged; no pack-facing change, so none of the MC-3638 invariants moves |

## 5. Stages

| Stage | Scope | Tier | Gates |
|---|---|---|---|
| S1 move | git mv 11 files, repoint 3 importers, 11 tests, 6 `.mjs`, vitest config, 20 mockup links, stale-comment fix in `home.ts` and `registry-home.mjs` | **2** (the theme-pack validator's reference inputs and the build pipeline: a single point enforcing a security boundary, per Tier 2 "build pipeline" and the MC-912 enforcement-point rule; byte-identical rename is the mitigation) | designer plan, Gate 1, opus-reviewer (changed contract: validator reference inputs and verdict stability; failure: a token/part file silently differs and a hostile pack passes), Gate 2, CI |
| S2 docs sweep | re-word `ci.yml`/`ci-relevance.sh`/`.dockerignore`/codeql comments, THEMING.md and 20 `*.md` path mentions, `bundled/` and `goldens/` READMEs, AGENTS.md "docs/design/**" CI wording | **0** (docs and comments; no behaviour) | one independent review (doc-verifier), CI |

Optional S3 (not in scope, per MC-7660): move theme sheets, validators and THEMING.md so `docs/design` becomes mockups only; needs its own sizing (3 harnesses, ~21 tests).

Required tests for S1: regression reproducers (red on pre-move base): none, a move has no pre-fix defect; compatibility guards: the existing parity/golden/packRules/appThemeNames suites; one new guard test that every file under `reference/` equals the pre-move bytes recorded as sha256 in the test and that no `src` file imports `docs/design/**/*tokens.css` (mutant: re-add one such import, the guard fails).

## 6. Open decisions

None blocking. Settled: MC-7660, MC-7661. Session choices MC-7662 (destination, st4.css moves with the tokens). S3 (theme sheets and validators) is deferred by MC-7660; lane A may queue it as a separate ticket.
