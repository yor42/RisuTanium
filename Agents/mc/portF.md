### MC-14460 — Hide All Images port: raw style blocks use the parse-free scanner and also hide cursor images, 2026-12-21

Kind: scope cut

- Tag: upstream, images, sanitizer. Question: upstream's `hideStyleSheetImages` parses with `@adobe/css-tools` (a value import); the fork keeps that package off the eager graph (rendererEagerGraph test). How does the eager `hideImages.ts` hide images in a raw `<style>` block?
- Decision (session, under MC-14273 "port upstream's final hide-images state"): `hideStyleSheetImages` always uses upstream's parse-free scanner; the parsed rule walk stays in the lazy `scopeStyleSheet` for `risu-style` bodies. The scanner is a superset of the parsed path, so a raw `<style>` also hides `cursor:url()` images, which the parsed path keeps (fail-closed).
- Deferred part: cursor parity with upstream inside raw `<style>` blocks; no follow-up issue, since hiding more is the safe side.
- Known limitation carried from upstream: an external `@import` stylesheet may itself load images. With Hide All Images on, every image-bearing message is memo-impure when image deferral is also on (the placeholder `src` makes the deferral hook read the size registry); this costs speed only.
- Applies at: `src/ts/parser/hideImages.ts`, `src/ts/parser/parserRender.ts` (`scopeStyleSheet`), `src/ts/parser/parser.svelte.ts`.
