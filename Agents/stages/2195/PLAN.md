STATUS: FINAL (Gate 1 r2 [EDITORIAL], N1-N4 folded by the session 2026-12-18; N5 goes to the Gate 2 ui-copy review)

# #2195 S0 plan r2: Utility/Hybrid runs keep the Android app alive (designer, 2026-12-18)

Revision of `plan-r1.md` after Gate 1 r1 [REJECT] (`gate1-r1.md`). Base: worktree `.claude/worktrees/s0`, HEAD `4de9325ef`, clean. Read-only; no LSP. Abbreviations: `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`, `KAS` = `src/ts/android/keepAliveService.ts`, `IFW` = `src/ts/process/inFlightWork.ts`. Line numbers are at `4de9325ef`. The trace T1-T7 of r1 still holds except where this file corrects it; it is restated only where it changed.

## Summary

- The plan in brief:
  - One keep-alive handle per Utility/Hybrid run (a send or `/compact`).
  - It begins its `utility` token in the synchronous stretch after `prepareSend`, where the page is visible, and never begins one while hidden.
  - It holds the token through the settle write. When the page is hidden, it takes the existing save hold before the token ends.
- **F1 fix.** No page timer. A user wait that begins while hidden, or a hide during a wait, ends the token at once and posts the needs-you notice at once. The bound is then the native linger that already exists: `stopAfterWithOutcome(10000)` runs on the native main handler, and a visible re-acquire cancels it with `startState` (`KeepAliveBridge.kt:108-110, 133-139`).
- **F2 fix.** A Utility-only card carries no chat record: no identity, avatar, target or count.
- **F3 fix.** A separate `stopUtilityWork` dependency runs only when `utility` is in the kinds at the tap.
- **OQ1-OQ4.** Ruled by the maintainer and recorded below. The OQ1 premise (no Kotlin) still holds under the F1 route.
- **OQ5 (ruled 2026-12-18: post at the release).** The F1 route posts needs-you on the hide itself, so a short hide shows the notice and the return removes it. That changes r1's A7, so the maintainer is asked.
- Tier 2 critical, one PR, no Kotlin, no persisted-format change.

## Requirements and scope

- R1. Q-B1. A Utility/Hybrid run, streamed or not, holds the keep-alive until its settled write's save commit. A `/compact` run is included too (E7). The registration begins while the app is visible.
- R2. The notification Stop aborts the Utility/Hybrid run when the card it taps carries `utility` work (turn `stopped`, same as the in-app Stop). A Stop that carries only chat or speech work is unchanged (I5).
- R3. Q-B2 with OQ2. Every user wait is covered: tool approval, the in-run token cap, the pre-send cap and delete-oldest. While hidden, a wait releases the run's token and posts needs-you. The native 10 s linger is the bound. A card is never answered by the release, and stays pending. On becoming visible, the notice is cancelled and the token re-acquired. An approved run continues held through R1.
- R4. OQ1. Needs-you goes through `notifyReply`, so it is gated by the Reply notifications switch (`replyNotifications.svelte.ts:206-216`, `ReplyNotifier.kt:64-68`). It is cancelled when the page becomes visible, when the wait ends and when the run ends.

Out of scope:
- Quick Chat (S3).
- Iris.
- A completion notice for Utility/Hybrid.
- Resume after process death.
- The Hybrid Home run card. OQ4 ruled it a Tier 1 follow-up.
- The stdio consent (desktop only). The OAuth consent is not reachable in a run: the clients are built with `oauth: 'off'` (`runServerTools.ts:369`, `mcplib.ts:723`; E8). So nothing remains as a residual there.

## Approach and stages

### Sizing
- **Mechanism.** One new in-flight kind and one run-owned token. It feeds the existing page keep-alive consumer and native linger.
- **Subsystems.** In-flight registry, KAS, the Utility send and compact paths, the authorization wait hook, and the locale strings.
- **Stages.** Three stages in one PR. Stage 3 copy uses the OQ3 key under the translator rule (MC-058).
- **Review.** Tier 2 critical: the settle-save order and the service lifecycle change. Opus-reviewer is required. A senior-advisor challenge is optional (cheap to reverse); the Orchestrator decides.

### Trace corrections and additions (REOPENED at 4de9325ef)
- C1. The native linger is the release bound and runs off the page:
  - The all-ended sync sends `stopAfterWithOutcome(lingerMs, json)` (`KAS:622-639`).
  - Native posts the delayed stop on its main handler, clamped to 60 s (`KeepAliveBridge.kt:133-150, 185`).
  - A successful start cancels it (`:108-110`).
  - In the foreground, native ends a neutral closed service at once (`KeepAliveNotice.kt:282-285`).
