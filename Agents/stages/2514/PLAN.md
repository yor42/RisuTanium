STATUS: PLAN READY

## r2 changes (after Gate 1 ttsb-gate1-r1 [REJECT], GATE1b.md)
- Finding 1 (reload inside the same WebView): two layers, and both end in one reducer operation, `TtsSession.endPage()`.
  - Native page-start hook (primary). `RendererLossClient` is already the wrapper around wry's client on API 26+, and it already forwards `onPageStarted`. It gains a page-start callback. MainActivity passes one that calls `TtsHost.shared.pageStarted()` for the live view. It fires on every main-frame document load, needs no page JS, and does not bump the listener generation.
  - Page-nonce backstop (every API level, and the case of a missed hook). Every `tts.*` command carries a per-document page nonce, and the channel bind sends a `tts.page` hello. A command with a different nonce ends the old page first. A command with a retired nonce is dropped.
  - Not used: reply-proxy identity. Whether androidx gives a new `JavaScriptReplyProxy` after a same-WebView reload is UNVERIFIED: the proxy is per frame, and the frame host can be reused. The nonce gives a deterministic rule.
  - Tests K12, K13 and T24; mutants M43-M50. D9 is now a real in-WebView `location.reload()`.
- Editorial 2: D14 gains a fallback ladder: drop the flag if it turns CAN_DUCK into LOSS_TRANSIENT, and record an engine that ignores the volume. The ladder never stops on a chime (MC-14437). Conditional open item O5.
- Editorial 3: D10 is now required. It checks the retry after an engine is re-enabled, which proves that `visibilitychange` re-arms `ready`.
- Replaced: the r1 rule that the listener generation was the only page identity. It stays only for WebView recreation.

## r1 changes (condensed; Gate 1 round 2 closed F1-F4, E1 and E2)
- F1: kind `engine-unavailable` from `start()` after `ready()`.
- F2/F3: kind `hidden`. The shim posts nothing while hidden. A hidden stop or refusal ends as Stopped with no notice.
- F4: pause-when-ducked focus, and the duck from the next chunk (MC-14437).
- E1: settings fallback. E2: per-speak proxy and listener generation.

## Summary
- Adds an Android TextToSpeech bridge over the existing main-frame host channel (`__risuTaniumHost`). A page shim gives it the `NativeHost {synth, Utterance}` shape, so `nativeSpeech.ts` keeps its owner, era and watchdog logic.
- Kotlin pieces, all JVM-tested:
  - a pure reducer `TtsSession`: ids, hidden, focus with grace, duck, lazy chunks, listener generation, page nonce and retired pages;
  - a pure `TtsPolicy`: chunks, language verdict, encoders, settings intents;
  - the edge `TtsHost`;
  - a `tts` parser in `BridgeScope`;
  - a page-start callback on `RendererLossClient`.
- TS pieces:
  - `src/ts/android/ttsBridge.ts`;
  - the page nonce and `tts.page` hello in `hostBridge.ts`;
  - routing of `event:'tts'`;
  - three new failure kinds (`language-unavailable`, `engine-unavailable`, `hidden`) with one code table;
  - three notices, and a grouped device-voice select.
- A page reload, or a new WebView, stops the old page's speech. The bridge wins in the app (O1). No persisted-format change. No open product question blocks the plan; O5 is conditional on D14.

## Requirements and scope
- Scope: #2514 and #2409. MC-13850 item 1 is a scope cut that this ticket builds.
- Binding rulings (all Kind: product ruling, in `Agents/mc/ttsbridge.md`):
  - MC-14430: the bridge.
  - MC-14431 (R1): hidden or screen off stops, drops the queue and releases focus; no foreground service.
  - MC-14432 (R2): a notice plus a TTS-settings button; never another language.
  - MC-14433 (R3): all installed voices, grouped.
  - MC-14434 (P1): network voices left out; a stored one is treated as missing.
  - MC-14435 (P2): a hidden stop ends Stopped, with no notice.
  - MC-14436 (P3): a device-voice reply that finishes while hidden is not spoken and shows no notice. MC-14182 item 3 stays for server voices.
  - MC-14437 (O3): a may-duck loss lowers the volume from the next chunk; never a stop.
- Also required:
  - Transient may-duck focus for the reading only.
  - Pause/Stop mapping, rate and pitch.
  - Ids, events and stale rejection; page end on reload and on a new WebView.
  - Init failure, missing engine and timeout.
  - CJK text.
  - Three notices, with the new keys in all 8 locales.
  - The lifecycle contract proposal.
