[REJECT] Revise before Gate 1 accepts: persist the model's validated tool arguments plus a staleness fingerprint on the turn instead of the frozen in-memory proposal, settle how side chats and imported history meet the 200-conversation limit, and tie the history import to the sheet's retirement; the stage order and the fixed built-in id are sound.

# Senior-advisor challenge: Iris v2 unified design (irisv2-adv-r2)

## Summary
- Trigger: standing use, expensive-to-reverse plan before implementation (persisted formats under MC-350, security boundary). Applies.
- Subject read: `C:/Projects/RisuAI/.claude/worktrees/irisv2-design/Agents/stages/2374/DESIGN.md` (42,291 bytes, sections 1-17), `Agents/mc/irisv2-design.md`, `irisrulings.md`, `irise1.md`, `irise3.md`, `irisfix.md`, `irisloop.md`. `Agents/stages/2377/SIZING.md` was NOT reopened (time bound); claims the design marks INHERITED FROM SIZING are untested here.
- Snapshot: worktree `irisv2-design` at 8262c0059, two untracked files (the design and its MC file). Source read with `sed`/`grep`/`cat` on the files cited below; PR #2576 read with `gh pr view 2576 --repo yor42/RisuTanium --json title,state,body,files`. No test was run; every finding is from reading source, and arithmetic is marked as inference.
- Labels: [R] read in source by me, [I] my inference from what I read.
- Seven substantive challenges (C1-C7), four smaller ones (C8-C11), eight product questions. No challenge weakens a ruled security rule, and none adds a refusal for plugin-added providers.
- What holds up: the fixed built-in id, E4 before E3b, the E2a/E2b split, `propose` honoured only with `appData` and not `readOnly`, the read-only importer reader, serializing E2b after #2576.

## ROOT CAUSE
The design treats "persist the card" as "serialize the object the sheet holds in memory". That object was built for one page life: it is the validator's output, frozen, trusted by apply because the same process made it. Stored, it becomes a persisted format that carries display strings, needs a second hand-written validator, and breaks the identity-keyed confirm that script apply depends on. Most of S11 and S13 in the design are symptoms of this one choice.

The second cause is that the side chat and the history import were designed as record keys only, without asking what the saved-conversation store does at scale. That store has a count limit of 200 by default and offers the least recently updated conversations for deletion.

## MISSED INSIGHT
1. Every proposal family already splits into a parse step over the model's arguments and a snapshot step against the live character: `irisProposal.ts:parseProposalArgs` / `snapshotProposal`, `irisListProposal.ts:parseListArgs` / `snapshotListProposal`, `irisScriptProposal.ts:parseScriptArgs` / `snapshotScriptProposal` [R]. The arguments are the small, stable, already-validated input. Re-running both steps on read gives the same frozen proposal the sheet uses, through the one validator that exists.
2. Script apply already has a confirm that no caller can pass in: `irisScriptReview.svelte.ts` keeps a `WeakMap` keyed by the frozen proposal object, and `irisScriptApply.ts:applyScriptProposal` consumes it with `takeScriptConfirmation` [R]. MC-13893 says the background tick is "like Lua scripts". The design does not mention this mechanism in E3b or E4.
3. `conversationLimits.ts:LIMIT_DEFAULTS` has `count: 200`, and `utilityConversation.svelte.ts` (step 6 of the send gate, `deletionCandidates` then `confirmDeleteOldest`) asks to delete the least recently updated conversations when a new one would pass the limit, or runs the new one unsaved [R]. An unsaved run has no card sink by the design's own rule.

## Challenges

