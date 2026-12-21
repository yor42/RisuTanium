[APPROVE]

## Summary
Delta (8720be850) removes data-part="modal-menu" from the menu div and retargets two tests. No findings.

## Evidence
- grep "modal-menu" across src: 0 matches, so no registry (POPUPS_PARTS/POPUPS_REACH) or test references it; the part census is unchanged because the div simply has no part. Menu items reuse existing modal-action (BookmarkList.parts test line ~148 documents the unnamed wrapper; its outline expectations pass).
- Ran (executed): popupsCriticalClosure, overlayVocabulary, overlayColourRoles, BookmarkList*, OverlayBack, Chat.messageEditor: 9 files / 184 tests pass. Also Chat.removeMessage, Chat.interruptedEdit, Chat.draftCaptureScenarios, keyListenersUnderAlert, dialogs.wholeReadQueue, Studio.mobileGui, escapeWalk: 11 files / 108 tests pass.
- messageEditor repro: still opens row B's more menu via aria-haspopup button, clicks the real menuitem.text-draculared (remove) in the sibling row while A is edited; the mutation path (removeBookmark -> bookmarkedMessages recompute) is the same as before. Selector is the menu's remove item (the only text-draculared menuitem), not rename.
- OverlayBack: selects `.ml-auto button[aria-label=close]`, which is the header modal-close button (BookmarkList.svelte line ~227), i.e. the surface's own close control, now position-independent.
- Menu themability: items keep data-part modal-action and token classes (bg-darkbg, border-darkborderc, text-textcolor, text-draculared, hover:bg-selected); colour-roles test passes. Only the menu container loses a part hook: EDITORIAL known-limitation (packs cannot target the container separately), no new guard per MC-3638.
- Consumers grepped by position/selector: none depend on the removed trash or index; wholeReadQueue finds the expand toggle by title.

## Findings
None.

## Limitations
Did not run full suite or pnpm check (not requested; CI is the full run). Scratch: none written.