- C2. The record leaks across the card:
  - `livePayload` uses `lastChat` for every `generating` state (`KAS:490-491`), and `lastChat` survives the chat's end (`KAS:376-394`).
  - The avatar push and the count tick also key on `generating` (`KAS:434, 438-447, 596-613, 694-701`).
- C3. Stop: `stopHook` calls `stopWork` for chat/tts (`KAS:705-709`). The production `stopWork` is a single `Promise.all` over composer and tts (`KAS:837-847`).
- C4. Visibility and runs:
  - Native arms its 10 s Stopping timeout only in the foreground (`KeepAliveNotice.kt:287-301`).
  - `prepareSend` has no await before the pre-send cap question (`UC:1041-1141`; first await `UC:1142`), so its refusals at `UC:1049-1136` are synchronous.
  - `/compact` starts a run at `UC:1807`, is refused while a run is live (`UC:1782`), and stores through `storeCompaction` (`UC:717-722`).
  - `startUtilityRun` callers: `UC:1348` and `UC:1807` only (grep, COMPLETE for non-test `src`).
- C5. At most one non-aborted run exists, because of the busy guards at `UC:1213` and `UC:1782`. Opening another conversation or New aborts the old run (research 1.1, INHERITED). So "abort every live run" equals "abort the run".

### Stage 1: registry kind and keep-alive consumer
- `IFW`: kind `utility`. Its `stopped` and `failed` ends are recorded like `chat`'s, under an untargeted key.
- `KAS`:
  - `stateOf`: `chat` → `generating`. Then `utility` → `generating`. Then tts and the rest as today.
  - Define `chatLive = kinds.includes('chat')`. Wherever the code reads a chat record for `generating`, it now requires `chatLive`: `livePayload` (record `lastChat` only when `chatLive`, else `null`; identity, target and count text empty), `liveSpeakerKey`, the count timer in `pushLive`, `onCountTick` and the `count` stream note.
  - Title: the chat path when `chatLive`, else the new `keepAliveAssistantWorking`.
  - `startedAt` = `since('chat') ?? since('utility')`.
  - The closing notice is unchanged.
- `KAS` Stop:
  - New optional dependency `stopUtilityWork?: () => void`.
  - `stopHook`: if chat or tts is live, call `stopWork()`; if `utility` is live, call `stopUtilityWork?.()`; if either ran, return. Otherwise the existing `save`-only and service-stop branches.
  - Production `stopUtilityWork` is its own chain, `import('../process/utility/utilityRuns.svelte').then(m => m.abortAllUtilityRuns())` with its own catch, and is not joined to the composer/tts `Promise.all` (E6).
  - Same mapping in the v1 `noticeFor`.
- `utilityRuns.svelte.ts`: `abortAllUtilityRuns(): number`.

### Stage 2: the run handle (no timers) and its wiring
- New `src/ts/process/utility/runKeepAlive.ts`: `createRunKeepAlive(deps)`.
  - Dependencies: `begin` (production `beginInFlight('utility')`), `isHidden`, `onVisibility`, `holdSave` (production `holdHiddenReplySave`), `notifyNeedsYou`, `cancelNeedsYou` (production `notifyReply` / `cancelReplyNotification` with the key `utility:needs-you`, `silent` false). There is no `schedule` dependency.
  - State: `wants` (from `start()` to `finish()`), `token | null`, `depth` (open waits), `noticeUp`. Invariant: a token is begun only while visible, `wants` is set, and `depth === 0` or the page is visible. One token per handle at most.
  - `start()`: sets `wants`; begins the token if visible, else stays released.
  - `wait(): () => void` (depth counted; the end is idempotent):
    - On begin while hidden: end the token if held, and post the notice.
    - Valid before `start()`, for the pre-send questions: it posts the notice only.
    - On the last end: cancel the notice; begin again only if visible and `wants`. While hidden, it stays released (E4).
  - Visibility:
    - Hidden with `depth > 0`: end the token and post the notice.
    - Visible: cancel the notice; begin the token if `wants` and none is held.
  - `settled()`: when hidden and the handle's token is held, calls `holdSave()` (it returns at once when every mark has committed, so it also covers the run's earlier mid-run writes). A released handle takes no hold: it already let the service go at the release, and a hold would begin `save` while hidden (Gate 1 r2 N4).
  - The visibility subscription starts when the handle is created, not at `start()`: a pre-send question opens on the visible tap, so the realistic OQ2 case is a hide while it is open (Gate 1 r2 N3; T7b covers a hide after the question opens).
  - `finish(outcome?)`: ends the token with the outcome, cancels the notice and unsubscribes. Idempotent.
