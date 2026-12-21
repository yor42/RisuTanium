# STAGE_HANDOFF: hybridmem design (#2406, #2408, #2413), sizing and plan (docs only)

Session `hybridmem`, 2026-12-21, branch `claude/hybridmem` from origin/main 61a0982e7. Refs #2406, #2408, #2413, #2150. This stage writes no application code.

## Completed

- Sizing packet `SIZING.md` (native investigator survey, session scratch; the orchestrator re-read the four load-bearing sites).
- Maintainer rulings, all through AskUserQuestion, in `Agents/mc/hybridmem.md`:
  - MC-14490 to MC-14497 (product rulings): bind-later once, unbound to bound; the casual pool (off until turned on); personal memory into a workspace and workspace chats out of it, each behind a per-workspace switch, off by default; the "Used memory (N)" line under each reply; ids saved with the reply, no text; "forget this" leaves out or switches off, never deletes; unassigned workspace chats recall the same workspace only.
  - MC-14498 (product ruling, items 1 to 10): grilling and Gate 1 answers. Item 7 is the one answer that was NOT the recommended option: workspace replies, including file text they quote, are recallable inside the workspace and, with chats-out on, in personal chats (narrows MC-12701 Ask B1 for workspace replies).
  - MC-14499 (scope cut): Quick Chat's default-assistant preselection versus the casual pool, follow-up #2531.
- Grilling (MC-778): `GRILL.md`, adversarial-reviewer.
- Senior-advisor challenge: `ADVISOR.md`, proceed with changes; changes 1 to 5 adopted (conversation-keyed left-out entries instead of a bind-time move, bind provenance key, usedMemory write side in S1 with forward-read rules, S2 split, reader/audience naming).
- Plan: `PLAN.md` revision 3 (designer) plus the round 3 editorial edits (orchestrator).
- Gate 1: round 1 [REJECT] (`GATE1-r1.md`, F1 to F10); round 2, fresh opus-reviewer, [REJECT] (`GATE1-r2.md`, N1 send-versus-bind race, N2 test gap; the mechanism was reconsidered at this second reject and kept, both findings being a missing guard and coverage); round 3, fresh opus-reviewer, [EDITORIAL] (`GATE1-r3.md`, G1 to G5 applied). Gate 1 passed.

## Stages for implementation (each Tier 2, one PR each, serial, Gate 2 opus-reviewer)

| Stage | Ticket | Scope | Non-test / test LOC | Changed contract for Gate 2 |
|---|---|---|---|---|
| S1 | #2406 | reader model, classifier change, workspace switches, usedMemory write side | 450-560 / 650-820 | file-context text across chats; new persisted turn key |
| S2a | #2413 (part) | casual pool, casual switch, per-chat left-out list | 360-460 / 520-660 | memory container format |
| S3 | #2408 | "Used memory (N)" footer, resolve, forget this | 240-320 / 360-480 | (plus ui-copy review) |
| S2b | #2413 (rest) | bind-later, provenance key, disarm armed runs | 280-360 / 440-560 | binding mutation and arm consent |

Serialization: `memorySources.ts`, `utilityConversation.svelte.ts`, `UtilityScreen.svelte`, `src/lang/*`. Every stage adds `en.ts` keys and carries all 7 non-English locales through the translator role (MC-058).

## Conditions and known limitations

- Folder grants: `openFolderRun` has no production caller at 61a0982e7 (verified by grep), so binding grants a chat no folder authority today. The ticket that wires assistant-subject folder runs must revisit the bind confirm.
- Replies restating recalled text can carry it across places; S1 stores provenance (MC-14498 item 8), blocking is not built.
- Per-send recall cost on the Note 9 grows with the candidate set (E12/F7 unmeasured); device rows time a send as a diagnostic.

## Next stage

