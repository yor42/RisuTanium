[APPROVE]

# Gate 1 round 1, #2996 (plan in Agents/stages/2996/PLAN.md)

## Summary
The plan meets S1 to S8 with a change of the right size. The load-bearing premises hold in source. The reproducers fail on the current (unchanged) source for the defect the plan names, and the guards pass there. No SUBSTANTIVE findings.

## Findings
None (SUBSTANTIVE or EDITORIAL).

## Evidence

Executed:
- `node .../laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run src/ts/android/launchTarget.changeChar.svelte.test.ts --maxWorkers=2`: exit 1, 7 failed, 8 passed (15). Log: C:/Users/yoonc/AppData/Local/Temp/risu-b715/notifchat/g1r1-base.log.
  - Snapshot: base 2ca4c46b3 product source, plus the uncommitted new cases in that test file as they were at run time.
  - T1, T5 (no question) and T6 fail because the question is about the current chat A.
  - T2 fails with A asked instead of B. T3 and T5 (B marked) fail because no question comes. T4 fails with no plain target.
  - T7, the three T8 rows and the four existing cases pass.
  - The T2 case marks both A and B, so its observed failure ("asked about A") differs from the plan table's "the pick asks nothing". It is still the named defect.

Read in source (traced, not executed):
- `changeChar` asks about `chats[chatPage]` in all three branches, and `openChatOf` runs only after `selected` (`characters.ts`, `launchTarget.ts` `openResolved`).
- `characters.ts` already imports from `./process/chatOrigin`, so using `readAt` adds no import cycle. `characters.unfinishedChat.svelte.test.ts` mocks that module without `readAt`; calls without an id must return before touching it, as the plan says.
- `readAt` resolves nothing for a chat or `chaId` that is gone or held twice, or for a placeholder.
- `openingUnfinished` is false for the selected chat. So the already-selected case asks nothing in `changeChar`, and `changeChatTo` asks about B. After the move, the later `openChatOf` asks nothing.
- The save of `chatPage` holds: `isViewWrite` in `dbWriteHook.ts`, `evidence === 'view'` in `marksOf` (`saveLoop.ts`), `viewEntryFor` in `codec/scoped.ts`, and the existing S1 case in `globalApi.saveStore2.viewState.svelte.test.ts`. The selection follows in the same synchronous stretch, which also fronts the character.
- `characterFormatUpdate` moves `postHistoryInstructions` into `chats[chatPage].note` and may reset an out-of-range `chatPage`. "Format first, then move" is the correct order.
- Callers of `changeChar` / `changeCharOrAlert` outside tests: none passes `chatId`, so each behaves as today.
- L1 in `launchTarget.test.ts` is the only assertion on the two-argument call shape (grep for `notification.openChat` in test files).
- Cancel and "plain" both return `superseded`, so `openResolved` stops and nothing of the target is written.

Mutants M1 to M9 (reasoned against the fixtures, not executed; no fix exists yet): each is killed by the test the plan names. Gate 2 should run them.

## Known limitations (one line each, non-blocking)
- B deleted while its question is up: "Open normally" opens the character on A without asking, even if A is marked. It is rare (it needs a plugin or background change behind a modal). No saved data is lost, and the app is not left stuck (MC-16484 sends the next launch Home). The plan already lists it for the PR body.

## Non-blocking improvements (advisory)
- No test or mutant pins "format before move". Swapping them would put a legacy `postHistoryInstructions` note on B. A notification implies the character has already been used, so this is close to unreachable.
- M5 is pinned on the loaded branch only. A move before the question in the archived or group branch would survive; keeping the move inside the shared `select` helper prevents it.

## Maintainer questions
None.

## Simpler path
None found. Moving `chatPage` outside `changeChar` breaks Cancel or draws A first, and an archived character has no chats before its restore. The optional argument plus one shared "move, then set" helper is the smallest mechanism seen.

## Limitations of this review
- Only one test file was run; no `pnpm check` (per the brief).
- There were no rebuttals to answer (round 1).
- Artifacts written outside the repository: this report and g1r1-base.log. Nothing in the repository was changed by this review.
