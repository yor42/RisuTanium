### MC-14920 — Auto-suggest default prompt follows the conversation language, new default only

Kind: product ruling

Ruling 2026-12-22 (#2633, from #2448 Q3): the default auto-suggest prompt asks for the language of the conversation instead of English only (upstream 38ca749c7). Only the new default changes. A prompt already saved in `db.autoSuggestPrompt` or in a stored `botPresets` entry is never rewritten, and the upstream migrations 6696a0e5f and 9cf1f931a are not ported; saved data stays readable and unchanged (MC-350).

### MC-14921 — Auto-suggest chips take a full-width column layout and the chat quote colors

Kind: product ruling

Ruling 2026-12-22 (#2633): port the cosmetic layout and quote styling of upstream 899a8aef0 (one full-width row per suggestion, wrapping long text, quote and blockquote marks colored as in chat) and the insert-into-input icon and tooltip of 081431381 / 29d224428. The tooltip reuses the fork's existing `suggestionToInput` key, so no `en.ts` key is added.
