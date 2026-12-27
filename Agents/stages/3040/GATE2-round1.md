[REJECT]
Commit read: diff 160e51bcb..7dd3d7de1, HEAD ff18716446974f85fbd0e4dd2d6b47c3069d5932 (also the PR #3049 head).

## Summary
One blocker: PR CI "Check, build and release check" is red with 5 svelte-check errors, all in test files and all caused by this change. No behaviour defect found in the product code.

## Findings

### F1. `pnpm check` fails (SUBSTANTIVE, defect, blocks-merge, plan-level: no)
- What happens: CI job 160888101767 ends with "svelte-check found 5 errors" and exit 1. The PR cannot merge (red CI).
- Errors:
  - `src/ts/android/launchTarget.changeChar.svelte.test.ts` lines 614, 700, 711: "Property 'set' does not exist on type 'Readable<boolean>'". The test imports `doingChat`, typed `Readable` in `process/index.svelte.ts`; the mock in this file supplies a `writable`.
  - `src/ts/process/tests/chatOnScreen.svelte.test.ts:49` and `src/ts/process/tests/replyMarks.svelte.test.ts:473`: "Property 'chatViewShowing' is missing". The new `export` widens `typeof import('../chatOnScreen.svelte')`, and both stand-in objects lack it.
- Smallest fix: in the first file cast the store to `Writable<boolean>` where it is set; in the other two add `chatViewShowing: missing('chatViewShowing')` to the stand-in object.
- Closure condition: the CI check job (svelte-check, then the build and release check that the failure prevented) is green on the new head.
- Note: the coder's report says types were "checked by reading only". The build and release-check steps of that job did not run, so they are unverified for this head.

### Non-blocking (one line each)
- EDITORIAL, known-limitation: with the side-chat layer left open over a character chat and the page minimized, a click switches the screen under the layer to the Utility screen (`openWaitingQuestions` -> `openFullChat`); the layer still shows the replied conversation. Read from source, not run.
- EDITORIAL, known-limitation: a click on an older Utility notice while the Quick Chat compact view shows another conversation would open it inside the compact view (the layer is not closed). Rare.
- EDITORIAL, known-limitation: if a plain-text view of an unfinished chat is open while nothing is selected, `DefaultChatScreen` shows it instead of the Utility screen, while `conversationOnScreen` says the Utility screen is shown, so no notice. Very rare.
- EDITORIAL, test gap: my mutant `layersNeedChat` (compact and side layers also require `chatViewShowing()`) survives; no test shows the layer conditions are independent of the covered chat view.
- EDITORIAL: in the G4 click test `doingChat` is a mocked writable that nothing on the click path could change, so only the signal and draft assertions carry weight.
- Advisory: a Hybrid or Utility click leaves Settings, the manager and Studio (as the waiting and reminder notices do, and as the plan says), while a character click keeps them open. No new loss path found beyond what those notices already do; manager form drafts were not examined.

## Answers to the brief
1. Character/group click: `openNoticeChat` -> `openLater` -> `resolveLaunchTarget` (restore/import refused; missing, trashed or hidden character refused) -> `openResolved` -> `changeCharOrAlert` with `chatId` -> `readAt`/`openChatOf`. Same character: `namedChatOf` returns null for the selected owner, then `openChatOf` switches. Deleted chat: current chat. Archived: `changeChar` restores. No abort anywhere on this path (`changeChar` never refuses or stops a reply). Settings and Studio are not closed. `changeChar` does withdraw an open "unfinished chat" question (`withdrawChatQuestion`), as the Android tap does. Text is in `composerDrafts`/`utilityDraft` module state. A same-chat click re-bumps the GUI pointer as a list pick does; open-edit survival across that was not separately run.
2. End event: `noteFinishedReply` is called once in `runSend` after `keepAlive.finish` and `deliverFinal`; `continueUtility` and `runNowAction` (via `sendUtility`) reach it. Refused, unavailable and refusal turns are `failed`; stopped turns are excluded; blank excluded. Compaction does not call it. Listener errors are caught in `noteUtilityReplyEnd`; all work is synchronous and the result object is untouched.
3. On screen: Settings, Studio and manager set `chatSurface.hidden`; the grid unmounts `ChatScreen`; the phone sidebar and Realm frame set `covered`; Home, character chat and Playground fail `utilityScreenMounts`. All of those give a notice. Exceptions: the plain-view case above. A window merely covered by another follows the same `visibilityState` rule as character chats; not verifiable from source, the Windows rows must show it.
4. `openReplyConversation`: open one (saved or not) shown; saved one via `openHomeConversation` with the leave question (declined or preparing: nothing); deleted or unsaved-and-left: `unavailable`, nothing; a run elsewhere is stopped only after the ordinary leave question. No path to Settings > Reminders.
5. Android: the branch of `announceReply` keeps the order (visible/systemSounds, chime, chip, avatar, system notice) and `chimedFor.add` stays after both branches. Unchanged.
6. Start graph: the coder's static walk (I read the script) differs from base only by `utilityReplyEnd.ts` and `utilityReplyNotice.ts`; `memoryBoundary`, `sendEagerGraph` and `utilityEagerGraph` pass in my run. `utilityReplyEnd.ts` imports nothing and only App imports the notice module, so no new cycle through it. `replyNotice.ts` has no new import.
7. Tests prove their titles apart from the two gaps above. Comments match the code. PR text is true; it still says "Gate 2: pending. Windows rows: pending".

## Runs
- Own run (lightrun, `--maxWorkers=2`): all changed test files, `memoryBoundary`, the other two T-B11 matches, `replyNotice`, `chatOnScreen`, `replyMarks`, `sendEagerGraph`, `utilityEagerGraph`, `src/App.*.test.ts`: 29 files, 435 tests, exit 0 (`gate2/run1.log`).
- PR CI at time of writing: Check job FAIL; unit shards 1, 2, 5, 6 pass, 3 and 4 pending; server smoke and both image builds pass.

## Mutants (own, load hook in `gate2/`; 4 test files, 51 tests)
| Mutant | Change | Result |
|---|---|---|
| noUnsavedOpen | drop the "already open" branch in `openReplyConversation` | killed, 1 |
| noVisibleGate | drop the Utility-available check there | killed, 1 |
| twice | end noted twice | killed, 4 |
| hybridOnly | end only for the hybrid surface | killed, 4 |
| noUntitled | drop the untitled fallback | killed, 2 |
| modeSwap | swap Hybrid/Utility names | killed, 2 |
| noCatch | click rejection not caught | killed, 1 |
| notIdempotent | install twice adds twice | killed, 1 |
| layersNeedChat | layers require the chat view | SURVIVED |
| noChime | `announceFinished` plays no chime | killed, 12 |

Scratch written (outside the repository): `gate2/GATE2.md`, `vitest.mutant.config.mjs`, `my-mutants.mjs`, `checklog.txt`, `run1.log`, `m-*.log`. `git status` in the worktree stayed clean.

## Not checked
- No Windows or Node run: real toast click, minimized/covered/tray behaviour, window focus (PR's Windows rows, pending).
- No `pnpm check` or build locally (machine rule); CI is the evidence.
- CI shards 3 and 4 results.
- Open message edit across a same-chat click; manager form drafts when a conversation notice closes the manager.
