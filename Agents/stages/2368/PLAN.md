STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2368 HV-TTS-02 plan: speech adapter contract, native handle and OpenAI-compatible clip adapter

Designer plan, 2026-12-20, worktree `.claude/worktrees/hvadapter` at a443375b4 (clean). Sources were read at that snapshot; line numbers are evidence for this report, not for code comments.

INCIDENT: the hook denied the Write to the brief's path `C:/Projects/RisuAI/.claude/worktrees/hvadapter/Agents/stages/2368/PLAN.md` (designer has no repository grant). This file is the plan. The Orchestrator should copy it into the worktree.

## Summary
- Engine only: new modules under `src/ts/process/utility/speech/`. Nothing persisted, no `.svelte`, no `en.ts` keys, no change to `sayTTS`, its providers or `stopTTS`.
- Contract: `SpeechCapabilities`, `SpeechAdapter`, `SpeechSegment`, `VoiceChoice`, `SpeechOutput` (clip | stream type only | native handle). `start()` never throws. It resolves to a typed result.
- Clip adapter: POST `<base>/audio/speech` with exactly `{model, voice, input, response_format}`. The URL is fixed when the adapter is built from an approved in-memory connection. There is no app-wide key, hook, translator, interceptor or retry.
- Transport: Tauri (desktop and Android) uses the existing `libraryNativeFetch`, which refuses cross-origin redirects in Rust. A browser page uses `fetch` with `redirect:'manual'` and refuses every 3xx. The adapter never uses the Node `/proxy2` route, because that route follows cross-origin redirects today.
- Native handle: `speak()` waits for `play()`, events are owner-checked, locality is always `unknown`. On a TTS Stop the handle silences itself through `currentTTSSignal()`, so `tts.ts` is untouched.
- Web Speech is probably absent from the Tauri Android WebView (lead: MC-1590, UNVERIFIED), so the native adapter may report `unavailable` on Android (Q1).
- No sizing packet exists in `Agents/stages/2368/`, so every premise below was reopened from source. Product questions Q1 to Q5 block only the behaviour each one names.

