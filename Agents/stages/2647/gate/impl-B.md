STATUS: DONE (stage B implemented; localeParity red as expected; packBase environmental)

# iriui1 code B report (stage B, VN theme, plan r4)

## Changed files (all CRLF, matching the worktree)
- New: src/lib/SideChat/SideChatNovel.svelte, src/lib/SideChat/tests/SideChatNovel.svelte.test.ts.
- Edited: src/lib/SideChat/SideChatLayer.svelte (SideChatNovel import; header face only in chat view; two-button toggle `side-chat-view-chat` / `side-chat-view-novel` with aria-pressed, labels iris.chatView / iris.novelView, writing sideChatLayer.theme; banners and not-saved note moved to two snippets used by both views; body switches on theme; composer, picker, chip, close shared), src/ts/themePack/areaParts.ts (SIDE_CHAT_PARTS + side-chat-novel, -novel-sprite, -novel-text, literals), src/lang/en.ts (language.utility.sideChatNextLine "Next line"), src/lib/SideChat/tests/SideChatLayer.svelte.test.ts (T7 expects the chat-view parts: SIDE_CHAT_PARTS minus the three novel parts). No other file touched; styles.css untouched; no non-English locale.
- Layer state leaf already had `theme` (memory only, default 'chat'); reused. The toggle is two segmented buttons, not one flipping button.

## Design
Novel view: bgcolor stage; AssistantImage (live, tier 1, fade, size 320) of resolveAssistantImage(view, assistantRunStatus); bordered name plate (bg-darkbg, border-borderc, bold lg) over a darkbg/borderc text panel; the panel is a button that pages the latest assistant turn by splitSentences (tap pages; "Next line" hint while more; disabled on the last line); streaming shows live, unpaged, "waiting" while empty; failed and stopped lines shown; paging resets when the reply identity changes; ReminderCard + IrisTurnCards in a max-h-40 scroll strip for the latest settled saved turn; reply text by interpolation only. No emotion import (also guarded by a source test). Theme-token classes only; no gradient, no extra motion.

## Rows (SideChatNovel.svelte.test.ts, 9 tests; jsdom)
T28 toggle default chat / novel / back, aria-pressed; sprite thinking image during held send then done image. T29 one provider request per send, emotionDecision/emotionClassifier spies untouched, source has no emotion import. T30 markup literal (no img/script, no __pwn); sentence paging 3 lines, next hint gone and button disabled at the end; new reply restarts at first sentence; card strip holds the iris-proposal card. Extra C: all side-chat-prefixed parts of the novel view are in SIDE_CHAT_PARTS.

## Mutants (each applied to SideChatNovel.svelte, reverted byte-exactly; sha1 equal to the original after every run)
- M22 ('idle' sprite status): KILLED (sprite test).
- M23 (runEmotionDecision effect after settle + import): KILLED (T29 spy test and source guard).
- M24 (unpaged line): KILLED (paging test, restart test).
- M17b ({@html line}): KILLED (markup test).
Survived: none. Runner: scratch/mut.mjs.

## Verification
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: COMPLETED 12418 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS (same pre-existing warnings as stage A).
- `node node_modules/vitest/vitest.mjs run src/lib/SideChat`: 3 files, 57 tests passed.
- `vitest run src/lib/SideChat src/ts/themePack src/styles/tests src/lib/Utility/utilityEagerGraph.test.ts src/lib/appOverlayOrder.test.ts src/App src/lib/Utility src/ts/gui/rootAttributes.test.ts src/lang`: 262 files, 260 passed, 2 failed; 8792 tests passed, 7 failed, 24 skipped. Failures: localeParity (7 non-English locales, 10 new utility keys missing, expected until the translator runs) and packBase.svelte.test.ts file-level "Cannot find module '@tailwindcss/oxide'" (junction lacks the native module; environmental, same as stage A).
- `vitest run src/lib/ChatShell/chatPartsStable.test.ts src/lib/QuickChat src/lib/UI/Home`: 53 files, 830 tests passed.
- No EnvironmentTeardownError seen.
- CR counts after edits equal line counts in every touched file (en.ts 8425/8425, layer 404/404, novel 102/102, novel test 369/369, areaParts 193/193).

## Deviations / open issues
- Toggle is a two-button group rather than one button; a failed turn's capped Continue button exists only in the chat view (the novel view shows the error line; the user toggles).
- Header face is hidden in the novel view (the sprite replaces it) to avoid two live image claims.
- localeParity red until the translator adds sideChatNextLine and the 9 stage A keys to 7 locales.
- No visual/device check done (jsdom only); sprite size is a fixed 320 px box.
