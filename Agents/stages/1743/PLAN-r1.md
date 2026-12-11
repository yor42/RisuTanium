STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

## Summary
- Decision: build it (not STOP). The plan moves `katex`, `markdown-it` (with linkify-it, mdurl, uc.micro, punycode.js and entities, unless another eager module shares them) and `postcss-selector-parser` off the eager graph. They go into one renderer-stack chunk, loaded by dynamic `import()` behind a tiny eager loader with a sync accessor.
- `ParseMarkdown` and `postTranslationParse` wait for the stack at their very top, but only when it is not loaded yet, so timing after the load is unchanged. Each of the four sync entry points gets a guarantee (its async caller waits first) or a defined fallback. Output is byte-identical (parity goldens).
- highlight.js core stays eager. `AlertComp.svelte` imports it statically for a sync template use, so moving the parser's copy alone saves 0 bytes (Q4).
- The CSS imports (katex, atom-one-dark) stay eager in `parser.svelte.ts`, so the cascade order is unchanged.
- Payoff premise: `vite.config.ts` has no `manualChunks`, no `build.modulePreload` and no rollupOptions (vite.config.ts:49-56; Vite 8.3.5). The moved packages have no other value importer outside tests. Byte payoff is an INFERENCE (about 8-10% of the entry task, soft bar MC-7895); diagnostic D1 measures it.
- Four open questions, each with a recommended option: Q1 what callers show when the load fails, Q2 the retry policy, Q3 the idle preload's alert, Q4 the scope note on highlight.js.

## Requirements and scope
- R1: No static import edge from the `src/main.ts` graph to `katex`, `markdown-it` or `postcss-selector-parser`.
- R2: Every render output is byte-identical to the base 7e0535e23 for the same input and DB flags. This covers `ParseMarkdown` in every mode, `postTranslationParse`, `parseMarkdownSafe`, `applyMarkdownToNode` and `trimMarkdown`.
- R3: DOMPurify still runs on every output, and nothing is emitted while the stack is loading. A load failure has one defined path (Q1, Q2) and never emits unsanitized markup.
- R4: `risuChatParser`/CBS and prompt building never need the stack. REOPENED: CBS `tex` only returns `$$..$$` (cbs.ts:2226-2233); `codeblock` only returns a placeholder tag (cbs.ts:2254). The stack is reached only from `renderMarkdown` (parser.svelte.ts:240), `highlightBlock`/`renderHighlightableMarkdown` (348, 537) and `decodeStyleRule` (1344).
- Out of scope: dompurify, AlertComp's hljs (Q4), yaml (G2 or G3 in the findings), and any change to persisted formats (MC-175, MC-223, MC-350, MC-774 untouched).

## Approach and stages
Single stage, one PR.

1. New eager `src/ts/parser/rendererStack.ts`. It may hold only `import type` lines for the moved packages.
   - `loadRendererStack(): Promise<RendererStack>` shares one in-flight promise. Its rejection rule is Q2.
   - `rendererStackLoaded(): boolean`.
   - `rendererStack(): RendererStack`, sync. It throws a named `RendererStackNotLoaded` error when the stack is absent.
   - `setRendererStackImporterForTests(fn | null)` follows the `setPreviewEngineForTests` pattern (previewEngineService.ts:9-26).
   - `preloadRendererStack()` is fire-and-forget and swallows the rejection.
2. New lazy `src/ts/parser/rendererStackImpl.ts`. It moves parser.svelte.ts:43-91 verbatim: the options, the `md`/`mdHighlight`/`mdLiteral` instances, the disable and `use(sceneBreakPlugin)` calls, the break-renderer wrap and the fence override. It also moves `styleSelectorProcessor` (1335-1342).
   - The fence override needs `FenceCapture` and `fenceStartMarker`/`fenceEndMarker` (332-343). They go to a small eager `src/ts/parser/fenceMarkers.ts` that both files import, so the parser and the chunk share one definition.
   - Exports `{ md, mdHighlight, mdLiteral, katex, styleSelectorProcessor }`.
