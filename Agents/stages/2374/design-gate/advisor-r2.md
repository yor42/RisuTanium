[REJECT] C1-C11 are all resolved, but revision 2 needs three bounded changes before Gate 1 accepts it: classify proposed background code without the character's script pass (section 5), say what a full side chat does and define which record is "the" side chat (section 8), and clear conversation-long read grants where the switch is written (section 10). No restructure is needed.

# Senior-advisor re-check: Iris v2 unified design, revision 2 (irisv2-adv-r3)

## Summary
- Trigger: standing use, an expensive-to-reverse plan before implementation (persisted formats under MC-350, security boundary). It applies.
- Subject: `C:/Projects/RisuAI/.claude/worktrees/irisv2-design/Agents/stages/2374/DESIGN.md` (revision 2, sections 1-20 plus the maintainer answers), `Agents/mc/irisv2-design.md` (MC-14710..14719, irisv2-P1..P7), and the round-1 challenge `advisor.md`.
- Snapshot: worktree `irisv2-design` at 8262c0059; the design and its MC file are untracked there. Source was read with `sed` and `grep` on the files cited below. PR #2576 was read with `gh pr view 2576 --repo yor42/RisuTanium --json state,mergedAt,title,files` (state OPEN). No test was run. Every finding comes from reading source; inferences are marked.
- Labels: [R] = I read it in source this round. [I] = my inference from what I read.
- Result: all eleven round-1 challenges are resolved. The design made no rebuttals, so there was none to judge.
- Three new substantive items (1-3) and seven editorial items (4-10). Item 1 comes from the fix for C11, and the round-1 advice ("classify the output of the `'back'` chain") caused it: that advice did not read the script pass.
- Item 2 needs one maintainer answer (PQ-1 below). It is a new question, not a reopened ruling.
- No item weakens a security rule, and none adds a refusal for plugin-added providers.
- Round context: this is the second advisor [REJECT]. The items are new and local, not repeats, so the mechanism does not need reconsidering. A re-check can be limited to sections 5, 8 and 10.

## Status of C1-C11
| id | status | source check this round |
|---|---|---|
| C1 card shape | RESOLVED | The three parse and snapshot pairs exist and take any `character`: `irisProposal.ts:87,185`, `irisListProposal.ts:408,1068`, `irisScriptProposal.ts:72,183` [R]. Apply still compares the frozen `before` with the live value (`irisApply.ts:96-133`, `irisScriptApply.ts:69-112`) [R]. `Sha256` is the sync class `libraryRead.ts:35-38` uses [R]. Residual: item 4. |
| C2 confirm | RESOLVED | One review record keyed by the frozen object, consumed in apply, no `ack` parameter; matches `irisScriptReview.svelte.ts` [R]. Residual: item 6. |
| C3 count limits | RESOLVED via irisv2-P1 | The count arithmetic and `deletionCandidates` are where the design says (`utilityConversation.svelte.ts:1459-1460`, `conversationStore.ts:112-118`) [R]. No hard cap is near: `MAX_PAGES` 4096 times `PAGE_ENTRIES` 64 [R `conversationModel.ts:39`, `store2/codec/conversations.ts:20`]. The total-size limit still bounds memory. Residuals: items 2 and 9. |
| C4 import vs sheet | RESOLVED | The switch flips in the E8 PR; the pass covers general, group and orphan buckets. Residual: item 10. |
| C5 preset and reset | RESOLVED via irisv2-P4 | `sendPersonaOf` is the one persona rule and `resolvePresetCopy` is its only send-side caller: attended send, `schedulePrepare.ts:310`, `scheduledRun.ts:148`, `runCommands.ts:186` [R]. The `hasPersona` readers (`managerStart.ts:32`, `homeHybrid.ts:78`, `workspacePick.ts:28,50`) are preset-only entries, so a preset without persona only hides the Iris preset from preset chips [R]. Residual: item 5. |
| C6 E6 format | RESOLVED | One Gate 1, two PRs, no new persisted shape. Not re-read beyond round 1. |
| C7 E9 sizing | RESOLVED via irisv2-P5/P6 | Only `runSendWith` registers an app-data run (`utilityConversation.svelte.ts:2003`), so scheduled and sub-runs cannot inherit a session grant [R]. Residual: item 3. |
| C8 tagged key | RESOLVED | Residual: item 2. |
| C9 identity | RESOLVED | No `builtin` key; the id is the only authority. |
| C10 #2576 overlap | RESOLVED | PR #2576 is OPEN and touches `conversationModel.ts`, `conversationStore.ts` and `utilityConversation.svelte.ts` [R]. |
| C11 disclosure wording | RESOLVED for wording | "Found in this code" and the CBS line are right. The chain chosen to produce the list is item 1. |

