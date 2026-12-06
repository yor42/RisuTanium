[EDITORIAL]

# S3b Gate 2, round 2 (opus-reviewer, fresh), #1402, 2026-12-06

## Summary
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s3b`, base origin/main fb8baaebc, uncommitted, 59 `git status --short` entries before and after my work. The live `git diff HEAD` equals the supplied `s3b-gate2-r2-full.diff` after CR normalization (checked). Files whose diff changed since round 1: the 8 locale files, `SideChatList.svelte` and its test, `command.ts`, `commandShortcuts.ts`, `composerActions.svelte.ts`, `runShared.ts`, `triggers.ts`, `slashS3b.composer.svelte.test.ts`.
- S1, S2 and S3 are fixed. My reruns of the round-1 reproducers and mutants are all killed now. The round-1b abort listener is sound: it runs inside `abort()` before any release can queue a drain, removing it twice is harmless, every settle path removes it, and posts after an abort are blocked. Both surviving mutants are what the fix report says they are: the abort-settle mutant is equivalent and the id-based notice guard cannot be reached.
- No SUBSTANTIVE findings. Five EDITORIAL items, none blocking: one folder-site test gap, one test-isolation cascade, untested signal pass-through in two creators, the duplicate-id key model, and a stale claim in the fix report.
- `pnpm check`: 0 errors, the same 5 warnings as before. 27 files, 526 tests passed.

## Disposition of round-1 findings
| Finding | Status | Evidence |
|---|---|---|
| S1 `/chat` id guard | FIXED | `commandShortcuts.ts:277` is now `if (chat === resolved.chat)`. The follow-on fix `runShared.ts:118` compares by identity. The new row `slashS3b.composer.svelte.test.ts:1589` checks that the message lands in b, a stays as it was, `changeChatTo` is called once and `chatPage` is 1. Mutant M1 (the round-1 guard restored) is KILLED by that row. Mutant M2 (applySwitch back to an id compare) is KILLED by that row. |
| S2 SideChatList duplicate | FIXED (folder-site rows missing, see N1) | Both handlers capture `owner = chara` and break unless `chara === owner && owner.chats.includes(target)`, then unshift into `owner.chats` (`SideChatList.svelte:300-315`, `:422-437`). Loose site: M5b (guard removed), M5c (owner check only) and M5e (includes only) are all KILLED by the two new rows (`duplicateTarget.svelte.test.ts:171`, `:194`). Folder site: M5a and M5d SURVIVE. |
| S3.1 run-wide denial | FIXED | N1 `if (shared.deniedRun)` → `if (false)`: KILLED by both "No silences the other source" rows. |
| S3.2 module labels | FIXED | N2 `noteTriggerSource` → `void source`: KILLED (two rows). N3 label fallback in `commandContext`: KILLED (the unlabelled-copy row). |
| S3.3 composer abort settle | FIXED by a different mechanism (abort listener) | T3b.35 was rewritten for the composer with real timing (`:1670`). M3 (listener removed) and M13 (composer passes no signal) are KILLED. The settle-outcome mutant (M8) is now equivalent (see below). |
| S3.4 group `/new`, T3b.14 | FIXED | N4 and N5 (`isEmptyChat` group branch always false, always true): both KILLED by the T3b.3 rows. N6 (`keepChatPageOf` removed): 20 rows KILLED. The T3b.14 row exists (`:1726`). |
| E1 notice reason | FIXED | All 8 locales now drop the reason (`en.ts:1107` and the 7 others, checked by Grep). The nested notice is skipped when the chat is already shown (`command.ts:226`, identity test). A failed line still shows the notice, and the text is now true. |
| E2 archived branch | Known-limitation (PR body) | No code change, as recorded. |
| E3 memo before off-screen check | Known-limitation, matches accepted I6 | `triggerAsk.ts:61-71` keeps checks 3→4. No change. |

## Previous-round rebuttals and claims
- The fix report contested no round-1 finding.
- Claim "abort-settle mutant now equivalent": ACCEPTED, by source reasoning and execution (M8 SURVIVED).
  - `switchOutcome = 'ok'` is set only after the `controller.signal.aborted` return at `composerActions.svelte.ts:399`, and nothing awaits between there and the `finally`. So with the mutant an aborted take settles as `'failed'`.
  - `'failed'` differs from `'aborted'` only by (a) a skipped-switch notice when `shared.switchTo` is set and (b) releasing `shared.posted`. Neither can happen here:
    - (a) `shared.switchTo` is set only in `processMultiCommand`'s `finally` when the line was not aborted (`command.ts:210-224`). Nested lines never set it (`openLineCount() > 1`).
    - (b) `shared.posted` is already empty, because the listener emptied it at the abort.
  - The settle's own aborted-withdraw branch (M14, `if (outcome === 'aborted')` → `if (false)`) also SURVIVED, for the same reason. It is a backstop that the listener makes redundant.
- Claim "id-based notice guard is unreachable": ACCEPTED, by reasoning (I did not build a separate reproducer).
  - For the identity test and an id test to differ, `switchTo.chat` must be a different object with the shown chat's id, in the selected owner.
  - A nested line that sets `switchTo` is a trigger line. Trigger lines resolve through `createRunSubject(origin)` with no hint (`command.ts:166`, `triggers.ts:1238-1250`). The `/chat` ask's check 4 also needs the origin on screen, so the shown chat is the origin chat. A sibling sharing its id makes the origin key ambiguous, so the trigger line refuses before `/chat` runs. The fix report observed the same.
  - The worst outcome is a notice, not a write. M7 SURVIVED as expected.

## Abort listener review (round 1b)
Source read: `runShared.ts:57-77` and `:137-164`, `command.ts:155-238`, `composerActions.svelte.ts:387` and `:547-579` and `:932-945`, `triggers.ts:1115-1129`, `commandFollowUps.ts:58-94`, `generationOwnership.svelte.ts:41-75`.
- **Ordering against release and the drain:** sound.
  - `AbortController.abort()` dispatches `abort` synchronously, so `withdrawPosted` runs inside the `abort()` call.
  - `cancelInflight` calls `controller.abort()` before `record.lock.release()` and `record.window.close()`. A drain caused by a release is always queued as a microtask (the `onChatReleased` listener in `ensureReady`), so it runs after the synchronous withdraw.
  - Executed: T3b.35 checks `hasFollowUp(key0) === false` synchronously right after `stopComposerWorkIn(key0)`, and M3 is KILLED by that row.
- **Double withdraw:** harmless. The listener clears `shared.posted`, so a later settle iterates an empty map. `withdrawFollowUp` deletes only the identical object (`commandFollowUps.ts:89-94`), so it never removes a newer slot.
- **Listener removal:** `settleRun` calls `detach` first, before the `port` null return (`runShared.ts:139`). Each of the three creators settles in a `finally`, and the listener is `{ once: true }`. If the signal is already aborted at creation, no listener is added; the later posts are then blocked by the aborted checks anyway.
  - M4 (`detach` never called) SURVIVED and is behaviourally equivalent: after settle, `shared.posted` is empty, so a late listener withdraws nothing. `detach` only releases the closure.
  - Pre-existing gap, not new: a throw from `workHandle.end()`, `window.close()` or a notice toast in a `finally` would skip `settleRun` and leave the listener on that signal. The listener holds a per-take or per-run closure, so this is not a leak of consequence.
- **Posts after an abort:**
  - `processMultiCommand` checks `!ctx.signal?.aborted` before `postLineFollowUps` (`command.ts:198`), and `postFollowUp` checks again after its only real await (`commandFollowUps.ts:71-75`). M9 (the first check removed) SURVIVED; it is equivalent because of the second check.
  - Between the slot being set in `slots` and its entry in `shared.posted`, there are only microtask hops once the runners are loaded, so a Stop (a task) cannot fall in between.
  - Nested runs carry the creator's signal: `command.ts:332` and `:581`, `triggers.ts:1240`, `:1608`, `:1774`, `:2030`.

## New findings (all EDITORIAL)

### N1 EDITORIAL: the S2 guard at the folder-list site has no killing row
- Where: `SideChatList.svelte:306`, folder-row options handler.
- Mutants M5a (guard → `if(false)`) and M5d (owner check dropped) SURVIVE. The character-switch and deletion rows (`SideChatList.duplicateTarget.svelte.test.ts:171`, `:194`) only click the loose-list menu (`optionsOfLooseChat`).
- By reading, the folder code matches the loose code line for line, so there is no defect today. Only a future edit to that block could regress without a failing test.
- Smallest correction: copy the two rows with `optionsOfFolderChat`.
- Follow-up class: known-limitation (or add the rows now). plan-level: no.

### N2 EDITORIAL: a failing T3b.35 makes three later rows fail
- Where: `slashS3b.composer.svelte.test.ts:1670-1694`.
- With M3 or M13, T3b.35 fails at `expect(hasFollowUp(key0)).toBe(false)` before `gate.release()`. The send is then left pending, and T3b.3 ×2 and T3b.14, which come later in the file, fail too.
- Mutation results are unaffected, but a real regression would show four failures and point the wrong way.
- Smallest correction: release the gate in a `try`/`finally` (or `onTestFinished`) inside the row, or make `afterEach` release outstanding latches.
- Follow-up class: known-limitation.

### N3 EDITORIAL: no row tests the early withdraw in the two other creators
- M11 (`runTrigger` passes no signal) and M12 (bare `processMultiCommand` passes no signal) SURVIVE. The `runManual` T3b.35 row (`:1153`) still passes through the settle's aborted withdraw, and only the composer row needs the early withdraw.
- Whether a `runTrigger` run can have its slot drained before its own settle (a manual trigger posts `/reroll` for a busy chat, then Stop, and the generation unwinds first) is not shown by any row. It is not refuted either. The code is a one-argument pass-through into the same tested `createRunShared` path.
- The plan's E7 row (T3b.35, composer) is covered.
- Follow-up class: known-limitation (one line in the PR body), or add a `runManual` timing row.

### N4 EDITORIAL: same-chat tests that still go by id use the origin key model (duplicate-id chats)
Every remaining id-based comparison on the S3b paths:
- `runShared.ts:123` `isShown(shared.origin)`
- `triggerAsk.ts:69`/`:85`/`:90` `isChatOnScreen(shared.origin)` (through `isShownChat`, `chatOrigin.ts:1174-1176`)
- `triggerAsk.ts:73` `actsOn` (prompt sentence only)
- `commandFollowUps.ts:118` drain target

None can cause a write in the wrong chat: trigger lines refuse an ambiguous origin, and typed lines write through the hint. One reachable effect remains, by reasoning:
- Scenario: shown chat a, and a sibling c of the same owner with a's id. While a typed `/chat b | /multisend x` runs, the user switches to c. At settle, `isShown(origin)` is still true, so the page moves to b under the user.
- That is a page switch, not data loss. It matches the S3a address model the fix report cites.
- Follow-up class: known-limitation (one line in the PR body, next to E3).

### N5 EDITORIAL: a fix-report claim no longer matches the tree
- The fix report says of E1 that the "other 7 locales [are] untouched". In the live tree all 7 now carry the shortened text (for example `ko.ts:1097`).
- Before the PR goes out, confirm that the translator role wrote those 7 strings (MC-058) and record it. I did not check who authored them.
- Follow-up class: known-limitation (record only).

## Evidence (commands executed)
1. In the worktree: `node node_modules/vitest/vitest.mjs run <24 changed/new test files> src/lang/localeParity.test.ts src/ts/process/tests/slashS1.registry.test.ts src/lib/ChatShell/ShellComposer.slash.svelte.test.ts` gave `Test Files 27 passed (27)` and `Tests 526 passed (526)`. Output: `r2-run1.txt`.
2. In the worktree: `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` gave `COMPLETED 10773 FILES 0 ERRORS 5 WARNINGS`, the same pre-existing warnings. Output: `r2-check.txt`.
3. Mutants (EXECUTED) in scratch copy `g3wt`:
   - Setup: worktree `src`, `patches` and root config copied; `node_modules` junction to `C:\Projects\RisuAI\node_modules`.
   - Runner `scratch/r2mut.mjs`: one exact string edit, run, restore. Specs `scratch/r2specs.json` and `scratch/r2specs2.json`. Results `scratch/r2mut-out.txt` and `scratch/r2mut2-out.txt`.
   - KILLED: M1, M2, M3, M5b, M5c, M5e, M13, N1-N6.
   - SURVIVED: M4 (equivalent), M5a and M5d (N1), M7 (unreachable, accepted), M8 (equivalent, accepted), M9 (equivalent), M11 and M12 (N3), M14 (equivalent backstop).
4. After the mutants, the hashes of all 8 mutated source files in the copy matched the worktree, so every restore was exact.
5. Delta since round 1: per-file comparison of `s3b-gate2.diff` against the live diff (scratch `r2-a.txt`, `r2-b.txt`, `x-a.txt`, `x-b.txt`).
6. `git status --short` showed 59 entries before and after. No repository file, index or worktree was written. No git writes.

## Not re-executed
- The S2 base-component run (round 1, `g2-sidechat-base.txt`). Reused as still valid: R1 on base is unchanged.
- The fix report's full `src/ts/process` run (684 files). Not repeated: CI is the full run (MC-2014).

## Artifacts (all outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s3b\gate2-r2.md` (this file)
- `...\slash-s3b\r2-live.diff`, `r2-a.txt`, `r2-b.txt`, `r2-delta.txt`, `x-a.txt`, `x-b.txt`, `r2-testfiles.txt`, `r2-run1.txt`, `r2-check.txt`
- `...\slash-s3b\scratch\r2mut.mjs`, `r2specs.json`, `r2specs2.json`, `r2mut-out.txt`, `r2mut2-out.txt`
- Scratch copy `...\slash-s3b\g3wt`: removed, junction first with `rmdir`. Afterwards the shared `node_modules` was confirmed intact (`vitest.mjs` present).
