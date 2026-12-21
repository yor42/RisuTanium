[EDITORIAL]

# Gate 1 review, round 3: hybrid memory audiences plan, revision 3 (#2406 S1, #2413 S2a/S2b, #2408 S3)

Reviewer: opus-reviewer, fresh and independent (I wrote neither the plan nor the round 1 or round 2 verdicts). Dispatch `hybridmem-g1-r3`, 2026-12-21.

**Snapshot.** Worktree `C:/Projects/RisuAI/.claude/worktrees/hybridmem`, HEAD 61a0982e7 (`git log --oneline -3`). `git status --short` shows only the untracked `Agents/mc/hybridmem.md` and `Agents/stages/2406/`. No application source is modified. The plan reviewed is `Agents/stages/2406/PLAN.md` in the worktree (revision 3, 658 lines). A different, older `PLAN.md` copy also sits in `%TEMP%/hybridmem/`; I did not use it.

## Summary

The verdict is [EDITORIAL]. No finding is SUBSTANTIVE.

- **N1 is closed.** Revision 3 does both things the closure asked for, and both hold against source:
  - (a) `running` is now defined by the codebase's existing busy rule, and it is checked both at availability and at the step-5 re-check;
  - (b) the post-prepare stale check in `runSendWith` now also compares the conversation's live binding with `prepared.assistantId`.
  - T64b (M66) and T67 (M65) are red against their named mutants.
- **N2 is closed.** T28b (M27) writes a `chatLeftOut` entry between recall and revalidate, for both a casual reader and an assistant reader. T15 now asserts `x` on turn items, on a casual crossing and its absence on same-place items (M18).
- **E1-E9 and the recommendation on `x` are applied.**
- **Round 1 closures are unaffected:** I spot-checked F2, F3, F4, F8 and F9 against source, and the revision has not regressed them.
- **Five EDITORIAL items (G1-G5).** Each is a one-line specification or wording fix that the implementer or the Gate 2 reviewer can carry. None lets a named failure ship:
  - the stale check for an unsaved conversation;
  - the picker on a saved chat with no turns;
  - a "steps 5 and 6" slip;
  - an untested step-5 re-check, which is masked by the tested stale check;
  - the T64b fixture for a saved chat.

## Findings

### G1. EDITORIAL. Say what the binding comparison does when the conversation is not saved

- **Plan text:** "the live binding of the conversation, read from the saved record through `readAssistantBinding`, has the same kind and id as `prepared.assistantId` (`none` when that is null)" (PLAN.md:266).
- **Gap:** for an unsaved conversation there is no saved record. Take the first send of a new chat bound to A: `prepared.assistantId = A` (`utilityConversation.svelte.ts:1314, 1375`), and `getSavedConversation` is undefined. If the comparison reads an absent record as `none`, that send answers `stale`.
- **Why it stays EDITORIAL:** existing tests already send first messages in bound, unsaved chats (`tests/assistantBinding.svelte.test.ts:117` "M1, M6 ... the send runs on the assistant preset", and `:129`). They would go red, so the wrong reading cannot ship.
- **Fix:** compare only when `getSavedConversation(conversationId) !== undefined`. The existing `savedAtStart` comparison on the line above already covers the unsaved case.

### G2. EDITORIAL. On a saved chat, the picker should route through bind (or stay locked) even when it has no turns

- **Source:**
  - The picker's assistant options follow `assistantPickable`, which reads `!modeLocked`. `modeLocked` is `turns.length > 0 || runId !== null || preparing` (`UtilityScreen.svelte:146, 210-212`; `utilityConversation.svelte.ts:410-412`).
  - `pick` calls `setUtilityAssistant`, which changes only the open state and never the saved record (`UtilityScreen.svelte:216-230`).
- **The plan:**
  - It already expects a saved chat with no turns to be bound: E6, PLAN.md:241, `boundLater` with no `afterTurn`.
  - The Picker section (PLAN.md:294-296) does not say which path applies when such a chat is open and unlocked.