- UC `runSend`:
  - Create the handle right after the busy check. Hoist `let turn: UtilityTurn | null = null` (E3). Wrap the rest in `try {…} finally { handle.finish(outcomeOf(turn)) }`.
  - Call `handle.start()` right after the stale check (`UC:1229-1233`), in the stretch that `UC:1227` documents as wait-free. Refusals inside `prepareSend` therefore never start the service (E9).
  - The pre-send `confirmCap` and `confirmDeleteOldest` (`UC:1142`, `:1192`), the in-run `confirmCap` (`UC:1437`) and `toolLoop.onUserWait = handle.wait` all go through `handle.wait()`.
  - The outer `finally` runs `handle.settled()` inside the `try` (no `wrote` flag, N4).
- UC `compactUtilityNow`: the handle is created, and `start()` called, right after `startUtilityRun` (`UC:1807`, before its first await). In its `finally`: `settled()`, then `finish(aborted ? 'stopped' : failed ? 'failed' : undefined)`. No waits.
- `toolLoop.ts`: optional `onUserWait?: () => () => void`, set only by a run owner.
- `toolAuthorize.ts:677`:
  - The start is a guarded call: `let endWait: (() => void) | undefined; try { endWait = info.toolLoop?.onUserWait?.() } catch {}`.
  - The `await askToolApproval` runs in a `try` whose `finally` calls `try { endWait?.() } catch {}` (E2).
  - The decision is not read, changed or delayed by the hook.

### Stage 3: copy (OQ3 ruled)
- `en.ts`: `keepAliveAssistantWorking` "Working on your request…", `utilityNeedsYouTitle` "Waiting for you", `utilityNeedsYouBody` "Open the app to answer and continue." The copy is generic, with no conversation title or content: v1 `notify` has no public version.
- The 7 locales come from the translator in the same PR, and `localeParity` passes (MC-058). The ui-copy review runs at Gate 2.

## Expected files

- Changed:
  - `src/ts/process/inFlightWork.ts`
  - `src/ts/android/keepAliveService.ts`
  - `src/ts/process/utility/utilityRuns.svelte.ts`
  - `src/ts/process/utility/utilityConversation.svelte.ts`
  - `src/ts/process/request/toolLoop.ts`
  - `src/ts/process/mcp/toolAuthorize.ts`
  - `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`
- New: `src/ts/process/utility/runKeepAlive.ts`.
- Tests:
  - new `src/ts/process/utility/tests/runKeepAlive.test.ts`
  - new `src/ts/process/utility/tests/utilityRunKeepAlive.svelte.test.ts`, on the existing harness with `requestChatDataMain` mocked (`hybridSend.svelte.test.ts:27`)
  - additions to the KAS, IFW and toolAuthorize suites
- Kotlin: none.

## Invariants and compatibility

- I1. Every exit of `runSend` and `compactUtilityNow` after the handle exists reaches `finish` once. A refusal inside `prepareSend` begins no token.
- I2. When hidden and the settle wrote, the `save` hold begins before the run token ends. The registry goes from `[utility, save]` to `[save]`, with no all-ended sync in between (Gate 1 evidence confirmed this order).
- I3. One `utility` token per handle at most, and none begun while hidden.
- I4. The wait hook never changes a decision, including when its start or its end throws.
- I5. A Stop with no `utility` in the kinds aborts no Utility run. A Stop with only `save` in the kinds is still ignored. The chat card payload is unchanged.
- I6. A Utility-only card carries `identity`, `target` and `avatar` null and an empty `text`, and runs no count timer.
- I7. The release depends on no page timer: it happens synchronously in the hide event or at the wait's start.
- Compatibility:
  - No persisted data, store2 unit, `.bin` or `.rtb` change. MC-175, MC-223 and MC-350 are untouched.
  - The native wire is unchanged (`generating` state with a free title).
  - Web, desktop and old hosts: the token is inert and `mayPost` is false.

## Acceptance scenarios

