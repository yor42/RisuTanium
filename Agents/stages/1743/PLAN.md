STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

Intended path: `Agents/stages/1743/PLAN.md` in worktree 1743. The write-ownership hook denied the designer's repository Write, so this file is the plan. The Orchestrator copies it into place.

## Summary
Move the third-party renderer code (markdown-it + sceneBreak plugin, katex, highlight.js use, postcss-selector-parser, @adobe/css-tools) out of `parser.svelte.ts` into a leaf chunk `parserRender.ts` that is loaded only by `import()`. A small eager state module `rendererChunk.svelte.ts` owns loading, a sticky failure state, the alert-plus-retry, and a test seam. `risuChatParser`, the sanitizer, fence assembly, style memo and purity logic stay in `parser.svelte.ts`, so the security logic barely moves.
`ParseMarkdown` starts the load at entry without awaiting it. It awaits only before `encodeStyle`, and only when the chunk is not loaded yet, so the asset and editDisplay passes run when they do on base, and a loaded chunk adds no await.
Each sync caller gets a rule. It is either reached only after a load (proven from source) or protected by an explicit `await ensureRenderer()` before it. If it is still reached unloaded, it never emits markup: `trimMarkdown` returns `''` and re-renders reactively, and `parseMarkdownSafe` and `applyMarkdownToNode` throw.
CSS (`katex.min.css`, atom-one-dark) stays eager, exactly where it is now. This means no flash and no change to cascade order.
Gate 2 is `opus-reviewer` (markdown render/sanitize path, a security contract: lane A ruling). Two product questions are open: the retry mechanism and its copy (O1), and idle prefetch (O2).

## Requirements and scope
- Issue #1743 (C3 + C9 of the #1744 audit): the renderer stack leaves the static graph from `src/main.ts`. Payoff is hygiene, memory and network, not the entry task (audit section 6, #1745). Perf bars are soft (MC-7895); safety and correctness bind.
- Unchanged: CBS `risuChatParser` stays eager and sync. Chat open, cold and warm, behaves as before: one editDisplay pass per row, the #1874/PR #1880 ShellMessageList rows effect and ReloadGUIPointer ordering. Once loaded, `ParseMarkdown` has no extra await.
- Out of the diff: `Chat.svelte`, `SideChatList`, `ShellMessageList.svelte`, `globalApi.svelte.ts`, `AlertComp.svelte`.
- Lane A rulings bind. Nothing unsanitized or half-rendered is emitted while the chunk loads. A load failure shows alert-plus-retry, never raw text or stale content. Sanitizer tests use jsdom and must fail with an identity sanitizer (MC-239).
- Out of scope: `highlight.js/lib/core` stays eager because `AlertComp.svelte` imports it statically (O3). No storage or format change (MC-175, MC-350 untouched).

