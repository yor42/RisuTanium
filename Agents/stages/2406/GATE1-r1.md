[REJECT]

# Gate 1 review, round 1: hybrid memory audiences plan (#2406 S1, #2413 S2, #2408 S3)

Reviewer: opus-reviewer (independent; did not write the plan). Date 2026-12-21.
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/hybridmem`, HEAD 61a0982e7 (= origin/main named in the brief); `git status --short` showed only the untracked `Agents/mc/hybridmem.md` and `Agents/stages/2406/`. No application source modified. Reviewed `Agents/stages/2406/PLAN.md` (final revision), `SIZING.md`, `Agents/mc/hybridmem.md` and the source listed under Evidence.

## Summary

Five SUBSTANTIVE findings, so [REJECT]:

- F1 (blocks-merge, privacy): the plan admits workspace chats into recall, but nothing writes the `fileCtx` reply mark. Assistant replies that quote file text would become sources, which breaks MC-12701 Ask B1. The plan's boundary tests (T6, A3) only pass on hand-placed marks.
- F2: the bind confirm's line "scheduled runs must be confirmed again" can be false, and the runs then keep running unattended under the assistant's preset.
- F3 (blocks-merge, data loss): the `usedMemory` member can trip the settle's entry or page guard, and the whole reply is then not stored.
- F4: turning a workspace switch off can be refused by the config size cap.
- F5 (verification gap): reproducers are missing for several of the failures the brief names, and mutant M4 survives the test meant to kill it.

The audience model, the one-rule design (`conversationIsSource`, `noteIsSource`, `audienceUsable` shared by recall and revalidate), the persisted shapes, older-build behaviour and export travel hold against source. Stage order and dependencies are coherent.

## Findings

### F1. SUBSTANTIVE. Workspace assistant replies that quote file text become recall sources; no reply-mark producer exists

- Classification: defect (breach of a settled ruling). Follow-up class: blocks-merge (security/privacy boundary). Plan-level: yes (S1, "Approach and stages / S1", Invariant 7, A3, T6, R1).
- Governing contract:
  - MC-12701 Ask B1: "Only the file text itself is excluded from other chats' recall."
  - MC-12780: the `fileCtx` note is written on the assistant's replies.
  - The classifier's own header: "File text never becomes a retrieval source" (`conversations/memoryEligibility.ts:4`).
  - `Agents/stages/hybrid-v2/M1-RESIZE.md:245` names the prerequisite for M1-W: "until its prerequisites (a reply-mark producer for workspace runs, CAND-07) are met, workspace chats stay out of automatic recall."
- Observed in source:
  - Grep `FILE_CONTEXT_KEY|fileCtx` over `src` finds only the reader (`conversations/conversationModel.ts:216-227`) and test fixtures. Nothing in production code writes the mark.
  - `persistSettled` (`utilityConversation.svelte.ts:1788-1820`) and `storedTurnAt` (`:1028-1049`) write no `fileCtx`.
  - So `fileContextBoundary` is always null for real turns. Every done assistant turn of an eligible chat classifies as `pre-assistant`, and `retrievalSources` returns it (`memoryEligibility.ts:47-73`).
  - Today this is safe only because `isEligibleConversation` excludes `workspaceId !== null` (`memoryEligibility.ts:33-37`). File tools run only in workspace runs.
  - The plan removes that exclusion: S1 table row 1, "Invariants" 7.
- Reachable state: a workspace chat whose reply quotes a file read through a folder tool (the H1 PC row shows `folder_read` output as literal reply text) or the workspace instructions.
  - Inside W, by default (MC-14492 is on with no switch), every other chat of the same owner in W recalls that reply text.
  - With chats-out on, personal chats recall it too.
  - The only remaining gate is the profile-wide legacy answer. Its consent copy (`en.ts:6579-6584`) asks about "older chats" that "may contain text from attached files that isn't marked". New workspace chats are not "older chats", and the answer was given when workspace chats could not be sources at all.
- Plan's own treatment:
  - R1 says "Marks are only partly reliable". In fact they are never written.
  - A3 and T6 ("post-boundary and unknown-mark turns in workspace chats are never sources", "turns shaped as `storedAssistantTurn` writes them") use hand-placed marks that `storedAssistantTurn` never produces. They prove the classifier, not the send path.
- Expected: file text is never a source in another chat's recall, by MC-12701 B1. Predicted under the plan: it is, inside W by default.
- Closure condition, either:
  - (a) S1 (or a stage before it) adds the reply-mark producer for workspace runs: `fileCtx: 'ctx'` on every assistant turn stored from a run with a workspace (settle, unsaved save-whole through the meta, and any Continue or resend path). It also needs a reproducer through the real send path: a W chat whose reply contains a canary; a later W chat's (and, with chats-out, a personal chat's) request block never holds the canary. The reproducer must fail on a build with the classifier change but no producer.
  - (b) A recorded maintainer ruling (see Maintainer questions) that admits unmarked workspace replies. The plan's R1, Invariant 7 and A3 must then be restated to match.

### F2. SUBSTANTIVE. The bind confirm can state that scheduled runs must be confirmed again when they will not be, and those runs then run unattended under the new assistant's preset

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: yes (S2 "`bindConfirmText`", Premises "the arm hash depends on `schedulePresetId(record)`", T33).
- Governing contract:
  - MC-14498 item 2: the bind confirm states that "its scheduled runs must be confirmed again".
  - MC-13233 item 4: an authorized (armed) run needs no further tap. So the arm is the user's consent to a run.
- Observed:
  - The arm hash input is `scheduleArmHashInput(raw, model)` with `model = scheduleRunModel(db, resolved.found)` (`schedules/scheduledRun.ts:145-152`).
  - `scheduleRunModel` identifies where the preset sends (URL, request model, format, usage key, or the global target), not which preset it is (`schedules/scheduleRunTarget.ts:47-67`; `scheduleArmHash.ts:26-47`).
  - Binding moves the run's preset to the assistant's (`scheduleRunTarget.ts:22-35`). It changes the hash only when the new preset sends to a different target.
  - With one connection, or two presets on the same model, the hash is unchanged, the run stays armed, and the next due run goes out with the assistant's preset instructions and persona (`scheduleBoundAssistant`, `scheduledRun.ts:146-147`) with no new confirmation.
  - Meanwhile the confirm said "Scheduled runs of this chat must be confirmed again."
  - Related: `bindPreset(name)` asserts the assistant's preset. The existing picker binds only assistants with `presetId !== null` (`UtilityScreen.svelte:222`), but the plan's per-assistant pickability lists only `assistantAcceptsWork` and `canStartHybrid`. The plan also sets `utilitySelection.presetId` to "the assistant's preset" without handling null.
- Closure condition, either:
  - (a) The bind step makes the statement true: it disarms (or marks for re-confirm) the chat's armed runs, with a test showing that a run whose run target is unchanged is not executed after the bind until it is confirmed again.
  - (b) The schedules line is shown only when the arm input actually changes (old and new `scheduleArmHashInput` compared), and the copy for the other case is settled with the maintainer, because item 2's wording would not hold there.
  - In both cases, bind pickability adds `presetId !== null` (matching `pick`), and T33 covers the same-target case.

### F3. SUBSTANTIVE. The `usedMemory` member can make the settle refuse the whole reply (entry or page guard), so the reply is lost on reload

- Classification: defect. Follow-up class: blocks-merge (data loss). Plan-level: yes (S3 "`fitUsedMemory`" and "`storedAssistantTurn`", Invariant 4, T44).
- Governing contract: MC-14498 item 6, "The reply text wins: the stored used-memory list is trimmed ... so it never shortens the stored reply."
- Observed:
  - `fitUsedMemory` fits only the per-turn budget (`turnBudget(limit) - reminderCardReserve`).
  - `settleAssistantTurn` then runs `entryGuardTripped(next)` and `pagesFit(list)` on the turn including the member (`conversationStore.ts:357-377`). Both depend on bytes through `sealTurnChunks` chunk counts (`conversationStore.ts:167-200`).
  - `saveUnsavedWhole`/`addWhole` does the same (`:300-317`).
  - When the member's bytes tip the chunk count over `ENTRY_MAX_BYTES` or the page limit, the settle returns `entry-full`/`too-many-pages`. `persistSettled` does not store the reply (`utilityConversation.svelte.ts:1811-1819`), so it is gone on reload. Without the member it would have been stored.
  - Each item is about 100 bytes (two UUIDs and a hash) and the recall count goes up to 32 (`memoryModel.ts:74`), so the member can reach several KB.
- Closure condition: on a guard refusal, the settle and the save-whole retry without the member (or the fit accounts for the guards). Invariant 4 extends to "a reply that stores without the member also stores with it". A test at the guard edge shows the reply stored and the member omitted.

### F4. SUBSTANTIVE. Turning a workspace memory switch off can be refused by the config size cap

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: yes (S1 `setWorkspaceMemorySwitch`, T10).
- Observed:
  - The plan writes `{ ...extras, v: 1, personalIn, chatsOut }` with both booleans present, through `commitConfig`.
  - `commitConfig` refuses when `after > before && after > CONFIG_LIMITS.configBytes` (64 KiB; `workspaceConfig.ts:69, 365-376`).
  - `false` is one byte longer than `true`, so turning chats-out off on a config that is at the cap, or over it (a restore, a later build), is refused `config-too-large`.
  - The user then cannot withdraw "let this project's chats be recalled elsewhere" (MC-14493, MC-14498 item 4). The memory writer already states the matching rule for the legacy answer: "withdrawing consent must never fail on a cap" (`memoryStore.ts:20-21`).
- Closure condition: an off write never grows the config (remove the field, absent meaning off, or exempt the off direction from the growth check). T10 adds a case where the config is over the cap and chats-out turns off with `ok: true`.

### F5. SUBSTANTIVE. Missing reproducers; mutant M4 survives its listed test

- Classification: verification-gap. Follow-up class: fix-in-this-PR. Plan-level: yes ("Required tests", "Mutants to kill").
- M4 ("`turnIsStillSource` ignores chats-out") is to be killed by T5, which deletes W between recall and request. The plan's source rule checks "an existing workspace with `chatsOut` on". A mutant that drops only the `chatsOut` clause still drops the items through the existence check, so T5 passes and M4 survives. A2 also names "the switch turned off between recall and request", but no test does that.
- Brief item 1 failure states with no named test:
  - the casual switch turned off between recall and request (`audienceUsable` for the casual owner);
  - a source chat bound later between a casual recall and the request (its items must drop at revalidate);
  - MC-14497 place rules for the casual owner: an unbound W chat never recalls an unbound W2 chat, nor an unbound personal chat without personal-in, and personal-in adds them. T20 and the mutants M2 and M5 exercise only the assistant owner, so a mutant that applies the place rule only to assistant owners survives.
- T27 should assert that moved entries leave `casualSuppressed` (no duplicate left behind). The brief names "lost or duplicated".
- Closure condition: tests for each item above. Each fails against its mutant: M4; a casual-only `audienceUsable` bypass; a revalidate that skips the owner match; a place rule gated on owner kind; a move that copies without removing.

### F6. EDITORIAL. The rationale for the suppression count cap at bind is wrong

`MAX_SUPPRESSIONS` is checked per member (`suppressSource` counts only `suppressed`, `memoryStore.ts:200-206`), and the plan makes it per member for `casualSuppressed` too. A move can therefore push `suppressed` past 1000 even though "the total number of entries does not grow". MC-13265 lets Gate 1 tune caps, so this is not blocking. The plan should either check `held + moved <= MAX` and refuse with `limit`, or state that `suppressed` may exceed the cap after a bind and that later suppress writes then refuse.

### F7. EDITORIAL. The S1 test list omits `src/lib/Utility/tests/memoryActions.test.ts`

It calls `revalidate({ assistantId, conversationId }, ...)` (`memoryActions.test.ts:477-484`), and S1 changes that signature. `pnpm check` would catch this. The test file belongs in S1's write list.

### F8. EDITORIAL. Origin of `gone` rows is unspecified

Some `gone` rows name a chat that still exists but has left the audience, such as a workspace chat after chats-out is turned off. The S3 footer could keep showing that chat's title in personal replies, and the title is the first line of that chat's first user message (`titleOf`). The plan should state that a `gone` row shows only `usedGone` with no title (or say why a title is acceptable).

### F9. EDITORIAL. The `placeOf` sentinel can collide with a workspace id

`placeOf` returns the string `'unreadable'` in the same domain as workspace ids. A tagged result (`{ kind: 'none' | 'workspace' | 'unreadable' }`) removes the collision and matches the reader style of `readAssistantBinding`.

### F10. EDITORIAL. Copy precision, for the ui-copy review

- `memoryChatsOutHelp` ("Chats outside workspaces can recall this workspace's chats") and `casualHelp` ("Chats without an assistant can recall each other") omit the qualifiers: chats of the same assistant, and same workspace only for unassigned workspace chats (MC-14497).
- In `bindMemoryOn`, "its memory" has an unclear referent; "\"${name}\"'s memory" would be clearer.

## Maintainer questions

- Q1 (alternative closure for F1; policy-conflict between MC-12701 Ask B1 and MC-14492/MC-14493): nothing writes the file-context mark today. Two options:
  - (A) Write it on every assistant reply of a workspace run. Workspace recall then uses users' messages (and older unmarked chats only with the "older chats" answer).
  - (B) Let workspace assistant replies, which can quote file contents read by tools, be recalled in other chats of the same workspace (and, with chats-out, in personal chats).
  - MC-14493's question disclosed "project details from files"; it did not disclose that file text itself, quoted in replies, is unmarked and recallable.
- Q2 (only if F2 closure (b) is chosen): the wording of the bind confirm when the chat's scheduled runs stay armed.

## Non-blocking improvements (advisory)

- Resolve used-memory rows (tokenizing live source texts) only while a footer's list is open. The count comes from the stored member. This avoids re-tokenizing every footer on each `DBState` change, which matters at Note 9 scale.
- `usedMemory` bytes count toward `conversationBytes`, the per-conversation limit and the saved total: about 100 B per item, up to 32 items per reply. Name this in the PR body so "conversation full" arriving sooner is not a surprise.
- Invariant 8 ("both or neither written") is an in-memory claim. Cite the save-pass property that both `utilityMemory` and the conversation unit land in one commit (`store2/commit.ts`: one commit-key write per commit), or state the crash-window consequence.
- `.bin` export: `configuredWorkspaceLabels` (`backuplocal.ts:1090-1103`) will now list a workspace whose config holds only memory switches under the "skills, MCP servers, deny rules or preset" line. The workspace is already named, so nothing is unnamed. The line's wording could include memory settings.

## Simpler path (MC-777, advisory)

- F1: the smallest mechanism that removes the failure class is a write in the settle path, `fileCtx: 'ctx'` on every assistant turn of a run with a workspace (plus the save-whole meta). The existing classifier and its tests then do the rest. The cost is that workspace recall carries user messages only. The complexity here comes from the missing producer that M1 left owed, not from the subsystem's structure.
- Elsewhere: none found. The single audience rule shared by recall, revalidate and display is already the simpler structure.

## Rebuttals from the previous round

None (round 1).

## Evidence

Reading and grep only; no tests executed (Gate 1).

| What | Source or command | Result |
|---|---|---|
| Base and state | `git log -1 --oneline`; `git status --short` in the worktree | 61a0982e7; only the plan inputs untracked |
| No `fileCtx` producer | Grep `FILE_CONTEXT_KEY\|fileCtx` over `src` | 26 matches, all in `conversationModel.ts:216-227` (reader) or tests. Zero production writers. COMPLETE for this pattern; a computed key would show as `FILE_CONTEXT_KEY`, which has no other match. |
| Workspace exclusion today | `memoryEligibility.ts:33-37`; `utilityConversation.svelte.ts:1258-1267, 2169` | confirmed |
| M1-W prerequisite | `Agents/stages/hybrid-v2/M1-RESIZE.md:245` | quoted in F1 |
| MC-12701 / MC-12780 / MC-12897 / MC-13231 / MC-13232 / MC-13234 / MC-13265 | `Agents/Maintainer-Context.md:53556, 53674, 53915, 54932, 54948, 54983, 55117` | read |
| Legacy consent copy | `src/lang/en.ts:6579-6587` | "older chats ... attached files" |
| Arm hash inputs | `schedules/scheduledRun.ts:143-153`; `scheduleRunTarget.ts:22-67`; `scheduleArmHash.ts:26-47` | hash = definition + run-target identity |
| Picker preset rule | `src/lib/Utility/UtilityScreen.svelte:210-230` | assistant pick requires `presetId !== null` |
| Settle guards | `conversationStore.ts:167-200, 300-317, 357-377`; `utilityConversation.svelte.ts:1788-1820` | guards run on the stored turn; refusal leaves the reply unstored |
| Config cap | `workspaceConfig.ts:69, 365-380` | grow-only check at 64 KiB |
| Suppression cap | `memoryStore.ts:188-217`; `memoryModel.ts:70` | per-member count |
| Container reader and older-build key survival | `memoryModel.ts:197-221`; `memoryStore.ts:10-27` | unknown keys kept; inert only for `notes`/`suppressed`. Plan claim CONFIRMED |
| Config reader | `workspacePolicy.ts:40-60` | ignores unknown keys. Plan claim CONFIRMED |
| Turn key survival | `conversationStore.ts:237-279`; `conversationModel.ts:356-407`; `reminderCards.ts:99-102` | unknown keys kept; reserve as stated. CONFIRMED |
| Export travel | `backuplocal.ts:362, 400, 427`; `rtb/settingsFields.ts:100-112, 205-247`; `importTree.ts:305-311` | `.bin` deletes all three; settings-only `.rtb` is an allow-list that excludes `utilityWorkspaces`, `utilityConversations` and `utilityMemory`; full `.rtb` and legacy import copy workspaces whole. CONFIRMED |
| Open-state binding and read-aloud | `utilityConversation.svelte.ts:410-451, 1588-1634, 2685-2690`; `UtilityScreen.svelte:178-183` | the reading watcher includes `assistantId`; a null assistant at send means unbound. CONFIRMED |
| Live runs include scheduled runs | `utilityRuns.svelte.ts:91-153`; `scheduledRun.ts:386` | `utilityRunLive` covers them |
| Test files named by the plan exist | `Test-Path` over 23 paths | all present |

Interpretations (not executed): F2's unattended run under an unchanged hash, F3's guard edge and F4's one-byte growth are traced from source. Each closure asks for a test that demonstrates the case.

## Artifacts

- `C:/Users/yor42/AppData/Local/Temp/hybridmem/GATE1-r1.md` (this file). No other files written; no repository writes.
