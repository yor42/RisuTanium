[EDITORIAL] All ten items of advisor-r2.md are resolved in revision 3 and no restructure, new ruling or fourth design round is needed; six bounded corrections (one of them a wrong formula in section 8) should be folded in before the Gate 1 of the stage each one names (E4, E2b, E5, E3b).

# Senior-advisor re-check: Iris v2 unified design, revision 3 (irisv2-adv-r4)

## Summary
- Trigger: standing use, an expensive-to-reverse plan before implementation (persisted formats under MC-350, a security boundary). It applies.
- Subject: `C:/Projects/RisuAI/.claude/worktrees/irisv2-design/Agents/stages/2374/DESIGN.md` (revision 3, 86,394 bytes, written 2026-12-22 10:20:38, sections 1-22), `Agents/mc/irisv2-design.md` (MC-14710..14719, irisv2-P1..P8) and `advisor-r2.md`.
- Snapshot: worktree `irisv2-design` at 8262c0059. The design and its MC file are untracked there. Source was read with `sed` and `grep` on the files cited below. No test was run; every finding comes from reading source. Inferences are marked [I], source reads [R].
- Result for r2 items 1-10: all RESOLVED. The design made no rebuttal, so there was none to judge.
- Result for new risk: none that is expensive to reverse. No persisted shape, stage order or ruling needs to change. No materially simpler path was missed.
- Six corrections follow. Items 1 and 3-6 are wording, precision or a missing test row. Item 2 is a logic slip in one formula: one line plus one test row, page logic only, no format. If the Orchestrator treats any formula correction as substantive, item 2 is the only one that qualifies.
- Nothing here weakens a security rule, adds a refusal for plugin-added providers or reopens a ruling.
- Not judged: Gate 1's own findings G-S1..G-S6, beyond the sections they share with the items below. A Gate 1 round 3 dispatch exists for those.

## Status of r2 items 1-10
| r2 item | status | source check this round |
|---|---|---|
| 1 classifier runs page code | RESOLVED | `ParseMarkdown` runs the asset pass and `processScriptFull` only behind `if(char…)` (`parser/parser.svelte.ts:930-945`) [R]. With `null` neither runs, so no Lua, trigger, plugin `editdisplay` handler or regex sees the text. I10, E4-T7 and the "pass the owner" mutant are in place. Residual: item 1 below. |
| 2 full side chat, which record is "the" side chat | RESOLVED per irisv2-P8 | `findSideChat` is a read rule; `readOnlyReason` exists and does not treat a full record as read-only (`conversationModel.ts:159`) [R]; `conversation-full` is the send refusal at `utilityConversation.svelte.ts:1423-1424` [R]. Nothing stored is rewritten. Residuals: items 2-4. |
| 3 grants survive off and on | RESOLVED | One writer of the switch outside tests: `assistantStore.ts:344` (`setAssistantReadsAppData`), called only from `ManagerAssistantDetail.svelte:100` [R, grep `readsAppData` over `src/**/*.ts` and `*.svelte` without `*.test.*`: 5 files, 1 writer, COMPLETE]. One remove path: `removeAssistantRecord`, called only from `assistantLifecycle.ts:157` [R]. Whole-list writes: `importTree.ts:360-363` (import) and the export copy in `backuplocal.ts:424` [R]. E9-T3 and its mutant cover the case. |
| 4 `args` without `id` | RESOLVED | `irisIdNamesTarget` returns true for undefined, null and '' (`irisTarget.ts:56-61`) [R]; the three parsers call it (`irisProposal.ts:97`, `irisListProposal.ts:204`, `irisScriptProposal.ts:82`) [R]. E3b-T20 covers the rename. |
| 5 preset idempotence | RESOLVED | `precheckCreateAssistant` checks container, then limit, then preset (`assistantStore.ts:399-417`) [R], so admission can run first with `preset-gone` ignored. `addPreset` pushes and has no count limit (`manager/presetActions.ts:14-26`) [R]. E2-T14 and T15 cover it. |
| 6 live cache | RESOLVED | Content key plus coordinates; eviction stated; card components keyed by the live object. Residual: item 6. |
| 7 read-path gaps | RESOLVED | Five read states with one wording each; delete `fp`; build-change consequence. Residual for create cards: item 5. |
| 8 by-reference sections | RESOLVED | Sections 9, 12 and 13 are self-contained. |
| 9 total-size consequence | RESOLVED | Stated in section 8, row E2b-T13, storage-full text reworded. The loop it describes is `utilityConversation.svelte.ts:1463-1476` [R]. |
| 10 E7 and E2a points | RESOLVED | `createConversation` is synchronous (`conversationStore.ts:338-340`, `addWhole`) [R], so one synchronous step with the root-map write is possible. The pass runs after a toggle seed (E7-T11). The non-tool-format behaviour is stated (section 6, O5). |

