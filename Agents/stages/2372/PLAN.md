STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2372 HV-TTS-06 plan r1: speak completed foreground Hybrid answers

## Changes from r0
- **A (F1):**
  - One exception-proof `emitSpeechEvent` over a copied array carries every event, including cancel.
  - The whole of `deliverFinal`, guard included, sits in a try.
  - The order is explicit: invalidate first, then read the epoch.
  - U gets a test reset. The unused `saved` field is dropped.
- **C:**
  - `attachAutoReading` keeps a mount refcount (F2). Every detach calls `stopAuto()`, which bumps `autoGen` and stops a live auto session.
  - `startAuto` catches everything (F3). It posts a notice only once opt-in is known (O8).
  - The `live`-union sites are listed.
  - The auto entry is set before `start`.
  - A stale notice is cleared at ready.
- **Tests:**
  - T6 checks its precondition.
  - T8 adds throwing-cancel and emit-snapshot cases.
  - T23-T26 are new.
  - The isolation resets are spec'd.
  - D3 runs all 23 test files that mount UtilityScreen.
- **Mutants:** M4 to M4d, and M29 to M36.
- **Files:** new `readAloudState.auto.svelte.test.ts`.
- **Report:** new section Finding dispositions.

## Summary
- **Tier 2.** The changed critical contract is the `runSend` end order: settled write, `keepAlive.settled`, `activity.end`, `keepAlive.finish`, return.
  - The plan adds one synchronous, never-awaited, exception-proof final delivery after `keepAlive.finish`.
  - It adds an exception-proof cancel emit inside `runSendWith`'s no-await stretch.
  - Gate 2 goes to opus-reviewer, failures F1-F9.
- **U** = `src/ts/process/utility/utilityConversation.svelte.ts`. It gains an observer registry, cancel events and an epoch, and imports no speech code.
- **Owner.** `src/lib/Utility/readAloudState.svelte.ts` owns the run. It already lazy-loads the voice API and owns the bar, the notices and focus. UtilityScreen attaches it, and only `surface:'hybrid'` sends emit.
- **Speech work.** The new pure module `speech/autoRead.ts` resolves the voice (`trigger:'auto'`) and builds per-sentence `SpeechRequest[]` plus a starter for `startSpeechSession`.
- **Rulings applied:** MC-14180 (option), MC-14181 (one notice), MC-14182.1-4 (per-reply row, screen-open only, no visibility gate, empty stays silent). The O4, O6 and O7 defaults stand.
- **Open:** O8, the notice on a lazy-load failure before opt-in is known. It touches one D3 branch.

## Requirements and scope
- **In scope:**
  - issue acceptance points 1-4;
  - MC-14180, MC-14181 and MC-14182.1-4;
  - the surface parameter, invalidation and the Node-load guard;
  - K13-K18 and K20-K22.
