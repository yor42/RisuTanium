# Plan: hybrid memory audiences (#2406 S1, #2413 S2a/S2b, #2408 S3)

Designer plan, revision 3 (after Gate 1 round 2 [REJECT]: N1, N2, E1-E9; revision 2 followed round 1 and the senior-advisor challenge), 2026-12-21. Worktree `claude/hybridmem` at origin/main 61a0982e7.


**Inputs**
- `Agents/stages/2406/SIZING.md` (SIZING).
- `%TEMP%\hybridmem\GATE1-r1.md` (GATE1, F1-F10), `%TEMP%\hybridmem\GATE1-r2.md` (GATE1-r2, N1, N2, E1-E9, the recommendation on `x`) and `%TEMP%\hybridmem\ADVISOR.md` (ADVISOR, changes 1-5, investigations 1-3).
- `Agents/mc/hybridmem.md`:
  - MC-14490 to MC-14498, Kind: product ruling. MC-14498 items 7-10 are the Gate 1 answers.
  - MC-14499, Kind: scope cut, follow-up #2531.
- MC-12701 Ask B1 (narrowed by MC-14498 item 7), MC-13232, MC-13233 item 4, MC-13234, MC-13363 to MC-13365, MC-350, MC-058.

The scope cuts MC-13362 and MC-14499 are background only.

## Summary

- **Reader model.** `MemoryReader = { owner, place }` is the asking side. `askingConversationId` is passed beside it.
  - Shared source rules in `memorySources.ts` serve recall, `revalidate` and the S3 display.
  - "Audience" keeps its item-side meaning (ADVISOR change 5).