## New-risk review (the five areas the brief names)
- Persisted card member: sound. Arguments plus fingerprint, one validator, unknown items carried, decided items shrink. `writeReminderCardOutcome` is a working precedent for the outcome writer [R `conversationStore.ts:492-529`]. One small shape correction: item 4.
- Card on the turn: sound. Turn objects keep their identity across appends and record writes; only an outcome write replaces a turn [R `conversationStore.ts` mutations]. So the live cache can work. See item 6.
- Side-chat key: the tag is right, but "at most one, written once" meets an append-only conversation that can fill up. Item 2.
- Built-in identity: sound. The preset seed needs one idempotence rule: item 5.
- Import marker: sound. Item 10 is a simplification.

## ROOT CAUSE
Items 1 and 2 share a cause: a production function was reused for a new purpose without reading what else it does.
- `ParseMarkdown` with a character is a render pass with side effects, not a pure classifier.
- A Hybrid conversation is append-only with a size limit, while the Iris bucket it replaces is a rolling window.

## Substantive items

### 1. The background classifier runs Lua, triggers and plugin handlers on unapproved model text (section 5, E4)
Evidence [R]:
- The design prescribes `classifyBackground(text, owner)` = `ParseMarkdown(text, owner, 'back')`.
- With a character, `ParseMarkdown` calls `processScriptFull(char, data, 'editdisplay', …)` (`parser/parser.svelte.ts:937-939`).
- `runScriptPass` (`process/scripts.ts:438-480`) then does the following with that text:
  - It runs `runLuaEditTrigger(char, mode, data, …)`.
  - No subject is passed, so the `!subject` branch runs `runTrigger(currentChar, 'display', …)` on the selected character, which need not be the card's target. MC-14711 keeps a character selected beside the side chat.
  - It calls every `pluginV2['editdisplay']` handler with the text.
  - It runs the regex pass, which includes the `@@emo` action (`scripts.ts:573-590`), and stores in the script cache.
- App-data reads are admitted only while plugin interceptors are suppressed (`appDataClient.ts:192`). Design section 7 item 2 keeps that rule for propose calls.

Consequences [I]:
- Text the model wrote from app data reaches plugin handlers, the owner's Lua and another character's display trigger when the card is drawn, before any tick or tap. That bypasses the interceptor rule the design restates in I3 and in section 7 item 2.
- The list is also less accurate: it reports what the character's own regex scripts add, under the heading "Found in this code".
- E4-T3 and its mutant ("classify the raw text instead of the `'back'` output") would lock this chain in.

Alternative:
- Classify the proposed text alone, with no character. Either call `ParseMarkdown(text, null, 'back')`, which skips the asset and script passes because both sit behind `if(char)` (`parser.svelte.ts:930-945`), or extract the tail (`encodeStyle` plus `trimMarkdown`) as a pure function. The sanitizer and its configuration are the same ones the renderer uses.
- Keep "Found in this code". Add one fixed line: "This character's scripts, plugins and CBS can change what is shown."
- Add a test row: classifying calls no `editdisplay` plugin handler, no Lua edit trigger and no display trigger (spies). Mutant: pass the owner.
- T3 and T4 stay as written; they test the sanitizer view, which this keeps.

### 2. A side chat that fills up has no way forward, and the key's uniqueness rule is not defined (section 8, E2b)
Evidence [R]:
- Stored conversations only grow. No mutation removes turns except `continueCapped` and the deletes, and a compaction writes one record field (`conversationStore.ts`, mutations 1-14).
- At `conversationBytes` (4 MiB by default, `conversationLimits.ts:24`) a send is refused with "This conversation is full; start New, or raise or turn off the limit." (`utilityConversation.svelte.ts:1424`, `en.ts:6488`).
- The Iris bucket being replaced is a rolling window of 200 lines and 100,000 characters (`irisDialogue.ts:33-34,74-78`).
- The design writes `sideChatOf` once and has `findSideChat` return "at most one per (key, assistant)". It names no behaviour for a full, read-only or duplicated side chat.

