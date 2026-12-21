[REJECT]

# Gate 1 review, round 2: hybrid memory audiences plan, revision 2 (#2406 S1, #2413 S2a/S2b, #2408 S3)

Reviewer: opus-reviewer, fresh and independent. I did not write the plan or the round 1 verdict. Date 2026-12-21. Dispatch `hybridmem-g1-r2`.

**Snapshot.** Worktree `C:/Projects/RisuAI/.claude/worktrees/hybridmem` at HEAD 61a0982e7, which matches origin/main as named in the brief. `git status --short` shows only the untracked `Agents/mc/hybridmem.md` and `Agents/stages/2406/`. No application source is modified.

**Inputs read:**
- `Agents/stages/2406/PLAN.md` (revision 2, whole);
- `Agents/mc/hybridmem.md` (whole);
- `%TEMP%/hybridmem/GATE1-r1.md` and `ADVISOR.md` (whole);
- MC-12701 in `Agents/Maintainer-Context.md`;
- the source listed under Evidence.

## Summary

The verdict is [REJECT], on two SUBSTANTIVE findings. Both are small, bounded additions to the plan text. Neither calls for a change of mechanism.

- **N1** (S2b, defect, fix-in-this-PR): a send that is still preparing can outlive a bind. The plan's `running` reason is undefined. If it is read as `utilityRunLive` only, which is the obvious reading, then a send waiting on its cap or delete-oldest question at the moment of the bind goes on into the now-bound chat. It then sends a casual-pool block under the old preset, and its reply is stored after `boundLater.afterTurn`. That breaks invariant 5 (pools) and makes `bindPreset` false for that reply. The send's own stale check does not compare the binding.
- **N2** (S1/S2a, verification-gap, fix-in-this-PR): no test makes a `chatLeftOut` entry written between recall and request drop the item. The `x` flag is tested only on a note. Two mutants survive the listed tests.

**Round 1 findings.** F1-F10 are closed against source; see the table below. F1 is closed by MC-14498 item 7, which I did not reopen. The plan states the ruling truthfully, except for a wording slip about user turns (E1). The chats-out confirm names file text.

**Advisor changes.** Changes 1-5 and investigations 1-3 are in the plan, and they hold against source.

**New mechanisms, checked against source:**
- the conversation-keyed left-out list;
- the single-unit bind write with `boundLater`;
- the disarm path and its races with due, claimed and host runs;
- import after bind;
- the off-writes;
- the `usedMemory` trim and guard retry.

Apart from N1 they are sound. The rest are EDITORIAL wording and specification gaps (E1-E9), plus a recommendation on `x`.

S1, S2a and S3 do not depend on N1. Only the S2b section and its test rows need the amendment. N2 is one test-table change each in S1 and S2a.

## Findings

### N1. SUBSTANTIVE. A send that is preparing when the bind commits goes on into the bound chat, with the casual reader and the old preset

- **Classification:** defect. **Follow-up class:** fix-in-this-PR. **Plan-level:** yes (S2b, "Orchestration": the `bindAvailability` reason `running` and step 5 "Re-checks everything"; Risks R4; Required tests T64 and T67).
- **Governing contract:**
  - Invariant 5: the casual owner never sees bound chats, and an assistant's pool holds only its own.
  - MC-14491: binding moves the chat's turns out of the casual pool.
  - MC-14498 item 2: the confirm states "From now on this chat uses the preset of A", which is `bindPreset`.
- **Source:**
  - `runSendWith` reads the prepared send after `await prepareSend(...)`.
  - `prepareSend` awaits user questions: `confirmCap` (`utilityConversation.svelte.ts:1408`) and `confirmDeleteOldest` (`:1463`). During those questions `utilityConversation.preparing` is true (`:1673-1680`), but no run is registered.
  - `utilityRunLive(id)` only sees `liveRuns`, which `startUtilityRun` fills (`utilityRuns.svelte.ts:91-99, 146-153`). That happens at `:1832`, after the user turn is written.
  - The stale check after prepare compares the conversation id, the turn count and the saved flag, plus `assistantAcceptsWork` only when `prepared.assistantId !== null` (`:1686-1690`). It never compares the live binding with `prepared.assistantId`.
  - `appendUserTurn` and `settleAssistantTurn` spread `held.record` (`conversationStore.ts:342, 365`), so they write into the bound record.
  - The codebase already defines "busy on a conversation" as `utilityRunLive(id) || (open && (preparing || runId !== null))`: see `scheduledRun.ts:201-202` `busyOn` and `reloadOpenConversation` at `utilityConversation.svelte.ts:2608`. The plan gives `running` no definition (PLAN.md:257). R4 discusses only a re-arm during the bind's awaits.