## Requirements and scope
In scope (the issue #2368 body; its lane-A notes win over the proposal):
1. Types from proposal section 5 (`Agents/Hybrid-Voice-Proposal.md` lines 259-277), plus a typed failure union and an availability field.
2. Native transport over `window.speechSynthesis`: no URL, key, HTTP or decoded clip. `speak()` waits for the player's slot. Events are owner-checked. Locality is never claimed.
3. OpenAI-compatible clip transport, authenticated and anonymous. No duplicated path segments. Unsupported optional fields are omitted. There are no health or voice-list calls, so a missing endpoint cannot break synthesis.
4. Typed failures for abort, malformed payload, oversized audio, timeout, 401, 422, 429, 5xx and wrong content type. Nothing throws into chat. There is no automatic retry.
5. A pure preview of an adapter change. Language, locality (paid or hosted versus local) and destination host never change implicitly.
6. No global key, text hook, audio hook, redirect, provider fallback, translation or body interceptor. Browser, native and proxy paths are checked independently.
7. Stop silences both new adapters through the existing stop path. Every module loads in Node.

Out of scope: profiles, bindings and storage (#2367), UI (#2369), segmenter (#2370), wiring into chat, streaming adapters, voice discovery for the clip adapter, changes to `tts.ts`, `globalApi.svelte.ts` or `server/node/*`.

## Approach and stages
One PR in four stages, each with its tests written red-before-green through the named mutants.

S1 `types.ts` (types only). It defines:
- `SpeechCapabilities`: the proposal fields plus `availability: 'available'|'unavailable'|'unknown'`, computed when `capabilities()` is called.
- `SpeechSegment`: `{ text, options?: { rate?, pitch?, locale?, style? } }`. It has no destination or voice field.
- `VoiceChoice`: `{ id, label, lang? }`.
- `SpeechOutput`: `{kind:'clip', bytes: ArrayBuffer, mimeType}` | `{kind:'stream', ...}` (type only, no producer) | `{kind:'native', handle: NativeSpeechHandle}`.
- `SpeechStartResult`: `{ok:true, output}` | `{ok:false, failure: SpeechFailure}`.
- `SpeechFailure.kind`: `aborted | stopped | timeout | unauthorized (401/403) | rejected (400/422) | not-found (404) | rate-limited (429, retryAfterSeconds parsed and never acted on) | server (5xx) | http (other) | wrong-content-type | oversized | malformed | redirect-refused | blocked-private | network | credential-unavailable | invalid-input | input-too-long | unavailable | voice-unavailable | synthesis-error`. It carries an optional `status` and a redacted `detail` (200 characters or fewer).
- `SpeechAdapter.start` returns `Promise<SpeechStartResult>`, a deliberate change from the proposal's `Promise<SpeechOutput>` that makes "never throw" a type-level fact.

S2 `clipPolicy.ts` (pure helpers) and `capabilityPreview.ts` (pure).
- `speechEndpoint(base)`:
  - Accepts only `http:` and `https:`.
  - Refuses userinfo, query and hash.
  - Strips trailing `/`.
  - Uses the base as is when its path already ends in `/audio/speech`, and appends `/audio/speech` otherwise. `.../v1` and `.../v1/` give `.../v1/audio/speech`. It never adds `/v1`.
- `classifyStatus`.
- `isAudioContentType`: `audio/*` only (Q-E1).
- `readBounded(response, maxBytes, signal)`: checks Content-Length first, then reads the stream with a cap and cancels the reader on overflow.
- `redactDetail(text, secrets)`: reads at most 2 KiB of the error body, takes `error.message` or `detail`, replaces each secret with `[redacted]` and truncates.
- `previewAdapterChange(from, to)` returns `{kept, dropped:[{option, reason}], confirm:{locality?, destination?, locale?}, voiceReset}`. It never mutates its input, never substitutes a locale and never picks a new voice.

S3 `transport.ts` and `adapters/openaiClip.ts`.

`SpeechTransport = (url, {headers, body, signal}) => Promise<Response>` takes an injected seam. `selectTransport()` is lazy: with no `window` it returns `unavailable`. Otherwise it does `await import('src/ts/platform')`:
- **Tauri:** `nativeSpeechTransport` does `await import('src/ts/network/untrustedFetch')` and calls `libraryNativeFetch(url, {method:'POST', headers, body, signal}, {allowPrivate: conn.allowPrivate, redactHeaders: keyed ? ['Authorization'] : undefined, log: false})`.
- **Browser:** `browserSpeechTransport` calls `fetch(url, {method:'POST', redirect:'manual', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer', ...})`. It treats `type==='opaqueredirect'` or any 3xx as `redirect-refused`.
- **Not used:** `window.userScriptFetch`, `globalFetch`, `fetchNative` without a policy, and `/proxy2`.

`createOpenAIClipAdapter(conn: ApprovedClipConnection, seams?)`:
- The connection is `{baseUrl, model, voice, format: 'mp3'|'opus'|'aac'|'flac'|'wav', key: (() => Promise<string>) | null, allowPrivate: boolean, limits?: {timeoutMs, maxAudioBytes, maxInputCodePoints}}`.
- `format` leaves out `pcm` because `decodeAudioData` cannot decode headerless PCM.
- The factory validates the connection, freezes the URL and returns `{ok:false, failure: invalid-input}` for a bad base.

`start(segment, signal)`:
1. Wraps everything in try/catch, mapping anything unexpected to `network`. It takes `beginInFlight('tts')` and ends it in `finally`.
2. Links the caller signal, `currentTTSSignal()` and its own timeout timer, so a timer firing is reported as `timeout` and an abort as `aborted`.
3. Validates the text: an empty string or a non-string gives `invalid-input`; more than `maxInputCodePoints` (soft default 4096) gives `input-too-long`. No request is sent in either case.
4. For a keyed connection, calls `key()` once. A rejection, an empty or blank value, CR or LF, or a literal `${NAME}` (checked with `isSecretRef` from `secretRefPattern.ts`, a leaf module) gives `credential-unavailable` and no request. A keyed connection never becomes anonymous.
5. Sends exactly one request. Headers: `Content-Type: application/json`, plus `Authorization: Bearer <key>` only when keyed. Body: `JSON.stringify({model, voice, input, response_format})`.
6. Classifies the response and reads the clip with the cap.
7. Reports `listVoices` as undefined and `features` as an empty set. Locality is `device` only for a literal loopback host or `localhost`, otherwise `network`.

Soft defaults: `timeoutMs` 60 s; `maxAudioBytes` 24 MiB.

S4 `adapters/nativeSpeech.ts` and `playback.ts`.

`createNativeSpeechAdapter({voiceId: string|null}, seams?: {host?: () => {synth, Utterance} | null})`. The host is read lazily from `globalThis`.
- `capabilities()` gives `{output:'native', voices:'discoverable', locality:'unknown', features: rate/pitch/locale, availability}`.
- `listVoices(signal)` waits a bounded time for `voiceschanged`.
- `start()` returns `unavailable`, `voice-unavailable` (Q3) or `{kind:'native', handle}` without speaking. It links the caller signal and the `currentTTSSignal()` of that moment.

`handle.play()`:
1. Returns `stopped` if already aborted.
2. Supersedes an active owner: that handle settles `stopped` and `synth.cancel()` runs.
3. Sets the module-level `activeOwner = handle`, takes an in-flight token with the `tts.ts` max-age formula and calls `speak()`.
4. Handles `onend` and `onerror` per handle. A handle that has already settled, or is no longer the owner, ignores the event: it never clears `activeOwner` or releases another handle's token. An error code `interrupted` or `canceled` becomes `stopped`; any other code becomes `synthesis-error`.
5. Runs a watchdog that settles `timeout`.

`handle.stop()` cancels the synth only while that handle is the owner. An abort of the linked signal, which includes `stopTTS` through `cancelTTSPlayback`, calls `stop()`.

`playback.ts`: `playSpeechClip(clip, signal)` calls `playEncodedAudio` (`ttsPlayback.ts`:72-82) under `linkedAbort(currentTTSSignal(), signal)`. A decode error gives `malformed`, an abort gives `stopped`, and a missing `AudioContext` gives `unavailable`. It never calls `tts.ts` `playAudio`, so the postprocessor hooks never run.

## Expected files
- New: `src/ts/process/utility/speech/types.ts`, `clipPolicy.ts`, `capabilityPreview.ts`, `transport.ts`, `playback.ts`, `adapters/openaiClip.ts`, `adapters/nativeSpeech.ts`.
- New tests: `src/ts/process/utility/speech/tests/{speechNodeLoad, clipPolicy, capabilityPreview, openaiClip.request, openaiClip.failures, openaiClip.sentinels, transport.redirect, nativeSpeech, playback, speechStop}.test.ts`.
- Comment-only edit: the `libraryNativeFetch` doc comment in `src/ts/network/untrustedFetch.ts`:78-83 says `libraryTransport.ts` is its only caller and must name the speech transport as a second caller. If the Orchestrator prefers no edits outside `speech/`, see Open item O3.
- Allowed static imports from the new modules: only `../../abortRace`, `../../inFlightWork`, `../../ttsPlayback` and `src/ts/secretRefPattern`. All four are leaf modules with no window access.

## Invariants and compatibility
- I1 **Destination.** The URL is fixed when the adapter is built, from `conn.baseUrl` alone. `SpeechSegment` has no URL field, and extra properties are ignored, so generated text reaches only `input`.
- I2 **Keys.** There is no app-wide key path. The adapter never imports `database.svelte`, `request/secretKey`, `connections/*` or `globalApi.svelte`. MC-883 Q5 says the app-wide key is never sent to a non-default host; here that holds by construction (`tts.ts`:315-331 stays as is). An anonymous request has no `Authorization` header at all.
- I3 **Redirects.**
  - The native path refuses any scheme, host or port change (`streamed_fetch.rs`:815-851 with `sameOriginRedirects` set at `untrustedFetch.ts`:90).
  - The browser path refuses every redirect, which is stricter (Q-E2).
  - The proxy path is never used.
- I4 **No hooks, translator or interceptors.** The new modules never reference `ttsHooks`, `translator` or interceptors. `libraryNativeFetch` has no interceptor field, so Hybrid suppression (`globalApi.svelte.ts`:1872, 3121) is untouched and moot.
- I5 **One attempt per `start()`.** The result is typed and the call never rejects.
- I6 **Stop.**
  - `stopTTS` (`tts.ts`:641-649) calls `cancelTTSPlayback`, which aborts the era signal (`ttsPlayback.ts`:85-99) that both adapters linked when they started.
  - A clip that is playing is in the `clips` set.
  - `stopTTS` also calls `speechSynthesis.cancel()`.
- I7 **Node load.** No `window`, `navigator`, `speechSynthesis`, `AudioContext` or `document` access at module load. `platform.ts`:17-19 reads `navigator` and `window` at load, so it is only ever imported dynamically.
- I8 **Persistence.** No storage format is added. The adapter input is an in-memory approved connection, so MC-175, MC-223, MC-350 and MC-774 are unaffected.
- I9 **Key handoff for #2367.** The resolver should be `() => connectionKey(conn)` (`keyAccess.ts`:19-25), which rejects with `VaultKeyUnavailableError` when the key is unreadable and never returns ciphertext. The adapter maps every rejection to `credential-unavailable`. Export behaviour (MC-3074, MC-3076) stays with #2367.
- I10 **Logs.** The native path redacts `Authorization` and turns logging off (no text in the fetch log). Failure `detail` is redacted against the key. The adapter never logs.

**What each existing path does with a redirect today** (the reason for the transport choice; tts.ts is not changed):
| Path | Today | Source |
|---|---|---|
| `globalFetch` plain fetch | follows (fetch default) | `globalApi.svelte.ts`:1967-1977 |
| `globalFetch` Tauri plugin-http | follows up to the default limit unless `scope_redirects` is set | `globalApi.svelte.ts`:2007-2021; tauri-plugin-http 2.8.1 (Cargo.lock) `commands.rs`:191-199, 320 |
| `globalFetch` proxy and `fetchNative` through the proxy (`/proxy2`) | follows up to 5 cross-origin hops; drops credentials, but a 307/308 keeps the body (the spoken text) | `globalApi.svelte.ts`:2114-2130, 3524-3540; `server.cjs`:917-922, 1021-1069, 1136-1142 |
| `fetchNative` Tauri, no policy | plain reqwest client, which follows | `streamed_fetch.rs`:820-821 |
| `fetchNative` in a Node-hosted page | browser `fetch`, which follows | `globalApi.svelte.ts`:3543-3548 |
| `directFetch` | `fetch`, which follows | `androidHttp.ts`:66-76 |
| `libraryNativeFetch` | refuses cross-origin hops and ignores `userScriptFetch` | `untrustedFetch.ts`:84-121; `globalApi.svelte.ts`:3187 |

The existing OpenAI TTS goes through `globalFetch` (`tts.ts`:336), so it follows redirects silently on every path. That is reported here, not fixed (Open item O4).

## Acceptance scenarios
- A1 Anonymous and authenticated requests carry the exact URL, method, header set and body, sent only to the approved origin.
- A2 The endpoint table: no duplicated `/audio/speech`; `/v1` and `/v1/` handled; query, userinfo or a non-http scheme refused.
- A3 Optional options in the segment, and extra properties on it, never reach the body or the URL.
- A4 Sentinel app-wide keys, the TTS hooks, the translator, `globalFetch` and interceptors are never used.
- A5 Every failure class is typed, never rejects and makes one request, and the in-flight token is released.
- A6 A cross-origin redirect is refused on the browser path against a real server, and on the native path through the real `libraryNativeFetch` mapping. The proxy and userscript routes are never called.
- A7 Native: `speak()` waits for `play()`. A stale event cannot end a newer handle. `stop()` on a handle that is not the owner does not cancel. Unavailable is a result, not a throw. Locality is `unknown`.
- A8 Stop (`stopTTS`) silences a native handle and a clip that is in flight or playing.
- A9 The preview reports dropped options and requires confirmation for locality, destination or locale changes.
- A10 Every new module loads in Node, and none of the lazy modules is loaded.

## Required tests
None of these is a regression reproducer: the modules are new, so the pre-fix base fails at import, which does not qualify. Each acceptance test is a compatibility guard written red-before-green against the mutant named in the next section; it fails on the base only at import. All of them are DESIGNED, NOT DEMONSTRATED. Fixtures follow MC-329: undici `Response` objects with real headers and streams, a real `node:http` server for redirects, and the real `libraryNativeFetch` with only `fetchNative` mocked to throw the Rust marker text `NATIVE_REDIRECT_REFUSED (cross-origin): <host>` (`net_policy.rs`:57-59).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 `speechNodeLoad` | A10 | compat guard | import fails (new module); mutant M23 | node env; `vi.mock` load counters on `platform`, `untrustedFetch`, `globalApi.svelte`; `vi.dynamicImportSettled` (pattern: `utilityConversationNodeLoad.test.ts`) |
| T2 `clipPolicy` | A2, the size cap, redaction, status map | compat guard | import; M1, M9, M12, M14 | pure inputs; undici `Response` with a chunked body and no Content-Length |
| T3 `openaiClip.request` | A1, A3, key edge cases | compat guard | import; M2, M3, M4, M5 | capturing transport seam; sentinel key `sk-SENTINEL-CONN`; segment with `url` and `headers` extras; text containing a URL |
| T4 `openaiClip.failures` | A5 | compat guard | import; M9, M10, M11, M12, M13, M15 | table: pre-abort, mid-body abort, `cancelTTSPlayback` mid-request, fake-timer timeout, 401 echoing the key, 403, 404, 422 JSON, 429 with Retry-After, 500, 503, 200 text/html, 200 JSON, 200 without content-type, 200 audio with an empty body, over-cap Content-Length, over-cap stream, TypeError, a thrown non-Error. Asserts the call count is 1, `inFlightKinds()` no longer includes `tts`, and console spies hold no key |
| T5 `openaiClip.sentinels` | A4 | compat guard (passes unless code adds a call) | import; M24, M25 | mocks `database.svelte` (`openAIKey` and other key fields set to sentinels), `request/secretKey` spies, `translator` spies (`runTranslator`, `translateVox`), and a `globalApi.svelte` `globalFetch` spy. Registers real pre- and postprocessors through `registerTTSPreprocessor` and `registerTTSPostprocessor`. Runs anonymous, keyed and `playSpeechClip` with an AudioContext stub; asserts no sentinel in the captured URL, headers or body |
| T6 `transport.redirect` | A6 | compat guard | import; M6, M7, M8, M27 | node env; servers A and B on 127.0.0.1. A answers 307 and 302 to B and a same-origin 307: the result is `redirect-refused` and B sees 0 requests. An opaqueredirect stub is refused. The native branch runs the real `libraryNativeFetch` with `fetchNative` mocked and asserts the policy argument and the `NativeDestinationError` mapping. With `window.userScriptFetch` defined, it is not called. No request URL equals `/proxy2` |
| T7 `nativeSpeech` | A7 | compat guard | import; M16, M17, M18, M21 | fake host recording `speak` and `cancel` calls, with test-fired utterance events and `voiceschanged`; host null, so availability is `unavailable`; `fetch` and `AudioContext` spies are never called |
| T8 `playback` | clip playback | compat guard | import; M24, M26 | AudioContext stub whose `decodeAudioData` rejects or resolves; registered postprocessor spy |
| T9 `speechStop` | A8 | compat guard | import; M19, M20 | real `tts.ts` with the mocks of `tts.cancellation.test.ts` (alert, database, translator, globalApi, util, transformers, wavefile); `stopTTS()` during a native `play()` and during a pending clip request |
| T10 `capabilityPreview` | A9 | compat guard | import; M22 | locale supported to unsupported, device to network, host A to host B, voice reset, input not mutated |
| D1 | `/proxy2` follows a cross-origin 307 and keeps the body | diagnostic, scratch only | n/a | scratch run of `requestChecked` with two local servers; not committed |
| D2 | `globalFetch` plain and Tauri routes follow | diagnostic, by source citation | n/a | the table above |
| D3 | `speechSynthesis` on Note 9 Tauri Android, desktop WebView2 and WebKitGTK | diagnostic, device | n/a | runtime probe: `typeof speechSynthesis`, `getVoices().length` after `voiceschanged`, one `speak` |

Neighbouring suites that must stay green (all exist): `src/ts/process/ttsPlayback.test.ts`, `ttsInFlight.test.ts`, `tts.cancellation.test.ts`, `ttsHooks.test.ts`, `src/ts/process/tests/ttsKeyDestination.test.ts`, `src/ts/process/tests/sendChatTts.svelte.test.ts`, `src/ts/process/utility/tests/utilityConversationNodeLoad.test.ts`, the MCP `libraryTransport` tests (if O3's comment edit lands), and `pnpm check`. The Rust `streamed_fetch.rs` same-origin tests (around lines 1677-1734) stay the native guard.

## Mutants to kill
Each mutant breaks one new rule.
- M1 always append `/audio/speech` (T2)
- M2 add `speed` from `options.rate` to the body (T3)
- M3 anonymous sends an empty `Authorization` (T3)
- M4 an empty key falls back to anonymous (T3)
- M5 a key resolver rejection still sends (T3)
- M6 drop `redirect:'manual'` (T6, B sees a request)
- M7 refuse only `opaqueredirect`, not a 3xx status (T6, undici returns a real 307)
- M8 native transport calls `untrustedNativeFetch` or omits `redactHeaders` (T6)
- M9 429 mapped to `server` (T2, T4)
- M10 one retry on 5xx (T4, call count)
- M11 no content-type check (T4)
- M12 no streaming cap (T2, T4)
- M13 timeout reported as `aborted` (T4)
- M14 `detail` not redacted (T2, T4)
- M15 the outer catch removed (T4, thrown non-Error)
- M16 `start()` speaks immediately (T7)
- M17 `onend` without the owner check clears `activeOwner` (T7, stale A then B)
- M18 `stop()` cancels when not the owner (T7)
- M19 the native handle not linked to `currentTTSSignal()` (T9)
- M20 the clip not linked to `currentTTSSignal()` (T4, T9)
- M21 native locality `device` (T7)
- M22 the preview drops a locale without a confirm flag (T10)
- M23 a static `import 'src/ts/platform'` in `transport.ts` (T1)
- M24 `playSpeechClip` runs `getTTSPostprocessors` (T5, T8)
- M25 anonymous falls back to `currentKey('openAIKey')` (T5)
- M26 a decode error rethrown (T8)
- M27 `userScriptFetch` used when present (T6)

## Risks and trade-offs
- R1 Native voice on Android may be unavailable (Q1). The Android-first product then has no device voice until a native bridge exists.
- R2 The browser path needs CORS from the TTS server, and on a Node-hosted page `127.0.0.1` is the browser's device (proposal section 6). Server-side local TTS is unreachable without a proxy mode that refuses redirects (Q2).
- R3 The browser path also refuses same-origin redirects (Q-E2). This is stricter than native.
- R4 `playEncodedAudio` resolves when audio starts, not when it ends. Waiting for the end is the player's job (#2369/#2370).
- R5 `types.ts` is shared. Parallel tickets must not create their own `speech/types.ts` (O2).
- R6 Allowing LAN destinations depends on `conn.allowPrivate`, so its source is a consent question (Q4).
- R7 The soft limits (60 s, 24 MiB, 4096 code points) are not measured on the Note 9; they can be configured through `limits`.

## Premises
- REOPENED: the issue body and lane-A notes (gh, 2026-12-20); proposal lines 249-312; MC-204 (Maintainer-Context:7223-7250: full Stop cancels requests in flight); MC-883 Q5 (:18891).
- REOPENED: the `tts.ts`, `ttsPlayback.ts`, `inFlightWork.ts` and `abortRace.ts` header lines; `globalApi.svelte.ts` (1716-1918, 1967-2130, 3102-3370, 3495-3553); `untrustedFetch.ts`; `androidHttp.ts`; `platform.ts`:1-20; `keyAccess.ts` and `serviceKeys.ts` exports; `connections.ts`:37-41; `libraryTransport.ts`:1-70, 170-229; `server.cjs`:880-1150, 1252-1269; `streamed_fetch.rs`:809-851; `net_policy.rs`:1-80; plugin-http 2.8.1 `commands.rs` (Cargo.lock 2.8.1); `utilityConversationNodeLoad.test.ts`; `vitest.config.ts` (default happy-dom).
- REOPENED (lead only, UNVERIFIED): MC-1590 (:27547), a lane-B claim that `speechSynthesis` is undefined on the phone.
- INHERITED FROM SIZING: none, because no sizing packet exists.
- From the brief, not reopened: that #2367, #2369 and #2370 run in parallel and own disjoint files.

## Open items
Questions for the maintainer (each has a recommended default; none is decided here):
- Q1 Android device voice: if D3 confirms there is no Web Speech in the Tauri Android WebView, should the native adapter report `unavailable` there in this ticket? Recommended: yes, and file a follow-up ticket for an Android TextToSpeech bridge.
- Q2 Node-hosted page: should it use browser-direct only now? Recommended: yes, with a follow-up for a no-redirect `/proxy2` mode (a server change). The alternative is to route speech through `/proxy2`, which today follows redirects.
- Q3 A selected native voice that is missing: typed `voice-unavailable` (recommended) or a silent system-default fallback, which is what the existing `sayTTS` does at `tts.ts`:213-220.
- Q4 LAN TTS endpoint: is approving that origin enough consent (`allowPrivate` stored per connection by #2367; recommended), or is the device-wide `privateNetworkConsent` toggle also required?
- Q5 Paid or hosted services: should the preview treat any `network` locality as possibly paid and require confirmation? Recommended: yes.

Engineering defaults (state an objection at Gate 1):
- Q-E1 Accept `audio/*` only, which refuses `application/octet-stream` and a missing content type.
- Q-E2 Refuse every redirect on the browser path.
- Q-E3 Refuse a literal `${NAME}` key; resolving references is the job of #2367's resolver.

For the Orchestrator:
- O1 No sizing packet was found in `Agents/stages/2368/`. The issue says product choices are asked at sizing.
- O2 Confirm that #2368 owns `speech/types.ts` and that #2367 and #2370 import from it.
- O3 Approve the comment-only edit to `untrustedFetch.ts`. Otherwise the stale "only caller" comment remains.
- O4 The existing OpenAI TTS follows redirects on every path (see the table). Recommend a follow-up ticket; this ticket leaves it unchanged.
- O5 D3 needs Note 9 time (playground) and a desktop run. The Tab S9 is asked; the Fold 7 is never used.
- O6 Copy this file into `Agents/stages/2368/PLAN.md` in the worktree. My Write there was denied.

Artifacts: this file; scratch `%TEMP%\hv2368-issue.txt` and `%TEMP%\hv2368-issue.json` (issue text). No repository writes.

---
## Gate 1 round 1 revision (orchestrator, 2026-12-20; this section overrides the text above)
Maintainer answers: Q1 unavailable on Android + follow-up; Q3 typed voice-unavailable; Q4 per-connection allowPrivate; Q5 confirm any switch to network locality or another host; Node page browser-direct only; keyed http refused (MC-13850, MC-13852).
R1 (era race). `SpeechOutput` clip carries `era: AbortSignal` captured in `start()`; `playSpeechClip` links THAT era (never `currentTTSSignal()` at play time). After `readBounded` re-check all signals; an aborted one returns `aborted`/`stopped`, not ok. Native handle likewise uses the start-time era. Mutants: play-time era (M28); body read then abort still ok (M29). T9 adds start -> stopTTS -> play -> no audio, for clip and native.
R2 (M19 verification). T9 uses an injected host whose `cancel` fires no events, separate from `globalThis.speechSynthesis`; assert settlement and in-flight release through the era link alone.
R3 (cleartext). With a key, `speechEndpoint` accepts https only, or http only for loopback/localhost/literal private IP; otherwise failure `insecure-transport`, no request. Anonymous http stays allowed to the approved origin. Mutant M30 (keyed http public allowed); test in T2/T3.
R4 (name collision). `SpeechSegment` already exists in `speech/segmenter.ts` (#2370). Our request type is renamed `SpeechRequest {text, options?}`; the adapter method is `start(request, signal)`. #2368 owns `speech/types.ts` (O2): #2367 and #2370 may import from it; this PR does not touch `segmenter.ts`.
R5 (native lifecycle). `play()` is idempotent (second call returns the same promise; one speak, one token). Stop between `start()` and `play()` yields `stopped` (T7). A legacy `sayTTS` utterance is not an owner: stated limitation, not cancelled. A stale `onend` never releases another handle's token (explicit assert). Mutants: double-speak (M31), stale release (M17 extended).
R6 (mutants/tests). Add mutants and killing tests: Content-Length-first cap (M32, T2); blank/CR-LF/${NAME} key (M33, T3); 200 empty body -> malformed (M34, T4); preview confirm flags locality/destination/network (M22 widened, T10); single attempt for 429 and timeout (M10 widened, T4); any extra request (health, voices) fails the captured-request count (M35, T3); browser same-origin 307 under redirect:'manual' is refused (T6).
R7 (playback mapping). `playSpeechClip` uses `beginClip`/`startClip` directly, checks `signal.aborted` first in the catch (abort -> stopped, not malformed), and reports whether audio started (a silenced clip is not success).
R8/R9 documented: browser path cannot enforce allowPrivate (blocked-private is native-only; literal-IP only in browser; preview says so); native path has no requestTimeoutMs, the JS timer aborts through the signal; native follows same-origin redirects (Rust tests), browser refuses all.
Gate 1 r2 editorial resolutions: R3 accepted ranges = hostname `localhost`, 127.0.0.0/8, ::1, 10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7, fe80::/10; IPv4-mapped IPv6 (::ffff:a.b.c.d) judged by its embedded IPv4; T2 table covers each plus a public-resolving hostname. `insecure-transport` is added to SpeechFailure.kind. A clip output keeps its start-time era however long it is held; a later Stop always wins.