r2 NEXT INVESTIGATION questions:
- Question 1 (what the no-character path writes): answered, but the answer is incomplete. See item 1.
- Question 2 (identity of a proxied read): left open on purpose. Accepted, because the content key does not depend on it.
- Question 3 (which paths write the switch off): answered and confirmed above.

## ROOT CAUSE
The residuals share one cause with round 2, at a smaller scale: a rule was written for the common case and not re-read against the one case that differs.
- The classifier check stopped at the body of `ParseMarkdown` and did not follow the call into the sanitizer's hooks and its style decode.
- The count formula was checked at exactly the limit, not above it.
- The create card was inlined from revision 1 with a new shape sentence, and the read and apply rules written for cards that have a target were not re-read against a card that has none.

## Corrections

### 1. Section 5 (E4): the list of what the no-character call does is incomplete, and three display inputs change the disclosure list
Evidence [R]:
- Style bodies still go through CBS. `ParseMarkdown` calls `encodeStyle` (`parser.svelte.ts:955`), then `trimMarkdown`. `sanitizeTrimmed` decodes every `<risu-style>` with `decodeStyleContent` (`:1131`), which runs `risuChatParser(text)` (`:1295`) with no character, so its reads resolve against whatever chat is selected.
  - It writes nothing: `setvar`, `addvar` and `setdefaultvar` act only under `runVar` (`cbs.ts:918,934,950`), and `runVar` defaults to false (`parser.svelte.ts:1992`).
  - It reaches no plugin or Lua: `grep -n "plugin\|Plugin\|lua\|Lua"` gives 0 matches in `cbs.ts` and 0 in `parser.svelte.ts`.
- With `hideAllImages` on, the element and attribute hooks replace image sources with a placeholder (`parser.svelte.ts:112`, `:163`).
- `'back'` mode renders no Markdown: `renderHighlightableMarkdown` runs only for `'normal'` and `'notrim'` (`:956`). The real background does the same (`BackgroundDom.svelte:81,101`).
- Asset macros are expanded only with a character (`:930`). In the real background a `bgm` asset becomes an autoplay control (`:676`).

Consequences [I]:
- This is not the round-2 defect. No approved-only code path sees the text, and the tick is required whatever the list says.
- The list can differ from what the user later sees: a remote image is missing or reads as removed while the hide-images setting is on; a style rule inside a CBS condition is listed or not depending on the selected chat, which need not be the card's target.
- "Markdown images and links" under "found in this code" contradicts E4-T3, which demands parity with the `'back'` output. In a background that text is shown as text.
- Section 5 says the path only sanitizes and reads inlays; I10 lists what never runs and omits CBS. Both read as more than was checked.

Alternative:
- Take `<style>` blocks out of the text before the call and classify their raw text for `@import` and external `url()`. Then no style is decoded, no CBS runs, and the result does not depend on the selected chat.
- List remote image sources from the input side for that class, so the list is the same with the hide-images setting on or off.
- Drop the Markdown classes, or label them "shown as text".
- Name character assets in the fixed line ("scripts, plugins, assets and CBS"), or add an input-side class for asset macros.
- Correct the sentence in section 5 and the wording of I10 to match whichever path is kept.
- Test rows: the list with `hideAllImages` on names the remote image; a style with `@import` inside a CBS condition is listed whichever way the condition falls; if the style blocks are taken out, a spy shows `risuChatParser` is not called.