- A1. A streamed Hybrid run, hidden throughout, keeps the service up, and the turn is stored after the commit.
- A2. A non-streamed run with a gap of more than 10 s between requests while hidden keeps the service up.
- A3. A run that ends hidden: the hold is taken before the token ends, and "Reply ready…" shows until the commit.
- A4. The notification Stop on a card that carries the run:
  - The run aborts, the turn is `stopped` with its partial text, and the card reads Stopped.
  - With a chat live as well, both stop.
  - A chat-only Stop while a released run waits leaves the run waiting.
- A5. Hidden with a wait pending:
  - The token is released at the hide and needs-you is posted at once (switch on).
  - The service stops after the 10 s native linger.
  - The card stays pending and no tool runs.
- A6. On return: the notice is cancelled and the token re-acquired. If that happens within the linger, the pending stop is cancelled. After approval, the run continues held to A3.
- A7. A hide shorter than the linger: the service never stops. Per OQ5 (ruled), the notice is posted at the hide and removed at the return.
- A8. Refusals in `prepareSend` (busy, read-only, preset gone, and the rest) never start the service.
- A9. `/compact` hidden: the token is held through the stored compaction's commit.

### Failure scenarios
| Scenario | Required outcome | Test |
|---|---|---|
| Token leak | finish on every exit; settle throws too | T8, T15 |
| Double registration or hidden begin | one token, none while hidden | T6 |
| Run ends before the save commit | hold before end | T3 |
| Stop races the settle | same as r1. A Stop in the `UC:1665` await window aborts nothing; the card may read Stopped on a done turn (chat parity, disclosed) | T4 |
| Notification Stop during a pre-send question | no `utility` token exists during a pre-send question, so no Utility card or Stop is shown. Hidden, needs-you is posted (OQ2). A Stop on another card follows I5 (Gate 1 r2 N2). |
| Budget `onTimeout` | the run continues without keep-alive and does not restart while hidden (chat parity) | T10 |
| Release, then return | re-acquire; within the linger the delayed stop is cancelled | T6, T16 |
| Wait ends while released and hidden | stays released, no begin | T6 |
| Process kill while released | the user turn is kept and shows as interrupted; no tool ran | DV-5 |

## Required tests

All regression reproducers are DESIGNED, NOT DEMONSTRATED. Pre-fix base: `4de9325ef`.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1, A2: kinds non-empty while the mocked request is pending (streamed and workspace) | regression reproducer | `inFlightKinds()` is `[]` | UC harness, real IFW |
| T1b | visible start (kills M1): the first awaited dependency after the stale check (tokenizer mock, `hybridSend.svelte.test.ts:36`) flips `visibilityState` to `hidden`; the token is still live during the request | regression reproducer | `[]` | UC harness |
| T2 | a gap during a visible approval wait: kinds non-empty | regression reproducer | `[]` | workspace harness |
| T3 | A3 order: hidden, `holdHiddenReplySave` spied, called while `utility` is live | regression reproducer | spy never called | `vi.mock` of `hiddenReplySaveGuard` |
| T4 | KAS: `utility`-only, `stopHook` calls `stopUtilityWork` and not `host.stop`; state `generating`, `stopLabel` non-empty | regression reproducer | `host.stop` called | KAS fake host |
| T5 | wiring: `startKeepAliveService` (transport and host mocked), a live run with a token, Stop: the signal is aborted and the turn ends `stopped` | regression reproducer | not aborted | KAS suite mocks |
| T5b | F3: `startKeepAliveService` with `chat` live and a registered run whose handle is released (no `utility` token); Stop calls `abortChat` and leaves the run's signal unaborted. Plus a KAS unit check: chat-only kinds never call `stopUtilityWork` | compatibility guard (passes pre-fix: nothing aborts Utility runs); kills M17 | passes before and after | as T5 |
| T6 | handle unit, fake timers never advanced: release at a hidden wait start and at a hide during a wait; notice at once; no begin while hidden; one token; re-acquire on visible; notice cancelled on visible, wait end and finish; a wait before `start` posts only; finish idempotent | diagnostic (new module); kills M6-M9, M11, M20 | n/a | injected deps |
| T7 | A5 integration: hidden, approval pending, no timer advanced. The token is gone, `notifyReply` spy called with `utility:needs-you`, the approval is unresolved and the executor not called | regression reproducer (notice); compatibility guard (no auto-approve) | `notifyReply` never called | workspace harness, `replyNotifications` spied |
| T7b | OQ2: hidden while the pre-send cap question, then the in-run cap question, are pending: `notifyReply` called each time | regression reproducer | never called | `setUtilityPrompts` stubs, `tokenCap.svelte.test.ts` style |
| T8 | leak and E9: busy, read-only, stale and a throwing `prepareSend`: kinds empty afterwards and no `utility` begin observed (`subscribeInFlight` log) | compatibility guard (passes before and after); kills M12, M18 | passes before and after | UC harness |
| T9 | I4: `onUserWait` whose start throws, and one whose end throws; decision identical for allow, deny and abort; end called once | compatibility guard; kills M10, M15, M21 | passes before and after | toolAuthorize suite stubs |
| T10 | existing KAS, IFW, hiddenReplySaveGuard, saveOnHide, UC and toolAuthorize suites unchanged | compatibility guard | passes before and after | existing |
| T11 | a `utility` end `stopped` gives `takeRunOutcome()` `{stopped, count 1}` | regression reproducer | `null` | IFW suite |
| T12 | `localeParity` | compatibility guard | n/a | existing |
| T13 | F2: a chat begins and ends, then `utility`-only. Payload `identity`, `target`, `avatar` null and `text` `''`; no `updateState` from the tick over 3 s of fake time | compatibility guard (on the base `utility` maps to `working`, which already has no record); kills M19 | passes before and after | KAS fake host |
| T14 | A9: `compactUtilityNow` with the summary request pending: kinds non-empty | regression reproducer | `[]` | `compaction.svelte.test.ts` harness |
| T15 | `settleAssistantTurn` throws: kinds empty afterwards | compatibility guard; kills M16 | passes before and after | UC harness |
| T16 | F1 bound: the last token ends → `stopAfterWithOutcome(10000, …)`; the next begin → `startState` | compatibility guard (existing behaviour the release relies on) | passes before and after | KAS fake v2 host |

