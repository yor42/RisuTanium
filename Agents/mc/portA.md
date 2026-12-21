# portA upstream port batch rulings (ticket session, 2026-12-21)

Batch A of the upstream triage (#2448): #2474, #2475, #2481, #2492. MC block 14320..14329 (14323..14329 unused). These two entries were settled inside the ticket session; the maintainer may overrule either.

### MC-14320 — Combine translation keeps block rules for text nodes: unwrap a lone paragraph instead of an inline render, 2026-12-21

Kind: product ruling

- Tag: parser. Question (triage T6, #2475): does `mdLiteral` lose a rule under upstream's `renderInline`.
- Finding: yes. An inline render skips every block rule, including the fork's scene-break rule, lists and blockquotes; a test (T-SB-9) pins the scene break for `applyMarkdownToNode`.
- Ruling: the text-node render keeps the block render and, only when the result is exactly one paragraph, uses the paragraph's content without the `<p>` wrapper (and its trailing newline). Several paragraphs, lists and scene breaks keep their blocks. Plain text that renders to itself no longer gets a wrapping `<span>`.
- Applies at: `applyMarkdownToNode` in `src/ts/parser/parser.svelte.ts`.

### MC-14321 — Nested Thoughts at the prompt-side sites: trailing newlines are stripped only where the old pattern stripped them, 2026-12-21

Kind: scope cut

- Tag: parser. Upstream 67e870d69 adds `stripTrailingNewlines` and passes it at the prompt builder in `sendChat` and at the OpenAI stream extractor. Before the port only the stream extractor's pattern consumed the newlines after `</Thoughts>`; the `sendChat` pattern did not.
- Decision: the option is ported, and used at the stream extractor only. `sendChat` keeps its current output (the newlines after a removed block stay), so the port changes nesting behaviour and nothing else there.
- Deferred: whether the `sendChat` prompt should also drop those newlines, as upstream does. Leftover for lane A to file if wanted; not opened here.