- **Reachable state:**
  1. On an open, saved, unbound chat with casual memory on, the user confirms the bind.
  2. `bindSavedConversation` awaits `disarmConversationRuns`, which is IPC through the revoke chain and can be queued behind a content round.
  3. In that window the user taps Send, and the send stops at the cap question or the delete-oldest question.
  4. The disarm ends. The re-check sees `utilityRunLive` as false, and the bind commits.
  5. The user answers the question. The stale check passes, and `appendUserTurn` writes into the bound record.
  6. Recall runs with `prepared.memoryReader` set to the casual owner. `revalidate` checks only the sources' owners, never the asker's binding, so the casual block is sent.
  7. The request uses the old preset that `prepareSend` resolved.
  8. The reply is settled after `afterTurn`, in A's chat, and becomes A's source (`retrievalSources`).
- **Expected:** a send prepared as unbound never writes into, or sends from, a chat that is bound by the time it would write. Once the bind has committed, every later reply uses A's preset and A's reader.
- **Predicted under the plan:** one reply crosses from the casual pool into A's pool, and it is produced under the unbound preset after the confirm said otherwise.
- **Scope:** S2b only.
- **Closure condition:**
  - (a) Define `running` as `utilityRunLive(id) || (id === utilityConversation.conversationId && (utilityConversation.preparing || utilityConversation.runId !== null))`. Check it both at availability and at the step-5 re-check.
  - (b) Add to the post-prepare stale check in `runSendWith` that the live binding of `conversationId`, read from the saved record, is the same `kind` and id as `prepared.assistantId`. A bind that landed during prepare then answers `stale`.
  - (c) Add test rows:
    - T67: `running` is reported while `preparing` is true, with no live run;
    - T64 or a new row: a send held at a mocked `confirmDeleteOldest` while the bind commits answers `stale` and writes no turn.
  - Each row is red against the matching mutant, which should be named (for example M65 "`running` reads only `utilityRunLive`" and M66 "the stale check ignores the binding").
  - Either (a) or (b) alone closes the reachable case in the scenario above. Both are recommended, because (b) also covers any future bind entry point.

### N2. SUBSTANTIVE. No test makes a `chatLeftOut` entry drop an item at revalidate, and `x` is tested only on a note

- **Classification:** verification-gap. **Follow-up class:** fix-in-this-PR. **Plan-level:** yes ("Required tests" T15 and T28; "Mutants to kill").
- **Governing contract:**
  - Invariant 2: live reads, and "A change between recall and request drops the affected items", left-out entries included.
  - Invariant 3: `x` marks cross-place items.
  - The brief's failure list names "left out ... still reaches the request".
- **Source:**
  - Revalidation of turns goes through `turnIsStillSource` (`memorySources.ts:87-98`). This is a separate function from `memorySourceTurns` (`:67-84`); the two only share `readPolicy` and `isSuppressed`.
  - The existing test "turnIsStillSource follows deletion, rebinding, text change and suppression" (`tests/memorySources.svelte.test.ts:188`) covers only `suppressed`.
  - Plan T28 tests recall ("hides the turn from casual recall and ... from A's recall"). T42 tests that "recall stops" after a forget.
  - No row writes a `chatLeftOut` entry between `recallMemory` and `revalidate`. So a mutant that applies `chatLeftOut` in `memorySourceTurns` but not in `turnIsStillSource` survives every listed test.
  - T15 checks `x` "on a personal-in note" only. A mutant that sets `x` only for notes, or never for turns, survives. Because `x` exists to be readable after the source chat is deleted, a wrong `x` cannot be recovered later.
