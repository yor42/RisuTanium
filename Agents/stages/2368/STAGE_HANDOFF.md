# Stage handoff: #2368 HV-TTS-02 (speech adapter contract)

PR: Closes #2368, Refs #2373. Branch `claude/hvadapter`. Plan: `PLAN.md` (final section overrides). Records: `Agents/mc/hvadapter.md` (MC-13850 to MC-13854).

## What exists
New engine only, `src/ts/process/utility/speech/`: `types.ts` (owner of the shared types; `SpeechRequest`, not `SpeechSegment`, which #2370 owns), `clipPolicy.ts`, `capabilityPreview.ts`, `transport.ts`, `playback.ts`, `adapters/openaiClip.ts`, `adapters/nativeSpeech.ts`, tests under `tests/`. Comment edit in `network/untrustedFetch.ts`; `gateBypassInventory` T33b lists `speech/transport.ts` as a deliberate second caller of `libraryNativeFetch`. Nothing is wired to chat; nothing persisted; no `.svelte`, no `en.ts` keys.

## Decisions (maintainer)
Android without Web Speech reports unavailable (follow-up: TextToSpeech bridge); missing voice is a typed failure; LAN needs per-connection `allowPrivate`; switching to network locality or another origin needs confirmation; Node-hosted page uses browser-direct only (no `/proxy2`); keyed http only to https or loopback/literal private; page matches the app (loopback allowed, LAN/VPN/CGNAT literals refused unless allowed).

## For the next stages
- #2367: hand the key as `() => connectionKey(conn)` (`keyAccess.ts`); pass `new URL(baseUrl).origin` into the preview snapshot; decide persistence (device-local, out of `.bin` is the accepted alternative; if a new `ConnectionProvider` or slot kind is wanted, check upstream `.bin`/`.rtb` unknown-provider handling and ask the maintainer first).
- #2369/#2370: import types from `speech/types.ts`; `playSpeechClip` reports when audio starts, not when it ends; the player owns end-of-playback and the slot.
- Voice ids for native are `voiceURI` or `name`.

## Leftovers
1. Web Speech in the Tauri Android WebView and the desktop WebView is UNVERIFIED at runtime (lead only: MC-1590 says undefined on the phone). The adapter reports `unavailable` at runtime; needs a Note 9 / desktop probe by the UI or device ticket.
2. The existing OpenAI TTS path (`tts.ts`, via `globalFetch`) follows redirects silently on every path; unchanged here, follow-up ticket recommended.
3. `/proxy2` follows cross-origin redirects (307/308 keep the body); a redirect-refusing proxy mode is a server follow-up for Node-hosted pages.
4. Android TextToSpeech bridge follow-up (MC-13850).
5. A native handle that is never played keeps its era listener until the next Stop (small retention); a legacy `sayTTS` utterance is not an owner so a new handle does not cancel it.
6. Redaction misses a key split by a non-control invisible character (hostile server that already has the key).
7. Page path cannot see a name that resolves to a private address (literal-only).
