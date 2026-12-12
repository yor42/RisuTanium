# #1743 stage handoff: lazy renderer stack (implementation, uncommitted)

Date 2026-12-12. Base origin/main addf9e414, branch `claude/1743`. The work is an uncommitted worktree diff; nothing is committed or pushed. This replaces the older "not built" handoff of 2026-12-11 (G1 was re-sized after #1745 and then built in a different shape, see MC-11150 to MC-11152 in `Agents/mc/1743.md`).

## Architecture

- `src/ts/parser/parserRender.ts` is a leaf chunk: markdown-it, katex, highlight.js helpers, postcss-selector-parser, @adobe/css-tools and sceneBreak (`renderers(markers)`, `renderKatexMathml`, `highlightBlock`, `scopeStyleSheet`). `parser.svelte.ts` keeps only CSS side-effect imports and holds no value import of those libraries.
- `src/ts/parser/rendererChunk.svelte.ts` holds the state: `ensureRenderer`, `loadedRenderer`, `rendererVersion`, `rendererFailure`, `RendererNotReadyError`, `RendererUnavailableError`, `isRendererUnavailable`, and test seams for the loader and reload.
- Failure (MC-11151): `ensureRenderer` raises one `alertConfirm(chatShellLoadFailed + ' ' + chatShellRetry)` (existing keys, no new key); confirm reloads through an injected seam, cancel leaves the failure sticky. Rows stay blank and never show raw text.
- Per-caller rules: `ParseMarkdown` checks the sticky failure at entry and awaits `ensureRenderer` conditionally before `encodeStyle`; `trimMarkdown` returns '' for the unloaded risu-style branch (reads `rendererVersion()`, no memo); `decodeStyleContent` calls `requireRenderer()`; `parseMarkdownSafe` and `applyMarkdownToNode` throw `RendererNotReadyError` unloaded; `postTranslationParse`, `translateHTMLUntracked` (DOM branch) and `exportChat` modes 2/3 ensure first; `previewEngineService` loads engine and renderer together; `PlaygroundDocs` wraps its list in `{#await ensureRenderer()}`; `ChatBody` treats an unavailable renderer as no result and records no cache entry.
- Bootstrap: the `unhandledrejection` handler ignores `RendererUnavailableError` (`preventDefault`, return) so no second alert appears.
- No Home-idle preload (MC-11152): the chunk loads on first use only.

## Changed files

New: `src/ts/parser/parserRender.ts`, `src/ts/parser/rendererChunk.svelte.ts`, plus tests (`rendererEagerGraph.test.ts`, `rendererChunk.test.ts`, `tests/parseMarkdownRendererLoad.test.ts`, `tests/trimMarkdownRendererLoad.svelte.test.ts`, `ChatBody.rendererLoad.svelte.test.ts`, `PlaygroundDocs.rendererLoad.svelte.test.ts`, `bootstrap.rendererRejection.svelte.test.ts`, `previewEngineService.renderer.test.ts`).
Changed: `parser.svelte.ts`, `ChatBody.svelte`, `translator.ts`, `characters.ts`, `previewEngineService.ts`, `PlaygroundDocs.svelte`, `bootstrap.ts`, `Agents/mc/1743.md`, and a preload-only change (`beforeAll(async () => { await ensureRenderer() })`) in 9 existing tests: applyMarkdownLiteralText, applyMarkdownOwnerDocument, sanitizerMultiRemoval, trimMarkdownForm, previewSandbox.svelte, previewSanitize, LongTextPreview.svelte, StudioDetail.charHtml.svelte, Chat.cardAnimationHold.svelte.

## Test results

- New tests all pass. The eager-graph test T1 failed on base (scratch extract of HEAD) and passes on the worktree. 19 scratch mutants were all killed by a repository test.
- Sweep of 330 test files touching the changed functions: 321 passed, 9 failed only because the chunk was unloaded; those 9 are the preloaded files above and each now passes run singly (16, 3, 6, 5, 32, 27, 20, 15 and 6 tests).
- `pnpm check` (8 GB heap): 11336 files, 0 errors, 9 pre-existing warnings.
- Not run: `pnpm build`, device.

## Owed device and build rows

- Note 9: cold open and warm open of a chat (renderer chunk loads on first use; compare with base for regression beyond noise).
- `pnpm build`: check `dist/index.html` modulepreload for katex and markdown-it (R4: shared deps could stay in the main chunk; T1 covers source edges only).

## Unresolved

- Gate 2 pending (opus-reviewer; security-boundary contract: DOMPurify on every output, nothing emitted while loading or on failure).
- `chatShellLoadFailed` and `chatShellRetry` exist in all 8 locales (Gate 2 F1). The copy reads chat-specific for the export and Playground callers (accepted, Gate 2 F2); the fallback is `alertError`. Gate 2 left optional test gaps (F4, F5) and noted that the stored mutant artifact is incomplete (F6), so the "19 mutants killed" figure is the coder's claim, not stored evidence. Gate 2 passed with editorial findings only.

## Next stage

Run Gate 2 on the worktree diff, resolve findings, run the owed build and Note 9 rows, then commit, push and open the PR with `Closes #1743`, turn Auto-fix on, and send lane A its single message.
