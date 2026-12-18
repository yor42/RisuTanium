[EDITORIAL]

# Gate 2 r1: #2195 S0 (Utility/Hybrid keep-alive on Android), opus-reviewer, 2026-12-18

## Summary

- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/s0`, branch `claude/s0-impl`, HEAD `88c7fc5b8`. No `src` change between the plan base `4de9325ef` and HEAD (`git diff --stat 4de9325ef HEAD -- src` is empty). Working changes: 17 modified and 3 untracked files under `src`. Every line of the current tracked `git diff` is in the supplied `impl.diff` (0 missing lines). The worktree was unchanged after my runs.
- Changed contracts:
  - Settle-save order: the `utility` token is held until the hidden save hold begins.
  - The KAS lifecycle through `inFlightWork`: the new kind, the Stop scope and the card record.
- Both contracts hold, by source trace and by tests I executed. The tests include a real pre-fix-base run of the named reproducers (all 12 UC reproducers, T11, T4 and T5 red on the base).
- No SUBSTANTIVE finding. The token is EDITORIAL because these need correcting:
  - E1: German register in 2 new strings.
  - E2: an ambiguous Korean title.
  - E3: a false "(CG)" test label.
  - E4: an overclaiming test name.
  - E5: an overclaiming code comment.
- E6 settles the N5 copy question (Compact-now outcomes). E7 to E9 are known limitations, one PR-body line each.
- Blockers: none. The separate mutation run (M1-M23) remains the session's.

## Findings

### E1. EDITORIAL: the German translation uses "du" in a "Sie" locale
- File: `src/lang/de.ts`.
  - `utilityNeedsYouTitle` "Warten auf dich".
  - `utilityNeedsYouBody` "Öffne die App, um zu antworten und fortzufahren."
- Evidence:
  - The rest of `de.ts` uses "Sie": a regex count gives 1217 Sie-forms against 1 du-form, and that one is the new "dich".
  - The adjacent keys in the same notification family use "Sie": `keepAliveFailedHint` "Öffnen Sie die App, um den Grund zu sehen." (de.ts:669) and `keepAliveSavePending` "… Öffnen Sie die App …" (de.ts:5067).
  - "Warten auf dich" is also unidiomatic as a notification title.
- Failure: a German user sees the app switch register in one notification.
- Rule: ui-copy skill, "Read each locale as a standalone screen … Match the surrounding register".
- Smallest fix (translator, MC-058): for example "Eingabe erforderlich" or "Wartet auf Sie", and "Öffnen Sie die App, um zu antworten und fortzufahren."
- Class: editorial correction, carried as an MC-329 checklist item. No Gate 2 rerun; check the diff only.

### E2. EDITORIAL: the Korean title reads as "waiting for the reply"
- File: `src/lang/ko.ts`, `utilityNeedsYouTitle` "답변 대기 중".
- Evidence: in this notification family, 답변 is the model's reply:
  - `keepAliveGenerating` "답변 생성 중…";
  - `keepAliveSavePending` "답변이 준비되었습니다…".
- Read alone, the title says the app is waiting for a reply, which tells the user nothing is needed from them. The body ("앱을 열어 답변하고 계속 진행하세요.") is clear. cn and zh-Hant avoid the problem with 你的 ("your reply").
- Smallest fix (translator): for example "입력 대기 중" or "확인이 필요합니다".
- Class: editorial correction, as E1.

### E3. EDITORIAL: T13 is labelled a compatibility guard but fails on the pre-fix base
- File: `src/ts/android/keepAliveService.test.ts`, test "T13 (CG): a utility-only card carries no chat record …".
- Evidence (executed, base run below): on the base it fails with `expected { v: 2, state: 'working', … } to match object { state: 'generating', … }`. It asserts `state: 'generating'`, which only the fix produces.
- The coder report's line "T9/T5b/T13/T16/T8/T15 are compatibility guards (pass before and after)" is REFUTED for T9 and T13:
  - The three toolAuthorize T9 tests fail on the base, since there is no hook there.
  - T5b's assertions passed on the base.
- Smallest fix: relabel T13 as "(RR)", or describe it as a reproducer for the card state plus a guard for the record. Also correct the PR-body test classification for T9 and T13.

### E4. EDITORIAL: a T7 test name claims more than the test shows
- File: `src/ts/process/utility/tests/utilityRunKeepAlive.svelte.test.ts`, "(RR) releases the token at once, posts needs-you under the utility key and never answers the wait".
- The mocked request calls the wait's end itself. No approval exists in this test, so "never answers the wait" is not shown here.
- The property holds by construction: `RunKeepAlive.wait()` returns only an end function and has no handle on `askToolApproval`. T9 shows the hook never changes the decision.
- Smallest fix: drop "and never answers the wait" from the name, or point to T9 in the file header, which already says the approval card is covered by the toolAuthorize suite.

### E5. EDITORIAL: a code comment states as fact what the handle only checks
- File: `src/ts/process/utility/utilityConversation.svelte.ts`, `runSendWith`, the comment before `keepAlive.start()`: "the page is visible at this point".
- `prepareSend` has awaits before this point (the pre-send cap question and the delete-oldest question, at UC:1146 and UC:1196), so the page can be hidden here. In that case `start()` begins nothing: `acquire()` checks `deps.isHidden()` (runKeepAlive.ts). The behavior is correct; the comment is not.
- Smallest fix: "Begun here, in the same synchronous stretch as the request's preparation, and only while the page is visible (a hidden page begins nothing until it is shown); a refusal above never started the service."
- The comment in `compactUtilityNow` ("while the page is still visible") is true for its callers, a synchronous tap path (UtilityScreen.svelte:147-152, 242-249). It can stay, or say the same.

### E6. EDITORIAL (N5 copy ruling): Utility outcomes reuse the chat closing-card copy
- Send runs: a Utility or Hybrid send ends with an assistant turn. "Stopped", "Reply failed" with "Open the app to see why.", and "{count} replies stopped" (chat and run both stopped) are true for them. This branch is ACCEPTED as is.
- Compact now: a failed Compact now finishes with `'failed'` (`compactUtilityNow` finally: `ended === 'failed' || ended === null ? 'failed'`). It posts "Reply failed" plus "Open the app to see why." (en.ts:645-646 through `closingPayload`).
- A hidden Compact now with a pending save shows `keepAliveSavePending` "Reply ready. Open the app to finish saving.".
- In both cases the affected object is a summary, not a reply. The ui-copy rule "If the remedies, consequences or affected objects differ, flag the branches for separate handling" applies, so this is the flag.
- Nothing is lost: the conversation's turns are untouched, the app shows the `compactionNote` 'failed', and "see why" leads there.
- Options for the session:
  - (a) A one-token change: the Compact-now `finish` passes no `'failed'` outcome, so the closing card reads "Finishing up…", and `'stopped'` stays (the generic "Stopped" is true).
  - (b) A known-limitation line in the PR body.
- The savePending wording for Compact now is a known limitation either way (shared key, rare: Compact now hidden with a save pending).

### E7. EDITORIAL known-limitation: a refusal or failed start after `start()` shows a closing card for about 10 s
- Path: `start()` runs at UC:1295. These exits come after it and make no request:
  - `refused('stale')` at UC:1316 (the append write failed);
  - `!prepared.available`;
  - `utilityRefusal`;
  - `run === null`.
- Each begins and ends a visible `utility` token.
- Consequence: the native service starts and, with the app in front, shows the closing card for the 10 s linger:
  - "Finishing up…" for the stale refusal;
  - "Reply failed / Open the app to see why." for the three failed turns.
- Per KeepAliveNotice.kt:276-285, only a neutral closed card ends early in the foreground; Finishing and Failed do not.
- There is no hidden start and no leak (the wrapper's `finish` ends the token), and A8 holds, since A8 covers refusals inside `prepareSend`.
- Optional smallest fix: move `keepAlive.start()` to just after `utilityConversation.runId = run.id` (UC:1416). Nothing between UC:1295 and UC:1416 awaits, so the visible-begin invariant and T1b are unchanged.
- Otherwise, one line in the PR body.

### E8. EDITORIAL known-limitation: the release does not hold the run's pending writes
- When a hidden wait releases the token (`wait()` while hidden, or a hide with `depth > 0`), no save hold is taken. Pending marks may still be uncommitted when the service stops after the 10 s linger:
  - the user turn appended at the run's start, if its save had not landed;
  - usage;
  - a compaction stored earlier in the run.
- `saveOnHide` only requests a save on hide, with no hold (saveOnHide.ts:118-120).
- A kill in that window loses the uncommitted writes. The window is narrow: the user turn's save is requested at once while visible, before the first model round trip.
- This follows the plan:
  - N4 and the F1 route give a released handle no hold.
  - A hold at release would be unbounded while a hidden save stalls (`hiddenReplySaveGuard` releases only on commit, stopped saving or visible time). That contradicts the maintainer's short-bound ruling (OQ2 and F1).
- Not mine to change. One line in the PR body.
- DV-5's PASS ("the user turn present") assumes the commit landed before the release.

### E9. EDITORIAL known-limitation: a run that was released and later stops or fails records no outcome
- This is coder deviation 7. The run continues while hidden and released (E4 in the plan), and `finish(outcome)` has no token to carry the outcome. The service has already lingered and stopped, so there is no card to correct.
- Consistent with plan N4. One line in the PR body.

### Minor notes (no action required)
- T9 covers 'once', 'deny' and a throwing approval. The plan also listed "abort", which adds no discriminating power: the try/finally wraps every resolution and every rejection the same way.
- T7b uses `(arg as unknown as { usageProgress … })`; adding `usageProgress` to the local `Arg` type would be cleaner. The cast is test-only and the existing hybridSend suite uses the same pattern (5 occurrences).

## Rebuttals from the previous round
None: this is Gate 2 round 1. The Gate 1 r2 N1-N4 were folded into the plan; N5 is settled in E6.

## Plan conformance

### Invariants
- **I1. PASS (trace).**
  - `runSend`: the busy refusal comes before the handle exists, so nothing has begun. Every later exit, including a throw from `prepareSend` or from the settle, reaches the wrapper's `finally { keepAlive.finish(...) }`, which is idempotent.
  - `compactUtilityNow`: the handle is created after every refusal. `start()` cannot throw: `beginInFlight` swallows subscriber errors (inFlightWork.ts:70-78), so the `try/finally` always reaches `finish`.
  - Refusals inside `prepareSend` begin no token: `start()` is at UC:1295, after the stale check (T8; on the base too).
- **I2. PASS (trace and executed).**
  - `persistSettled` → `settleAssistantTurn` → `requestSaveNow` (conversationStore.ts:374) → `scheduler.requestNow` → `onRequestNow` increments `saveMarkCount` synchronously (globalApi.svelte.ts:1384-1388, saveScheduler.ts:101-110).
  - Then `keepAlive.settled()` → `hold()` sees marks above the committed count and begins `save` while `utility` is live. `finish` follows in the wrapper after microtasks only, with no event in between. The registry goes `[utility, save]` → `[save]`.
  - T3 and T14b show `hold` called with kinds `['utility']`.
- **I3. PASS.** `acquire()` refuses when `finished`, not `wants`, a token is held or the page is hidden. Unit tests in T6.
- **I4. PASS.** The guarded start, then `askToolApproval` in a `try/finally` with a guarded end (toolAuthorize.ts). `callHost` in replyNotifications is try/catch-guarded (replyNotifications.svelte.ts:85-94), so `wait()` cannot throw in production. T9 passes.
- **I5. PASS.**
  - `stopHook` calls `stopWork` only for chat or tts, as before, and `stopUtilityWork` only when `utility` is in the kinds. The save-only branch is unchanged.
  - Production `stopUtilityWork` is its own dynamic-import chain with its own catch, not joined to the composer/tts `Promise.all`.
  - Tests: T4, T5, T5b and "save-only Stop".
- **I6. PASS.** `chatLive` gates the record, the speaker key, the count card, the count timer, the tick and the stream note. T13 passes after the fix.
- **I7. PASS.** No timer in `runKeepAlive.ts`; the release happens in the event or at the wait's start. T6 asserts `vi.getTimerCount() === 0`.

### Acceptance scenarios
- **Unit- or trace-covered:** A1, A2 (T1), A3 (T3), A4 (T4, T5, "both stop", T5b), A5 and A6 (T6, T7, T16), A7 (T6 hide and return), A8 (T8) and A9 (T14).
- **Device-only, not run here:** A5's real 10 s linger, OQ5 on a device, and DV rows 1-5.

### User waits
- The waits found are the approval card (`askToolApproval`, its only call site toolAuthorize.ts:686), the pre-send cap question, delete-oldest and the in-run cap question (whose budget waits through the same `whileAsking`). They are complete for the run path:
  - `alert*` grep: 0 hits under `process/mcp` and `process/utility`;
  - `getFolderConsent` is a read, not a dialog;
  - the run's `toolLoop` is passed by reference from `requestChatDataMain` to `callTool`, then `authorizeToolCall` and `decideToolCall` `info.toolLoop` (requests.ts:846 and 1142, anthropic.ts:1188, google.ts:856 and 1105, responses.ts:384, mcp.ts:411).

### Needs-you notice
- Posted only through `notifyReply`, gated by `mayPost`: the host-reported opt-in and enabled (replyNotifications.svelte.ts:206-216). Native checks again (ReplyNotifier.kt:64-68).
- Posted at the release (a wait begun while hidden, or a hide with `depth > 0`). Cancelled on visible, at the last wait end and at `finish`.
- No auto-approval path exists: the handle never touches the approval.

### No hidden service start
- `utility` begins only in `acquire()` while visible.
- `settled()` takes the hold only while the token is held, so the service is running (N4). A `save` begin while hidden therefore never starts the service.

## Deviations
1. `runSend` split into a wrapper and `runSendWith`: **sound**. The wrapper owns the handle and the `finally`; `shown.turn` is set right after the assistant turn is pushed; early refusals finish with no outcome.
2. The production handle factory lives in UC: **sound**. `runKeepAlive.ts` stays a pure, injectable leaf.
3. `assistantWorking` is optional with a `labels.working` fallback: **sound**. Production supplies it (KAS `startKeepAliveService`).
4. Locales: **done** by the translator. `localeParity` passes (my run, `src/lang`).
5. T7 through `toolLoop.onUserWait` with no end-to-end approval test: **adequate**. T9 plus the by-reference `toolLoop` chain I traced cover it (see the E4 naming nit).
6. T8 covers a subset: **adequate**. Read-only and every other `prepareSend` refusal return before `start()` on the same path; the stale refusal at UC:1291 is before `start()` too. The stale refusal at UC:1316 is after `start()`; see E7.
7. No outcome after a release: **consistent with the plan**. See E9.
8 to 10 (environment, line endings, the main-checkout incident): checked. The main checkout's `src/ts/process/inFlightWork.ts` is clean now (`git status`); its only `src` change in scope is a pre-existing `conversationModel.ts` edit, not this ticket's.

## AGENTS.md traps
- No `any`, and no lazy `unknown`, in production code.
- `DBState.db` is untouched.
- Comments state invariants and carry no repository line numbers (but see E5).
- Line endings:
  - The edited tracked files are CRLF in the working tree with CR = LF counts (toolAuthorize 749/749, KAS 878/878, UC 2071/2071, de 7271/7271, ko 7242/7242, and the rest).
  - The index is LF (`git ls-files --eol`: `i/lf w/crlf`) under `core.autocrlf=true`.
  - The 3 new files are LF only (CR = 0). `.gitattributes` has no `src/**` rule, so git stores them as LF in the index, the same as every other file. Acceptable.
  - `toolAuthorize.test.ts` keeps its original no-trailing-newline end.

## UI copy (8 locales, 3 keys, N5)

Structural checks:
- All 3 keys in all 8 locales, placed after `keepAliveWorking`.
- No interpolations, markup or CBS. The U+2026 ellipsis matches its siblings.
- `localeParity` passes (executed).

In-context review (en), answering the review questions:
- `keepAliveAssistantWorking` "Working on your request…":
  - The KAS v2 title when only `utility` is live, during a send or Compact now.
  - It states the outcome, sounds like an application and matches "Generating a reply…" and "Working…". Effective.
- `utilityNeedsYouTitle` "Waiting for you" and `utilityNeedsYouBody` "Open the app to answer and continue.":
  - A v1 `notify` with no content, by design: v1 has no public version.
  - One key covers three waits: the approval, the cap question and delete-oldest. "Answer and continue" is true for all three, and the remedy is stated.
  - No new caveat, no reassurance, American spelling.
  - The title is terse but conventional; I record no finding on the English.
  - After a process kill the body's "continue" is no longer true: the run shows as interrupted. That is the DV-5 path, an edge case; not a finding.
- Translations:
  - ja, es, vi, cn and zh-Hant are fine. cn uses 你 like the adjacent `replyNotificationsHelp` (cn.ts:619).
  - de: see E1. ko: see E2.
- N5: see E6.

## Tests and red-before-green

The coder emulated the base by disabling each fix in place. I replaced that with a real pre-fix-base run, so this question is settled by execution, not reasoning.
- Base snapshot: `git archive HEAD` (`src`, configs, `patches`, `version.json`; HEAD `src` equals `4de9325ef`), extracted to scratch, with a `node_modules` junction to the main checkout's. Only the new or changed test files were copied in.
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility/tests/utilityRunKeepAlive.svelte.test.ts` on the base: **12 failed, 3 passed** (exit 1).
  - Failing for the intended reason:
    - T1 streamed `[false]` vs `[true]`;
    - T1 workspace `live: false`;
    - T1b `[false]`;
    - in-app Stop outcome `null`;
    - T3 `[]` vs `[['utility']]`;
    - T7 and T7b notify count 0 or an empty trace (no `onUserWait` on the base);
    - T14 `[false]` and `[]`.
  - "a stopped run records the stopped outcome" fails on the base because `abortAllUtilityRuns` does not exist there (TypeError, so the turn is failed). That is the absent feature, not the outcome bookkeeping. The in-app Stop sibling covers the bookkeeping for the intended reason.
  - Passing: the 3 CGs (T3 visible no-hold, T8, T15).
- `src/ts/process/inFlightWork.test.ts` on the base: 1 failed, the new T11 (`takeRunOutcome` null).
- `keepAliveService.test.ts` and `toolAuthorize.test.ts` on the base: 8 failed.
  - KAS: T4, "both stop", T13 (see E3), "v1 stoppable" and T5.
  - toolAuthorize: all 3 #2195 tests (T9; there is no hook on the base).
  - T5b and the save-only Stop passed.
- Verdict on the method: the reproducers are genuine. The emulation was a fair proxy, and the real base run confirms it.

## Evidence (executed, this snapshot)
| Command (in the worktree unless noted) | Result |
|---|---|
| `node node_modules/vitest/vitest.mjs run` on runKeepAlive.test.ts, utilityRunKeepAlive.svelte.test.ts, keepAliveService.test.ts, inFlightWork.test.ts, mcp/tests/toolAuthorize.test.ts and `src/lang` | exit 0; 22 files, 555 tests passed |
| `… run src/ts/process/utility src/ts/process/mcp src/ts/process/tests/hiddenReplySaveGuard.svelte.test.ts src/ts/process/saveOnHide src/ts/process/tests/inFlightWork` | exit 1; 194/196 files passed. The 2 failures were `toolGrantsV2.test.ts` "(N) a read tool…" (an audit file was seen) and `toolPermission.test.ts` (a 20 s timeout) under full parallel load, in files this diff does not touch |
| the 2 files above alone | exit 0; 57/57 |
| `… run src/ts/process/mcp` | exit 0; 123 files, 3023 tests. I read the two failures as load flakes, not caused by the diff |
| `… run src/lib/Utility src/lib/UI/Home/HomeShell.utility… HomeShell.runCard… src/lib/UI/MainMenu.hybrid… src/ts/usage/usageCallSites.test.ts src/ts/android` | exit 0; 77 files, 1353 tests |
| `svelte-check --tsconfig ./tsconfig.json` (the `pnpm check` script; NODE_OPTIONS=--max-old-space-size=8192) | exit 0; `COMPLETED 11525 FILES 0 ERRORS 9 WARNINGS` (the warnings are tsconfig output-overwrite notices) |
| base snapshot runs (scratch) | as in the section above |
| `git status --short` after the runs | the same 17 M and 3 ?? files; nothing written by the runs |

Reasoning-only (not executed):
- the visible-start-at-the-visible-event risk on API 31+ (the residual named at Gate 1);
- native linger and foreground behavior (read from KeepAliveNotice.kt);
- the E8 window;
- all DV rows.

## Open items
- Before merge, editorial checklist items for the session: E1 to E5. The translator owns E1 and E2.
- E6 option (a) or a PR-body line; E7, E8 and E9 as PR-body lines (or E7's optional move).
- The mutation run's results (M1-M23) are not part of this review.
- Device rows DV-1 to DV-5 are pending (gating: merge, per the plan).

## Artifacts (scratch only, outside the repository)
All under `C:/Users/yor42/AppData/Local/Temp/risu-b715/s0/g2scratch/`:
- `targeted.txt`, `broad.txt`, `rerun2.txt`, `mcp.txt`, `ui.txt`, `check.txt`: run logs.
- `now.diff`: the current tracked diff.
- `base.tar`, `patches.tar`, `base/`: the extracted pre-fix snapshot. Its `node_modules` junction was removed (link only), so `base/` is safe to delete recursively.
- `base-red.txt`, `base-red2.txt`, `base-red2-reasons.txt`, `base-red3.txt`: the base-run logs.

No repository file, index or snapshot was written.
