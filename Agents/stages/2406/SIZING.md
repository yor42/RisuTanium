# Sizing: Hybrid memory audiences (#2406 workspace recall, #2413 casual memory and bind-later, #2408 recall reasons and "forget this")

Session `hybridmem`, 2026-12-21, branch `claude/hybridmem` from origin/main 61a0982e7. Refs #2150. Tier 2, critical contracts (persisted record eligibility, a new persisted record mutation, a new persisted turn key, suppression GC/invalidation, the privacy boundary of a workspace).

Evidence: native investigator packet (session scratch `%TEMP%\hybridmem\SURVEY.md`, not committed; file:line citations below are from it, and the orchestrator re-read the four load-bearing sites: `isUtilityWorkspaceLocked`/`setUtilityWorkspace`, `memoryScopeFor`, the send-time recall and revalidate block, and `conversationIsSource`).

## 1. Decisions this packet rests on

| ID | Kind | Use here |
|---|---|---|
| MC-14490 to MC-14497 (`Agents/mc/hybridmem.md`) | product ruling | the eight answers of 2026-12-21, below |
| MC-12897 item 2 | ruling (pre-2026-12-20, binding) | workspace chats use project-local recall by default, with explicit user control in and out |
| MC-13232 | ruling, changed by the maintainer on 2026-12-20 (#2413 body) and by MC-14491 | unbound chats stay out of every **assistant's** memory and are never implicitly assigned to the default assistant; the new casual pool is separate |
| MC-13234 | ruling | authorship, audience-scoped retrieval, invalidation after edits or removals; assistant-private memory separate from shared notes |
| MC-13362 | scope cut (background only, MC-14060) | B1c deferred recall reasons and "forget this"; #2408 builds them |
| MC-12916 | session disposition | names the classifier change stub M1-W |
| MC-13363 | ruling | memory and its UI work everywhere Hybrid runs, Android-first |
| MC-13364, MC-13365 | ruling | delete confirms; notes manager works while memory is off |
| MC-12897 item 5 / QA-2 | open | legacy unmarked chats: still governed by the profile-wide legacy answer (below, premise P4) |

The 2026-12-21 answers (all the recommended option):

1. MC-14490 bind-later: a saved chat with no assistant can be given one, once; its earlier turns then count toward that assistant's memory. Moving a chat between assistants stays impossible.
2. MC-14491 casual pool: chats with no assistant recall only each other (never an assistant's notes or chats; no assistant recalls them), behind a profile setting that is off until turned on. Binding a chat later moves its turns out of the casual pool into the assistant's memory.
3. MC-14492 into a workspace: by default a workspace chat recalls only earlier chats of the same workspace and the same owner; a per-workspace switch "use my personal memory here", off by default, adds the owner's notes and non-workspace chats.
4. MC-14493 out of a workspace: workspace chats stay inside by default; a per-workspace switch "let this project's chats be recalled elsewhere", off by default, adds them to the owner's personal memory, never to other workspaces.
5. MC-14494 recall display: a "Used memory (N)" line under each reply; tapping lists each note or earlier message with its origin (note, or chat title and date) and the words that matched; no scores.
6. MC-14495 persistence: the reply stores the ids of what it used (no copied text); the list survives reopening; an item since removed shows as no longer in memory; fork-only, not in `.bin`.
7. MC-14496 forget this: an earlier message is left out (added to the suppression list, undo there); a note is switched off (reversible in the notes manager). Nothing is deleted.
8. MC-14497 unassigned chats in a workspace: with casual memory on, they recall unassigned chats of the same workspace only; the workspace switches apply to the casual pool the same way.

## 2. Load-bearing premises (verified in source at 61a0982e7)

- P1 No persisted index. `recallMemory` builds a fresh index per call and drops it (`memory/memoryRecall.ts`, header and 136-140). Eligibility is re-derived on every send, and `revalidate` re-checks in the same synchronous step as the request (`utilityConversation.svelte.ts` around 2198-2210). Consequence: no reindex or migration when eligibility changes; every change in this batch is a predicate change plus new persisted inputs to the predicate.
- P2 Workspace and binding are written once. `newConversationRecord` writes `mode`, `workspaceId`, `assistantId` at creation (`conversationStore.ts` 220-235); no later writer touches them; the open chat's choices lock at the first turn (`isUtilityWorkspaceLocked`, `setUtilityWorkspace`, `setUtilityAssistant`). Bind-later (MC-14490) is therefore a new persisted record mutation.
- P3 Three gates share the workspace exclusion and must move together: `isEligibleConversation` (`conversations/memoryEligibility.ts` 33-37), `memoryScopeFor` (`utilityConversation.svelte.ts` ~1258-1267, `assistantId === null || workspaceId !== null` gives null), and the send gate `prepared.memoryScope !== null && workspaceId === null` (~2169, reads the live workspace). The binding exclusion lives in `conversationIsSource` (`memory/memorySources.ts` 51-60), `memoryScopeFor`, `revalidate` (`memoryRecall.ts` 170-189, needs `findAssistant(...).memory === true`) and the non-optional `assistantId` of `MemoryScope`/`MemoryAudience`.
- P4 Nothing writes `markerEra`, so every chat is a source only if the profile-wide legacy answer is `include` (`memorySources.ts` 39-47, 59). The casual pool and workspace recall inherit this gate unchanged; enabling casual memory must reach the same first question that `enableAssistantMemory` asks (`assistants/memoryEnable.ts` 46-69) when it is unanswered.
- P5 Suppressions are keyed `assistantId + conversationId + rawHash(text)` (`memoryStore.ts` 188-221, `memorySources.ts` 26-45); `suppressSource` has no production caller; the B1c list with undo is `src/lib/Utility/memory/AssistantExcluded.svelte`. Notes cannot be suppressed; `setNoteDisabled` exists (`memoryStore.ts` 142).
- P6 Recall output `RecalledItem` (`memoryRecall.ts` 40-47) carries note id or conversation id, turn id, role, rawHash and fitted text; rank and score are dropped; the list lives in a block-local `let` of the run and is discarded after the request. Nothing is persisted or emitted.
- P7 Memory container `DBState.db.utilityMemory` (config-root; not in `.bin`: `backuplocal.ts` deletes it; settings-only `.rtb` leaves it out; full `.rtb` carries it). Conversations: store2 units, fork-only, full `.rtb` only. Workspace config: `UtilityWorkspace.config`, guarded writers in `workspace/workspaceConfig.ts` with `expected` checks; deleted with the workspace record.
- P8 Notes carry `assistantId`, `audience: 'private'`, `author`, `edited`; reserved `source` has no writer and `revalidate` does not check it. Notes have no workspace attribute.

Doc disagreements (source wins): the #2267 handoff and `M1-RESIZE.md` say the gate requires `mode === 'hybrid'`; `memoryScopeFor` ignores mode, so bound Utility chats read memory too (`hybridMemorySend.svelte.test.ts` "gives a scope in either mode"). This batch keeps that.

## 3. Shared mechanism

One audience model replaces the single `{ assistantId, conversationId }` scope:

- **Owner**: `{ kind: 'assistant', id }` (bound chat, assistant `memory === true` and accepting work) or `{ kind: 'casual' }` (no assistant key, profile casual switch on). An unreadable binding has no owner and no memory.
- **Place**: the asking chat's `workspaceId` (string) or `null` (personal).
- **Sources for an asking chat (owner O, place W), excluding the asking chat, tombstoned chats and read-only chats:**
  - W = null: chats of owner O with place null; plus chats of owner O in any workspace whose out-switch is on; plus notes of O (assistant owner only).
  - W = a workspace: chats of owner O with place W; if W's in-switch is on, also chats of owner O with place null and notes of O. Never chats of another workspace.
  - Casual owner never sees notes (there are none) and never an assistant's chats; an assistant never sees casual chats.
- The classifier (`memoryEligibility.ts`) stops excluding by workspace and by binding: it answers only "which turns of this chat may be a source at all" (readability, file-context boundary, marks). Audience matching moves wholly to `memorySources.ts`, applied identically at recall and at `revalidate`. This keeps the file-text rule in one place, now reached by real workspace turns for the first time (risk R1).
- Switch reads are live at both recall and `revalidate`, so turning a switch off, unbinding is impossible, binding, deleting a workspace or a chat takes effect on the next request even mid-send.

Persisted inputs added:

| Input | Where | Writer | Notes |
|---|---|---|---|
| per-workspace `memoryIn`, `memoryOut` (absent = off) | `UtilityWorkspace.config` | new guarded writers in `workspaceConfig.ts` | deleted with the workspace; workspace import/replace paths to be checked by the designer |
| casual switch (absent = off) | `utilityMemory` container | new writer in `memoryStore.ts` | full `.rtb` only, like the rest of the container |
| casual suppressions | `utilityMemory.suppressed` | `suppressSource` generalized to an owner | format choice for the designer: older builds must not misread a casual entry as an assistant's (MC-350, MC-13265 rule: never overwrite unreadable, keep unknown keys) |
| bind-later | `ConversationRecord.assistantId` of a saved unbound chat | new writer in `conversationStore.ts` | refuses bound, unreadable, read-only, tombstoned, deleting/absent assistant, live run; updates the open chat's state when it is the open one |
| used-memory ids | a new key on the stored assistant turn | the settle path (`storedAssistantTurn`, `conversationStore.ts` ~270) | ids and rawHash only, no text; the survivors after `revalidate`, not the raw recall list; designer checks that unknown turn keys survive older writers |

Invalidation: nothing recalled is cached, so removals and edits need no GC beyond what exists, with two additions: a bound-later chat's casual suppressions no longer apply (they keep the casual owner) and its turns join the assistant pool; and the used-memory list resolves each id at display time, showing "no longer in memory" when the note is gone or disabled, the chat is deleted, the turn's hash no longer matches, or the item is suppressed.

## 4. Stages

Superseded after Gate 1 by `PLAN.md` (senior-advisor change 4): S2 split into S2a (casual pool and the per-chat left-out list) and S2b (bind-later), order S1, S2a, S3, S2b; the bind-time suppression move below is replaced by conversation-keyed left-out entries (MC-14498 item 9). The table is kept as the sizing record.

### Original sizing (one PR each, serial: they share `memorySources.ts`, `memoryRecall.ts`, `utilityConversation.svelte.ts` and `src/lang/*`)

| Stage | Ticket | Scope | Non-test LOC | Test LOC | Gate 2 |
|---|---|---|---|---|---|
| S1 audiences and workspace recall | #2406 | audience model; classifier change (M1-W); `memoryScopeFor`/send gate/`revalidate` with place; workspace in/out switches (writers, policy view, workspace settings UI rows); notes in workspace only with the in-switch; status copy | 300-450 | 450-650 | opus-reviewer |
| S2 casual pool and bind-later | #2413 | casual owner; profile switch with the legacy first question; casual suppressions and their list with undo (profile memory settings); bind-later writer and a "give this chat an assistant" action in the chat menu for saved unbound chats, with a confirm naming that earlier messages join the assistant's memory | 350-500 | 500-700 | opus-reviewer |
| S3 recall reasons and forget this | #2408 | recall report (survivors after revalidate) stored as ids on the assistant turn; "Used memory (N)" line and list under each reply with origin and matched words computed at display from the asking user turn; "forget this" to `suppressSource` (owner-aware) or `setNoteDisabled`; refusal texts | 300-450 | 450-650 | opus-reviewer (persisted turn key), ui-copy review |

Dependencies: S2 needs S1's audience model; S3 needs S2's owner-aware suppression for casual items (S3 could precede S2 only by dropping casual items from "forget this"). Each stage adds `en.ts` keys and carries all 7 locales (translator role, MC-058) with localeParity.

Files per stage (expected, the designer confirms):
- S1: `conversations/memoryEligibility.ts`, `memory/memorySources.ts`, `memory/memoryRecall.ts`, `utilityConversation.svelte.ts`, `workspace/workspaceConfig.ts`, `workspace/workspacePolicy.ts`, `src/lib/Utility/WorkspaceManager.svelte` (or its settings child), `src/lang/*`; tests `memoryEligibility.test.ts`, `memorySources.svelte.test.ts`, `memoryRecall.test.ts`, `hybridMemorySend.svelte.test.ts` (its header names the workspace and unbound negatives that change), workspace config tests.
- S2: the S1 memory files, `assistants/memoryModel.ts`, `assistants/memoryStore.ts`, `assistants/memoryEnable.ts`, `conversations/conversationStore.ts`, `utilityConversation.svelte.ts`, `src/lib/Utility/memory/ProfileMemorySettings.svelte`, `AssistantExcluded.svelte` (generalized or a casual sibling), the chat menu host, `memoryActions.ts`, `memoryRefusalKey.ts`, `src/lang/*`; tests incl. `memoryDirty.svelte.test.ts` rows for every new writer, `conversationStore.svelte.test.ts` API-surface list, `binExportAssistantMemory`/`settingsExcludesAssistantMemory` guards.
- S3: `memoryRecall.ts`, `utilityConversation.svelte.ts`, `conversationStore.ts` (`storedAssistantTurn`), `conversationModel.ts` (reader), a new reply-footer component under `src/lib/Utility/memory/`, the reply renderer, `memoryActions.ts`, `memoryRefusalKey.ts`, `src/lang/*`.

## 5. Tests the design must name (red before green)

- Workspace chat A recalls chat B of the same workspace and owner; not chat C of another workspace; not a personal chat or a note unless W's in-switch is on; turning the in-switch off between recall and request drops them at `revalidate`.
- A workspace chat appears in the owner's personal recall only with its workspace's out-switch on, never in another workspace; a deleted workspace's chats stop being sources.
- File-context boundary: a workspace chat's post-boundary assistant turns are never sources (existing rule, now reachable).
- Casual: switch off gives no recall; on, an unbound chat recalls another unbound chat, never a bound chat or a note; an assistant never recalls an unbound chat.
- Bind-later: after binding, the chat's earlier turns are sources for that assistant and stop being casual sources; the writer refuses each listed case without writing; dirty tracking marks the conversation unit.
- Used memory: the stored ids equal the revalidated survivors (a mutant storing pre-revalidate items fails); no text is stored; a removed source shows as no longer in memory after reload.
- Forget: a message item writes one suppression with the right owner and it stops recall; a note item disables the note; both undo.
- Compatibility guards: `.bin` export still omits memory and conversations; settings-only `.rtb` still omits them; a casual suppression is not read as an assistant's by the reader rules.

## 6. Risks

- R1 File-text exposure: workspace user turns and pre-boundary assistant turns become recallable inside the workspace (and outside with the out-switch). Marks are only partly reliable (`M1-RESIZE.md` "not detectable" list; workspace instructions as file context open, E3). The out-switch confirm must say project details may be recalled elsewhere.
- R2 Bind-later is the first mutation of a record's binding: the open-chat state, scheduled runs (`scheduledRun.ts` writes into bound chats) and `req` tokens must be checked.
- R3 Per-send cost grows with the candidate set (E12/F7 unmeasured on the Note 9).
- R4 Suppression key is the text hash per chat: forgetting one message also hides identical messages of that chat (existing behaviour).
- R5 Quick Chat preselects the default assistant (`src/lib/Utility/hybridEntry.ts`, #2267 leftover), so "casual" Quick Chats are bound and use the default assistant's memory; whether that squares with MC-13232 item 2 is outside this batch (leftover for lane A).

## 7. Open for the design and grilling

- Exact persisted shapes (switch keys, casual suppression format, turn key name), older-build reading, and whether the bind-later confirm also offers to clear the chat's casual suppressions.
- Where the workspace switches and the casual list live in the UI (workspace settings; profile memory settings).