S1 (#2406) starts only after the maintainer approves it (MC-3621, MC-3622). The next orchestrator reads this file, `PLAN.md`, `Agents/mc/hybridmem.md` and the source, not this session's transcript.

## S1 (#2406): reader model, workspace recall, switches, provenance write (branch `claude/hybridmem-s1`)

Session `hybridmem`, 2026-12-21, from origin/main 1d237a8b2. Refs #2406, #2150.

- Built (Sonnet coder, PLAN.md S1):
  - The reader model (`MemoryReader {owner, place}`) shared by recall and `revalidate` in `memory/memorySources.ts`, with `placeOf` in `conversations/memoryEligibility.ts`.
  - Workspace switches stored in `UtilityWorkspace.config.memory` (`{v:1, personalIn?, chatsOut?}`; absent means off; off-writes remove the field, then the key). They are read and written in `workspace/workspaceMemory.ts` and `workspace/workspaceConfig.ts`. The UI is `WorkspaceMemory.svelte` in WorkspaceManager, and chats-out asks a confirm on turn-on (MC-14498 item 4).
  - The `usedMemory` assistant-turn key (ids and hashes only) is written from the items that survive `revalidate`. It is in `conversations/usedMemory.ts`, and its fit and retry are in `conversationStore.ts`. When space runs short the reply text wins (MC-14498 item 6).
  - 7 `utility.workspaces.memory*` en.ts keys, with all 7 locales done by the translator.
- Gate 2: round 1 [REJECT] (F1: the save-whole retry was unreachable from the send path; F2: a deleted workspace had no test). Round 2, a fresh opus-reviewer: [APPROVE] with no findings. Both rejects are closed by execution: each new row fails under its mutant.
- Evidence:
  - 13 targeted files, 323 tests passed.
  - svelte-check: 0 errors.
  - 22 S1 mutants killed, plus F1 and RA. The reviewer ran 11 mutants of its own: 8 killed, 1 equivalent, and 2 that survived (N1, N6). N1 and N6 remove the update of the shown reply's member, which nothing reads in S1; S3 should cover it when the footer reads the member.
- Known limitations:
  - The S1 help copy names the casual-chat behaviour that ships in S2a (E5). Reopen it if S1 stays on main without S2a.
  - Every reply with recall adds about 4 KB at most to `conversationBytes` (PLAN R5).
  - All checks are scratch tests and mutants; there are no device rows.

## Next stage

S2a (#2413, casual pool) starts off current origin/main once lane A reports the S1 PR merged. It reads this file, `PLAN.md`, `Agents/mc/hybridmem.md` and the source. S3 must add a row that the footer reads the shown reply's member as the store kept it (reviewer note N1/N6).

## S2a (#2413 part): casual pool, per-chat left-out list, casual switch (branch `claude/hybridmem-s2a`)

Session `hybridmem`, 2026-12-21, from origin/main 208a5e621 (S1 merged as #2549). Refs #2413, #2150.

- Built:
  - New container keys `casualChats {v:1,on,at}` and `chatLeftOut[]`, read in `assistants/memoryModel.ts`. A non-array `chatLeftOut` makes the container inert.
  - New writers in `memoryStore.ts`: `setCasualMemory`, `leaveOutChatMessage` and `restoreChatMessage`. They spread the raw container and keep unknown keys.
  - `enableCasualMemory` in `memoryEnable.ts`.
  - The casual owner in `memory/memorySources.ts`. It reads unbound chats only and no notes. `chatLeftOut` applies at recall and at revalidate.
  - `memoryReaderFor` gives the casual reader to an unbound chat when the switch is on.
  - The used-memory owner `{kind:'casual'}` in `conversations/usedMemory.ts`.
  - UI in `ProfileMemorySettings.svelte` ("Chats without an assistant"), `ExcludedList.svelte` (new), `CasualExcluded.svelte` (new) and `AssistantExcluded.svelte`.
  - 6 `utility.memory.casual*` keys, with all 7 locales done by the translator.
- Gate 2: opus-reviewer, round 1 [EDITORIAL] (E1 to E4), no substantive findings.
  - E1: `casualHelp` reworded and retranslated.
  - E2: a cap case with one unreadable entry that answers `ok` was added to `memoryStore.svelte.test.ts`.
  - E3 and E4: wording in the PR body.
- Evidence:
  - 18 targeted files: 409 passed; the 7 localeParity failures went once the locales were added.
  - svelte-check: 0 errors.
  - The implementer's 19 scratch mutants were all killed. The reviewer ran 11 of its own: RX2 survived until E2's case was added.
  - The send-path R rows (T20, T22, T23, T15-casual) are red against MB1, which restores the base `memoryReaderFor`. T26 and T28b are red against M25 and M27. A true base run fails at import.
- Help-copy condition from S1: met. S2a ships the casual behaviour that the S1 workspace-switch help names.
- Known limitation (MC-14499, scope cut, follow-up #2531): Quick Chat is kept out of the pool only by its default-assistant preselection in `hybridEntry.ts` `enterQuickChatConversation`. A Quick Chat that opens or becomes unbound joins the pool when the switch is on. That happens when:
  - the assistant is removed;
  - there is no default assistant;
  - the default cannot start Hybrid;
  - the workspace is locked.

## Next stages: fresh sessions (lane A stages S3 and S2b, one session each, after S2a merges)

Each session branches off current origin/main and reads:
- this file;
- `PLAN.md` (the section named below, plus "Invariants and compatibility", "Required tests", "Mutants to kill", "UI copy" and the Gate 1 dispositions);
- `Agents/mc/hybridmem.md`;
- the source.

Each is Tier 2 with an opus-reviewer Gate 2, and adds en.ts keys with all 7 locales done by the translator (MC-058). Rulings: MC-14490 to MC-14498 are product rulings; MC-14499 is a scope cut (background only).

### S3 (#2408): "Used memory (N)" footer, resolve, forget this

- Plan: `PLAN.md` "### S3: footer, resolve, forget" and "UI copy" S3.
- Acceptance: A8. The footer count, rows by status, the `gone` row without a title, matched words, "Forget this" only on `in`, and recall stopping after a forget.
- Tests: T40, T41, T42, T43 and T68. T68 is about a chat bound later, so it may need S2b's writer; if so, place its binding with `newConversationRecord({ assistantId })` or move it to S2b.
- Mutants: M40 to M43.
- Files: `memory/usedMemoryView.ts` (new), `src/lib/Utility/memory/UsedMemory.svelte` (new), `memoryActions.ts`, `memoryRefusalKey.ts`, `memoryNotice.ts`, `src/lib/Utility/UtilityScreen.svelte`, `src/lang/*`. Tests: `tests/usedMemoryView.svelte.test.ts` (new), `src/lib/Utility/tests/UsedMemory.svelte.test.ts` (new), `tests/hybridMemorySend.svelte.test.ts`.
- Owed row (S1 Gate 2 reviewer, mutants N1 and N6): a test that the footer of the shown reply reads the `usedMemory` member as the store kept it, after `fitUsedMemory` trimmed it. The row must kill a mutant that removes the send path's update of the shown reply's member from the stored turn in `utilityConversation.svelte.ts`.
- Owed copy: the `refusal.fullLeftOut` key and its `memoryNotice.ts` mapping, now that "Forget this" can reach the `chatLeftOut` cap (deferred from S2a).
- Gate 2 contract: display only, plus the ui-copy review.
- MC block: MC-14510 to MC-14514.

### S2b (#2413 rest): bind a saved chat to an assistant later

- Plan: `PLAN.md` "### S2b: bind-later", including the Gate 1 round 3 edits G1 to G5.
- Acceptance: A9.
- Tests: T60 to T67 (T64b with the `limits.totalBytes` fixture and the disarm-window case) and T65.
- Mutants: M60 to M66.
- Files: `conversations/conversationStore.ts`, `conversationModel.ts`, `schedules/scheduleList.ts`, `runCommands.ts`, `utilityConversation.svelte.ts`, `src/lib/Utility/UtilityScreen.svelte`, `src/lang/*`. Tests: `tests/conversationStore.svelte.test.ts`, `assistantBinding.svelte.test.ts`, `schedules/tests/runCommands.test.ts`, `saveOnHide.conversations.store2.svelte.test.ts`, `tests/hybridMemorySend.svelte.test.ts`, `tests/usedMemoryView.svelte.test.ts`, and `src/lib/Utility/tests/UtilityScreen.bind.svelte.test.ts` (new).
- Rulings: MC-14490, and MC-14498 items 1, 2, 9 and 10. Binding disarms armed runs, and the confirm names the preset change and the scheduled runs.
- Condition: `openFolderRun` has no production caller, so binding grants no folder authority. Recheck this before relying on it.
- Gate 2 contract: binding mutation and arm consent.
- MC block: MC-14515 to MC-14519.

Order: S3 and S2b both change `utilityConversation.svelte.ts`, `UtilityScreen.svelte` and `src/lang/*`, so they run one after the other. The plan's order is S3 first. If S2b goes first, T68 moves with it.