- **Closure condition:**
  - (a) Add a row in S2a (`memorySources` or `hybridMemorySend`): a `chatLeftOut` entry, for both a casual reader and an assistant reader of a bound chat, written after `recallMemory` and before `revalidate`, drops the item. Name the mutant it kills.
  - (b) Extend T15 so `x` is asserted present on:
    - a personal chat recalled in W with personal-in;
    - a W chat recalled in personal recall with chats-out;
    - one casual case.
  - It must also be asserted absent on same-place chats and notes. Name a mutant (for example "`x` set only for notes").

### E1. EDITORIAL. The restated classifier rule says "turns", but user turns after the mark stay sources

- PLAN.md:100 (header), A3 (PLAN.md:334) and T6 say turns at or after a stored `fileCtx` mark are never sources.
- The classifier excludes only assistant turns at or after the boundary, plus any turn with an unknown mark. User turns stay `user`, which is MC-12701 Ask B1 (`memoryEligibility.ts:48-59`).
- Fix: write "assistant turns at or after ...", so T6 is not rewritten against the classifier.

### E2. EDITORIAL. The `memorySources.ts` header also states the rule that item 7 narrows

`memorySources.ts:10` says "so file text is never a source". The plan names only the `memoryEligibility.ts` header. Both headers should state MC-14498 item 7.

### E3. EDITORIAL. "An empty prefix omits the key. `total` is unchanged" contradicts itself

- With the key omitted there is no `total` (PLAN.md:136, T17).
- State one of two things:
  - an empty prefix stores `{v, owner, total, items: []}` when that fits, and otherwise omits the key;
  - or the key is omitted, and invariant 3 says "when the reply leaves room".
- Today invariant 3 ("Every request with a non-empty block stores the survivors' ids") is false for a reply cut at the turn limit, and false after a guard retry (F3 closure). The PR body should name both.

### E4. EDITORIAL. Unsaved send: where `assistantMeta.usedMemory` is set

- "After the settle, `assistantMeta.usedMemory` is the settled turn's member" (PLAN.md:152). For an unsaved send, `persistSettled` returns before any settle (`utilityConversation.svelte.ts:1792-1794`).
- State that the meta is set from the built member when the block is rendered, and replaced by the read-back after a successful settle. Otherwise the save-whole of A5/T19 has nothing to copy through `storedTurnAt`.

### E5. EDITORIAL. `readWorkspaceMemory` must read through `classifyConfig`

- Say that a config `classifyConfig` calls unreadable (`workspacePolicy.ts:40-60`) reads `other`, and that recall treats `other` as both switches off.
- Otherwise a newer or corrupt config could have its `memory` member honoured for recall while `liveTarget` refuses every write (`workspaceConfig.ts:340-343`), leaving the user unable to turn chats-out off.
- One T10 or T9 row.

### E6. EDITORIAL. `boundLater.afterTurn` for a saved chat with no turns

- `createConversation` can store a record with `turns: []` when the following `appendUserTurn` fails (`utilityConversation.svelte.ts:1733-1742`).
- Say that `afterTurn` is omitted, not `undefined`, in that case. The store codec takes plain JSON only.

### E7. EDITORIAL. Which owner `resolveUsedMemory` resolves with

- A reply stored with a casual member, in a chat that has since been bound, can be resolved two ways:
  - by the member's stored `owner`: the rows read `in`, and "Forget this" writes `chatLeftOut`;
  - by the chat's current owner: the rows read `gone`.
- The plan passes a `reader` without saying which (PLAN.md:210). Recommended: the member's `owner` plus the asking chat's live place. Add the case to T68.

### E8. EDITORIAL. The class of tests for new APIs

- T17, T18, T61 and T63 cannot fail on 61a0982e7 for a behavioural reason: their functions do not exist there.
- They are red only against their mutants (M12-M14, M17, M61, M62). Label them "R by mutant" or "new-behaviour", so the record does not claim a base-red reproduction.

### E9. EDITORIAL. R4's "The bind runs inside `beginCommand`" does not match S2b

- Step 4 brackets only the disarm in `beginCommand`. Steps 5 and 6, the re-check and the bind, run after `end()`.
- The order is safe either way: arms are already null, so the reconcile round that `end()` requests finds no eligible id (`scheduleReconcile.ts:242-259`). But R4 should describe what S2b does.

## Round 1 findings and advisor changes, checked against source