### C1. The persisted card shape is the wrong object (E3b; expensive to reverse) [substantive]
Evidence [R]:
- `irisProposal.ts:snapshotProposal` puts into the proposal a process counter id (`iris-<n>`), the legacy bucket key (`irisBucketKey`), `characterName`, and per change a `label` built by `fieldLabelText(path, language)`, which is text in the language of the moment.
- `irisListKind.ts`: each change carries `row: IrisListCardRow` with `header` ("the escaped, clipped name the row title shows"), `settings` with before/after text, positions, and each target carries `json`, the canonical JSON of the whole row. A lore folder target carries `key`, documented as "for internal use only: no text that leaves the proposal may show it".
- `irisScriptKind.ts`: each change carries `beforeRow`, `fields`, `beforeText`, `afterText` and `view: DiffView`. The same text is held three to four times.
- `irisScriptApply.ts:opOf` uses `p.id` as the Lua step tag, so a stored `iris-1` from two sessions collides.
- The design's read re-validation (section 6 item 6) names path, list name, op, script mode and caps. It names `addedHosts`, sizes and `view` as recomputed, but not `label`, `row`, `header`, `settings`, `target.json`, `fields`, `set` or `values`. `irisListApply.ts` (22 KB) and `irisScriptApply.ts` read those members directly and were written for an object the planner made in the same process.
Consequences [I]:
- A second validator must mirror `irisListProposal.ts` (61 KB), `irisListPlan.ts` (36 KB) and `irisScriptValidate.ts` (16 KB). It will drift. When a later build tightens a propose-time rule, a pending card stored by an older build skips it.
- Stored display strings: a card proposed in English shows English labels after the user switches to Korean, and a pre-escaped `header` read from a restored `.rtb` is shown by the card.
- Size: before and after are both stored, and list and script cards store the text several times. With the default 256 KiB turn budget minus the 16 KiB reserve, a single-field edit holds roughly 40,000 Korean characters (3 bytes each, before plus after). The sheet today accepts 100,000 characters of new text (`IRIS_MAX_CHARS`) whatever the old text's size. E8 then removes the sheet, so large-card editing gets worse than today. Arithmetic, not measured.
- Decided cards keep the full payload forever inside a conversation limited to 4 MiB by default.
Alternative (keeps MC-13890 Q16: cards persist on the turn, stale re-checked at Apply):
- Store per card: its number, its state, the tool name, the target as a tagged owner (type plus id, not a bare `chaId`), the model's arguments as given, and a fingerprint of the "before" facts the snapshot read (field values; targeted rows' canonical JSON; script mode, Low Level Access and targeted rows). Nothing derived, no label, no bucket key, no process id.
- On read, a pending card is rebuilt by the tool's own parse and snapshot steps against the live target. A fingerprint mismatch, a refusal by today's validator, or a target that is not loaded shows the card as "changed since it was suggested" and it cannot be applied. Apply receives the rebuilt frozen object, so `applyIrisProposal` and its stale checks stay as they are.
- An unknown tool name makes that one card read-only instead of the whole member, which is what E5 and E6 need when they add kinds.
- On a decision the outcome writer keeps the labels and the note and drops the arguments (product question P2).
- This removes S11 as a separate validator, keeps the path re-check in `prepareFieldChanges` as a second line, and roughly halves S13 for fields and more for lists and scripts.

