[REJECT]

# Gate 1 r1: #2195 S0 plan r1 (Utility/Hybrid keep-alive), opus-reviewer, 2026-12-18

## Summary

- Scope: plan `C:/Users/yor42/AppData/Local/Temp/risu-b715/s0/plan-r1.md`, reviewed read-only against the worktree `C:/Projects/RisuAI/.claude/worktrees/s0` at HEAD `4de9325ef` (`git rev-parse --short HEAD` gave `4de9325ef`; `git status --short` was empty). No LSP, no repository writes, no tests run (Gate 1).
- Changed contracts reviewed: (1) the durability and commit order of the Utility/Hybrid settle save (the run holds the keep-alive until the settled turn's save commits, as `hiddenReplySaveGuard.ts` does for chat); (2) the Android `dataSync` keep-alive lifecycle that `inFlightWork.ts` and `keepAliveService.ts` drive.
- The settle-save order (I1, I2, T3) is sound and its premises hold in source. The verdict is [REJECT] for three SUBSTANTIVE findings:
  - F1: the Q-B2 release and the needs-you notice hang on a page `setTimeout` that runs while the page is hidden. The repository's own stated premise is that a hidden page may run no timers. A native timer with no Kotlin change already exists.
  - F2: treating `utility` "like chat" in `livePayload` puts the last chat's character, avatar and tap target on a Utility-only card.
  - F3: production `stopWork` would abort every Utility run on any Stop, chat-only Stops included. That breaks the plan's own I5, and no listed test catches it.
- All three are fixable in the plan without a new product question, except for one choice in F1: the needs-you timing for a short hide (A7). The plan must answer that choice; if the fix changes A7's visible behaviour, the maintainer is asked.

## Findings

### F1. SUBSTANTIVE (fix-in-this-PR; plan-level: Stage 2, Risks, A5/A7, T6/T7, P8). The hidden-wait release depends on a hidden page's timer
- Evidence: the plan's handle arms a 30 s page timer while hidden (`schedule(cb, ms)`, Stage 2; Risks: "A frozen hidden page may run the 30 s timer late. The failure mode is today's"). The repository states the opposite premise in two load-bearing places:
  - `src/ts/process/hiddenReplySaveGuard.ts:14`: "There is deliberately no age limit and no timer while hidden: a frozen page runs none."
  - `src/ts/android/keepAliveService.ts:681-683`: "The tick is a page timer a frozen page does not run, but chunk events still do."
  - During an approval wait no network events arrive, so nothing would wake the page. P8 is only INHERITED ("docs knowledge").
- Failure scenario: the user presses HOME on a pending approval. The page runs no timer, so the token is never released, the service stays up until the user returns or the `dataSync` budget (6 h/24 h) runs out, and no needs-you notice is posted. That is the exact outcome Q-B2 was ruled to prevent (research F2, `SUBAGENTS-RESEARCH.md:275`). It is a failed acceptance row (A5), not "today's failure mode held longer".
- Smallest fix: drive the release with a timer that runs off the page. The host already has one, with no Kotlin change. When the sync sees the set empty, `stopAfterWithOutcome(ms, json)` schedules the stop natively (`keepAliveService.ts:630-639`, `KeepAliveBridge.kt:133-139`, clamped to a minute per `KeepAliveBridge.kt:92-93`). A start that succeeds cancels the pending stop (`KeepAliveBridge.kt:108-110`). So:
  - When a wait begins while hidden, or the page hides during a wait, end the run's token at once.
  - The native linger is then the bound: 10 s as is, or a per-release linger passed by the consumer (≤ 60 s).
  - The visible re-acquire stays as planned.
  - The plan must then pick the needs-you timing. Options: post it at release (a short hide then posts and cancels it, which changes A7; ask the maintainer if so), or keep a page timer for the notice only, as best effort, with the release no longer depending on it.
- Alternative fix if the page timer is kept: make a device diagnostic the stop condition before any Stage 2 code. It must show the 30 s timer firing while hidden with the service up on the target device, with the native-linger fallback written into the plan.
- Tests: T6 and T7 must assert that the release does not depend on the page timer, for example a fake `schedule` that never fires.

### F2. SUBSTANTIVE (fix-in-this-PR; plan-level: Stage 1 KAS). A Utility-only "generating" card names the last chat
- Evidence: `livePayload` sets `record = lastChat` whenever the state is `generating` (`keepAliveService.ts:490-491`). From the record it sends `identity`, `target` and the count line (`:511`, `:517-519`). `lastChat` is never cleared after a chat ends: `trackChat` only stamps `lastChatEndedAt` (`:376-394`). `liveSpeakerKey` (`:434`) and `onAvatarWarmed` (`:438-447`) push that chat's avatar, and the count tick runs for any `generating` state (`:596-600`, `:603-613`). Stage 1 maps `utility` to `generating` ("treat utility like chat") and changes only the title.
- Failure scenario: a chat reply finishes earlier in the session, then a Hybrid run is hidden. The keep-alive card shows that character's name and avatar over "Working on your request…", and a tap deep-links into that chat instead of the Utility screen. The same happens when a chat and a Utility run are both live and the chat ends first.
- Smallest fix: in the `generating` branch, use a chat record only while `kinds.includes('chat')`; otherwise `record = null` (no identity, avatar, target or count text), and no count timer. Add a KAS test that fails on the plan as written: a chat begins and ends, then a `utility`-only set gives `identity === null`, `target === null` and `text === ''`. Add a mutant for "record = lastChat when no chat is live".

### F3. SUBSTANTIVE (fix-in-this-PR; plan-level: Stage 1 stopWork, I5, T10). A chat-only Stop aborts Utility runs
- Evidence: Stage 1 makes production `stopWork` also import `utilityRuns.svelte` and call `abortAllUtilityRuns()`. `stopHook` calls `stopWork` whenever `chat` or `tts` is live (`keepAliveService.ts:705-709`). `abortAllUtilityRuns` reaches every entry in `liveRuns` (`utilityRuns.svelte.ts:18-40`), not only runs that hold a `utility` token. Those include a run whose handle is released (hidden, waiting on a card) and a `/compact` run started by `compactUtilityNow` (`utilityConversation.svelte.ts:1807`), which has no handle at all.
- Failure scenario: a chat reply and a hidden Hybrid run waiting on an approval are both live, and the run's token is released. The user taps Stop on the chat's "Generating a reply…" card. The Hybrid run is aborted too, and its card is withdrawn as `deny` (`toolApproval.ts:114-130`). This contradicts I5 ("Without a `utility` token, Stop behaviour … unchanged"). T10 cannot catch it, because the KAS suites inject a spy `stopWork`.
- Smallest fix: abort Utility runs only when `utility` is in the kinds at the tap. Either pass the kinds or a flag to `stopWork`, or add a separate `stopUtilityWork` dependency called only on that branch. Alternatively, abort only runs whose handle holds a live token. Add a regression test that drives `startKeepAliveService` with chat live and a Utility run registered: the run's signal must stay unaborted. Add the matching mutant.

### E1. EDITORIAL (known-limitation; plan T2 and failure table). Stop where no Utility run is live, and the native Stopping timeout
- The handle begins at admission, but no `UtilityRun` exists until `startUtilityRun` (`utilityConversation.svelte.ts:1348`), and the run leaves `liveRuns` at `run.end()` (`:1639`). A notification Stop during the pre-send cap or delete-oldest questions (`:1142`, `:1192`) therefore aborts nothing. The in-app Stop is the same here, so the Stop ruling's parity holds.
- T2 says "Stopping…" shows until the closing notice arrives. That is incomplete: native arms a 10 s Stopping timeout only while the app is in front (`KeepAliveNotice.kt:287-301`, `STOPPING_TIMEOUT_MS` at `:28`). While hidden, the card stays on Stopping. The later release (F1) then closes it as Stopped (`closingPayload` comment, `keepAliveService.ts:524-530`), although the question is still pending.
- Disclose this as a known limitation. Optionally pass a dismissing signal into the pre-send `confirmCap` (`CapPrompt.signal`, `:584-590`; the pre-send call passes none).

### E2. EDITORIAL (fix-in-this-PR; Stage 2 toolAuthorize, T9). The returned wait end must not throw from `finally`
- If `endWait()` throws in the `finally` around `askToolApproval` (`toolAuthorize.ts:677`), the throw replaces the decision. The effect fails closed, but it still changes the decision, against I4. Wrap the end call the same way as the start, and extend T9 to a hook whose returned end throws.

### E3. EDITORIAL (Stage 2 wiring and tests). Scope of `turn`, and a throwing settle
- `turn` is declared at `utilityConversation.svelte.ts:1308`, after `prepareSend`. An outer `finally { handle.finish(outcomeOf(turn)) }` that covers `prepareSend` needs a hoisted `let`.
- The plan says `finish` runs even if the settle throws, but no test or mutant covers that. Add M16: `persistSettled` throws, and the kinds are still empty afterwards.

### E4. EDITORIAL (Stage 2 state machine). A wait that ends while released and hidden
- State that the handle stays released, so no `begin` runs while hidden (an API 31+ start is refused and leaves the page's `running` flag wrong, T3). Add a T6 assertion and a mutant: no `begin` while hidden.
- After F3, the only reachable aborts while released are visible ones (delete, New).

### E5. EDITORIAL (Device rows). What the Note 9 can and cannot show
- The Note 9 runs API 29 (`Agents/Archive/Roadmap-closed-2026-10-24.md:3458`: "Note 9, API 29"). On it, the API 31+ hidden-start refusal (the reason registration must begin while visible) and the API 35 `dataSync` `onTimeout` cannot occur. DV-1 to DV-4 therefore cannot fail on an M1-type defect, such as a token begun after the first await. Record this limit in the rows.
- Ask the maintainer for a Tab S9 row only if API 31+ device evidence is wanted (Tab S9 is asked; never the Fold 7).
- DV-2: if the "15 s gap" comes from delaying the mock's HTTP response, a `request` token covers it (`globalApi.svelte.ts:1839`) and the row passes before the fix too. Either make the gap a stretch with no HTTP call in flight (tool execution, or the estimate and compaction set-up), or label DV-2 a non-discriminating demonstration. T2 already covers the gap at unit level.

### E6. EDITORIAL (Stage 1 stopWork). Do not chain the Utility abort to the chat imports
- Production `stopWork` runs `Promise.all([composer, tts])` (`keepAliveService.ts:837-847`). If the Utility import joins that `Promise.all`, a failed chunk load of one module blocks the others' aborts. Give the Utility abort its own import chain.

### E7. EDITORIAL (Scope). `compactUtilityNow`
- `/compact` starts a Utility run (`utilityConversation.svelte.ts:1780-1830`) with no handle and no settle save of its own. Name it in scope or out of scope; Q-B1 says "Utility/Hybrid runs". With F3 fixed, a chat Stop no longer aborts it.

### E8. EDITORIAL (P6 and Follow-ups). The OAuth consent residual is unreachable
- Utility workspace server clients are built with `oauth: 'off'` (`src/ts/process/utility/runServerTools.ts:369`, `src/ts/process/mcp/workspaceStdio.ts:190`). `mcplib.ts:723` returns before the consent at `:755` in that mode. Drop the residual from Out of scope and Follow-ups.

### E9. EDITORIAL (known-limitation). Every admitted send now starts the service
- Refusals inside `prepareSend` (read-only, turn-over-limit, preset gone, and others at `utilityConversation.svelte.ts:1048-1101`) run after the handle begins. Each one starts the foreground service, shows "Working on your request…" and then "Finishing up…" for the 10 s linger. Disclose this as one line, or begin the token right before the first await in `prepareSend`, which keeps registration visible and synchronous.

### E10. EDITORIAL (status). The open questions are now ruled
- The plan's header says "OPEN PRODUCT QUESTIONS", and OQ1 to OQ4 are still written as open. The maintainer's rulings now settle them: OQ1 gate on Reply notifications, OQ2 every wait, OQ3 own title key, OQ4 Home card to a Tier 1 follow-up. The plan's recommendations match all four rulings. Record them as ruled, and keep stage 3 copy under the translator rule (MC-058).

## Rebuttals from the previous round
- None (round 1).

## Ruling coverage (brief's binding rulings)

| Ruling | Plan | Status |
|---|---|---|
| Q-B1: whole run including the settle save, begun while visible | Stage 2 handle at admission; `settled` before `finish`; I1, I2; T1, T3 | Implemented. The order is sound (see Evidence) |
| Q-B2: release after a short bound, needs-you, never auto-approve, card pending | Stage 2 wait hook; I4; T6, T7, T9 | Mechanism at risk (F1). Never-auto-approve holds (the hook only brackets the await) |
| Stop also stops Utility/Hybrid (`stopped`) | Stage 1 `stopHook`/`stopWork`; T4, T5 | Implemented, but too broadly (F3) |
| OQ1: gated on Reply notifications | `notifyReply` (`mayPost`) | Implemented (`replyNotifications.svelte.ts:206-216`; `ReplyNotifier.kt:64-68`) |
| OQ2: every user wait | `onUserWait` (approval); `askInRun` cap; pre-send cap and delete-oldest inside `wait()` | Implemented; the prompt survey is complete (see Evidence) |
| OQ3: own title key, 7 locales | Stage 3 | Implemented |
| OQ4: Home card to a follow-up | Out of scope | Implemented |

## Evidence (source reads at `4de9325ef`; all reasoning unless stated)

Premises re-verified, decision-critical:
- Kinds and consumer: `inFlightWork.ts:19`. Only `chat` records outcomes (`:111-117`); `chatEnds` is cleared on a non-save begin into an empty set (`:96-98`). `keepAliveService.ts:615-676` sync, `:622-639` all-ended closing, `:77` linger. `:585` sets `running = true` before the host answers. CONFIRMED.
- Stop: `keepAliveService.ts:705-716` (stoppable only with `chat`/`tts`; a `save`-only tap is ignored; `request`-only stops the service); production `stopWork` `:837-847`. Native `stoppable` requires GENERATING/SPEAKING plus a label (`KeepAliveNotice.kt:73-76`); an unknown state is malformed (`:110-113`); the title is free text (`:117`). CONFIRMED. T2's "until the closing notice" misses the foreground 10 s timeout (E1).
- Hidden start refusal: `KeepAliveBridge.kt:15-17`, `:103-116`. CONFIRMED, at API 31+ only (E5).
- Settle-save order: `persistSettled` → `settleAssistantTurn` → `requestSaveNow()` (`conversationStore.ts:355-375`). `requestNow` calls `hooks.onRequestNow()` synchronously (`saveScheduler.ts:101-110`), which increments `saveMarkCount` (`globalApi.svelte.ts:1384-1388`; wired at `:1421`). `hold()` reads the mark count after that and holds until `committed >= marks` (`hiddenReplySaveGuard.ts:110-139`). The chat precedent takes the hold while its `chat` token is live (`saveOnHide.ts:147-156`; `index.svelte.ts:517` before `:526`). So "hold before end" gives `[utility, save]` → `[save]` with no all-ended sync in between. No closing notice and no delayed stop are sent. CONFIRMED.
- The `persistSettled` early return on `!persisted` (`utilityConversation.svelte.ts:1316-1318`) and a failed settle (`:1330`) give `wrote = false`, so no hold is needed (no save request was made). CONFIRMED.
- runSend exits: busy at `:1213-1214` (before the handle, so no token); prepare refusals return at `:1224-1226`; stale at `:1229-1233`, `:1253-1255`; early returns at `:1339-1352`, `:1392-1395`, `:1403-1406`, `:1510-1517`, `:1569-1572`; throws are caught at `:1630-1637`; outer `finally` at `:1677-1679`. With the plan's outer `try/finally` wrapping everything after the busy check, every path reaches `finish` once. CONFIRMED by reading; see E3 for the `turn` scope.
- Stop and settle race: `run.end()` at `:1639` removes the run from `liveRuns` (`utilityRuns.svelte.ts:36-38`) before the `await import(libraryRead)` (`:1665`) and the settle. A Stop in that window aborts nothing. The plan discloses this. CONFIRMED.
- Prompt survey for OQ2: the only awaited prompts on the Utility run path are `askToolApproval` at `toolAuthorize.ts:677` (only caller in non-test `src/ts/process`), the cap prompts at `utilityConversation.svelte.ts:1142` and `:1437`, and delete-oldest at `:1192`. Search `await (alertConfirm|alertInput|alertSelect|ask[A-Z]\w*|confirm[A-Z]\w*)\(` over `src/ts/process` gave 51 lines; none others are on the Utility run path. OAuth `mcplib.ts:755` is unreachable with `oauth: 'off'` (E8); `stdioApproval.ts:147` is desktop only (plan). COMPLETE for that pattern set.
- Other subscribers of a new kind: `inFlightKinds`/`subscribeInFlight` users are `busyActions.ts:266` (diagnostic snapshot), `netSignalMeter.ts:248,301` (meter), `denseIndexer.ts:38` and `loreVectorFill.ts` (key on `inFlightChatCount`/`embed`, not on unknown kinds), and `saveOnHide.ts:109` (`chat` only). No behaviour change beyond KAS. COMPLETE for the `inFlightKinds\(|subscribeInFlight\(|inFlightSince\(|InFlightKind\b` search over non-test `src`.
- Notification bridge: `notifyReply`/`mayPost` (`replyNotifications.svelte.ts:206-216`), `cancelReplyNotification` (`:253-258`). Native `notify` is gated by opt-in and enabled, and a tap uses the launch intent (`ReplyNotifier.kt:64-90`). No bulk cancel exists that would remove the needs-you key (search `cancelReplyNotification\(`: one caller, `chatOnScreen.svelte.ts:118`). CONFIRMED.
- Production fetch already registers `request` (`globalApi.svelte.ts:1839`), so the A2 gap is the time between HTTP calls (research `SUBAGENTS-RESEARCH.md:66`) (E5).
- Test seams: the UC harness exists with `requestChatDataMain` mocked (`hybridSend.svelte.test.ts:27`, plus 18 other files under `utility/tests`) and real `globalApi`/`inFlightWork`. T3's `vi.mock` of `hiddenReplySaveGuard` is feasible. T1, T3, T4, T5, T7 and T11 fail on `4de9325ef` for the intended defect (no token, no hold, `host.stop` instead of `stopWork`, no notice, `null` outcome), so they are valid red-before-green reproducers (reasoning; not executed). T8, T9 and T10 are correctly labelled compatibility guards.
- Mutant list: adequate for the order, leak and wait rules. Missing: F2 (stale record), F3 (chat-only Stop aborts a Utility run), E3 M16 (settle throws), E4 (begin while hidden), E2 (end throws in `finally`).

Commands run (read-only):
- `git rev-parse --short HEAD` → `4de9325ef`; `git status --short` → empty (worktree s0).
- Read and Grep over the files cited above. No tests, `pnpm check` or mutants were run (Gate 1 plan review).

## Simpler path (advisory, MC-777)

- The complexity is mostly structural and justified. A run owns one token, the save hold must start before the token ends, and the hidden-wait rule needs a released state with a visible re-acquire. A three-state handle with injected dependencies is about the smallest seam that makes those rules testable.
- One simplification removes a failure class (F1): let the native linger be the bound instead of a page timer. The handle then has no timer for the release, mutants M6/M7 become "release at hidden wait / never release", and the "page timer late" risk disappears.
- No bounded rewrite of KAS is indicated. F2 is a one-branch guard.

## Open items
- F1 needs the designer's choice of mechanism, and the maintainer only if the needs-you timing for a short hide (A7) changes.
- After revision: a remediation review of F1 to F3 plus the editorial items (same round count; this is round 1 with one SUBSTANTIVE rejection).

## Artifacts
- This file only. No scratch, no repository writes.