- **What happens:**
  - If the old unlocked path stays, picking A on a saved chat that is unbound and has no turns sets `utilityConversation.assistantId = A` while the record stays unbound. Picking a preset on such a chat whose record is bound does the reverse.
  - Under the plan's new stale check (b), every send of that chat then answers `stale` with no text, until the user picks the other way.
  - On the base, the same state sends with A's memory and preset into an unbound record. Once a casual pool exists, that reply becomes a casual source: a pool crossing.
  - So (b) turns a pre-existing inconsistency into a safe refusal. That is the correct direction, but it looks like a Send button that does nothing.
- **Reachability:** very low. It needs `createConversation` to succeed and the following `appendUserTurn` to fail (`utilityConversation.svelte.ts:1733-1742`), and `prepareSend` has already checked the same candidate with the user turn (`:1423-1430`). There is no data loss.
- **Fix (one line in the Picker section):** for a saved conversation, assistant picks go through `bindSavedConversation`, and preset picks stay disabled while the record is bound, whatever the turn count. The `modeLocked` path stays only for unsaved chats. A T67 or `UtilityScreen.bind` row can cover this.

### G3. EDITORIAL. "Steps 5 and 6" refers to a step that does not exist

- PLAN.md:279 says "Only step 4 runs inside `beginCommand`; steps 5 and 6 run after its `end()`". `bindSavedConversation` lists only steps 1 to 5 (PLAN.md:272-277).
- Fix: write "step 5". The substance of E9 holds: the re-check and the bind follow `end()` with no await between them.

### G4. EDITORIAL. No row exercises the step-5 re-check with a send that starts during the disarm

- **What the tests cover:**
  - T67 tests `running` at availability (M65).
  - T64b commits the bind straight through the store writer, so it tests (b) only.
  - The case the round 2 reachable state names is a send that starts while `disarmConversationRuns` is pending. In that case availability passed at step 1, and only the step-5 re-check sees `running`.
- **What survives:** a mutant that drops `running` from the step-5 re-check survives every listed row.
- **Why it stays EDITORIAL:** that mutant does not let the N1 failure ship, because the tested stale check (b) still refuses the send. The bind then commits, and the user's send answers `stale` with the typed text kept. That is the safe side.
- **Recommendation:** add one case to T64 or T67: hold the disarm's revoke, start a send of the open chat, then release it. The bind answers `running`, nothing is bound, and the runs are disarmed, which is the safe direction R4 already accepts.

### G5. EDITORIAL. The T64b delete-oldest case needs a total-bytes fixture

- For a saved conversation, `remove` starts at 0, because the count rule applies only to an unsaved one (`utilityConversation.svelte.ts:1433`). `confirmDeleteOldest` is reached only through the total-bytes branch (`:1436-1452, 1463`).
- T64b's fixture should set `limits.totalBytes` so that `totalSavedBytes()` is at or above it and one candidate frees enough. Otherwise the "held at `confirmDeleteOldest`" case never waits, and the test passes vacuously.
- The `confirmCap` case (`:1407-1408`) needs only a cap. With this fixture it is a sound red against M66.

## Round 2 findings checked against revision 3 and source

