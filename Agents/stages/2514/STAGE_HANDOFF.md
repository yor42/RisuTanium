# Stage handoff: #2514 + #2409 (Android TextToSpeech bridge)

PR: Closes #2514, closes #2409; Refs #2373, #2150. Branch `claude/ttsbridge`. Plan: `PLAN.md` (r2, Gate 1 passed after 3 rounds). Records: `Agents/mc/ttsbridge.md` (MC-14430 to MC-14439, all Kind: product ruling).

## What exists
- Kotlin (`src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`): `TtsSession` (pure reducer: ids, hidden, focus with 400 ms grace, duck, lazy chunks, page nonce and generation, engine loss), `TtsPolicy` (chunks, language verdict, local-only rule, encoders, settings intents), `TtsHost` (edge: TextToSpeech, AudioFocus), `tts` parser in `BridgeScope`, `RendererLoss` page-start hook, `MainActivity` wiring, manifest `<queries>`. Protocol fixture `src/test/resources/tts-host-messages.json` read by Kotlin and Vitest.
- Page: `src/ts/android/ttsBridge.ts` (NativeHost shim), `hostBridge.ts` (tts events, page nonce hello), `nativeSpeech.ts` (bridge-first host, `ready()`, code table), new failure kinds `language-unavailable`, `engine-unavailable`, `hidden`, UI notices, grouped device-voice select, 6 new `utility.voice` keys in 8 locales.

## Decisions
Bridge over the host channel, not a Tauri plugin or JS-interface object (main-frame/app-origin gate). Bridge wins over Web Speech in the app. Hidden stops speech without a notice (MC-14431, 14435, 14436, 14439); local-only voices on every path (MC-14434, 14438); other audio ducks (MC-14437).

## Leftovers
1. Device rows on the Note 9 (D1 to D14 in PLAN.md) and the Android 11+ `<queries>` row: see PR body for what ran.
2. `workflow-policy.json` has no `criticalContracts` entry for the playback/cancel lifecycle: proposed `playback-cancel-lifecycle` (scope in PLAN.md "Proposed criticalContracts entry"); lane A edits the policy.
3. Upstream roleplay `ttsMode:'webspeech'` (`tts.ts` sayTTS/stopTTS) stays Web Speech only, silent on Android.
4. Known limitations: `pageStarted()` could retire a live document's nonce if `onPageStarted` fired without replacing the document (E1); API 24-25 have no page-start hook; `setVoice` failure on the named-voice path keeps the engine's held voice name; the per-chunk voice recheck has no JVM seam (read only).
5. Compatibility guard for server clips while hidden (T23) is covered in the auto-read tests.