## Approach and stages
Stage 1, the chunk and its state (one commit):
1. `src/ts/parser/parserRender.ts` (new leaf). It holds the markdown-it options and the three-instance factory (body of today's `getMarkdownRenderers`, including the break and fence rule overrides and `sceneBreakPlugin`), `renderKatexMathml(content)` (throws like katex), and `highlightBlock` moved verbatim (the hljs core and per-language `import()` calls, `language.error`). It also holds `scopeStyleSheet(text): string`: `css.parse`, then `decodeStyleRule`, then `css.stringify(compress)`; it throws on a parse error. It imports nothing from `parser.svelte.ts`, so there is no cycle.
2. `src/ts/parser/rendererChunk.svelte.ts` (new, eager, tiny). It holds `loaded: RendererModule | null`, an in-flight promise, `failure` (sticky) and a `$state` `version`. Its exports:
   - `loadedRenderer()`: sync, null if not loaded.
   - `rendererVersion()`: a reactive read.
   - `ensureRenderer()`: returns the in-flight or settled promise. On success it sets `loaded`, then `version++`. On failure it sets `failure`, reports once (O1) and rejects with `RendererUnavailableError`. Later calls reject at once, with no new import and no new alert, until the retry.
   - `RendererNotReadyError` and `isRendererUnavailable(e)`.
   - `setRendererLoaderForTests(loader | null)`: resets all state. Precedent: `setPreviewEngineForTests`.
   The alert is imported lazily (`await import('../alert')`), as in `loadSidebarPanel` and `loadWelcomeFlow`. It is a separate module so that the many tests that mock `parser.svelte` with fixed factories do not lose exports that ChatBody and the callers import.
3. `parser.svelte.ts`:
   - Imports: drop the value imports of markdown-it, katex, hljs, postcss-selector-parser, @adobe/css-tools and sceneBreak, and use `import type MarkdownIt` for the `renderMarkdown` parameter. Keep both CSS side-effect imports unchanged.
   - `getMarkdownRenderers()` becomes `requireRenderer().renderers()`. `requireRenderer()` throws `RendererNotReadyError` when nothing is loaded.
   - `renderMarkdown` calls `r.renderKatexMathml`. Its catch keeps today's semantics, because the throw comes only from katex.
   - `decodeStyleContent` calls `requireRenderer()` before its `try`, so a missing chunk can never become the "CSS ERROR" or `''` fallback. Only the `css.parse/stringify` part moves; the memo, purity marks, CBS and `returnCSSError` stay here.
   - `ParseMarkdown`: at entry, a sticky failure rejects before any script pass. Otherwise it reads `const pending = loadedRenderer() ? null : ensureRenderer()` (with a no-op `.catch` on a side branch, so there is no unhandled rejection) and runs the asset, editDisplay, inlay and thoughts passes unchanged. Then, immediately before `encodeStyle`, it runs `if (pending) await pending`. That covers every mode, including `back` and `pretranslate`, which need the style decode in `trimMarkdown`.
   - `postTranslationParse`: one conditional `ensureRenderer()` await at entry.

Stage 2, the callers (see the table): `ChatBody.svelte` (catch path only), `translator.ts`, `characters.ts`, `previewEngineService.ts`, `PlaygroundDocs.svelte`, plus the copy key (after O1).

Stage 3 (only if O2 says so): idle prefetch after first paint.

Sync-caller rules, checked against the source:

| Caller | Reached unloaded? (source) | Rule |
|---|---|---|
| `trimMarkdown` from the `ParseMarkdown` tail | No: it comes after the conditional await (new) | none |
| `trimMarkdown` in `streamingSafe.ts` `createToSafeHtml` | No: `sanitize` runs in the same closure after `await parser.ParseMarkdown(...,'notrim')` (`streamingSafe.ts:310-313`; `toSafeHtml` :238-240 sanitizes only `display()` output) | none |
| `trimMarkdown` in the `ChatBody` `$derived` (`ChatBody.svelte:533`) | Only through the `markParsing` catch, which returns raw `data` (:237-247). Every other `sanitizeInput` is a former `displayHtml` (:487-516), built from run results (`commitRun` :402-413), `SPINNER_HTML`, `''` or `chatBodyRenderCache` entries written only by runs | (a) Not loaded and the input holds `<risu-style`: return `''`, read `rendererVersion()`, kick `ensureRenderer()` (catch no-op), skip the memo lookup and store. The `$derived` then re-sanitizes in full after the load. Other inputs need only DOMPurify: unchanged, and no new dependency. (b) The `markParsing` catch: `isRendererUnavailable(error)` returns `''` at once, with no retries and no `chatParseFailed` alert |
| `parseMarkdownSafe` in `characters.ts` `exportChat` (:530) | Yes: an export can come before any chat render | In modes 2/3, `await ensureRenderer()` after the persona prompt (:484) and before `const db = DBState.db` (:485), so the existing owner/chat re-validation (:486-527) runs after the await. On rejection, return with no file and no task card |
| `parseMarkdownSafe` in `previewSanitize.ts` (:68) | Only through `previewEngineService` (`previewEngine.ts` is its only static importer) | `realLoader = () => Promise.all([import('./previewEngine'), ensureRenderer()]).then(([e]) => e)`. Its existing reset-on-failure and retry stay; test engines are unaffected |
| `parseMarkdownSafe` in `PlaygroundDocs.svelte` (:54) | Yes: Playground docs can open before any chat | Wrap the description list in `{#await ensureRenderer() then}…{:catch}{/await}`. The catch renders nothing; the alert comes from `ensureRenderer` |
| `applyMarkdownToNode` in `translator.ts` (:531, :543) | Yes: `translateHTML` has callers with no `ParseMarkdown` before them (export) | In `translateHTMLUntracked`, a conditional `await ensureRenderer()` at the start of the branch that builds the DOM and walks `translateNode`, before any node is written. A rejection propagates to the existing caller handling (ChatBody rule b) |
| `parseMarkdownSafe` / `applyMarkdownToNode` when unloaded anyway | — | Throw `RendererNotReadyError`. They never return unrendered, partially rendered or unsanitized text |

No caller needs an unavoidable product change, except the failure UI (O1) and the blank row on failure (inside lane A's ruling).

Failure (lane A): `ensureRenderer` reports once and the failure is sticky. A retry that may meet a failed chunk URL still cached as failed uses a reload, as in #1807 (`App.svelte:305-312`). Every `ParseMarkdown` consumer then sees a rejection: rows are empty, `{#await}` sites (Suggestion, MultiLangDisplay, alertMd) render nothing, and BackgroundDom logs (:110-112). Nothing shows raw text.

CSS ordering: both stylesheets stay static imports in `parser.svelte.ts`, which is eager. The main CSS bundle keeps its current order relative to app styles, user `customCSS` and theme packs. Moving them into the chunk would append a `<link>` after those at load time. That would invert equal-specificity cascades (a user's `.hljs {}` rule would lose) and flash unstyled math/code until the sheet applied. CSS is outside the measured JS closure (audit: "CSS is not in the table"). The only app override, `ShellMessage.svelte`'s `pre.hljs` rule, has higher specificity in either case.

## Expected files
New: `src/ts/parser/parserRender.ts`, `src/ts/parser/rendererChunk.svelte.ts`, and the tests below.
Changed: `src/ts/parser/parser.svelte.ts`, `src/lib/ChatScreens/ChatBody.svelte` (catch path only), `src/ts/translator/translator.ts`, `src/ts/characters.ts`, `src/ts/studio/longText/previewEngineService.ts`, `src/lib/Playground/PlaygroundDocs.svelte`, `src/lang/en.ts` + 7 locales (one key, from the translator, MC-058; localeParity), `Agents/mc/1743.md`, `Agents/stages/1743/STAGE_HANDOFF.md`.
Test-only preload: existing tests that call `trimMarkdown` with `<risu-style>`, or call `parseMarkdownSafe`, `applyMarkdownToNode` or `previewHtml` directly with no async caller before them, get `beforeAll(() => ensureRenderer())`. Candidates (raw 26 files call these APIs; the list is PARTIAL until run): `src/ts/parser/**` tests, `applyMarkdown*.test.ts`, `sceneBreak.render`, `stores.customCssAnchor`, `previewSanitize.test.ts`, `createToSafeHtml`/`streamingSafe.*`, `ChatBody.deferredImages`. Each such diff must be preload-only. No preload in `translateLiteralMarkdown.test.ts`, `characters.exportChatSanitize.test.ts` or the preview-service tests: they prove the callers' own ensure.

## Invariants and compatibility
- I1: once loaded, `ParseMarkdown` has the same awaits as on base. The editDisplay pass runs once per call, before the chunk wait (cold) and at the same point as on base. ShellMessageList, ReloadGUIPointer and `changeChatTo` are untouched.
- I2: no sync API returns markup built without the renderer. `trimMarkdown` returns `''`, and the other two throw.
- I3: a `''` from the unloaded branch is never memoized. The reactive read happens only in that branch (ChatBody's derived dependencies are unchanged on the normal path).
- I4: a chunk failure gives one report, a sticky state, no script pass after the failure, and no raw text.
- I5: the sanitizer configs, hooks, fence nonces and the `</style` escaping are unchanged. `scopeStyleSheet` matches the old decode output byte for byte (existing `trimMarkdownStyle`/`styleDecodeMemo` tests, with preload, are the guards).
- Compatibility: no persisted data, format or plugin API change. Card, module and preset rendering output is identical once loaded (MC-175).

## Acceptance scenarios
- A1: the static graph from `main.ts` contains no `markdown-it`, `katex`, `postcss-selector-parser`, `@adobe/css-tools`, `parserRender.ts` or `sceneBreak.ts`.
- A2: a cold first `ParseMarkdown` waits for the chunk after its script pass (exactly 1 editDisplay), then returns output equal to base, sanitized. A loaded call adds no microtask.
- A3: a cold ChatBody row shows the pending display, never raw, partial or style-less markup, until the chunk resolves; then the full render, with 1 editDisplay.
- A4: an unloaded `trimMarkdown` given style input returns `''`. It is not memoized and re-derives to the full output after the load.
- A5: unloaded `parseMarkdownSafe` and `applyMarkdownToNode` throw. Export, translate, preview and PlaygroundDocs wait and then render.
- A6: a chunk failure gives one alert with a retry. Rows are empty, not raw text. A later row makes no new import, alert or script pass. The retry reloads.
- A7: existing #1874 guards pass unchanged.

## Required tests
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 `src/ts/parser/rendererEagerGraph.test.ts` | A1 | regression reproducer, DESIGNED, NOT DEMONSTRATED as a repo test | Base `addf9e414`. Asserts: `reached` contains `ts/parser/parser.svelte.ts`; does not contain `ts/parser/parserRender.ts` or `ts/parser/sceneBreak.ts`; `['markdown-it','katex','postcss-selector-parser','@adobe/css-tools'].filter(p => packages.has(p))` `toEqual([])`. On base the last assertion fails, listing all four, and `sceneBreak.ts` is reached. Diagnostic, executed: a scratch replica of `eagerGraphKit` run on this worktree (`%TEMP%\d1743\walk.mjs`) printed exactly that. Confirm by running T1 on base before the fix | `eagerGraph()`, real source |
| T2 `src/ts/parser/rendererChunk.test.ts` | A6 | guard for a new contract (the base has no seam; mutants are the evidence) | n/a: a setup failure on base does not qualify | Loader seam. One import for N concurrent ensures; a failure rejects all of them, reports once and stays sticky (no 2nd loader call, no 2nd alert); a confirmed retry calls `location.reload` (spy); a cancelled retry does not; the alert module is mocked |
| T3 `src/ts/parser/tests/parseMarkdownRendererLoad.test.ts` (jsdom) | A2, I1, MC-239 | guard | n/a | Gated loader resolving to the real `parserRender`; `processScriptFull` mocked to count `editdisplay`. Before the release: 1 editdisplay, promise pending. After: `<strong>`, a `.chattext .x-risu-a` scoped `<style>`, no `onerror` from `<img src=x onerror=alert(1)>`. An identity DOMPurify mock must fail the `onerror` assertion |
| T4 same file | I1 tick budget | compatibility guard (passes before and after) | Runs on base: warm up with one `ParseMarkdown`, then count microtasks to resolution of a second call, with all script and asset mocks resolving at once; assert `<= N_base` (N recorded on base). If it is not deterministic over 20 runs, downgrade to diagnostic, report it, and rely on review for M2 | same |
| T5 `src/ts/parser/tests/trimMarkdownRendererLoad.svelte.test.ts` (jsdom) | A4, I3 | guard | n/a | Unloaded `trimMarkdown('<p>x</p><risu-style>hex</risu-style>', {memo:true})` returns `''`. A `$derived` over it, in `$effect.root`, shows the full scoped output after the release plus `flushSync`. A later `memo:true` call returns the full output. Non-style input gives the normal sanitize while unloaded |
| T6 same file | A5, I2 | guard | n/a | Unloaded `parseMarkdownSafe('**a**')` and `applyMarkdownToNode(textNode)` throw `RendererNotReadyError`, and the node is unchanged |
| T7 `src/lib/ChatScreens/ChatBody.rendererLoad.svelte.test.ts` (jsdom; harness from `ChatBody.sanitizeMemo`, but with the real `ParseMarkdown`) | A3, A6 | guard | n/a | Row text `**bold** <style>.a{color:red}</style>`. Cold, before the release: no `**bold**`, `<risu-style`, `<strong>` or `<style` in the body. After: full render, editdisplay = 1. Failure: body `''`, one renderer alert, no `chatParseFailed`; a 2nd row mounted afterwards adds 0 editdisplay and 0 loader calls |
| T8 existing `translateLiteralMarkdown.test.ts`, `characters.exportChatSanitize.test.ts`, plus new `src/ts/studio/longText/previewEngineService.renderer.test.ts` (real loader) | A5 | compatibility guards | Pass before and after; with no preload they kill M9-M11 | real parser |
| T9 existing `ShellMessageList.chatSwitch`, `ShellMessageList.parseCount`, `globalApi.changeChatTo` | A7 | compatibility guards (parser mocked; pass before and after) | n/a | unchanged |
| T10 `src/lib/Playground/PlaygroundDocs.rendererLoad.svelte.test.ts` (jsdom) | A5 | guard | n/a | Gated: no raw `**` before the release, `<strong>` after |
| D1 | device | diagnostic | n/a | Note 9 cold and warm chat open (owed rows), lease only, never the Fold 7; also `dist/index.html` modulepreloads without katex or markdown-it chunks after `pnpm build` |

## Mutants to kill
| id | mutant (breaks one rule) | must fail |
|---|---|---|
| M1 | `parser.svelte.ts` keeps a value import of `markdown-it` (or statically imports `./parserRender`) | T1 |
| M2 | `ParseMarkdown` awaits `ensureRenderer()` unconditionally | T4 |
| M3 | the await moves to entry, before the script pass | T3 (editdisplay count before the release) |
| M4 | the unloaded `trimMarkdown` decodes without the chunk (styles dropped, content shown), or `requireRenderer` moves inside the `decodeStyleContent` try | T5, T7 |
| M5 | the unloaded branch drops the `rendererVersion()` read | T5 (derived case) |
| M6 | the unloaded `''` is stored in the memo | T5 |
| M7 | unloaded `parseMarkdownSafe` returns `sanitizeMarkdownSafe(data)` | T6 |
| M8 | unloaded `applyMarkdownToNode` returns silently | T6 |
| M9 | the translator ensure is removed | `translateLiteralMarkdown.test.ts` |
| M10 | the `exportChat` ensure is removed | `characters.exportChatSanitize.test.ts` |
| M11 | the preview loader does not await the ensure | `previewEngineService.renderer.test.ts` |
| M12 | the failure is not sticky (re-import and re-alert) | T2, T7 |
| M13 | the ChatBody catch returns raw `data` on `RendererUnavailableError` | T7 |
| M14 | `ParseMarkdown` has no sticky check at entry (scripts run, then reject) | T7 (2nd row editdisplay) |
| M15 | DOMPurify `sanitize` as identity (MC-239) | T3 |
| M16 | the retry ignores the confirm or reloads on cancel | T2 |
Mutants run in scratch copies only; check Monaco `_patch__` afterwards.

## Risks and trade-offs
- R1: the first render of a session waits one chunk (local asset on Android; a fetch on Node-hosted). Soft perf (MC-7895); measured by D1, and O2 mitigates it.
- R2: up to about 26 test files may need a preload line. Reviewers check each is preload-only, and that the caller-proof files (T8) have none.
- R3: `exportChat` mode 3 gains one await before `clipboard.write`. The awaits already there (prompts, `translateHTML`) set the activation window; a local chunk is short.
- R4: Vite could keep a shared dependency in the main chunk. T1 covers source edges only, so D1's `dist` check is the bundle-level confirmation.
- R5: the hljs singleton is shared with AlertComp (one module instance), so language registration behaves as it does today.
- Trade-off: a blank row on failure, against raw text. Lane A ruled against raw text.

## Premises
- P1 REOPENED (`parser.svelte.ts:3,5,17,24-28,32`): stack imports; `getMarkdownRenderers` is already lazy (:58-108).
- P2 REOPENED: renderer use sites are only `renderMarkdown`, `highlightBlock`, `renderHighlightableMarkdown`, `parseMarkdownSafe`, `decodeStyleContent` and `applyMarkdownToNode`; CBS does not use them (git grep on `parser.svelte.ts`).
- P3 REOPENED: `sanitizeTrimmed` needs the chunk only when the input holds `<risu-style` (:1268-1269).
- P4 REOPENED: ChatBody `sanitizeInput` provenance (:402-413, :487-533, catch :237-247); `streamingSafe` ordering (:300-317, :238-240).
- P5 REOPENED: caller list from `git grep` of `src` non-test (COMPLETE for `trimMarkdown`/`parseMarkdownSafe`/`applyMarkdownToNode`/`ParseMarkdown`/`postTranslationParse`; namespace access via `parser.` is found only in `streamingSafe`). PlaygroundDocs and previewSanitize are not eager (scratch walk).
- P6 REOPENED: AlertComp imports `highlight.js/lib/core` statically (:25-26, :260-270); `ParseMarkdown` only for `type === 'markdown'` (:545-550).
- P7 REOPENED: precedents `loadSidebarPanel.ts`, `loadWelcomeFlow.ts` with `App.svelte:305-312` (reload retry), `previewEngineService.ts` (seam, reset on failure); `eagerGraphKit.ts` skips `import type` and `import()`.
- P8 REOPENED: no `manualChunks` in `vite.config.ts`.
- P9 INHERITED FROM SIZING: about 20 eager importers of `parser.svelte.ts`; owed device rows.
- P10 INHERITED (audit section 6): no entry-task ms payoff can be claimed.

## Open items
- O1 (product/copy; lane A settled "alert plus retry", not its form). Recommended: an `alertConfirm` with a new `rendererLoadFailed` key (draft: "Messages couldn't be displayed because part of the app failed to load. Reload to try again?"; wording per ui-copy). Confirm runs `location.reload()` without `markAppInitiatedReload`, so the beforeunload guard still protects unsaved work. The alternative, an in-page re-import, may hit a URL cached as failed (#1807 reasoning).
- O2 (perf product): idle prefetch of the chunk after first paint. Recommended: none at first. Add it only if D1 shows cold chat open on the Note 9 regressing beyond noise; it would be one silent, non-sticky call in `App.svelte`, which is outside this diff today.
- O3: `highlight.js/lib/core` stays eager through AlertComp. Recommended: accept, or open a follow-up to make AlertComp's `highlightJson` lazy.
- O4: the Orchestrator confirms that `ChatBody.svelte`, `PlaygroundDocs.svelte`, `translator.ts` and `characters.ts` are not held by another session.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\d1743\walk.mjs`: a scratch replica of the eager-graph walker (diagnostic; no repository writes).
- This file.

## Revision 1 (after Gate 1 r1 [REJECT], F1 substantive, F2-F5 editorial)

- F1: one central rule, not per-site catches. `src/ts/bootstrap.ts` `unhandledrejection` handler returns early (no `alertError`, `preventDefault`) when `isRendererUnavailable(event.reason)`; the failure was already reported once, sticky, by `ensureRenderer`. This covers every `{#await ParseMarkdown}` without `{:catch}` (Suggestion, MultiLangDisplay, AlertComp), StreamingView `render()` passes, `descriptionMarkdown`, ShellMessage `getTranslationCacheKey`, Chat.svelte and HypaV3Modal callers. `PlaygroundParser` keeps its own catch (shows its existing error text only inside that dev page; acceptable). The three `{#await}` sites render nothing on rejection (Svelte rethrows into the handler, which now ignores it). New test T11 (`src/ts/bootstrap.rendererRejection.test.ts`): dispatching an unhandledrejection with a `RendererUnavailableError` reason calls no `alertError`; any other reason still does. Mutants M17 (handler not suppressing; fails T11), M18 (suppressing every error; fails T11 second assertion). bootstrap.ts joins the changed-files list.
- F2: the ChatBody `markParsing` catch for `isRendererUnavailable` returns `undefined` and skips `record(...)`, so nothing is stored in `chatBodyRenderCache` and the row keeps its pending display state (the same state a row shows while a parse is pending; the single alert tells the user why). T7 asserts the cache has no entry for the row after failure.
- F3: A7 is labelled "guarded by T9 for the mocked ordering and by D1 (Note 9 cold and warm chat open) for the real one".
- F4: O1 resolved in favour of precedent and no new locale key: `ensureRenderer` failure calls `alertConfirm(language.chatShellLoadFailed + ' ' + language.chatShellRetry)`-style existing keys only if both are existing en.ts keys (verified at implementation); the confirm is not awaited before rejecting (rows stay pending); confirm runs an injected `reload` seam (default `location.reload`), cancel leaves the sticky failure. No new en.ts key, no locale change. If the existing keys do not read acceptably together, fall back to `alertError(error)` (the #1888-#1915 precedent) and tell lane A.
- F5: T1 is run on base and the red output attached to the PR; T4 may be downgraded to diagnostic as planned.
- O2 settled: no idle prefetch. O3 accepted: highlight.js core stays eager via AlertComp.
- Lane A: Gate 2 is opus-reviewer (security contract).