3. Changes in `parser.svelte.ts`:
   - Drop the value imports at lines 3, 27 and 32, and type `renderMarkdown`'s `md` parameter through `import type`.
   - Keep lines 24-25 and 28 (hljs core plus both CSS files) eager.
   - `renderMarkdown`, `highlightBlock` (349, 525) and `renderHighlightableMarkdown` (558, 566) read instances through `rendererStack()`. `md.utils.escapeHtml` stays the escaper, for parity.
   - `ParseMarkdown`: `if(!rendererStackLoaded()) await loadRendererStack()` is the first statement, before `parseAdditionalAssets`. All modes are then covered, including 'back' and 'pretranslate', which reach `decodeStyleContent` through `trimMarkdown` (1102, 1110) without rendering markdown. A load failure rejects before any display script runs, so a retry runs no script twice.
   - `postTranslationParse` (1292) gets the same first statement.
4. Sync entry points, one disposition each:

| entry | callers (REOPENED by grep, non-test src, COMPLETE for the 4 names) | guarantee or fallback |
|---|---|---|
| `parseMarkdownSafe` (1320) | `characters.ts:530`, inside `exportChat`'s try (447-756) | `await loadRendererStack()` inside `exportChat`'s try, before the per-message parse and before any file write. A failure reaches the existing `alertError` at 751-756 and writes no file (the coder confirms the write comes after the parse). |
| | `previewSanitize.ts:68` `previewHtml`, called only from `LongTextPreview.svelte:110` through the loaded engine | `previewEngineService.ts:9` `realLoader` loads the engine and the stack together, so the engine counts as loaded only once both are. A stack failure becomes an engine-load failure, which goes through the existing failure path (14-20). |
| | `PlaygroundDocs.svelte:54` (`{@html}` in the template) | The list renders inside `{#await loadRendererStack()}`. Its `{:catch}` shows the description as plain text interpolation, which Svelte escapes (Q1). |
| `applyMarkdownToNode` (2286) | `translator.ts:531,543`, inside the async `translateNodeText` of `translateHTMLUntracked` (378) | `await loadRendererStack()` near the top of `translateHTMLUntracked`, when not loaded, before any request or DOM walk. Translation can run before any `ParseMarkdown` (the `translateBeforeHTMLFormatting` path, ChatBody.svelte:188-193). A failure rejects `translateHTML`, and the caller's existing error path applies. |
| `trimMarkdown` → `decodeStyleContent` (1383; only caller 1201) | `ChatBody.svelte:531`, `streamingSafe.ts:313`, `parser.svelte.ts:1110` | Guaranteed by reachability. `sanitizeInput` is always a former display (ChatBody.svelte:487-517): `ParseMarkdown` output, the in-memory render cache (only `ParseMarkdown` output; chatBodyRenderCache.ts:45, never persisted), `SPINNER_HTML` (holds `<style>`, not `<risu-style`) or raw `data` after 3 failed parses (245-246). `streamingSafe` sanitizes only after awaiting `ParseMarkdown` (310-313). Fallback when the stack is absent (only on the raw-data failure path): the existing `catch` (1414-1419) gives `fallback` '' or "CSS ERROR". It is not memoized, because only successes are stored (1404-1412), and `trimMarkdown` never throws. |
| `trimMarkdown` with no `<risu-style` | many | Does not need the stack (1179-1181). |

5. Preload, with no change to the user's first paint:
   - `preloadRendererStack()` runs on idle after Home mount (the HomeRoleplay pattern, HomeRoleplay.svelte:85-86, `requestIdleCallback` with a 2 s timeout).
   - It also runs on chat-screen mount (DefaultChatScreen.svelte, next to `startChatTokenPrewarm`).
   - The first `ParseMarkdown` loads the stack in any case. A Home description row (CharacterDescription.svelte:59-70) shows its plain text until then and on failure, which is existing behaviour.
6. Tests: see Required tests. The coder adds `beforeAll(() => loadRendererStack())` only to the test files that call a sync entry point directly. Candidates are the files counted by grep: applyMarkdownLiteralText, applyMarkdownOwnerDocument, previewSanitize, sanitizerMultiRemoval, trimMarkdownForm, trimPurifyInstance, sanitizeMeasure, focusRing, stores.customCssAnchor, hitMarks.producer, streamingSafe.sanitize, ChatBody.deferredImages, Chat.lightSurface and StreamingView.yields. The files named under Mutants as killers must NOT be preloaded. The `vi.mock(katex, () => ({}))` mocks in 18 test files stay harmless: the throw is caught at parser.svelte.ts:272, as today.

