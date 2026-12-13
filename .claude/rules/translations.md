---
paths:
  - "src/lang/*.ts"
---

Load [ui-copy](../skills/ui-copy/SKILL.md) and follow the [copy workflow](../../docs/workflow/ui-copy.md) for writing, translation and review. Compare each locale directly with `en.ts` and check the actual UI and shared outcomes before editing.

Sonnet-coder owns English and call sites. Translator owns the named translation scope in ko, cn, zh-Hant, ja, vi, de and es (MC-058). The write guard covers all seven files in the session worktree, with exact grants elsewhere (MC-2750). Apply assigned Korean edits under the same rules as other locales. The maintainer may also correct translations. Preserve the maintainer's existing English and Korean edits.

Preserve key paths/order, interpolation expressions and function signatures, CBS/syntax tokens, HTML/code/URLs, escaping, newline/concatenation structure and line endings. Translation may move an interpolation for grammar but cannot change its expression.
Warnings and consent retain every consequence and full force. Translate ambiguous English faithfully and report the ambiguity or low-confidence wording; do not quietly fix product meaning.
Use named-file/key ownership and relevant key/interpolation parity plus type checks under [gates](../../docs/workflow/gates.md). No rule grants edits beyond the accepted brief.