### 2. Section 8 (E2b): the count formula still asks a new side chat to delete ordinary conversations when their number is above the limit
Evidence [R]: today `remove = max(readable − count + 1, 0)` for an unsaved conversation (`utilityConversation.svelte.ts:1460`). The design's formula is `nonExemptReadable − count + (exempt ? 0 : 1)`.

Consequence [I]: with the limit lowered below the number of ordinary conversations (for example 150 kept, limit set to 100), the first send of a new side chat computes 50 and shows the delete-oldest prompt for the user's ordinary conversations. That contradicts the sentence that follows the formula and irisv2-P1 ("do not count toward the saved-conversation limit"). E2b-T8 sits exactly at the limit and passes either way.

Alternative: an exempt record skips the count term entirely: `remove = exempt ? 0 : max(nonExemptReadable − count + 1, 0)`. Add a row: ordinary conversations above a lowered limit, then the first send of a new side chat, no prompt. Mutant: the formula as written in revision 3.

### 3. Section 8: order "newest" by list position, not by `createdAt`
Evidence [R]: the list is append-ordered (`addWhole` writes `[...currentList(), stored]`, `conversationStore.ts:310-335`, the append at `:318`; `readableConversations` is documented as "list (creation) order", `:86`). `createdAt` is the device clock at the moment the draft was opened (`utilityConversation.svelte.ts:1133`, passed as `at` at `:1320` and `:1777`).

Consequence [I]: if the full record carries a later `createdAt` than the fresh one (a clock set back, or a restore from a device whose clock ran ahead), `findSideChat` keeps returning the full record. Every "Start a fresh side chat" then saves one more record that is never opened again.

Alternative: the later list position wins, with no `createdAt` compare. It is the same "newest" irisv2-P8 names, and it does not depend on a clock. E2b-T11 gains one case: the newer record has the smaller `createdAt` and still opens.

### 4. Section 8: the key must be carried on both creation paths, and the second has no test row
Evidence [R]: a first send builds the record at two sites. The usual one calls `newConversationRecord` directly (`utilityConversation.svelte.ts:1775-1779`). The other saves an unsaved conversation whole through `openAsConversation` (`:1790`, `:1308-1324`). The design names `openAsConversation` as the carrier; E2b-T1 exercises the direct path.

Consequence [I]: a side chat that first ran unsaved (delete-oldest declined, or storage full) and is saved whole later can lose `sideChatOf`. It then counts as an ordinary conversation and the side-chat screen never finds it.

Alternative: state both sites in section 8. Add a row: a side chat that ran unsaved and is then saved whole carries the key and is found. Mutant: pass the key at one site only.

### 5. Sections 3, 7 and 9 (E5): the create card has no target, but the read and apply rules classify the target first
Evidence (design text): section 9 stores a create card as `k:'character'` with an empty `target.id`. This sentence is new in revision 3 (no match in revision 1 or 2). Section 3 reads a card whose target is gone as `unusable`. Section 7 item 7 classifies the target before it dispatches by `tool`, and settles "gone" as `refused`.

Consequences [I]:
- Read literally, every create card reads `unusable` and can never be applied. An E5 test would catch it, so this is a contradiction to remove, not a silent risk.
- An empty id under `k:'character'` is a pending shape that later builds must keep reading (MC-350). It is cheapest to choose it deliberately now.
- The decided create item does not say where the new chaId goes, so the `[Note]` to the model cannot name the character it just made.
- For a delete card, section 9 does not say whether MC-14711's open-it-to-apply rule holds. Section 7 item 7 implies it does.

Alternative:
- Give the create card its own target tag with no id (for example `{k:'new-character'}`). Older readers already treat an unknown `k` and an unknown `tool` as read-only.
- State per-tool rows: a create card reads `live` when its parse passes, with no target, residency or open rule; dispatch by `tool` comes before the target classification.
- The decided create item records the created chaId (in `target` or `parts`).
- Say in one sentence that a delete card follows MC-14711 as ruled (open first; `trashSlotsNow` then deselects). If the designer wants delete without opening, that is a new product question for the maintainer, not a design choice.
- Row: a pending create card survives a reload, reads `live` and applies.

### 6. Section 3 (E3b): say what a cache hit re-checks
Evidence (design text): only `live` results are cached, and the key is the stored item's content. The stored item does not change when the character does.