## Expected files
- New: `src/ts/parser/rendererStack.ts`, `src/ts/parser/rendererStackImpl.ts`, `src/ts/parser/fenceMarkers.ts`.
- Changed: `src/ts/parser/parser.svelte.ts`, `src/ts/translator/translator.ts`, `src/ts/characters.ts`, `src/ts/studio/longText/previewEngineService.ts`, `src/lib/Playground/PlaygroundDocs.svelte`, `src/lib/UI/Home/HomeRoleplay.svelte` (or another Home-mount site the coder shows is mounted on every Home), `src/lib/ChatScreens/DefaultChatScreen.svelte`.
- `src/lib/Others/AlertComp.svelte` changes only under Q1 option A, which adds a `{:catch}` to the markdown alert at 547-549.
- New tests: `src/ts/parser/tests/rendererStackGraph.test.ts`, `rendererStackParity.test.ts`, `rendererStackLoad.test.ts`. Plus the preload edits from step 6.
- No `en.ts` key unless Q1 picks a visible message. Option A needs none.

## Invariants and compatibility
- I-1 (R2): The stack module builds its instances from the same options, plugin order and rule overrides as parser.svelte.ts:43-91. Persisted keys derived from render output are unchanged. In particular, the LLM translation cache key is `ParseMarkdown` 'pretranslate'/'notrim' output (ChatBody.svelte:148-156, `getLLMCache`).
- I-2 (R3): No function returns markup derived from unrendered input while it waits. `ParseMarkdown` either resolves after the stack loaded or rejects. Every displayed string still passes `trimMarkdown`, `sanitizeMarkdownSafe` or `strictPreviewHtml`, exactly as today. DOMPurify stays a static eager import.
- I-3: Once loaded, there is no extra await on any path, because the await is guarded by `rendererStackLoaded()`. Ordering within ChatBody is already "latest run only" (`commitRun`, ChatBody.svelte:402-413), and concurrent waiters resolve on one promise. The pending display (spinner, last shown, cache) covers the wait exactly as it covers a slow parse today, so no new flicker state is added.
- I-4 (#1619 I-4): The lazy chunk has a failure path that leaves a usable screen (Q1, Q2). Vite 8.3.5's preload helper dispatches `vite:preloadError` when the dynamic import itself rejects (REOPENED: vite dist chunks/node.js:27077-27088). `src/main.ts:24-27` answers with a native alert ("server updated or network lost, please refresh"), so each failed attempt raises one alert. Q2 bounds the number of attempts.
- I-5: Cascade order is unchanged. Both CSS imports stay in `parser.svelte.ts`, which is still in the entry graph.
- I-6: `styleDecodeMemo` stores only successful decodes, so a "stack absent" fallback never becomes a cached CSS result.
- I-7: MC-175, MC-223, MC-350 and MC-774 are untouched. There is no storage, `.bin` or `.rtb` change.

## Acceptance scenarios
- S1: The production entry graph holds none of the three packages (T1, D1).
- S2: Render output is byte-identical for markdown, quotes in each `customQuotes`/`unformatQuotes`/`blockquoteStyling` mode, katex (valid and invalid), fenced code (a known language, an unknown one, none), the `{{codeblock}}` placeholder, `<style>` including `@media`, scene breaks, translation breaks, `applyMarkdownToNode` literal text with `$$` and `parseMarkdownSafe` with `forbidTags` (T2).
- S3: On a cold module with no preload, every async path renders correctly, and N concurrent calls trigger one import (T3).
- S4: 'back' and 'pretranslate' modes decode `<style>` on a cold module (existing trimMarkdownStyle.test.ts, T3).
- S5: A load failure follows Q1 and Q2. No unsanitized output, no display script runs, and the next attempt follows Q2 (T4).
- S6: Translator, chat export, Studio preview and PlaygroundDocs work on a cold module (T5-T8).
- S7: Sanitization is really asserted: with an identity sanitizer, T2's script/onerror rows fail (MC-239).

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1: walks the static graph from `src/main.ts` (`ts.createSourceFile`; `.svelte` `<script>` blocks; `src/` alias; skips `import type`, `export type` and `import()`; keeps `import {type X}`, since `verbatimModuleSyntax` is set, tsconfig.json:12). Asserts the reached bare packages exclude the three. Sanity rows: it reaches `dompurify` and `highlight.js` (via AlertComp), and does not reach `src/ts/drive/backuplocal` (dynamic only, main.ts:51), so the walker cannot be vacuous. | regression reproducer, DESIGNED, NOT DEMONSTRATED | 7e0535e23: the walk reaches parser.svelte.ts:3, 27 and 32, so the assertion fails and names `katex`, `markdown-it`, `postcss-selector-parser` | the real source tree |
| T2 | S2, S7: parity goldens, `// @vitest-environment jsdom`, stack preloaded | compatibility guard (passes before and after) | n/a. The goldens are captured on 7e0535e23 by running that base's own functions (MC-329, real producer). Inputs are written as a model or a card emits them: `{{tex::..}}` and `{{codeblock::lua::..}}` go through the real CBS, and styles are card-authored `<style>` | the inline input table plus golden strings |
| T3 | S3, S4: `vi.resetModules`, counting importer spy, no preload. `ParseMarkdown` 'normal', 'notrim', 'back' and 'pretranslate' equal the T2 goldens. Five concurrent calls give importer count 1. `parseMarkdownSafe` before load throws `RendererStackNotLoaded`. `trimMarkdown('<risu-style>…')` before load gives the fallback, and after load gives the CSS (memo not poisoned) | guard of the new ordering rule (no pre-fix base: the loader does not exist, and a missing-export failure does not qualify) | n/a; mutants M3-M6 and M9 prove it | importer seam |
| T4 | S5: the importer rejects. `ParseMarkdown` rejects with the typed error, a `processScriptFull` spy sees no call, and no string resolves. Then the retry rule of Q2: within the window no new import; afterwards the import is re-attempted and succeeds | guard of the new failure rule | n/a; M5, M10 | throwing importer, fake timers |
| T5 | S6: existing `translateLiteralMarkdown.test.ts` stays without preload, so `translateHTML` loads the stack itself | compatibility guard; kills M7 | n/a | existing |
| T6 | S6: existing `characters.exportChatSanitize.test.ts` stays without preload | compatibility guard; kills M8 | n/a | existing |
| T7 | S6: the real `previewEngineService` loader with the stack importer rejecting gives an engine-load failure; with it resolving, `previewHtml` works. Added to the existing previewEngineService/LongTextPreview tests | guard; kills M11 | n/a | importer seam |
| T8 | S6: existing `src/lib/Playground/fieldNames.svelte.test.ts` renders PlaygroundDocs after the await; a new row checks the `{:catch}` plain text (Q1) | guard; kills M12 | n/a | importer seam |
| D1 | S1: a real `vite build` with `TAURI_ENV_DEBUG=true` and `--outDir` under %TEMP%. Checks that no file in the entry's static closure (index.html modulepreload links plus the entry chunk's static imports) contains katex, markdown-it or postcss-selector-parser markers, and records the eager byte delta | diagnostic (implementation session, not CI) | base: markers present | build output |
| D2 | Optional, on a Note 9: cold-start entry task against the base | diagnostic, soft bar MC-7895 | n/a | synthetic profile |

