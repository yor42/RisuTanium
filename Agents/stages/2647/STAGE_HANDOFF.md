# #2647 Iris v2 UI-1: side-chat layer, cards, markers, entries and VN theme: stage handoff

## Completed
- PR from branch `claude/iriui1` off origin/main 00b360957; `Closes #2647`, refs #2376, #2385, #2377.
- Plan: `Agents/stages/2647/PLAN.md` (designer revision 4). Sizing packet: `gate/sizing.md`.
- Gate 1 (opus-reviewer): r1 [REJECT] (F1, an empty side-chat draft lost its clear on re-entry), r2 [REJECT] (F6, the reuse check excluded a preparing send), r3 [EDITORIAL] (F10, F11 dispositioned in the plan's Open items). Reports: `gate/g1-r1.md` to `gate/g1-r3.md`.
- Gate 2: r1 [EDITORIAL] by opus-reviewer (F1-F8, no substantive finding; the reviewer's own mutants on the clear contract were killed), remediation applied, r2 [APPROVE] incremental re-check by a fresh adversarial-reviewer. Reports: `gate/g2-r1.md`, `gate/g2-r2.md`; implementer reports `gate/impl-A.md`, `gate/impl-B.md`, `gate/fix-g2.md`.

## Rulings (Agents/mc/iriui1.md)
- MC-15480 overlay host over the open chat; MC-15481 the chat's floating button opens the side chat, Home opens the general one, E8 keeps the button; MC-15482 Home hides side chats, History marks them; MC-15483 removed-group marker; MC-15484 one PR; MC-15485 (with amendment) the reading chip's clear, memory-only, lasting while that conversation stays open, with "Read X again"; MC-15486 emotion opt-in deferred to #2385 (scope cut); MC-15487 the Utility screen does not continue a side chat; MC-15488 view kept in memory; MC-15489 close only hides.

## Architecture
- `src/lib/SideChat/`: `sideChatLayerState.svelte.ts` (light leaf: shown, theme), `sideChatEntry.ts` (entries with dynamic engine imports; reuses the open side chat of the same key and assistant, preparing or not; refuses under the compact Quick Chat view), `SideChatLayer.svelte` (App-level lazy layer, inert chain, holds the Utility questions, back/Escape close), `SideChatReadingChip.svelte`, `SideChatNovel.svelte` (VN theme: status image via `resolveAssistantImage(view, assistantRunStatus(...))`, paged text by `splitSentences`, no emotion call).
- Engine (critical contract, app-data target of a run): `utilityConversation.sideChatTargetCleared` (memory), reset at both writers of `conversationId`, guarded setter `setSideChatTargetCleared`, required `targetCleared` input of `recordTargetOf`, read once in `runSendWith`'s synchronous target stretch.
- `sideChat.ts`: group subject carries `removed`. `IrisCard` type moved to the leaf `ts/iris/irisCardView.ts` (re-exported by `irisSession.svelte.ts`, so E8 can delete that file). `SIDE_CHAT_PARTS` in `areaParts.ts`; `src/styles.css` untouched.
- History marks side-chat rows and opens them in the layer; Home's recent Hybrid rows skip side chats; Home gets the general side-chat button; the Utility screen shows a notice and "Open side chat" for a side chat.
- 10 new en keys, all 7 locales (translator).

## Tests
- Every plan row written; all plan mutants killed (MF killed after Gate 2 F7). Base-red demonstrated for the DESIGNED rows (target rows fail by assertion on base; T16 and T17 per the coder runs).
- Gate 2 r1 reviewer run: 1029 files (1028 passed; `ChatShell.headerKeyboard.svelte.test.ts` times out locally also with base `ChatShell.svelte`; main CI is green) plus 602 importer files (reruns green); `pnpm check` 0 errors. Gate 2 r2: 72 files / 1250 tests passed.

## Unresolved / owed
- Visual evidence: see the PR body (PC production-build screenshots, synthetic data).
- Owed: a Note 9 row of the layer and novel view (synthetic data); D1 desktop timing of the layer and History with 500 side chats (soft bar).
- Notes for E8 (#2649): keep `iris.novelView`, `iris.chatView`, the `chat-iris-handle` part and the re-pointed button (MC-15481); decide the button on pages without Utility (it still opens the old sheet there); remove the `IrisCard` re-export with `irisSession`.
- Deviations accepted at Gate 2: leaf renamed for a Windows case collision; the "earlier" marker shows only for a saved open conversation; the novel view hides the header face; the capped Continue exists only in the chat view.

## Next
- Lane A merges. #2385 adds the emotion opt-in at the layer's settle point (MC-15486). UI-2 (#2375) rebases over `UtilityScreen.svelte` and `src/lang/*`.
