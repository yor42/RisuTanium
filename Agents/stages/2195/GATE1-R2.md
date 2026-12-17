[EDITORIAL]

# Gate 1 r2: #2195 S0 plan r2 (Utility/Hybrid keep-alive), opus-reviewer, 2026-12-18

## Summary

- Scope: plan `C:/Users/yor42/AppData/Local/Temp/risu-b715/s0/plan-r2.md`, checked against the r1 verdict `gate1-r1.md` and read-only against worktree `C:/Projects/RisuAI/.claude/worktrees/s0`. `git rev-parse --short HEAD` gave `4de9325ef` (origin/main `4de9325ef39f…`), and `git status --short` was empty. No LSP calls, no repository writes, no tests or mutants run (Gate 1).
- Changed contracts reviewed:
  1. Durability and commit order of the Utility/Hybrid settle save. The hold is taken before the run token ends, the same order as `hiddenReplySaveGuard.ts` for chat.
  2. The Android `dataSync` keep-alive lifecycle that `inFlightWork.ts` and `keepAliveService.ts` drive.
- All three r1 SUBSTANTIVE findings are RESOLVED, and so are all ten r1 editorial items.
- F1's new mechanism checks out in source: the release is synchronous, and the native `stopAfterWithOutcome` linger is the bound. The F2 `chatLive` gate covers every chat-record path. The F3 separate `stopUtilityWork` keeps a chat-only Stop away from Utility runs.
- No new SUBSTANTIVE finding. The plan is ready for implementation once the five EDITORIAL corrections below are folded in. None of them changes the accepted behaviour; N3 and N4 pin down wording that a coder could otherwise implement wrongly.

## Findings (new in round 2)

### N1. EDITORIAL: OQ5 and the Tab S9 item are ruled, but the plan still shows them as open
- The header (line 1) still reads "OPEN PRODUCT QUESTIONS".
- "Open items" lists OQ5 as a "New product question".
- A7 says "Per OQ5 (recommended)".
- "For the Orchestrator" still asks whether to request a Tab S9 row.
- The binding rulings in the brief settle both: OQ5 posts needs-you at the release and removes it on return (option (a)), and the device rows are Note 9 only, with no Tab S9.
- Fix: record OQ5 (a) and the no-Tab-S9 ruling as ruled, change the status line, and drop "(recommended)" from A7. The plan's mechanism already matches both rulings.
- Follow-up class: known-limitation (plan wording only).

### N2. EDITORIAL: the failure-table row "Notification Stop during a pre-send question" no longer applies after the E9 fix
- With E9, `handle.start()` runs after `prepareSend` and the stale check (Stage 2; `utilityConversation.svelte.ts:1229-1233`). The pre-send questions are at `:1142` and `:1192`, inside `prepareSend`. While they are pending the run holds no `utility` token, so there is no Utility card and no Utility Stop to tap.
- The row's claim "the card stays on Stopping… until the release ends it as Stopped" describes r1's begin-at-admission design.
- Fix: replace the row with "no `utility` token exists during a pre-send question, so no Utility card or Stop is shown. Hidden, needs-you is posted (OQ2). A Stop on another card follows I5." E1's disposition stays ADDRESSED.
- Follow-up class: known-limitation (plan wording).

### N3. EDITORIAL: the handle's visibility subscription must start when the handle is created, not at `start()`, and T7b must cover a hide after the question opens
- Why it matters: a pre-send question opens synchronously on the visible tap. `prepareSend` has no await before `:1142`, and `runSend` reaches `prepareSend` directly after the busy check (`:1213-1219`). So the realistic OQ2 pre-send case is a hide during an open question, not a question that begins while hidden.
- The plan creates the handle "right after the busy check" and states the visibility rule without a condition. Read together, that implies a subscription at creation, but the plan never says so.
- Failure scenario if a coder subscribes inside `start()`:
  - A HOME press during the delete-oldest or pre-send cap question posts no needs-you notice, which fails OQ2.
  - T7b as written ("hidden while the pre-send cap question … pending") can be implemented by setting `hidden` before the send. That exercises only the wait-start path and passes on the defect.
- Fix:
  - Stage 2: "`onVisibility` is subscribed in `createRunKeepAlive`; `finish` unsubscribes."
  - T7b: dispatch `visibilitychange` to `hidden` after the question promise is pending, and before `start()`.
  - Add mutant M24 "subscribe in `start()`", killed by T7b and the matching T6 assertion.
