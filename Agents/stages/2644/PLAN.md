STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2644 Iris v2 E9: conversation-long read grants with the asker (plan, revision 1)

Designer plan. Intended path: `Agents/stages/2644/PLAN.md` in worktree `claude/irise9`. The designer's repository Write was denied by the ownership hook (no grant for this role), so the Orchestrator copies this file there. Base: origin/main 00b360957, worktree clean, read 2026-12-23. Tier 2, security boundary. No persisted format. Authority: `Agents/stages/2374/DESIGN.md` sections 2, 10, 16, 17; MC-15054 (product ruling), MC-15055 (scope cut, remembered grants, follow-up #2650), MC-15056 (product ruling), MC-15059 (product ruling), MC-14364, MC-14366, MC-14367, MC-14640.

## Summary
- New leaf `src/ts/process/mcp/appdata/appDataSessionGrants.ts`: page memory `Map<conversationId, {assistantId, chaIds}>`, no imports.
- `appDataRun.ts` gets an owner-set `grantKey` (conversation id plus assistant id); `scopeOf` adds that conversation's set only when the assistant matches; the revocation latch clears it.
- The asker offers "Allow for this conversation" on the `character` question only; the private question stays per reply (MC-15056).
- Clears: `setAssistantReadsAppData(id, false)`, `removeAssistantRecord`, `deleteConversation`, `deleteAllConversations`, `deleteOldest`, `tombstoneConversation` (added), the latch. Iris off reaches the setter (E9-T7).
- Two design premises are false in current code (P4, P9). The fixes are a corrected T4 and one open product question about peer pages on Node sessions (PQ-E9-1). That question does not block the stages below.
- One new en key. The translator writes the other 7 locales.