| Item | Status | What I checked |
|---|---|---|
| N1 | CLOSED | See "N1: the check against source" below. |
| N2 | CLOSED | T28b (PLAN.md:421) writes the entry after `recallMemory` and before `revalidate`, for a casual reader and an assistant reader, through `turnIsStillSource`. M27 is the named mutant. This matches the source split: `memorySourceTurns` and `turnIsStillSource` are separate functions that share only `readPolicy` and `isSuppressed` (`memorySources.ts:33-98`). T15 (PLAN.md:405) asserts `x` on a personal-in note, a personal chat recalled in W, a W chat recalled with chats-out and a casual crossing, and its absence on same-place items. M18 kills "notes only" and "never for turns". |
| E1 | APPLIED | PLAN.md:100, A3 (:349) and T6 (:394) say "assistant turns at or after", and user turns stay sources. This matches `classifyTurns` (`memoryEligibility.ts:48-59`): an unknown mark beats role, user beats the boundary. |
| E2 | APPLIED | PLAN.md:101 restates the `memorySources.ts` header ("so file text is never a source", `memorySources.ts:10`). |
| E3 | APPLIED | PLAN.md:137: `items: []` when it fits, otherwise the key is omitted. Invariant 3 (:320-323) says "when the reply leaves room" and names both no-member cases for the PR body. |
| E4 | APPLIED | PLAN.md:153-154: the meta is set when the block is rendered and replaced by the read-back. `persistSettled` returns early for an unsaved send (`utilityConversation.svelte.ts:1792-1794`), and save-whole goes through `storedTurnAt`, then `storedAssistantTurn` (`:1028-1048`). |
| E5 | APPLIED | PLAN.md:103, T10c and M6c. `classifyConfig` (`workspacePolicy.ts:40-60`) and `liveTarget` refusing an unreadable config (`workspaceConfig.ts:340-343`) agree, so no member is honoured on a config that cannot be written. |
| E6 | APPLIED | PLAN.md:241 and T61. |
| E7 | APPLIED | PLAN.md:213, T68 and M43. |
| E8 | APPLIED | PLAN.md:380 defines "R by mutant". T17, T18, T61, T63 and T64b carry it. |
| E9 | APPLIED, with one slip | PLAN.md:279 and R4 (:546). The slip is G3. |
| Recommendation on `x` | ADOPTED | `cross` is the pre-trim count, written only when above 0 (PLAN.md:122). T17 and M19. |

### N1: the check against source

**(a) `running`** (PLAN.md:261) is `utilityRunLive(id) || (id === open && (preparing || runId !== null))`.
- This is exactly the existing rule: `scheduledRun.ts:201-202` `busyOn`, and `reloadOpenConversation` (`utilityConversation.svelte.ts:2608`).
- There is no gap between `preparing` and `runId`:
  - `runSend` calls `runSendWith` synchronously, and `preparing = true` is its first statement (`:1649, 1673`).
  - After `preparing = false` (`:1679`), the code runs with no await through `startUtilityRun` and `runId = run.id` (`:1684-1837`). The awaits in this file sit at `:1408, 1463, 1676` before that stretch and from `:1890` after it.
- So any send of the open chat, from its first statement to its end, is seen as `running`.

**(b) The stale check.** It sits in the right place: the comparison runs in the synchronous stretch at `:1686-1690`, before the first write at `:1720-1756`.
- A bind that landed during either question (`confirmCap` `:1408`, `confirmDeleteOldest` `:1463`) answers `stale` before `appendUserTurn`. That writer spreads `held.record` (`conversationStore.ts:342`), so without the check it would have written into the bound record.
- Once a run is live, no bind can commit (`running`), so nothing later in the run needs to compare again.

**Other writers, checked so the bind cannot be lost or undone:**
- Every record writer spreads the live `held.record` at write time, with no await between read and assign: `conversationStore.ts:342, 365, 396, 427, 451, 527`.
- The one whole-conversation writer, `addWhole`, refuses an id that already exists (`:304-306`).
- So no writer can overwrite `assistantId` or `boundLater` with a stale record.
- The record is its own unit behind a Ref (`storage/store2/codec/conversations.ts:183-196, 261-267`), so the extra ~80 B cannot trip the page-entry guard.

**Scheduled side (re-traced):**
- `runIdsOf` and the reconcile both take only `readable` or `inert` run envelopes (`scheduleList.ts:94-106`, `scheduleReconcile.ts:112-126`).
- An inert item hashes `null` and is never prepared or run (`scheduleReconcile.ts:223`, `schedulePrepare.ts:264`, `scheduledRun.ts:130-133`). So disarming only the readable runs that target the chat is complete.
- `revoke` with an empty `nulls` list answers `ok` without a call, and on `dormant` or `unavailable` hosts it passes without a call (`scheduleRevoke.ts:186-198`). So a chat with no runs, or a page without scheduled runs, is never refused with `runs`.
- After a bind, a run resolves the assistant's preset (`scheduleRunTarget.ts:18-34`; `runArmHashOf` at `runCommands.ts:172-190`). So T63's same-connection pair is the right fixture to show that the disarm, not a hash change, refuses the run.