### Device rows (Note 9 only, synthetic data; never the Fold 7)
Common setup is as r1:
- leases, the reset helper, adbg with the own ports, the r3 STOP rules, Wi-Fi off read back;
- a scripted mock on an own port through `reverse`;
- `pm clear` allowed;
- under 5 MB of data and 20 minutes per row; gating: merge.

E5: the Note 9 runs API 29 (`Roadmap-closed-2026-10-24.md:3458`). It cannot show the API 31+ hidden-start refusal or the API 35 `onTimeout`, so no row discriminates M1. T1b covers M1.

| Row | What | PASS if |
|---|---|---|
| DV-1 | Hybrid streamed, 120 s; HOME at 5 s, screen off at 10 s | the service is up at 60 s and 110 s; title "Working on your request…" with Stop and no character name or avatar; after relaunch the turn holds the full text |
| DV-2 | Utility with a workspace, non-streamed, hidden | demonstration only, non-discriminating (E5): the service stays up and the turn is stored; T2 carries the gap |
| DV-3a | workspace run, `edit_file` card, HOME (reply notifications on) | needs-you at once; the service gone after about 10 s; the file unchanged. Tap the notice: the card is pending, the notice gone, the service back. Approve: done, stored after relaunch |
| DV-3b | as 3a with reply notifications off | release as in 3a, no notice |
| DV-3c | as 3a, HOME for 5 s, then return | the service never stops; the notice appears and is gone after the return (OQ5) |
| DV-4 | hidden streamed run, Stop on our card (located on a screenshot) | Stopping… then Stopped; turn `stopped`. Variant: chat and Hybrid both live, both stop |
| DV-4b | a chat reply live plus a released hidden run at its card; Stop on the chat card | the chat stops; return: the Hybrid card is still pending |
| DV-5 (diagnostic) | 3a up to the release, `am kill`, relaunch | interrupted, the user turn present, no tool ran |

## Mutants to kill

| Mutant | Test |
|---|---|
| M1: `start()` after the first await in the run body | T1b |
| M2: `finish` before `settled` | T3 |
| M3: no `holdSave` when hidden | T3 |
| M4: `stopHook` ignores `utility` | T4 |
| M5: production `stopUtilityWork` unwired | T5 |
| M6: release deferred to a page timer | T6, T7 (timers not advanced) |
| M7: never release | T6, T7 |
| M8: no re-acquire on visible | T6 |
| M9: begin without the one-token guard | T6 |
| M10: the release answers the card | T7, T9 |
| M11: notice not cancelled at visible or finish | T6 |
| M12: no `finish` on a refusal or throw | T8 |
| M13: `utility` → `working` | T4 |
| M14: `utility` outcome not recorded | T11 |
| M15: `endWait` outside `finally` | T9 |
| M16: `finish` skipped when the settle throws | T15 |
| M17: `stopUtilityWork` on a chat-only Stop, or the abort joined into `stopWork` | T5b |
| M18: `start()` at admission, before `prepareSend` | T8 |
| M19: `record = lastChat` with no chat live | T13 |
| M20: begin on a wait end while hidden | T6 |
| M21: a throwing end escapes the `finally` | T9 |
| M22: `/compact` without a handle | T14 |
| M23: pre-send questions not wrapped in `wait()` | T7b |