These existing tests must stay green:
- All 53 in `src/ts/parser/**`. Most relevant: sceneBreak.render, fenceInert, fenceInert.load, trimMarkdownStyle, trimMarkdownForm, styleDecodeMemo, applyMarkdownLiteralText, applyMarkdownOwnerDocument, sanitizerMultiRemoval, trimPurifyInstance, sanitizeMeasure, assetSrcSanitize, parserModuleLoadTdz, parserFirstRunError.
- All 112 in `src/lib/ChatScreens/*.test.ts`. Most relevant: ChatBody.pendingDisplay, ChatBody.sanitizeTracking, ChatBody.streamingSanitize, ChatBody.scriptCache, ChatBody.deferredImages, ChatBody.streamingTranslate, Chat.lightSurface.
- `src/ts/chatShell/createToSafeHtml`, `streamingSafe.*`, `src/ts/translator/**`, `src/ts/studio/longText/*`, `src/lib/Studio/LongTextPreview`, `src/ts/globalApi.requestLogFence`, the AlertComp tests, and `pnpm check`.

## Mutants to kill
- M1: restore `import katex from 'katex'` in parser.svelte.ts. T1 must fail.
- M2: import `rendererStackImpl` statically from parser.svelte.ts or rendererStack.ts. T1 must fail.
- M3: drop the top await in `ParseMarkdown`. T3 'normal' row and trimMarkdownStyle.test.ts must fail.
- M4: move the await into `renderHighlightableMarkdown` only. trimMarkdownStyle.test.ts ('back') and T3 'pretranslate'/'back' rows must fail.
- M5: the loader keeps a rejected promise forever (or never keeps one, if Q2 picks a window). T4 must fail.
- M6: the loader does not share the in-flight promise. T3 importer-count row must fail.
- M7: no await in `translateHTMLUntracked`. T5 must fail.
- M8: no await in `exportChat`. T6 must fail.
- M9: the `decodeStyleContent` fallback is memoized. T3 memo row must fail.
- M10: `ParseMarkdown` on load failure returns unrendered `data` instead of rejecting (under Q1 option A). T4 must fail.
- M11: `realLoader` does not load the stack. T7 must fail.
- M12: PlaygroundDocs renders before the await. T8 must fail.
- M13: change one markdown-it option in `rendererStackImpl` (for example `typographer:false`). T2 must fail.
- M14: replace the trim purifier with an identity function. T2 sanitized rows must fail (MC-239).