## Round 1 closures: spot check after the revision

| Item | Still holds | Evidence |
|---|---|---|
| F2 | Yes | `deleteRunInner` revokes, then nulls the arm (`runCommands.ts:640-660`). Pickability uses `presetId !== null`, which matches `pick` (`UtilityScreen.svelte:222`). |
| F3 | Yes | The guards run on the stored turn in `settleAssistantTurn` and `addWhole` (`conversationStore.ts:300-317, 357-377`). `storedAssistantTurn` is the only caller of `boundAssistantTurn` (grep, see Evidence), so the member is fitted after the content bound on every path: settle, import and `storedTurnAt`. |
| F4 | Yes | `commitConfig` refuses only growth (`workspaceConfig.ts:365-376`). The delete-based off-write follows the `setWorkspaceFolderLabel` pattern (`:642-666`). |
| F8, F9 | Yes | Plan text unchanged (PLAN.md:77-80, 219). |
| Advisor change 1 (inert rule, writers spread) | Unchanged in revision 3 | Round 2 checked it against source. Nothing in revision 3 touches it. |

## Task 3: remaining defects in the changed critical contracts

I found nothing SUBSTANTIVE.

- **Eligibility.** `classifyTurns` and `retrievalSources` have no consumers outside `memorySources.ts` and the tests (grep, see Evidence). Dropping the `hybrid || bound` clause from `isEligibleConversation` therefore changes only the source rule, where the owner match takes its place.
- **Left-out member.** The read rule and the inert rule are as round 2 found. T28b closes the revalidate side.
- **Bind write.** One assignment, the live record spread, turns kept by identity, `requestSaveNow`. There is no second unit, and no writer can lose it (see N1 above).
- **`usedMemory` turn key.**
  - The member is fitted after `boundAssistantTurn`, within `turnBudget - reminderCardReserve` (`conversationModel.ts:399-405`), so content and the card reserve are kept.
  - The guard retry covers chunk-count growth.
  - No prompt builder reads the key (T19b).
- **Workspace config switches.**
  - The read goes through `classifyConfig`.
  - An off write deletes the field and then the key. Off over an absent field is a no-op `ok`. So an off write never grows the config.
- **Workspace wall.** A W2 source never reaches a reader in W: the source must be in W, or have place `none` while W has `personalIn`. A reader with place `none` reaches only place-`none` sources or live chats-out workspaces. An unreadable place is ineligible (tagged `placeOf`).
  - The reader's place comes from `utilityConversation.workspaceId`, which locks once the chat has turns or a send is preparing (`utilityConversation.svelte.ts:410-428`). The one unlocked saved state, a saved chat with no turns, has the same pre-existing reachability as G2. See the advisory below.
- **Casual and assistant pools.**
  - The owner match is the binding.
  - (a) and (b) close the asking-chat side, which was N1.
  - Revalidate's owner match (M32) closes the source side.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- **Reader place from the record.** For a saved conversation, `memoryReaderFor` could take the place from `placeOf(saved.record)` instead of the open selection. On the base, a saved chat with no turns has an unlocked workspace picker, so the selection and the record can differ (very low reachability, the same path as G2). Benefit: the workspace wall would then follow the stored chat, not the UI. Cost: one read.
- **Stale is silent.** `refused('stale', '')` shows nothing. G1 and G2 make it reachable through only one very rare state. A short notice would help, but it is not required.
- **R4 wording.** "A user tap that re-arms a run during the disarm's awaits" could also name creating a run (`createRun`) for the chat in that window. It is the same accepted class: an explicit, fresh confirm by the user.

## Simpler path (MC-777, advisory)

None found. Revision 3 adds no mechanism. Both N1 layers reuse rules that already exist (`busyOn` and the stale check), and the N2 closure is test rows. The owner-and-place rule shared by recall, revalidate and display stays the simplest structure that serves all four stages.

