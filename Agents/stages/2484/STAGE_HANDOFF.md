# Stage handoff: T15 Hide All Images port (#2484), batch F

- PR: claude/portF (see the PR body; upstream hashes cf6aa9528 de37c3716 99daebe47 5b00e98a3 bc5ea34b0, merge 6e6229403).
- Decisions: MC-14273 (port final state), MC-14460 (scanner for raw style blocks, cursor hidden there).
- Changed: new `src/ts/parser/hideImages.ts`, `public/hidden-image.svg`, `src/styles.css`, `parser.svelte.ts`, `parserRender.ts`, `sanitizeMemo.ts` (theme variant key), `colorschemeCore.ts` (provider), `docs/wiki/HTML-Syntaxes.md`, tests (`hideImages.test.ts`, `colorscheme.hiddenImage.test.ts`, updated memo/ChatBody/trimPurify/sanitizeMemoInternals assertions).
- Evidence: red-before-green 16/16 on 61a0982e7; identity-sanitizer proof 26/61 fail; svelte-check 0 errors; targeted parser/gui/ChatScreens run green except the pre-existing ChatBody.translatorModuleWait failure (reproduces on the base). Gate 1 EDITORIAL, Gate 2 APPROVE.
- Unresolved: none for T15. Not ported: inlay options (e496e3c30, MC-14273). Repair-selector hardening (plan O1) judged out of scope at Gate 1.
- Next: lane A merges; T17 + #2501 is the second PR of batch F (own branch, Agents/mc/portF17.md).
