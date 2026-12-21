### MC-14430 — Tickets 2514 and 2409, 2026-12-21: Android device voice speaks through a native TextToSpeech bridge

- Tag: decisions (maintainer ticket direction). Date: 2026-12-21. Sweep ref: the 2026-12-21 device row sweep.
- Kind: product ruling.
- Source: #2514 (Android 10 WebView has no speechSynthesis), #2409 (deferred by MC-13850 item 1).
- Alternatives rejected: telling the user device speech is unavailable and offering server voices only.
- Related: `MC-13850`, `MC-14181`.

**What was decided (maintainer).** When the WebView has no Web Speech, the device voice speaks through the Android TextToSpeech engine via a native bridge. The page adapter and the ordered interruptible player from #2371 drive it unchanged.

### MC-14431 — Tickets 2514 and 2409, 2026-12-21: device voice stops when the app is hidden

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: ticket brief; the maintainer disliked permanent audio focus.
- Alternatives rejected: finish the sentence then stop; keep reading in the background (needs a foreground service; offered as a later build, not wanted now).
- Related: `MC-14430`.

**What was decided (maintainer).** When the app goes to the background or the screen turns off during speech, speech stops, the queue is dropped and audio focus is released. Audio focus is held only while an utterance is speaking. No foreground service.

### MC-14432 — Tickets 2514 and 2409, 2026-12-21: a language with no speech data shows a notice with a setup shortcut

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: ticket brief; TTS data may be missing for a language.
- Alternatives rejected: notice without a button; falling back to the default voice (could read in the wrong language).
- Related: `MC-14430`, `MC-14181`.

**What was decided (maintainer).** If the selected voice's language has no data on the phone, the reply notice says so and offers a button that opens the Android text-to-speech settings. Nothing is spoken in another language.

### MC-14433 — Tickets 2514 and 2409, 2026-12-21: the voice list shows all installed voices

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: ticket brief.
- Alternatives rejected: offline voices only.
- Related: `MC-14430`.

**What was decided (maintainer).** The assistant Voice select lists every voice the Android engine reports, grouped by language, labeled by name and language.

### MC-14434 — Tickets 2514 and 2409, 2026-12-21: network voices are not offered for device voice

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: designer plan open item P1.
- Alternatives rejected: listing them marked as needing the network.
- Related: `MC-14433`.

**What was decided (maintainer).** Voices that need a network connection are left out of the device voice list, and a stored one is treated as a missing voice. Reply text never leaves the phone through device voice.

### MC-14435 — Tickets 2514 and 2409, 2026-12-21: a stop caused by hiding the app shows no failure notice

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: designer plan open item P2.
- Alternatives rejected: the generic failure notice with Try again.
- Related: `MC-14431`, `MC-14181`.

**What was decided (maintainer).** A reading stopped because the app was hidden ends as Stopped, like pressing Stop, with no failure notice.

### MC-14436 — Tickets 2514 and 2409, 2026-12-21: for device voice, hiding the app wins over reading a reply that finishes while hidden

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: designer plan open item P3; conflict between `MC-14182` item 3 and `MC-14431`.
- Alternatives rejected: letting device voice start speaking while hidden.
- Related: `MC-14182`, `MC-14431`.

**What was decided (maintainer).** On Android device voice, a reply that finishes while the app is hidden is not spoken and shows no notice. `MC-14182` item 3 stays for server voices.

### MC-14437 — Tickets 2514 and 2409, 2026-12-21: other audio asking to duck lowers device voice instead of stopping it

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: Gate 1 finding 4 and plan open item O3.
- Alternatives rejected: stopping the reading at every chime with the Try again notice.
- Related: `MC-14431`.

**What was decided (maintainer).** When another app asks audio focus with may-duck, device voice speaks more quietly from the next sentence until the other sound ends; the sentence already playing finishes at full volume. A full loss of focus (a phone call) stops the reading.

### MC-14438 — Tickets 2514 and 2409, 2026-12-21: device voice is local-only on the default voice path too

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: Gate 2 maintainer question 1, extending `MC-14434`.
- Alternatives rejected: keeping only the voice list local-only.
- Related: `MC-14434`, `MC-14432`.

**What was decided (maintainer).** Device voice never sends reply text off the phone: a profile with no voice chosen, or only a language, asks the engine for on-device synthesis only. If the default voice needs the network, nothing is spoken and the no-voice-data notice is shown.

### MC-14439 — Tickets 2514 and 2409, 2026-12-21: a broken engine seen while the app is hidden shows no notice

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21.
- Kind: product ruling.
- Source: Gate 2 maintainer question 2, refining `MC-14436`.
- Alternatives rejected: showing the engine notice on return.
- Related: `MC-14436`, `MC-14435`.

**What was decided (maintainer).** A reply that finishes while the app is hidden is silent and shows no notice even if the speech engine is broken or not turned on. The engine notice appears on the next reading the user starts or the next reply read while the app is visible.