## Rebuttals from the previous round

Revision 3 answers each round 2 item in its "Gate 1 round 2 dispositions" table:

- **N1:** ACCEPTED. Both closures are applied, and they hold against source.
- **N2:** ACCEPTED.
- **E1-E9:** ACCEPTED. E9 has a residual slip, G3.
- **Recommendation on `x`:** ACCEPTED, adopted.
- **The three advisories deferred to the ui-copy review of S2a and S2b:** ACCEPTED. They need no change of mechanism.

## Evidence

Reading and grep only, at worktree HEAD 61a0982e7 with no source changes. This is Gate 1, so no tests or mutants were executed. Every behaviour claim above is traced from source.

| What | Source or command | Result |
|---|---|---|
| Base and state | `git -C <worktree> log --oneline -3`, `status --short` | 61a0982e7; only the plan inputs are untracked |
| Plan, rulings, round 2 | `Agents/stages/2406/PLAN.md` (whole), `Agents/mc/hybridmem.md` (whole), `%TEMP%/hybridmem/GATE1-r2.md` (whole) | As cited |
| Send prepare, stale check, no-await stretch | `utilityConversation.svelte.ts:1300-1472, 1636-1860, 2160-2240`; Grep `await ` over the file (all matches) | As in N1 above |
| Open state, locks, current scope | Grep `stale\|preparing\|readAssistantBinding` in `utilityConversation.svelte.ts` (complete list); `:405-432, 1258-1267` | As cited |
| Busy rule | Grep `busyOn\|utilityRunLive` in `schedules/scheduledRun.ts` | `:201-202`, used at `:258, 382` |
| Store writers and guards | `conversations/conversationStore.ts:1-419`; Grep `record: \{\|...held.record` | Every writer spreads the live record; `addWhole` refuses an existing id |
| Record unit, entry bound | `storage/store2/codec/conversations.ts` Grep `entryLengthBound\|worstCaseEntry\|record` | The record is a separate unit; the entry bound ignores record size |
| Bounding callers | Grep `boundAssistantTurn\(\|storedAssistantTurn\(\|turnBudget\(` over non-test `src/ts` | Only `storedAssistantTurn` calls `boundAssistantTurn`; 3 callers of `storedAssistantTurn`. COMPLETE for this pattern |
| Eligibility consumers | Grep `classifyTurns\|retrievalSources\|fileContextBoundary` over `src` (files) | 4 files: 2 sources, 2 tests |
| Source and recall rules | `memory/memorySources.ts` (whole), `memory/memoryRecall.ts` (whole), `conversations/memoryEligibility.ts` (whole) | As cited |
| Schedules | `schedules/scheduleList.ts:20-120`; `runCommands.ts:395-475, 600-675`; `scheduleReconcile.ts:1-60, 100-290`; `scheduleRevoke.ts:150-210`; Grep `inert\|status === 'readable'` over non-test `schedules`; Grep `assistant\|runPresetChoiceOf` (case-insensitive) over non-test `schedules` | As under N1 above |
| Config writer | `workspace/workspaceConfig.ts:310-395, 630-666`; `workspacePolicy.ts:20-60` | As cited |
| Picker | `src/lib/Utility/UtilityScreen.svelte:195-240, 485-520`; Grep `Locked\|setUtilityAssistant\|presetId === null\|function pick` | As in G2 |
| Bound first-send tests | Grep `^\s*(it\|test)\(` in `tests/assistantBinding.svelte.test.ts` | `:117`, `:129` send in bound new chats (G1 safety net) |
| `enableAssistantMemory` exists | Grep `export (async )?function` in `assistants/memoryEnable.ts` | `:46` |

**Interpretations, not executed:**
- G1's "the existing tests would go red" is inferred from the test names and the send path. I did not run them.
- G2's reachability rests on the `prepareSend` pre-checks matching `appendUserTurn`'s guards.

## Artifacts

- `C:/Users/yor42/AppData/Local/Temp/hybridmem/GATE1-r3.md` (this file). Nothing else was written, and nothing was written to the repository or the index.
