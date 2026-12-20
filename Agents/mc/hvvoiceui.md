### MC-13910 — Ticket 2369 (HV-TTS-03), 2026-12-20: no keyed speech connections in the Voice UI yet

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: scope cut. Deferred: keyed speech servers that use an existing connections vault key per MC-13917; follow-up: no issue yet, tracked under #2373.
- Source: #2369 sizing (`credentialRef` has no resolver; the credential vault is a later ticket per `MC-13840`).
- Alternatives rejected: borrowing an existing Settings connection's key by reference (origin-matched); a new device-local Keystore-wrapped voice key file in this ticket.
- Related: `MC-13840`, `MC-13852`, `MC-883`.

**What was decided (maintainer).** The #2369 UI offers device speech and keyless network speech servers only. Keyed speech servers arrive with the credential vault ticket. No persisted-format or security change in #2369.

### MC-13911 — Ticket 2369 (HV-TTS-03), 2026-12-20: interim text for a manual Read aloud

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: scope cut. Deferred: Read aloud through the #2370 segmenter and #2371 player (both merged after this plan); follow-up: no issue yet, tracked under #2373.
- Source: #2369 sizing; the segmenter (#2370) and ordered player (#2371) are not merged.
- Alternatives rejected: reading the raw reply and refusing one over the limit; hiding Read aloud until #2370 merges.
- Related: `MC-13881`, #2370, #2371.

**What was decided (maintainer).** Until #2370 and #2371 replace it through a small seam, Read aloud skips fenced code blocks and bare URLs, reads up to the voice's input limit ending at a sentence boundary, and tells the user it stopped early.

### MC-13912 — Ticket 2369 (HV-TTS-03), 2026-12-20: the Voice section ships working controls only

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: scope cut. Deferred: After reply and As sentences arrive (#2372), volume, delivery style, pronunciation dictionary and selected-text content; follow-up: #2372 and later HV-TTS tickets under #2373.
- Source: #2369 sizing against proposal section 3 (controls table).
- Alternatives rejected: showing every proposal control with the unavailable ones disabled.
- Related: `MC-13841`, #2372.

**What was decided (maintainer).** The Voice section shows: voice (Off, device default or a profile), Read replies (Off or On demand), the Quick Chat ceiling, language, speaking rate where the voice supports it, and a Test voice box. After reply, As sentences arrive, volume, delivery style, pronunciation dictionary and selected-text content each appear when their ticket lands.

### MC-13913 — Ticket 2369 (HV-TTS-03), 2026-12-20: connections and profiles are edited in a device voices dialog

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: product ruling.
- Source: #2369 sizing; connections and profiles in `consent/voice-profiles.json` are device-wide and shared by assistants.
- Alternatives rejected: editing the connection and profile inline in one assistant's Voice section.
- Related: `MC-13840`.

**What was decided (maintainer).** Each assistant's Voice section picks a voice. A "Voices on this device" dialog in Manager, opened from that section, adds and edits connections and profiles and shows which assistants use each one.

### MC-13914 — Ticket 2369 (HV-TTS-03), 2026-12-20: saved voice kind ids and member names

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: product ruling.
- Source: #2369 plan open item O1; this ticket is the first writer of adapter kinds into `consent/voice-profiles.json`.
- Alternatives rejected: another id for the server kind.
- Related: `MC-13840`, `MC-13910`.

**What was decided (maintainer).** Connection kinds `device-speech` and `openai-speech` (keyless OpenAI-compatible server). Connection settings members `baseUrl`, `model`, `format`, `allowPrivate`. A profile keeps `voice` (device voiceURI or name, or the server's voice name), `language` and `settings.rate`. The file stays at v1; unknown members are kept as stored.

### MC-13915 — Ticket 2369 (HV-TTS-03), 2026-12-20: shared voice edits, language visibility and confirm on pick

- Tag: decisions (maintainer answers via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: product ruling.
- Source: #2369 plan open items O2 to O4.
- Alternatives rejected: a copy that rebinds nobody; showing a stored language the voice ignores; confirming a network destination only inside the dialog.
- Related: `MC-13850`, `MC-13912`, `MC-13913`.

**What was decided (maintainer).**
1. Save as copy moves only the assistant being edited to the copy; other assistants keep the original, and the copy never becomes the device default.
2. A voice without language support hides the language control; a stored language is kept but not shown.
3. Picking a voice in an assistant's Voice section whose route moves to a network destination shows the same confirm as an adapter change, with the destination.

### MC-13916 — Ticket 2369 (HV-TTS-03), 2026-12-20: device-voice Stop shares the one Web Speech queue until #2371

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: scope cut. Deferred: owner-scoped Stop for device voices through the #2371 player; follow-up: no issue yet, tracked under #2373.
- Source: #2369 plan revision after Gate 1 round 1 (finding F4); the merged `nativeSpeech.ts` stops through `speechSynthesis.cancel()`.
- Alternatives rejected: leaving device-voice Stop out of the owner-scoped promise until #2371.
- Related: `MC-13911`, #2371.

**What was decided (maintainer).** Until #2371's player replaces the manual reader, stopping or superseding a Read aloud that uses a device voice also silences any roleplay character speech playing through Web Speech on the page. This is a known platform limit named in the PR body. Server voices stop only their own clip.

### MC-13917 — Ticket 2369 (HV-TTS-03), 2026-12-20: speech credentials use the existing connections vault key

- Tag: decisions (maintainer ruling on MC-13840, relayed by lane A; scope confirmed by the maintainer via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Kind: product ruling.
- Source: lane A message 2026-12-20; #2369 ask on whether the ruling adds keyed servers to this ticket (answer: not in this ticket, build later).
- Alternatives rejected: a new speech credential vault or a device-local voice key file.
- Related: `MC-13840`, `MC-13910`, Vault V1-V5 (#492, #493, #539, #540, #495).

**What was decided (maintainer).** A keyed speech server takes its key from the existing connections vault (the Connections page entries, Keystore-encrypted on Android); no separate speech credential store is built. #2369 itself stays keyless (MC-13910, a scope cut); the keyed option is built in a later HV-TTS ticket.
