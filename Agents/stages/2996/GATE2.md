[APPROVE]

# Gate 2 round 1, #2996 (PR 3020)

## Summary
No SUBSTANTIVE or EDITORIAL finding. Commit read: 8f0881e5a5b2c4f6928d8b4167e842ff4fc273ac (the PR head), diffed against 2ca4c46b3. No blocking caveat. CI unit shards 1, 4, 5 and 6 were still pending at my last read, so merging still waits on green CI.

## Checks against the question
- The issue is met. `changeChar` takes `chatId`, and all three branches (archived, group with archived members, loaded) pass it to both `askBeforeOpening` and `selectOnChat`. Each branch has its own test and its own killed mutant.
- Callers without `chatId` are unchanged. `namedChatOf` returns null at once, so the question uses `chats[chatPage]` and `selectOnChat` reduces to `selectedCharID.set(at)`. I grepped the `changeChar` and `changeCharOrAlert` callers outside tests: only `launchTarget.openResolved` passes `chatId`. The one spreading caller (`lastCharacterRestore` pick) adds only `unfinished`.
- Timing. The named chat is looked up again by id in the same synchronous stretch as the selection, after any restore or answer, and no index is kept across an await. The `callId` check and the question withdrawal still cover a newer tap. After "Open normally", `openChatOf` then `changeChatTo` asks nothing, because B is the selected chat.
- Type of `named`. The declared return type `Chat | null` governs callers despite narrowing inside the helper; `Chat` is already imported; CI "Check, build and release check" passed.
- Saving. The `chatPage` write on an unselected character goes through the write hook as a view write and the character is then fronted by the selection. The existing viewState and dbWriteHook tests pass. No format change.
- Reminder claim. `openConversationTarget` never calls `changeChar`: confirmed.
- Comments match the code.
- Behavior change that the PR states: when only B is marked, the question now comes before the selection, so Cancel leaves the selection unchanged. That is what the issue asks.

## Evidence
- red.log: 7 failed, 8 passed on the unfixed source; the seven are T1 to T6 (T5 twice). The PR's "7 new cases fail, 4 are guards" matches.
- mutants.log, when read: M1, M2a, M2b, M3, M4, M5, M6, M7, M8 and M9 all shown KILLED (complete; it was empty at first read and had M1 to M7 partway). `mutwt` not touched.
- My re-run, in my own scratch copy (`git archive 8f0881e5a`, node_modules junction), over `launchTarget.changeChar.svelte.test.ts` and `launchTarget.test.ts`: M1, M2a, M2b, M3, M4, M5, M6, M7, M8, M9 killed.
- My own mutants: identity lookup replaced by the current chat (killed, T1/T2/T5/T6); `openResolved` without `openChatOf` (killed, L1, L3, L4, T2, T7 and others); plain-text view opening the current chat (killed, T4); move before `characterFormatUpdate` (SURVIVED, 70 passed; see below).
- Worktree, through lightrun: the three `launchTarget*` files, `characters.unfinishedChat`, `lastCharacterRestore.changeChar` and `globalApi.saveStore2.viewState`: 6 files, 161 passed. `dbWriteHook.svelte`, `chatOpening`, `chatOpeningQuestion` and `globalApi.changeChatTo`: 4 files, 118 passed.
- Not run: full suite, `pnpm check` (brief: CI), device.
- `gh pr checks 3020`: check/build/release, server smoke, image builds, unit shards 2 and 3 pass; shards 1, 4, 5, 6 pending; Android JVM skipped.
- `git status` in the worktree was clean after the runs.

## Findings
None.

## Known limitation (already in the PR body, checked, no finding)
B deleted or duplicated while its question is on screen: "Open normally" opens the current chat A without asking about it. The question covers the app, so only a plugin or a background change gets there. The mark stays, so nothing saved is lost.

## Non-blocking improvements
- No test pins "format first, then move". Moving `selectOnChat` above `characterFormatUpdate` would put a legacy `postHistoryInstructions` note on B instead of A, and the two test files still pass. Benefit: guards a one-time legacy migration. User cost: none. Not required.

## Maintainer questions
None.

## Rebuttals
Round 1, none.

## Scratch
Written under `%TEMP%/risu-b715/notifchat/`: `gate2-r1.md`, `g2mut.py`. The `gate2scratch` copy was removed (junction removed first with `rmdir`).