## Risks and trade-offs
- First chat open with no idle preload yet (a fast tap right after boot): rows show their existing pending display for one chunk load. That is a local asset fetch on Tauri, plus a parse of roughly 300 KB minified (INFERENCE). Perf bars are soft.
- Hosted node server, redeployed or offline before the load: Vite's handler in main.ts shows a native alert per failed attempt, so Q2 must bound the attempts. Whether Chromium's module map refetches a failed URL on re-import is UNCERTAIN. If it does not, recovery needs a reload, which is what the alert already says.
- AlertComp keeps hljs core eager (Q4). The ticket title lists highlight.js; this plan saves its bytes only if the follow-up moves both users.
- `ParseMarkdown` callers with `{#await}` and no `{:catch}` (MultiLangDisplay.svelte:76, Suggestion.svelte:268, AlertComp.svelte:547) show nothing on load failure. Q1 decides which of them get a fallback.
- The walker in T1 is source-derived. D1 is the build truth; T1 is the CI-cheap proxy, protected by its sanity rows.

## Premises
- P1, REOPENED: the moved packages' only value importer in non-test src is parser.svelte.ts. sceneBreak.ts imports types only. AlertComp imports hljs. Command: grep of import and `import(` patterns over `src`.
- P2, REOPENED: vite.config.ts has no manualChunks, modulePreload or rollupOptions. package.json pins vite ~8.3.5.
- P3, REOPENED: the stack is reachable only through `renderMarkdown`, `highlightBlock` and `decodeStyleRule`. CBS never calls it.
- P4, REOPENED: the sync callers of `parseMarkdownSafe`, `applyMarkdownToNode` and `trimMarkdown` are those in the step-4 table (grep, non-test src).
- P5, REOPENED: the render cache is in-memory and holds only `ParseMarkdown` output.
- P6, REOPENED: Vite 8.3.5 dispatches `vite:preloadError` when the dynamic import rejects, and main.ts:24-27 alerts on it.
- P7, INHERITED FROM SIZING: byte sizes (katex 445 KB, psp 105 KB, markdown-it 93 KB, unminified) and the 8-10% payoff estimate (Findings 1732 §3).
- P8, INFERENCE, not checked: markdown-it's own dependencies (entities, linkify-it, mdurl, uc.micro, punycode.js) have no other eager importer. D1 settles it.

## Open items
- Q1, product or error behaviour: what users see when the stack fails to load.
  - A (recommended): `ParseMarkdown` rejects. Chat rows keep today's path: 3 retries, then `alertError`, then the raw text sanitized. AlertComp markdown alerts and PlaygroundDocs get a `{:catch}` that shows escaped plain text. MultiLangDisplay and Suggestion stay blank, as for any rejection today.
  - B: `ParseMarkdown` falls back to escaped text after display scripts.
  - C: A without the catch blocks.
- Q2, error behaviour: retry policy after a failed load.
  - (a) (recommended): reuse the rejection for a short window, then re-attempt on the next call. This bounds the native alerts during ChatBody's immediate 3 retries per row.
  - (b) re-attempt only on the next chat-screen mount.
  - (c) never re-attempt until reload.
- Q3, product: the idle Home preload can raise main.ts's native alert offline even if no chat is opened. Recommended: accept, because the message is accurate. The alternative is preloading on chat-screen mount only.
- Q4, scope: highlight.js stays eager in this PR (AlertComp's sync `highlightJson`). Recommended: accept. A follow-up from the G2 audit can move AlertComp's and the parser's hljs together.
- Artifacts: this file only. No repository writes, no scratch files, no build run.