Consequences [I]:
- "Start New" does not exist for a side chat. A long-running side chat ends in a refusal the user can only clear by raising a global limit or deleting the chat.
- Two records with the same pair can exist after a restore or a crash. Without a rule, which one opens is arbitrary.
- The key is write-once, so the rule is cheap now and a format question later.

Alternative (engine, no new shape):
- Define the side chat of a pair as the most recently created writable record that carries the key. Older or read-only records with the same key stay listed as earlier side chats and stay exempt from the count.
- "Start fresh" then means creating a new record with the same key. Nothing stored is rewritten and the key stays write-once.
- Add test rows: two records for one pair, the newer opens; a full side chat offers the choice ruled in PQ-1.

**PQ-1 for the maintainer (blocks E2b's Gate 1; proposed Kind: product ruling).** When a side chat is full:
- (a, recommended) Offer "Start a fresh side chat". The old one stays in the list as an earlier side chat.
- (b) Refuse only: the user raises the limit or deletes the chat.
- (c) Drop the oldest turns, as the sheet does. This rewrites a stored conversation and is against the append-only writer; not recommended.
- Scope answers: "Not in this ticket, build later" (ship (b) now, with the engine rule above so (a) needs no format change) / "Never".

### 3. A conversation-long read grant survives the switch being turned off and on when no run is live (section 10, E9)
Evidence [R]:
- `stillAllowed` revokes lazily: it calls the run's `allowed()` only when a tool call arrives (`appDataRun.ts:99-116`). Its comment states the intent: "a switch turned off and on again does not restore them."
- `allowed` is `() => readsAppDataFor(assistantId)`, built per run (`utilityConversation.svelte.ts:1996-1997`).
- The design clears the session set "when `stillAllowed` revokes a run of that conversation".

Consequence [I]: if the user turns "Read app data" off and on again between replies, no run saw the off state and the session set is still there. Today's per-run grants cannot outlive that; the new ones can.

Alternative:
- Clear at the write: the setter that stores `readsAppData: false` (`assistantStore.ts`, near line 344) clears the session sets of every conversation bound to that assistant. Deleting the assistant does the same.
- Keep the latch clear as the second line.
- Test row: grant, switch off and on with no run live, next run asks again. Mutant: clear only in the latch.

## Editorial items

### 4. Store the arguments without `id`
Evidence [R]: all three parsers accept the model's `id` as the character's chaId or its name (`irisTarget.ts:irisIdNamesTarget`; `irisProposal.ts:96-99`, `irisListProposal.ts:203,338-339`, `irisScriptProposal.ts:30,76`). The propose tool can itself rename the character.
Consequence [I]: a pending card whose arguments name the character by name is refused by parse after any rename, including a rename applied from a sibling card, and reads as "Changed since it was suggested".
Alternative: the stored `args` omit `id`; the stored `target` is the only authority, and the reader ignores an `id` it finds. Test row: rename, then the second card still rebuilds.

### 5. Seeding the preset must be idempotent when the record seed fails
Evidence: the design seeds "the preset, then the record", retries a failed record seed at every toggle and boot, and writes the preset by `push` under a fixed id (`presetActions.ts:addPreset` pushes [R]).
Consequence [I]: a record seed refused by the assistant limit or by `carriesId` can leave one more preset with the same id per retry.
Alternative: check the record's admission first, then push the preset only when no stored preset, readable or not, carries `BUILTIN_IRIS_PRESET_ID`. Test row: two failed seeds leave at most one preset.

### 6. Live cache: follow the WeakMap precedent and keep sibling ticks
Evidence [R]: `conversationStore.ts:122-124` memoises by object identity, with a correctness rule that stored objects are never changed in place. The outcome writer copies the whole member as JSON (`conversationStore.ts:523-527`), so deciding one card replaces the member and every item in it. The default card limit is 3 (`irisLimits.ts:24`).
Consequence [I]: applying card 1 drops the tick and the "opened in full" marks of cards 2 and 3 of the same turn. That is safe but will read as a bug. A map keyed by coordinates also has no eviction for the page's life.
Alternative: key each entry by the canonical JSON of the stored pending item, so only a changed item is rebuilt, and drop a conversation's entries when it is closed or deleted. Or use a `WeakMap` on the stored member and accept the sibling reset, and say so in section 17.

### 7. Read-path gaps in section 3
- A target that is gone, trashed, a twin or a group has no read-path state; only Apply names it. State it: shown as "can no longer be applied", discard only.
- A stored item whose arguments fail parse shows "Changed since it was suggested", while E3b-T5 says "read-only". Pick one wording.
- The delete card's `fp` is not stated; only the create card's is.
- State that a later build may change `beforeFactsOf` or the canonical row JSON, and that pending cards then read as changed. That is the safe direction and needs no version field.

### 8. Sections kept "by reference" point at a file that will not exist
Evidence: section 9 (E5 mechanism), section 13 (E8 deletions) and section 12 (line mapping) refer to revision 1. O3 replaces revision 1 in the repository, and revision 1 was never committed (the worktree shows the file as untracked [R]). It exists only under `%TEMP%`.
Consequence: E5 is the lifecycle and asset-GC stage, and its mechanism would live outside the durable record.
Alternative: inline those three parts, or commit revision 1 beside it as `DESIGN-r1.md` and cite it by path. The 40 KB aim is soft.

### 9. State the total-size consequence of the exemption and test it
Evidence [R]: the total-size loop takes its victims from the same `candidates` list (`utilityConversation.svelte.ts:1463-1476`).
Consequence [I]: once side chats fill most of the total, the prompt offers the user's ordinary conversations, oldest first, and reports storage full only after those would not be enough. This follows from irisv2-P1 and is not reopened.
Alternative: add a test row for it, and have the storage-full text say where side chats are deleted.

### 10. E7 and E2a small points
- Assign the conversation and the root-map marker in one synchronous step, as the conversation writer does for its own lists. The crash window between them then does not exist; `importedFrom` remains as the label and the exemption flag.
- Run the import pass after a toggle seed as well as at boot. Otherwise a user who turns Iris on after E8 sees no history until the next start.
- `irisModelUnsupported` refuses every format outside four (`irisSession.svelte.ts:138-145` [R]). A built-in seeded from such a model is still refused after H-P3. State that this is today's behaviour, or put it in H-P3's survey.

## MISSED INSIGHT
- The classifier and the renderer need the same sanitizer, not the same pipeline. Calling `ParseMarkdown` without a character already gives that.
- "One side chat per pair" can be a read rule (the newest writable record with the key) instead of a storage invariant. That costs nothing now and makes "start fresh" possible without touching a stored record.

## RECOMMENDED STRATEGY
1. Revise section 5 per item 1 before E4's stage plan; E6's module embedding inherits the classifier.
2. Put PQ-1 to the maintainer, then add the read rule of item 2 to section 8 before E2b's Gate 1.
3. Fold items 3-10 into the same revision. None changes the stage order or the tickets.
4. Keep the rest of revision 2 as it stands.

## NEXT INVESTIGATION
- Does the no-character path of `ParseMarkdown` write anything? `parseInlayAssets` reads inlay renders (`parser.svelte.ts:837-847`); `trimMarkdown` memoises in `'back'` mode. If either writes outside its memo, extract the tail as a pure function; if not, the direct call is enough.
- Is a proxy read of a stored turn member identity-stable between two reads? The existing byte memos assume it. If yes, either cache key of item 6 works; if no, use the content key.
- Which setter and which delete path write `readsAppData` off? If there is one of each, item 3 is two call sites; if the record can also be replaced whole (restore, import), the reload already clears page memory.

## DO NOT
- Do not pass a character to the classifier: that runs plugin handlers, Lua and triggers on text nobody has approved.
- Do not fix item 1 by suppressing or refusing plugins. The fix is to not run the script pass at all.
- Do not solve a full side chat by trimming stored turns: it breaks the copy-on-write accounting the writer depends on.
- Do not make `sideChatOf` rewritable to "retire" an old side chat; the read rule does that without a write.
- Do not rely on the lazy latch alone to end a conversation-long grant.

## UNCERTAINTY
- I did not read `runLuaEditTrigger` or `runTrigger`, so what those passes can write in display mode is unverified. Item 1 rests on the fact that they and the plugin handlers receive the text, which is read.
- The size at which a real side chat fills (item 2) is not measured. 4 MiB is the default and the user can raise it.
- Whether a rename is common enough for item 4 to matter in practice is a guess; the refusal itself is read from source.
- C6 and the E5 mechanism were not re-read this round. `Agents/stages/2377/SIZING.md` was not opened.
- PR #2576 was read from its file list, not its diff.