### C2. The script confirm and the E4 tick do not survive rehydration as designed (E3b, E4) [substantive]
Evidence [R]: `irisScriptReview.svelte.ts` keys the tick and the "opened in full" marks by the frozen proposal object; `applyScriptProposal` returns `failed` unless `takeScriptConfirmation(p)` is true for that exact object. The design's `applyHybridCard(conversationId, turnId, n, ack?)` re-reads the member, which yields a new object, so a script card ticked in the view can never apply [I], or the implementer bypasses the confirm. E4 separately adds a caller-passed `ack` argument to `applyIrisProposal`, a second and weaker confirm pattern than the one MC-13893 points to.
Alternative: one confirm mechanism for both. The background tick becomes a review record of the same kind as the script one (set only by the card's own control, consumed inside apply, never passed in). E3b defines one live object per stored card for the page's life (a cache keyed by conversation, turn and card number, rebuilt when the member changes) and Apply takes that object. The unlock rule must read the recomputed diff view, never a stored one. E4 lands this form from the start so E3b does not have to replace an `ack` parameter that shipped a stage earlier.

### C3. Side chats and imported history collide with the saved-conversation limits (E2b, E7; scale) [substantive]
Evidence [R]: `conversationLimits.ts:LIMIT_DEFAULTS` count 200, total 100 MiB; `utilityConversation.svelte.ts` send gate computes `remove` from `readableConversations().length - limits.count + 1` and offers `deletionCandidates` (least recently updated first); a declined prompt runs the new conversation unsaved. The design's E3b sets `propose` only when `persisted`.
Consequences [I], against a library of 500+ characters:
- "One side chat per (character, assistant)" becomes "the 200 most recent conversations of any kind". The 201st character's side chat asks to delete someone else's side chat or runs unsaved with no cards.
- E7 does not say whether an import passes the count gate. If it does not, the next ordinary send asks to delete every conversation over the limit in one confirm. If imports keep their original times, they are the first candidates, and the import marker then blocks a second import.
- Orphans: side chats of purged characters and of deleted assistants stay and keep using slots.
Alternative: E2b states the rule before any record key ships. Options to put to the maintainer are in P1 and P4. Engine side, whichever is chosen: `deletionCandidates` and the count arithmetic get one predicate for "side chat or imported", and E2b and E7 each carry a test at 201 conversations.

### C4. The import is "once", but the sheet keeps writing until E8 (E7/E8 coupling) [substantive]
Evidence [R]: the design imports a bucket when the built-in's side chat for that character first opens (first possible after UI-1, step 6) and removes the sheet at step 7. `irisDialogue.ts:saveIrisLines` is the sheet's writer and stays live in between. MC-13896 Q11 says "once".
Consequence [I]: lines the user writes in the sheet after a bucket was imported are never imported and become invisible when E8 lands. The "Delete all Iris conversations" button kept until E8 (MC-14719) also clears the store while the imported copies stay, which a user pressing it for privacy would not expect.
Alternative: E7's code may merge early, but its trigger is switched on by the E8 PR, the same pattern the design uses for `app_open_character` and the chip. Then no bucket can change after its import and the delete-all button is gone when imports exist. E7 also needs triggers for the three bucket classes that "open the side chat for X" never reaches: the general bucket (`current_dialogue`), group buckets, and buckets whose character is gone [R `irisDialogue.ts` key scheme; the design names no trigger for them].

### C5. E2a: the bundled preset re-appears after deletion, and "pristine" cannot be computed [substantive]
Evidence [R]: `assistantStore.ts:setAssistantPreset` lets the user point any assistant at another preset ("a repair or a model change"). The design's reconcile "seeds the preset first, then the record" on every toggle and boot and re-creates a deleted preset.
- A user who points the built-in at another preset and deletes the Iris preset gets it back at every boot, used by nothing [I].
- The `.bin` filter leaves out the built-in while `readsAppData` is "at its seed value" and the preset "still equals the seed". The seed value is on for a toggle and off for a boot seed (MC-14715), and the model is copied at seed time (MC-14715). Neither is stored, so the predicate has no input [I].
- "Reset to bundled" removes the record's persona and falls back to `hybridPersona.ts:sendPersonaOf`, which returns the preset's persona [R]. The preset is editable like any preset, and its text is a copy frozen at seed time, so reset returns the user's own edit or an old build's text, not the bundled one [I]. MC-13896 Q14 says "reset to bundled".
Alternative: re-create the preset only together with a first seed of the record, or when the existing built-in still points at the bundled preset id and it is missing. Resolve the built-in's persona from the build when the record has none, ahead of the preset's persona (one branch in `sendPersonaOf` and `canStartHybrid`), and seed the preset without persona text. Make "untouched" a pure rule over the stored record (no persona, icon, states or name change) and ask P5.

### C6. E6 is four Gate 1 rounds over one mechanism; the card format should be settled once (E6) [substantive, cost]
Evidence [R]: `ownerPhase.ts` has `moduleOwnerKey` (stored owner) and `presetOwnerKey` (session owner); `studioSetters.ts:resolveLiveTarget` resolves a module only with an `openModuleId` and answers `gone` for session keys. So the apply side differs per kind, but the proposal, card, reader, limit and outcome sides do not.
Alternative: with C1's tagged owner and tool-argument storage, E6 needs no new persisted shape. Run one design and one Gate 1 for the four allow-lists and the four apply adapters, then implement as a batch (MC-14550) in two PRs: settings plus personas (no Studio History), then modules plus presets (Studio History owners). That is one Gate 1 and two Gate 2 rounds instead of four each. Module apply needs the module open in Studio, which is a product question for a side chat on a phone (P6).

### C7. E9 is not sized and should not gate the card UI (E9, UI-2) [substantive, ordering]
Evidence [R]: `folderGrants.ts` is the page side of a native, desktop-only grant store ("Desktop and store2 only"). Only its duration names transfer; an Android page has no such store. MC-14367 rules grants last one run; MC-14103 is a scope cut that names UI-2 as the follow-up.
Alternative: split by what needs storage. A `session` duration is page memory keyed by assistant id, cleared by every reload and restore by construction, with no persisted format; it can ship with the asker change. `remembered` is the only persisted part and gets its own sizing (where a device-local value lives on Android, what a restore does). UI-2's create and delete cards depend on E5 only; make the grant list a separate UI ticket so cards do not wait on a store (P7 for timing).

### C8. The side-chat key should be tagged, not a bare `chaId` [expensive to reverse, small now]
Evidence [R]: the sheet has a bucket per character, per group and one general bucket (`irisDialogue.ts:irisBucketKey`, `IRIS_GENERAL_KEY`). The design's `sideChatOf: <chaId>` covers characters only, and E8 removes the sheet. Where the side chat lives in a group chat or with nothing open is unstated (P3). A tagged value (kind plus id) costs nothing today and avoids a format change later. Keep `assistantId` as the second half of the pair; that part is sound.

### C9. The `builtin: 'iris'` record key is a second identity [small]
Evidence [R]: the design guards on `isBuiltinIris(id)` and its own mutant list rejects a guard "keyed on name not id". Nothing reads the `builtin` key. Either drop it or state that the id is the only authority and the key is never consulted. The fixed id itself is right: conversations bound to it survive a settings-only restore, and `folderGrants.ts` revokes on restore [R], so a shared id inherits no grant.

### C10. E3b overlaps PR #2576 too [ordering]
Evidence [R]: #2576 (open, mergeable) changes `conversationModel.ts`, `conversationStore.ts` and `utilityConversation.svelte.ts`. E3b changes `boundAssistantTurn`, adds an outcome writer beside `writeReminderCardOutcome`, and edits `runSendWith`: the same three files. The order table makes only E2b wait for #2576. Add it to E3b's row. No semantic conflict found: #2576 binds only a chat with no `assistantId`, and a side chat always has one.

### C11. E4's disclosure claims more than it checks [security wording]
Evidence [R]: `BackgroundDom.svelte` renders `risuChatParser(source + '\n' + embedding)` and then `ParseMarkdown(input, chara, 'back', …)`; `parser.svelte.ts` runs asset expansion and Markdown before the purifier. A classifier that runs the proposed text only through the purifier misses Markdown images and links, asset expansions, CBS output, and the effect of being joined to the module's embedding. E4-T3 tests parity with the purifier, while MC-13893 asks for parity with the renderer. Classify the output of the `'back'` chain, say CBS output can differ per chat, and word the card as "found in this code", not "exactly what will render". The tick rule itself is unaffected.

## RECOMMENDED STRATEGY
1. Revise section 6 around C1 and C2 first; E4, E5 and E6 all inherit the card record and the confirm.
2. Put P1, P3 and P4 to the maintainer before E2b's Gate 1, and P2 before E3b's.
3. Keep the order E2a and E4 in parallel, then E3b (after #2576 and #2372), then E2b and E5, then E6 as one batch, then UI-1 and the card half of UI-2, then E7 switched on by E8.
4. Fix E2a per C5 before its implementation starts; it is the first stage to write live data.

## NEXT INVESTIGATION
- Does `app_read` give the model the list indices the list tools need (design item 2)? If yes, no extra read tool; if no, the two Iris read tools are advertised with the restricted-target refusal. C1 does not depend on the answer.
- Can the snapshot step run against a loaded character that is not selected (needed to show a pending card for a "not open" target)? `snapshotProposal` takes any `character` [R]; check the list and script snapshots. If one needs the selected character, that kind shows "open it to view" until opened.
- How many conversations does a send-gate scan cost at 500 side chats? If `readableConversations` holds all turns in memory, P1's answer also bounds memory on a Note 9; measure before choosing an exempt rule.
- Where the conversation list and a root map are saved: if one save always carries both, E7's second marker is redundant; if not, keep both and name the root map as the authority.

## DO NOT
- Do not store labels, card rows, diff views, host lists or sizes in the card member: they are display data in one language and one build's escaping.
- Do not add a caller-passed confirm argument to apply: the existing rule is that no caller can assert a confirmation.
- Do not let E7 import while the sheet can still write, and do not ship UI-1 with imports on before E8.
- Do not re-create the bundled preset on every boot.
- Do not add any guard that refuses a plugin-added provider; C1-C11 need none. A plugin request cannot carry tools, so such a run simply has no cards.
- Do not relax the tick, the open-and-sole Apply rule, or the never-auto-approved rule to make cards easier to apply.

## Product questions (not decided here; recommended option first)
- P1 (E2b, E7): do side chats and imported Iris history count toward the 200-conversation limit and appear in delete-oldest? (a) Exempt from the count and from delete-oldest, still counted in total size. (b) Counted like any conversation. (c) A separate limit of their own. Scope answers: "Not in this ticket, build later" / "Never".
- P2 (E3b): after a card is applied, refused or discarded, keep its full proposed text on the turn? (a) Keep the labels and the outcome note only. (b) Keep the full text.
- P3 (E2b, E8): the side chat in a group chat or with no character open, which the sheet supports today. (a) One side chat per group and one general one. (b) No side chat there. (c) A new conversation each time.
- P4 (E2b): side chats of a character that is permanently deleted. (a) Kept as ordinary conversations, marked as belonging to a removed character. (b) Deleted with the character after the existing confirm names them.
- P5 (E2a): the `.bin` export warning and an untouched built-in Iris. (a) Not named while it has no persona, picture, state images or name change. (b) Always named like any assistant.
- P6 (E6b): applying a module card when the module is not open in Studio. (a) "Open it to apply", as for characters. (b) Build later: module cards wait for a way to apply without opening.
- P7 (E9): timing of remembered read grants. (a) Session grants with the asker now, remembered grants in a later ticket. (b) Both before UI-2.
- P8 (E2a): "reset to bundled" persona. (a) The text shipped in the installed build. (b) The persona stored in the Iris preset.

## UNCERTAINTY
- SIZING.md was not reopened; the render-chain and field-card claims inherited from it are accepted only as far as `BackgroundDom.svelte` and `irisProposal.ts` confirm them.
- I did not read `irisListApply.ts`, `irisListPlan.ts` or `irisScriptValidate.ts` in full. That list apply trusts stored members is inferred from the type comments and from the imports and member reads seen by grep.
- The size figures are arithmetic from the constants, not measurements.
- Whether the conversation store keeps every turn in memory was not checked.
- PR #2576 was read from its description and file list, not its diff.