- **S1 (#2406).**
  - Workspace recall, with replies included (MC-14498 item 7).
  - Two switches, `config.memory`. An off write removes the field, so it never grows the config.
  - A chats-out confirm that names file text.
  - The **write side** of `usedMemory`: provenance from the first cross-place build (MC-14498 item 8). It records the untrimmed count, retries without the member on a store-guard refusal, and has no UI.
- **S2a (#2413).**
  - A casual owner covering unbound chats in both modes.
  - A conversation-keyed left-out list, `chatLeftOut`. It applies to the chat whoever owns it now; the assistant and casual lists are views of it (ADVISOR change 1, MC-14498 items 1 and 9). Nothing moves at bind.
  - The casual switch.
- **S3 (#2408).** The "Used memory (N)" footer, the row resolver and "Forget this". Rows show origin and matched words; a `gone` row shows no title.
- **S2b (#2413).**
  - Bind-later in one record write, together with a provenance key (ADVISOR change 2).
  - Binding first disarms the chat's armed scheduled runs (MC-14498 item 10).
  - Pickability requires a preset.
  - The confirm wording follows live state and names the preset, the runs and read-only after the assistant is deleted.
- **Order:** S1, then S2a, then S3, then S2b. Every reproducer is DESIGNED, NOT DEMONSTRATED.

## Requirements and scope

- **S1.**
  - MC-14492, MC-14493, MC-14497: workspace recall and switches, absent meaning off.
  - MC-14498 item 4: the chats-out confirm.
  - Item 7: replies included.
  - Item 8: provenance write.
  - Item 6: the trim rule.
- **S2a.**
  - MC-14491 and MC-14498 item 3: the casual pool covers both modes.
  - Items 1 and 9: per-chat left-out entries that follow the chat.
  - MC-13232 item 1 still holds for assistants.
- **S3.** MC-14494 to MC-14496 and MC-14498 item 5.
- **S2b.** MC-14490 and MC-14498 items 2 and 10.
- **Out of scope:**
  - Quick Chat (MC-14499, #2531); the casual help text says it is not included.
  - Blocking restated text from crossing places: item 8 defers it, and only the record is built here.
  - A `fileCtx` producer: the maintainer chose replies included (item 7).
  - Unbind.
  - Any `.bin` translation (MC-774).
  - Folder-grant authority at bind: `openFolderRun` has no production caller at 61a0982e7 (Orchestrator grep). This is recorded as a condition on the ticket that wires it: binding must then be re-reviewed as a security-enforcement change.

## Approach and stages

Unprefixed paths are under `src/ts/process/utility/`.

### S1: reader, workspace recall, switches, provenance write

**Types** (`memory/memorySources.ts`):
```ts
export type MemoryOwner = { kind: 'assistant', assistantId: string }              // S2a adds | { kind: 'casual' }
export type Place = { kind: 'none' } | { kind: 'workspace', id: string }
export interface MemoryReader { owner: MemoryOwner, place: Place }
```

- `MemoryScope` is removed.
- `RecallInput` becomes `{ reader, askingConversationId, query, limits, countTokens }`, and `revalidate(reader, askingConversationId, items)` takes the same pair. `GoSend.memoryScope` becomes `memoryReader` plus the existing conversation id.
- An unknown owner kind gives nothing.

**`placeOf(record)`** is a tagged reader (GATE1 F9), defined in `conversations/memoryEligibility.ts` in the style of `readAssistantBinding`. It returns:
- `{ kind: 'none' }` for `null`;
- `{ kind: 'workspace', id }` for a non-empty string;
- `{ kind: 'unreadable' }` otherwise.

**Shared rules,** each a total function and none keeping state across calls (P1):

- `ownerReadsMemory(owner)`, read live. For an assistant owner: `assistantAcceptsWork && memory === true`.
- `conversationIsSource(item, reader, askingId, ctx)`:
  1. The item is not the asking chat and not tombstoned.
  2. Owner match: the same bound assistant id (S2a adds the casual owner: binding `none`).
  3. The source's place is readable.
  4. Place:
     - The reader's place is `none`: the source's place is `none`, or a live workspace with `chatsOut`.
     - The reader's place is `workspace` W: the source is in W, or has place `none` while W has `personalIn`.
  5. The legacy gate last, unchanged.
- `noteIsSource(view, reader, ctx)`: an assistant owner; a readable, enabled, own, non-empty note; and the reader's place is `none`, or W has `personalIn`.
- `readerUsable(reader)`: `ownerReadsMemory`, and the place is `none` or a live workspace. Recall and `revalidate` give nothing otherwise.
- `sourceNow(item, reader)` (used in S3): rules 2-4 plus note readability, enabled state and workspace existence, without `ownerReadsMemory` or the asking id. Forget works while memory is off (MC-13365).
- `ctx` caches workspace switch reads for one call.

| File | Change |
|---|---|
| `conversations/memoryEligibility.ts` | `isEligibleConversation` becomes `readOnlyReason(item) === null && placeOf(record).kind !== 'unreadable'`. The binding clause moves to the owner match. The header changes from "File text never becomes a retrieval source" to state MC-14498 item 7: assistant turns at or after a stored `fileCtx` mark, and turns with an unknown mark, are never sources; user turns stay sources (MC-12701 Ask B1); unmarked workspace replies are sources (GATE1-r2 E1). |
| `memory/memorySources.ts`, `memory/memoryRecall.ts` | The rules above. The `memorySources.ts` header sentence "so file text is never a source" is restated the same way (GATE1-r2 E2). `memorySourceTurns` and `turnIsStillSource` take `(reader, askingId)`. The assistant header is unchanged, so a bound request with no workspace is byte-identical. |
| `utilityConversation.svelte.ts` | `memoryScopeFor` becomes `memoryReaderFor({ assistantId, workspaceId })`, with the workspace exclusion removed. Provenance carriage is described below. |
| `workspace/workspaceMemory.ts` (new, pure) | `readWorkspaceMemory(config)` reads through `classifyConfig` first: a config it calls unreadable reads `other` (GATE1-r2 E5), so no member is honoured on a config that `liveTarget` refuses to write. Otherwise it returns `{ kind: 'switches', personalIn, chatsOut }` (absent meaning false), or `other` for a non-v1 `memory`. Recall treats `other` as both switches off. `liveWorkspaceMemory(id)`. |
| `workspace/workspaceConfig.ts` | `setWorkspaceMemorySwitch(id, which, on)`, following the pattern of `setWorkspaceFolderLabel` (`liveTarget`; a non-v1 value is kept and answered `memory-kept`). On writes `which: true`. Off deletes `which` (GATE1 F4). When neither switch nor any extra member is left, the `memory` key itself is deleted. Off over an absent value is a no-op `ok`. So an off write never makes the config larger and the `commitConfig` growth cap never refuses it. |
| `src/lib/Utility/WorkspaceMemory.svelte` (new), mounted in `WorkspaceManager.svelte` | The two switches. Turning chats-out on goes through `alertConfirm(memoryChatsOutConfirm)`; cancel writes nothing. Off and both personal-in directions do not ask. `other` locks both switches and shows `memoryNewer`. |
| `src/ts/drive/backuplocal.ts` | No code change: a memory-only config already counts as configured (`configuredWorkspaceLabels`). The en key `settingsShellDataLeaveOutWorkspacesConfigured` adds "memory settings" to its list, and the translator updates all locales. |
| `conversations/usedMemory.ts` (new) | The member and its rules (below). |
| `conversations/conversationStore.ts` | `storedAssistantTurn` fits the member. `settleAssistantTurn` and `addWhole` (save-whole) retry without the member (below). |
| The theme part registry, and `src/lang/*` | New `data-part` names (survey) and new keys, plus the 7 locales from the translator. |

**Persisted `config.memory`.**
- Shape: `{ v: 1, personalIn?: true, chatsOut?: true, [extra] }`. Absent means off.
- Older builds keep it: `classifyConfig` ignores it and the mutators spread the config (REOPENED). They also ignore it, so workspace chats stay excluded there.
- It is deleted with the workspace. Full `.rtb` copies it. `.bin` drops `utilityWorkspaces`.
- The workspace zip carries no config (ADVISOR).

**`usedMemory` member** (provenance, MC-14498 item 8; ADVISOR change 3).

The member is `{ v: 1, owner, total, cross?, items }`:
- `owner`: `{ kind: 'assistant', assistantId } | { kind: 'casual' }`.
- `total`: the number of survivors before trimming. `items.length < total` means the list was trimmed.
- `cross`: the number of survivors from another place, counted before trimming. It is written only when it is above 0 (GATE1-r2 recommendation on `x`). A trim can drop exactly the crossing items; `cross` keeps the fact complete.
- `items`: in rank order, each `{ k: 'note', id, h, x?: 1 }` or `{ k: 'turn', c, t, h, x?: 1 }`.
  - `h` is the `rawHash`.
  - `x: 1` marks a source from another place than the reader's place (a personal-in note or chat in W, or a chats-out chat in personal recall). Without it, item 8's later ticket cannot tell a crossing once the source chat is deleted.
  - No text is stored.

Functions:
- `usedMemoryMember(reader, survivors)` builds the member.
- `readUsedMemory(turn)` returns `none`, `newer` or `list`, with these forward rules:
  - A non-v1 member, or an unknown owner kind, reads `newer`.
  - An item of unknown kind is skipped and the member still reads as `list`.
  - Unknown keys in a known item are kept by readers and writers.
  - This deliberately differs from `readReminderCards`.
- `fitUsedMemory(bounded, member, limit)`: `bounded` is the turn already bounded without the key.
  - It keeps the longest prefix of `items` such that `turnBytes(bounded + member(prefix))` is at most `turnBudget(limit) - reminderCardReserve(bounded)`. `total` and `cross` are never changed by the trim.
  - When no item fits, the member is stored with `items: []` if that fits, so `total` and `cross` still record the use. Otherwise the key is omitted (GATE1-r2 E3).

**`storedAssistantTurn`.**
1. It takes our own member off.
2. It bounds the rest as today.
3. It calls `fitUsedMemory`.

A member `readUsedMemory` calls `newer` passes through as an ordinary unknown key, never trimmed or dropped (ADVISOR change 3).

**Guard retry** (GATE1 F3).
- In `settleAssistantTurn`: when `entryGuardTripped(next)` or `!pagesFit(list)` and the stored turn holds a `usedMemory` member, the step is retried once with the member removed. The answer is that of the retry.
- `addWhole` (through `saveUnsavedWhole`) does the same with every assistant turn's member removed.
- Invariant: a reply that stores without the member also stores with it.

**Carriage** (`utilityConversation.svelte.ts`).
- Inside the existing revalidate `try`, `usedMemory = survivors.length > 0 ? usedMemoryMember(reader, survivors) : null`. A failure stores nothing.
- When the block is rendered, `assistantMeta.usedMemory` is set to the built member (GATE1-r2 E4). This is what an unsaved send's save-whole copies through `storedTurnAt`, and `storedAssistantTurn` fits it there.
- `persistSettled` sets `stored.usedMemory`. After a successful settle, `assistantMeta.usedMemory` is replaced by the settled turn's member, read back, so after a trim or retry it is the stored one. After a save-whole it is replaced the same way from the stored conversation.
- `storedTurnAt` copies `meta.usedMemory`. `UtilityTurnMeta` gains `usedMemory?`. `shownStateOf` reads it back.
- No prompt builder reads the key.
- Cost: the member counts toward `conversationBytes`, roughly 100-130 B per item and at most 32 items per reply. The PR body states this.

### S2a: casual pool, left-out list, casual switch

**Container keys** (`assistants/memoryModel.ts`; the header lists them):
- `casualChats?: { v: 1, on: boolean, at, [extra] }`. Absent reads off. Any other shape reads off; writers refuse it with `unreadable` and keep it.
- `chatLeftOut?: Array<{ v: 1, conversationId, rawHash, turnId?, at, [extra] }>`. This is the per-chat left-out list.
  - An entry applies to its conversation, whichever owner that chat has now.
  - A non-array value makes the container inert, like `notes` and `suppressed` (ADVISOR change 1).
  - An unreadable entry is kept and ignored.
  - `MAX_SUPPRESSIONS` applies to this array on its own. `MAX_CONTAINER_BYTES` is shared.
- `suppressed` (assistant-keyed) is unchanged. It stays the writer for forgets on bound chats, so older builds keep honouring them.

**Older builds.** `readMemory` checks only `notes` and `suppressed`, and writers spread the raw container (REOPENED). Such a build ignores both new keys. For a chat bound later, it would let the assistant recall messages left out while the chat was unbound; MC-14498 item 9 accepts this.

**Writers** (`memoryStore.ts`):
- `setCasualMemory(on, now)`.
- `leaveOutChatMessage(source, now)`: the same refusals as `suppressSource`, without an `assistantId`.
- `restoreChatMessage(conversationId, rawHash)`. A restore never refuses on a cap.

`memoryEnable.ts`:
- `enableCasualMemory(ask)` mirrors `enableAssistantMemory`: it asks the legacy question once while it is unanswered and re-reads after the await.
- A dismissal returns `dismissed` and writes nothing; the UI shows no notice.
- Off never asks.

**Read rule** (`readPolicy` in `memorySources.ts`):
- The assistant owner A is left out of `suppressed` entries for A, and of `chatLeftOut` entries whose conversation is a source of A (bound to A).
- The casual owner is left out of `chatLeftOut` entries.

There is no move at bind: an entry follows its chat (MC-14498 item 1 is met by the view).

**Owner and header.**
- `MemoryOwner` gains `{ kind: 'casual' }`.
- Owner match for the casual owner: binding `none`, in either mode.
- The casual owner reads no notes. The place rule and the legacy gate apply unchanged.
- `CASUAL_HEADER` is the casual owner's prompt header, with the same tags (text as in revision 1).
- `memoryReaderFor` returns the casual owner when the assistant is `null` and the switch is on. A null assistant at send means unbound (REOPENED).

**Views** (`src/lib/Utility/memory/`):
- The assistant A's list shows its `suppressed` entries plus the `chatLeftOut` entries whose chat is bound to A.
- The profile list, "Chats without an assistant", shows every `chatLeftOut` entry whose chat is not bound to an assistant that exists:
  - unbound chats;
  - chats bound to a deleted assistant, which are read-only (ADVISOR: nothing that counts toward the cap is invisible);
  - unreadable bindings;
  - deleted chats, shown as a deleted chat in the existing `AssistantExcluded` pattern.
- New `ExcludedList.svelte` holds the rows. `AssistantExcluded.svelte` wraps it and keeps its `data-part` and test ids. New `CasualExcluded.svelte` holds the profile list.
- Each row's undo calls the writer of its own array.

**UI.** `ProfileMemorySettings.svelte` gets a "Chats without an assistant" subsection:
- On/Off buttons and `casualHelp`;
- the status line `casualLegacyExcluded` when the switch is on and the legacy answer is `exclude`;
- `casualNewer` when the value is unreadable.

### S3: footer, resolve, forget

**`memory/usedMemoryView.ts`** (pure): `resolveUsedMemory(member, askingText, place)` returns rows `{ kind, origin | null, status, words }`.
- It resolves with the reader `{ owner: member.owner, place }`, where `place` is the asking chat's live place (GATE1-r2 E7). A casual member in a chat bound since then therefore resolves its rows as the casual owner saw them, and "Forget this" writes `chatLeftOut`, which is the entry that still applies to those source chats.
- Status order:
  1. `left-out`: by the owner's read rule above.
  2. `off`: the note is disabled.
  3. `in`: `sourceNow` holds and the hash matches.
  4. `gone`: anything else.
- A `gone` row has `origin: null` and shows only `usedGone`, never a title (GATE1 F8).
- `words`: the tokens of `askingText` that also occur in the live source text, in query order, unique, at most 5. Empty for `gone`.
- No excerpt is produced (MC-14498 item 5).

**`src/lib/Utility/memory/UsedMemory.svelte`**:
- "Used memory (N)" shows `items.length`, read from the stored member. Rows are resolved only while the list is open (GATE1 advisory).
- "Forget this" appears only on `in` rows (MC-14496, no confirm). Through `forgetRecalled` (`memoryActions.ts`):
  - a turn of an assistant owner uses `suppressSource`;
  - a turn of the casual owner uses `leaveOutChatMessage`;
  - a note uses `setNoteDisabled`.
- `newer` shows nothing.

S3 depends only on S1 and S2a.

### S2b: bind-later

**Store writer** (`conversations/conversationStore.ts`, Mutation 15): `bindConversationAssistant(id, assistantId, now)`.
- It refuses:
  - `absent`: absent, tombstoned or placeholder;
  - `read-only`;
  - `bound`: any binding other than `none`.
- It writes `{ ...held.record, assistantId, boundLater: { v: 1, at: now, afterTurn: <last turn id> } }`, keeps `turns` by identity, leaves `updatedAt` unchanged, and calls `requestSaveNow()`. This is one unit, and nothing reads `boundLater` in this batch (ADVISOR change 2).
- A saved chat with no turns (`createConversation` stored, and the following `appendUserTurn` failed) gets `boundLater: { v: 1, at }`. `afterTurn` is omitted, never `undefined` (GATE1-r2 E6).
- No `req` token.
- A later unbind must delete both keys, never set them to `null` (a present non-string `assistantId` reads `unreadable`). The model comment says so.

**Arm disarm** (MC-14498 item 10; GATE1 F2).
- New `runIdsOfConversation(db, conversationId)` in `schedules/scheduleList.ts` filters `readSchedules` run items by `target.conversationId`.
- New `disarmConversationRuns(conversationId)` in `schedules/runCommands.ts` reuses the existing path of `deleteRunInner`:
  1. Inside `beginCommand`, `revoke({ nulls: ids }, 'command')`.
  2. Then, when `runsSupported()`, `writeScheduleArm(id, null)` for each id.
- A revoke refusal or a failed arm write answers `fail(...)`.
- Afterwards the page's runner (`schedulePrepare` and the claim port check `isArmed`) refuses each run, and the reconcile's arm sweep never re-sends an unarmed id. Each run needs the existing confirm again.
- A disarm without a bind (a refusal after it) is the safe direction. The runs simply need a confirm.

**Orchestration** (`utilityConversation.svelte.ts`).

`bindAvailability(id)` returns `ok` or the first reason that applies:
1. `not-saved`
2. `read-only`
3. `bound`
4. `cannot-save`
5. `running`: `utilityRunLive(id) || (id === utilityConversation.conversationId && (utilityConversation.preparing || utilityConversation.runId !== null))`. This is the codebase's existing "busy on a conversation" rule (`scheduledRun.ts` `busyOn`, `reloadOpenConversation`), and it covers a send held at its cap or delete-oldest question (GATE1-r2 N1).

`memory-locked` is gone with the move.

**Send stale check** (GATE1-r2 N1).
- `runSendWith`'s post-prepare stale check gains one comparison: the live binding of the conversation, read from the saved record through `readAssistantBinding`, has the same kind and id as `prepared.assistantId` (`none` when that is null). The comparison runs only when `getSavedConversation(conversationId) !== undefined`; an unsaved chat is covered by the existing `savedAtStart` comparison (GATE1-r3 G1).
- A bind that landed while the send was preparing then answers `stale`, and the send writes no turn and sends nothing.
- This also covers any later bind entry point. `running` alone already closes the reachable case; both are kept.

Per-assistant pickability: `assistantAcceptsWork`, `presetId !== null` (matching `pick`; GATE1 F2), and `canStartHybrid` for a Hybrid record.

`bindSavedConversation(id, assistantId, confirm)`:
1. Checks availability and pickability.
2. Builds the confirm text with `bindConfirmText`.
3. Awaits the confirm.
4. Runs `disarmConversationRuns`. A failure refuses with `runs`, and nothing is bound.
5. Re-checks everything, `running` included, then in one synchronous step calls `bindConversationAssistant`. If the chat is open, the same step sets `utilityConversation.assistantId` and `utilitySelection.presetId = assistant.presetId` (non-null by pickability).

Only step 4 runs inside `beginCommand`; step 5 runs after its `end()`, with no await between the re-check and the bind (GATE1-r3 G3). The order is safe: the arms are already null, so the reconcile round that `end()` requests finds no eligible id (GATE1-r2 E9).

**Pending host replies** (ADVISOR investigation 3, resolved from source).
- Intake does not consult arms or the binding (`scheduleIntake.ts` `blockedBy`: seal, restore, root, cannot-save, stamp, run id, readable non-workspace record, busy).
- So a reply the host produced before the bind and imports after it lands in the bound chat.
- Accepted as history, in the same class as pre-bind turns. Its user turn's `at` is the slot time (`scheduleIntake.ts`, the import builds `at: occurrence.slotAt`), which precedes `boundLater.at`, so provenance distinguishes it.
- Refusing the bind while a reply is pending would need a host outbox read. It is not chosen.

**`bindConfirmText`** joins these lines:
- `bindConfirmLead(name)`;
- one memory line: `bindMemoryExcluded` when the legacy answer is `exclude`, else `bindMemoryOff(name)` when the assistant's memory is off, else `bindMemoryOn(name)`;
- `bindPreset(name)`;
- `bindDeleteReadOnly(name)` (ADVISOR Q-C);
- `bindSchedules` when `runIdsOfConversation` is non-empty.

**Picker** (`UtilityScreen.svelte`):
- When available, pickable assistants are enabled.
- Otherwise every assistant option is disabled, and the reason line `bindUnavailable.*` appears below.
- For a saved conversation, assistant picks always go through `bindSavedConversation` and preset picks stay disabled while the record is bound, whatever the turn count; the `modeLocked` path stays only for unsaved chats. A `UtilityScreen.bind` row covers a saved, unbound chat with no turns (GATE1-r3 G2).

## Expected files and size

| Stage | Source | Tests | Lines, non-test / test |
|---|---|---|---|
| S1 | `conversations/memoryEligibility.ts`; `memory/memorySources.ts`, `memoryRecall.ts`; `utilityConversation.svelte.ts`; `workspace/workspaceMemory.ts` (new), `workspaceConfig.ts`; `conversations/usedMemory.ts` (new), `conversationStore.ts`; `src/lib/Utility/WorkspaceMemory.svelte` (new), `WorkspaceManager.svelte`; part registry; `src/lang/*` | `tests/memoryEligibility.test.ts`, `memorySources.svelte.test.ts`, `memoryRecall.test.ts`, `hybridMemorySend.svelte.test.ts`; `workspace/tests/workspaceMemory.svelte.test.ts` (new), `scriptsKeptByMutators.svelte.test.ts`; `conversations/tests/usedMemory.test.ts` (new); `tests/conversationStore.svelte.test.ts`; `src/ts/storage/tests/memoryDirty.svelte.test.ts`, `saveOnHide.conversations.store2.svelte.test.ts`; `src/lib/Utility/tests/WorkspaceMemory.svelte.test.ts` (new), `memoryActions.test.ts` (GATE1 F7) | about 450-560 / 650-820 |
| S2a | `assistants/memoryModel.ts`, `memoryStore.ts`, `memoryEnable.ts`; `memory/memorySources.ts`, `memoryRecall.ts`; `utilityConversation.svelte.ts`; `src/lib/Utility/memory/ProfileMemorySettings.svelte`, `AssistantExcluded.svelte`, `ExcludedList.svelte` (new), `CasualExcluded.svelte` (new), `memoryActions.ts`, `memoryRefusalKey.ts`; part registry; `src/lang/*` | `assistants/tests/memoryModel.test.ts`, `memoryStore.svelte.test.ts`, `memoryEnable.svelte.test.ts`; `tests/memorySources.svelte.test.ts`, `hybridMemorySend.svelte.test.ts`; `memoryDirty.svelte.test.ts`; `src/lib/Utility/tests/ProfileMemorySettings.svelte.test.ts`, `AssistantExcluded.svelte.test.ts`, `CasualExcluded.svelte.test.ts` (new), `memoryRefusalKey.test.ts`; `src/ts/drive/tests/binExportAssistantMemory.svelte.test.ts`, `rtb/settingsExcludesAssistantMemory.test.ts` | about 360-460 / 520-660 |
| S3 | `memory/usedMemoryView.ts` (new); `src/lib/Utility/memory/UsedMemory.svelte` (new), `memoryActions.ts`, `memoryRefusalKey.ts`; `src/lib/Utility/UtilityScreen.svelte`; part registry; `src/lang/*` | `tests/usedMemoryView.svelte.test.ts` (new); `src/lib/Utility/tests/UsedMemory.svelte.test.ts` (new); `tests/hybridMemorySend.svelte.test.ts` | about 240-320 / 360-480 |
| S2b | `conversations/conversationStore.ts`, `conversationModel.ts`; `schedules/scheduleList.ts`, `runCommands.ts`; `utilityConversation.svelte.ts`; `src/lib/Utility/UtilityScreen.svelte`; part registry; `src/lang/*` | `tests/conversationStore.svelte.test.ts`, `assistantBinding.svelte.test.ts`; `schedules/tests/runCommands.test.ts`; `saveOnHide.conversations.store2.svelte.test.ts`; `tests/hybridMemorySend.svelte.test.ts`, `tests/usedMemoryView.svelte.test.ts`; `src/lib/Utility/tests/UtilityScreen.bind.svelte.test.ts` (new) | about 280-360 / 440-560 |

**Order and gates.**
- The stages run serially (shared `memorySources.ts`, `utilityConversation.svelte.ts`, `UtilityScreen.svelte`, `src/lang/*`).
- Gate 2 is opus-reviewer for each stage. The changed contracts:
  - S1: file-context text across chats; a new persisted turn key.
  - S2a: container format.
  - S2b: binding mutation and arm consent.
- S3 also gets the ui-copy review.

## Invariants and compatibility

1. **One rule.** Recall, `revalidate` and `sourceNow` share the source rules. `sourceNow` drops only `ownerReadsMemory` and the asking id.
2. **Live reads.** Switches, bindings, workspace existence and left-out entries are read live. A change between recall and request drops the affected items.
3. **Provenance.**
   - Every request with a non-empty block stores the survivors' ids when the reply leaves room.
   - The list is trimmed only as a rank-order prefix. `total` and `cross` keep the pre-trim counts, and `x` marks cross-place items.
   - There is no text. Nothing is stored for an empty, dropped or failed block.
   - Two cases store no member, and the PR body names both (GATE1-r2 E3): a reply cut at the turn limit that has no room even for `items: []`, and a guard retry.
4. **Reply wins.**
   - Stored `content` with the member equals stored `content` without it.
   - A reply that stores without the member also stores with it (settle and save-whole).
5. **Pools.**
   - The casual owner never sees notes or bound chats, and an assistant never sees unbound chats.
   - `suppressed` entries apply only to their assistant.
   - `chatLeftOut` entries apply to their chat under its current owner.
6. **Walls.** A W2 chat never reaches a reader in W. Chats-out only adds chats to personal recall. Replies restating recalled text can carry it across places; MC-14498 item 8 accepts this, and `x` records it.
7. **Classifier.** It decides only readability, the `fileCtx` boundary and marks. No production code writes `fileCtx`, so in practice every done workspace reply is a source. MC-14498 item 7 rules this in.
8. **Bind.**
   - It is a single-unit record write: only `assistantId` and `boundLater` change, and turns stay identical. It is committed with the conversation page; there is no second unit to tear (ADVISOR investigation 1 is moot).
   - The arm drops happen before it, and they are the safe direction.
9. **Compatibility.**
   - The new keys are additive and kept by older writers (MC-350). Unreadable data is kept, never overwritten.
   - `.bin` still omits `utilityMemory`, `utilityConversations` and `utilityWorkspaces` (MC-223, MC-774, MC-14495).
10. **Dirty tracking.** Each new writer replaces a top-level `DBState.db` member or assigns `workspace.config`, and has a dirty or commit row.
11. **Forget.** "Forget this" appears only on `in` rows. An off write never grows the workspace config.

## Acceptance scenarios

- **A1 (S1).** A W chat recalls same-owner W chats, replies included. Without personal-in it recalls no W2 chat, no personal chat and no note. Personal-in turned off between recall and request drops them.
- **A2 (S1).**
  - A personal chat recalls W chats only with W's chats-out on. Turning the switch off, or deleting W, between recall and request drops them.
  - Turning chats-out on asks a confirm naming file text; cancel writes nothing; turning it off asks nothing.
  - Off succeeds over the config cap.
- **A3 (S1).** Assistant turns at or after a stored `fileCtx` mark, and turns with an unknown mark, are never sources; user turns stay sources (classifier only; no production producer exists). A workspace reply that quotes file text is recallable inside W, and with chats-out in personal recall, by MC-14498 item 7.
- **A4 (S1).** A bound request with no workspace is byte-identical to today's.
- **A5 (S1).**
  - Every reply that used memory stores `usedMemory` with the survivors, `total` and `x`.
  - A tight limit trims a prefix and never shortens the content.
  - At the store-guard edge the reply is stored without the member.
  - It survives a reload and an unsaved save-whole.
- **A6 (S2a).**
  - Casual off gives no block. Casual on: an unbound chat of either mode recalls unbound chats by the place rules, never bound chats or notes. An assistant never recalls an unbound chat.
  - Casual turned off between recall and request drops the block.
  - A dismissal leaves the switch off with no notice. `exclude` shows the status line.
- **A7 (S2a).**
  - A left-out entry on an unbound chat hides it from casual recall.
  - The profile list shows the entry. Once the chat is bound to A (fixture-level binding), A's list shows it and A never recalls it.
  - An entry whose chat's assistant was deleted shows in the profile list.
- **A8 (S3).** The footer count, rows by status, the `gone` row without a title, matched words, "Forget this" only on `in`, and recall stopping after a forget.
- **A9 (S2b).**
  - Bind writes `assistantId` and `boundLater` only.
  - Each refusal writes nothing.
  - The confirm variant matches live state.
  - Armed runs of the chat are disarmed, and a same-target run does not execute until confirmed again.
  - Left-out entries follow the chat.
  - A source chat bound between a casual recall and the request is dropped.
  - A send of the chat that is preparing, or held at its cap or delete-oldest question, blocks the bind. A send that outlives a bind answers `stale` and writes nothing.
  - The picker reason line shows when bind is unavailable.
- **A10.** `.bin` and settings-only `.rtb` still omit the containers.

## Required tests

**Classes.**
- **R**: regression reproducer. The pre-fix base is 61a0982e7, or the previous stage's merge for behaviour that needs its exports; the expected failure is behavioural, never an import failure. DESIGNED, NOT DEMONSTRATED.
- **R by mutant**: new behaviour of a function that does not exist on the base. These rows cannot be base-red for a behavioural reason; they are red only against their named mutants (GATE1-r2 E8).
- **G**: compatibility guard; passes before and after.
- **D**: diagnostic.

**Fixtures** come from the real producers (MC-329): `createConversation`, `appendUserTurn`, `settleAssistantTurn` / `persistSettled`, `createNote`, `createWorkspace`, `setWorkspaceMemorySwitch`, the new memory writers, and `createRun` with a fixture arm from `runCommands`.

| id | scenario | class | pre-fix base and expected failure; fixture |
|---|---|---|---|
| T1 W chat recalls a W reply's canary (hybridMemorySend) | A1 | R | 61a0982e7: a bound W chat sends no block. Chats B (W), C (W2), D (personal). |
| T2 W2 and personal never enter W without personal-in | A1 | R | Fails on base through T1's control. |
| T3 personal-in adds notes and personal chats; off between recall and request drops them | A1 | R | Base: no block. |
| T4 chats-out adds W chats to personal recall, never to W2 | A2 | R | Base: W canary absent. |
| T5 W deleted between recall and request | A2 | R | |
| T5b chats-out turned off between recall and request, W still live (kills M4) | A2 | R | |
| T6 classifier: assistant turns at or after the `fileCtx` boundary and turns with unknown marks in workspace chats are excluded; user turns after the boundary stay `user` (memoryEligibility T02/T06 rewritten) | A3 | R | Base classifies all `excluded`. Hand-placed marks. Classifier proof only, not a send-path proof. |
| T6b a workspace reply with a file-text canary is recalled in W, and with chats-out in personal recall | A3 | R | Base: absent. Documents MC-14498 item 7. |
| T7 non-string workspace ids stay excluded | A3 | G | |
| T8 bound request with no workspace unchanged (existing T4.19) | A4 | G | |
| T9 a note for W with personal-in off is dropped at revalidate | inv. 1 | R | |
| T10 `setWorkspaceMemorySwitch`: `memory-kept`, extras kept, `liveTarget` refusals, off deletes the field and then the key | S1 | R | |
| T10b config over the cap: turning chats-out off answers `ok`, and the size does not grow | A2 | R | Red against M6b. |
| T10c a config that `classifyConfig` calls unreadable, with `memory.chatsOut: true` inside: `readWorkspaceMemory` reads `other`, and personal recall gets no W chat | A2 | R by mutant | Red against M6c. |
| T11 `scriptsKeptByMutators` row; T12 memoryDirty row | inv. 9, 10 | G | |
| T13 `WorkspaceMemory.svelte`: toggles, `other` locked | UI | R | jsdom. |
| T14 chats-out confirm: on asks, cancel writes nothing; off and personal-in ask nothing; text names files | A2 | R | `alertConfirm` mocked. |
| T15 `usedMemory` stored equals the survivors; `total`; no text. `x` present on a personal-in note, on a personal chat recalled in W with personal-in, on a W chat recalled in personal recall with chats-out, and (in S2a) on one casual crossing case; `x` absent on same-place chats and notes; `cross` equals the number of `x` items when untrimmed (GATE1-r2 N2) | A5 | R | 61a0982e7: no key. Red against M10, M11, M18. |
| T16 nothing stored for an empty, dropped or failed block | inv. 3 | R | |
| T17 trim: stored content equals the no-member store; the kept items are the maximal prefix; the reminder reserve holds; k = 0 stores `items: []` with `total` and `cross` when that fits, and omits the key when it does not; a trimmed member keeps `cross` equal to the pre-trim count even when every crossing item was dropped | inv. 4 | R by mutant | Red against M12, M13, M19. |
| T18 guard edge: a settle whose turn with the member trips `entryGuardTripped`/`pagesFit` stores the reply without the member; same for `saveUnsavedWhole`; meta equals stored; an unsaved send's meta holds the built member before the save-whole | inv. 4 | R by mutant | Red against M14, M17. Fixture sized at the edge through `params`. |
| T19 `readUsedMemory`: unknown item kind skipped, unknown keys kept, unknown owner kind `newer`; a `newer` member passes through `storedAssistantTurn` unchanged; survives `writeReminderCardOutcome`; survives reload and save-whole (store2 loop) | inv. 9 | R + G | |
| T19b `usedMemory` never reaches a request | inv. 3 | G | Hand-placed key. |
| T19c `memoryActions.test.ts` revalidate call migrated | | G | |
| T20 casual off gives nothing; on recalls unbound chats of both modes only | A6 | R | Base: no unbound recall. |
| T21 assistant never recalls an unbound chat | A6 | G | |
| T22 casual place rules: an unbound W chat never recalls an unbound W2 chat, nor a personal one without personal-in; personal-in adds them; chats-out for casual personal recall (kills M30) | A6 | R | |
| T23 casual switch off between recall and request drops the block (kills M31) | A6 | R | |
| T24 `enableCasualMemory`: asks once; dismissal writes nothing | A6 | R | |
| T25 ProfileMemorySettings: no notice on dismissal; `exclude` line; `casualNewer` | A6 | R | jsdom. |
| T26 memoryModel: casual keys; a non-array `chatLeftOut` makes the container inert; older-shape container usable | inv. 9 | R + G | Raw v1 containers. |
| T27 memoryDirty rows: `setCasualMemory`, `leaveOutChatMessage`, `restoreChatMessage` | inv. 10 | G | |
| T28 `chatLeftOut` entry hides the turn from casual recall and, once the chat's record carries A, from A's recall; `suppressed` for A does not affect casual recall | A7 | R | The binding is placed by `newConversationRecord({ assistantId })` on a second chat with the same left-out hash. The bind path itself is T64. |
| T28b a `chatLeftOut` entry written after `recallMemory` and before `revalidate` drops the item, for a casual reader of an unbound chat and for an assistant reader of a bound chat (memorySources, through `turnIsStillSource`) (GATE1-r2 N2) | inv. 2 | R | Red against M27. |
| T29 views: A's list = `suppressed`(A) plus the bound chats' `chatLeftOut`; profile list = unbound, deleted-assistant, unreadable-binding and deleted-chat entries; undo hits the right array | A7 | R | jsdom. |
| T30 `leaveOutChatMessage` cap and dedupe; restore never refuses | S2a | R | |
| T31 binExport and settingsExcludes guards with the new keys present | A10 | G | |
| T40 `resolveUsedMemory` status order; `gone` after delete, switch off or workspace delete; `left-out` through `chatLeftOut` and `suppressed`; matched words; no excerpt; `gone` has `origin: null` | A8 | R | |
| T41 `UsedMemory.svelte`: count from the member, rows resolved only after expand, "Forget this" only on `in`, a `gone` row shows no title | A8 | R | jsdom. |
| T42 forget: assistant turn writes `suppressed`, casual turn writes `chatLeftOut`, note is disabled; recall stops | A8 | R | |
| T43 memoryRefusalKey rows for the new operations | | R | |
| T60 `bindConversationAssistant` refusals (absent, tombstoned, placeholder, read-only, bound, unreadable); the list is identical after each | A9 | R | |
| T61 bind writes only `assistantId` and `boundLater {v, at, afterTurn}`; turns by identity; `updatedAt` unchanged; a chat with no turns gets no `afterTurn` key; API-surface list | inv. 8 | R by mutant + G | Red against M61. |
| T62 saveOnHide row: bind commits | inv. 10 | G | Real store2 loop. |
| T63 `disarmConversationRuns`: runs of the chat lose their arms and other chats' runs keep theirs; revoke refusal refuses the bind with nothing bound; a run whose target is unchanged after the bind is refused by `schedulePrepare` until re-armed | A9 | R by mutant | Red against M62. `runCommands` fixtures. A single-connection preset pair so the hash is unchanged (GATE1 F2). |
| T64 bind through `bindSavedConversation`: turns move from the casual to A's sources; a `chatLeftOut` entry stays hidden for A; open state updates; dismissed confirm writes nothing | A9 | R | Base: no writer. |
| T64b a send of an open, saved, unbound chat with casual memory on is held at a mocked `confirmDeleteOldest` (and, as a second case, `confirmCap`) while the bind is committed through the store writer; on the answer the send returns `stale`, writes no turn and sends no request (GATE1-r2 N1). The fixture sets `limits.totalBytes` so that `totalSavedBytes()` is at or above it and one candidate frees enough, so the delete-oldest case really waits (GATE1-r3 G5). A third case holds the revoke of `disarmConversationRuns`, starts a send of the open chat, then releases it: the bind answers `running`, nothing is bound and the runs stay disarmed (GATE1-r3 G4; kills a step-5 re-check that drops `running`) | A9 | R by mutant | Red against M66. The bind is committed directly through `bindConversationAssistant`, because the orchestration would refuse with `running`. |
| T65 source chat bound between a casual recall and the request is dropped at revalidate (kills M32) | A9 | R | |
| T66 `bindConfirmText` variants: on, off, `exclude`; preset and read-only lines always; schedules line only with runs | A9 | R | |
| T67 pickability excludes `presetId === null`; availability reasons, including `running` while `utilityConversation.preparing` is true with no live run, and while `runId` is set; picker reason line (`UtilityScreen.bind`) | A9 | R | Red against M64, M65. jsdom for the picker. |
| T68 `usedMemoryView`: `gone` after the source chat is bound; a casual member in a reply whose own chat was bound since then resolves with the member's owner (rows `in`, forget writes `chatLeftOut`) (GATE1-r2 E7) | A8 | R | Red against M43. |

## Mutants to kill

| id | mutation | must fail |
|---|---|---|
| M1 | the classifier keeps `workspaceId === null` | T1, T6 |
| M2 | any workspace place matches | T2, T4 |
| M3 | revalidate skips personal-in for notes | T3, T9 |
| M4 | `turnIsStillSource` drops the `chatsOut` clause (existence kept) | T5b |
| M5 | chats-out applied when the reader is in a workspace | T4 |
| M6 | the writer overwrites a non-v1 `memory` | T10 |
| M6b | off writes `false` instead of deleting | T10b |
| M6c | `readWorkspaceMemory` reads `memory` without `classifyConfig` | T10c |
| M7 | the writer drops keys or extras | T10, T11 |
| M8 | the UI writes on `other` | T13 |
| M9 | chats-out written before the confirm, or a confirm on off | T14 |
| M10 | `recalled.items` stored instead of the survivors | T15, T16 |
| M11 | a text field in stored items, or `x` missing | T15 |
| M12 | trim keeps a suffix or stops short of the maximal prefix | T17 |
| M13 | the member bounded together with the content | T17 |
| M14 | no retry without the member on a guard refusal | T18 |
| M15 | `storedTurnAt` omits `usedMemory` | T19 |
| M16 | an unknown item kind makes the member `newer` | T19 |
| M17 | meta keeps the untrimmed member, or an unsaved send's meta holds no member | T18 |
| M18 | `x` set only for notes, or never for turns | T15 |
| M19 | `cross` counted after the trim | T17 |
| M20 | casual reads notes or bound chats | T20 |
| M21 | `enableCasualMemory` skips the legacy question | T24 |
| M22 | dismissal shows a notice | T25 |
| M23 | `chatLeftOut` consulted only for the casual owner | T28 |
| M24 | `suppressed` applied to the casual owner | T28 |
| M25 | a non-array `chatLeftOut` not inert | T26 |
| M26 | a deleted-assistant entry missing from both lists | T29 |
| M27 | `chatLeftOut` applied in `memorySourceTurns` but not in `turnIsStillSource` | T28b |
| M30 | the place rule applied only to assistant owners | T22 |
| M31 | `readerUsable` skips the casual switch | T23 |
| M32 | revalidate skips the owner match | T65 |
| M40 | `gone` checked before `left-out` | T40 |
| M41 | "Forget this" on non-`in` rows, or a title on `gone` | T41 |
| M42 | the wrong writer on forget | T42 |
| M43 | `resolveUsedMemory` resolves with the chat's current owner instead of the member's | T68 |
| M60 | the bind writer accepts a bound record | T60 |
| M61 | the bind rebuilds turns, changes `updatedAt` or omits `boundLater` | T61 |
| M62 | bind skips the disarm, or binds after a revoke refusal | T63 |
| M63 | the "on" variant used when memory is off or the answer is `exclude` | T66 |
| M64 | pickability ignores `presetId` | T67 |
| M65 | `running` reads only `utilityRunLive` | T67 |
| M66 | the send's stale check ignores the binding | T64b |

## UI copy (en.ts proposals; ui-copy.md)

**S1** (`utility.workspaces`)
- `memoryHeading`: "Memory"
- `memoryPersonalIn`: "Use my personal memory here"
- `memoryPersonalInHelp`: "Chats with an assistant also recall its notes and its chats outside workspaces. Chats without an assistant also recall other chats without an assistant outside workspaces, if that memory is on."
- `memoryChatsOut`: "Let this project's chats be recalled elsewhere"
- `memoryChatsOutHelp`: "Your chats outside workspaces can recall this workspace's chats: an assistant's chats recall only its own, and chats without an assistant recall only others without one. Other workspaces can't." (GATE1 F10)
- `memoryChatsOutConfirm`: "Let this project's chats be recalled elsewhere? Replies here can quote text from this project's files, and that text may appear in your personal chats."
- `memoryNewer`: "These settings were saved by a newer version of the app and can't be changed here."
- `settingsShellDataLeaveOutWorkspacesConfigured`: the list adds "memory settings".

**S2a** (`utility.memory`)
- `casualHeading`: "Chats without an assistant"
- `casualLabel`: "Memory across chats"
- `casualHelp`: "Chats without an assistant can recall each other, only within the same workspace or outside workspaces unless the workspace's memory settings allow more. They never use an assistant's memory. Quick Chat isn't included." (GATE1 F10)
- `casualLegacyExcluded`: "Older chats are left out, so nothing is recalled. Change this under Older chats."
- `casualNewer`: "This setting was saved by a newer version of the app and can't be changed here."
- `casualExcludedDeletedAssistant`: "Chat of a deleted assistant"
- `refusal.fullLeftOut(max)`: "Couldn't leave this out. Up to ${max} messages can be left out."

**S3** (`utility.memory`)
- `usedCount(n)`: "Used memory (${n})"
- `usedNote`: "Note"
- `usedMessage(title, when)`: "Your message in \"${title}\", ${when}"
- `usedReply(title, when)`: "Reply in \"${title}\", ${when}"
- `usedMatched(words)`: "Matched: ${words}"
- `usedGone`: "No longer in memory"
- `usedForget`: "Forget this"
- Left-out and off rows reuse `excludedHeading` and `noteOff`.

**S2b** (`utility.bind`)
- `bindConfirmLead(name)`: "Give this chat to \"${name}\"? This can't be changed later."
- `bindMemoryOn(name)`: "Earlier messages in this chat can be recalled in \"${name}\"'s memory." (GATE1 F10)
- `bindMemoryOff(name)`: "Earlier messages in this chat can be recalled if you turn on memory for \"${name}\"."
- `bindMemoryExcluded`: "Earlier messages in this chat won't be recalled while older chats are left out."
- `bindPreset(name)`: "From now on this chat uses the preset of \"${name}\"."
- `bindDeleteReadOnly(name)`: "If \"${name}\" is deleted, this chat becomes read-only."
- `bindSchedules`: "Its scheduled runs are paused until you confirm each one again."
- `bindUnavailable.notSaved`: "Only saved chats can be given an assistant."
- `bindUnavailable.running`: "You can give this chat an assistant when the reply finishes."
- `refusal.runs`: "Couldn't pause this chat's scheduled runs, so it wasn't given an assistant."
- `read-only` and `cannot-save` reuse the existing copy.

**Layout.** Android-first: `min-h-11`, reason lines directly below their control, `[overflow-wrap:anywhere]` on titles, theme tokens only.

## Risks and trade-offs

- **R1: file text crosses chats** (MC-14498 item 7).
  - Workspace replies that quote file contents are recalled in other same-owner W chats by default, and in personal recall with chats-out.
  - No `fileCtx` producer exists, so the classifier boundary (T6) never fires for new turns.
  - Mitigations: chats-out is off by default and its confirm names file text; other workspaces are never reached.
  - The legacy "older chats" answer was given before workspace chats could be sources; the ruling covers the widening.
- **R2: restated text** (MC-14498 item 8). Replies can carry recalled text across places and outlive "Forget this". It is accepted, and `usedMemory` with `x` keeps the record for a later ticket.
- **R3: older builds and `chatLeftOut`** (MC-14498 item 9). A pre-S2a build lets an assistant recall messages that were left out before the chat was bound. Accepted.
- **R4: bind.**
  - It is a single-unit record write.
  - The disarm comes first and is async. A disarm whose bind is then refused leaves runs needing a confirm (the safe side).
  - A user tap that re-arms a run during the disarm's awaits is not prevented. Only the disarm runs inside `beginCommand`; the re-check and the bind follow its `end()` with no await between them, so the window is the disarm itself (GATE1-r2 E9).
  - A send that would outlive the bind is refused twice: `running` blocks the bind, and the send's stale check compares the binding (GATE1-r2 N1).
  - Pending host replies import as history (investigation 3).
- **R5: cost.**
  - The candidate set grows. Switch reads are cached per call. Rows are resolved only when the footer is open.
  - The member adds up to about 4 KB per reply to `conversationBytes` (stated in the PR body).
  - Note 9 cost is unmeasured. A device D row times a send over 500 synthetic chats; the bar is soft.
- **R6: suppression cap reachable.**
  - S3 adds the first production callers of `suppressSource`, so the 1000-entry cap becomes reachable.
  - Entries of deleted chats are not cleaned up (existing behaviour); they show as deleted chats.
- **R7: Quick Chat.** MC-14499, #2531.

## Premises

- REOPENED:
  - `storedAssistantTurn` and `boundAssistantTurn` keep unknown keys.
  - The settle and save-whole guards run on the stored turn (`conversationStore.ts` `settleAssistantTurn`, `addWhole`, `entryGuardTripped`, `pagesFit`).
  - `importScheduledPair` turns carry no member.
- REOPENED: arm consent.
  - `runArmHashOf` hashes the run-target identity, not the preset.
  - `deleteRunInner` revokes, then `writeScheduleArm(id, null)`.
  - `isArmed` gates `schedulePrepare` and the claim port.
  - `runIdsOf` lists runs (`scheduleList.ts`).
  - The reconcile sweep revokes ids the page no longer arms (`scheduleReconcile.ts` header).
- REOPENED: intake. `blockedBy` checks no arm or binding. The imported user turn's `at` is `occurrence.slotAt`, and the assistant turn's `at` is the import time (`scheduleIntake.ts`).
- REOPENED: `configuredWorkspaceLabels` counts any config (`backuplocal.ts`); the en key wording.
- REOPENED: MC-14498 items 1-10 and MC-14499.
- INHERITED FROM GATE1 (source-checked by the reviewer):
  - Memory writers spread the container, and inert is checked only for `notes` and `suppressed`.
  - Config mutators spread the config, and `classifyConfig` ignores unknown keys.
  - `commitConfig` refuses growth over 64 KiB.
  - No production `fileCtx` writer.
  - Export travel.
- INHERITED FROM ADVISOR:
  - The save pass encodes conversations and the config root at different points.
  - `removeAssistantMemory` drops assistant-keyed entries.
  - Deleting an assistant makes its chats read-only.
  - The workspace zip has no config.
- INHERITED FROM ORCHESTRATOR: `openFolderRun` has no production caller at 61a0982e7.
- INHERITED FROM SIZING: P1, P4, P5, P7 and the test inventory.

## Gate 1 round 1 dispositions

**Findings**

| Finding | Disposition |
|---|---|
| F1 | ADDRESSED by maintainer ruling MC-14498 item 7. R1, invariant 7, A3 and T6 are restated. T6 is labelled a classifier proof, and T6b documents the send path. The chats-out confirm names file text. |
| F2 | ADDRESSED by MC-14498 item 10: `disarmConversationRuns` plus T63 (same-target run refused). Pickability gains `presetId !== null` (T67), and the preset selection is set from that non-null id. |
| F3 | ADDRESSED: a retry without the member at both guard sites; invariant 4 extended; T18 and M14. |
| F4 | ADDRESSED: off deletes the field and then the key; T10b and M6b. |
| F5 | ADDRESSED: T5b (M4), T22 (M30), T23 (M31), T65 (M32). The "move copies without removing" item is moot, because the move is removed. |
| F6 | ADDRESSED, moot: no move, so no cap claim at bind. `chatLeftOut` has its own cap (T30). |
| F7 | ADDRESSED: `memoryActions.test.ts` is in S1 (T19c). |
| F8 | ADDRESSED: a `gone` row has no title (T40, T41, M41). |
| F9 | ADDRESSED: tagged `placeOf`. |
| F10 | ADDRESSED: copy qualifiers in `memoryChatsOutHelp`, `casualHelp` and `bindMemoryOn(name)`. |

**Advisory points**

| Point | Disposition |
|---|---|
| Rows resolved only while open | ADDRESSED (S3, T41) |
| `conversationBytes` cost | ADDRESSED (R5, PR body) |
| Invariant 8 single-unit | ADDRESSED |
| `.bin` line wording | ADDRESSED (en key adds "memory settings") |

**Advisor items**

| Item | Disposition |
|---|---|
| Change 1 | ADDRESSED (`chatLeftOut`, views, inert rule; `moveCasualSuppressions`, `memory-locked`, the `limit` bind refusal, old T27 and old M25 removed) |
| Change 2 | ADDRESSED (`boundLater`; delete, not null) |
| Change 3 | ADDRESSED, moved to S1 per MC-14498 item 8 (`total`, forward rules, `assistantId` spelling, pass-through), plus `x` |
| Change 4 | ADDRESSED (S1, S2a, S3, S2b) |
| Change 5 | ADDRESSED (`MemoryReader`; the asking id kept separate) |
| Investigation 1 | Moot: the bind is single-unit |
| Investigation 2 | Condition recorded for the ticket that wires `openFolderRun` |
| Investigation 3 | Resolved from source: imported as history |
| Q-A | ADDRESSED by MC-14498 item 8 |
| Q-B | ADDRESSED by MC-14498 item 9 |
| Q-C | ADDRESSED: `bindDeleteReadOnly`; folder grants as in Investigation 2 |
| DO NOT list | Respected: no two-unit move, no stand-in assistant id, no side record or null binding, no `req` token, the member is never bounded with the reply or sent in a prompt, no laundering mechanism |

## Gate 1 round 2 dispositions

| Finding | Disposition |
|---|---|
| N1 | ADDRESSED. Both closures are applied. `running` is defined by the existing busy rule and checked at availability and at the re-check. The send's post-prepare stale check compares the live binding with `prepared.assistantId`. T64b (M66) and T67 (M65); A9 and R4 updated. |
| N2 | ADDRESSED. T28b: an entry written between recall and request drops the item for a casual reader and for an assistant reader (M27). T15 asserts `x` on turn items (personal-in, chats-out, a casual crossing) and its absence on same-place items (M18). |
| E1 | ADDRESSED: "assistant turns at or after the mark"; user turns stay sources (S1 table, A3, T6). |
| E2 | ADDRESSED: the `memorySources.ts` header is restated too. |
| E3 | ADDRESSED: an empty prefix stores `items: []` when that fits, otherwise the key is omitted. Invariant 3 says "when the reply leaves room", and the PR body names the two no-member cases. |
| E4 | ADDRESSED: the meta is set from the built member when the block is rendered, then replaced by the read-back after a settle or save-whole (T18, M17). |
| E5 | ADDRESSED: `readWorkspaceMemory` reads through `classifyConfig`; an unreadable config reads `other`, which counts as off (T10c, M6c). |
| E6 | ADDRESSED: `afterTurn` is omitted for a chat with no turns (T61). |
| E7 | ADDRESSED: resolve with the member's owner plus the asking chat's live place (T68, M43). |
| E8 | ADDRESSED: T17, T18, T61, T63 and T64b are labelled "R by mutant", each with its mutants. |
| E9 | ADDRESSED: R4 and S2b step 5 describe the `beginCommand` bracket as it is. |
| Recommendation on `x` | ADOPTED: the per-item `x` is kept, and a member-level `cross` (the pre-trim count, written only when above 0) is added. T17 row and M19. |
| Advisory: app-data reads at bind; unreadable schedule file; `casualHelp` wording | Left to the ui-copy review of S2a and S2b. No mechanism change. |

## Open items

- **Answered:** Q1-Q5 and the reply size (MC-14498 items 1-6); workspace replies, provenance, older builds and runs (items 7-10); Quick Chat (MC-14499, #2531).
- **Location survey for the Orchestrator before each UI stage:** the `data-part` registry entry for each new part.
- **`x` and `cross`:** settled by the GATE1-r2 recommendation. No longer open.
- **For the ui-copy review of S2a and S2b (GATE1-r2 advisory):**
  - whether the bind confirm also names the assistant's app-data read tools;
  - the `refusal.runs` copy when the schedule state file is unreadable;
  - the `casualHelp` sentence.

## Gate 1 round 3

[EDITORIAL] (fresh opus-reviewer): N1 and N2 closed against source; G1 to G5 applied by the orchestrator above (unsaved-chat binding comparison, saved-chat picker path, step numbering, the disarm-window re-check case, the delete-oldest fixture). Gate 1 passed.
