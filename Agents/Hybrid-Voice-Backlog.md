# Hybrid voice · Bring Your Backend implementation backlog

[Design and rationale](Hybrid-Voice-Proposal.md) · [Parent campaign #2150](https://github.com/yor42/RisuTanium/issues/2150) · [Tracker #2373](https://github.com/yor42/RisuTanium/issues/2373)

Draft issue bodies for maintainer review. V01–V13 already belong to the Hybrid campaign, so the labels below use **HV-TTS** for cross-referencing. M1 and M2 are filed as GitHub issues (table below) and are closed; everything is a proposed default, not a maintainer ruling. Each product choice is asked at its ticket's sizing and recorded as an MC entry. Items marked **UNVERIFIED** or **OPEN** are not traced or not decided; see the proposal's [Verification status](Hybrid-Voice-Proposal.md#9-verification-status).

## Filed tickets

| Label | Issue | Milestone |
|---|---|---|
| Tracker | [#2373](https://github.com/yor42/RisuTanium/issues/2373) | |
| HV-TTS-13 | [#2366](https://github.com/yor42/RisuTanium/issues/2366) | M1 |
| HV-TTS-01 | [#2367](https://github.com/yor42/RisuTanium/issues/2367) | M1 |
| HV-TTS-02 | [#2368](https://github.com/yor42/RisuTanium/issues/2368) | M1 |
| HV-TTS-03 | [#2369](https://github.com/yor42/RisuTanium/issues/2369) | M1 |
| HV-TTS-04 | [#2370](https://github.com/yor42/RisuTanium/issues/2370) | M2 |
| HV-TTS-05 | [#2371](https://github.com/yor42/RisuTanium/issues/2371) | M2 |
| HV-TTS-06 | [#2372](https://github.com/yor42/RisuTanium/issues/2372) | M2 |
| HV-TTS-07 | [#2923](https://github.com/yor42/RisuTanium/issues/2923) | M3 and later |
| HV-TTS-08 | [#2924](https://github.com/yor42/RisuTanium/issues/2924) | M3 and later |
| HV-TTS-11 | [#2925](https://github.com/yor42/RisuTanium/issues/2925) | M3 and later |
| HV-TTS-09, 10, 12, 14 | not filed | M3 and later |

Status 2026-12-25: #2366 to #2372 are closed; #2923 to #2925 are open; tracker #2373.

## Rules every ticket follows

- **Engine/UI split (maintainer, 2026-12-19).** Engine first; the polished UI is a separate session with the `frontend-design` skill (project theme tokens win; new theme parts register in `MANAGER_PART_NAMES` in `areaParts.ts` and `MANAGER_REACH` in `registries/manager.ts`). Tickets 03 and 13 have both halves; 01, 02, 04, 05 and 06 are engine.
- **Node-safe lazy load.** Speech modules are imported lazily where a window exists; `utilityConversation.svelte.ts` loads in Node tests and the server. Add a Node-load test beside `utilityConversationNodeLoad.test.ts`.
- **Persistence and credentials.** Persisted data uses the byte store with a forward migration (MC-350). Keys use the connections vault with Keystore wrapping, the MC-883 key-destination rule and empty export for undecryptable keys (MC-3074, MC-3076). See the proposal's section 3.
- **Copy and locales.** UI strings follow `docs/workflow/ui-copy.md`; each new `en.ts` key ships with all seven non-English locales in the same PR.
- **No external probes.** Synthetic local servers and mocks only; paid runs need consent.
- **Unresolved at sizing:** whether MC-7887 ("first Hybrid has no TTS") is superseded, whether Hybrid inherits MC-204 continuation and revision rules, and the UNVERIFIED platform items: Web Speech in the Tauri Android and desktop WebViews, AudioContext autoplay rules, Quick Chat tray ownership (#2259, #2260).

## Delivery order

| Milestone | Work | User-visible result |
|---|---|---|
| M1 | 01 + 02 → 03, plus 13 | Create an assistant from a character or start from scratch. Optionally bind a voice, test it and read a reply. |
| M2 | 04 + 05 → 06 | Play the first sentence of a completed answer while the second is synthesized |
| M3 | 07 → 08 | Opt into earlier speech on eligible live streams and safely use Quick Chat |
| Parallel evaluation | 09, 10 | Evaluate language quality, latency and cost across user-selected routes |
| Later | 11, 12, 14 | Optional expression, streaming audio and custom HTTP mappings |

Treat each speech backend as an independent implementation behind the adapter contract. Existing assistants and character creation must work with no speech service. Require each PR to distinguish runtime evidence from mocks, unit tests and static inspection.

## M1 · Character creation and manual speech

### HV-TTS-13 · Create an assistant from a user’s character

**Independent of voice support. Engine/UI split:** the mapping engine (pure, tested) first, the create screen after in a `frontend-design` session. Add Create from character to ManagerAssistantCreate.svelte and the character menu. Reuse existing card import, task preset selection and assistant asset handling. Keep the existing blank assistant path. Use an explicit mapping preview and create a separate assistant snapshot.

- [ ] Review and edit name, portrait, expressions and persona. Leave the original character and its chats untouched.
- [ ] Never execute character macros, scripts or plugins while mapping. Exclude credentials, routes, permissions, history, active memory and workspace access. No network call to a speech backend before explicit approval.
- [ ] A single character can seed two assistants with distinct IDs, model presets and voices. Deleting the source leaves both snapshots and their retained assets intact.
- [ ] Cancel, unsupported assets, invalid presets and failed writes leave no partial assistant or orphaned asset. Verify text-only setup end to end.

### HV-TTS-01 · Define device-local profiles and exact assistant bindings

**User story.** I can give two assistants different voices even when they use the same model preset.

**Implementation.** Add a pure preference reader and writer under a proposed src/ts/process/utility/speech/ directory, behind an injectable storage seam. Use the lookup and deletion checks from assistants/assistantModel.ts. Keep the initial voice map out of conversation turns, presets and memory. Define Off, explicit device default, missing selection and broken profile separately.

**Storage (traced 2026-12-20, see the proposal's section 3).** `src/ts/chatShell/deviceSettings.ts` is **not** a precedent: it uses plain `localStorage`, and AGENTS.md says persisted kinds use the byte store (`src/ts/storage/store/appStore.ts`) with no platform bypass. The byte store exists on Tauri and the Node server only. The byte store already holds small device-local JSON kinds (`consent/*.json`, `modeldata/providerlists.json`, `derived/plugin-boot/loading.json`), but these are consent and state, not preferences; a new kind needs a key rule, a desktop durable-write allowlist entry and a GC scope. **OPEN, decided at sizing:** (a) a new device-local byte-store key, (b) a field on the assistant record, or (c) the binding in one of those and credentials only in the vault. Whichever is chosen carries a versioned format, a forward migration that keeps data a build cannot read (MC-350), and an explicit rule for `.bin` and `.rtb` inclusion (a binding keyed by assistant UUID is excluded from the `.rtb` UI-prefs set by its own rule). If storage fails, keep a visible session-only fallback. State in the UI copy that a restore onto a new device does not carry voices, if (a) is chosen.

**Acceptance**
- [ ] A test proves the data is read and written through the byte store seam and never through `localStorage`. An unknown or newer version is preserved on read and never overwritten.
- [ ] Renaming, switching presets and changing workspace do not reassign the voice.
- [ ] Duplicate and imported assistants do not acquire automatic playback. Unknown fields survive unrelated edits.
- [ ] Missing, malformed, duplicate, stale and deleting IDs cannot select a different assistant. Unbound Utility and Hybrid remain quiet.
- [ ] Editing a shared profile shows affected assistants and offers a copy. Revoking a profile stops its current playback.

### HV-TTS-02 · Define the speech adapter contract and prove it with two transports

**User story.** I can select a system voice or bring an HTTP service independently of my chat model. I can switch between them without rebuilding my assistant.

**Implementation.** Follow the SpeechAdapter contract in the proposal. Implement a native playback handle and an OpenAI-compatible clip adapter. Gate features by declared capabilities. Review network and credential handling for each transport. Keep character hooks and chat-provider credentials outside the speech path. Credentials: the speech connection's key lives in the connections vault with Keystore wrapping (never `localStorage`), follows the MC-883 key-destination rule (the app-wide TTS key goes only to the default OpenAI host; see `ttsKeyDestination.test.ts`) and exports empty when the Keystore can no longer decrypt it, after a confirm whose cancel writes no file (MC-3074, MC-3076; code in `src/ts/drive/exportKeys.ts`, `ExportKeyReader` and `backuplocal.ts`, read but not executed). **OPEN:** a user-defined speech connection needs a new provider or slot kind (`ConnectionProvider` and `SERVICE_SLOTS` are closed lists), which is a persisted-format change. Load adapters lazily (Node-safe). Web Speech in the Tauri Android WebView and the desktop WebView is UNVERIFIED: `tts.ts` skips silently when `speechSynthesis` is missing; the native adapter must report unavailable, not fail.

- [ ] A native voice requires no URL, API key, HTTP response or decoded clip. Its completion and error events are owner-checked. Do not claim offline use if the system engine’s locality is unknown.
- [ ] For the compatible HTTP adapter only, submit model, voice, input and response_format to the user-approved speech endpoint. Prevent duplicate path segments. Test authenticated and anonymous connections.
- [ ] Changing adapters previews unsupported options. Neither language, paid services nor destination hosts change implicitly.
- [ ] Abort, malformed payloads, oversized audio, timeout, 401, 422, 429, 5xx and wrong content type are handled without stopping chat.
- [ ] Missing health endpoint does not break a compatible provider. Unsupported optional fields are omitted.
- [ ] No global key, text hook, audio hook, redirect, provider fallback or translation runs implicitly. Verify with sentinels and captured requests.

### HV-TTS-03 · Assistant Voice editor and manual reply controls

**Depends on 01 and 02. UI ticket under the engine/UI split (maintainer, 2026-12-19):** the engine and state wiring land first; the polished screen is a separate session using the `frontend-design` skill, with project theme tokens winning and new parts registered in `MANAGER_PART_NAMES` (`areaParts.ts`) and `MANAGER_REACH` (`registries/manager.ts`). Strings follow `docs/workflow/ui-copy.md`, with all 7 locales. Add a Voice section in ManagerAssistantDetail.svelte, a device connections editor, a preview with a typed example and an action in UtilityScreen.svelte for completed Hybrid replies. Connect global Stop and an owner-scoped Stop. Use the source-of-truth assistant for the displayed conversation.

- [ ] Preview works without creating a chat, memory item or run. Reading a stored turn requires a deliberate gesture.
- [ ] Changing the selected roleplay character or default assistant while a request is pending cannot redirect playback.
- [ ] Keyboard users can preview, stop and repair a missing route. Test translated and right-to-left labels at narrow widths. All supported locales have keys and fallback behavior.
- [ ] Test user gesture restrictions, a missing server and route repair. AudioContext autoplay rules in each WebView are UNVERIFIED; verify at sizing. No automatic replay after audio permission returns.

## M2 · Ordered speech after completion

### HV-TTS-04 · Build a multilingual speech projection and segmenter

**Can start independently.** Implement a pure snapshot-to-source-range module and keep pronunciation normalization separate. Provide incremental and final-input tests. Compare its output with the visible answer and current thought-filtering expectations. No extra LLM or ASR call.

- [ ] Fixtures below pass with input arriving whole, one character at a time and in randomized chunks. Include cumulative snapshots and duplicate snapshots.
- [ ] Unfinished markup is withheld across chunk boundaries. Hidden spans never reach synthesis. Exact source text in the database remains unchanged.
- [ ] A user can inspect and correct pronunciation aliases. Order longest exact matches first and prevent recursive substitutions.

### HV-TTS-05 · Add an interruptible ordered player

**Depends on 02.** Create a speech session with one owner, one output and a monotonically increasing epoch. Import the module lazily so a Node load starts no audio or window access. Bound prefetch to one future clip where supported. Native speech should await its completion event before submitting another utterance. Preserve ttsPlayback.ts global cancellation and in-flight bookkeeping. Exercise the player with fake timers, deferred fetches, deferred decode and out-of-order callbacks.

- [ ] Playback order is deterministic. No overlaps, stale starts, hanging tokens or double releases after Stop, abort, decode failure or ended callback.
- [ ] Pausing stops further submissions and retains bounded audio. Resume validates ownership. Skip never starts a superseded sentence.
- [ ] Roleplay Stop and Web Speech still work. Stopping Hybrid audio alone does not abort LLM text generation.
- [ ] Network failure leaves a recoverable sentence position. No silent route switch or automatic paid retry.

### HV-TTS-06 · Speak completed foreground Hybrid answers

**Depends on 03, 04 and 05.** Integrate a side-effect-only observer into utilityConversation.svelte.ts, importing speech code lazily (a Node-load test beside `utilityConversationNodeLoad.test.ts` proves it). MC-7887 ("first Hybrid has no TTS") must be confirmed superseded, and the maintainer decides whether Hybrid inherits MC-204's continuation and revised-prefix rules, before this ticket starts. Deliver final success once after the existing settlement and keep-alive work. Cover both saved and unsaved foreground turns. Use a turn ID, never a message list index.

- [ ] A tool-advertising request with a normal final reply speaks only the final prose. Internal steps, tool results, reminders, reports and compaction remain silent.
- [ ] In sentence mode, first audio starts before synthesis of the complete long answer finishes. No whole-message request also fires.
- [ ] A failing or never-resolving TTS mock has no effect on send completion, saved data, usage, approval state or keep-alive release.
- [ ] Changing chat, changing assistant, an accepted replacement send and a branch edit invalidate old playback. A refused send creates no new session.

## M3 · Early speech and compact surfaces

### HV-TTS-07 · Observe stable text snapshots without changing tool policy

**Depends on 06.** Pass an optional observer into readStream through settleTurn. Observe after the cumulative assignment. Keep asynchronous work outside the reader. Use a stable raw offset and reconcile the final value once. Preserve the existing useStreaming decision in turnScope.ts.

- [ ] Early mode speaks before completion on an eligible long stream. Final-only mode remains silent until success.
- [ ] Revision of uncommitted text replaces only that part. Revision of already audible text stops narration and offers explicit replay.
- [ ] Empty, repeated and terminal snapshots do not duplicate speech. Aborted, failed, capped and save-failed turns never flush their remaining text.
- [ ] A provider with uncertain thought boundaries falls back to final-only speech. No tools are removed to gain streaming.

### HV-TTS-08 · Share playback ownership between Quick Chat and full Hybrid

**Depends on 06.** Coordinate QuickChatCompact.svelte and UtilityScreen.svelte. Cover multiple renderer instances, compact/full transitions, hidden pages and explicit foreground takeover. Coordinate with [#2259](https://github.com/yor42/RisuTanium/issues/2259) and [#2260](https://github.com/yor42/RisuTanium/issues/2260), both open. Tray ownership and close-to-tray audio release are UNVERIFIED.

- [ ] Opening, resizing, minimizing, restoring or moving a chat does not generate another synthesis request for an already played range.
- [ ] Exactly one foreground owner can speak. Background notifications and scheduled work do not reclaim the speaker.
- [ ] Closing to tray releases audio without ending a running task. Opening a completed report stays silent.
- [ ] If physical-device or cross-window verification is unavailable, leave automatic speech off on that surface and record the gap.

## Parallel and future work

### HV-TTS-09 · Build a listening set that represents users’ characters and languages

Compare the same text across user-selected voices, languages and delivery styles. Include a character with invented names, a multilingual guide and a plain system reader. Randomize presentation and match perceived gain. Rate pronunciation, voice consistency, expressive fit, phrasing, joins and fatigue. Track skipped, repeated or changed words separately. For a backend with voice conversion, optionally hold the source performance fixed.

- [ ] At least 20 utterances across short acknowledgments, technical terms, casual and polite speech, quiet concern, rhetorical questions and longer explanations.
- [ ] Compare complete replies against split sentences for native, self-hosted and hosted routes where available. Include both scripts with whitespace and scripts without it. Report unavailable devices or paid routes separately.
- [ ] Select a default by listening. Preserve user overrides and source recordings. No automatic fine-tuning or permanent sample retention.

### HV-TTS-10 · Measure backend latency, cost and cancellation under load

Run the matrix below with representative routes. Test bounded admission and stale results. Measure whether cancelled work delays the next request. For hosted services, prefer simulated throttling and quota errors. Obtain explicit consent before running a paid benchmark.

- [ ] Report cold and warm latency separately. Include request count, metering units when known, and local resource use where observable.
- [ ] Inject a hung service, lost device, 429, timeout, bad content and low-memory failure. No permanently held queue or unbounded retries.
- [ ] Measure silence after Stop separately from backend idle time. Compare first valid request after cancellation against an idle baseline.

### HV-TTS-11 · Optional voice expression and speaking indicator

Use the assistant's configured delivery preset and real audible playback events. Keep approval, working and error status independent. Respect reduced motion. Avoid inferred mood changes in sensitive conversations.

- [ ] Persona and memory text are absent from the TTS request. Model-provided style hints, if later enabled, select only reviewed presets.
- [ ] Paused, queued and decoding states do not animate the mouth. Users can disable motion while retaining speech.

### HV-TTS-12 · Evaluate streaming audio where supported

Prototype a capability-negotiated stream with a sample-rate declaration, ordered frames, cancellation and bounded jitter buffer. Keep complete-file playback as a fallback. Compare continuous audio against complete sentence clips using the same voice where available.

- [ ] Report onset, gap rate, dropped frames, processing cost and listening scores. Verify actual incremental playback from the chosen backend to the device.
- [ ] Document supported browsers and WebViews, resampling, device changes, backpressure and how partial failure is presented.

### HV-TTS-14 · Offer declarative mappings for additional HTTP services

**Depends on 02.** Allow users to connect services with a different request schema through typed fields. Start with one approved destination returning audio bytes. Support manual speaker IDs and distinguish required from optional fields.

- [ ] Validate a test adapter using a numeric speaker and no model field. Confirm unknown options never enter the request.
- [ ] Placeholder substitution uses structured serialization. Test quotes, Unicode and malicious template-like strings as literal speech text.
- [ ] No executable templates, credential exports, arbitrary redirect targets or automatic activation from character imports.
- [ ] Offer a separate adapter or user-managed bridge when a protocol requires more than the mapping supports.

## Regression fixtures

| Case | Input or sequence | Required result |
|---|---|---|
| K01 | I found it. The next train leaves at noon. | Two natural phrases, no repeated prefix |
| K02 | Yes. Yes. I understand. | Both intentional acknowledgments survive |
| K03 | 오늘 오후 3시 20분에 사과 3개를 사 주세요. | 세 시 이십 분, 세 개 |
| K04 | Le prix est de 12,50 €. | Decimal and currency stay together |
| K05 | Dr. Lee released version 2.1 today. | Abbreviation and version stay intact |
| K06 | “Ready?” she asked. | Closing quotation joins correctly |
| K07 | 確認します。少々お待ちください | Sentence boundary without whitespace and final tail handled once |
| K08 | [Open settings](https://example.invalid/path) | Only the label is eligible |
| K09 | Thought opener split over snapshots, hidden marker, close, visible prose | Hidden marker absent from all outbound speech bytes |
| K10 | Code fence starts in one snapshot and ends three later | Code stays silent, subsequent prose resumes |
| K11 | One sentence, identical snapshot, larger snapshot, identical final | Exactly one playback per source range |
| K12 | Committed prefix corrected after audible playback | Stop and offer replay. No automatic restart |
| K13 | Stop during fetch, decode, scheduled start, playback and ended callback | No new old-epoch audio, no stuck in-flight token |
| K14 | Assistant A and B share a preset. Switch while A decodes. | A stays silent. B uses only its own profile |
| K15 | Tool advertised but never invoked | Existing non-streaming policy retained, final answer segmented |
| K16 | Chat restored from disk, unsaved chat, reminder opened, scheduled report | No auto-read on restore or background. Fresh eligible unsaved answer can speak |
| K17 | IME composition during playback | No premature send or accidental capture of composed text |
| K18 | TTS endpoint unavailable, incorrect key or unexpected redirect | Typed text still completes, no fallback or credential forwarding |
| K19 | هل أنت مستعد؟ لنبدأ. | Recognize Arabic punctuation and preserve reading order |
| K20 | Import a character with a script, a voice URL and a stored API key | No execution, outbound request or credential copy |
| K21 | System voice removed or provider voice renamed | Repair prompt, no silent replacement |
| K22 | Same assistant, new device or different signed-in account | No inherited authorization or automatic playback |
| K23 | Backend limits UTF-8 bytes, alias expansion increases length | Recheck the final payload without splitting graphemes |
| K24 | Metered service reaches user request budget | Stop new submissions and offer manual continuation with an explanation |

## Benchmark worksheet

**Environment.** Record commit, renderer, OS, adapter, route category, voice type, language, network conditions and request grouping. Where relevant include local model and hardware, workload, codec, quota and billing unit. Use the same prompts and output device for matched comparisons. Separate cold start from steady state. Aim for 30 warm trials per principal configuration when authorized and affordable. Report sample counts and flag small-sample p95 estimates.

| Run | LLM | TTS | Question |
|---|---|---|---|
| A | Off | Whole response versus sentence groups | What does segmentation cost in delay, calls and billing units? |
| B | Typical streaming conversation | Off | What is normal first-token time and throughput? |
| C | Same as B | Early sentences, one lookahead | Does overlap improve first sound without starving the LLM? |
| D | Same as B | Only after reply | Is scheduling after completion better under contention? |
| E | Tools advertised | Completed-answer segmentation | How soon after the final text can speech begin? |
| F | Long reply under resource pressure | Early mode, then interrupt | Does cancellation release the next response promptly? |
| G | Same as C | Device voice, HTTP clips, optional audio stream | Which transport improves onset without harming intelligibility? |

**Timing definitions.** Use a single monotonic client clock. Record send acceptance, first visible content, first eligible sentence, first request, bytes ready, decode complete, first audio output estimate, final text and final playback end. Keep server timings as durations. Never subtract absolute timestamps across hosts. Capture physical output separately when claiming audible latency.

**Provisional performance targets for an interactive route.** Treat the correctness and privacy gates as universal. Record latency against each route’s own baseline. Slow or high-cost services can remain manual or grouped.

- Zero stale starts, duplicate ranges, hidden-text disclosures and surprise background playback across regression fixtures.
- Warm median first eligible sentence to output under 2 s for a roughly three-second utterance. Report send-to-sound separately. Include timeouts in failure statistics.
- Stop to silence within 150 ms at p95 on the target output device. Record actual backend cancellation latency separately.
- Under 150 ms of unintended queue starvation at p95 when the following sentence was available early enough. Exclude intended model silence and natural waits for more text.
- Where chat and speech share a device, compare decoding throughput against B and investigate losses above 15%. For hosted routes, report quota pressure and calls per reply. Offer fewer requests or after-reply playback where needed.

**Existing regression anchors.** Extend src/ts/process/utility/tests/utilityConversation.test.ts, utilityConversationNodeLoad.test.ts, assistants/tests/assistantStore.svelte.test.ts and src/lib/QuickChat/QuickChatCompact.svelte.test.ts. Run the existing ttsPlayback, ttsInFlight, tts.cancellation, ttsKeyDestination, ttsHooks, sendChatTts and DefaultChatScreen.ttsStop suites. Check actual test discovery in the checkout. Test the local server through HTTP, then verify real playback from Risutanium Desktop. Log Android and remote browser evidence separately.