## Requirements and scope
In scope: section 10 of the design as amended below. Out of scope: remembered grants and their list (MC-15055, scope cut, #2650), any persisted member, any change to the private confirm (stays per reply), the propose and apply paths, scheduled or sub-runs (they register no app-data run), and plugin providers (no new refusal, I4/MC-14640).

## Approach and stages
One PR, one coder (Sonnet per design section 16), opus-reviewer at Gate 2.

1. **Leaf `appDataSessionGrants.ts`** (no imports, Node-safe, no `DBState`):
   - `recordConversationGrant(conversationId, assistantId, chaId): void`: no-op for an empty id. When the stored entry names another assistant, it is replaced by a fresh entry for this assistant.
   - `conversationGrantsOf(conversationId, assistantId): ReadonlySet<string>`: a copy. Empty when there is no entry or the entry names another assistant.
   - `clearConversationGrants(conversationId): void` and `clearAssistantConversationGrants(assistantId): void` (deletes every entry of that assistant).
   - No "clear everything" export. A reload empties the module.
2. **`appDataRun.ts`**:
   - `AppDataRunInput.grantKey?: { conversationId: string, assistantId: string }`, documented as set only by the run owner.
   - `RunRecord` keeps it.
   - `scopeOf` adds `conversationGrantsOf(...)` after `once` when `grantKey` is set and the run is not revoked. `targetChaIdsOf` is unchanged, so a granted character never becomes a target.
   - `stillAllowed`, revoked branch: besides `once`/`privateOnce`, call `clearConversationGrants(grantKey.conversationId)`.
   - New `grantForConversation(loop, chaId)`: records into the leaf only for a registered, unrevoked run that has a `grantKey`.
   - `AppDataAsker` becomes `(q) => Promise<boolean | 'conversation'>`. `true` still means this run, so the existing boolean doubles keep compiling.
3. **`appDataClient.ts`**:
   - `ask()` returns `false | 'run' | 'conversation'`. The existing post-answer check (abort or `!stillAllowed`, which gives `refused`) runs first and turns every answer into `false`.
   - `'conversation'` counts only for a `character` question. On a `private-character` question it is a no and is audited `deny` (fail closed).
   - Audits: `once` for a run grant, `session` for a conversation grant (already an `AuditDecision`, `toolAudit.ts`), both `src: 'dialog'`.
   - `admitGiven`, out-of-scope branch: on `'run'` call `grantOnce`; on `'conversation'` call `grantOnce` and `grantForConversation`, in the same synchronous step after `ask` returns. `confirmPrivate` grants only on `'run'`.
4. **Asker** (`src/ts/process/utility/appDataAsker.ts`):
   - `AppDataAskerInput.offerConversation?: boolean`.
   - `AppDataConfirm` options gain `wider?: { label: string }`, and it returns `Promise<boolean | 'wider'>`.
   - The `wider` option is passed only when `offerConversation === true && question.kind === 'character'`, with the label `language.utility.appDataAskConversation`.
   - The answer is `'conversation'` only for `'wider'` on an offered card that was not aborted, `true` for `true` that was not aborted, and `false` otherwise.
   - The shared-card key is unchanged, so concurrent askers share one answer.
5. **Dialog** (`src/ts/alert.ts`, `src/lib/Others/AlertComp.svelte`):
   - `alertData.widerLabel?: string`.
   - `alertConfirm` gets `wider?: {label}` in its options, through two TypeScript overloads: without `wider` it returns `Promise<boolean>` (callers unchanged); with it, `Promise<boolean | 'wider'>`. It returns `'wider'` only when `wider` was passed and the answer is `'wider'`.
   - The `ask` branch of AlertComp renders one more `pattern-button`, answering `'wider'`, after Stop and before Yes. Yes stays last and keeps `data-variant="confirm"`. `data-count` counts the buttons.
   - Back, Escape and headless still answer `no` (`alertPrompts.ts:headlessAnswerFor`). Enter never maps to `'wider'`.
   - Rejected alternative: a separate `alertConfirmChoice`. Every suite that mocks only `alertConfirm` (hybridAppDataRun, hybridSend and others) would then reach the real prompt queue and hang.
6. **`runSendWith`** (`utilityConversation.svelte.ts`): in the `appDataInput` literal only, add `grantKey: { conversationId, assistantId }` and `offerConversation: true` to `createAppDataAsker`. No other hunk (serialize-on-merge, section 16).
7. **`assistantStore.ts`**:
   - `setAssistantReadsAppData(id, on)`: when `on === false`, call `clearAssistantConversationGrants(id)` after the write attempt, in the same synchronous step. Section 10 says "after its write succeeds". Clearing after a refused off-write too is a safe superset: each refusal (`deleting`, `unreadable`, `absent`, `container`) leaves no readable assistant that could run.
   - `removeAssistantRecord(id)`: the same call at its end.
8. **`conversationStore.ts`**: clear each removed id inside `deleteConversation` (true path), `deleteAllConversations`, `deleteOldest` and `tombstoneConversation`.
   - `tombstoneConversation` is an addition to section 10: a peer's deletion (`forgetConversationDeletedElsewhere`) ends the grant, so a later untombstone cannot revive it.
9. **Locale:** one key, `language.utility.appDataAskConversation: "Allow for this conversation"`. The question text stays "Let this assistant read ... for this reply?", which "Yes" answers. No reword. The 7 other locales come from the translator; `localeParity` must pass (I8).

## Expected files
- New: `src/ts/process/mcp/appdata/appDataSessionGrants.ts`, `src/ts/process/mcp/appdata/tests/appDataSessionGrants.test.ts`.
- Edited: `appDataRun.ts`, `appDataClient.ts` (`ask`, `admitGiven`, `confirmPrivate`), `src/ts/process/utility/appDataAsker.ts`, `src/ts/alert.ts` (`alertConfirm`, `alertData`), `src/lib/Others/AlertComp.svelte` (`ask` branch), `utilityConversation.svelte.ts` (`runSendWith` `appDataInput` only), `assistants/assistantStore.ts`, `conversations/conversationStore.ts`, `src/lang/*.ts` (8 files).
- Tests: see Required tests. `tests/clientFixtures.ts:startRun` gains a `grantKey` option.
- Not touched: `builtinIrisReconcile.ts`. `irisToggled(false)` already calls `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)` (REOPENED), so E9-T7 needs no E2a change.

## Invariants and compatibility
- No persisted member and no root key. I5, I6 and I9 are not engaged. No `.bin`, `.rtb` or migration effect (MC-175/223/350).
- I4/MC-14640: no refusal is added. A plugin-model run is tool-free and registers no app-data run, so it has nothing to grant.
- I8: one key, all 8 locales.
- Leaf rule (I7): the new module imports nothing. `conversationStore` and `assistantStore` gain one static import of the leaf; their node graphs do not grow.
- The grant is bounded by assistant: a grant is read only under the assistant it was made under.
- The private confirm stays per reply (MC-15056, MC-14364, MC-14367).
- E5 and E7 are parallel: E5 adds tools near `appDataClient`/`advertisedFor`, E7 edits `bootstrap`/import. Only `runSendWith` and `src/lang/*` are shared, and they rebase on merge.

## Acceptance scenarios
- A1: "Allow for this conversation" for Bob; the next reply in the same conversation reads Bob unasked; another conversation of the same assistant asks.
- A2: the switch goes off during a run (including off without the setter, as a peer write would): the run refuses, and after the switch is on again the next reply asks.
- A3: off then on with no run live ends the grant.
- A4: a grant never applies under another assistant. Deleting the assistant ends its grants.
- A5: a reload starts empty.
- A6: a private card still asks every reply under a conversation grant. The private question never offers the conversation choice.
- A7: Iris off through the settings row ends the built-in's conversation grants.
- A8: deleting a conversation (one, all, oldest, or a peer's delete) ends its grant.
- A9: an answer that arrives after the switch went off or the run was aborted grants nothing.
- A10: the dialog shows the extra button only when it is offered; Back, Escape and headless answer no.

## Required tests
Rows on the new module cannot run on the base (the module is absent). Their red evidence is the named mutant. Every base-red claim below is DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base / expected failure | fixture, file |
|---|---|---|---|---|
| E9-T1 | A1: two replies in conversation C (the second asks nothing; confirm count stays 1); a reply in D asks | R | mutant-only (M1, M14). On 00b360957 the row already fails at run 1, because `'wider'` is a no there, which is not the intended defect | `hybridAppDataRun.svelte.test.ts`: real engine, store and client; `h.confirm` resolves `'wider'` for the character question; new helper `sendIn(conversation kept)` |
| E9-T2 | A2: run 1 grants Bob for C, then the raw record flag goes false (no setter), the next call gives `UNAVAILABLE`; flag back to true; run 2 in C asks again | R | mutant-only (M2) | same file; the raw write stands in for a peer fast-forward write |
| E9-T3 | A3: grant in C; after the run, `setAssistantReadsAppData(id,false)` then `(id,true)`; run 2 in C asks | R | mutant-only (M3) | same file |
| E9-T4 | A4: loop under A with `grantKey {C,A}` grants Bob; a loop under `{C,B}` lacks Bob in `scopeOf`; a new loop under `{C,A}` has it | R | mutant-only (M4) | `appDataRun.test.ts`, `newToolLoop(null)` (see premise P4) |
| E9-T4b | A4: `removeAssistantRecord(A)` empties A's entries; another assistant's entry stays | R | mutant-only (M7) | `assistantStore.svelte.test.ts` |
| E9-T5 | A5: `vi.resetModules()` plus a fresh import reads empty after a grant in the earlier instance | C | passes by construction; guards against a future persisted store | `appDataSessionGrants.test.ts` |
| E9-T6 | A6: private Bob (`license='private'`); run 1: character question `'wider'`, private question `true`; run 2 in C asks only the private question (its text is `appDataAskPrivate`), and a no gives `PRIVATE` | R | mutant-only (M5) | `hybridAppDataRun.svelte.test.ts` |
| E9-T6b | A6: the asker passes no `wider` option on a `private-character` question even with `offerConversation` | R | base: the option is never passed, so the row passes on base. Red evidence is M10 | `appDataAsker.test.ts` |
| E9-T6c | A6: an asker answering `'conversation'` to a private question gives a refusal, audited `deny`, and grants nothing | R | mutant-only (M11). On base `'conversation' === true` is false, so the row passes on base | `appDataClientAsk.test.ts`, `clientFixtures.startRun` |
| E9-T7 | A7: seed through the real row (on); `recordConversationGrant('c1', BUILTIN_IRIS_ID, 'x')`; row off; `conversationGrantsOf` is empty (`vi.waitFor`) | R | mutant-only (M6; E2-T16 still passes under M6) | `accessibilitySettingsData.irisEnabled.test.ts`, E2a's row and record |
| E9-T8a..d | A8: `deleteConversation`, `deleteAllConversations(only)`, `deleteOldest`, `tombstoneConversation` each empty the id's entry; another id's entry stays | R | mutant-only (M8a..d) | `conversationStore.svelte.test.ts` |
| E9-T9 | A9: the card is held open; `setAssistantReadsAppData(id,false)`; release `'wider'`; switch on; run 2 in C asks | R | mutant-only (M9) | `hybridAppDataRun.svelte.test.ts`, deferred `h.confirm` |
| E9-T10 | A10: `alertConfirm(msg,{wider})` shows No, Stop, the wider label and Yes; the wider button resolves `'wider'`; Back answers `false` | R | base 00b360957: no button with that label exists, so `getByText` fails on assertion | `AlertComp.askStop.svelte.test.ts` (new describe), real queue |
| E9-T10b | A10: without `wider`, an answer string `'wider'` written to the store resolves `false` | R | mutant-only (M12); passes on base | same file |
| E9-T11 | the asker maps `'wider'` to `'conversation'` only when it was offered, and abort then `'wider'` gives `false` | R | base: `'wider'` gives false, so the `'conversation'` expectation fails on assertion | `appDataAsker.test.ts` |
| E9-T12 | a conversation grant is audited `dec:'session', src:'dialog'`, a run grant `once` | R | base: the audit is `deny`, so the assertion fails | `appDataClientAsk.test.ts` |
| E9-T13 | a conversation-granted character is never in `targetChaIdsOf` or `initialTargetOf` | C | passes before and after | `appDataRun.test.ts` |
| E9-T14 | `setAssistantReadsAppData(other,false)` leaves A's entries, and `(A,true)` clears nothing | C | passes before and after (module absent on base) | `assistantStore.svelte.test.ts` |

Fixtures are built like the real producer: grants come from a real asker answer through `AppDataClient.callTool` in the engine rows (T1, T2, T3, T6, T9), and only the store rows (T4b, T7, T8, T14) seed the leaf directly.

## Mutants to kill
| id | mutation (one rule broken) | must fail |
|---|---|---|
| M1 | the leaf keys by assistant only (ignores conversationId) | E9-T1 |
| M2 | the `stillAllowed` latch does not clear the conversation set | E9-T2 |
| M3 | `setAssistantReadsAppData(id,false)` does not clear (clear only in the latch) | E9-T3 |
| M4 | `conversationGrantsOf` ignores `assistantId` | E9-T4 |
| M5 | the private confirm is kept per conversation (`confirmPrivate` also records into the leaf, or `privateGrantsOf` reads it) | E9-T6 |
| M6 | `irisToggled(false)` writes `readsAppData:false` on the record directly instead of calling the setter | E9-T7 |
| M7 | `removeAssistantRecord` does not clear | E9-T4b |
| M8a..d | one delete path (`deleteConversation` / `deleteAllConversations` / `deleteOldest` / `tombstoneConversation`) does not clear | E9-T8a..d |
| M9 | `ask()` honours `'conversation'` without the abort/`stillAllowed` post-check | E9-T9 |
| M10 | the asker passes `wider` on a private question | E9-T6b |
| M11 | `ask()` treats `'conversation'` on a private question as yes | E9-T6c |
| M12 | `alertConfirm` returns `'wider'` when it was not offered | E9-T10b |
| M13 | the asker maps `'wider'` to `'conversation'` with `offerConversation` unset | E9-T11 |
| M14 | `runSendWith` omits `grantKey` | E9-T1 |
| M15 | the audit says `once` for a conversation grant | E9-T12 |

## Existing suites to rerun
- Folders: `src/ts/process/mcp/appdata/tests/` (all) and `src/ts/process/utility/tests/`, which includes `appDataAsker`, `hybridAppDataRun`, `hybridSend`, `sideChatTarget`, `sideChatSend`, `conversationStore`, `assistantDelete`, `assistantDeleteGrants` and `advertisedForAppData`.
- `src/ts/process/utility/assistants/tests/` (`assistantStore`, `builtinIris`), `src/ts/manager/assistantManage.svelte.test.ts`, `src/lib/Manager/tests/ManagerAssistantReadsAppData.svelte.test.ts`, `src/lib/Manager/ManagerAssistantDetail.builtin.svelte.test.ts`.
- `src/ts/setting/accessibilitySettingsData.irisEnabled.test.ts`, `src/ts/bootstrap.builtinIris.test.ts`, `src/ts/process/mcp/tests/irisClient.test.ts`, the `irisCardSink` tests.
- `src/lib/Others/AlertComp.*.svelte.test.ts` (askStop, keyAnswers, promptCancel, a11yNames, i18n at least) and the alertPrompts tests.
- `src/ts/storage/tests/store2/` fast-forward tests that reach `tombstoneConversation`, and `src/lang` (localeParity).
- Then `pnpm check`.

## Risks and trade-offs
- R1: a grant made in an unsaved draft whose id is then dropped (New) stays in page memory until reload. The id is never reused. Accepted.
- R2: a late grant into an id `deleteOldest` removed while its run was still live would be a dead entry. The ids are fresh and tombstoned. Accepted.
- R3: a fourth button on a phone-width dialog wraps (flex-wrap, `pattern-dialog.css`). A device look is owed at UI time, not here.
- R4: peer pages on Node sessions (PQ-E9-1).
- Gate 2 must check that a grant leaks in none of these ways:
  - across assistants (M4; the `grantKey` comes only from `prepared.assistantId`);
  - across conversations (M1; the key is `conversationId` from `prepared`, never `utilityConversation.conversationId` read later);
  - by surviving switch-off (M2, M3, M9);
  - by surviving an assistant delete or a conversation delete (M7, M8);
  - by skipping the private confirm (M5, M10, M11).
- Gate 2 must also check that:
  - every `wider` path fails closed (Back, Escape, headless, an abort);
  - no other `alertConfirm` caller changes behaviour;
  - the leaf has no imports;
  - the `runSendWith` hunk is limited to the `appDataInput` literal.

## Premises
- P1 REOPENED: one-run grants live in `appDataRun.ts` (`RunRecord.once`/`privateOnce`, `WeakMap` by loop); `scopeOf` unions targets and `once`; the `stillAllowed` latch clears both (`appDataRun.ts:stillAllowed`, `scopeOf`).
- P2 REOPENED: the asker is `appDataAsker.ts:createAppDataAsker`, which calls `alert.ts:alertConfirm` and its `ask` prompt (`AlertComp.svelte`, the `ask` branch with an optional `stopLabel`). Questions are asked in `appDataClient.ts:admitGiven` (`character`) and `confirmPrivate` (`private-character`) through `ask()`, with an abort/`stillAllowed` post-check.
- P3 REOPENED: `runSendWith` builds `appDataInput` from `prepared.assistantId` and `conversationId` (from `prepared`) and registers right after `applyTurnScope`. `toolLoop.conversation.key` is `<mode>:<id>` (`utilityConversation.svelte.ts:runSendWith`).
- P4 REOPENED, design premise FALSE: section 10's T4 ("assistant deleted, conversation rebound by bind-later") is not reachable.
  - `bindSavedConversation`/`bindAvailability` and `conversationStore.ts:bindConversationAssistant` refuse any binding that is not `none`. A record bound to a deleted id still reads `bound` (`readAssistantBinding`). The open binding locks once the conversation has turns (`setUtilityAssistant`).
  - Correction: T4 tests the assistant check at module level, and T4b covers the delete clear. The assistant check remains defence in depth.
- P5 REOPENED: the only setter is `assistantStore.ts:setAssistantReadsAppData`, and the only remove is `removeAssistantRecord` (from `assistantLifecycle.ts:deleteAssistant`, which refuses the built-in).
  - Other writers of `readsAppData`: `seedBuiltinIris` (a new record, on) and `builtinIrisImport.ts:builtinReadsOffAfterImport` inside `.bin` import, which reloads.
- P6 REOPENED: `builtinIrisReconcile.ts:irisToggled(false)` calls `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)` when a readable built-in exists. It is reached from the `acc.irisEnabled` row `setValue` by dynamic import.
- P7 REOPENED: `deleteConversation`, `deleteAllConversations`, `deleteOldest` and `tombstoneConversation` are synchronous. `deleteSavedConversation`/`deleteAllSavedConversations` abort the runs before deleting, so a late answer meets an aborted loop.
- P8 REOPENED: `AuditDecision` includes `session`, and headless `ask` answers `no`.
- P9 REOPENED, design premise FALSE in part: section 10 says a whole-list replacement of the assistants happens only at a restore or a `.bin` import, both of which reload.
  - On Node sessions, the store2 fast-forward also takes a peer's changed top-level config fields, `utilityAssistants` among them, into the live database without a reload and without the setter (`fastForward/prepare.ts:prepareFastForward`, config step, through `delta.ts:classifyConfig`; `utilityAssistants` is not a body unit per `codec/bodies.ts`).
  - The traced part: that `utilityAssistants` is taken there, not parked. It is not exercised.
- P10 INHERITED FROM SIZING: restore and `.bin` import end in a reload (`storeImport.ts`, `rtbRestoreFinish.ts`, `storeRestore.ts` call reload; their timing relative to a live run was not traced).
- P11 INHERITED FROM SIZING: sub-runs and scheduled runs register no app-data run (`readOnly` scope).

## Open items
- **PQ-E9-1 (product, security scope; affects R4 only, blocks nothing else).** On a Node session with two pages, page B turning the switch off (or Iris off) reaches page A only through the fast-forward, which bypasses A's setter.
  - A live run on A ends through the latch (E9-T2).
  - With no run live, A's conversation grant survives. If the switch is on again before A next saves, A may never see the off at all.
  - Options:
    1. **(Recommended)** Accept for this ticket. Grants are this page's memory, and a peer's switch change ends them here only when a run here observes it. Proposed `Kind: scope cut`, with a follow-up issue for a fast-forward hook.
    2. Hook the fast-forward apply: when the peer's `utilityAssistants` arrive with an assistant absent or not reading, clear that assistant's grants. This touches store2 code, and an off then on inside one pass is still missed.
    3. A persisted reads epoch on the record. This is a format change and is not recommended.
- O1: the Orchestrator copies this file to `Agents/stages/2644/PLAN.md` (designer Write denied: no repository grant for this role).
- O2: no location survey is needed.
- O3: copy. One key instead of the design's "about 2". If Gate 1 or the copy reviewer wants the Yes button relabelled ("Allow for this reply"), that adds `alertData.yesLabel` and a second key.

Artifacts: this file only (scratch dir `%TEMP%\risu-irise9`). No repository file was written.

## Gate 1 disposition (round 1, opus-reviewer, 2026-12-23: [EDITORIAL], report g1-r1.md in the session scratch)
Binding amendments; where they differ from the text above, these win.
- PQ-E9-1 is settled: option 1, MC-15460 (`Kind: scope cut`), follow-up #2755. R4 and the open-items list read as decided (E1).
- N1 adopted: the `stillAllowed` latch calls `clearAssistantConversationGrants(grantKey.assistantId)` (every revocation cause is assistant-wide), not only the run's conversation. E9-T2 gains an assertion that a grant in another conversation of the same assistant ends when the run latches. This closes E2's first point. E2's second point (a peer fast-forward that removes the record, then a re-seed of the built-in with reads on, revives the old grants on this page) is part of #2755 and is stated there.
- N2 adopted: `grantForConversation` re-runs `stillAllowed(loop)` and checks `loop.signal?.aborted` before it records.
- N3 adopted: `grantForConversation` returns a boolean; the audit says `session` only when it recorded, otherwise `once`.
- N5 adopted: E9-T4 also covers B granting Carol in C (which replaces A's entry); a new loop under A then has neither Bob nor Carol. It kills M17: `recordConversationGrant` merges instead of replacing.
- E4: M5 is redefined as "`privateGrantsOf` / `loadOptions.privateGranted` also unions the conversation set (a private yes read back conversation-long)". New M16: `clearAssistantConversationGrants` ignores `assistantId` (deletes every entry), killed by E9-T14 (whose red evidence is M16, not the base).
- E5: the plan text reads "the global Enter answers yes (one reply); only activating the wider button gives `'wider'`" (focus on the button plus Enter or Space activates it natively, an explicit choice).
- E6: other `scopeOf` consumers that widen under a conversation grant, for Gate 2: `appDataClient.ts:search` (`app_search`), `readChat` (`app_read_chat`), and the Iris tools through `appDataOwner.ts:characterIdLookup` (`irisclient.ts:callOnAppData`). New guard row E9-T15 (C): under a conversation grant, a private character's Iris lore read is still refused (`irisclient.ts:callOnAppData`).
- E3: the rerun list adds the `alertConfirm` suites (`src/ts/alert*.test.ts`, `src/lib/keyListenersUnderAlert.svelte.test.ts`, `src/lib/Others/pluginBootAsk.alertComp.svelte.test.ts`, `src/lib/Others/HypaV3Modal/managers.confirm.svelte.test.ts`), the whole `src/lib/Others/AlertComp.*.svelte.test.ts` set, `src/lib/Utility/tests/UtilityScreen.reading.svelte.test.ts`, `src/ts/storage/tests/assistantsDirty.svelte.test.ts`, `src/ts/storage/tests/store2/assistantImageKeepSet.test.ts`, and the `src/ts/iris/**` tests.
- N4: the four-button ask dialog has no `data-count="4"` rule in `pattern-dialog.css`; the coder adds the smallest rule matching the 3-button one if the layout needs it, and the session checks the dialog on a Note 9 width (360 CSS px) before Gate 2 or files it as a named leftover.