- Follow-up class: known-limitation (plan and test wording; no behaviour change from the plan's intent).

### N4. EDITORIAL: specify what `settled(wrote)` does while the handle is released, and consider dropping `wrote`
- The plan says `settled` calls `holdSave()` "while the token is still held", but it does not say what happens when no token is held at the settle. That happens when a wait ended while hidden. In source this is nearly unreachable: while released and hidden, the only abort paths are visible actions (`stopUtility` `:1705-1709`, New `:1849-1856`, delete `:1966`, `:1983`), and the approval and in-run cap questions resolve only from the UI or the run signal (`toolApproval.ts:114-129`, `utilityConversation.svelte.ts:1437`).
- A `holdSave()` with no token would begin `save` while hidden, which is the hidden-start pattern that I3 avoids (`KeepAliveBridge.kt:103-116`; page `running` set before the host answers, `keepAliveService.ts:584-589`).
- Fix: state "`settled` holds only while the handle's token is held; a released handle takes no hold (it already let the service go at the release)". Optionally drop the `wrote` argument. `hold()` already returns when `committed >= marks` or saving stopped (`hiddenReplySaveGuard.ts:110-117`), so calling it whenever hidden and held also covers the run's earlier mid-run writes (usage at `:696-708`, compaction at `:717-722`) without a separate flag. That makes M3 and T3 simpler, not weaker.
- Follow-up class: known-limitation (plan wording).

### N5. EDITORIAL (copy, for Gate 2): the closing-card titles that a Utility outcome reuses read as chat copy
- A `utility` end that records `failed` closes with `keepAliveFailed` "Reply failed" and "Open the app to see why." (`en.ts:645-646`, via `closingPayload`, `keepAliveService.ts:540-549`).
- A Stop with a chat and a run both live records two ends and closes with "{count} replies stopped" (`en.ts:651`, `inFlightWork.ts:182-195`).
- `compactUtilityNow` would also post "Reply failed" for a failed summary (Stage 2: `finish(… failed ? 'failed' …)`).
- Not a defect in the mechanism. Fix: name it in the Gate 2 ui-copy review, or finish a failed `/compact` with no outcome ("Finishing up…"). The choice is copy, not contract.
- Follow-up class: known-limitation.

## Round 1 findings: status

| r1 | Status | Evidence (source at `4de9325ef`) |
|---|---|---|
| F1 page timer while hidden | RESOLVED | Plan Stage 2 has no `schedule` dependency. The release is synchronous at a hidden wait start or at a hide during a wait (I7). The native bound exists: `stopAfterWithOutcome` cancels and re-posts `delayedStop` on the main handler (`KeepAliveBridge.kt:133-150`), clamped to 60 s (`:185`). Only a successful `startState` drops it (`:103-116`). The page sends it at the all-ended sync (`keepAliveService.ts:622-639`, `KEEP_ALIVE_LINGER_MS = 10000` at `:77`). A visible re-acquire therefore cancels a pending stop within the linger. T6 and T7 run with timers never advanced; M6 and M7 target this. |
| F2 Utility card names the last chat | RESOLVED | Every chat-record read for `generating` is gated: `livePayload` `:490-491`, `liveSpeakerKey` `:434`, `onAvatarWarmed` `:438-447`, the count timer `:596-600`, `onCountTick` `:603-613` and the `count` note `:694-701`. `isCountCard` (`:425-426`) cannot trip with only `utility`, because `inFlightChatCount` counts only `chat` (`inFlightWork.ts:167-175`). `countText(null)` gives `''` (`:477-478`). T13 and M19 cover the gap. |
| F3 chat-only Stop aborts Utility runs | RESOLVED | `stopUtilityWork` is a separate dependency, called only when `utility` is in the kinds. `stopWork` (`:837-847`) is unchanged. T5b (compatibility guard; it passes pre-fix because nothing aborts Utility runs) plus a KAS unit check kill M17 in both forms. `abortAllUtilityRuns` over `liveRuns` (`utilityRuns.svelte.ts:18-40`) is safe on the `utility` branch, because there is at most one non-aborted run (busy guards `:1213`, `:1782`; New and open abort it, `:1849-1856`). |
| E1 Stop with no run, Stopping timeout | RESOLVED, but the row is stale | See N2. |
| E2 end throws in `finally` | RESOLVED | Guarded start and guarded end around `toolAuthorize.ts:677`. T9 extended; M21 added. |
| E3 `turn` scope, settle throws | RESOLVED | Hoisted `let turn` (declared at `:1308` today). T15 and M16. |
| E4 begin while hidden after a wait | RESOLVED | The I3 invariant and the stays-released rule; T6 and M20. |
| E5 Note 9 API 29 limits | RESOLVED | DV-2 relabelled non-discriminating. T1b covers M1. The Tab S9 open item is overtaken by the ruling (N1). |
| E6 own import chain | RESOLVED | Production `stopUtilityWork` is its own `import().then().catch()`. |
| E7 `/compact` | RESOLVED | In scope. The handle starts after `startUtilityRun` (`:1807`), before the first await (`:1822`). The settle is `storeCompaction` (`:717-722`). T14 and M22. |
| E8 OAuth residual | RESOLVED | `oauth: 'off'` at `runServerTools.ts:369` and `workspaceStdio.ts:190`. `mcplib.ts:723-724` throws before any consent. |
| E9 refusals start the service | RESOLVED | `start()` runs after the stale check. T8 (a compatibility guard, honestly labelled) and M18. |
| E10 OQ1-OQ4 status | RESOLVED | Recorded as ruled. (N1 is the same issue for OQ5.) |

## Rebuttals from the previous round

- None. Plan r2 accepts every r1 finding; it rebuts none.

## Ruling coverage (binding rulings in the brief)

| Ruling | Plan r2 | Status |
|---|---|---|
| Q-B1: the whole run including the settle save; registration begins while visible | `start()` in the wait-free stretch `:1227-1233`. `settled` before `finish`. I1, I2, T1, T1b, T3, T14 | Covered |
| Q-B2: a hidden wait releases after a short bound; needs-you; never auto-approve; the card stays pending | Synchronous release, 10 s native linger as the bound. The hook only brackets the await (I4). T7, T9 | Covered |
| Notification Stop stops Utility/Hybrid (`stopped`) | `stopUtilityWork`; IFW records the `utility` outcome (T11) | Covered |
| OQ1: gated on Reply notifications, no Kotlin | `notifyReply` → `mayPost` (`replyNotifications.svelte.ts:206-216`). Native `notify` re-checks the opt-in and enabled state (`ReplyNotifier.kt:64-68`). The launch-intent tap needs no Kotlin (`:80-85`) | Covered |
| OQ2: every user wait releases | Approval `:677`, in-run cap `:1437`, pre-send cap `:1142`, delete-oldest `:1192` | Covered. See N3 for the hide-during-pre-send test |
| OQ3: own title key, 7 locales in the same PR | Stage 3 | Covered |
| OQ4: Home card as a follow-up | Out of scope | Covered |
| OQ5: posted at the release, removed on return | Mechanism = option (a) | Covered. The text still says open (N1) |
| Device rows: Note 9 only, no Tab S9 | DV-1 to DV-5 on the Note 9 | Covered. Drop the Tab S9 open item (N1) |

## Evidence (source reads at `4de9325ef`; reasoning unless stated)

Premises I re-verified:
- **C1, the native linger.**
  - `KeepAliveBridge.kt:34-45`: `delayedStop` runs off the page.
  - `:103-116`: `startState` drops a pending stop only after a successful launch.
  - `:133-150`: `stopAfterWithOutcome` applies the outcome and schedules the stop.
  - `:185`: the 60 s cap.
  - `KeepAliveNotice.kt:282-285`: `endWanted` ends at once only when in the foreground, not stopping, closed and neutral.
  - `:291-301`: the Stopping timer is armed only in the foreground.
  - CONFIRMED.
- **C2, the record leak paths.**
  - `keepAliveService.ts:376-394` (`lastChat` is never cleared).
  - `:429-447`, `:482-522`, `:575-613`, `:685-702`.
  - CONFIRMED. All of them are listed in Stage 1.
- **C3, Stop.**
  - `:705-716` is `stopHook`.
  - `:837-847` is the production `stopWork` `Promise.all`.
  - CONFIRMED.
- **C4, refusals and run callers.**
  - `prepareSend` `:1041-1201`: the refusals `:1048-1137` come before the first await at `:1142`.
  - The `/compact` refusal is at `:1782`, the run start at `:1807`, and `storeCompaction` at `:717-722`.
  - `startUtilityRun` has two non-test callers, `:1348` and `:1807` (Grep `startUtilityRun\(` over non-test `src`, COMPLETE).
  - `runSend` has two callers, `sendUtility` `:1209` and `continueUtility` `:1701`. The UI reaches only those and `compactUtilityNow` (`UtilityScreen.svelte:152, 203, 249, 279, 298`). COMPLETE for non-test `src`.
  - CONFIRMED.
- **C5, at most one non-aborted run.** Busy guards `:1213`, `:1782`; `stopUtility` `:1705-1709`; New `:1849-1856` calls `stopUtility`. CONFIRMED for New. Open-other was not re-read past `:1900` (INHERITED, research 1.1).
- **I2, the commit order.**
  - `settleAssistantTurn` calls `requestSaveNow()` (`conversationStore.ts:355-374`). Production hooks wire it to the global `requestSaveNow` (`globalApi.svelte.ts:188`).
  - `hold()` reads the mark count, then begins `save` synchronously (`hiddenReplySaveGuard.ts:110-139`).
  - A `save` begin into a non-empty set keeps `chatEnds` (`inFlightWork.ts:96-98`). So a stopped run's outcome survives `[utility, save] → [save]`, and the Stopped card shows at the final all-ended sync.
  - The chat precedent: `saveOnHide.ts:147-156`.
  - CONFIRMED.
- **No other in-flight token keeps the service up during a hidden approval wait.** Non-test `beginInFlight(` and `withInFlight(` callers: `globalApi.svelte.ts:1612` (save redo), `:1839` (`request`, per fetch), `hiddenReplySaveGuard.ts:157`, `index.svelte.ts:479` (chat), plus `busyActions`, embed, image, tts and translate sites. None is held by a Utility run across an approval await. COMPLETE for that pattern over non-test `src`. So F1's release actually lets the service go.
- **IFW outcome keying.** Every non-chat entry already gets a unique untargeted key (`inFlightWork.ts:92-95`, `:66-68`). Extending the `kind === 'chat'` branch at `:111-117` to `utility` gives `{stopped, target null, count 1}` (T11). CONFIRMED.
- **Needs-you channel.**
  - `notifyReply` and `cancelReplyNotification` (`replyNotifications.svelte.ts:211-216`, `:253-258`); a key of up to 200 characters (`:62`, `:96-98`).
  - Native `notify` uses the key as the tag and sets the launch intent as the content intent (`ReplyNotifier.kt:64-90`).
  - CONFIRMED.
- **OAuth.** `mcplib.ts:723-724` throws when `oauthMode === 'off'`. CONFIRMED.
- **Test seams.**
  - The UC harness mocks the tokenizer (`hybridSend.svelte.test.ts:36`) and the context window (`:32-35`). T1b is feasible: `estimatePrompt` is the first await after the stale check when a window is set, at `:1546-1548`.
  - The approval path is driven from a mocked request through the real `authorizeToolCall` with `askToolApproval` mocked (`allowanceRun.svelte.test.ts:27-39, 80`). T2 and T7 are feasible.
- **Test labels.**
  - Regression reproducers that are red on `4de9325ef` for the intended defect: T1, T1b, T2, T3, T4, T5, T7, T7b, T11 and T14. With no `utility` kind, there is no token, no hold and no notice, `host.stop` is called, and the outcome is `null` (reasoning; not executed).
  - Compatibility guards that pass before and after, labelled so: T5b, T8, T9, T13, T15 and T16.

Commands run (read-only):
- `git rev-parse --short HEAD`, `git status --short` and `git log -1 --format=%H origin/main` in the worktree s0.
- Read and Grep over the files cited above.
- No tests, `pnpm check` or mutants (Gate 1).

## Simpler path (advisory, MC-777)

- The r1 simplification is in: the native linger replaced the page timer, and that removed the frozen-timer failure class.
- What remains is structural and about minimal: one run-owned handle with a depth counter and a released state, a KAS kind mapping with a `chatLive` gate, and a separate Stop dependency.
- One small further reduction (N4): drop the `wrote` flag and let `hold()`'s own no-op guard decide. That removes one branch and also covers the run's mid-run writes.
- No bounded rewrite is indicated.

## Open items

- Fold N1 to N4 into the plan before Stage 2. They do not need another Gate 1 round: they are wording and test-specification corrections to accepted behaviour. The Orchestrator may check the folded text against this list.
- N5 goes to the Gate 2 ui-copy review.
- Residual risk, not a finding: the re-acquire calls `startState` from the `visibilitychange`→visible event. On API 31+ that relies on the app counting as foreground at that event. It is a new call site, but the same platform condition as any visible begin. Per the binding ruling there is no Tab S9 row, so this rests on reasoning plus the existing `KeepAliveBridge` refusal handling.
- Round count: round 2. One SUBSTANTIVE rejection so far (r1); this round is EDITORIAL, which neither counts nor breaks the streak.

## Artifacts

- This file only. No scratch files, no repository writes.