| Item | Status | What I checked |
|---|---|---|
| F1 | CLOSED by MC-14498 item 7 (not reopened) | The ruling is stated in R1, invariant 7, A3, T6 and T6b. `memoryChatsOutConfirm` (PLAN.md:469) names file text. No `fileCtx` producer exists (grep: only `conversationModel.ts:216-227`). "In practice every done workspace reply is a source" is true: `memoryEligibility.ts:47-58`, where a stopped or failed reply is `interrupted`. Wording slip in E1. |
| F2 | CLOSED | `deleteRunInner` revokes and then writes `writeScheduleArm(id, null)` (`runCommands.ts:640-660`). The state-file claim checks `isArmed` at claim time (`scheduleClaimPort.ts:270`). `schedulePrepare` checks it before building the host entry (`schedulePrepare.ts:267-270`). The native claim has its host entry nulled by `revoke`, and per the reconcile header a null cancels a live host claim (`scheduleReconcile.ts:24-26`). Pickability gains `presetId !== null`, matching `pick` (`UtilityScreen.svelte:222`). T63 uses the same-target pair. |
| F3 | CLOSED | Retry without the member at both guard sites. The guards run on the stored turn (`conversationStore.ts:300-317, 357-377`). Invariant 4 is extended. T18 and M14. |
| F4 | CLOSED | Off deletes the field and then the key. `commitConfig` refuses only growth (`workspaceConfig.ts:365-376`). T10b and M6b. |
| F5 | CLOSED | T5b kills M4 because W stays live. T22/M30, T23/M31, T65/M32. The move items are moot. |
| F6 | CLOSED (moot) | No move. `chatLeftOut` has its own cap (T30). |
| F7 | CLOSED | T19c. |
| F8 | CLOSED | A `gone` row has `origin: null` (T40, T41, M41). |
| F9 | CLOSED | Tagged `placeOf`. |
| F10 | CLOSED | Copy qualifiers present. The ui-copy review is still owed at S3. |
| Advisor change 1 | IN PLAN, holds | The container reader marks only `notes` and `suppressed` inert (`memoryModel.ts:204-208`), so the plan adds `chatLeftOut`. Writers spread `state.raw` (`memoryStore.ts:13-18, 211`), so older builds keep the key. `removeAssistantMemory` filters only notes and suppressed by `assistantId` (`memoryStore.ts:347-348`), so per-chat entries survive an assistant delete and show in the profile list. Deleted-assistant chats open read-only (`utilityConversation.svelte.ts:2685-2690`). |
| Advisor change 2 | IN PLAN, holds | The record's unknown keys travel (`conversationModel.ts:87-108`). `readAssistantBinding` makes any present non-string `unreadable` (`:114-119`), hence "delete, not null". `importScheduledPair` and `settleAssistantTurn` spread the record and keep both keys (`conversationStore.ts:365, 396`). Mutation 15 is a free number (only 14 is used). |
| Advisor change 3 | IN PLAN | Unknown turn keys pass through `boundAssistantTurn` (`conversationModel.ts:382-398`). The reminder reserve is held (`:399-405`). `writeReminderCardOutcome` spreads the turn (`conversationStore.ts:497-502`). See E3 on `total` when the key is omitted. |
| Advisor changes 4 and 5 | IN PLAN | Stage order S1, S2a, S3, S2b. `MemoryReader` is separate from the asking id. |
| Investigation 1 | MOOT | The bind is a single-unit write. |
| Investigation 2 | Condition recorded | `openFolderRun` has no production reference: grep finds only `folderGrants.ts:347` and its test. |
| Investigation 3 | Resolved, holds | `blockedBy` checks no arm or binding. The import user turn has `at: occurrence.slotAt` and the assistant turn has `at: seams.now()` (`scheduleIntake.ts:394-396`). |

## Answers to the brief's tasks

**(2) New mechanisms**

- **Left-out list.**
  - Read rule: the assistant owner skips `suppressed`(A) plus `chatLeftOut` entries of its own bound chats. The casual owner skips `chatLeftOut` only. This is coherent: every reader sees only chats of its own owner, so a `chatLeftOut` match on `(conversationId, rawHash)` always concerns the current owner.
  - Inert rule: correct, and it matches the existing `notes`/`suppressed` rule.
  - Views: the profile list covers unbound chats, deleted assistants, unreadable bindings and deleted chats, so nothing counted toward the cap is invisible.
  - Cap: per array, plus the shared byte cap. Restore never refuses.
  - Test gap: N2.