- Out of scope (leftovers):
  - Upstream roleplay `ttsMode:'webspeech'` (`tts.ts` `sayTTS`/`stopTTS`) stays Web Speech only and still silent on Android; its data is untouched (MC-175).
  - Manual Read aloud onto the player (MC-13911).
  - First-audible signal and the auto Pause UI (#2372 leftovers).

## Approach and stages
**Host channel.** Unchanged and accepted by Gate 1: `acceptsBridgeMessage` admits the main frame on the app origin only, and events already flow host to page. In the legacy separate-object mode there is no device voice.

**Protocol.** Frozen in S0 as `src-tauri/gen/android/app/src/test/resources/tts-host-messages.json`. The Kotlin encoder test and Vitest both read it (MC-329: page fixtures are the producer's bytes).

Page to host. Every message carries `page` first (r2):
| Message | Kind | Args |
|---|---|---|
| `tts.page` | post | `[page]` (hello, sent at channel bind) |
| `tts.init` | request | `[page]` |
| `tts.voices` | request | `[page]` |
| `tts.speak` | post | `[page, id, text, voice\|null, locale\|null, rate\|null, pitch\|null]` |
| `tts.stop` | post | `[page, id]` |
| `tts.openSettings` | request | `[page]` |

Argument rules:
- `page` matches `^[A-Za-z0-9]{16,64}$`.
- `id` matches `^[A-Za-z0-9-]{1,64}$`.
- `text` is non-blank and at most 262144 chars.
- `rate` and `pitch` are finite and clamped to 0.25..4.
- Wrong arity is dropped.

Host to page:
- Init and voice replies: `{id, method, ok:true, voices:[{name,lang,installed,network}], defaultVoice}`, or `{ok:false, code:'engine-missing'|'init-failed'|'init-timeout'}`.
- Settings reply: `{id, method:'tts.openSettings', ok}`.
- Events: `{event:'tts', id, type:'start'|'done'|'error'|'stop', code?}`.
  - Error codes: `language-unavailable`, `voice-unavailable`, `focus-denied`, `hidden`, `not-ready`, `synthesis`, `service`, `output`, `network`, `invalid`.
  - Stop codes: `stopped`, `superseded`, `hidden`, `focus-lost`, `page`.

**Native.** `TtsSession` emits effects, and `TtsHost` applies them on the main thread.
- Engine and init:
  - One process-wide `TextToSpeech`, created lazily on `init`, with a 5 s init timeout.
  - `onInit` ERROR with no engines gives `engine-missing`.
  - Manifest `<queries>` gets `android.intent.action.TTS_SERVICE` (API 30+).
- Speak:
  - Refused with `hidden` while hidden, and with `not-ready` before init.
  - Otherwise the order is language verdict, focus request, speak.
  - A new id supersedes the old one (`stop superseded`).
- Chunks:
  - `TtsPolicy.chunks` packs whole sentences up to a 200 UTF-16-unit soft cap, never above `getMaxSpeechInputLength()`. Sentence ends: `. ! ? 。 ！ ？` and newline.
  - A longer sentence splits at whitespace, then hard at the cap, never inside a surrogate pair.
  - Chunks are spoken lazily as `id#k`. Chunk k=0 uses QUEUE_FLUSH; chunk k+1 is spoken on `done id#k`, at the current volume.
  - One `done` follows the last chunk. An error on any chunk drops the rest.
- Callbacks are posted to main and checked against the current id; a stale callback has no effect.
- Rate and pitch: the profile value, else the system default (`Settings.Secure` TTS_DEFAULT_RATE/PITCH ÷ 100), set before every speak.
- Audio attributes: USAGE_MEDIA plus CONTENT_TYPE_SPEECH.

**Focus.** Unchanged from r1, apart from the D14 ladder.
- The request is AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK through AudioFocusRequest, with `setWillPauseWhenDucked(true)` on API 26+. API 24-25 use the legacy call.
- Denied focus gives `error focus-denied`.
- A 400 ms grace (soft) runs after the final `done`. A speak inside it reuses the focus. Stop, error, hidden and page end abandon at once.
- LOSS and LOSS_TRANSIENT stop with `focus-lost`.
- LOSS_TRANSIENT_CAN_DUCK (MC-14437):
  - It sets `ducked`, and later chunks or utterances carry `KEY_PARAM_VOLUME` 0.2 (soft).
  - GAIN or abandon clears it.
  - The chunk already playing finishes at full volume.
- The platform premises are UNVERIFIED; D14 and its ladder check them.

**Page life (r2, Finding 1).** `TtsSession` holds three pieces of page state:
- `generation`: bumped only by `newPage()`, and captured by each `HostMessageListener` at construction;
- `page: String?`: the current page nonce;
- `retired`: the last 8 ended nonces.

One operation, `endPage()`, does the following:
- if an id is current, it sends `stop page` to that id's proxy (best-effort; the proxy may be dead);
- it emits EngineStop, drops the pending lazy chunks, cancels the grace and abandons focus;
- it forgets the id and its proxy;
- it moves `page` into `retired` and sets `page = null`.

Triggers:
- `onWebViewCreate` calls `TtsHost.newPage()`, which is `endPage()` plus a generation bump. A command from an old listener is dropped (E2, kept).
- The page-start hook calls `TtsHost.pageStarted()`, which is `endPage()` only. The same listener serves the new document, so its commands must still pass.
  - `RendererLossClient(wry, onPageStart: (WebView?) -> Unit = {}, onGone)`. The default sits before the trailing `onGone` lambda, so existing call sites and `RendererLossTest` still compile.
  - `onPageStarted` calls `onPageStart(view)` inside a try/catch that logs the class name only, then forwards to wry. The wry forward always happens.
  - MainActivity's `installRendererLossClient` passes `{ view -> if (view === liveWebView) TtsHost.shared.pageStarted() }`.
  - The hook exists on API 26+ only (the wrapper is `@RequiresApi(O)`, minSdk 24). The initial load of each view also fires it, as a no-op after `newPage()`.
- Nonce rule (backstop). Every `tts.*` command is handled in this order:
  1. old listener generation: drop;
  2. `page` in `retired`: drop, with no reply and no effect;
  3. `page != this.page`: run `endPage()` if `this.page != null`, then set `this.page = page`;
  4. handle the command.

  A late message from the old document, queued around the page-start, carries a retired nonce, so it cannot restart speech whatever the Chromium timing. Within one WebView only one main-frame document exists, so the nonces never alternate legitimately.
- The proxy is bound per speak, as in r1: the proxy of the message that spoke an id gets that id's events. `init`, `voices` and `openSettings` reply to their own sender.
- `onStop`/`onStart` call `visible(false/true)`, as in r1. `onDestroy` shuts the engine down.

**Page nonce (TS, r2).**
- `hostBridge.ts` holds one nonce per document: 16 random bytes in hex, made lazily at the first bind and never at module load (I7). It is exported as `hostPageNonce()`.
- `bind()` sends `{bridge:'tts', method:'page', args:[nonce]}` next to the three subscribes, once per channel object. Rebinding inside the same document sends the same nonce, so it ends nothing.
- On Android the boot binds through `vaultBoot()` in `bootstrap.ts`, so the hello goes out at every boot without any TTS use. It is the backstop and has no latency bar.
- `ttsBridge.ts` puts `hostPageNonce()` first in every command. Utterance ids are `<nonce>-<n>`.

**Open settings** (E1, unchanged). `TtsPolicy.settingsIntents()` gives `com.android.settings.TTS_SETTINGS`, then `Settings.ACTION_SETTINGS`. They are tried in order and `ActivityNotFoundException` is caught. The reply is `ok` if either one started.

**Pause** (MC-13920 item 1), **language verdict** (R2), **voice list** (R3/P1). Unchanged from r1:
- Missing named voice: `voice-unavailable`.
- `notInstalled`, `isLanguageAvailable` < 0 and ERROR_NOT_INSTALLED_YET: `language-unavailable`.
- The voice list is a `<select>` with the default first, then an `<optgroup>` per language.

**Page shim (`ttsBridge.ts`).** Unchanged from r1 apart from the nonce.
- `androidTtsHost()` is null without a channel.
- `availability()` is `'unknown'` while init is pending, `'available'` after ok, and `'unavailable'` after a failed init.
- `ready(signal)` gives `'ready'` or `'no-engine'`, with an 8 s bound, and retries after the next visible `visibilitychange`.
- `speak(u)` posts nothing while `document.visibilityState === 'hidden'` and settles `hidden`.
- Event translation:
  - `done` calls `onend`.
  - `error <code>` calls `onerror({error: code})`.
  - `stop hidden` calls `onerror({error:'hidden'})`.
  - Any other stop calls `onerror({error:'interrupted'})`.
  - An event for a non-current id is ignored.
- `cancel()` sends `tts.stop`. `openSpeechSettings()` sends `tts.openSettings`.

**Adapter, kinds, notices.** Unchanged from r1:
- `defaultHost` prefers the bridge.
- `start()` awaits `ready`.
- `listVoices` keeps installed, non-network voices.
- One `nativeFailureOf` table maps the codes.
- FAILURE: `engine-unavailable` → `failNoDeviceSpeech`, `language-unavailable` → `failLanguageData`, `hidden` → `failGeneric`. `hidden` is never shown.
- `endOfFailure` and `onAutoChange` end `hidden` as Stopped.
- `actionOfFailure` gives `settings` or `tts-settings`.
- Result kind `unavailable` → `failNoDeviceSpeech`.
- `focus-lost` keeps today's outside-stop outcome.

**Stages** (one application writer at a time):
- S0: fixture.
- S1: Kotlin, manifest and JVM tests.
- S2: page bridge, nonce, adapter, kinds, `manualReader`, view and Vitest.
- S3: UI, `en.ts` and tests.
- S4: translator.
- S5: device rows.

## Expected files
| Files | Writer |
|---|---|
| `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`: `BridgeScope.kt` (`"tts"`, `BridgeCommand.Tts*`, `page` arg); new `TtsPolicy.kt`, `TtsSession.kt` (no android imports), `TtsHost.kt` (`TtsHost.shared`, `newPage`, `pageStarted`); `HostMessageListener.kt` (route, generation, per-speak proxy); `RendererLoss.kt` (`onPageStart` parameter, r2); `MainActivity.kt` (onStart/onStop/newPage/onDestroy, the generation passed to the listener, the page-start callback in `installRendererLossClient`); `src/main/AndroidManifest.xml` (`<queries>` only). Tests: `TtsSessionTest.kt`, `TtsPolicyTest.kt`, additions to `BridgeScopeTest.kt` and `RendererLossTest.kt` (r2); `src/test/resources/tts-host-messages.json` | S1 coder |
| `src/ts/android/hostBridge.ts` (`subscribeTtsEvents` cleared in `release()`; `hostPageNonce()` and the `tts.page` hello in `bind()`, r2); new `src/ts/android/ttsBridge.ts`; under `speech/`: `adapters/nativeSpeech.ts`, `types.ts`, `manualReader.ts`, `voiceView.ts`, `voiceUiEntry.ts`. Tests: new `ttsBridge.test.ts`, `ttsManifest.test.ts`, `speech/tests/nativeSpeech.android.test.ts`; additions to `nativeSpeech.test.ts`, `manualReader.test.ts`, `voiceView.test.ts`, `speechNodeLoad.test.ts`, `hostBridge.test.ts` (the exact bind list in "the host is asked for the gesture inset…" gains the hello; r2) | S2 coder |
| `src/lib/Utility/readAloudState.svelte.ts`, `UtilityReadAloud.svelte`, `src/lib/Manager/ManagerAssistantVoice.svelte`, `ManagerVoiceProfileForm.svelte`, `src/lang/en.ts`; tests `readAloudState.auto.svelte.test.ts`, `UtilityScreen.readAloud.svelte.test.ts`, `ManagerVoice.svelte.test.ts` | S3 coder |
| `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts` | S4 translator |
| `Agents/mc/ttsbridge.md`, `Agents/stages/<issue>/STAGE_HANDOFF.md` | session |

New `utility.voice` keys: `failNoDeviceSpeech`, `failLanguageData`, `openSpeechSettings`, `deviceVoiceOption(name, language)`, `deviceVoiceMissing(name)`, `deviceVoicesNone`. `player.ts` and `playerModel.ts` are unchanged.

S2 note: other suites may also assert the full `fake.posted()` list after a bind. The coder greps `src/**/*.test.ts` for `posted()).toEqual` and adds the hello to each exact list. A filtered `postedTo(...)` assertion needs no change.

## Invariants and compatibility
- I1: exactly one terminal event per speak id.
- I2 (r2): a non-current id's event or stop has no effect on either side. So has a command from an old listener generation or one carrying a retired page nonce. Events go only to the proxy that spoke the id.
- I3: focus is transient may-duck with pause-when-ducked. It is requested before speaking and abandoned at stop, error, hidden, page end or grace expiry.
- I4: nothing is spoken while hidden.
- I5: no language substitution.
- I6: global Stop (era) and supersede still silence the bridge.
- I7: Node-safe module load. The nonce is made at bind, never at import.
- I8: a `hidden` failure never yields a notice.
- I9: failure kind `unavailable` keeps `failPlayback` for clip failures.
- I10: while ducked, every later chunk or utterance is at reduced volume until GAIN or abandon.
- I11 (r2): a new document in the live WebView ends the old page's speech. On API 26+ the page-start hook does it, before any new-page JS. On every API level, the new page's first host bind does it at the latest. After the end, no lazy chunk of the old id is spoken, and no message from the old document can start speech.
- I12 (r2): `RendererLossClient` still forwards every override to wry with wry's result. A throwing page-start callback never blocks the forward.
- No stored shape change (MC-350, MC-175, MC-223).
- Security: main frame and app origin only; arguments bounded or dropped; logs carry no text and no nonce.
- Server voices are untouched by the hidden rules (MC-14182 item 3).

**Proposed `criticalContracts` entry** (lane A edits the policy): `playback-cancel-lifecycle`.
- Scope: start, stop, supersede, era, owner, token, watchdog, focus, duck, host stop, page end (generation, nonce, page-start hook) in `ttsPlayback.ts`, `speech/player*.ts`, `speech/adapters/*`, `manualReader.ts`, `autoRead.ts`, `ttsBridge.ts`, the hello in `hostBridge.ts`, `Tts*.kt` and the hook in `RendererLoss.kt`.
- Failure scenarios: speech outlives Stop or its page; a hung handle; focus held while idle; a stale callback ends a newer reading; full volume over a ducking request.
- Gate 2: `opus-reviewer` with this contract, plus `security-boundary` for the parser (MC-13921).

## Acceptance scenarios
- A1: without Web Speech in the app, Test voice and Read aloud speak through the bridge; Stop silences.
- A2: hidden or screen off stops speech and releases focus. The reading ends Stopped with no notice (P2).
- A3: no data for the language gives the `failLanguageData` notice, and the button opens TTS settings; nothing is spoken.
- A4: installed voices are grouped by language; a missing stored voice is kept.
- A5: missing engine, init failure or timeout give `failNoDeviceSpeech`/`settings`, on first use and later, within 8 s. After an engine is installed or re-enabled and the user returns, the next attempt speaks without a reload (r2, Editorial 3).
- A6: focus is transient may-duck, held across consecutive chunks and released after the grace or stop. LOSS and LOSS_TRANSIENT stop. CAN_DUCK lowers the volume from the next chunk until GAIN.
- A7: stale events and old listener generations are ignored; supersede works.
- A8: Korean and mixed text survive chunking whole.
- A9: Web Speech pages are unchanged, except that `language-unavailable` and `voice-unavailable` keep their kinds.
- A10 (r2): a new page life stops old speech, whether it is a new WebView or a reload or navigation inside the same WebView. No lazy chunk of the old id follows, and Stop or Read aloud on the new page works.
- A11 (P3): an auto reading that starts while hidden posts no `tts.speak` and shows no notice; server voices are unchanged.

## Required tests
The pre-fix base is origin/main 1ff37453f. Every reproducer is DESIGNED, NOT DEMONSTRATED. A new-rule guard covers a unit absent on the base; its mutants make it binding. The listed pre-fix failures are assertion failures on existing exports.

| id | scenario | class | pre-fix base / expected failure | fixture |
|---|---|---|---|---|
| T1 | A1: default host with no speech globals and a fake channel answering `tts.init` ok; `play()` posts `tts.speak` (with `page`) and settles ok on `done` | regression reproducer | availability `'unavailable'` | S0 fixture replies |
| T2 | A3: host `error language-unavailable` gives that kind | regression reproducer | `synthesis-error` | `nativeSpeech.test.ts` fakeHost |
| T3 | `failureCopy`: `language-unavailable`→`failLanguageData`, `engine-unavailable`→`failNoDeviceSpeech`, `unavailable` stays `failPlayback` | regression reproducer | first two give `failGeneric` | none |
| T4 | A5 later attempt: result kind `unavailable` gives `failNoDeviceSpeech`/`settings` (manual, auto, Manager) | regression reproducer | `failDevice` | auto harness, `UtilityScreen.readAloud`, `ManagerVoice` |
| T4b | A5: an ended or snapshot `engine-unavailable` shows `failNoDeviceSpeech`/`settings` | regression reproducer | `failGeneric`/`retry` | auto harness; `UtilityScreen.readAloud` |
| T16 | A5 first use, adapter: `ready` gives `no-engine`; the run ends `failed engine-unavailable` and `synth.speak` is never called | regression reproducer | speaks, end `done` | fakeHost plus `ready` |
| T17 | A5 first use through the real shim from an uncached state (late `ok:false`, and the 8 s timeout); no `tts.speak` | regression reproducer | availability `'unavailable'`, then `failDevice` | S0 fixture, fake timers |
| T5 | A3: `failLanguageData` gives `tts-settings` with a channel; the button calls `openSpeechSettings` | regression reproducer | `retry` | auto harness, `UtilityScreen.readAloud` |
| T5b | A9: without a channel the action is null | new-rule guard | none | same |
| T6 | A4: `listVoices` drops `installed:false` and `network:true` | regression reproducer | all returned | fakeHost with flags |
| T7 | A7: the shim ignores an old id's `done`; channel release gives `interrupted` | new-rule guard | none | fixture events |
| T8 | A5: `ready()` gives `no-engine` within 8 s; the failed init is retried after a visible `visibilitychange` and then gives `ready` | new-rule guard | none | fake timers |
| T9 | A4: voices re-fetched after visible; a named voice is found on first use | new-rule guard | none | fixture |
| T10 | A9: existing Web Speech cases | compatibility guard (passes before and after) | none | existing |
| T11 | O1: with a channel and Web Speech, the bridge is used | new-rule guard | none | both fakes |
| T12 | I7: Node load of the speech barrel, `ttsBridge` and `hostBridge` reads no window or crypto | compatibility guard (passes before and after) | none | `speechNodeLoad.test.ts` |
| T13 | manifest `<queries>` TTS_SERVICE | regression reproducer (file-text assertion) | element absent | real manifest |
| T14 | A4: `deviceVoiceGroups` grouping and order | new-rule guard | none | choices |
| T15 | A4/A3 UI: select for device, input for server; Test voice notice button | new-rule guard | none | `ManagerVoice` rig |
| T18 | A2/P2 chain: real session, adapter and shim; `stop hidden` gives a `failed` snapshot of kind `hidden` and no more `tts.speak` | new-rule guard | none | `nativeSpeech.android.test.ts` |
| T19 | Code table over every native, stop and Web Speech code | new-rule guard | none | fixture code lists |
| T20 | A2/A11 UI auto: `snap('failed',{kind:'hidden'})` while running and at index 0 gives no notice, status `stopped`, `session.stop` once | regression reproducer | `failGeneric`/`retry` shown | auto harness |
| T21 | A2 manual and Test voice: `hidden` ends `{kind:'stopped'}`; no notice | regression reproducer | end `failed`; `failGeneric` text | `manualReader.test.ts`; `ManagerVoice` |
| T22 | A11: while hidden, no `tts.speak` and kind `hidden`; a visible speak answered `error hidden` gives kind `hidden` | new-rule guard | none | `nativeSpeech.android.test.ts` |
| T23 | MC-14182 item 3: a server clip auto reading while hidden still plays | compatibility guard (passes before and after) | none | `autoRead`/clip fakes |
| T24 (r2) | A10 page side: on a fake channel the first bind posts `{bridge:'tts',method:'page',args:[n]}` once, with `n` matching `^[A-Za-z0-9]{16,64}$`. Rebinding to a new channel object posts the same `n`. `tts.init`, `tts.speak`, `tts.stop` and `tts.openSettings` from the shim carry `n` first, and speak ids start with `n-`. The bind list of the existing "asked … once per channel object" test gains the hello | new-rule guard | none (the existing exact-list test is updated, not a reproducer) | `hostChannelFake`; S0 fixture command bytes |
| K1 | A2: `visible(false)` while speaking gives EngineStop, AbandonFocus, `stop hidden`; a later speak gives `error hidden` | new-rule guard | none | `TtsSessionTest` |
| K2 | A6: RequestFocus(TRANSIENT_MAY_DUCK, pauseWhenDucked=true) before Speak; denied gives `focus-denied` | new-rule guard | none | same |
| K3 | A6: grace reuse, expiry abandon, stop abandons at once | new-rule guard | none | same |
| K4 | A6: LOSS and LOSS_TRANSIENT give `focus-lost`; CAN_DUCK gives the next Speak at 0.2, GAIN gives 1.0, abandon resets | new-rule guard | none | same |
| K5 | A7: stale done/error/stop ignored; `stop superseded`; one terminal per id | new-rule guard | none | same |
| K6 | A5: `init-timeout` at 5 s, `engine-missing`, `not-ready` | new-rule guard | none | same |
| K7 | A10/E2: `newPage()` stops, forgets the id, abandons and bumps the generation; an old-generation command has no effect; events for id A go to A's proxy even after a later `init` from another proxy of the same page | new-rule guard | none | same |
| K8 | A3: `languageVerdict` table; no substituted locale | new-rule guard | none | `TtsPolicyTest` |
| K9 | A8: chunk bounds, surrogates, CJK; lazy k+1 on `done #k`; an error drops the rest | new-rule guard | none | `TtsPolicyTest`, `TtsSessionTest` |
| K10 | Protocol: encoders equal the fixture; the parser drops a bad id, a bad `page` (15 chars, 65 chars, a `-`), overlong text, non-finite rate and wrong arity | new-rule guard | none | `BridgeScopeTest` plus fixture |
| K11 | E1: settings intents order and fallback | new-rule guard | none | `TtsPolicyTest` |
| K12 (r2) | A10 nonce backstop. Page A inits, then speaks `A-1` with 3 chunks; Speak `A-1#0` is applied. (a) A `tts.page` from nonce B on the same generation and a different proxy emits `stop page` for `A-1` to A's proxy, EngineStop and AbandonFocus. (b) A later engine `done A-1#0` gives no Speak (`A-1#1` dropped) and no terminal event. (c) A `tts.speak` from A (retired) gives no RequestFocus, no Speak and no event. (d) A `tts.speak` from B speaks normally. (e) The same holds when B's first command is `tts.init` or `tts.speak` instead of `tts.page`. (f) A second `tts.page` from the current nonce B ends nothing | new-rule guard | none | `TtsSessionTest`, fake proxies |
| K13 (r2) | A10 native hook. Session: while `A-1` speaks chunk 0, `pageStarted()` gives `stop page`, EngineStop and AbandonFocus; `done A-1#0` speaks nothing; the generation is unchanged, so a `tts.page` and then a speak from nonce B on the same listener generation speaks; a speak from A is dropped. Client (in `RendererLossTest`): `RendererLossClient(delegate, onPageStart = rec) {…}`; `onPageStarted(null, url, null)` calls `rec` once and still forwards `"started"` with the url; a throwing `onPageStart` still forwards; the existing `everyForwardReachesTheDelegateAndReturnsItsResult` and `theClientDeclaresEveryOverrideOfWrysClient` pass unchanged (compatibility guard part) | new-rule guard, plus compatibility guard for the unchanged forwards (passes before and after) | none | `TtsSessionTest`; `RendererLossTest` `RecordingClient` |

Neighbour suites: `src/ts/process/utility/speech`, `src/ts/android`, `src/lib/Utility`, `src/lib/Manager`, `src/lang`, plus any suite with an exact `fake.posted()` bind list (S2 grep); then `pnpm check`, and `gradlew testDebugUnitTest` in `src-tauri/gen/android` (JDK 17, CI `android-jvm`).

## Mutants to kill
Each mutant breaks one rule; the named test must fail.
- Bridge and adapter:
  - M1 `defaultHost` ignores the bridge: T1.
  - M2 the shim accepts any id: T7.
  - M3 `language-unavailable` goes to `synthesis-error`: T2, T19.
  - M8 Web Speech first: T11.
  - M9 no refresh after visible: T9.
  - M10 unbounded `ready`: T8, T17.
  - M51 (r2) no init retry after visible: T8.
- A5: M27 `no-engine` gives `failure('unavailable')`: T16, T17. M28 FAILURE `engine-unavailable` gives `failPlayback`: T3, T4b. M27b `start()` skips `ready`: T16.
- Hidden: M29 `stop hidden` gives `interrupted`: T18, T19. M30 `nativeFailureOf('hidden')` gives `synthesis-error`: T19, T22. M31 `onAutoChange` intercept removed: T20. M32 `endOfFailure` ignores `hidden`: T21. M33 the shim posts while hidden: T22.
- Notices and list: M4: T3. M5: T4. M6: T5. M41: T5b. M42: T3. M7: T6.
- Manifest: M11: T13.
- Hidden, focus, duck and ids:
  - M12, M13: K1.
  - M14, M15, M36: K2.
  - M16, M17, M18: K3.
  - M34 CAN_DUCK ignored, M35 CAN_DUCK stops, M37 GAIN does not restore: K4.
  - M40 all chunks queued at once: K9.
  - M20: K5. M21: K6.
  - M22 `newPage` keeps the id, M39 old generation accepted: K7.
- Page life (r2):
  - M43: a command with a new nonce does not end the old page: K12 (a), (e).
  - M44: retired nonces are not dropped (an old-page speak restarts speech): K12 (c), K13.
  - M45: `endPage` keeps the pending lazy chunks: K12 (b), K13.
  - M46: `endPage` does not abandon focus: K12 (a).
  - M47: `pageStarted()` also bumps the generation, so the new page is muted: K13.
  - M48: `RendererLossClient.onPageStarted` does not call `onPageStart`: K13.
  - M49: a throwing `onPageStart` skips the wry forward: K13.
  - M50: `bind()` does not send the hello, or regenerates the nonce per bind: T24.
  - M50b: the shim omits or misplaces `page`: T24, K10 (the parser drops wrong arity).
  - M52: `tts.page` from the current nonce runs `endPage`: K12 (f).
- Language, chunks, parser, settings: M23, M24: K8. M25: K9. M26, and M53 (r2) a parser accepting a 15-char `page`: K10. M38: K11.

The MainActivity wiring of the hook (the `liveWebView` check, the install on API 26+) is not JVM-reachable: D9 proves it on the device.

## Risks and trade-offs
- Grace length (400 ms, soft) trades focus pumping between sentences against a short hold after the end. The grace keeps one reading's back-to-back sentences under one focus request (MC-14431, "focus only while speaking"), and nothing is held while idle.
- Duck: the chunk already playing cannot be lowered. The platform premises are UNVERIFIED, and D14 with its ladder checks them.
- Page life (r2):
  - API 24-25 have no page-start hook. There the old speech runs until the new page binds the channel (`vaultBoot` after storage load). On a large library that can take seconds. Accepted limitation: the bound comes from the boot, not from the TTS code. The Note 9 (API 29) and the Tab S9 have the hook.
  - Whether `onPageStarted` fires for `location.reload()` and for a navigation in this wry setup is UNVERIFIED; D9 checks it.
  - Its timing against queued old-document messages is moot under the retired-nonce rule.
  - The hook rides on the renderer-loss wrapper, which mixes two concerns in one class. The alternative, a second wrapper, would need its own install ordering against wry and the stall client. I12 and the existing forward tests guard the shared class.
  - Adding the hello to `bind()` changes an exact-list test in `hostBridge.test.ts` and possibly others (the S2 grep). Those are expected edits, not regressions.
- `document.visibilityState` after `onStop` is UNVERIFIED; the native refusal gives the same kind (D7).
- Engines differ (Samsung SMT, Google); device rows check them, and the watchdog bounds a silent engine.
- `<queries>` matters only on Android 11+ (D13 OWED).

## Finding dispositions
Round 2 (GATE1b.md):
- Finding 1 (SUBSTANTIVE, speech survives a page reload in the same WebView): ADDRESSED.
  - Mechanism: the page-start hook on `RendererLossClient` calls `TtsHost.pageStarted()`, which is `endPage()` with no generation bump. The backstop is the page-nonce rule with the `tts.page` hello at bind and the retired-nonce drop.
  - Both drop the lazy chunks and abandon focus.
  - Tests K12, K13 and T24; mutants M43-M50b and M52. D9 is a real in-WebView `location.reload()` with evidence that no WebView was created.
  - Adaptation of the closure condition: the gate asked for "a command from a second proxy". The plan keys page identity on a nonce rather than on proxy identity, because reuse of `JavaScriptReplyProxy` across a same-frame reload is UNVERIFIED. K12 still uses a different proxy for page B, so it also covers the gate's literal case. The reviewer answers ACCEPTED or NOT ACCEPTED.
- Editorial 2 (D14 premise, volume): ADDRESSED in the D14 ladder and O5. It never stops on a chime (MC-14437).
- Editorial 3 (retry after an engine install): ADDRESSED. D10 is required and checks the retry without a reload. T8 asserts the retry after `visibilitychange` gives `ready`, and M51 is added.

Round 1 findings F1-F4, E1 and E2: closed by Gate 1 round 2. E2's listener generation is kept for WebView recreation only.

## Premises
- REOPENED this round (source at 1ff37453f):
  - `MainActivity.kt`:
    - `onWebViewCreate` 355-410: newPage calls 362-367, listener built once per WebView 376-390, the renderer-loss install posted on API 26+ 403-405;
    - `installRendererLossClient` 432-438 (the live view only, wrapping wry's client).
  - `RendererLoss.kt` 23-56: `@RequiresApi(O)`; `onPageStarted` forwarded to wry; trailing `onGone`.
  - `RendererLossTest.kt` 104-195 (the forward tests the change must keep).
  - `HostMessageListener.kt`:
    - 26-79: per-WebView listener, `onPostMessage` with `replyProxy`;
    - 135-149: `dispatch`/`toCommand`, with no page hook;
    - 50-63: proxies stored per subscription.
  - `hostBridge.ts` 222-351: `bind()` sends three subscribes once per channel object; `connectHostBridge`.
  - `hostBridge.test.ts` 30-46: exact bind list.
  - `panelGestureBinding.ts:198-200` (binds only with the phone overlay); `bootstrap.ts:473-479` (`vaultBoot` at every boot); `vaultBoot.ts:37` (`hostChannelPresent`).
  - `app/build.gradle.kts:56`: minSdk 24.
- INHERITED FROM r1 (Gate 1 round 2 verified): every adapter, player, manualReader, voiceView, readAloudState and Manager premise listed in r1, and MC-14430..14437.
- INHERITED FROM r0: BridgeScope 38-40, the hostBridge event chain, proguard, the manifest lacking `<queries>`, CI `android-jvm`, Android 10 WebView has no `speechSynthesis`.
- UNVERIFIED (device rows):
  - `onPageStarted` for `location.reload()` and same-WebView navigation (D9);
  - `JavaScriptReplyProxy` identity across a reload (not relied on);
  - automatic ducking and other-uid players;
  - `setWillPauseWhenDucked` delivery;
  - `KEY_PARAM_VOLUME` honoured;
  - NotificationPlayer may-duck;
  - `visibilityState` after `onStop`;
  - `visibilitychange` on return from Settings (D10);
  - the TTS_SETTINGS action;
  - Note 9 engines and listener mode.

## Open items
- **O5 (conditional; error behaviour; Kind: product ruling if asked).** Asked only if the D14 ladder shows that no request variant delivers LOSS_TRANSIENT_CAN_DUCK to the app, so MC-14437 cannot be implemented on that device.
  - Recommended: accept the overlap (speech keeps full volume over the chime) and never stop.
  - Alternative: stop like a call, which MC-14437 rejected.
  - It blocks nothing before S5.
- **O2.** Lane A owns the `criticalContracts` edit.
- **O4** (session, technical): keep the Stopped status on return.
- **Device plan S5** (Note 9 phone 2, synthetic data, the session APK with its sha recorded; MC-1666 no-ask):
  - D1: `cmd package query-services -a android.intent.action.TTS_SERVICE`; `settings get secure tts_default_synth` and `tts_default_locale`.
  - D2: grouped list.
  - D3: English Test voice, then Stop.
  - D4: Korean and mixed Read aloud.
  - D5: After reply auto reading, plus bar Stop.
  - D6: `dumpsys audio` shows GAIN_TRANSIENT_MAY_DUCK with the pauses-on-duck flag while speaking, and nothing 1 s after the end.
  - D7: HOME and `input keyevent 26` while speaking give silence within 1 s and no focus. On return: Stopped, no notice. CDP reads `document.visibilityState` while hidden.
  - D7b: a reply finishes while hidden (auto). On return nothing is spoken, there is no notice, and logcat shows no `tts.speak`.
  - D8: `is-IS` shows the notice; the button opens TTS settings or the fallback; nothing is audible.
  - **D9 (r2): real in-WebView reload.**
    - Start a Read aloud of a long multi-chunk reply (at least 5 chunks), and wait until chunk 1 is audible.
    - Through CDP `Runtime.evaluate("location.reload()")` on the app page, reload the same WebView. No activity recreate and no rotation.
    - Expected:
      - silence within 1 s;
      - `dumpsys audio` shows no focus within 1 s;
      - logcat shows the TtsHost page-start line and the `stop page`, and no `onWebViewCreate` log line between start and silence (the same WebView);
      - after boot, a new Read aloud speaks and the bar Stop silences it.
    - D9b: the same, with the reload triggered by the app's own restore-reload path if reachable with synthetic data; otherwise only the CDP reload is recorded.
    - If speech continues, the row FAILS: it is a hook-wiring defect, not a limitation.
  - **D10 (r2, required): engine missing and recovery.**
    - `pm disable-user` every TTS engine (D1 list), then cold start; the first Read aloud shows `failNoDeviceSpeech` (A5 first use).
    - Tap the Settings button and leave the app. Then `pm enable` the engines through adb while the app is in the background, and return.
    - Expected: the next Read aloud speaks without a reload, and CDP shows a `visibilitychange` to visible on return.
    - If it does not, record whether `visibilitychange` fired. The retry then needs a reload: an accepted limitation, written in the PR.
    - Re-enable every engine at the end in all cases.
  - D11: `typeof __risuTaniumHost` and `typeof speechSynthesis`.
  - D12 (optional): TalkBack.
  - D13: Android 11+ `<queries>`, OWED (the Tab S9 is asked).
  - **D14 (r2 ladder): CAN_DUCK.**
    - Setup: while a long Read aloud speaks, raise a may-duck request (a sounding notification, or a navigation voice prompt), and record the `dumpsys audio` focus log.
    - Step 1, request with `setWillPauseWhenDucked(true)`.
      - Expected: our loss is LOSS_TRANSIENT_CAN_DUCK; no stop; the next chunk is audibly quieter; full volume after GAIN.
    - Step 2, only if step 1 logs LOSS_TRANSIENT (reading stopped with `focus-lost`).
      - The session rebuilds with the flag dropped (one-line change; K2 and M36 flip to `pauseWhenDucked=false`) and repeats.
      - Expected: CAN_DUCK is delivered and handled as in step 1.
    - Step 3: if neither step delivers CAN_DUCK, ask O5. The code still never stops on a chime.
    - Volume: if CAN_DUCK is delivered but the next chunk is not quieter, the engine ignores `KEY_PARAM_VOLUME`. Record it as an accepted limitation per engine; no other mechanism in this ticket.
    - If no may-duck source can be raised, the row is OWED and the premise stays UNVERIFIED.
- **Artifacts:** this file only (rewritten in place with Write; the Edit tool was not available to this instance).

## Maintainer answers
P1 = MC-14434, P2 = MC-14435, P3 = MC-14436, O3 = MC-14437. O1 bridge-first stands. O4 is a session decision (technical).
