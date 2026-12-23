STATUS: PLAN READY; Gate 1 passed (round 3 [EDITORIAL], F10/F11 dispositioned below)

# #2647 Iris v2 UI-1: side-chat layer, cards, markers, entries, VN theme: stage plan, revision 4 (designer)

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\iriui1`, origin/main 00b360957. (r4) Source reads plus one existing test run (P30); the plan's own rows are not run. Paths relative to `src/` unless `Agents/`; lines as read on this base. (r3, F4) Self-contained: it carries every standing part of revisions 1 to 3 and depends on no other revision's text. "(r3)" and "(r4)" mark changed sections; r4 is a narrow revision for Gate 1 round 2 (F6-F9). Rulings: MC-15480..15489 (`Agents/mc/iriui1.md`), MC-15485 as amended 2026-12-23.

## Summary (r4)
- Stage A: an App-level side-chat layer over the open chat, character kept selected (MC-15480), driving the shared open state `utilityConversation` through E2b's `openSideChat`/`startFreshSideChat`. Entries: chat floating button (open character or group), Home button (general) (MC-15481); History marks and opens side chats, Home's recent Hybrid rows skip them (MC-15482). Header: face, name, built-in mark, subject and markers (MC-15483), assistant picker (MC-15370), reading chip with a clear button (MC-15485).
- Stage A0 (critical contract): memory-only flag `utilityConversation.sideChatTargetCleared`, one guarded setter, reset at both writers of `conversationId`, read once in `runSendWith`'s synchronous target stretch into `recordTargetOf`. A cleared character side chat sends with no target. No persisted change.
- (r4, F6) An entry whose side chat is already open (same key, side-chat assistant) only shows the layer, whether or not a send is preparing, for saved, unsaved-with-turns and empty drafts and for an earlier or read-only record of the pair, so the clear and a parked send survive close and re-tap. Row T37, mutants M33-M36.
- Stage B (same PR, MC-15484): VN novel view with the status image and no emotion call (MC-14716, MC-15486); view in memory (MC-15488).
- Gate 2: fresh opus-reviewer (MC-15485). No open product question.

## Requirements and scope (r3)
In scope (issue #2647; DESIGN `Agents/stages/2374/DESIGN.md` section 14 as amended by MC-15480..15489):
1. Side-chat surface over the open chat, character kept selected (MC-15480).
2. Entries per MC-15481/MC-15482; an entry over its already-open side chat only shows the layer (MC-15485 amendment; r3).
3. UI states: card states (`not-open` with the Open chip on tap only, `not-resident`, `changed`, `unusable`, `unknown`; MC-13892, MC-14711); removed-character/removed-group (MC-15483), earlier and built-in markers; "Start a fresh side chat" on `conversation-full` (DESIGN 8); picker (MC-14716: one side chat per character and assistant, switching back returns to the earlier one).
4. The `sideChatAssistantId` settings row next to the side-chat screen (MC-15370, `Kind: scope cut` of E2b deferring it here).
5. VN theme: status images, no extra model call (MC-13897, MC-14716, MC-15486); replaces the old Iris novel view (MC-15480); deleting `IrisModal`/`IrisSheet` stays with E8 (#2649).
6. Background/script cards keep the review flow (E4-T13, E4-T14 repeated on the Hybrid card component).
7. Close only hides (MC-15489); the Utility screen does not continue a side chat (MC-15487); view in memory (MC-15488).
8. Chip clear and the side-chat send-target clear (MC-15485 + amendment): flag, setter, `recordTargetOf` input, lifetime of the open conversation, "Not reading X"/"Read X again", buttons disabled while a reply runs.

Out of scope: emotion opt-in, its setting and hook (MC-15486, `Kind: scope cut`, #2385); E7 history display classes (#2646 unmerged); group producers beyond the floating button; deleting the old Iris shell (E8); read-aloud and used-memory rows in the layer; slash commands in the layer (plain text, as Quick Chat compact); `src/styles.css`; the Utility screen's reading binding (`appDataReading.svelte.ts`).

## Approach and stages

### Sizing findings resolved
- Host: a new layer (MC-15480); `utilityScreenMounts` (`lib/Utility/utilityGate.ts:20-22`) unchanged; its comment gains "or a layer over the screens (Quick Chat compact, the side chat) is shown" (`QuickChatCompact.svelte:44` already holds the questions).
- Seams: `readIrisCards` is `readIrisCardShapes`/`readIrisCard`, wrapped by `IrisTurnCards.svelte`, reused unchanged; no `pickAssistantEmotion`; `app_open_character` advertising unchanged (`advertisedFor.ts:70-83`, MC-15210).
- `sideChatEntry.ts` is the first production caller of `openSideChat`.
- `IrisCard` moves to type-only `ts/iris/irisCardView.ts`; `irisSession.svelte.ts` re-exports it.
- Cards only for saved conversations (`UtilityScreen.svelte:766`); an unsaved turn shows the existing `unsavedWhy`.
- Shared open state, no separate slot (judged too large by E2b, `Agents/stages/2642/PLAN.md:55`): entries go through the engine with its ask (`needsDiscardAsk`, worded `history.leaveConfirm`); every E2b way out of a side chat clears `sideChat` and the layer hides (I-L1). U2: the entry refuses while `compactLayerShown()` (`ts/quickChat/compactLayer.ts:7`); a Quick Chat chord leaves the side chat (E2b E3).

### Stage A0: side-chat target clear (critical contract; first part of dispatch A)
1. **State.** `UtilityConversationState` (`utilityConversation.svelte.ts:260-322`) gains `sideChatTargetCleared: boolean`, initial `false` (`:337-355`); doc comment: memory only, never in a record, false after every change of `conversationId`.
2. **Lifetime (r4).** Reset to `false` at exactly the two writers of `conversationId`: `clearOpenConversation` (`:1228-1240`; New, `startFreshSideChat`, three delete paths) and `openUtilityConversation` after its same-id return (`:2957-2959`), beside `:2997`. It survives in the same conversation: close and reopen by any route, further sends (first send keeps the id, `:1922-1924`), the History row of the open record (same-id return), and a re-tap of the chat or Home button, because the entry no longer calls the engine for its open side chat (stage A step 1), also while a send is preparing (r4, F6). This holds for saved, unsaved-with-turns and empty drafts. It ends with any other open (picker, switching back, fresh side chat, New, Quick Chat or Hybrid entry, delete, ordinary conversation) and on restart.
3. **Setter.** Export `setSideChatTargetCleared(cleared: boolean): boolean`: false and no write unless `sideChat` is `{kind:'key', key:{k:'character'}}`, `preparing` false and `runId` null; else writes, returns true. No await. Only the chip calls it.
4. **Rule.** `recordTargetOf(read, importedFromPresent, targetCleared: boolean)` (`conversations/sideChat.ts:77-92`): character key gives `{kind:'none'}` when cleared, else the character; all other branches ignore it (`rule` stays `rule`). Required parameter.
5. **Send.** `runSendWith` (`:1878-1881`) passes the flag in both branches, in the synchronous stretch after the stale check (`:1849-1854`) and before the first write (`:1909`). Cleared takes the `none` branch (`:1884-1885`): null target, no binding read, no `targetHeld`; a character read then asks. Continue uses the same stretch (`:2628`).
6. **Not mid-run (r3, F2).** Never passed as `targetHeld`, never re-read. The setter refuses while `preparing` (set before the first await, `:1784-1799`, `:1836`) or `runId` (`:2049`), so no tap changes the flag between Send and the read. A switch while a pre-send question is parked resets the flag; a round trip away and back passes the stale check (id, turn count, `savedAtStart`, binding: `:1849-1853`) and sends with `false`. That matches the amendment (another open ends the clear), and the chip already shows "Reading X", so I-L17 holds.
7. **Untouched.** `appDataReading.svelte.ts`, `AppDataReadingChip.svelte`, `appDataRun.ts`, schedules (MC-15487).

### Stage A (dispatch A, after A0)
1. **Light leaves (r4)** (eager graph; engine only through dynamic imports, as `hybridEntry.ts:44-47`):
   - `lib/SideChat/sideChatLayer.svelte.ts` (+): `$state({ shown: false, theme: 'chat' as 'chat' | 'novel' })`, `showSideChatLayer()`, `hideSideChatLayer()`.
   - `lib/SideChat/sideChatEntry.ts` (+): `sideChatKeyOfEntry(entry)` (character slot `{k:'character', id: chaId}`, `type === 'group'` slot `{k:'group', id: chaId}`, else null). `openSideChatEntry(key)` (r3), in order: (1) refuse while `compactLayerShown()`; (2) `sideChatAssistant()` (`assistantModel.ts:109-113`); none: `alertNormal(sideChatNoAssistant)`, no change; (3) **open-side-chat check (F1; r4, F6):** `getUtilitySideChat()` is `{kind:'key'}` with `sameSideChatKey(open.key, key)` (`conversationModel.ts:169-174`) and `utilityConversation.assistantId === assistant.id`: `showSideChatLayer()`, return `'opened'`, no engine call, whatever the saved state, turn count, read-only state or `preparing`. (r4) No `preparing` term: showing the layer changes no engine state, the setter and both chip buttons already refuse while preparing (A0 step 3, A16), and mounting the layer drains a parked pre-send question to it (I-L3); calling the engine instead would switch to `findSideChat`'s record (`openSideChat`, `openUtilityConversation` have no `preparing` guard, P29) or show a wrong `sideChatNoAssistant` alert; (4) else `openSideChat(key, id, leaveConfirm)`: `'opened'` shows the layer, `'refused'` the same alert, `'declined'` nothing. Never writes `selectedCharID`. `openChatSideChat()` (slot `DBState.db.characters[selIdState.selId]`) and `openGeneralSideChat()` go through it. `openSideChatRecord(id)` (History): `openUtilityConversation(id, leaveConfirm)`, show on `'opened'`.
2. **Layer** `lib/SideChat/SideChatLayer.svelte` (+): lazy via `lazySurface` like `loadQuickChatCompact` (`App.svelte:137`), mounted after the compact `{#if}` (`:368-372`) in the same `AlertInertScope`, before `overlay-host` (`:377`); chain `inert` (`:236`) becomes `quickChatCompact.view.shown || sideChatLayer.shown`.
   - Root: `role="dialog"`, `aria-modal`, `tabindex="-1"`, `fixed inset-0`, `z-index: var(--pattern-z-layer)`; `holdUtilityQuestions(alertConfirm)` at init; `registerBackHandler(backCloseHandler(...))` (pattern `IrisModal.svelte:170-180`); capture Escape with the guards of `compactController.svelte.ts:74-92` (not under `coversPage(alertStore.type) || taskShown()` or IME); `registerShell` while mounted. I-L1 effect: `sideChat.kind === 'none'` calls `hideSideChatLayer()`.
   - Header: `AssistantImage` of `resolveAssistantImage(view, assistantRunStatus(utilityConversation))`, `assistantLabel`, built-in mark (`isBuiltinIris`); subject from `sideChatSubjectOfKey(getUtilitySideChat(), DBState.db.characters)`; markers removed character, removed group, general, earlier (`findSideChatIn(readableConversations(), key, assistantId)?.id !== conversationId`, O(n)); close (`sideChatClose`); stage-B toggle.
   - Picker: `select` labelled `sideChatAssistantLabel` + `sideChatAssistantHint`, options `liveAssistants()`, disabled option when `!canStartHybrid(id)`, built-in text carries the mark, disabled while `runId !== null || preparing`. `openSideChat(key, B, leaveConfirm)` first; only on `'opened'` `setSideChatAssistant(B)`; else the select returns to the open assistant (I-L6).
   - Body: turns as `QuickChatCompact.svelte:150-165` (plain `{turn.content}`; waiting/stopped/failed lines), `ReminderCard` and `IrisTurnCards` under `UtilityScreen.svelte:766-769`'s condition, capped Continue, the three read-only banners.
   - Composer: local `$state` draft with `registerDraft` while not empty (`QuickChatCompact.svelte:64-73`), never `utilityDraft`. Send `sendUtility(utilitySelection.presetId, text, { surface: 'hybrid' })` (bound preset wins, `:1472-1473`); a refusal restores the text; `'conversation-full'` with a key shows `sideChatFull` and a `sideChatStartFresh` button (`startFreshSideChat(key, assistantId, leaveConfirm)`). Stop `stopUtility`.
3. **Reading chip** `lib/SideChat/SideChatReadingChip.svelte` (+), `data-part="side-chat-reading"`, header, both themes. Shown when the assistant `readsAppData`, key `{k:'character', id}` and `appDataTargetOfChaId(id) !== null` (`appDataReading.svelte.ts:31-36`; the send's check `:1883`). `fillLang` with `<bdi>` names as `AppDataReadingChip.svelte`. Not cleared: `appDataReading` + X button `appDataReadingClear` calling `setSideChatTargetCleared(true)`. Cleared: `sideChatNotReading` + text button `sideChatReadAgain` calling `(false)`. Both disabled while `runId !== null || preparing`. Derived only from the flag and the open key; never touches `bindAppDataReading`/`clearAppDataReading`.
4. **Engine, display only** `sideChat.ts`: pure `sideChatSubjectOfKey(read, slots)`, delegated to by `sideChatSubjectOf`; group subject gains `removed: !slots.some(s => s?.chaId === id)` (MC-15483).
5. **History** `ConversationHistory.svelte`: side-chat rows (`isSideChatRecord`) show a `sideChatMarker` badge instead of Hybrid, the subject (name, removed character, removed group, general, bare marker if unreadable) and `sideChatEarlier` (per drawn row, `findSideChatIn`); resume calls `openSideChatRecord(id)` (dynamic import) then `onopen`.
6. **Home**: `homeHybrid.ts:recentModeRows` skips `isSideChatRecord` before sort and slice. `HomeHybrid.svelte` header button `sideChatGeneralTitle` (Sparkles, `data-testid="hybrid-home-side-chat"`, no `data-part`) while `irisEnabled === true`, calling `openGeneralSideChat()` through `run()`.
7. **Chat button**: `ChatShell.svelte:1164`: `iris = irisEnabled ? (utilityVisible($pageStorageModeStore) ? () => void openChatSideChat() : () => { irisStore.open = true }) : null`; hosted web page keeps the old sheet until E8. `ShellFloatingButtons.svelte` gains `sideChat: boolean` (label `sideChatOpen`); part `chat-iris-handle` and CSS stay.
8. **Utility screen (MC-15487):** while `getUtilitySideChat().kind !== 'none'`, `sideChatElsewhere` + a `sideChatOpen` button (`showSideChatLayer()`) replace the reading chip, skill pin, composer, Send/Stop, Continue, Remind and Schedule; New stays.
9. **`IrisCard` leaf**; type imports in `IrisTurnCards.svelte`, `IrisProposalCard.svelte`; re-export in `irisSession.svelte.ts`.
10. **Parts** `areaParts.ts`: `SIDE_CHAT_PARTS` beside `QUICK_CHAT_COMPACT_PARTS` (`:186-187`): `side-chat`, `-header`, `-face`, `-subject`, `-marker`, `-reading`, `-turns`, `-input`, `-fresh`, and B `side-chat-novel`, `-novel-sprite`, `-novel-text` (all full literals). No `chat-`/`home-`/`studio-`/`modal-` prefix; not in the popups registry.
11. **`lang/en.ts`** keys below.

### Stage B (dispatch B, after A's targeted run): VN theme
- `lib/SideChat/SideChatNovel.svelte` (+) while `theme === 'novel'`; toggle reuses `iris.novelView`/`iris.chatView`, `aria-pressed`; memory only, default chat (MC-15488).
- Sprite: `AssistantImage` (`mode="live"`, `fade`, large) of `resolveAssistantImage(view, assistantRunStatus(...))`; not `Airisu.webp`.
- Text box: latest assistant turn split by `splitSentences` (`ts/iris/irisDialogue.ts:206`); tap or Enter pages (`sideChatNextLine`); streaming shows live, unpaged; text interpolation only; the latest saved turn's cards in a scrollable strip; chat view is the backlog. Shared composer. No import of `emotionDecision.ts`/`emotionClassifier.ts`.
- Visual (frontend-design; tokens win): full-height sprite over a `bgcolor` stage with a `darkbg`/`borderc` text panel; no gradient wash, ALL-CAPS eyebrow or card kit; name plate in the body face, larger weight; motion only `AssistantImage`'s 150 ms fade, respecting `rm`/low-power; theme-token classes only.

## Expected files
Serial writers: dispatch A (A0 then A; Opus coder for the critical contract), dispatch B, translator.
- New: `lib/SideChat/{sideChatLayer.svelte.ts, sideChatEntry.ts, SideChatLayer.svelte, SideChatReadingChip.svelte, SideChatNovel.svelte (B)}`, `ts/iris/irisCardView.ts`, new tests below.
- Edited: `ts/process/utility/utilityConversation.svelte.ts` (member, two resets, setter, two `recordTargetOf` calls), `conversations/sideChat.ts`, `App.svelte`, `lib/ChatShell/ChatShell.svelte`, `lib/ChatShell/ShellFloatingButtons.svelte`, `lib/UI/Home/HomeHybrid.svelte`, `lib/UI/Home/homeHybrid.ts`, `lib/Utility/ConversationHistory.svelte`, `lib/Utility/UtilityScreen.svelte`, `lib/Utility/utilityGate.ts` (comment), `lib/Utility/IrisTurnCards.svelte`, `lib/Others/IrisProposalCard.svelte`, `ts/iris/irisSession.svelte.ts`, `ts/themePack/areaParts.ts`, `lang/en.ts`, edited tests below; maybe mocks in `ts/gui/rootAttributes.test.ts` (F5). Translator: `lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`.
- Not touched: `src/styles.css`, `conversationModel.ts`, `appDataReading.svelte.ts`, `AppDataReadingChip.svelte`, `mcp/appdata/*`, every persisted path, codec and `.bin`/`.rtb` writer.

### en.ts keys (`language.utility`; ui-copy checked; translator adds 7 locales, MC-058)
Reused: `sideChatAssistantLabel`, `sideChatAssistantHint`, `sideChatGeneralTitle`, `sideChatRemovedCharacter`, `sideChatEarlier`, `sideChatStartFresh`, `sideChatFull`, `appDataReading`, `appDataReadingClear` (`en.ts:6529-6530`), `manager.assistantBuiltinMark`, `history.leaveConfirm`; B `iris.novelView`, `iris.chatView`.
New A (9): `sideChatOpen` "Open side chat"; `sideChatMarker` "Side chat"; `sideChatRemovedGroup` "Removed group chat"; `sideChatUnnamed` "Unnamed"; `sideChatClose` "Close side chat"; `sideChatElsewhere` "This side chat continues in its own view."; `sideChatNoAssistant` "No side chat assistant can start a chat. Add a persona to it in the assistant manager."; `sideChatNotReading` "Not reading {name}"; `sideChatReadAgain` "Read {name} again". New B (1): `sideChatNextLine` "Next line".

## Invariants and compatibility (r4)
- **I-L1** The layer shows only while the open state holds a side chat; it hides itself when `sideChat` becomes none.
- **I-L2 (r4)** A side chat enters the open state only through `openSideChat`/`startFreshSideChat` or an explicit `openUtilityConversation(id)` (E2b I11(a)). An entry over the open side chat of its own key and the side-chat assistant changes no engine state and only shows the layer, whether or not a send is preparing. The entry refuses while the compact layer shows (U2).
- **I-L3** While mounted, the layer holds the Utility questions; a question parked before mount drains to it.
- **I-L4** Closing never stops a run or changes the open state (MC-15489).
- **I-L5** No entry writes the selection; only the Open chip, on a tap (MC-13892).
- **I-L6** The pointer is written only after a successful picker open.
- **I-L7** Reply and proposed text reach the DOM only by text interpolation (I10).
- **I-L8** The Utility screen never continues a side chat (MC-15371, MC-15487).
- **I-L9** No new persisted member, root key or format; flag and view are memory-only; `sideChat.ts` stays DBState-free.
- **I-L10** `App.svelte`, `ChatShell.svelte`, `HomeHybrid.svelte` import only the two light leaves.
- **I-L11** Every `data-part` is a literal; the layer's parts are exactly `SIDE_CHAT_PARTS`, none in `CHAT_PARTS`; `styles.css` unchanged.
- **I-L12** No refusal of plugin-added providers (MC-14640).
- **I-L13** The VN theme makes no model call of its own.
- **I-L14** The clear lives only in `sideChatTargetCleared`, written only by the guarded setter and the resets at both writers of `conversationId`; it is false in any conversation but the one it was set in.
- **I-L15** A send reads the flag once, in the synchronous target stretch; afterwards it never removes or adds a run's target.
- **I-L16** Flag false: every target is E2b's (A6 of `Agents/stages/2642/PLAN.md`). Flag true: only a character key changes, to none; `rule` and the Utility binding never.
- **I-L17** The chip shows "Not reading X" exactly when the next send has no target because of the clear (same flag, same `appDataTargetOfChaId`).
- MC-175, MC-223, MC-774: `.bin`/`.rtb` unchanged. MC-350: no storage change, no migration.

## Acceptance scenarios (r4)
- **A1.** X selected, Iris on: the floating button opens X's side chat with the side-chat assistant; X stays selected; a field card for X shows Apply and no Open chip; Apply writes.
- **A2.** A second tap returns to the same side chat; picking B opens B's own and writes the pointer; picking A returns to A's earlier one; a declined ask writes nothing.
- **A3.** A group chat opens `{k:'group'}`; Home's button opens the general side chat.
- **A4.** `conversation-full` offers "Start a fresh side chat" (same key and assistant; full record unchanged).
- **A5.** Markers: removed character, removed group, general, earlier, built-in.
- **A6.** History marks and opens side chats in the layer; Home's recent Hybrid rows never list one.
- **A7.** A History-opened side chat of X with nothing selected shows the Open chip; a tap selects X, the layer stays.
- **A8.** Close, Back, Escape hide without stopping a reply; Escape under an alert does nothing.
- **A9.** New, a Quick Chat entry or deleting the open side chat hides the layer.
- **A10.** With the compact layer shown, the entry refuses.
- **A11.** The Utility screen over a side chat has no composer, only "Open side chat".
- **A12.** Markup in a reply or background proposal creates no element; background cards need Show more, then the tick.
- **A13 (B).** The novel view shows thinking then done images, pages the reply, keeps cards reachable; one model request per send.
- **A14.** "Reading X"/"Clear X"; after the clear "Not reading X"/"Read X again" and the next run has no target (X's chat asks); "Read X again" restores it.
- **A15 (r4).** The clear stays while that side chat stays open: close and reopen by the chat button, Home button, History row or the Utility screen's "Open side chat", for saved, unsaved-with-turns and empty drafts, and further sends. A re-tap while a send is preparing with its pre-send question parked (layer hidden) shows the layer on the same conversation with the clear kept, no alert, and the parked question drains to the layer; the send is not made stale by the tap. It ends when another conversation opens (picking B, switching back to A's earlier one, a fresh side chat, New, delete, a Quick Chat entry, an ordinary conversation) and on restart.
- **A16.** During a running or preparing send both chip buttons are disabled; the run keeps its starting target.
- **A17.** Group, general, unreadable and trashed-X side chats show no chip; ordinary conversations follow the selection.
- **A18 (r3, trade-off).** After "Start a fresh side chat" on a full record, close and re-tap return to the fresh draft, not the full record.
- **A19 (r4, F7, trade-off).** A side chat of X with the side-chat assistant that the user opened from History stays open on re-tap of the chat button: an earlier writable record of the pair stays (not `findSideChat`'s newest writable one), with its clear kept; a read-only record of the pair (`readOnlyReason` `req`, `turn-id`, `role`) also stays, shown read-only. The picker, New or History leave it; no softlock, and no send runs there, so the flag cannot matter.

## Required tests (r4)
Base for every R row: 00b360957. "mutant-only": the row needs a module or export the base lacks; its red evidence is the named mutant (an import or missing-export failure is not evidence). "Seam": the test writes `utilityConversation.sideChatTargetCleared` (or `preparing`) directly, as tests write `mode`; on base the proxy accepts and the engine ignores it, so a base failure is an assertion failure. Component rows: `// @vitest-environment jsdom`. Records: `newConversationRecord` with `sideChatOf` via the store writer, `openSaved` (`ts/process/utility/tests/sideChatTarget.svelte.test.ts:111-120`) or the codec round trip of `IrisTurnCards.svelte.test.ts`; cards from `createIrisCardSink` over `snapshotProposal` (MC-329). Target rows read `app_read_chat` inside the request (`readChatDuringSend`, `:98-109`): target gives the chat text, none `REFUSAL`. New files: `lib/SideChat/tests/{sideChatEntry,SideChatLayer,SideChatNovel}.svelte.test.ts` ("entry", "layer", "novel"), `lib/Utility/tests/UtilityScreen.sideChat.svelte.test.ts`, `lib/UI/Home/HomeHybrid.sideChat.svelte.test.ts`, `App.sideChat.svelte.test.ts`. "target" is `sideChatTarget.svelte.test.ts`.

| id | scenario | class | pre-fix base / expected failure | fixture / file |
|---|---|---|---|---|
| T1 | `sideChatKeyOfEntry`: character, group, undefined (A1, A3) | R | mutant-only (M1) | entry |
| T2 | entry with compact shown: refused, engine not reached, layer hidden, id unchanged (A10) | R | mutant-only (M2) | real `compactLayer` / entry |
| T3 | no side-chat assistant: alert, no change; persona-less pointer, no open side chat: `'refused'` + alert (A1) | R | mutant-only (M3) | assistants as `builtinIris.svelte.test.ts` / entry |
| T4 | entry for X: key X, pointer assistant, layer shown, `selectedCharID` unchanged; second entry after the first send keeps the id (A1, A2) | R | mutant-only (M4) | harness of `lib/Utility/tests/sideChatEntries.svelte.test.ts` / entry |
| T5 | over an ordinary unsaved conversation with turns: confirm false no change; true opened (A2) | R | mutant-only (M4) | entry |
| T6 | `openGeneralSideChat` gives general; `openSideChatRecord` shows only on `'opened'` (A3, A6) | R | mutant-only (M13) | entry |
| T7 | `data-part` set equals `SIDE_CHAT_PARTS` (cards excluded) incl. `side-chat-reading`; none in `CHAT_PARTS`; dialog, aria-modal, z-index (I-L11) | C | new component; guards the list | layer |
| T8 | header: built-in mark only for `BUILTIN_IRIS_ID`; name; removed character; removed group; general; earlier (A5) | R | mutant-only (M12) | layer |
| T9 | hides after New, an accepted `enterQuickChatConversation`, delete of the open record (A9) | R | mutant-only (M5) | layer |
| T10 | mounted holds the questions; unmounted releases; a parked cap question drains to the layer (I-L3) | R | mutant-only (M6) | `PARKING_PROMPTS` as `UtilityWaiting.svelte.test.ts` / layer |
| T11 | close, `dispatchBack()`, Escape hide; held send keeps `runId` and id; Escape under a covering alert does not (A8) | R | mutant-only (M7) | held send as `hybridFlip.svelte.test.ts` / layer |
| T12 | picker: B gives B's draft and pointer B; A returns A's saved id; A unsaved with turns + confirm false: unchanged (A2) | R | mutant-only (M8, M9) | two assistants / layer |
| T13 | `conversation-full`: offer, same key and assistant, full record canonical-equal; `'empty'` no offer (A4) | R | mutant-only (M10) | `LIMIT_MIN` as E2b-T12 / layer |
| T14 | X selected: no Open chip, Apply writes; selection -1: chip, one `changeCharOrAlert(X)`, layer stays (A1, A7) | R | mutant-only (M11) | `characterPick` mocked / layer |
| T15 | `sideChatSubjectOf`/`OfKey`: group no slot `removed:true`, slot `false`; character unchanged; draft = saved (A5) | R | DESIGNED, NOT DEMONSTRATED: base gives `{kind:'group', id:'x'}`, failing `toEqual({..., removed:true})` | `conversations/tests/sideChat.test.ts` |
| T16 | `recentModeRows`: 6 ordinary + 3 newer side chats give 5 ordinary rows, no side chat (A6) | R | DESIGNED, NOT DEMONSTRATED: base lists side chats first | `lib/UI/Home/homeHybrid.test.ts` |
| T17 | History marker and subject; removed and earlier rows; ordinary row none (A6) | R | DESIGNED, NOT DEMONSTRATED: base has no marker, query null | `lib/Utility/tests/ConversationHistory.svelte.test.ts` |
| T18 | History resume of a side chat shows the layer and calls `onopen`; ordinary row does not (A6) | R | mutant-only (M13) | ConversationHistory |
| T19 | Utility screen over a side chat: no `utility-input`, notice, button shows the layer; ordinary keeps the composer (A11) | R | first half DESIGNED, NOT DEMONSTRATED (base renders `utility-input`); tap mutant-only (M15) | UtilityScreen.sideChat |
| T20 | chat button: Utility visible calls `openChatSideChat`, label "Open side chat"; not visible `irisStore.open`; Iris off none (A1, A3) | R | mutant-only (M16) | `ChatShell.irisHandle.svelte.test.ts`, `ShellFloatingButtons.svelte.test.ts` |
| T21 | Home general button only with `irisEnabled`; tap calls `openGeneralSideChat` (A3) | R | mutant-only | HomeHybrid.sideChat |
| T22 | turn `<img src=x onerror="window.__pwn=1"><script>x()</script>`: no element, literal text, no `__pwn` (A12) | C | new component; killed by M17 | layer |
| T23 | E4-T13 on `IrisTurnCards`: after Show more no `iframe`/`script`/`style`, literal text (A12) | C | passes before and after; killed by M18 | `IrisTurnCards.svelte.test.ts` |
| T24 | E4-T14: tick and Apply gating, short background enables the tick (A12) | C | passes before and after; killed by M18b | same |
| T25 | chip: "Reading X"/"Clear X"; tap: flag true, "Not reading X"/"Read X again"; tap: false. Held send: disabled, click leaves the flag. Reads off, general, group, trashed X: no chip. Clear in A, pick B: "Reading X"; pick A: "Reading X" (A14-A17) | R | mutant-only (M19, M31, M32) | two assistants, held send / layer |
| T26 | `App.svelte` order (after compact, before `overlay-host`); chain inert while shown | C / R | order a guard; inert mutant-only (M20) | `lib/appOverlayOrder.test.ts`; App.sideChat like `App.quickChat.svelte.test.ts` |
| T27 | no static path from the entry reaches `SideChatLayer.svelte` (I-L10) | R | mutant-only (M21) | `lib/Utility/utilityEagerGraph.test.ts` |
| T28 (B) | toggle shows `side-chat-novel`; sprite `'thinking'` during a held send, `'done'` after; toggle back (A13) | R | mutant-only (M22) | novel |
| T29 (B) | one provider request per send; emotion modules never called (A13) | R | mutant-only (M23) | mock provider as `sideChatSend.svelte.test.ts` / novel |
| T30 (B) | markup creates no element; paging; card strip (A12, A13) | R | mutant-only (M24, M17b) | novel |
| T31 | `recordTargetOf`: character + true none, + false character; group/general/unreadable + true none; non-imported `none` + true `rule`; `importedFrom` + true none; existing rows `:131-136` gain `false` | R | DESIGNED, NOT DEMONSTRATED: base ignores the third argument, so the character key + true returns the character and `toEqual({kind:'none'})` fails; the `rule` row passes on base (guard half) | `conversations/tests/sideChat.test.ts` |
| T32 | (a) fresh X draft, Bob selected, seam true: `REFUSAL`, again after the record exists; (b) saved Bob side chat, Alice selected: `REFUSAL`; (c) `openSideChat(sameKey, sameAssistant)` on the open saved pair: `'opened'`, `REFUSAL`; (d) setter true: `REFUSAL`, false: X (A14, A15) | R | (a)-(c) DESIGNED, NOT DEMONSTRATED: base returns `ALICE-MSG`/`BOB-MSG`, failing `toBe(REFUSAL)`; (d) mutant-only (M25, M29) | target |
| T33 | no leak, seam true in X/A then: New with Bob reads Bob; `startFreshSideChat` reads X; `openSideChat(key, B)` onto B's saved one reads X, back to A's reads X; `openSideChat(key, C)` with no record reads X; delete then fresh reads X; another saved X side chat reads X; `enterUtilityMode('hybrid')` with Bob reads Bob (A15, A17) | C | passes before and after; killed by M27, M28 | target |
| T34 | setter: false, no write for no side chat, general, group, unreadable, `preparing` (seam), held `runId`; true on an idle character side chat; false resets (A16) | R | mutant-only (M29, M30) | held send / target |
| T35 | (a) seam true at start, false inside the request: `REFUSAL`; (b) false at start, true inside: X (A16, I-L15) | (a) R, (b) C | (a) DESIGNED, NOT DEMONSTRATED: base returns X's chat; (b) passes before and after, killed by M26 | target |
| T36 | ordinary record with seam true follows the selection; the Utility binding with seam true stays the target (I-L16) | C | passes before and after; killed by M24b | target |
| T37 (r4) | entry over the open side chat (A15, A18, A19). (a) X selected, no saved pair: `openChatSideChat()` makes an empty draft; setter true; `hideSideChatLayer()`; `openChatSideChat()`: `'opened'`, layer shown, same id, flag true; a send gives `REFUSAL`; layer file: chip "Not reading X". (b) same over the saved pair and an unsaved pair with turns: flag true. (c) full record, "Start a fresh side chat", hide, entry: still the fresh draft. (d) X's side chat with C opened from History, pointer A: entry opens A's, flag false. (e) general open: chat entry opens X's; X's open: Home entry opens general. (f) (r4, F6) setter true, then seam `preparing` true (the setter refuses once it is set), layer hidden: (i) an empty X draft with no saved pair; (ii) the empty fresh draft D after "Start a fresh side chat" on a full saved record F of X/A. In both, `openChatSideChat()` returns `'opened'`, the layer shows, `conversationId` is unchanged (D, not F), the flag stays true and `alertNormal` is not called. Optional (iii), layer file: a `PARKING_PROMPTS` question parked while hidden (fixture of T10) drains to the layer the entry mounts. (g) (r4, F7) X/A has an earlier saved record E and a newer writable N; E opened from History, setter true, hide, entry: still E, flag true. A read-only record of X/A (`req: ['future']`, as a newer build writes it, built like `peerConversationDrop.svelte.test.ts`'s take) opened from History, hide, entry: still that record | R | mutant-only (M33-M36): `sideChatEntry.ts` is absent on base; (b) is a guard half that also passes under M33. (r4) (f) is the F6 regression evidence: under M36, the r3 design, (ii) switches to F with the flag false and (i) returns `'refused'`, alerts and leaves the layer hidden (DESIGNED, NOT DEMONSTRATED until the coder runs M36) | real engine, two assistants, target request harness / entry, layer |
| L1 | localeParity over the 10 new keys | C | passes after the translator | existing |
| D1 | desktop timing: layer and History with 500 side chats + 200 ordinary records | D | lower bound (i9) | scratch outside the repository |

Pre-report run (coder, then Gate 2) (r4): `pnpm exec vitest run src/lib/SideChat src/lib/Utility src/lib/QuickChat src/ts/quickChat src/lib/ChatShell src/lib/UI/Home src/lib/Others src/ts/iris src/ts/process/utility src/ts/process/mcp/appdata src/ts/themePack src/styles/tests src/lang src/lib/appOverlayOrder.test.ts src/lib/keyListenersUnderAlert.svelte.test.ts src/ts/process/sendEagerGraph.test.ts src/ts/gui/rootAttributes.test.ts src/lib/ChatScreens/ChatScreen.packCanvas.svelte.test.ts src/lib/UI/MainMenu.hybrid.svelte.test.ts`, plus `src/App.*.svelte.test.ts`, every other test file that imports or reads a changed path, and `pnpm check`; CI stays the full run. The DESIGNED rows (T15-T17, T19 first half, T31, T32(a)-(c), T35(a)) are run once on 00b360957 in a scratch copy outside the repository before the fix, with the failing assertion recorded; until then DESIGNED, NOT DEMONSTRATED. (r4) Vitest loads in this worktree now (Gate 1 round 2: two side-chat files, 32 of 32; P30's run: `utilityPrompt.test.ts`, 19 of 19), so these base runs can be done.

## Mutants to kill (r4)
| id | mutant | must fail |
|---|---|---|
| M1 | group slot gives a character key | T1 |
| M2 | no `compactLayerShown()` refusal | T2 |
| M3 | no alert, or `defaultAssistant()` for `sideChatAssistant()` | T3 |
| M4 | layer shown on any result | T5 (T4 for a selection write) |
| M5 | no I-L1 self-hide | T9 |
| M6 | no `holdUtilityQuestions` | T10 |
| M7 | close calls `stopUtility` or New | T11 |
| M8 | pointer written before `openSideChat` | T12 |
| M9 | picker calls `startFreshSideChat` | T12 |
| M10 | fresh offer on every refusal, or with the pointer's assistant | T13 |
| M11 | Open chip regardless of selection, or its tap hides the layer | T14 |
| M12 | group `removed` always false | T15, T8 |
| M13 | History resume uses plain `openUtilityConversation` | T18, T6 |
| M13b | Home filter after `slice`, or removed | T16 |
| M14 | History marker reads `importedFrom` | T17 |
| M15 | Utility screen keeps the composer | T19 |
| M16 | chat button keeps `irisStore.open` where Utility shows | T20 |
| M17 / M17b | reply via `{@html}` in chat / novel | T22 / T30 |
| M18 / M18b | proposal via `{@html}`; Show more skips `markFullOpened` | T23 / T24 |
| M19 | chip keeps local `cleared`, or uses `clearAppDataReading` | T25 |
| M20 | chain not inert while shown | T26 |
| M21 | static import of the layer in `App.svelte` | T27 |
| M22 | bundled image or `'idle'` sprite | T28 |
| M23 | `runEmotionDecision` after a settle in the novel view | T29 |
| M24 | novel view unpaged | T30 |
| M24b | clear applied to the `rule` branch | T31, T36 |
| M25 | `recordTargetOf` ignores `targetCleared` | T31, T32 |
| M26 (r3, F3) | flag read late as `targetHeld: () => !utilityConversation.sideChatTargetCleared` | T35(b) |
| M27 | no reset in `clearOpenConversation` | T33 |
| M28 | no reset in `openUtilityConversation` | T33 |
| M28b | reset before the same-id return | T32(c) |
| M29 | setter accepts while `preparing` or `runId` | T34 |
| M30 | setter accepts a non-character key | T34 |
| M31 | chip buttons enabled during a held send | T25 |
| M32 | chip for group/general, or with a null `appDataTargetOfChaId` | T25 |
| M33 (r4) | entry always calls `openSideChat` | T37(a), T37(c), T37(g) |
| M34 (r3) | check ignores the assistant | T37(d) |
| M35 (r3) | check ignores the key | T37(e) |
| M36 (r4, F6) | the check falls through while preparing (adds `&& !utilityConversation.preparing`, the r3 design) | T37(f)(i), T37(f)(ii) |

Not required (r3): (1) F3: M26's "re-read at registration" variant is dropped: registration (`:2181`) precedes the request (`:2498`), so T35 cannot reach it, and through the setter it is equivalent (refused once `runId` is set, `:2049`). (2) F2: reading the flag before `prepareSend`'s await is not equivalent: on the A0 step 6 round trip it sends with no target while the chip shows "Reading X". It fails closed, and a killing row needs a parked pre-send question plus two opens during `preparing`; recorded as an accepted limitation for Gate 2.

## Risks and trade-offs (r4)
- **R1** Shared open state: a side chat replaces an ordinary Utility conversation (with the engine's ask) and close does not restore it (MC-15489); a separate slot was judged too large.
- **R2** The Utility screen under a History-opened layer shows the same side chat without a composer (MC-15487); its New leaves the side chat.
- **R3** No read-aloud, used memory, slash commands, usage or compaction controls in the layer; the Iris sheet had none.
- **R4** Hosted web page keeps the old sheet until E8, which decides its button.
- **R5** E8 must keep `iris.novelView`/`iris.chatView`.
- **R6** Earlier checks O(n) per render, O(50 n) per History page; D1 measures; Note 9 a soft bar.
- **R7** Card Apply under an inert chat: Studio History and save marks unchanged (DESIGN I6).
- **R8** About 1,050-1,250 source and 1,600 test lines over about 24 files plus 7 locales; one PR (MC-15484).
- **R9 (r4)** Changed-contract failures: (a) chip "Not reading X" while the run targets X (I-L15/I-L17; T31, T32, T37(a); M25, M26, M33); (b) a clear leaking into another conversation, or into `rule` (I-L14/I-L16; T33, T36; M24b, M27, M28); (c) a clear lost while the same side chat stays open, so X is read unasked (I-L2; T37; M33), including a re-tap while a send is preparing that would switch records and make the parked send stale (r4, F6; T37(f); M36).
- **R10** No mid-run clear: buttons disabled while a reply runs, as the amendment rules (the Utility chip's `targetHeld` drop, `appDataRun.ts:143-163`, is not used).
- **R11** Switching assistants and back restores reading, as ruled.
- **R12 (r3, F1 trade-off).** Closing a fresh draft made by "Start a fresh side chat" and re-tapping returns to that draft, not the full record (A18). E2b's A14 behaviour (`openSideChat` re-offers the full record over an empty same-pair draft, `:3031-3056`) stays for every other caller: the picker and the entry's fall-through. The full record stays in History.
- **R13 (r4, F6, F9).** The check does not re-test `canStartHybrid`: a draft whose assistant lost its last persona shows the layer instead of the `'refused'` alert, and its send behaves as an open unsaved side chat with turns does today. The send path has no persona check: `canStartHybrid`'s only send-path caller is `setUtilityMode` (`:612`); `prepareSend` refuses only an assistant that is gone, unreadable or being deleted (`:1467-1470`), takes the persona from `sendPersonaOf` (`:1333`), and a blank persona is left out of the system message (`utilityPrompt.ts:20`; P30). Display-level.
- **R14 (r4, F7 trade-off).** A re-tap keeps a History-opened earlier or read-only record of the pair open (A19) instead of E2b's move to `findSideChat`'s newest writable record or a fresh draft. The earlier-record case is what the amendment asks (the clear survives a re-tap). The read-only case leaves the user on a read-only view; the picker, New and History still leave it. Gate 1's optional `utilityConversation.readOnly === null` term (restores E2b's move for read-only) is not adopted: one condition and one mutant more for a case with no send and no flag effect. The Orchestrator may fold it in (one term in step 1(3), one row in T37(g), the read-only half inverted).

## Finding dispositions (r4)
Gate 1 round 2, `%TEMP%\risu-b715\iriui1\g1-r2.md` ([REJECT]). F1-F5 ACCEPTED by that round; not reopened.
- **F6 (SUBSTANTIVE): ADDRESSED** by the verdict's suggested closure. The `!utilityConversation.preparing` term is dropped from stage A step 1(3) and from I-L2; R13's second sentence is removed. The entry over the open side chat of its key and the side-chat assistant now changes neither `conversationId` nor `sideChatTargetCleared` and shows no alert, whether or not a send is preparing; mounting the layer drains the parked question (I-L3). Source reopened (P29): `openSideChat` (`:3035-3056`) and `openUtilityConversation` (`:2953-2961`) have no `preparing` guard, and `startFreshSideChat` refuses while preparing (`:3012`), so the r3 fall-through was wrong in both branches the verdict names. T37(f) inverted into a positive row over (i) an empty X draft with no saved pair and (ii) the fresh draft after a full record, with the optional parked-question drain as (iii); M36 redefined as "the check falls through while preparing", killed by T37(f)(i) and (ii). A0 step 2, A15, R9(c), Summary changed accordingly.
- **F7 (EDITORIAL): ADDRESSED.** The earlier-record and read-only-record re-tap cases are named in A19 and R14 next to A18/R12, covered by the new T37(g) (killed by M33). The optional `readOnly === null` term is not adopted, with the reason in R14; it stays available to the Orchestrator.
- **F8 (EDITORIAL): ADDRESSED.** The stale "vitest cannot load" Environment item is replaced (Open items, pre-report paragraph), and the "replace PLAN.md" and Artifacts lines now name r4.
- **F9 (EDITORIAL): ADDRESSED** by tracing the source and running the existing test. "Its send refuses as today" was wrong and is withdrawn: R13 now says the send behaves as an open unsaved side chat with turns does today, citing `:612`, `:1467-1470`, `:1333` and `utilityPrompt.ts:20`. Execution: `pnpm exec vitest run src/ts/process/utility/tests/utilityPrompt.test.ts` from the worktree, exit 0, 1 file, 19 of 19 passed, including "a blank persona is omitted" (`utilityPrompt.test.ts:71-74`); output at `%TEMP%\risu-b715\iriui1\scratch\r4-utilityPrompt.txt`. The test covers the prompt assembly only, not a full persona-less side-chat send; the remaining steps are read from source.
- Advisory (F7's optional term): not adopted (R14).

## Finding dispositions (r3)
Gate 1 round 1, `%TEMP%\risu-b715\iriui1\g1-r1.md` ([REJECT]).
- **F1 (SUBSTANTIVE): ADDRESSED** by the reviewer's primary closure: the entry's open-side-chat check (stage A step 1, item 3): same key, side-chat assistant (r3 also required no send preparing; dropped in r4 under F6); only shows the layer, for saved, unsaved-with-turns and empty drafts; chat and Home entries both use it. A0 step 2 and A15 reworded, I-L2 amended, trade-off in A18/R12, R row T37 with M33 (always `openSideChat`; killed by T37(a)/(c)) and M34-M36. The ruling-amendment alternative is not taken.
- **F2 (EDITORIAL): ADDRESSED.** A0 step 6 states the round trip passes the stale check and sends with `false`, consistent with the amendment and I-L17; the equivalence claim is withdrawn ("Not required" (2)).
- **F3 (EDITORIAL): ADDRESSED.** M26 is the `targetHeld` variant only, killed by T35(b); the other variant is dropped with its reason.
- **F4 (EDITORIAL): ADDRESSED.** This file inlines every standing part of revisions 1 and 2 (stages A0, A, B; I-L1..I-L17; A1..A18; T1..T37, L1, D1; M1..M36; R1..R13; P1..P28); the superseded r1 statements (engine untouched, no critical contract, read-only chip, old M19, sonnet routing) are gone. STATUS is PLAN READY. Former Q7 and Q8 removed: settled by the MC-15485 amendment (`Kind: product ruling`, 2026-12-23) as recommended.
- **F5 (EDITORIAL): ADDRESSED.** The five paths and all of `src/styles/tests` are in the pre-report run, plus every other test that imports or reads a changed path.
- Advisory A1 (early capture): not adopted; it would send with no target while the chip shows "Reading X", breaking I-L17, and the amendment ends the clear on any other open.
- Advisory A2: not adopted here; Open items.
- R10's `targetHeld` alternative: closed by Gate 1 under the amendment.

## Premises (r4)
- **P1-P10** REOPENED in revision 1 on this base: Utility mounts only with no character selected (`utilityGate.ts:20-22`); Quick Chat compact is lazy, App-level, inert chain, holds the questions (`App.svelte:137`, `:236`, `:368-372`; `QuickChatCompact.svelte:44`), newest-wins host (`utilityPromptHost.ts:9-25`); `openSideChat`/`startFreshSideChat` (`utilityConversation.svelte.ts:3011-3056`), record key copied on open (`:2997`), mode entry leaves a side chat (`:2860-2879`), bound preset (`:1472-1473`), `conversation-full` (`:721`); no group `removed` (`sideChat.ts:70-72`), `findSideChatIn` O(n) (`:19-33`); `IrisTurnCards` selection re-read and chip gate (`IrisTurnCards.svelte:45-69`, `:158`), `IrisCard` at `irisSession.svelte.ts:90-94`; `recentModeRows` unfiltered (`homeHybrid.ts:45-59`), History resume (`ConversationHistory.svelte:90-95`); chat button `ChatShell.svelte:1164`, labels `ShellFloatingButtons.svelte:29`, `irisStore.view` memory-only (`stores.svelte.ts:190-194`); parts pattern `areaParts.ts:186-187`; `setSideChatAssistant` (`assistantStore.ts:373-391`); `appDataTargetOfChaId` (`appDataReading.svelte.ts:32`), `splitSentences` (`irisDialogue.ts:206`).
- **P11-P12** INHERITED FROM SIZING: utility test counts, `nexusCss` blob, popups-registry tests, `utilityEagerGraph` from the main entry; no group-key producer today.
- **P13** INHERITED: E2b entry table and I11 (`Agents/stages/2642/PLAN.md:138-152`, `:219-225`); E3b card states (`Agents/stages/2641/STAGE_HANDOFF.md`).
- **P14-P15** Designer inferences: the picker is the MC-15370 row (MC-13896 Q13); the `irisEnabled` gate follows today's handle.
- **P16-P21** REOPENED in revision 2 (P18 confirmed by Gate 1): `recordTargetOf` has two inputs, one production caller (`sideChat.ts:77-92`; `:44`, `:1878-1881`); target read after the await and stale check, before the first write, `none` branch, `targetHeld` only for a binding (`:1836-1854`, `:1884-1885`, `:1895`, `:1909`, `:2184`); `conversationId` written only at `:1240`, `:2971`, `sideChat` only at `:1236`, `:2997`, `:3027`, `clearOpenConversation` callers `:2850`, `:3023`, `:3076`, `:3097`, `:3128`; first send keeps the id (`:1922-1924`); `targetHeld` only drops (`appDataRun.ts:63-67`, `:143-163`), keys at `en.ts:6529-6530`; target harness (`sideChatTarget.svelte.test.ts:60-120`).
- **P22** Designer inference: no `UtilityConversationState` key-enumeration test exists.
- **P23 (r3)** REOPENED: `openSideChat` returns early only for an unsaved same pair with turns (`:3036-3040`); an empty draft falls to `findSideChat` then `startFreshSideChat` (`:3047-3055`), which calls `clearOpenConversation` (`:3022-3023`).
- **P24 (r3)** REOPENED: `openUtilityConversation` returns `'opened'` for the open id before any write (`:2957-2959`).
- **P25 (r3)** REOPENED: `sameSideChatKey` compares kind and id (`conversationModel.ts:169-174`); `getUtilitySideChat()` returns a copy (`utilityConversation.svelte.ts:507-510`).
- **P26 (r3)** REOPENED: `sideChatAssistant()` is the readable pointer, else the built-in (`assistantModel.ts:109-113`).
- **P27 (r3)** REOPENED: `utilityConversation` is exported with `preparing` (`:302`, `:337`, `:353`), readable through the entry's dynamic import.
- **P28 (r4)** INHERITED FROM GATE 1: a hidden layer releases the hold and a later question parks (`utilityParkedQuestions.svelte.ts:58-61`), the only route to `preparing` with the layer hidden (T37(f)).
- **P29 (r4)** REOPENED: `openSideChat` (`:3035-3056`) calls `openUtilityConversation(found.id, askOnce)` with no `preparing` check, and `openUtilityConversation` (`:2953-2961`) checks only existence, the same id and the ask before switching; `startFreshSideChat` refuses while `preparing` (`:3011-3013`, `:3019-3020`). Read-only reasons are `mode`, `req`, `turn-id`, `role` and later turn checks (`conversationModel.ts:218-235`); fullness is not one.
- **P30 (r4)** REOPENED by source and execution: production `canStartHybrid(` callers (Grep over `src`, tests excluded, 15 hits, COMPLETE for that query) include on the send path only `setUtilityMode` (`utilityConversation.svelte.ts:612`); the others are entries, startup resume and `startFreshSideChat` (`:3012`, `:3019`) and `:3166`. `prepareSend` refuses an assistant only when it is gone or does not accept work (`:1467-1470`); the Hybrid persona is `sendPersonaOf(...)` (`:1333`); `assembleUtilityPrompt` drops a blank part (`utilityPrompt.ts:18-20`). Run: `pnpm exec vitest run src/ts/process/utility/tests/utilityPrompt.test.ts`, exit 0, 19 of 19.

## Open items (r4)
No open product question.
- Environment (r4, F8): vitest loads in this worktree (Gate 1 round 2: `sideChatTarget.svelte.test.ts` and `sideChat.test.ts`, exit 0, 32 of 32; this revision: `utilityPrompt.test.ts`, exit 0, 19 of 19). The coder's runs and the scratch base runs of the DESIGNED rows need no dependency alignment.
- Advisory A2 (Gate 1): with the layer hidden, the chat's waiting indicator (`hybridEntry.ts:99-124`) deselects the character and opens the Utility screen; showing the layer would keep X selected (MC-15480). One branch plus a row; fold in or file. (r4) After F6 the chat button is a second recovery route that keeps X selected.
- (r4) F7's optional `readOnly === null` term: not adopted (R14); the Orchestrator may fold it in.
- E8 (#2649) note: keep `iris.novelView`, `iris.chatView`, `chat-iris-handle`; decide the hosted-page button (R4); the `IrisCard` re-export goes with `irisSession`.
- D1 runs in scratch; a Note 9 run is optional (soft bar, synthetic data, MC-1666).
- Routing: dispatch A (Opus coder), dispatch B, translator, Gate 2 by a fresh opus-reviewer; changed contract: the app-data target of a side-chat run, failure scenarios R9 (a)-(c), rows T31-T37.
- (r4) This file is the repository plan (revision 4); Gate 1 round 3 passed it [EDITORIAL] (`gate/g1-r3.md`).
- Gate 1 r3 F10 (orchestrator disposition, binding on dispatch A): when `openSideChat` or `startFreshSideChat` returns `'refused'` while `utilityConversation.preparing` is true, the entry shows no alert (the visible run state already says a send is in progress); `sideChatNoAssistant` shows only for a refusal outside preparing. Row: extend T3 with a preparing case that asserts no alert. F11: this line replaces the stale one.
- (r4) Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-b715\iriui1\PLAN-r4.md` (this plan) and `C:\Users\yor42\AppData\Local\Temp\risu-b715\iriui1\scratch\r4-utilityPrompt.txt` (vitest output); nothing written in any repository.
