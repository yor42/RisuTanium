# #2642 Iris v2 E2b: side chats per character, group and general: stage handoff

## Completed
- PR: branch `claude/e2b` off origin/main db8eff2e2; `Closes #2642`.
- Plan: `Agents/stages/2642/PLAN.md` (revision 3). Gate 1: r1 [REJECT] (F1, entry points over a side-chat draft), r2 [REJECT] (startup resume, stale cross-references, `recordTargetOf` input), r3 [EDITORIAL]. Reports in `Agents/stages/2642/gate/`.
- Gate 2: r1 [EDITORIAL] by opus-reviewer (E1 T32 guard missing in the repository, E2 fixture comments, E3 precision gaps). All three applied, then an incremental independent re-check (`gate/g2-r2.md`).

## Architectural decisions
- Record key `sideChatOf` (`{k:'character',id}` | `{k:'group',id}` | `{k:'general'}`) is written once through `newConversationRecord` at both creation sites in `runSendWith` (first send, and `saveUnsavedWhole(openAsConversation(...))`), never rewritten; unknown members and unknown `k` are carried unchanged and read as "no side chat" (I5).
- `findSideChat(key, assistantId)` is a read rule: the newest writable (`readOnlyReason === null`) record bound to that assistant, by list (creation) position; `createdAt` is not compared. Every other candidate is an earlier side chat. Load/restore paths keep list order (plan premise, Gate 1 accepted).
- `startFreshSideChat` opens an unsaved draft with the same key; the full record is untouched.
- Count exemption: `exemptFromCount` (side chat or `importedFrom`) skips the count term and `deletionCandidates`; total size still counts them. Storage-full copy says side chats and Iris history are only deleted by hand, in History.
- Send target `recordTargetOf`: a character side chat targets only its own chaId's listable holder (`appDataTargetOfChaId`); group, general, unreadable key or `importedFrom` give no target; selection and reading binding are never read for a side chat.
- Entry contract I11 (MC-15371): Hybrid entries, Quick Chat and startup resume never continue an open side chat or inherit a side-chat draft; a side chat locks mode, preset and workspace.
- Root pointer `sideChatAssistantId`: absent or naming no readable assistant reads as the built-in when readable; `removeAssistantRecord` clears it; `.bin` export drops it, `.bin` import keeps it, settings-only `.rtb` excludes it, full `.rtb` carries it; in the dirty set.

## Rulings (Agents/mc/e2b.md)
- MC-15370 scope cut: settings row for the side-chat assistant is UI-1's (#2647).
- MC-15371 product ruling: entries never continue a side chat.
- MC-15372 product ruling: side chats feed assistant memory and the selection restore unchanged.

## Changed files
Engine: `conversationModel.ts`, `conversations/sideChat.ts` (new), `conversationStore.ts`, `utilityConversation.svelte.ts`, `appDataReading.svelte.ts`, `lib/Utility/startupResume.ts`. Pointer and transfer: `database.svelte.ts`, `assistantModel.ts`, `assistantStore.ts`, `backuplocal.ts`, `storeImport.ts`, `store2/legacy/importTree.ts`, `importStream.ts`, `drive/rtb/settingsFields.ts`. Locales: all 8. Tests: four new files (`sideChat.test.ts`, `sideChatSend.svelte.test.ts`, `sideChatTarget.svelte.test.ts`, `sideChatEntries.svelte.test.ts`) and extended existing ones per the plan.

## Test results
- Combined targeted run (utility, lib/Utility, drive, storage, localeParity): 1427 files, 30693 tests passed, 84 skipped. svelte-check: 0 errors.
- Base-red rows fail on assertions on base (T3, T13, T17, T25/T38, T34, T36, T37); all plan mutants killed (coder reports A and B, Gate 2 spot checks on count, target and pointer).
- D1 desktop diagnostic (i9, lower bound): `earlierSideChatIds` 14-24 ms for 500 side chats plus 200 ordinary.

## Unresolved / owed
- E2b-DEV1: Note 9 measurement of the send gate and `findSideChat` with 500 side chats (soft bar, synthetic data); owed to a device session.
- `earlierSideChatIds` is O(n^2) (Gate 2 advisory); acceptable at the D1 numbers, revisit if DEV1 is slow.
- T12 sets 64 KiB directly instead of exercising the `LIMIT_MIN` clamp (accepted editorial gap).

## Next stage instructions (UI-1 #2647 and later)
- UI-1 consumes `findSideChat`, `startFreshSideChat`, `sideChatAssistant()`, the earlier-side-chat and removed-character facts from `sideChat.ts`, and renders the settings row (MC-15370) with the `sideChatAssistantLabel`/`Hint` keys.
- U1: decide how explicit opens (History, Home rows, plus-sheet item, run-now) present a side chat; the designer recommends that Home's recent Hybrid rows hide side chats (needs a product ruling).
- U2: the compact Quick Chat view sends to whatever is open; UI-1's side-chat entry must not open a side chat under a shown compact view, or must hide it first.
- U3: no removed marker for a group key; one more holder check if UI-1 wants it.
- E7 (#2646) adds the character-history target branch for `importedFrom` records (now exempt with no target).