- **Out of scope:**
  - Quick Chat auto, and speaking while the screen is unmounted (MC-14182 scope cut; HV-TTS-08, #2373).
  - Early speech (HV-TTS-07).
  - Metered grouping.
  - Pause, Retry and Skip UI for auto.
  - MC-13911 (scope cut, #2373).
  - MC-13912 controls.
- Scheduled runs bypass `runSend`.

## Approach and stages

### A. U observer contract (D1)
1. **Surface option.** `sendUtility(presetId, text, options?: {surface?: 'hybrid'|'quick-chat'})` and `continueUtility(presetId, options?)` pass `surface` to `runSend`.
   - The type is local.
   - An undefined surface never emits.
   - QuickChatCompact stays untouched.
2. **State:**
   - `finalReplyListeners = new Set<FinalReplyListener>()`
   - `speechEpoch = 0`
   - `subscribeFinalReplies(listener): () => void`
   - `resetSpeechEventsForTests()`, which clears the set and sets the epoch to 0
3. **Events** (type export):
   - `{kind:'final', owner:{conversationId, turnId, assistantId: string, mode:'hybrid', epoch}, text /* copy taken at fire */, isCurrent: () => boolean}`
   - `{kind:'cancel', reason:'new-send'|'cleared'|'opened'}`
4. **Single emit helper (F1):** `emitSpeechEvent(event)` is `for (const l of [...finalReplyListeners]) { try { l(event) } catch (e) { console.error('A speech event listener failed:', e) } }`.
   - The copy fixes the recipients at emit time.
   - No other code calls a listener.
   - Return values are ignored and never awaited.
   - `invalidateSpeech(reason)` is `speechEpoch++`, then `emitSpeechEvent({kind:'cancel', reason})`.
5. **Accepted send.**
   - The call goes right after `shown.turn = turn` (U:1653-1659), inside the no-await stretch (U:1566).
   - `invalidateSpeech('new-send')` runs first. **Then** `shown.owner = {conversationId, turnId: assistantMeta.id, assistantId: prepared.assistantId, mode, epoch: speechEpoch}`.
   - This covers a new send and the `again` splice (U:1646-1648).
   - Refusals return earlier (U:1563-1581, 1608-1609), so they cancel nothing.
6. **`isCurrent`:** `speechEpoch===owner.epoch && conversationId===owner.conversationId && turnMeta.some(m => m.id===owner.turnId) && assistantId===owner.assistantId && getUtilityMode()==='hybrid'`. It checks the turn id, never the index.
7. **Fire point.**
   - `runSend` (U:1527-1545) becomes `let result; try { activity = ...; result = await runSendWith(...) } finally { activity?.end(); keepAlive.finish(...) }`, then `deliverFinal(result, shown, surface)`, then `return result`.
   - A throw delivers nothing.
   - `deliverFinal` returns void. Its **whole body** sits in `try/catch(console.error)`.
   - Guard: `surface==='hybrid' && result.status==='sent' && shown.turn?.state==='done' && content.trim()!=='' && owner?.mode==='hybrid' && owner.assistantId!==null && isCurrent()`. Then `emitSpeechEvent(final)`.
   - Capped, error and stoppedForSave all end `'failed'` (U:2096-2111, 2124-2127).
8. **Invalidation,** at the end of each synchronous mutation block:
   - `clearOpenConversation` (U:1092-1106, `'cleared'`). This covers New, delete, delete-all and enterUtilityMode.
   - `openUtilityConversation` after the switch block (U:2507-2524, `'opened'`). It does not fire on the early returns (U:2494-2506), including a same-id open.
   - The accepted send.
   - Not `reloadOpenConversation`, because the ids are kept.
   - `setUtilityMode` and `setUtilityAssistant` act only while there are no turns.
9. **No wait for the stored turn.**
   - `settleAssistantTurn` is a synchronous hand-off (U:1688).
   - A failed save stays `'done'` and still speaks.
   - The disk flush is not awaited (MC-350 untouched).

### B. speech/autoRead.ts (D2): pure, Node-safe, exported via voiceUiEntry
`prepareAutoReading({assistantId, text, isCurrent}, env)`:
1. `await refresh()`. A failure keeps the held copy. If `!isCurrent()`, return `dropped`.
2. **Opt-in gate** on the raw binding (`readBinding(entryOf(mapOf(raw,'bindings'), id))`). No binding, or a mode below after-reply, gives `off`. `streaming` counts as opted in.
3. **Opt-in is now known.** Steps 4-7 run in a try. An unexpected throw returns `{kind:'error'}`.
4. **Voice:** `resolveVoice({trigger:'auto', surface:'hybrid', assistantId, expectedAssistantId: assistantId, ...})`.
   - A silent result goes through O7 to `{kind:'silent', reason, repair, notify}`.
   - Content other than `'conversation'` gives `off` (O4).
   - An adapter build failure gives `unusable`.
   - Unavailable caps give `unavailable`.
5. **Limit map:**
   - codePoints → `codepoints`
   - utf8Bytes → `utf8-bytes`
   - providerTokens → `codepoints`
6. **Items:** `segmentSpeech(text)`, then for each segment `prepareSpeechPayloads(seg.text, {limit, locale: profile.language})` gives `{text, options: requestOptions(profile, caps)}`. No items gives `empty` (MC-14182.4).
7. **Ready:** check `isCurrent()` again, else `dropped`. Return `{kind:'ready', items, source, start: o => startSpeechSession(adapter, items, o)}`. The player is imported statically only here, and this module is loaded lazily.

### C. readAloudState.svelte.ts (D3): single owner of both slots
**State.** `live: ManualLive | AutoLive | null`, with `AutoLive = {kind:'auto', session: SpeechSession|null, source, turn, gen, ended}`. Counters: `autoGen`, `autoMounts`, `unsubscribeFinal`.

**`attachAutoReading(subscribe): () => void` (F2):**
- `autoMounts++`. On 0→1, `unsubscribeFinal = subscribe(onFinalReply)`.
- It returns a once-only detach: `stopAuto()`, then on `--autoMounts===0` unsubscribe and null the handle.
- UtilityScreen calls `$effect(() => attachAutoReading(subscribeFinalReplies))`. Injecting `subscribe` keeps U out of readAloudState's graph.
- Why a refcount: there is one production mount (DefaultChatScreen.svelte:659-666, a single `{#if}`). Still, a plain Set would lose the only registration at the first of two unmounts, and the count costs a few lines.
- Every unmount ends this page's auto reading, pending or live, like the existing manual teardown `$effect(() => stopOwnReading)` (UtilityScreen.svelte:183).

**`stopAuto()`:** `autoGen++`. If `live?.kind==='auto'`, set `ended=true` and call `session?.stop()`. The `stopped` snapshot then does `live=null; goIdle('stopped')`.

**`onFinalReply(event)`** is synchronous:
- On cancel it calls `stopAuto()`. This runs inside U's stretch and never calls U.
- On final it runs `void startAuto(event)`.

**`startAuto(event)`:** `gen = ++autoGen`; key `` `${conversationId}:${turnId}` `` (the per-reply key, UtilityScreen.svelte:599). One `try`:
1. `{api} = await load()`. If `gen!==autoGen || !event.isCurrent()`, return.
2. `prepared = await api.prepareAutoReading(...)`, then the same re-check.
3. **ready:**
   - If manual is live: `live=null`, then `stopManualReading`.
   - `setNotice(null)` clears a stale notice. It moves focus only out of the notice it removes.
   - `info=null`.
   - `entry = {kind:'auto', session:null, source, turn:key, gen, ended:false}`; `live=entry`; UI to preparing.
   - `entry.session = prepared.start({onChange: s => onAutoChange(api, entry, s)})`. `live` is set first because `onChange` can run synchronously inside `start` (`notify` → `detach`, which calls synchronously; player.ts:167-173; abortRace.ts:53-62).
   - After `start`: `if (entry.ended) entry.session.stop()`.
   - No focus move (K17).
4. **Notified failures:** a notifying `silent`, `unusable`, `unavailable` or `error` runs `showLiveReading()`, then posts one notice (`silentCopy`, `unusableCopy`, `'failDevice'`, or `'failGeneric'` with `'retry'`).
5. **Quiet results:** `off`, a quiet `silent`, `empty` and `dropped` do nothing.

`catch (e)`:
- `console.error('Automatic reading could not start:', e)`; `if (live===entry) live=null`.
- **No notice.** Only a load rejection or a pre-gate throw lands here, and opt-in is unknown at that point (O7, O8).
- It never rethrows.

**`onAutoChange`** acts only while `live===entry`:
- `running` sets playing/reading.
- `done` sets `live=null` and calls `goIdle('')`.
- `stopped` sets `live=null` and calls `goIdle('stopped')`.
- `failed` sets `live=null` and `ended=true`, calls `goIdle('')`, posts one `failureCopy` notice with `actionOfFailure`, then calls `session?.stop()`. The later `stopped` is ignored.

**Sites that read `live` (readAloudState.svelte.ts):**

| Site | Change |
|---|---|
| `subscribeManualReading` cb (122) | manual only |
| `subscribeVoiceEvents` cb (128) | `readingShouldStop(event, live.source)` → manual stop, or `stopAuto()` |
| `finish` (148) | return unless `live?.kind==='manual' && live.reading===reading` |
| `showLiveReading` (165-174) | auto phase from the last `onChange` state |
| `settleStart` (176-186) | `reading` with auto live: `live=null`, `stopAuto()` first (also drops a pending auto start) |
| `stopOwnReading` (247-249) | manual stop or `stopAuto()` |
| `stopAllReading` (252-255) | `stopAllSpeech(stopAll)`, then `stopAuto()` |
| `watchReadingContext` (258-260) | manual only. Context changes with a reply go through New or Open, which cancel |
| `resetReadAloudForTests` (262-274) | also `stopAuto()`, call and null `unsubscribeFinal`, set `autoMounts=0` and `autoGen=0` |

UtilityScreen: the attach effect. The sends at 305, 384 and 403 pass `{surface:'hybrid'}`.

### D. Voice section (D4) and copy (T1)
- **`voiceView.ts`:** `readRepliesChoice(level)` returns `'off'|'manual'|'after-reply'|'kept'`, with streaming mapped to kept. `sectionView.readReplies` uses it. `quickChat` keeps `levelChoice`.
- **`ManagerAssistantVoice.svelte`:** an `after-reply` option on the mode select only. `setLevel` accepts it for `field==='mode'` only.
- **`en.ts`:** `utility.voice.levelAfterReply` ("After each reply", ui-copy review).
- **Translator:** 7 locales; localeParity.
- **`copyBinding` clamp:** unchanged (O6).

## Expected files (serial, one app-code writer)

| Dispatch | Role | Files |
|---|---|---|
| D1 | sonnet-coder | U; `utility/tests/utilityConversation.test.ts` (or `hybridSend.svelte.test.ts`); new `utility/tests/utilityConversationSpeechNodeLoad.test.ts` |
| D2 | sonnet-coder | new `speech/autoRead.ts`; `speech/voiceUiEntry.ts`; new `speech/tests/autoRead.test.ts`; `speech/tests/speechNodeLoad.test.ts` |
| D3 | sonnet-coder | `src/lib/Utility/readAloudState.svelte.ts`; `src/lib/Utility/UtilityScreen.svelte`; new `src/lib/Utility/tests/UtilityScreen.autoRead.svelte.test.ts` (readAloud rig copy); new `src/lib/Utility/tests/readAloudState.auto.svelte.test.ts` |
| D4 | sonnet-coder | `speech/voiceView.ts`; `src/lib/Manager/ManagerAssistantVoice.svelte`; `src/lang/en.ts`; `speech/tests/voiceView.test.ts`; `src/lib/Manager/ManagerVoice.svelte.test.ts`; `utility/assistants/tests/assistantStore.svelte.test.ts` |
| T1 | translator | `src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts`, after D4 |

- **Untouched:** QuickChatCompact.svelte, UtilityReadAloud.svelte, UtilityReadingBar.svelte, voiceStore.ts, player.ts and segmenter*.ts.
- **D3 also runs** all 23 test files that mount UtilityScreen (import grep: 13 in `src/lib/Utility/` and `src/lib/QuickChat/`, 10 in `src/lib/Utility/tests/`).

## Invariants and compatibility
- **I1:** the outcome is identical with zero listeners or with a listener that throws on final, throws on cancel, or never settles. That covers `SendResult`, the stored conversation, usage, run and approval state, and the keep-alive/in-flight release. New and Open complete despite a throwing cancel listener.
- **I2:** at most one delivery per `runSend`, after `keepAlive.finish`. Never for refused, failed, stopped, capped, cannot-save, empty or stale turns.
- **I3:** U's graph gains no speech module. readAloudState's static graph gains no speech module and not U.
- **I4:** no persisted-format change.
  - `after-reply` is already a valid `VoiceLevel` (voiceTypes.ts:41).
  - `voice-profiles.json` stays v1 and device-local.
  - `.bin` and `.rtb` are untouched (MC-175, MC-223, MC-350).
- **I5:** no speech on mount, history, restore, reminder-open, a scheduled run or Quick Chat. None after unmount, including a pending start (MC-14182.2). The turnScope streaming policy is unchanged.
- **I6:** no fallback voice. At most one notice per answer, and only for an opted-in assistant. Adapter security is unchanged.
- **I7:** focus contract R1-R4. An auto start moves focus only out of a notice it removes.
- **I8:** `startAuto` never rejects. Listener paths are synchronous and void.

## Changed critical contract and failure scenarios (opus-reviewer, Gate 2)
Contract: the `runSend` end order, the no-await stretch, and the `SendResult`/keep-alive guarantees.
- **F1:** delivery before `persistSettled`. The turn is unstored and keep-alive stays held.
- **F2:** an awaited delivery hangs `sendUtility`.
- **F3:** an uncaught throw on final, or on cancel inside the stretch, rejects `sendUtility`. The user turn is stored and the assistant turn stays `'streaming'`. In New or Open it leaves a half-done switch.
- **F4:** delivery for failed, stopped, capped or cannot-save turns.
- **F5:** no identity check at fire. A New run from the synchronous in-flight end inside `keepAlive.finish` would speak into the new conversation.
- **F6:** identity by index breaks on a continue splice.
- **F7:** holding the reactive `turn` reads reloaded text.
- **F8:** double delivery.
- **F9:** the epoch is read before the bump, so the run's own reply never speaks.

## Acceptance scenarios
- **S1 (K15):** a tool-advertising send with step and reminder canaries via `onStep`. Only the final prose is spoken.
- **S2:** "First sentence. Second sentence." The first utterance is "First sentence." while item 2 has not played. No request carries the whole reply.
- **S3 (K18):** the adapter rejects, hangs, or returns unauthorized or redirect-refused. Send result, stored turn, usage, run and approval state, and in-flight release are unchanged. One notice.
- **S4 (K13/K14):** New, Open, an accepted continue and a new send each stop playback. A refused send stops nothing.
- **S5:** a removed voice or missing profile gives the repair notice. AudioContext throwing gives `failPlayback`. One notice each.
- **S6:** bar Stop, per-reply Stop and Stop all end auto and leave no `'tts'` token.
- **S7:** manual supersedes auto, and auto supersedes manual.
- **S8 (K16/K20/K22):** restore, mount, a manual binding, no binding, a duplicate, Quick Chat or Utility mode: silent, no notice.
- **S9:** the new option writes `mode:'after-reply'`. The Quick Chat select is unchanged.
- **S10:** leaving the screen while a start is preparing gives no speech, no notice and no `'tts'`.
- **S11:** a rejecting load gives no unhandled rejection and no notice, plus one console error. An after-gate throw gives one `failGeneric`. The same throw after a New gives none.
- **S12:** a listener throwing on cancel at a send, New or Open changes nothing.
- **S13:** an auto start clears a stale notice from an earlier reply.

## Required tests
Abbreviations: RR = regression reproducer, DESIGNED, NOT DEMONSTRATED; base = c1ae63c43; rig = readAloud rig (real voiceStore writers, fake speechSynthesis).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S2 via composer | RR | base: `utterances` stays `[]`; `toEqual(['First sentence.'])` fails | rig |
| T2 | S1 | RR | base: no utterance | rig; mocked `requestChatDataMain` calling `onStep` |
| T3 | S6 | RR | base: no bar; the `utility-reading-stop` assertion fails | rig |
| T4 | S7 | RR | base: auto never starts | rig |
| T5 | S5 | RR | base: no notice | rig, `stubAudioContext` |
| T6 | S4; **asserts the precondition first** (one utterance, bar Stop shown) | RR | base: the precondition fails (nothing plays, the intended defect); stop strength comes from M11-M13 | rig |
| T7 | S8 | compatibility guard (passes before and after) | n/a | rig |
| T8 | I1/S12: listener throws on final; throws on cancel at send, New and Open; never settles. `SendResult` deep-equals the zero-listener run; stored conversation, usage, run and approval state match; no `'utility'` in flight; New and Open resolve switched. A listener subscribed during an emit misses that event | new export; kills M2-M4d | n/a | utilityConversation harness |
| T9 | listener sees the stored turn id, no `'utility'` in flight, exactly one final | new export; kills M1, M2, M8, M36 | n/a | same |
| T10 | guards: failed, stopped, capped, cannot-save, refused, empty, Utility mode, unbound, no surface | new export; kills M5-M7, M9 | n/a | same |
| T11 | F5: a `subscribeInFlight` callback runs New when `'utility'` ends; no final | new export; kills M10 | n/a | same |
| T12 | cancel at accepted send, continue, New and Open; none at a refused send or same-id open; `isCurrent` false after | new export; kills M11-M13 | n/a | same |
| T13 | importing U loads no `speech/*` | compatibility guard (passes before); kills M27 | n/a | new NodeLoad sibling |
| T14 | autoRead: opt-in gate, O7 classes, content, limits, per-sentence items, `isCurrent` after refresh, K21, K22. An injected after-gate throw returns `error`; a pre-gate throw rejects | new module; kills M18-M22, M33 | n/a | `BuildSeams` stub, real voiceDoc shapes |
| T15 | autoRead plus the real player: item 0 plays while item 1 hangs | new module | n/a | fake native adapter |
| T16 | `speechNodeLoad` loads autoRead | compatibility guard | n/a | existing |
| T17 | `readRepliesChoice('after-reply')`; quickChat stays `'kept'` | RR | base: `readReplies` is `'kept'` | voiceView fixtures |
| T18 | the Manager select writes after-reply; Quick Chat lacks the option | RR | base: the option is absent; the select assertion fails | ManagerVoice harness |
| T19 | a binding-changed or assistant-deleting event stops auto | RR | base: the playing precondition fails | rig |
| T20 | a duplicated assistant has no binding, so auto is off | compatibility guard | n/a | assistantStore harness |
| T21 | localeParity | compatibility guard | n/a | existing |
| T22 | a tool-advertising Hybrid send keeps `useStreaming===false` | compatibility guard (existing) | n/a | existing |
| T23 | S10: the mocked request sets `rig.gate` (getAppStore) before it returns; unmount; release; tick: no utterance, no notice, no `'tts'`. **Control half:** without the unmount it speaks after release | RR (control half); the unmount half is the target of M29 and M30 | base: the control half fails (no speech after release) | rig |
| T24a | S11 load rejects: `vi.resetModules()` plus a throwing `vi.doMock` of voiceUiEntry; a final fed through `attachAutoReading(fakeSubscribe)` | new export; kills M32. Vitest fails on an unhandled rejection (no `dangerouslyIgnoreUnhandledErrors` configured) | n/a | new `readAloudState.auto.svelte.test.ts`, synthetic events |
| T24b | `prepareAutoReading` resolves `error` while current: one `failGeneric` | new export; kills M33 | n/a | same |
| T24c | as T24b, but stale (`isCurrent` false or a cancel first): no notice | new export; kills M34 | n/a | same |
| T25 | attach twice, detach once: the listener stays and a final reaches `startAuto`; the second detach removes it | new export; kills M31 | n/a | same |
| T26 | S13: a manual failure notice on reply 1, then an auto ready for reply 2 clears it | RR | base: the notice stays | rig |

Notes:
- **New-export tests** (T8-T12, T14, T15, T24, T25) would fail pre-fix only through a missing export, which does not qualify. Their red-before-green evidence is the named mutants.
- **T23 seam:** if holding `rig.gate` also blocks the send's return (UNVERIFIED), wrap `refreshVoiceSnapshot` in the test instead and report it.
- **Isolation:**
  - `resetReadAloudForTests` resets `autoGen`, `autoMounts`, the auto `live` (stopped first) and the unsubscribe.
  - The utilityConversation harness and both new UI files call `resetSpeechEventsForTests()` in afterEach.
  - The new UtilityScreen file unmounts every instance in afterEach (as the rig does, test:216-229) and calls `resetSpeechPlayerForTest()` (player.ts:96).

## Mutants to kill (each breaks one rule)

| id | mutation | must fail |
|---|---|---|
| M1 | deliver before `persistSettled` | T9 |
| M2 | deliver before `keepAlive.finish` | T9, T8 |
| M3 | `await` the listener | T8 (test-local race) |
| M4 | drop the per-listener catch in `emitSpeechEvent` | T8 (final and cancel) |
| M4b | `invalidateSpeech` calls listeners directly, uncaught | T8 (cancel at send, New, Open) |
| M4c | `deliverFinal` calls listeners directly | T8 (final throw) |
| M4d | iterate the live Set, not a copy | T8 (subscribe during emit) |
| M5 | drop `state==='done'` | T10 |
| M6 | drop the surface check | T10, T7 |
| M7 | drop `mode==='hybrid'` | T10 |
| M8 | deliver twice | T9 |
| M9 | drop `assistantId!==null` | T10 (equivalent if unbound Hybrid sends are unreachable: report it and drop the check) |
| M10 | drop `isCurrent()` at fire | T11 |
| M11/M12/M13 | no invalidation at send / clear / open | T12, T6 |
| M14/M15 | auto leaves manual playing / manual leaves auto playing | T4 |
| M16 | `stopOwnReading` ignores auto | T3 |
| M17 | zero or two notices on failure | T5 |
| M18 | notice for a non-opted-in assistant | T14, T7 |
| M19 | one whole-text item | T1, T14, T15 |
| M20 | `headings-lists` speaks | T14 |
| M21 | providerTokens gets no limit | T14 |
| M22 | no `isCurrent` after refresh | T14 |
| M23 | after-reply maps to kept | T17 |
| M24 | `setLevel` refuses after-reply | T18 |
| M25 | Quick Chat offers after-reply | T18 |
| M26 | `stopAllReading` without `stopAuto()` | T3 |
| M27 | static speech import in U | T13 |
| M28 | the voice-event stop ignores auto | T19 |
| M29 | `stopAuto` without `autoGen++` | T23 |
| M30 | detach skips `stopAuto` | T23 |
| M31 | detach unsubscribes regardless of the count | T25 |
| M32 | no catch in `startAuto` | T24a |
| M33 | `error` posts no notice, or autoRead rethrows | T24b, T14 |
| M34 | no stale re-check before the error notice | T24c |
| M35 | no `setNotice(null)` at ready | T26 |
| M36 | epoch read before `invalidateSpeech('new-send')` | T9, T1 |

Declared equivalent: removing the outer try around the `deliverFinal` guard. The guard reads plain strings and arrays and has no reachable throw. The wrap stays as defence for I1, per Gate 1 r1.

## Risks and trade-offs
- **Existing UtilityScreen tests.** Bound Hybrid `'done'` sends now run `startAuto`, which lazy-imports voiceUiEntry, the lookup and tts, and refreshes the voice store.
  - With no opt-in binding the result is `off`.
  - Load and refresh errors are only logged (O8 default), so the DOM does not change.
  - D3 runs all 23 files. A test-only breakage gets a narrow test fix, which is reported. Product code is never weakened for it.
- **Cancel inside the stretch.** Stopping the player can run `goIdle` focus work there. It is bounded, never calls U, and is caught.
- **Screen-open only** misses answers finished after leaving (deferred to HV-TTS-08).
- **AudioContext** may be suspended seconds after the gesture, which gives `failPlayback` (N2).
- **Metered voices:** per-sentence calls multiply the request count. Grouping is a leftover.
- **A manual click still preparing while auto becomes ready:** auto takes the UI, then the manual result supersedes it (M15 rule). Accepted.

## Device rows owed (Note 9; owed only)
- **N1:** Web Speech auto in the WebView; one `unavailable` notice.
- **N2:** server-voice AudioContext after the send.
- **N3:** Stop and Stop all during auto.
- **N4:** backgrounded at completion: it keeps reading and Stop stays available (MC-14182.3).

## Leftovers
- HV-TTS-08: Quick Chat and app-wide auto.
- HV-TTS-07: early speech.
- Metered grouping.
- Short-fragment merging.
- Pause, Retry and Skip for auto.
- Silent-part info.
- MC-13911.
- #2371 leftover 6: `criticalContracts` entry.
- AudioContext unlock at the gesture.

## Finding dispositions (Gate 1 round 1)
- **F1: ADDRESSED.**
  - One `emitSpeechEvent` over a copy (A.4), also used for cancel (A.4, A.5, A.8).
  - The whole `deliverFinal` sits in a try (A.7).
  - T8 adds cancel throws at send, New and Open, plus emit-snapshot.
  - M4, M4b, M4c and M4d; the guard-wrap mutant is declared equivalent, with its reason.
- **F2: ADDRESSED.** The detach calls `stopAuto()` (bumps `autoGen` and stops a live session). T23 has a control half; M29 and M30.
- **F3: ADDRESSED in part, REBUTTED in part.**
  - ADDRESSED: the catch-all with no rethrow and no unhandled rejection (T24a, M32), the gated `failGeneric` (T24b, T24c, M33, M34), and the after-gate throw returning `error` (T14).
  - REBUTTED, with source: a `failGeneric` on a **rejecting load** comes before opt-in is known. The O7 default stands (MC-14182 notes) and notifies only at mode after-reply or higher. MC-14181 governs "automatic reading", which exists only for opted-in assistants. A load-failure notice would show under the replies of every bound assistant that never enabled auto reading. So the plan logs only, and O8 is raised. Next round: ACCEPTED or NOT ACCEPTED.
- **T6 vacuous: ADDRESSED.** It now asserts the precondition.
- **Isolation: ADDRESSED.** See Isolation under Required tests.
- **Non-blocking: ADDRESSED.**
  - The union-site table is in C.
  - Refcount, with its reason, is in C.
  - The stale notice is cleared (T26, M35).
  - The epoch is read after the bump (A.5, F9, M36).
  - O4, O6 and O7 are unchanged.

## Premises
- **REOPENED this round:**
  - U: `runSend` 1527-1545; stretch, refusals, pushes and `shown.turn` 1555-1659; `persistSettled` 1665-1694; `clearOpenConversation` 1092-1106; `openUtilityConversation` 2493-2524.
  - readAloudState.svelte.ts:46-274.
  - UtilityScreen.svelte:182-183, 305, 384, 403.
  - DefaultChatScreen.svelte:659-666.
  - The 23 mounting test files (grep).
  - player.ts:12, 96, 167-173; abortRace.ts:53-62.
  - Rig `gate` (test:22-27, 51-61) and its afterEach (216-229).
  - No `dangerouslyIgnoreUnhandledErrors` (grep, 0 matches).
- **INHERITED FROM r0** (reopened there, confirmed by Gate 1 r1):
  - the `'failed'` endings (U:2096-2111, 2124-2127);
  - the `stopTTS` era abort (tts.ts:641; ttsPlayback.ts:150-156; player.ts:140);
  - the separate manual slot;
  - resolveVoice order (voiceResolve.ts:96-175);
  - voiceView 184-240, `setLevel`, `copyBinding`, limit units and the per-reply key (UtilityScreen.svelte:599).
- **INHERITED FROM Gate 1 r1:**
  - `onStep` is `(step: ToolStep) => void` (toolLoop.ts:82);
  - the in-flight kind is `'utility'` (U:1493);
  - `subscribeInFlight` is synchronous (inFlightWork.ts:71-79);
  - the `sendUtility` callers are only UtilityScreen and QuickChatCompact.
- **INHERITED FROM SIZING:**
  - branch edit and the assistant switch are refuted;
  - final-prose sources;
  - Quick Chat shares `sendUtility`;
  - scheduled runs bypass `runSend`.

## Open items
- **O8** (error behaviour; not settled by MC-14181/MC-14182; proposed Kind: product ruling). The case: the lazy speech code fails to load, or throws before the assistant's opt-in is known.
  - **Recommended:** log only, no notice. Opt-in is unknown (O7), and the Tauri/Android bundle ships the code locally. An after-gate throw still gives one `failGeneric`.
  - **Alternative** (Gate 1 r1's literal fix): `failGeneric` on any such failure, even for assistants that never enabled auto reading.
  - It affects only `startAuto`'s catch in D3.
- **UNVERIFIED:**
  - the hybrid plus assistant setup in `utilityConversation.test.ts` (else use `hybridSend.svelte.test.ts`);
  - whether unbound Hybrid sends are reachable (M9);
  - the approval-state accessor for T8;
  - the T23 gate seam.
- No location survey. No MC-697 rewrite alternative: Gate 1 r1 found no simpler path, and none was requested.

Artifacts: this file only (overwritten as r1).

## Gate 1 round 2 editorial notes (binding for the coders)
- E1: M30 is likely equivalent (the existing teardown effect already calls stopOwnReading, which calls stopAuto). Either make detach only unsubscribe or declare M30 equivalent; do not claim T23 kills it.
- E2: the startAuto catch must reset the UI (goIdle('') when live is the entry) and never leave the bar on "preparing"; correct the comment (the one try also wraps ready and notice steps).
- E3: settleStart: stopAuto() first, then set the manual live (nulling live first leaves auto playing).
- E4: D3 runs every test file matching `UtilityScreen|DefaultChatScreen` by grep (29 files at c1ae63c43), not a fixed list.
- Settled: MC-14183 (pre-opt-in load failure is silent).
