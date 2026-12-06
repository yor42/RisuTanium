[EDITORIAL]

# Gate 1 round 2, slash S3b (#1402), opus-reviewer (fresh), 2026-12-06

## Summary
- Plan reviewed: `%TEMP%\risu-b715\slash-s3b\plan-s3b-v2.md`, read in full. It is a delta on PLAN.md v4 (S3b section, I1-I15, T3b, M3b), amendments A1, A3 and A6, the S3a exports, the A4 survey, and MC-8370..MC-8375.
- Round 1: `gate1-r1.md` gave F1-F3 SUBSTANTIVE and E1-E11 EDITORIAL.
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s3b`.
  - HEAD is fb8baaebc585a5f9c9c01623cac3bc4f5dc016ec.
  - `git status --short` shows only `?? Agents/mc/slash-s3b.md`.
  - I wrote nothing to the repository.
- F1, F2 and F3 are addressed. I traced the revised mechanism against source:
  - **Single switch point.** The switch happens once, in the `settleRun` of whoever created the RunShared.
  - **Page-wide count.** The open-line count is page-wide.
  - **Follow-up target.** Each follow-up keeps the target it had at its own segment.
  - **Effect lines.** Every effect line of a trigger run now sees the origin on screen, so the T3b.17 and T3b.17a rows can be satisfied.
  - **Mutants.** The re-derived M3b.23 and M3b.24 each change a prompt count. M3b.29 is no longer an equivalent mutant.
- I found no new SUBSTANTIVE defect. There are 8 EDITORIAL findings:
  - one mutant row with a wrong description (N1);
  - one mutant whose kill depends on an unspecified fixture (N2);
  - a leftover case under E7 (N3);
  - three behaviours missing from the known-limitations list, one of which (N4b) departs from the literal wording of I6 (N4);
  - `/chat` pointed at the line's own chat (N5);
  - a wrong base column (N6);
  - an ordering detail in `settleRun` (N7);
  - two under-specified steps in the D section (N8).
- No contradiction between the plan and MC-8370..MC-8375.

## Disposition check (round 1 findings)

| id | plan disposition | check against source | result |
|---|---|---|---|
| F1 | ADDRESSED | **Switch point.** `settleRun` is the only switch point. Each `command`/`v2Command` effect is its own `processMultiCommand` call (`triggers.ts:1550-1556`, `2058-2064`), so effect lines record `shared.switchTo` (when count is 1) and none of them switches. The `runTrigger` wrapper applies the switch once in its `finally`. Effect 2 therefore sees the origin shown, and check 4 does not auto-deny.<br>**Rows and mutants.** T3b.17 and T3b.17a can be satisfied. M3b.23 changes the prompt count in T3b.9 (a `/new` after a No) and in T3b.16 (off screen). M3b.24 changes the prompt count in T3b.17a: 4 against 3, and 1 against 2 for `/persona x \| /persona y`. M3b.45 and M3b.46 are killed by T3b.17. M3b.47 is killed by T3b.31(b): `/foo` returns false at `command.ts:499`.<br>**Command contexts.** Display and request modes never run `command` effects (`triggers.ts:1479-1484`, `992-1034`). `commandContext` returns null without an origin (`triggers.ts:1205-1208`). So creating the wrapper's RunShared only when an origin is present leaves no per-line fallback. | ACCEPTED. The M3b.20 row text is wrong; see N1. |
| F2 | ADDRESSED (MC-8375) | **Target capture.** `postFollowUpCommand` computes the target from `ctx.line.subject` at its segment. `runCommand` reads `line.subject` again at each command (`command.ts:188`), so a target captured at the segment is the subject chat at that command.<br>**Slot identity.** `postFollowUp` stores the passed object (`commandFollowUps.ts:81`). So the identity test in `withdrawFollowUp` holds.<br>**Kill.** In typed `/reroll \| /new`, the slot belongs to the origin, and after the switch `drainFollowUp` drops it with the not-selected notice (`commandFollowUps.ts:105-109`). This matches MC-8375. M3b.48 is killed by T3b.32: the mutant posts for the new chat, which is selected after the switch, so `regenerateNewest` runs. | ACCEPTED |
| F3 | ADDRESSED | **Count.** Only `processMultiCommand` calls enter and leave, which keeps the count balanced. The non-test callers are the composer (`composerActions.svelte.ts:382`) and `triggers.ts:1554` and `2062`.<br>**Nested send.** A send started by typed `/multisend` (`command.ts:434`) runs its triggers without `shared` (`index.svelte.ts:721,890,2019,3408,3592`). Their effect line sees count 2 and gives the notice, and their wrapper's `settleRun` re-checks the count is 0.<br>**Kill.** M3b.49 is killed by T3b.33. | ACCEPTED. The typed-line side of the page-wide rule is not listed as a limitation; see N4a. |
| E1 | M3b.29 redefined | **Plan claim.** B6 puts `window.close()` and `settleRun` in one synchronous stretch. The release listener only queues a microtask (`commandFollowUps.ts:61-63`).<br>**Why the mutant is killed.** A switch placed after an `await` comes after the queued drain(b). That drain then finds b not selected (`:105-109`) and drops it, so T3b.22's `sendContinue` is not called. | ACCEPTED |
| E2 | citation fixed | **Early return.** The body's early return is at `triggers.ts:1232`.<br>**Signature.** `commandContext(lowLevelAccess)` is at `:1205`, and its callers hold `trigger` (`:1552`, `:2060`). | ACCEPTED |
| E3 | ripple 13 files | **Count.** `git grep -n "exportChat(" -- "*.test.ts"` gives 20 lines in 11 files. The three `toHaveBeenCalledWith` assertions add 2 files: `ShellSidebar.cancelOnSwitch.svelte.test.ts:544` and `ChatList.iconNames.svelte.test.ts:106`. That is 13 files, 23 lines; the plan says 22, which does not matter.<br>**T8 rows.** They stay valid; traced under N8. | ACCEPTED |
| E4 | ADDRESSED | **`/chat`.** It fills the id (`chatIds.ts:60-65`) and marks the owner.<br>**R4.** It fills before `originOf`. The fill detail is under N8. | ACCEPTED |
| E5 | ADDRESSED | **No await before the prompt.** `alertConfirm` is synchronous up to `askPrompt` (`alert.ts:443-449`), so "no await between check 4 and the confirm" can be done.<br>**Await rule.** M3b.50 is killed by the T3b.11 No rows: only the prompt path returns a Promise.<br>**Answer-time re-check.** M3b.51 is killed by T3b.34.<br>**Residual.** A queued prompt can still be shown while its origin is off screen (`alertPrompts.ts:111-119`, `225`). The plan records this only as risk R-x; see N4b. | ACCEPTED, with N4b |
| E6 | ADDRESSED | **Assertions.** T3b.27 checks the file name and the folders, which are derived from the owner (`characters.ts:497`, `506`).<br>**Kill.** M3b.39 is killed: the character switch changes `get(selectedCharID)` but not `characters[selectedID]`. | ACCEPTED |
| E7 | ADDRESSED | **Covered.** An aborted run withdraws the follow-ups it posted itself.<br>**Not covered.** The send-trigger half of round 1's E7 is not covered; see N3. | PARTIAL (EDITORIAL, N3) |
| E8 | ADDRESSED | **`deferSwitch`.** It is gone.<br>**R21 notice.** B1a gives it for trigger lines too (T3b.31(a), M3b.56).<br>**`/new` unresolvable.** It is a silent false. | ACCEPTED |
| E9 | ADDRESSED | **Collapse.** The unquoted case collapses runs of spaces.<br>**Kill.** M3b.53 is killed by `/persona My  P` (G before and after: the base parser drops empty tokens, `command.ts:546`). | ACCEPTED |
| E10 | ADDRESSED | **List.** Cold chats are left out of the `/chat` list (`chatListModel.ts:98-101`).<br>**Kill.** M3b.54. | ACCEPTED |
| E11 | ADDRESSED | **Row text.** T3b.17a now has two `/new`. | ACCEPTED |

## Findings

### N1 EDITORIAL: M3b.20's kill description and the F1 disposition claim a chat-count change that does not happen
- **What the plan says.** M3b.20 is "an `askEach` yes is both stored and consulted". The plan says it gives "T3b.17: one `/new` prompt and one chat instead of two". The F1 row of the dispositions table says "M3b.20 also changes the chat count".
- **What the mutant actually does.** Under the mutant, effect 2's `/new` hits the memo (check 3), returns true and creates a chat. So the mutant gives one prompt and two chats.
- **Effect.** The mutant is still killed through the prompt count. Only the observable is named wrongly.
- **Correction.** Write "one `/new` prompt instead of two (two chats either way)", and fix the F1 disposition text.
- **Follow-up class:** known-limitation (plan wording; fix when the brief is written).

### N2 EDITORIAL: M3b.33 survives T3b.18g unless the fixture makes the first token resolve wrongly
- **The mutant.** M3b.33 is "name = first `cutSlashArgs` token", and the plan names T3b.18g as its kill.
- **Why that kill is not guaranteed.** In `/persona My P`, the token "My" is a unique prefix of "My P", so `matchName` (`commandShortcuts.ts:96-113`, prefix tier) still returns the right persona. The fixture is only described as "lists with spaced, piped, `=` names".
- **Correction.** Pin a fixture that makes the first token resolve wrongly. Two options:
  - personas "My P" and "My Q": "My" is then ambiguous and fails;
  - a persona named "My": exact beats prefix, so the wrong persona is picked.
- **Follow-up class:** fix-in-this-PR (test fixture). EDITORIAL, because the plan's intent is clear.

### N3 EDITORIAL: E7 is only half covered; a send-trigger follow-up can still start after Stop
- **Round 1's case.** Round 1 E7 named two sources of follow-ups posted before a Stop: a nested `/trigger` line, and "a send's trigger". The plan withdraws only the slots in the creator's own `shared.posted`.
- **Scenario.**
  1. Typed `/multisend hi | /echo x` runs.
  2. The send's output trigger runs `/reroll`, the user answers yes, and that run ends normally with its own RunShared. Its `settleRun` releases the slot.
  3. `drainFollowUp` keeps the slot, because the composer window is still open (`sendAdmission.ts:50-58`, `commandFollowUps.ts:101-103`).
  4. The user presses Stop before the typed line ends.
  5. The composer's `settleRun('aborted')` does not withdraw this slot, because it is not in the composer's `shared`.
  6. `window.close()` notifies the origin, and the reroll starts after Stop.
- **Severity.** It is not a wrong-chat write: the trigger had a yes.
- **Correction (either):**
  - list it as a known limitation and change the E7 disposition to "ADDRESSED for the run's own posts";
  - or, in the wrapper, withdraw the run's posted pairs when `arg.signal` aborts later. That only works if the send's `unit.signal` follows the line's signal, which I did not verify.
- **Follow-up class:** known-limitation.

### N4 EDITORIAL: three behaviours belong in "Known limitations recorded" and are missing (line 113)
**(a) Typed lines also skip their switch while another line is open.**
- B1a gates typed lines on `openLineCount() === 1` as well. So a typed `/new` in chat B skips its switch, with the notice, while a line in chat A is still open, for example a `/multisend` still generating.
- MC-8374's last sentence allows this. The plan's limitation text names only background trigger runs.

**(b) A queued trigger prompt can be shown while its origin is off screen.**
- The prompt waits in the `askPrompt` queue (`alertPrompts.ts:225`) and is shown later by `advance()` (`:111-119`), with no check at the moment it is shown.
- The yes is discarded when answered (the E5 fix), so no command acts without consent. But the literal I6 ("never prompts while the outermost run's origin chat is off screen") is not kept. The plan carries this only as risk R-x.
- **Correction (either):**
  - list it as a known limitation, and amend I6's wording in the PR to "never acts on a prompt answered while off screen; a queued prompt may surface late";
  - or enforce it at show time. An optional `stillWanted?: () => boolean` on `AskPromptOptions` could be checked in `advance()` before `show()`, resolving with the cancel answer when false. That is a small change to a shared module.
- If the session reads I6 as binding, this is a maintainer question.

**(c) An input-trigger `/new` switches before the user's message lands.**
- The input trigger (`sendCharacterMessage.ts:42`) runs on the plain composer send path, where no line is open, so its `/new` switches at its run end. The user's message and the reply then land in the origin chat off screen.
- Extend R-y (start trigger) to the input trigger.

**Follow-up class:** known-limitation.

### N5 EDITORIAL: `/chat` naming the line's own chat (and `/new` reusing the shown chat)
- **Missing rule.** B8 moves "subject, hint, ownsWindow and switchTo" for every `/chat` match, and the reuse step sets `switchTo` to the subject chat. The plan has no rule for a target that is already the subject or the shown chat.
- **Failure 1, no reply.**
  - Typed `/chat <origin name> | /multisend hi` sets `ownsWindow = false`.
  - `/multisend` then computes `generates` with `composerWindowFor(origin)`, which is true while the composer window is open (`command.ts:411-412`).
  - The message is pushed with no reply. Typed `/multisend hi` alone would have generated one.
- **Failure 2, needless reload.** A `switchTo` equal to the shown chat makes `openChatOf` call `changeChatTo` on the same index. That runs a global `flushSync` and a GUI reload (`globalApi.svelte.ts:3783-3804`) for no switch.
- **Correction.**
  - When the matched chat is the current subject chat, leave `subject`, `hint` and `ownsWindow` unchanged.
  - In `settleRun`, treat a `switchTo` that is already the shown chat as done: no `openChatOf`, no notice.
- **Follow-up class:** fix-in-this-PR (small, inside the touched code).

### N6 EDITORIAL: T3b.20's base column is wrong; T3b.18 mixes guard parts into an R row
- **T3b.20.** On fb8baaebc, typed `/persona "My P"` is an S3a command. It fails `slashFailNoMatch`, because the quoted name matches nothing (`commandShortcuts.ts:96-136`). The draft is put back (`composerActions.svelte.ts:396-430`); the line is not sent. Also, base has no listbox to accept from.
  - Correction: state the real base failure. Either the accept step finds no row, or, when typed directly, the result is NoMatch with the persona unchanged.
- **T3b.18.** The `{{char}}` and pipe-fallback parts of T3b.18 resolve on base too. Mark them G inside the row, so that the R evidence is the quoted, piped and `"x=y"` parts.
- **Follow-up class:** known-limitation (test-table wording).

### N7 EDITORIAL: `settleRun` should release the posted follow-ups even if the switch throws
- **Order.** Step 1 (`openChatOf` → `changeChatTo` → `flushSync()`) runs before step 4, which releases or withdraws the posted follow-ups.
- **Failure.** If step 1 throws (an effect error surfacing through `flushSync`), step 4 is skipped. In a composer `finally`, the posted slots for chats other than the origin then wait for an unrelated release.
- **Correction.** Run step 4 in a `finally` around steps 1-3.
- **Follow-up class:** fix-in-this-PR (one line).

### N8 EDITORIAL: two under-specified steps in D
**R2: name the replacement for the index check after the wait.**
- The checks after the wait still compare `DBState.db.characters[selectedID]?.chats?.[page] !== chat` (`characters.ts:453`, `469`), and `page` disappears in the new signature. The plan should name the replacement: `!owner.chats.includes(chat)`, re-checked after the ensure wait, not only after the dialogs.
- I traced the T8 `chatSlot` row (`characters.exportChatModuleWait.svelte.test.ts:310-321`, slot replaced by a copy). It still stops through the `subject.resolve()` identity check at `:450-454` even without the replacement. So this is wording only.

**R4: say how "filled" is detected, and narrow the fill.**
- `fillMissingCharacterInstallIds` returns `void` and fills every chat of the owner (`chatIds.ts:75-84`). The plan should say how "mark for save when it filled" is detected.
- It should also prefer `beginWork`'s narrower pattern: fill the owner and this chat only, after the fillability pre-check (`chatOrigin.ts:965-978`).

**Follow-up class:** known-limitation (brief wording for the Sonnet coder).

## Checks on new mechanism (source, fb8baaebc)
Each item below is reasoning from source, not execution, unless marked.
- **Effect-line count.** Effect lines of a trigger run see count 1 when nothing else is open. Nested lines see count 2 or more: a typed `/trigger`, a trigger-line `/trigger`, or a send started by a line. Nested `runtrigger`/`v2RunTrigger` runs share `shared` and are not started from inside a line, so their lines record onto the outer run (MC-8374 "any depth").
- **`raceAbort` callers.** Sends wrap `runTrigger` in `raceAbort` (`index.svelte.ts:721` and others). An aborted caller stops waiting while the body continues. The wrapper's own `finally` then sees `arg.signal.aborted` and settles as `'aborted'`: no switch, withdraw.
- **No stuck slot after a button-click trigger.** The click registration from `beginWork` (`messageActions.svelte.ts:178`) is still open while the wrapper settles. `starterRefusalIn` counts only active units, native replies and composer windows (`sendAdmission.ts:36-58`), so no slot gets stuck.
- **Owner identity.** `openChatOf` checks the owner by identity against `selectedOwner()` (`chatOpen.ts:22-58`). `isShownChat` uses `selectedCharID` (`chatOrigin.ts:1174-1177`). Both read the same `DBState.db.characters` proxies.
- **Source-less guard.** The existing guard "a source-less context counts as a trigger" (`slashS3a.failure.test.ts:208-212`) keeps passing through B4's "no `from` label: silent false".
- **Existing S3a slot tests.** They call `postFollowUp` directly (`slashS3a.followUps.test.ts`, `slashS3a.composer.svelte.test.ts` T3a.9). A bare-line `settleRun` releasing at the end of the line does not touch them.
- **Plan against decisions.** MC-8372 (cold `/chat` fails), MC-8373 (nested line: notice, no switch), MC-8374 (switch once at the end of the run, only with no line open), MC-8375 (follow-up keeps its own target, dropped after a switch) and MC-8371 (five A4 sites) are each followed. MC-8370 is out of scope. No contradiction found.

## Test purpose
- **Base failures checked.** These R rows fail on fb8baaebc for the intended defect:
  - T3b.17, T3b.17a: no prompt; `/new` is unknown and the interim ask is false (`commandShortcuts.ts:82-84`, `command.ts:499`).
  - T3b.18, quoted parts: NoMatch, or NoName for `"x=y"`, where `arg` is empty (`command.ts:558-567`).
  - T3b.19, lists.
  - T3b.21.
  - T3b.22, T3b.25, T3b.31(c), T3b.36: on base `/chat` and `/new` are unknown, the line returns false with no `failedAt` and nothing written, so the line is sent (`composerActions.svelte.ts:432`, fall-through).
  - T3b.26-T3b.30, as round 1 found.
- **T3b.27.** It legitimately needs a base variant that passes the click-time index. The plan states this.
- **T3b.20.** Its base column is wrong (N6).
- **Mutants.** Each changes an observable that its named test asserts, except two:
  - M3b.20 is killed, but by the prompt count, not the stated chat count (N1);
  - M3b.33 is killed only if the fixture is pinned (N2).
- **M3b.52.** It is killed by T3b.35 whichever way the deferred send stub resolves. If the stub's unit has cleared, `regenerateNewest` runs. If it is still held, the slot remains. T3b.35 asserts both.

## Simpler path (advisory, MC-777)
- The revised mechanism is already the simpler path round 1 suggested: one switch point, owned by the creator, behind one page-wide counter. No bounded rewrite would remove more.
- The one remaining class is the stale queued prompt (N4b). A show-time predicate on `askPrompt` would remove it at its root, in place of the answer-time re-check plus a risk note. That predicate is a small change to a shared module; the plan can also just record it.
- Otherwise: none found.

## Rebuttals from the previous round
None: the plan adopted every round 1 finding rather than rebutting any.

## Evidence and artifacts
- **Commands**, all run in `C:\Projects\RisuAI\.claude\worktrees\slash-s3b`:
  - `git rev-parse HEAD` gives fb8baaebc585a5f9c9c01623cac3bc4f5dc016ec.
  - `git status --short` shows only `?? Agents/mc/slash-s3b.md`.
  - `git grep -n "exportChat(" -- "*.test.ts"` gives 20 lines in 11 files.
  - An `exportChat).toHaveBeenCalledWith` grep gives 3 lines in 3 files.
  - Source `exportChat` callers: `ThisChatSheet.svelte:308`, `ShellSidebar.svelte:376`, `ChatList.svelte:41`, `SideChatList.svelte:358`, `474`.
  - `Grep runTrigger\(` over non-test `src` gives 13 sites, all listed above. COMPLETE for that pattern.
  - `git grep hasFollowUp -- *.test.ts` gives 13 lines. COMPLETE.
  - A search for chat-stub or lazy-chat identifiers found 0 matches: no unloaded-chat concept besides cold storage.
- **Source reads:**
  - `command.ts` (whole);
  - `commandShortcuts.ts` (whole);
  - `commandFollowUps.ts` (whole);
  - `composerActions.svelte.ts:280-565`;
  - `triggers.ts:990-1040, 1060-1240, 1300-1390, 1544-1588, 1984-2065`;
  - `chatOpen.ts` (whole);
  - `chatOrigin.ts:950-999, 1160-1185`;
  - `chatIds.ts:40-85`;
  - `characters.ts:80-112, 395-534`;
  - `devToolActions.ts:95-128`;
  - `messageActions.svelte.ts:165-220`;
  - `sendAdmission.ts:36-59`;
  - `alertPrompts.ts:100-234`;
  - `alert.ts:443-450`;
  - `globalApi.svelte.ts:3763-3808`;
  - `chatListModel.ts:98-101`;
  - `characters.exportChatModuleWait.svelte.test.ts:160-199, 300-321`;
  - `slashS3a.failure.test.ts:185-214`;
  - `slashS3a.followUps.test.ts:55-135`;
  - `slashS3a.composer.svelte.test.ts:960-999`;
  - PLAN.md:85-294;
  - STAGE_HANDOFF.md:1-58, 235-254;
  - `Agents/mc/slash-s3b.md`;
  - plan v1 (reuse step only).
- **Executed:** only the git and grep commands above. Everything else is reasoning from source. No vitest run, no mutants, no `pnpm check`: this is Gate 1, plan only.
- **Artifacts:** this file only, `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s3b\gate1-r2.md`. No scratch scripts.