Mutants run in scratch copies outside the tree.

## Risks and trade-offs

- **The bound is the 10 s linger.** A longer bound would need the consumer to send a per-release linger of up to 60 s. That is not done: 10 s meets the ruling's "short bound" and keeps the consumer unchanged.
- **The closing notice during the release linger reads "Finishing up…"** while needs-you is already posted. This is cosmetic.
- **The release relies on `visibilitychange` reaching the page at hide time.** The existing hide save path relies on it too (INHERITED). If a hide arrives while no event is delivered, the release happens at the next wait start or event. A device row (DV-3a) checks it.
- **Pre-existing page `running` desync** (a refused hidden start): S0 avoids it, because it never begins while hidden. It is a follow-up.
- **The shared `dataSync` budget is spent by hidden runs.** This is the accepted cost of Q-B1.
- **The `toolAuthorize.ts` change** is a guarded try/finally around one await (T9). Opus-reviewer covers it at Gate 2.

## Finding dispositions

| Finding | Disposition | Change | Test or mutant |
|---|---|---|---|
| F1 | ADDRESSED | no page timer: synchronous release at hide or wait start, with the native linger as the bound (C1, Stage 2, I7). Needs-you posted at release, which raises OQ5. The OQ1 no-Kotlin premise holds | T6, T7 (timers never advanced), T16; M6, M7 |
| F2 | ADDRESSED | `chatLive` gate on the record, speaker, avatar and count paths (Stage 1, I6) | T13; M19 |
| F3 | ADDRESSED | separate `stopUtilityWork`, called only when `utility` is in the kinds (Stage 1, I5) | T5b, T4; M17 |
| E1 | ADDRESSED (known limitation) | disclosed in the failure table; trace C4 corrected | T6 |
| E2 | ADDRESSED | the end call guarded | T9; M21 |
| E3 | ADDRESSED | hoisted `turn`; settle-throw case covered | T15; M16 |
| E4 | ADDRESSED | no begin while hidden; stays released | T6; M20 |
| E5 | ADDRESSED | API 29 limit recorded; DV-2 relabelled; Tab S9 left as an open item | — |
| E6 | ADDRESSED | own import chain for the Utility abort | T5 |
| E7 | ADDRESSED | `/compact` in scope | T14; M22 |
| E8 | ADDRESSED | OAuth residual dropped | — |
| E9 | ADDRESSED | `start()` moved after `prepareSend` and the stale check | T8; M18 |
| E10 | ADDRESSED | OQ1-OQ4 recorded as ruled | — |

## Premises

- REOPENED: C1-C4 and r1's P1-P4, P6 and P7.
- INHERITED FROM SIZING:
  - P5 (the store2 pass encodes `utilityConversations`);
  - P9 (the device results of #2040);
  - C5 (opening another conversation aborts the old run, research 1.1);
  - delivery of `visibilitychange` at hide, which the hide save path relies on.
- INHERITED FROM GATE 1: the Note 9's API 29.
- P8 (hidden timers) is no longer load-bearing.

## Open items

Ruled (binding):
- OQ1: needs-you is gated on the Reply notifications switch, with no Kotlin. The premise holds under the F1 route.
- OQ2: every user wait releases.
- OQ3: the run gets its own title key.
- OQ4: the Hybrid Home run card is a Tier 1 follow-up.

- OQ5: needs-you is posted at the release (a hide during a wait, or a wait starting while hidden) and removed on return.

For the Orchestrator:
- Tab S9: ruled no (Note 9 rows only); the API 31+ hidden-start refusal rests on unit tests and the existing `KeepAliveBridge` refusal handling, including the new re-acquire at `visibilitychange`→visible (residual risk named by Gate 1 r2).
- Follow-ups: Iris keep-alive; a Utility completion notice; the page `running` desync.
- Artifacts: this file only.