Consequence [I]: after the user edits the targeted field by hand, or a sibling card changes it, the cached card can still show as `live` with the old "before". Apply is safe, because `applyIrisProposal` compares the frozen `before` with the live value, but the card's state and E3b-T7 only cover the reload case.

Alternative: on a hit, run the same before-against-live compare that apply uses; a mismatch reads `changed` and evicts. Add the no-reload case to E3b-T7. Also compute the content key once per stored item object (a `WeakMap` from item to key), so a re-read does not serialize up to 128 KiB per pending card; identity drift then costs one recompute and nothing else.

## MISSED INSIGHT
- The classifier needs the sanitizer's verdict on tags and attributes, not its treatment of styles and images. Styles and image sources are better read from the input, because the sanitizer's output for them depends on the selected chat and on a display setting.
- The conversation list already records creation order. A rule that needs "newest" can use it and needs no timestamp.
- A card that creates something has no target. Giving it its own tag removes a special case from every reader, instead of adding one.

## RECOMMENDED STRATEGY
1. Accept revision 3's mechanism. Do not run a fourth full design round.
2. Fold items 1-6 into the design text in one editing pass, or carry them as named inputs to the stage plans: item 1 to E4, items 2-4 to E2b, item 5 to E5, item 6 to E3b. Each stage's Gate 1 checks its own.
3. Item 5's target tag is the only one that touches a persisted shape. Settle it before E5's Gate 1; E3b is unaffected, because its reader treats the unknown tool as read-only.
4. Keep everything else as written.

## NEXT INVESTIGATION
- Does any CBS function act without `runVar` in a way other than returning text (I checked the three variable writers and searched for plugin and Lua references, not every function)? If none does, item 1 is accuracy only. If one does, take the style blocks out before the call; do not rely on wording.
- Does a `.rtb` restore or a store2 load keep the order of `utilityConversations`? If yes, list position is a sound "newest" (item 3). If any path sorts the list, keep `createdAt` as the first key and list position as the tie-break, and accept the clock case as a stated limit.
- Does "again" (regenerate) keep the assistant turn's id? If yes, a regenerated reply that proposes byte-equal content gets the earlier live object and its tick from the content-keyed cache. That is the same code the user ticked, so it is acceptable; state it in section 18 if confirmed.

## DO NOT
- Do not pass a character to the classifier to make the list "more exact": that brings back the script pass (r2 item 1).
- Do not fix item 1 by refusing or stripping CBS, styles or images from proposals: MC-14193 says the validator refuses no markup class. The list is disclosure only.
- Do not solve item 3 by rewriting `sideChatOf` or stamping the old record: the read rule must stay write-free (irisv2-P8).
- Do not reuse `k:'character'` with an empty id as "no target": every reader that resolves a chaId would have to know the exception.
- Do not treat any of these items as a reason to add a guard on plugin-added providers; none concerns them.

## UNCERTAINTY
- CBS side effects were checked for the three variable writers and by search, not function by function (see NEXT INVESTIGATION).
- `getInlayRender` was read to its cache call (`inlays.ts:472-492`); `resolveInlayRender` was not opened. The claim that it writes only page memory is accepted from the design, not verified.
- Whether every import and restore path that replaces the assistant list ends in a reload was checked only by search (`storeImport.ts:1241-1265`, `rtbSettingsRestore.ts:172`). The boot-time import has no page (`storeImport.ts:1131-1140`).
- How often an over-limit state (item 2) or a backwards clock (item 3) occurs is not measured. Both follow from source, and both fixes are simpler than the rule they replace.
- H-P3 (section 4) was read against the `blockPlugins` sites (`grep blockPlugins` over `src/ts` without tests: 6 call sites, all in the design's table, COMPLETE) and `request.ts:748`. Its table was not otherwise re-derived; that is Gate 1's item G-S1.
- Outside this round's scope, and not new in revision 3: section 6 does not say what turning Iris off does once the built-in record exists (the record stays and "Read app data" stays as set). If that is the intended behaviour, one sentence in section 6 is enough. If it is undecided, it is a product question for the maintainer.
- Sections 11 (E6), 13 (E8) and 14 (UI seams) were read but not checked against source.
