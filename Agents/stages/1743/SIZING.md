# #1743 sizing (Tier 2), 2026-12-12

Stack in `src/ts/parser/parser.svelte.ts`: markdown-it (+sceneBreak plugin), katex (+css), highlight.js core (+css), postcss-selector-parser, @adobe/css-tools (not named by the issue; also leaves if style decode moves).
Eager importers of parser.svelte.ts: ~20; `risuChatParser` (CBS) is sync and hot (scripts, request, triggers, lorebook): it must stay eager. Only the renderer pieces can move, into a new module loaded by `import()`.

Synchronous renderer callers (cannot await without an API change):
- `trimMarkdown` (style decode -> postcss-selector-parser, css-tools) in a `$derived` in ChatBody.svelte:533 and `streamingSafe.ts:313`.
- `parseMarkdownSafe` (markdown-it + katex): characters.ts:530, previewSanitize.ts:68, PlaygroundDocs.
- `applyMarkdownToNode` (translator.ts:531,543).
Async callers: `ParseMarkdown` (renderHighlightableMarkdown, highlightBlock).

Proposed mechanism: move markdown-it/katex/hljs/selector-parser/css-tools + their CSS into `parserRender.ts`; `ParseMarkdown` awaits `ensureRenderer()` only when not yet loaded (no extra await once loaded, so #1874's single editDisplay pass and ReloadGUIPointer ordering are untouched). Sync callers use the loaded module and need a rule when it is not loaded yet:
  (a) they call a sync getter that throws -> unacceptable on the first chat open;
  (b) `trimMarkdown` is only reached after `ParseMarkdown` resolved for that text in chat (verify per caller), `parseMarkdownSafe`/`applyMarkdownToNode` callers are made to `await ensureRenderer()` first (API change in characters.ts export path and translator);
  (c) keep sync fallbacks: render escaped/plain text until loaded, then re-render (visible flash, product choice).
Chunk-load failure: alertError + retry, as in #1888..#1915 (eagerGraphKit test, fail on base).
CSS (katex.min.css, atom-one-dark) loads with the chunk: first message may flash unstyled math/code until the stylesheet applies; await it before first render.

Tier 2: designer plan + Gate 1; Opus reviewer at Gate 2 only if open path / ReloadGUIPointer order changes (not intended).
Owed device rows: Note 9 cold open and warm open of a chat.
