STATUS: PLAN READY

# E2b (#2642) side chats per character, group and general: stage plan, revision 3 (designer)

Base: worktree `C:/Projects/RisuAI/.claude/worktrees/e2b`, branch `claude/e2b` at db8eff2e2. Read-only; no repository writes. Authority: `Agents/stages/2374/DESIGN.md` sections 2, 8, 12 (the `importedFrom` shape only), 14, 17 (rev 6). Rulings: MC-14712, MC-14716, MC-15050, MC-15057, MC-13896 Q11/Q13, MC-15052 (`Kind: product ruling`); MC-15371 (`Kind: product ruling`, `Agents/mc/e2b.md`); MC-15370 (`Kind: scope cut`, follow-up #2647). Revision inputs: Gate 1 r1 `[REJECT]` (`g1-r1.md`) and Gate 1 r2 `[REJECT]` (`g1-r2.md`, F1-F3 substantive, E1-E6 editorial).

This file is self-contained. Revision 1 no longer exists, and nothing here points to it. Every test, mutant, acceptance row, risk and premise is restated below under one numbering, which is the only numbering in force. Where an id matches DESIGN section 8 (E2b-T1..T16), the scenario is DESIGN's, with the corrections noted in the row. Gate 1 r1 accepted rows by content, not by id. Gate 1 r3 should therefore judge each row as written here.

## Summary
- Engine stage, no screen. It covers: the record key `sideChatOf`; `findSideChat`, `openSideChat` and `startFreshSideChat`; the count exemption; the side-chat send target; the root pointer `sideChatAssistantId` with its setter, its `.bin`, settings and import handling, and `sideChatAssistant()`; pure display facts; and the locale keys. UI-1 (#2647) renders the settings row (MC-15370).
- Mechanism, reconsidered after the second reject: **one rule decides which conversation the shared open state may hold.** The rule is "a side chat enters the shared state only through a side-chat call or an explicit open of that record". **A side chat is a record or state where `sideChatOf` is present, whether this build can read it or not.** The rule has three enforcement points and one predicate pair:
  - the lock (`isUtilityWorkspaceLocked`);
  - the mode entry (`enterUtilityMode`);
  - the only automatic picker (`startupResume.ts` `newestEligible`).
- Readability decides only *which* side chat a record is (its target, and whether `findSideChat` can return it). It never decides *whether* the record is one. This removes the r2 split where an unreadable key opened as an ordinary chat (F3) and the resume gap (F1).
- F1: the startup resume skips every record with `sideChatOf` present (MC-15371 applied: the resume is the launch's Hybrid entry for the default assistant, `startupResume.ts:1-5`). Its row T34 is red on base.
- F3: `recordTargetOf` takes a stated input: the saved record's members when the conversation is saved, else the transient state. An unreadable key or a present `importedFrom` gives no target. Rows T36 and T37 are red on base.
- MC-15371 settles r2's OPQ-1 (option A). No product question blocks E2b. Presentation questions for UI-1 are listed under Open items.
- Size: about 420-520 source lines plus about 1,100 test lines. Two serial sonnet-coder dispatches (A: engine, send, entries, resume; B: pointer, import, backup), then the translator. Gate 2: opus-reviewer. The critical contracts are the persisted record key, the count and delete-oldest, the send target, and I11.

## Requirements and scope
In scope (DESIGN section 8, and the section 14 engine calls):
1. Record key `sideChatOf`: `{k:'character',id}` | `{k:'group',id}` | `{k:'general'}`. It is written once, at creation, through `newConversationRecord` (at both creation sites and at the measuring call), and never rewritten (MC-14712, MC-14716, MC-15050).
2. `findSideChat(key, assistantId)` returns the newest writable candidate by list position. The others are earlier side chats (MC-15057).
3. `startFreshSideChat` and `openSideChat` (find, else fresh), with the answers `'opened' | 'declined' | 'refused'`. The full record is never touched (MC-15057, I5).
4. I11: which conversation the shared open state may hold (MC-15371, MC-13896 Q13). Every path that puts a conversation into that state is in the entry table, and the startup resume is among them.
5. The send target comes from the key (`recordTargetOf`), never from the selection or the reading binding (MC-14712, G-S3). Its input is stated (F3).
6. Count exemption for a present `sideChatOf` or `importedFrom`. Total size still counts them (MC-15050).
7. Root pointer `sideChatAssistantId`:
   - read, set and cleared;
   - deleted when its assistant is removed and by `.bin` export;
   - kept by `.bin` import;
   - excluded from settings-only;
   - carried by a full `.rtb` (I9, MC-13896 Q13).
   
   No settings row (MC-15370).
8. Pure display facts: removed character, earlier side chat.
9. Locale: the new keys, the storage-full rewording and the count-label rewording (I8).

Out of scope:
- UI-1 (#2647): the side-chat screen, cards, markers, the settings row, how explicit opens present a side chat, the VN theme and the emotion hook. MC-15370 and MC-15210 are scope cuts and serve as background only.
- E7 (#2646): the Iris history import, the `importedFrom` writer and its character target branch.
- E9 grants.

## Approach and stages

### The rule (I11) and why it replaces per-entry patches
The shared open conversation (`utilityConversation`, `utilityConversation.svelte.ts:329`) is one object for Quick Chat, the Utility and Hybrid screens, Home and the launch. Two rejects came from paths into that object that the plan did not cover. The rule is therefore stated over the paths themselves, not over the screens:

- **Who may put a side chat there:** only `openSideChat`/`startFreshSideChat`, or `openUtilityConversation(id)` called for an id the user chose (History, a Home row, run-now on a schedule). All four `openUtilityConversation` production callers are listed in E9, and the grep is complete (Premises P11).
- **Who may never land on one:** an automatic picker. The only one is the startup resume (`startupResume.ts:87-110`). Of the readable-list scans, the other production consumers do not open a conversation (P17).
- **Who must leave one:** every mode entry. They all go through `enterUtilityMode`, and Home starts go through `newUtilityConversation`.
- **What counts as a side chat:** `Object.hasOwn(record, 'sideChatOf')`, the same presence test as the count exemption. In the open state this is `sideChat.kind !== 'none'`. An unreadable key is a side chat whose subject this build cannot name. It is fixed, left by the entries, skipped by the resume, exempt, carried, has no target, and `findSideChat` never returns it.

A separate open-conversation slot for side chats would remove the shared-object class outright, but both Gate 1 rounds judged that rewrite of `utilityConversation.svelte.ts` too large for this stage. This plan keeps their judgement and does not propose it.

### Dispatch A (engine, send path, entries, resume)
- `conversations/conversationModel.ts` (DBState-free, I7):
  - `SideChatKey`; `SIDE_CHAT_KEY = 'sideChatOf'`; `sideChatOf?: unknown` on `ConversationRecord`.
  - `SideChatRead = {kind:'none'} | {kind:'key', key: SideChatKey} | {kind:'unreadable'}`.
  - `readSideChatKey(record): SideChatRead`. It answers `none` **iff** `!Object.hasOwn(record, SIDE_CHAT_KEY)`, matching `readAssistantBinding` (`conversationModel.ts:121-127`). The reading rules:
    - `{k:'character'|'group', id}` is a key only when `id` is a non-empty string. A missing, empty or non-string `id` is unreadable.
    - `{k:'general'}` is general. An `id` member on it is ignored.
    - Extra members inside a known `k` are ignored when reading. They are carried, because the record is never rewritten.
    - Any other `k`, a missing `k`, or a value that is not a plain object is unreadable.
  - `isSideChatRecord(record)` = `readSideChatKey(record).kind !== 'none'`. This is the one definition of "is a side chat".
  - `exemptFromCount(record)` = `isSideChatRecord(record) || Object.hasOwn(record, 'importedFrom')`.
  - `sameSideChatKey(a, b)`: equal `k`; for character and group, equal `id`; general ignores ids.
  - There is no `v` on the key. DESIGN section 8 fixes the shape, and the forward path is a new `k`, which this build reads as unreadable. The record stays a side chat: exempt, no target, carried. That is I5's safe direction for an unknown member.
- New pure leaf `conversations/sideChat.ts` (no DBState, I7):
  - `findSideChatIn(list, key, assistantId)`. A candidate has a readable key equal to `key` (`sameSideChatKey`), is `readAssistantBinding` bound to `assistantId`, and has `readOnlyReason === null`. The highest list index wins. `createdAt` is never compared ([U] of section 8 is settled on list position; Gate 1 r1 accepted this on `addWhole`, `assemble.ts`, the overlay map and the fast-forward).
  - `earlierSideChatIds(list)`: the readable-keyed records that are not the `findSideChatIn` result for their (key, assistant) pair. A record with an unreadable key is never "the" side chat and never earlier; the list shows it as an exempt conversation.
  - `sideChatSubjectOf(record, slots)` returns one of:
    - `{kind:'character', chaId, removed}`, where `removed` is true when no slot (trashed or not) holds the chaId;
    - `{kind:'group', id}`;
    - `{kind:'general'}`;
    - `{kind:'unreadable'}`;
    - `null` for a record that is not a side chat.
    
    Display only; no write.
  - `recordTargetOf(read: SideChatRead, importedFromPresent: boolean)` returns `{kind:'rule'} | {kind:'none'} | {kind:'character', chaId}`:
    - `key` with `k:'character'` gives `character`;
    - `key` with group or general gives `none`;
    - `unreadable` gives `none`;
    - `none` with `importedFromPresent` gives `none` (E7 adds its character branch, E7-T10);
    - `none` without `importedFrom` gives `rule`.
- `conversations/conversationStore.ts`:
  - `newConversationRecord` gains an optional `sideChatOf?: SideChatKey`. It writes the member **only when given**, as a fresh plain object built field by field (`{k, id}` or `{k:'general'}`). It never writes `sideChatOf: undefined`, which would make every ordinary record "present" (M41).
  - `deletionCandidates` filters out `exemptFromCount` records.
  - New exports: `findSideChat(key, assistantId)` (over `readableConversations()`) and `nonExemptReadableCount()`.
- `utilityConversation.svelte.ts`:
  - State: `sideChat: SideChatRead` (interface `:258-314`; initial `{kind:'none'}` `:329-353`), reset to `{kind:'none'}` in `clearOpenConversation` (`:1199-1228`). Accessor `getUtilitySideChat()` returns a copy.
  - `openUtilityConversation` (beside `:2942-2943`) **always assigns** `sideChat` from `readSideChatKey(target.record)`, copying a key. It never keeps the previous value (T29), and it keeps `unreadable` as unreadable (T38, M40).
  - **Key-change invariant.** `sideChat` changes only in three places:
    - `clearOpenConversation`, which also sets a new `conversationId` (`:1210`);
    - `openUtilityConversation`, which sets `conversationId` (`:2919`);
    - `startFreshSideChat`, in the same synchronous stretch, right after `clearOpenConversation`.
    
    So `runSendWith`'s stale check (`:1808-1813`) needs no key comparison. Every path that removes the open saved record clears the open state (`:2966`, `:2987`, `:3018`; P16). An unsaved state therefore never holds `unreadable`.
  - **The lock.** `isUtilityWorkspaceLocked()` (`:490-492`) becomes `turns.length > 0 || runId !== null || preparing || sideChat.kind !== 'none'`. Its doc and the `assistantId` doc (`:275`) say that a side chat is fixed for its whole life, and that only New, an open-other or a non-side-chat entry leaves it. Through their existing lock checks, `setUtilityWorkspace` (`:502`), `setUtilityAssistant` (`:523`) and `setUtilityMode` (`:578`) then refuse a change. No setter gets its own refusal (M26 is that shape).
  - **The mode entry.** In `enterUtilityMode` (`:2808-2827`), the early return at `:2812` becomes `if (utilityConversation.mode === mode && utilityConversation.sideChat.kind === 'none') return true`. Nothing else changes. A side chat is locked, so control reaches the existing path:
    1. `preparing` refuses (`:2817`);
    2. `newUtilityConversation(confirmDiscard)` runs (`:2823`);
    3. `setUtilityMode(mode)` runs.
    
    `needsDiscardAsk` (`:2777-2779`) asks only when a run is live or the conversation is unsaved and not empty. An empty draft or an idle saved side chat is therefore left with no ask, and a declined ask changes nothing.
  - **`startFreshSideChat(key, assistantId, confirmDiscard)`**, written out rather than calling `newUtilityConversation`:
    1. If `preparing`, or `!canStartHybrid(assistantId)` (`hybridPersona.ts:28`), answer `'refused'` before any ask. This adopts the Gate 1 r2 advisory.
    2. When `needsDiscardAsk()`, ask; a declined ask answers `'declined'`.
    3. Re-check `preparing` and `canStartHybrid(assistantId)`. Either failing answers `'refused'` with the open conversation unchanged.
    4. With no await in between, run `stopUtility()` and `clearOpenConversation()`, then assign `mode = 'hybrid'`, `assistantId` and `sideChat = {kind:'key', key: copy}`. These are direct assignments, because the setters refuse once the key is set.
  - **`openSideChat(key, assistantId, confirmDiscard)`**:
    1. If the open conversation is unsaved **and has turns**, its `sideChat` is a key equal to `key`, and its `assistantId` equals `assistantId`, answer `'opened'` with no change and no ask. Re-entering a side chat that ran unsaved (a declined total-size prompt) must not ask to discard its own turns. An *empty* same-pair draft is not kept: it goes through steps 2-4, with no ask, so the full record is offered again (DESIGN section 8, "until that first send, reopening finds the full record again").
    2. Else `findSideChat(key, assistantId)`. When it finds a record, call `openUtilityConversation(id, asked)`, where `asked` wraps `confirmDiscard` and records that the user answered.
    3. If that call answers `'unavailable'`, fall through **once** to `startFreshSideChat`. Reuse consent (`async () => true`) only when `asked` recorded an answer; otherwise pass the original `confirmDiscard`. This holds whatever awaits a later refactor adds (Gate 1 r2 E5). `'declined'` answers `'declined'`.
    4. When nothing is found, call `startFreshSideChat`.
  - Creation sites: `openAsConversation` (`:1397-1404`) and the direct create (`:1873`) pass `sideChatOf: sideChat.kind === 'key' ? sideChat.key : undefined`. The measuring call at `:1502-1504` uses `openAsConversation`, so the measured record carries the key, and so does the exemption in step 6.
  - `prepareSend` step 6 (`:1541-1542`):
    `remove = saved === undefined && limits.count > 0 && !exemptFromCount(measured.record) ? Math.max(nonExemptReadableCount() - limits.count + 1, 0) : 0`.
    `candidates` come from the filtered `deletionCandidates`. The total-size loop (`:1545-1561`) is unchanged, so total size still counts side chats.
  - **Target input (F3).** In `runSendWith`, in the same synchronous stretch as today's target read (after the stale check at `:1808-1813`, replacing the head of `:1833-1846`):
    1. `const savedNow = getSavedConversation(conversationId)`.
    2. `input = savedNow !== undefined ? { read: readSideChatKey(savedNow.record), importedFromPresent: Object.hasOwn(savedNow.record, 'importedFrom') } : { read: utilityConversation.sideChat, importedFromPresent: false }`.
    3. `recordTargetOf(input.read, input.importedFromPresent)` decides:
       - `character`: `appDataTargetAtStart = appDataTargetOfEntry(appDataTargetOfChaId(chaId) ?? undefined)`, `readingEpochAtStart` stays null, and `clearAppDataReading` is not called;
       - `none`: the target is null, with no binding read or clear;
       - `rule`: today's code, unchanged.
    
    A first send reads the transient state, because the record is created later in the stretch (`:1871`). The stale check guarantees that `savedNow` matches `prepared.savedAtStart`.
- `appDataReading.svelte.ts`: factor `appDataTargetOfChaId(chaId): character | null` (find the slot, then `listable`) out of `appDataReadingEntry` (`:32-40`). `appDataReadingEntry` calls it.
- `src/lib/Utility/startupResume.ts` (F1): in `newestEligible` (`:87-110`), add `if (isSideChatRecord(record)) continue` beside the workspace check. Presence is tested, so an unreadable newer-build key is skipped too. Update the module doc (`:1-5`): "never a side chat (MC-15371)".
- `src/lang/en.ts`: the keys below.

**Entry table: every path that puts a conversation into the shared open state, or acts on it.** A "draft" is unsaved and empty, from `startFreshSideChat`. The evidence is source reads (reasoning).

| # | entry (callers) | path | over a side-chat draft | over a saved side chat, idle (readable or unreadable key) | rows |
|---|---|---|---|---|---|
| E1 | Utility entry `openUtilityEntry('utility')` (`HomeModeSwitcher.svelte:105`; `hybridEntry.ts:43-53`) | `enterUtilityMode('utility')` | mode differs and the conversation is locked: New with no ask, mode `utility`, `sideChat` none, screen opens, true | same | T22 |
| E2 | Hybrid entries `openUtilityEntry('hybrid')`, `openHybridEntry` (`PlusSheet.svelte:332`; `hybridEntry.ts:131-137`) | `enterUtilityMode('hybrid')` | shortcut skipped: New with no ask, `sideChat` none, then `bindAppDataReading(readingChaId)` | MC-15371: the same; the record is untouched | T22, T25, T38 |
| E3 | Quick Chat `enterQuickChatConversation` (`compactController.svelte.ts:161`, `:200`; `hybridEntry.ts:60-77`) | `enterUtilityMode('hybrid')`, then the default bind (`:69-75`) | New with no ask; the now-unlocked empty Hybrid conversation gets `defaultAssistant()` by today's rule; the first send stores no `sideChatOf` | MC-15371: the same | T21, T25, T38 |
| E1-E3 | the same, over a side chat with a live run or unsaved turns | `needsDiscardAsk` | the existing ask; declined: false and nothing changes; accepted: New | same | T24 |
| E4 | Utility-screen mode radio `chooseMode` (`UtilityScreen.svelte:378-385`) | `setUtilityMode` | radio disabled with "Start New to switch." (`modeLocked` `:171`; `en.ts:6433`); a call refuses | same | T18 |
| E5 | Utility-screen preset and assistant pick (`UtilityScreen.svelte:352-375`) | `setUtilityAssistant` / `bindSavedConversation` | options disabled (`:332`, `:647`); a call refuses | `bindAvailability` answers `'bound'`: a side chat is always bound (`:3039-3041`) | T18 |
| E6 | Workspace picker (`workspacePick.ts:13-31`; `WorkspacePicker.svelte:14`, `:36-58`) | `setUtilityWorkspace` | the picker shows the fixed choice with `pickerLocked` (`en.ts:7359`); a call refuses, so no side chat from this build stores a workspace | same | T23 |
| E7 | New `newUtilityConversation` (`UtilityScreen.svelte:561`) | `clearOpenConversation` | `sideChat` none | `sideChat` none | T19 |
| E8 | Home starts `startHomeConversation` (`managerStart.ts:62`, Home chips, the resume's fresh arm `startupResume.ts:77`; `hybridEntry.ts:167-208`) | New first, then the setters on an unlocked conversation | `sideChat` none, then the target applies as today | same | T19 |
| E9 | Explicit open of a chosen id, `openUtilityConversation`: History (`ConversationHistory.svelte:91`); Home rows through `openHomeConversation` (`HomeHybrid.svelte:92` via `openHybridConversation`, `HomeUtility.svelte:91`); run-now on a schedule's conversation (`runNowAction.ts:126`, `:191`) | replaces the state | `sideChat` taken from the opened record, `none` for an ordinary record | same. How these surfaces present a side chat is UI-1's (U1) | T29, T38 |
| E9a | **Startup resume (automatic)** `planStartupResume` (`startupResume.ts:113-133`), opening through `openHomeConversation` (`:76`, `:143`) | `newestEligible` | n/a (the launch holds no side chat) | **never picked**: a record with `sideChatOf` present is skipped, so the next eligible record or a fresh chat is planned (MC-15371) | T34 |
| E10 | Show-only: `openUtilityScreen`, `openUtilityHistory`, `openFullChat`, `openWaitingQuestions` (`hybridEntry.ts:99-142`, `:245-247`); the plus-sheet Utility item (`PlusSheet.svelte:329`, `utilityOpen.set(true)`) | the screen opens, the state stays | kept: the screen shows the side chat with E4-E6 locked; the waiting questions of a side-chat run stay answerable | same. Presentation is UI-1's (U1) | T26 |
| E11 | Delete of the open conversation: `deleteSavedConversation`, `deleteAllSavedConversations`, a peer's deletion `forgetConversationDeletedElsewhere` (`:2966`, `:2987`, `:3018`) | `clearOpenConversation` | n/a (unsaved) | `sideChat` none | T19 |
| E12 | Assistant deletion: `stopAssistantRun` / `refreshAssistantTier` (`:537-558`) | read-only `'assistant'` | the draft turns read-only; the key stays; E1-E3, E7 and E8 leave it | as today | none new |
| E13 | Quick Chat compact send `sendUtility` (`QuickChatCompact.svelte:101`) | sends to the open conversation | after E3 the compact view never holds a side chat; a side chat started *while* the view is shown is UI-1's entry concern (U2) | same | none (UI-1) |

### Dispatch B (pointer, import, backup)
- `storage/database.svelte.ts` (beside `:1032`): `sideChatAssistantId?: string`.
- `assistants/assistantModel.ts`: `sideChatAssistant(): AssistantView | undefined`. A string that names a readable assistant (`findAssistant`) gives that assistant. Absent, non-string or stale gives the built-in (`BUILTIN_IRIS_ID`, `builtinIris.ts:8`) when `findAssistant` finds it, else undefined. Nothing is written.
- `assistants/assistantStore.ts`: `setSideChatAssistant(id)` and `clearSideChatAssistant()`, beside the default setters (`:364`, `:370`). `removeAssistantRecord` (`:379-387`) deletes the pointer when it names the removed id.
- `drive/backuplocal.ts` (beside `:427`): `delete plain.sideChatAssistantId`.
- `drive/storeImport.ts`:
  - `pageAssistants` (`:847-848`) returns the pointer;
  - the destructure at `:957` takes it;
  - both request objects pass it: the **stream** arm at `:1008-1010` (`streamRequest`, consumed at `:1018` and `:1042`) and the **whole-tree** arm at `:1050`.
- `storage/store2/legacy/importTree.ts`: the request field (beside `:121`), the `applyImportOverlay` Pick (`:303`) and body (`:365`, `:374-375` pattern), and the `:512` Pick.
- `storage/store2/legacy/importStream.ts:67`: the `StreamPrepareRequest` Pick gains the key. This is for type consistency only, an equivalent edit. Neither a test nor `pnpm check` catches its omission (Gate 1 r2 E1: the request passes as a variable and a spread, and `importStream.ts:189` forwards `request` whole). It is therefore not a mutant.
- `drive/rtb/settingsFields.ts:236`: added to `EXCLUDED_BY_NAME`.

Then the translator writes the 7 locales for the new and reworded keys (MC-058).

## Expected files
Coder write list (under `src/`):
- Dispatch A:
  - `ts/process/utility/conversations/conversationModel.ts`
  - `ts/process/utility/conversations/sideChat.ts` (new)
  - `ts/process/utility/conversations/conversationStore.ts`
  - `ts/process/utility/utilityConversation.svelte.ts`
  - `ts/process/utility/appDataReading.svelte.ts`
  - `lib/Utility/startupResume.ts`
  - `lang/en.ts`
  - tests:
    - `ts/process/utility/conversations/tests/sideChat.test.ts` (new)
    - `ts/process/utility/tests/sideChatSend.svelte.test.ts` (new; the harness of `conversationPipeline.svelte.test.ts`)
    - `ts/process/utility/tests/sideChatTarget.svelte.test.ts` (new; the mock set and `send`/`call` helpers of `hybridAppDataRun.svelte.test.ts:20-33`; target observed through `app_read_chat`, as T-RUN4 does at `:323-340`)
    - `lib/Utility/tests/sideChatEntries.svelte.test.ts` (new; the harness of `hybridEntry.svelte.test.ts`: real engine, mocked `request` and `alertConfirm`)
    - `lib/Utility/tests/startupResume.plan.test.ts` (T34; the `chat()` helper at `:81-90`)
    - `ts/characters.memberRecordKept.test.ts` (T6a)
- Dispatch B:
  - `ts/storage/database.svelte.ts`
  - `ts/process/utility/assistants/assistantModel.ts`
  - `ts/process/utility/assistants/assistantStore.ts`
  - `ts/drive/backuplocal.ts`
  - `ts/drive/storeImport.ts`
  - `ts/storage/store2/legacy/importTree.ts`
  - `ts/storage/store2/legacy/importStream.ts`
  - `ts/drive/rtb/settingsFields.ts`
  - tests:
    - `ts/process/utility/assistants/tests/assistantStore.svelte.test.ts` (T14, T39)
    - `ts/storage/tests/assistantsDirty.svelte.test.ts` (T31)
    - `ts/storage/tests/store2/assistantsKind.test.ts` (T30)
    - `ts/drive/tests/binImportAssistants.svelte.test.ts` (T4)
    - `ts/drive/tests/binExportAssistants.svelte.test.ts` (T20)
    - `ts/drive/tests/rtb/settingsExcludesAssistants.test.ts` (T7, `.rtb` half)
- Translator: `lang/cn.ts`, `de.ts`, `es.ts`, `ja.ts`, `ko.ts`, `vi.ts`, `zh-Hant.ts`.

Every named test file exists at db8eff2e2 (`git ls-files`), except the four marked new. The only `src/lib` application file is `startupResume.ts`. The entry contract otherwise comes from the engine's lock and `enterUtilityMode`, which `hybridEntry.ts`, `UtilityScreen.svelte` and `WorkspacePicker.svelte` already read.

Drift (checked): `git diff --stat db8eff2e2 origin/main` (78caf19b7) over these paths shows only the 8 `src/lang/*.ts` files (+14 lines each), plus two rtb test files that are not in this list. The `en.ts` lines cited here (6433, 6521, 6529-6530, 6580, 6735, 7359) are base lines and may shift. Before dispatch, the Orchestrator re-runs the check and names these 8 locale files (Gate 1 r2 E6).

## Invariants and compatibility
- I1-I3, I10: untouched.
- I4: no plugin refusal. `startFreshSideChat` refuses only for `!canStartHybrid` or `preparing` (MC-15052).
- I5/MC-350:
  - `sideChatOf` is open JSON. An unreadable value is carried, exempt, fixed, and has no target.
  - Opening, entering, leaving, finding or resuming never writes a side-chat record. The full side chat is byte-equal after a fresh start.
  - A stale `sideChatAssistantId` reads as absent and is never rewritten.
- I6: writes go through the copy-on-write writer or a root assign/delete. The dirty effect covers root keys (T31).
- I7: `sideChat.ts` and `conversationModel.ts` stay DBState-free.
- I8: all 8 locale files.
- I9: pointer handling per DESIGN section 8 (Dispatch B).
- **I11 (MC-15371, MC-13896 Q13): which conversation the shared open state may hold.**
  - (a) A side chat enters it only through `openSideChat`/`startFreshSideChat` or an explicit `openUtilityConversation(id)` (E9).
  - (b) No automatic picker selects a record with `sideChatOf` present (E9a).
  - (c) While `sideChat.kind !== 'none'`, the assistant, mode and workspace cannot change, and every mode entry leaves it through New with the existing ask (E1-E3).
  - (d) `sideChat` changes only together with `conversationId`.
  - (e) No send outside a side chat stores `sideChatOf`, because only `startFreshSideChat` sets a key on an unsaved state.
  - (f) No side-chat record from this build carries a workspace, so `findSideChat`'s writable test (`readOnlyReason` only) never returns a record that opens read-only for a workspace reason.
- MC-175/223: upstream never sees either key, because conversations are left out of `.bin` (`backuplocal.ts` `utilityConversations`) and the pointer is deleted. Upstream-to-fork import keeps the page's pointer and conversations.
- Older fork builds: they count side chats, their `.bin` import drops the pointer and their export would write the pointer string. The fork has never shipped (MC-011), and MC-350 binds later builds (R4).
- Quick Chat keeps `defaultUtilityAssistantId` (MC-13896 Q13; T7, T21).

## Acceptance scenarios
- A1 The tagged key is written once at both creation sites, as a fresh plain object, and is found after a store2 reload (T1, T16, T35, T30).
- A2 One side chat per (key, assistant) for each kind. The newest writable one by list position opens; the others are earlier (T2, T5, T11).
- A3 Count exemption: side chats and Iris history neither count nor are offered, and a new side chat is never prompted by the count (T3, T8, T15).
- A4 Total size still counts side chats, but deletion offers only ordinary conversations (T13).
- A5 A full side chat gets a fresh start; the full record stays byte-equal and exempt (T12).
- A6 Send target (MC-14712): a character key targets that character whatever is selected; group, general, unreadable and `importedFrom` records have no target. This holds unsaved and saved (T9, T10, T17, T36, T37).
- A7 Pointer lifecycle: kept by `.bin` import, deleted by `.bin` export and by assistant removal, excluded from settings-only, carried by store2/`.rtb` config, seen by the dirty effect, read with the built-in fallback; Quick Chat unaffected (T4, T7, T14, T20, T30, T31, T39).
- A8 Display facts: removed character, earlier side chats, unreadable not earlier; a purge never touches conversations (T6, T6a, T11, T32).
- A9 Scale: 500 side chats on the send gate (D1 desktop lower bound, DEV1 Note 9 soft bar).
- A10 A side chat is fixed; the Utility screen's controls read locked (T18, T23).
- A11 Entries over a draft: the Utility and Hybrid entries leave it with no ask; Quick Chat leaves it, binds the default and stores no key; show-only entries keep it; New, Home starts and deletes clear it; an open-other replaces it (T19, T21, T22, T26, T29).
- A12 With a live run or unsaved turns, every leaving entry asks, and a declined ask changes nothing (T24).
- A13 MC-15371 over a saved side chat, readable or unreadable: the Hybrid and Quick Chat entries leave it with no ask and the record is untouched; `openSideChat` reopens the readable one (T25, T38).
- A14 `openSideChat`/`startFreshSideChat` answers: same-pair unsaved turns are kept; an empty same-pair draft re-offers the full record; a record deleted during the ask gives one ask then a fresh draft; preparing and persona-less refuse (T19, T27, T28, T33).
- A15 Key reading rules (T32).
- A16 The startup resume never opens a side chat (T34).
- A17 Locale parity (L1).

## Required tests
Classes: R regression reproducer, C compatibility guard, D diagnostic.
- **base-red**: the row fails on db8eff2e2 for the stated reason. Each such fixture adds the member to a `newConversationRecord` output, the shape T35 proves equal to the new producer's (MC-329). Base therefore reads the record as it will be written.
- **mutant-only**: the row needs a new API or a state the base cannot reach, so its red evidence is the named mutant.

Every R row is DESIGNED, NOT DEMONSTRATED until the coder shows the failure: on db8eff2e2 for base-red rows, under the named mutant for mutant-only rows. An import, setup or missing-export failure does not count.

| id | scenario | class | pre-fix base and expected failure | fixture | file |
|---|---|---|---|---|---|
| E2b-T1 | a first side-chat send (direct create) stores `sideChatOf` equal to the key; after a store2 encode/assemble round trip `findSideChat(K, A)` returns the same id | R | mutant-only (M14b) | `startFreshSideChat`, send, real encoder/assembler as `assistantsKind.test.ts` | sideChatSend |
| E2b-T2 | `openSideChat(K, A)` twice (after a first send) gives the same id; `openSideChat(K, B)` gives a new draft, and after its send a second record | R | mutant-only (M1, M43) | two assistants via the store writer | sideChatSend |
| E2b-T3 | 200 ordinary records, plus 50 side-chat and 10 `importedFrom: 'current_dialogue'` records (all older); count limit 200; a new ordinary send asks with `remove = 1`, and the offered oldest is ordinary | R | **base-red**: base computes 260 − 200 + 1 = 61 and offers a side chat (the oldest); killed by M2, M3, M42 | records from `newConversationRecord` + the member, saved through the store writer | sideChatSend |
| E2b-T4 | a `.bin` import keeps the page's `sideChatAssistantId`, on the whole-tree arm and the stream arm | R | **base-red**: base replaces it with the `.bin`'s absent value; killed by M4, M5 | `.bin` from the real exporter (MC-329), existing two-arm harness | binImportAssistants |
| E2b-T5 | group (`{k:'group', id}`) and general side chats: one each per assistant; a group key never matches a character key with the same id | R | mutant-only (M6, M43) | group slot fixture | sideChatSend |
| E2b-T6 | `sideChatSubjectOf`: a purged character's key gives `removed: true`; a trashed holder gives `removed: false`; the record stays listed and exempt | C | passes once the function exists; guards the display fact (M20 turns it red) | slots arrays | sideChat.test |
| E2b-T6a | `removeChar` (`permanentForce`) and `removeTrashedCharacters` leave `utilityConversations` (with a side chat keyed to the purged chaId) canonical-equal | C | passes before and after: no purge path writes conversations | the existing mock set; the record built as in T3 | characters.memberRecordKept |
| E2b-T7 | with `sideChatAssistantId = B` and default D (both with personas): `enterQuickChatConversation()` binds D; a settings-only `.rtb` does not carry the pointer | C | passes before and after (the pointer is unknown on base and not a settings field); M18, M19 turn it red | real `.rtb` writer; the entries harness | sideChatEntries (Quick Chat), settingsExcludesAssistants (`.rtb`) |
| E2b-T8 | 200 ordinary records, count limit 200; the first send of a new side chat: no prompt, saved with its key | R | mutant-only (M7, M14b) | as T3 | sideChatSend |
| E2b-T9 | X's draft side chat (`{k:'character', id: X}`) sent with Y selected: `app_read_chat` returns X's chat; with X trashed: REFUSAL | R | mutant-only (M8) | two characters, an opted-in assistant | sideChatTarget |
| E2b-T10 | a general draft with the reading binding set to X and no selection: REFUSAL; a group draft with a character selected: REFUSAL | R | mutant-only (M9) | `bindAppDataReading` | sideChatTarget |
| E2b-T11 | two records for one pair: the later list position opens; a later read-only (newer `mode`) record is skipped for the earlier writable one; the other is in `earlierSideChatIds` and stays exempt; the later record with the smaller `createdAt` still opens | R | mutant-only (M10, M11, M12) | records from `newConversationRecord({sideChatOf})` | sideChat.test |
| E2b-T12 | full side chat (`conversationBytes` 64 KiB, `LIMIT_MIN`; a 16 KiB setting clamps up): the send gives `conversation-full`; `startFreshSideChat` opens a draft with the same key; after its first send `findSideChat` returns it; the full record is canonical-equal and still exempt | R | mutant-only (M15) | limits via the store | sideChatSend |
| E2b-T13 | total size: side chats fill most of the total; a new ordinary send offers only ordinary records, oldest first; when they are not enough, `storage-full` | R | **base-red**: base offers the older side chats first; killed by M3 | as T3, with `totalBytes` set | sideChatSend |
| E2b-T14 | `removeAssistantRecord` of the pointed-at assistant deletes `sideChatAssistantId`; another assistant's removal keeps it | R | **base-red**: the seed is `Reflect.set(DBState.db, 'sideChatAssistantId', id)`; base leaves it; killed by M16 | the store writer | assistantStore |
| E2b-T15 | 150 ordinary records, count limit 100; the first send of a new side chat: no prompt, saved with its key; a new ordinary send then asks with `remove = 51` | R | mutant-only (M2, M13) | as T3 | sideChatSend |
| E2b-T16 | a side chat that first ran unsaved (a declined total-size prompt) and is later saved whole through `openAsConversation` carries `sideChatOf` and is returned by `findSideChat` | R | mutant-only (M14a) | total limit forcing the prompt, then raised | sideChatSend |
| E2b-T17 | a saved record `{k:'character', id: Y}` (bound to the opted-in assistant) opened with `openUtilityConversation` while X is selected; a send's `app_read_chat` returns Y's chat, never X's | R | **base-red**: base takes the selection, so X's chat is returned; killed by M8 | record as T3, saved through `createConversation` with one turn | sideChatTarget |
| E2b-T18 | side-chat draft: `isUtilityWorkspaceLocked()` true; `setUtilityAssistant(B)`, `setUtilityAssistant(null)` and `setUtilityMode('utility')` are false; key, assistant and mode unchanged | R | mutant-only (M21) | draft from `startFreshSideChat` | sideChatSend |
| E2b-T19 | over a side-chat draft, New (`newUtilityConversation`) and `startHomeConversation('hybrid', {assistantId: B})` give `sideChat` none, and the next first ordinary send stores no `sideChatOf`. `deleteSavedConversation` of an open saved side chat gives `sideChat` none. `startFreshSideChat` for a persona-less assistant answers `'refused'` with no ask and the open state unchanged | R | mutant-only (M22, M45) | - | sideChatSend (New, delete, refusal), sideChatEntries (Home start) |
| E2b-T20 | `.bin` export of a page holding `sideChatAssistantId` writes no such key | R | **base-red**: the seed is `Reflect.set`; base carries the unknown root key; killed by M17 | the real exporter | binExportAssistants |
| E2b-T21 | Quick Chat over an empty side-chat draft (side-chat assistant A, default D with a persona; second case D = A): `enterQuickChatConversation()` true, `alertConfirm` not called, `conversationId` changed, `sideChat` none, `assistantId` D. On the first send the record has no `sideChatOf` member (`Object.hasOwn` false) and binds D; `findSideChat(K, A)` is undefined | R | mutant-only (M25, M41; with D = A the key assertion alone kills M25) | assistants via the store writer; `h.request` reply | sideChatEntries |
| E2b-T22 | `openUtilityEntry('utility')` over a draft: true, mode `utility`, `sideChat` none, `utilityOpen` true, no ask. `openHybridEntry({readingChaId: X})` over a draft: true, `sideChat` none, `readingChaId()` X | R | mutant-only (M26 for the Utility half, M25 for the Hybrid half) | as `hybridEntry.svelte.test.ts` | sideChatEntries |
| E2b-T23 | `setUtilityWorkspace(W)` and `pickUtilityWorkspace(W)` on a draft: false and `'refused'`; `workspaceId` null, key unchanged; after the first send the record has no `workspaceId` | R | mutant-only (M21, M27) | one workspace record | sideChatEntries |
| E2b-T24 | side chat with unsaved turns (T16 fixture): the Quick Chat entry asks once; declined: false, key and turns unchanged; accepted: fresh, `sideChat` none | R | mutant-only (M28) | confirm stub false, then true | sideChatEntries |
| E2b-T25 | MC-15371, readable key: a saved side chat `{k:'general'}` bound to A, opened through `openUtilityConversation` and idle. Each of `openHybridEntry()` and `enterQuickChatConversation()`: no ask, new `conversationId`, `sideChat` none; the record is canonical-equal. Then `openSideChat({k:'general'}, A)` answers `'opened'` with the same id | R | **base-red** for the entry half (base: the mode-equal shortcut keeps `conversationId`); mutant-only for the reopen half (M29, M25) | record as T3, saved through `createConversation` | sideChatEntries |
| E2b-T26 | `openUtilityScreen()` and `openUtilityHistory()` over a draft: key, assistant and `conversationId` unchanged | R | mutant-only (M30) | - | sideChatEntries |
| E2b-T27 | unsaved side chat with turns for (K, A) open: `openSideChat(K, A)` answers `'opened'`, confirm not called, turns kept (with and without an older full record saved for the pair). An *empty* same-pair draft with a full record saved: `openSideChat` opens the full record with no ask | R | mutant-only (M31) | T16 fixture | sideChatSend |
| E2b-T28 | open ordinary unsaved conversation with turns; saved side chat S for (K, A); the confirm stub deletes S through `deleteSavedConversation` and answers true: `openSideChat` answers `'opened'`, a fresh draft with key K and assistant A, confirm called exactly once | R | mutant-only (M32) | the store writer | sideChatSend |
| E2b-T29 | `openUtilityConversation(ordinaryId)` over a draft: `sideChat` none; `openUtilityConversation(sideChatId)` over an ordinary state: `sideChat` is the record's key, a copy (not the record's object) | R | mutant-only (M33) | two saved records | sideChatSend |
| E2b-T30 | store2: the config field `sideChatAssistantId` (string, and the non-string 7) and a record's `sideChatOf` extra (readable and `{k:'module', id:'m'}`) round-trip verbatim through the real encoder and assembler, and no requirement token is written | C | passes before and after: config and record extras travel (`bodies.ts:13-16`, `assemble.ts:309-316`) | the `assistantsKind.test.ts` encoder | assistantsKind |
| E2b-T31 | `setSideChatAssistant` and `clearSideChatAssistant` are seen by the generic top-level dirty effect, as the default id is | C | the generic effect passes before and after; the new setter cannot run on base, so this pins the premise only | existing harness | assistantsDirty |
| E2b-T32 | `readSideChatKey`: `{k:'character'}`, `{k:'character', id:''}`, `{k:'group', id:5}`, `'x'`, `null`, `{}` are unreadable; `{k:'general', id:'x'}` is general; `{k:'character', id:'c', extra:1}` is character c; `{k:'module', id:'m'}` is unreadable, `isSideChatRecord` true, exempt, and not in `earlierSideChatIds`; a record without the member is `none`. A record holding the extra member is canonical-equal after `findSideChat` and a send | R | mutant-only (M34, M44) | records from `newConversationRecord` + the value | sideChat.test |
| E2b-T33 | `startFreshSideChat` while a first send is `preparing`: `'refused'`, key and turns unchanged; after the send settles it works | R | mutant-only (M35) | held send as in `hybridFlip.svelte.test.ts` | sideChatSend |
| E2b-T34 | **(F1)** `planStartupResume` with default D, an ordinary Hybrid chat O for D (`updatedAt` 5) and a newer chat S for D (`updatedAt` 9): (a) S has `sideChatOf: {k:'general'}`: plan `{kind:'open', id: O}`; (b) S has `sideChatOf: {k:'module', id:'m'}`: plan open O; (c) S only: plan `{kind:'fresh', assistantId: D}` | R | **base-red**: on db8eff2e2 a record with an extra `sideChatOf` member is eligible, so base plans open S in (a) and (b) and open S in (c); killed by M36 (all three) and M37 (b) | the file's `chat()` helper (`newConversationRecord` producer) + the member | startupResume.plan |
| E2b-T35 | producer parity: `newConversationRecord({..., sideChatOf: K})` deep-equals `{...newConversationRecord({...}), sideChatOf: K}` for each kind; the stored key is a plain object that is not the input object (mutating the input afterwards leaves the record unchanged); without `sideChatOf`, `Object.hasOwn(record, 'sideChatOf')` is false. Engine half: after a side-chat first send, the stored `sideChatOf` is not the object held in `utilityConversation.sideChat` | R | mutant-only (M23, M41) | - | sideChat.test (producer), sideChatSend (engine half) |
| E2b-T36 | **(F3)** a saved record with `sideChatOf: {k:'module', id:'m'}`, bound to the opted-in assistant, opened with `openUtilityConversation` while X is selected: a send's `app_read_chat` is REFUSAL (no target) | R | **base-red**: base takes the selection, so X's chat is returned; killed by M38 | record as T3, saved through `createConversation` | sideChatTarget |
| E2b-T37 | **(F3)** a saved record with `importedFrom: 'current_dialogue'` (DESIGN section 12's key shape), bound to the opted-in assistant, opened while X is selected: REFUSAL | R | **base-red**: base takes the selection; killed by M39 | as T36 | sideChatTarget |
| E2b-T38 | single rule, unreadable key: the saved record of T36 opened and idle. `isUtilityWorkspaceLocked()` is true. Each of `openHybridEntry()` and `enterQuickChatConversation()`: no ask, new `conversationId`, `sideChat` none; the record is canonical-equal | R | **base-red** for the entry assertions (base: the mode-equal shortcut keeps `conversationId`); M40 and M25 also turn it red | as T36 | sideChatEntries |
| E2b-T39 | `sideChatAssistant()`: absent gives the built-in; a stale id gives the built-in, with `DBState.db.sideChatAssistantId` unchanged; a readable id gives it; absent with no built-in gives undefined | R | mutant-only (M24) | the store writer; built-in seeded as `builtinIris.svelte.test.ts` does | assistantStore |
| E2b-L1 | localeParity over the new and reworded keys | C | passes after the translator | - | existing |
| E2b-D1 | desktop: 500 side chats plus 200 ordinary; time `prepareSend` step 6 and `findSideChat`, and heap after load | D | lower bound only (i9/3090) | `newConversationRecord` records | scratch, outside the repository |
| E2b-DEV1 | Note 9: the same measurement, synthetic data (MC-1666; soft bar) | D | owed in the PR, device session | as D1 | device run |

## Mutants to kill
Each mutant breaks one rule. "Must fail" names the repository row.

| id | mutant | breaks | must fail |
|---|---|---|---|
| M1 | `openSideChat` never calls `findSideChat` (always fresh) | one per pair | T2 |
| M2 | step 6 counts `readableConversations().length` | count exemption | T3, T15 |
| M3 | `deletionCandidates` keeps exempt records | candidates | T3, T13 |
| M4 | `pageAssistants` (`storeImport.ts:847-848`) or the overlay body (`importTree.ts` beside `:374-375`) drops the pointer | `.bin` keep, both arms | T4 |
| M5 | the stream request object (`storeImport.ts:1008-1010`) omits the pointer | stream arm | T4 (stream arm) |
| M6 | the group key is written as `{k:'character', id}` (bare chaId) | key kinds | T5 |
| M7 | the step-6 condition drops `!exemptFromCount(measured.record)` | new side chat prompted | T8 |
| M8 | `recordTargetOf` gives `rule` for a character key | target from the selection | T9, T17 |
| M9 | `recordTargetOf` gives `rule` for general | target from the binding | T10 |
| M10 | `findSideChatIn` returns the first candidate | newest wins | T11 |
| M11 | `findSideChatIn` ignores `readOnlyReason` | writable test | T11 |
| M12 | `findSideChatIn` orders by `createdAt` | list position | T11 |
| M13 | step 6 uses `nonExemptReadable − count + (exempt ? 0 : 1)` (DESIGN revision-3 formula) | exemption term | T15 |
| M14a | `openAsConversation` omits `sideChatOf` | saved-whole site | T16 |
| M14b | the direct create (`:1873`) omits `sideChatOf` | first-send site | T1, T8 |
| M15 | `startFreshSideChat` trims or reuses the full record | full record untouched | T12 |
| M16 | `removeAssistantRecord` leaves the pointer | removal | T14 |
| M17 | `.bin` export keeps the pointer | export | T20 |
| M18 | the pointer is moved into `SETTINGS_FIELDS` | settings-only | T7 |
| M19 | `enterQuickChatConversation` binds `sideChatAssistant()` | Quick Chat default (Q13) | T7 |
| M20 | `sideChatSubjectOf` treats a trashed holder as removed | display fact | T6 |
| M21 | `isUtilityWorkspaceLocked` ignores `sideChat` | fixed side chat | T18, T23 |
| M22 | `clearOpenConversation` does not reset `sideChat` | New, Home start, delete | T19 |
| M23 | `newConversationRecord` stores the input key object by reference | plain fresh key | T35 |
| M24 | `sideChatAssistant()` gives undefined for a stale or absent pointer (no built-in fallback) | pointer reading | T39 |
| M25 | `enterUtilityMode` keeps the mode-equal shortcut for a side chat | MC-15371 / draft entries | T21, T22 (Hybrid half), T25, T38 |
| M26 | the lock is unchanged, and `setUtilityMode`/`setUtilityAssistant` refuse on their own | Utility entry dead end | T22 (Utility half) |
| M27 | `setUtilityWorkspace` keeps the old lock (turns, run, preparing) | workspace on a side chat | T23 |
| M28 | the side-chat leave clears with no `needsDiscardAsk` ask | unsaved turns | T24 |
| M29 | `enterUtilityMode` leaves only an unsaved side chat | MC-15371 saved case | T25 |
| M30 | `openScreen` ends a side chat | show-only entries | T26 |
| M31 | `openSideChat` skips the same-pair unsaved check, or applies it to an empty draft too | re-entry / full record re-offered | T27 |
| M32 | `'unavailable'` is returned as is, or the fall-through asks again | answer mapping | T28 |
| M33 | `openUtilityConversation` sets `sideChat` only when the record has a key | stale key | T29 |
| M34 | an unknown `k` or a missing id reads as general | key reading | T32 |
| M35 | `startFreshSideChat` ignores `preparing` | preparing guard | T33 |
| M36 | `newestEligible` has no side-chat skip | F1 resume | T34 |
| M37 | the resume skips only a readable key (`kind === 'key'`) | presence rule | T34 (b) |
| M38 | `recordTargetOf` gives `rule` for `unreadable` | F3 | T36 |
| M39 | the target input always reads the transient state, never the saved record | F3 input | T37 |
| M40 | `openUtilityConversation` maps an unreadable key to `none` | presence rule in the open state | T38 |
| M41 | `newConversationRecord` always writes `sideChatOf` (as `undefined` when not given) | ordinary records stay ordinary | T21, T35 |
| M42 | `exemptFromCount` ignores `importedFrom` | Iris history exemption | T3 |
| M43 | `findSideChatIn` ignores the assistant binding | per-assistant side chat | T2, T5 |
| M44 | `earlierSideChatIds` includes unreadable-keyed records | display fact | T32 |
| M45 | `startFreshSideChat` drops the pre-ask `canStartHybrid` check (asks, then refuses) | no pointless ask | T19 |

The `importStream.ts:67` Pick edit is not a mutant: it is equivalent, and neither a test nor `pnpm check` can catch its omission (Gate 1 r2 E1).

## Risks and trade-offs
- R1 Exempt side chats remove the count bound on them. Total size still bounds them, and memory is measured (D1, DEV1). When side chats fill the total, delete-oldest offers only ordinary conversations, and the storage-full text says where side chats are deleted.
- R2 Two records for one pair (a concurrent creation on two devices, or a restore) are well defined: the newest by list position opens and the other is earlier. Nothing is written.
- R3 List order across load and restore is settled on list position (Gate 1 r1 checked `addWhole`, `assemble.ts:274-302`, the overlay map and the fast-forward). The sync and `.rtb` order is INFERRED from grep and was not re-verified.
- R4 Older fork builds count side chats, drop the pointer on `.bin` import and would export the pointer string. The fork has never shipped (MC-011). MC-350 binds later builds, and this build reads all of it.
- R5 Display-only keys (`sideChatGeneralTitle`, `sideChatRemovedCharacter`, `sideChatEarlier`, `sideChatStartFresh`, `sideChatFull`, the setting label and hint) ship without an E2b call site, for one translator pass (DESIGN section 8; MC-15370). The copy reviewer may revise them in UI-1.
- R6 A full side chat needs one tap to start fresh, and earlier side chats accumulate until deleted.
- R7 An unreadable key (a newer build's `k`) is a side chat here: fixed, left by the entries, skipped by the resume, exempt, carried, no target, and `findSideChat` never returns it. The list shows it as an exempt conversation with no subject. This is the safe direction, and nothing is written.
- R8 The Utility screen can show an open side chat (an explicit open, or kept by a show-only entry), with the mode, preset and workspace controls locked under today's copy. Sends go to the side chat. UI-1 decides the presentation (U1).
- R9 Folding the side chat into `isUtilityWorkspaceLocked` widens that predicate from "has turns or a run" to "fixed". All 4 production consumers read it as "the choice cannot change now": `UtilityScreen.svelte:171`, `WorkspacePicker.svelte:14`, `hybridEntry.ts:69`, and the engine (`:502`, `:523`, `:578`, `:2820`). The existing predicate rows (`utilityWorkspaceRun.svelte.test.ts:219-235`) never set the key.
- R10 No producer writes a side chat without `assistantId`: `startFreshSideChat` always sets one, and DESIGN section 8 says a side chat always has one. If a newer build ever wrote one, `bindSavedConversation` could bind it once (`:3039-3041` sees `none`). Accepted; nothing changes here.
- R11 Side chats feed `restoreUtilitySelection` (`:366-384`) and the memory sources (`memorySources.ts:210`) like any conversation bound to that assistant. No MC addresses this, it is unchanged here, and it is listed for the Orchestrator (O4).

## Locale keys (`en.ts`, under `language.utility`; the translator writes the other 7)
- New: `sideChatAssistantLabel`, `sideChatAssistantHint` (MC-15370: the row is UI-1's), `sideChatGeneralTitle`, `sideChatRemovedCharacter`, `sideChatEarlier`, `sideChatStartFresh`, `sideChatFull`.
- Reworded:
  - `refusalStorageFull` (`en.ts:6521`) and `unsavedWhy.storageFull` (`:6580`) add that side chats and Iris history are deleted from the conversation list (DESIGN section 8).
  - `limits.count` (`:6735`) becomes "Most saved conversations (side chats and Iris history not counted)".
- Kept: `deleteOldestConfirm` and `deleteOldestConfirmMany` (`:6529-6530`). They name the exact title and date of what is deleted, and an "ordinary" qualifier would add a term the UI never defines. The copy reviewer may overrule this under ui-copy.md.
- Copy follows ui-copy.md. The `refusalStorageFull` tests compare against the `language` value, not a literal (`conversationPipeline.svelte.test.ts`; Gate 1 r1).

## Sizing and dispatch
- Dispatch A: about 330-400 source lines, 4 new test files and 2 extended ones.
- Dispatch B: about 90-120 source lines and 6 extended test files.
- Serial: A, then B, then the translator. B touches no Dispatch A file.
- Gate 2: opus-reviewer. Changed contracts: the persisted record key (format), count and delete-oldest (persisted GC), the send target (security of reads), and I11. Each comes with its failure scenario: T3/T13, T17/T36, T25/T34.

## Finding dispositions

### Gate 1 r1 disposition (carried, updated to revision 3)
- **F1 (SUBSTANTIVE): ADDRESSED.** It is now under the single rule I11 (lock, mode entry, automatic picker; presence decides).
  - Outcome 1 (the Utility entry dead-ends): E1, T22, M26.
  - Outcome 2 (Quick Chat saves a mis-tagged record): E3, T21, M25, M41.
  - Outcome 3 (a workspace leaves a side chat read-only for good): E6, T23, M21, M27, I11(f).
  - Asks, show-only entries, New, Home starts, deletes and open-other: T24, T26, T19, T29.
  - The saved-side-chat case is settled by MC-15371 (T25, T38). Gate 1 r2 accepted this disposition.
- **F2 (EDITORIAL): ADDRESSED.** The mutant is split into M4 (page or overlay) and M5 (the stream request object at `storeImport.ts:1008-1010`). The arms are labelled as Gate 1 r2 E1 corrected them: `:1010` stream, `:1050` whole-tree. The `importStream.ts:67` Pick is an equivalent edit, caught by neither tests nor `pnpm check`.
- **F3 (EDITORIAL): ADDRESSED.** The reading rules are stated, with T32, M34 and M44, and the "no `v`" reasoning (I5's safe direction).
- **F4 (EDITORIAL): ADDRESSED.** `limits.count` is reworded. The delete-oldest texts are kept, with the reason given.
- **F5 (EDITORIAL): ADDRESSED.** `'unavailable'` falls through once, and consent is reused only when the ask was answered (T28, M32).
- Advisory, `startFreshSideChat` guards: adopted (T33, M35; pre-ask `canStartHybrid`, M45).
- Advisory, move the display-only keys to UI-1: declined (R5). DESIGN section 8 and MC-15370 keep them in E2b.
- Advisory, a dirty row for the pointer: adopted (T31).
- Routing O1: settled by MC-15370. O2 (`importedFrom` exempt with no target): kept (P14).

### Gate 1 r2 disposition
- **F1 (SUBSTANTIVE): ADDRESSED.**
  - `newestEligible` skips every record with `sideChatOf` present: option (a), presence through `isSideChatRecord`.
  - MC-15371 applies to the resume. Its own module doc defines it as opening "the default assistant's newest saved workspace-free Hybrid chat" through the Home entries (`startupResume.ts:1-10`, `:76-77`). That is the launch's Hybrid entry for the default assistant, not a separate product surface, so no question is raised.
  - The entry table gains E9a. Row T34 is base-red, and mutants M36 and M37 kill it.
  - Mechanism, reconsidered as the brief asks: I11 now names the automatic pickers as a class. A complete scan of `readableConversations()` consumers found no other automatic picker (P17).
- **F2 (SUBSTANTIVE): ADDRESSED.** Every row, mutant, acceptance row, risk and premise is inline, under one numbering:
  - T1-T39, T6a, L1, D1, DEV1;
  - M1-M45, with M14a and M14b;
  - A1-A17, R1-R11, P1-P17.
  
  No text refers to an earlier revision for content. The T1-T16 scenarios are DESIGN section 8's, with the two corrections Gate 1 r1 accepted: T12's 64 KiB clamp, and T14 as a base reproducer. T17, T20 and T6a are defined here and claim no equivalence to the lost text. Gate 1 r3 judges them as written.
- **F3 (SUBSTANTIVE): ADDRESSED.**
  - `recordTargetOf(read, importedFromPresent)` gets its input from the saved record (`readSideChatKey`, `Object.hasOwn(importedFrom)`) when the conversation is saved, else from the transient state, in the same synchronous stretch as today's read.
  - The open state also keeps `unreadable`, so the entries and the lock treat it as a side chat. This is the presence rule.
  - Rows: T36 (unreadable key gives no target, base-red), T37 (`importedFrom` gives no target, base-red) and T38 (entries leave an unreadable side chat, base-red).
  - Mutants: M38, M39 (the reviewer's "reads only the transient key"; killed by T37, because the transient state carries `unreadable` but not `importedFrom`) and M40.
- **E1 (EDITORIAL): ADDRESSED.** The line labels are corrected (Dispatch B, M4, M5), and the Pick is reworded to "type consistency only; an equivalent edit".
- **E2 (EDITORIAL): ADDRESSED.** T31's file is `src/ts/storage/tests/assistantsDirty.svelte.test.ts`.
- **E3 (EDITORIAL): ADDRESSED.** OPQ-1 is removed and MC-15371 is cited. No option-B text remains. The status is PLAN READY.
- **E4 (EDITORIAL): ADDRESSED.** `PlusSheet.svelte:329` is in E10, and U1 carries History, the Home rows, the plus-sheet item and run-now to UI-1.
- **E5 (EDITORIAL): ADDRESSED.** Consent is reused only when the wrapped ask recorded an answer (openSideChat step 3). This does not depend on await ordering.
- **E6 (EDITORIAL): ADDRESSED.** The drift was checked to 78caf19b7, and the 8 locale files are named for the pre-dispatch check.
- Advisory (pre-ask `canStartHybrid`): adopted (`startFreshSideChat` step 1, T19, M45).

## Premises
- P1 Creation sites and record writers: `newConversationRecord` (`conversationStore.ts:223-237`, writes `assistantId` only when given); production creation at `utilityConversation.svelte.ts:1397` (`openAsConversation`), `:1873` and `:1886`; every later writer spreads the held record. REOPENED (`:223-237`, `:1390-1406`, `:1858-1896`); writer spreads INHERITED FROM GATE 1 r1.
- P2 Step 6 and candidates: `:1541-1580`; `deletionCandidates` `conversationStore.ts:113-119`. REOPENED.
- P3 The target read `:1830-1846` sits after the stale check `:1808-1813` and before creation `:1871`; `appDataReadingEntry` `appDataReading.svelte.ts:32-40`; `listable` `appDataAdmit.ts:112-117`; `appDataTargetOfEntry` `appDataTarget.ts:9-16`. REOPENED.
- P4 Lock, setters, mode entry, New and asks: `:489-587`, `:2776-2827`. REOPENED.
- P5 `openUtilityConversation` `:2901-2947`, `showRecordOf` `:2855-2876`, `reloadOpenConversation` `:2885-2895` (no binding, mode or workspace change). REOPENED.
- P6 `clearOpenConversation` `:1199-1228` (keeps the mode, nulls `assistantId`, new id). REOPENED.
- P7 Pointer template: `backuplocal.ts:427`, `settingsFields.ts:236`, `storeImport.ts:847-848`, `:957`, `:1008-1010` (stream), `:1050` (whole), `importTree.ts:121`, `:303`, `:365`, `:374-375`, `:512`, `importStream.ts:67`, `assistantStore.ts:364`, `:370`, `:379-387`, `database.svelte.ts:1032` (grep of `defaultUtilityAssistantId`, non-test, 22 lines, COMPLETE for that name). REOPENED; the `:189` forwarding and the tsc probe are INHERITED FROM GATE 1 r2.
- P8 `defaultAssistant` `assistantModel.ts:98-102`; `BUILTIN_IRIS_ID` `builtinIris.ts:8`. REOPENED.
- P9 `readAssistantBinding` `conversationModel.ts:121-127`; `ConversationRecord` extras `:92-115`; `readOnlyReason` `:166+`. REOPENED.
- P10 Codec carriage: `normalizeConversations` needs only a JSON object (`conversations.ts:92-96`); `assemble.ts:309-316` copies body keys; config root `bodies.ts:13-16`. INHERITED FROM GATE 1 r1 (T30 pins it).
- P11 Paths into the open state: `hybridEntry.ts:26-247` (read whole range), `openUtilityConversation` callers (grep non-test: `ConversationHistory.svelte:91`, `hybridEntry.ts:228`, `runNowAction.ts:126`; `openHomeConversation` callers `HomeUtility.svelte:91`, `hybridEntry.ts:241`, `startupResume.ts:76`; `openHybridConversation` caller `HomeHybrid.svelte:92`), `utilityOpen.set(true)` (`PlusSheet.svelte:329`, `hybridEntry.ts:31`). COMPLETE for those names. REOPENED.
- P12 Lock consumers: grep `isUtilityWorkspaceLocked` over `src`: 4 production files and 1 test file. COMPLETE. REOPENED.
- P13 `bindAvailability` answers `'bound'` for a bound record (`:3030-3049`). REOPENED.
- P14 `importedFrom` is exempt with no target until E7; its key shape is a string such as `current_dialogue` (DESIGN section 12, line 394). There is no writer in `src`. Accepted by Gate 1 r1. INHERITED FROM GATE 1; the shape REOPENED.
- P15 Rulings text: MC-15370 and MC-15371 (`Agents/mc/e2b.md`, read); MC-13896 Q13, MC-14716, MC-15050, MC-15057 (`Maintainer-Context.md`). INHERITED FROM SIZING (cited by both Gate 1 rounds).
- P16 Every removal of the open saved record clears the open state: `deleteSavedConversation` `:2966`, `deleteAllSavedConversations` `:2987`, `forgetConversationDeletedElsewhere` `:3018`. REOPENED.
- P17 Automatic pickers: the `readableConversations()` production consumers (grep, non-test, 17 lines, COMPLETE for that call) are History and the memory UIs (lists), `startupResume.ts:73` (the picker, F1), `assistantLifecycle.ts:56`, `memorySources.ts` (reads), `conversationStore.ts` internals, `restoreUtilitySelection` (`:372`, fills the preset choice and opens nothing), step 6 (`:1542`), and delete-all (`:2977`). Only the resume opens a conversation it picked. The Home rows (`homeHybrid.ts:45-64`) are an explicit-tap list. REOPENED.

## Open items
- U1 (routing to UI-1 #2647; not blocking E2b, which has no side-chat surface).
  - The UI-1 brief carries I11, the entry table and these engine calls as given, and renders the settings row (MC-15370).
  - UI-1 also decides how the explicit opens and show-only entries present a side chat: History (`ConversationHistory.svelte:91`), the Home recent Hybrid rows (`HomeHybrid.svelte:92`), the plus-sheet Utility item (`PlusSheet.svelte:329`), and run-now on a schedule whose conversation is a side chat (`runNowAction.ts:191`). MC-15371's last clause ("continued only from its own screen") bears on these.
  - Recommended for UI-1 to ask, proposed as `Kind: product ruling`: the Home recent Hybrid rows list no side chats, which is one `isSideChatRecord` filter in `recentModeRows` (`homeHybrid.ts:45-59`), while History lists them with the subject markers.
- U2 (UI-1) The compact Quick Chat view sends to whatever conversation is open (`QuickChatCompact.svelte:101`). UI-1's side-chat entry must not start or open a side chat under a shown compact view, or must hide it first, as `openFullChat` does.
- U3 (UI-1) DESIGN section 14 names a removed marker for characters only. `sideChatSubjectOf` gives no `removed` fact for a group key. If UI-1 wants one, it is one more holder check.
- O3 DEV1 needs a device session (Note 9, synthetic data; no ask under MC-1666). It is owed in the PR.
- O4 (observation, no change) Side chats feed `restoreUtilitySelection` and the memory sources like any conversation bound to that assistant (R11). No MC covers this. If the maintainer wants side chats kept out of assistant memory, that is a new product ruling for a later ticket.
- Execution:
  - `git ls-files` (test file existence).
  - `git diff --stat db8eff2e2 origin/main` over the plan paths (78caf19b7: only the 8 locale files plus two rtb test files outside the list).
  - `git rev-parse HEAD` in the worktree (db8eff2e2; only `Agents/mc/e2b.md` untracked).
  - Everything else is source reads (reasoning). No test, mutant or `pnpm check` was run.
- Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\e2b\PLAN.md`, revision 3, overwritten). No repository writes, no git or index writes.