- **Bind write.** One assignment of `utilityConversations` with turns kept by identity and `updatedAt` unchanged, then `requestSaveNow`. It is dirty-tracked like every other mutation. `afterTurn` edge: E6.
- **Disarm.**
  - Source path: verified (F2 row).
  - A run due between disarm and bind is refused at the claim, both on the state-file port (live `isArmed`) and on the native port (host entry nulled).
  - A run already claimed before the disarm is live within the same synchronous stretch (`scheduledRun.ts:332-398`; no await between the claim's resolution and `startUtilityRun`). So the step-5 re-check sees `running`, provided that the re-check includes `running`.
  - The interactive-send case is N1.
  - A host run in flight at bind time produces a reply that imports as history after the bind (investigation 3). One side effect: the import also writes `record.preset` with the run's old preset (`conversationStore.ts:396`). For a bound chat this affects only the shown preset name, because a bound send always overrides with `assistant.presetId` (`utilityConversation.svelte.ts:1328-1330`).
- **`usedMemory`.**
  - The trim rule keeps the reply whole: the member is fitted after the bound, within `turnBudget - reserve`.
  - The guard retry closes F3.
  - Forward rules: correct, and deliberately unlike `readReminderCards`.
  - Wording gaps: E3 and E4.
- **Off-writes.** They never grow the config. Off over an absent value is a no-op. A non-v1 value is kept. The readability gap is E5.

**(3) Failure scenarios.** I traced each failure scenario in the brief against the shared rule and `revalidate`:

| Scenario | Where it is caught | Test |
|---|---|---|
| Switch off | live | T3, T5b |
| Workspace deleted | live | T5 |
| Chat bound later | owner match | T65 |
| Chat deleted | `readableConversations` and tombstone | existing |
| Assistant memory off | `ownerReadsMemory` | existing |
| Casual off | live | T23 |
| Left out | shared `isSuppressed` | revalidate side untested: N2 |

- **Pools crossing.** Through sources, closed by the owner match (M32). Through the asking chat being bound mid-send, open: N1.
- **Reply lost at settle.** Closed by the retry.

**(4) Tests and mutants.** Sufficient after N1 and N2. "Red before green" for new APIs is by mutant (E8).

## Recommendation on `x` (task 5, technical design choice)

I recommend keeping the per-item `x` and adding a member-level count of crossing survivors computed before the trim, for example `cross: n`, written only when n > 0. If only one can be kept, keep the member-level pre-trim count.

- **Why per-item `x` alone is incomplete.** Per-item `x` lives on items, and the trim drops items. A reply cut near the turn limit can lose exactly the crossing items. The later ticket of MC-14498 item 8 then reads "no crossing", and nothing can recover that after the source chat is deleted. `total` tells it the list is partial, but not whether the dropped part crossed.
- **Cost.** About 10 B per member. The per-item `x` costs 6 B per crossing item.
- **What each buys.**
  - The pre-trim count makes the taint fact complete.
  - The per-item flag lets the later ticket judge per item, for example when one crossing note is later disabled.
- **Not recommended:** a member-level boolean computed after the trim. It has the same gap as per-item `x` alone.
- **Where it goes.** Add the field to `usedMemoryMember`. Add one row to T17: a trimmed member keeps `cross` equal to the pre-trim count.

## Maintainer questions

None. Both SUBSTANTIVE findings close without a product choice.

## Non-blocking improvements (advisory)

- **App-data reads at bind.**
  - Binding gives the chat's later runs the assistant's app-data read tools when that assistant's `readsAppData` is on (`utilityConversation.svelte.ts:1930-1945`).
  - Per-character questions still guard each read (`appDataAsker.ts`), and a chat created under A gets the same tools. So this is not a gained authority without consent.
  - The bind confirm could still name it alongside `bindPreset`, at the ui-copy review of S2b.
- **Unreadable schedule state file.** With an unreadable state file, `writeScheduleArm` answers `unreadable` (`scheduleState.ts:181-184`). Bind is then refused with `refusal.runs` until the user deletes the chat's runs. Safe, but the copy could say how to proceed.
- **Copy.** The `casualHelp` sentence ("only within the same workspace or outside workspaces unless ...") is hard to parse. Leave it to the ui-copy review.

## Simpler path (MC-777, advisory)

None found.

- **Earlier complexity removed.** Revision 2 already removed the subsystem-structural source of complexity that round 1 and the advisor found:
  - the two-unit move;
  - the bind-time refusals;
  - the cap reasoning.
- **What remains is ordinary scope.** The owner-and-place rule shared by recall, revalidate and display is the simpler structure.
- **N1 is not structural.** It comes from the bind being the first mutation of a binding that a concurrent send has already read. The codebase's own `busyOn` pattern closes it, with no new mechanism.
- **Mechanism kept.** This is the second consecutive SUBSTANTIVE rejection. I considered whether to change the mechanism, and the answer is no.

## Rebuttals from the previous round

Every round 1 finding is answered in the plan's disposition table:

- **F1:** ACCEPTED. Closed by the ruling. The wording slip is in E1.
- **F2-F10:** ACCEPTED.

## Evidence

Reading and grep only. No tests or mutants were executed, because this is Gate 1. Every behaviour claim is traced from source at 61a0982e7.

| What | Source or command | Result |
|---|---|---|
| Base and state | `git log --oneline -3`, `git status --short` in the worktree | 61a0982e7; only the plan inputs are untracked |
| Source rule today | `memory/memorySources.ts:1-98`, `memoryRecall.ts:1-189`, `conversations/memoryEligibility.ts:1-75` | As cited |
| Recall callers | Grep `recallMemory\(\|revalidate\(\|memorySourceTurns\(\|turnIsStillSource\(\|memoryScopeFor\(` over `src` excluding tests | 1 production send path (`utilityConversation.svelte.ts:1371, 2173, 2204`); no scheduled-run recall. COMPLETE for this pattern |
| No `fileCtx` writer; `openFolderRun` | Grep `FILE_CONTEXT_KEY\|fileCtx\|openFolderRun\(` over non-test `src`; Grep `openFolderRun` (files) | Reader only; definition and test only |
| Send prepare and stale check | `utilityConversation.svelte.ts:1308-1394, 1636-1760` | `preparing` window with awaited questions; stale check without binding (N1) |
| Busy pattern | `schedules/scheduledRun.ts:201-202`; `utilityConversation.svelte.ts:2608` | `preparing` and `runId` counted as busy |
| Settle, guards, import | `conversations/conversationStore.ts:160-408` | As cited |
| Turn bounding | `conversations/conversationModel.ts:265-422` | Unknown keys pass; reserve held |
| Config writer | `workspace/workspaceConfig.ts:310-390, 630-666`; `workspacePolicy.ts:25-60` | Growth-only cap; `liveTarget` refuses unreadable |
| Memory container | `assistants/memoryModel.ts` (whole); `memoryStore.ts:1-70, 185-244`; Grep of its exports | As cited |
| Disarm path and runner | `schedules/runCommands.ts:1-250, 600-860`; `scheduleRevoke.ts` (whole); `scheduleState.ts:30, 128-193`; `scheduleReconcile.ts:1-60, 205-284`; `scheduledRun.ts:125-424`; Grep `isArmed\|armHash` over the claim ports | As cited under task 2 |
| Intake | Grep over `scheduleIntake.ts` | `blockedBy` without arm or binding; `at` values as stated |
| Open, reload, picker | `utilityConversation.svelte.ts:2600-2694`; `src/lib/Utility/UtilityScreen.svelte:170-240` | As cited |
| App-data reads | Grep `readsAppData` over non-test `src/ts/process/utility`; `appDataAsker.ts` head | Bound runs get the tools; per-read questions |
| `.bin` workspace labels | `src/ts/drive/backuplocal.ts:1090-1102` | Any config counts |
| MC-12701 | `Agents/Maintainer-Context.md:53556-53566` | Ask B1 text as quoted in the plan |

**Interpretations, not executed:**
- N1's interleave is traced from source; the closure asks for a test that demonstrates it.
- The disarm race analysis relies on the FIFO chains in `scheduleRevoke.ts` and `scheduleState.ts`, and on the synchronous claim-to-run stretch.

## Artifacts

- `C:/Users/yor42/AppData/Local/Temp/hybridmem/GATE1-r2.md` (this file). No other files were written, and nothing was written to the repository.
