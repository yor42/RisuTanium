[REJECT]

# Gate 1 round 1, slash S3b (#1402), opus-reviewer, 2026-12-06

## Summary
- Plan reviewed: `%TEMP%\risu-b715\slash-s3b\plan-s3b.md` (designer addendum, read in full, with the OQ1=(a) and OQ2=(a) answers). It is a delta on PLAN.md v4 (S3b section, I1-I15, T3b, M3b), A1/A3/A6, the S3a exports, the A4 survey and MC-8370..8373.
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s3b`, HEAD fb8baaebc585a5f9c9c01623cac3bc4f5dc016ec. `git status --short` shows only `?? Agents/mc/slash-s3b.md`. No repository file was modified.
- 3 SUBSTANTIVE findings, all about where the line-end switch and follow-up targets sit once `line.subject` can move:
  - F1: B7 switches the screen at the end of each trigger line. A later effect line in the same trigger run then meets the off-screen auto-deny. That contradicts R31 and the kept T3b.17, and it silently weakens the M3b.23/M3b.24 kills.
  - F2: a follow-up posts to the line's final subject, not to the chat that was the subject when it was asked for. So `/reroll | /new` and `/chat b | /reroll | /chat c` reroll the wrong chat.
  - F3: `openLines` is counted per RunShared. A send that a line starts (`/multisend`) runs its triggers with a fresh RunShared, so their `/new` switches the screen mid-line. That breaks I8 and the reason for MC-8373.
- 11 EDITORIAL findings. They include an equivalent mutant (M3b.29), wrong P5 citations, an incomplete exportChat test ripple, and unspecified handling of id-less chats.
- The A4 fixes (D, R1-R5) are sound in shape. The premises P1-P4, P6-P10, P12-P14 and P16-P19 match the source.

## Findings

### F1 SUBSTANTIVE: a trigger run's line-end switch makes its later effects auto-deny (R31, T3b.17, M3b.23/24)
- Evidence:
  - Each trigger `command`/`v2Command` effect is its own `processMultiCommand` call, so each effect is its own line: `triggers.ts:1550-1556` and `2058-2064`.
  - B7 runs `applyLineSwitch` at the successful end of every line with `shared.openLines === 1` (plan B7).
  - The ask's check 4 is `!isChatOnScreen(shared.origin)` and comes after the memo check 3 (PLAN.md:107-111). `isChatOnScreen` reduces to `isShownChat(origin)` once installed (`chatOnScreen.svelte.ts` `isChatOnScreen`, `chatOrigin.ts:1174-1177`).
- Failure scenario: a top-level trigger run (for example an output trigger, with the origin on screen) has effect 1 = `/new` and effect 2 = `/new`.
  1. Effect 1 asks and gets a yes. Its line ends and B7 calls `openChatOf` on the new chat, so the origin is no longer shown.
  2. Effect 2's `/new` is `askEach`, so it skips check 3. Check 4 finds the origin off screen: auto-deny with a toast, no prompt, no chat.
- Consequences:
  - This contradicts R31 ("a repeated /new in the same run asks again") and the kept T3b.17 row ("two prompts, two chats"), which cannot pass as written.
  - It removes the observable that kills the A1 mutants:
    - M3b.23 (check 3 consulted for `askEach`): the second `/new` hits the memo and gets no prompt. The correct code auto-denies and also shows no prompt. Both give one prompt; only the chat count differs.
    - M3b.24 (whole-line memo key) across effects A and B of T3b.17a: B's `/persona x` is a memo hit in the correct code and an auto-deny in the mutant. Both show one persona prompt.
  - A trigger `/reroll` posted to the origin by an earlier effect is also dropped as off screen once a later effect switches. The drain needs the target selected (`commandFollowUps.ts` `drainFollowUp`).
- Also EDITORIAL in the same row: T3b.17a's text ("effect A `/persona x | /new`, effect B `/persona x | /echo b` ... two `/new` prompts") has only one `/new`. A1 says the pair appears twice.
- Smallest correction: a decision is needed (R14 "line end" against R31 "asks again" for a multi-effect trigger run). The session asks the maintainer:
  - (a) Recommended: for a trigger run, record the switch on `shared` (`switchTo`, last one wins, set only by a line with no other line open; see F3) and apply it in the creator's `finally` (the `runTrigger` wrapper) before `finishRun`. This keeps R31 and the on-screen rule, and is one field.
  - (b) Keep the per-line switch, amend R31 for sibling effects, and pin the auto-deny with its own row.
- Either way, re-specify T3b.17/T3b.17a, and re-derive M3b.23/M3b.24 so that each one changes a prompt count. For example, use a one-line `/new | /new` for M3b.23 under (b).
- Follow-up class: fix-in-this-PR (plan level).

### F2 SUBSTANTIVE: follow-ups post to the line's final subject, not the subject that asked for them (MC-126)
- Evidence:
  - `PendingFollowUp` carries only `{action, source, segment}` (`commandShortcuts.ts:24-29`).
  - `postFollowUpCommand` checks busy against `chatKeyOf(ctx.line.subject)` at that segment (`:189`).
  - `postLineFollowUps` posts every one to `line.subject.origin` at line end (`:285-289`).
  - In S3a that was harmless because `subject` was never reassigned (`command.ts:138-143` comment). B8 now reassigns it, and B5 adds `line.subject`'s key to `shared.posted` the same way.
- Failure scenarios:
  - Typed `/reroll | /new`: the reroll asked for the origin is posted for the new chat. After the B6 switch, `regenerateNewest` runs on the new chat (in a group, on a member greeting).
  - Typed or trigger `/chat b | /reroll | /chat c`: chat c's newest reply is rerolled. The busy check had looked at b.
  - That is a generation and write landing in the wrong chat.
- Smallest correction:
  - Add `target: {chaId, chatId}` to `PendingFollowUp`, captured in `postFollowUpCommand` from the subject at that segment.
  - `postLineFollowUps` and the `shared.posted` additions use `followUp.target`.
  - Add a Gn row: `/reroll | /new` posts for the origin, and after the switch it is dropped with the off-screen notice. Record that drop as a known limitation, or decide otherwise. `/continue | /chat b | /chat c` posts for the origin. Add a mutant: the target is read at line end.
- Follow-up class: fix-in-this-PR (plan level).

### F3 SUBSTANTIVE: `openLines` per RunShared misses lines nested through a send the line starts (I8, MC-8373)
- Evidence:
  - Typed `/multisend` awaits `sendChat(-1, {origin, originHint, signal})` for each segment while the composer line is still open (`command.ts:412-436`, `ownsWindow` true for the composer).
  - `sendChat` runs the start, output and request triggers with no `shared` (`index.svelte.ts:721,890,2019,3408,3592`, `request.ts:353,372`). So the B2 wrapper creates a fresh RunShared, and a trigger effect line inside it sees `openLines === 1`.
- Failure scenario: a typed `/multisend hi | /persona x` on the shown origin. The send's output trigger runs `/new`. It asks (its own RunShared's origin is the shown origin) and gets a yes. B7 then switches the screen while the composer line is still running.
  - That breaks I8 ("the shown chat never moves mid-line") and the reason behind MC-8373, even though the nesting does not go through `/trigger`.
  - The same applies to a trigger line that runs `/multisend`.
  - No write lands in the wrong chat (writes go by origin), but the accepted invariant is not kept by the mechanism the plan proposes for it.
- Smallest correction:
  - Count open lines page-wide: a module-level counter in `runShared.ts`, incremented and decremented in `processMultiCommand`. A line, or under F1(a) a run, switches only when no other line is open. Otherwise it shows the skip notice.
  - Add a Gn row: typed `/multisend hi` whose output trigger runs `/new` gives no switch and the notice names the chat. Add a mutant: the per-RunShared count.
  - State in the plan that a background chat's trigger line while another line is open also skips, which is rare and announced.
- Follow-up class: fix-in-this-PR (plan level).

### E1 EDITORIAL: M3b.29 is an equivalent mutant
- Mechanism:
  - `finishRun` calls `notifyChatReleased`. Its only listener queues `queueMicrotask(drainFollowUp)` (`commandFollowUps.ts:61-63`; the only listener per `git grep onChatReleased`).
  - `applyLineSwitch`, which calls `openChatOf` and then `changeChatTo`, is synchronous (`chatOpen.ts:48-58`, `globalApi.svelte.ts:3763-3800`).
  - So in the same synchronous `finally`, "finishRun before the switch" and "switch before finishRun" both drain after the switch.
- Executed: `scratch/microtask-order.mjs` prints `drain(chatB) sees selected=chatB` for both orders. The two labels in that script are swapped, but the outputs are identical.
- Also, B6's rationale "then finishRun, the drain microtasks then find the new chat selected" holds regardless of order.
- Correction: drop M3b.29, or redefine it as "the switch applied after an `await`, or in a later task than `finishRun`".

### E2 EDITORIAL: P5 citations
- `triggers.ts:1243,1247,1255` are returns inside the nested `getLocalVar`, not `runTrigger`'s body. The body's early return is `1232`.
- The wrapper conclusion is unaffected.
- `commandContext` takes `lowLevelAccess`, not the trigger (`triggers.ts:1205`). B2's `commandContext(trigger)` is a signature change, so name it.

### E3 EDITORIAL: the exportChat test ripple is incomplete
- `characters.exportChatModuleWait.svelte.test.ts:185-189` and `characters.exportChatTargetModules.svelte.test.ts:216` call `exportChat(page)` and are not listed.
- `ThisChatSheet.locale.svelte.test.ts:37` mocks `exportChat(page)`.
- R-s's "10 files" is undercounted.
- The T8 `chatSlot`/`currentPage` rows (`exportChatModuleWait...:310-321`) stay valid under the `includes` guard plus the kept `getCurrentChat()` check. Say so in the plan so the coder does not weaken them.

### E4 EDITORIAL: id-less chats are not handled
- `Chat.id` is optional, and ids are filled when work begins (`sendAdmission.ts` header, `chatOrigin.ts:54-63`).
- `/chat` to an id-less chat makes `originOf` return null. B8 needs a rule: fill the id, as `beginWork` does, or fail.
- R4's "return if null" makes the dev autopilot do nothing on an id-less shown chat, where `sendChat` without an origin would have filled the id.

### E5 EDITORIAL: hardening the ask boundary
- With `ask: (...) => boolean | Promise<boolean>`, an un-awaited `!ctx.ask(...)` is always false for a Promise, so the command acts without a yes. TypeScript does not flag a union in a condition.
  - Add a mutant: "ask result not awaited".
  - Make T3b.11 carry a No row for each asking entry (`/persona`, `/preset`, `/model`, `/chat`, `/new`, `/reroll`, `/continue`, rebuild): no state change, no follow-up.
- Require no `await` between check 4 and `alertConfirm`. `memoryCommand`'s `await import('./chatOnScreen.svelte')` pattern would open a gap.
- `askPrompt` queues behind another open prompt (`alertPrompts.ts` `askPrompt`, "waits its turn"), so check 4 can be stale when the prompt finally shows. Either re-check `isChatOnScreen(shared.origin)` when the prompt is shown, or record this as a known limitation.

### E6 EDITORIAL: the M3b.39 kill needs an owner-derived assertion
- With the chat object held, a mutant that reads the owner after the dialogs still exports the clicked chat's messages.
- T3b.27 must also assert an owner-derived field after the character switch: the file name `${char.name}_...` or the folder lookup at `characters.ts:497`.

### E7 EDITORIAL: a Stop or failure of the outer run does not withdraw nested follow-ups already posted
- A nested `/trigger` line, or a send's trigger, posts into the slot at its own line end.
- B6 runs `finishRun` even when aborted, so a reroll can start after the user pressed Stop on the typed line.
- The literal I7 is line-scoped and still holds, but I6a scopes posted follow-ups to the outermost entry. Either withdraw the run's own posted slots in `finishRun` when its signal is aborted (a small `commandFollowUps.ts` amendment), or record this as a known limitation.

### E8 EDITORIAL: two unspecified points in B6/B7
- B6 introduces `CommandContext.deferSwitch`, which B2's list of `CommandContext` additions omits.
- The R21 notice is specified for the composer only. Say whether a failed trigger line with `switchTo` set also shows it.
- Specify `/new`'s behaviour when the subject no longer resolves after the ask: a silent false.

### E9 EDITORIAL: I16's "an unquoted multi-word name resolves as before" is overstated
- `rawArg` keeps repeated spaces, which the base parser collapsed (`command.ts:546,567`). So `/persona My  P` now misses an exact match.
- Collapse runs of spaces in the unquoted case, or add that case to T3b.18g.

### E10 EDITORIAL: the `/chat` provider offers cold chats that will then fail
- `/chat` to a cold chat fails with `slashFailColdChat` (MC-8372), yet the provider lists those chats.
- Consider leaving `isArchivedChat` chats out of the list, or dimming them.

### E11 EDITORIAL: T3b.17a row text
- The row has only one `/new` (see F1).

## Checks on premises and A4 fixes (source, fb8baaebc)
- CONFIRMED:
  - P2: `commandShortcuts.ts:267`, `:159`, `command.ts:236`.
  - P3: `command.ts:201-203`.
  - P4: `triggers.ts:1205-1220`, `1550-1557`, `1563-1586`, `1984-2007`, `2058-2065`, `command.ts:469-491`. The only non-test `processMultiCommand` callers are composer 382 and triggers 1554/2062.
  - P6: `characters.ts:86-110`.
  - P7: `chatOpen.ts:48-72`.
  - P8: `chatOnScreen.svelte.ts` `isChatOnScreen`; installed in `App.svelte:61`.
  - P9: `composerActions.svelte.ts:432-446`, `563`; `generationOwnership.svelte.ts:44-48`.
  - P10: `commandFollowUps.ts:61-63`, `94-114`.
  - P11: `alert.ts:387-392`.
  - P12: `commandShortcuts.ts:189`. Only outermost sends take units (`activeUnits.ts` header), so a button-click manual trigger holds no unit and its creator drain runs at once. No slot gets stuck.
  - P13: `askPrompt` settles with `cancelAnswer ?? ''` on abort.
  - P14: `command.ts:546-567`, `550`, `199`.
  - P16: `commandRegistry.ts:147`, `commandShortcuts.ts:159`.
  - P17: `commandRegistry.ts:43`.
  - P19: `chatOrigin.ts:1174-1177`.
- P5: partly wrong (E2).
- P15 and P20: spot-checked only (the release sites `index.svelte.ts:533,756,936`, `generationOwnership.svelte.ts:46` by grep).
- R1 (`SideChatList.svelte:413-447`): capturing the each item synchronously before `await alertChatOptions()` is correct, because the read happens before the await whatever Svelte's unkeyed-each item semantics are. R-r's sibling at `:298-308` uses `indexOf(chat)` after the await; that is safe for `/new` (the folder list is filtered by `folderId`).
- R2 (`characters.ts:401-470`): the shape is sound. The `includes` guard keeps the T8 rows meaningful (E3).
- R3 (`lorebook.svelte.ts:1146-1173`), R4 (`devToolActions.ts:109-127`; `sendChat(chatProcessIndex, arg)` at `index.svelte.ts:414` takes `origin`/`originHint`) and R5 (`group.ts:11-55`): the shapes are sound. E4 covers R4's id-less case.
- B6's flushSync context: `changeChatTo` runs `flushSync()` (`globalApi.svelte.ts:3800`). The composer `finally` and the trigger line ends run in async tails, not inside effects. Reasoning, not executed.

## Test purpose
- The base-failure claims for T3b.18-T3b.22, T3b.25-T3b.30 are consistent with the source:
  - unknown `/chat` and `/new` on base mean the line is sent (`composerActions.svelte.ts:432` falls through);
  - quoted names fail no-match;
  - `"x=y"` gives `arg === ''`;
  - no argument provider exists (`commandRegistry.ts:10`, `slashSuggest.ts:171-173`).
- T3b.17/T3b.17a: unsatisfiable as specified (F1).
- M3b.29: equivalent (E1).
- M3b.39: needs E6.
- Missing mutants: F2 target, F3 page-wide count, E5 un-awaited ask.

## Simpler path (advisory, MC-777)
- One switch point would remove both the F1 and F3 failure classes. The creator of RunShared (the composer for a typed line, the `runTrigger` wrapper for a trigger run) applies `shared.switchTo` in its `finally`, before `finishRun`, and only when a page-wide open-line counter shows no other line open. Otherwise the skip notice (MC-8373).
- This also drops the `deferSwitch` flag and B7's per-line branch. The switch rule then lives in one function with one test seam.
- The F2 fix (target on `PendingFollowUp`) is independent and small.
- Neither change needs a bounded rewrite of the subsystem.

## Rebuttals from a previous round
None (round 1).

## Evidence and artifacts
- Commands, all in `C:\Projects\RisuAI\.claude\worktrees\slash-s3b`:
  - `git rev-parse HEAD` gives fb8baaebc585a5f9c9c01623cac3bc4f5dc016ec.
  - `git status --short` shows only `?? Agents/mc/slash-s3b.md`.
  - `git grep -n "onChatReleased\|notifyChatReleased" -- src ':!*.test.ts'` finds 1 listener and 4 notify sites.
  - `git grep -n "exportChat(" -- "*.test.ts"` gives 21 lines, including the two module-wait files that are not listed.
  - Grep `processMultiCommand\(` over non-test `src` gives 3 call sites.
- Source reads: `command.ts`, `commandShortcuts.ts`, `commandRegistry.ts`, `commandFollowUps.ts`, `composerActions.svelte.ts:330-565`, `triggers.ts:1090-1270,1370-1400,1540-1595,1980-2070`, `chatOpen.ts`, `chatOnScreen.svelte.ts`, `chatOrigin.ts:40-80,1166-1177`, `sendAdmission.ts`, `generationOwnership.svelte.ts:25-150`, `activeUnits.ts` header, `characters.ts:80-112,395-500`, `lorebook.svelte.ts:1146-1173`, `devToolActions.ts:95-128`, `group.ts`, `SideChatList.svelte:290-480`, `ShellSidebar.svelte:360-480`, `slashSuggest.ts:150-268`, `SlashSuggest.svelte:1-100`, `messageActions.svelte.ts:165-204`, `alert.ts:382-392`, `alertPrompts.ts` `askPrompt`, `globalApi.svelte.ts:3763-3800`, `RULINGS.md` R14/R17/R21/R23/R31.
- Executed: `node %TEMP%\risu-b715\slash-s3b\scratch\microtask-order.mjs` (E1). Everything else above is reasoning from source; no vitest run, no mutants run, no `pnpm check` (Gate 1, plan only).
- Scratch artifacts (outside the repository):
  - `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s3b\scratch\microtask-order.mjs`
  - this report.
