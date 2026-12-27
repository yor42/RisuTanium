# #2925 plan: speaking style and speaking mark

Base: e3c6178e7. Tier 1 (MC-17061): opt-in voice feature, new optional members in an open file, no format change. One plan, one review, one round of fixes. Rulings: MC-17190 to MC-17193. The core rule (MC-17060) applies.

## A. When sound is audible
"Running" is reported at the start and `begun()` counts hand-offs. Neither is used.

- A1 Device and browser voices: `NativeUtterance` gains an optional `onstart`; the handle's `play` takes an optional callback and calls it once, when the engine reports the start of the utterance that owns the slot. The Android shim (`ttsBridge.ts`) forwards the host's existing `start` event for the current id. No Kotlin change. No start reported: never audible.
- A2 Server audio: audible from the start of the node while the audio context is `running`; a context that leaves `running` is not audible, and one that comes back is. One shared helper beside the clip registry serves the player and the manual reader.
- A3 Player: a new session option `onAudible(boolean)`, called once per change and outside any dispatch, like `onChange`. The snapshot keeps its shape. End, failure, Skip, Stop and withdraw of the audible item report false. Between two sentences it is false.
- A4 Manual reader: `ManualReading.audible`, announced through the existing listener.
- A5 `readAloudState.svelte.ts` stays the only owner. `readAloudUi` gains `speaking: { assistantId, moving } | null`, null unless the live reading is audible. It follows the live reading, also while a newer start is still preparing, and is null as soon as no reading is live.

## B. The mark
- B1 One component, `src/lib/Utility/SpeakingMark.svelte`, used by `UtilityScreen.svelte` and `QuickChatCompact.svelte`: on the picture, or beside the title when no picture shows. It is shown only for the assistant on screen, is `aria-hidden` (the reading bar announces the state) and never changes the picture, its label or the run status.
- B2 The bars move only while `moving` is true and `imagesStill()` is false; otherwise they are still.
- B3 The static graph of both views keeps no speech file.

## C. The settings, in the assistant's binding
- C1 New optional members of a binding in `consent/voice-profiles.json`: `style` (a preset id or `custom`), `styleText` (at most 500 UTF-16 units) and `speakingMotion` (only `false` turns the movement off). The file stays v1. An absent or unknown value reads as no style and movement on, and is kept as stored. Older builds keep the members, because they write only the fields they know.
- C2 Copying an assistant's voice choice carries the three members too.
- C3 The presets are a fixed table of English instructions in a new pure module: calm, warm, lively, serious.
- C4 The server adapter supports `style` and sends it as `instructions`; without a style the request body is exactly today's. The device adapter does not support it. Only the binding supplies the style: no persona, memory, conversation or model text.
- C5 A change of only `speakingMotion` never ends a reading or drops early work; the mark follows it at once. Every other binding change ends the reading, as today.
- C6 Voice section: a Speaking style select with a text field for Custom, shown only for a voice that supports it, and a switch for the movement, shown while a voice is chosen. Test voice uses the chosen style.

## Tests (R: fails before the change; G: guard) and mutants
- T1 R: native and Android start make the reading audible; no start leaves it off; a late start of a replaced utterance changes nothing.
- T2 R: a clip is audible only while its context runs; loading, decoding, paused, between items and after Stop, Skip, failure and withdraw it is not. Player and manual reader.
- T3 R: `readAloudUi.speaking` for automatic, early and manual reading, and null after every end.
- T4 R: both views show the mark on the picture and beside the title; still with reduced motion, low power and the switch off; the picture's label and the run status stay the same.
- T5 R: request body with a preset, with custom text and with a blank custom text; G: exactly today's body without a style; the body never holds persona or memory text.
- T6 R: a motion-only change keeps a playing and an early reading; G: other binding changes still end them.
- T7 R: binding read, write, bounds, unknown preset kept, copy; G: unknown members survive.
- T8 R: section controls, hidden for a device voice, and Test voice with the style.
- T9 G: `utilityConversationNodeLoad`, `speechNodeLoad`, `speechLazyGraph`, locale parity.
- Mutants: report audible at hand-off; ignore the context state; drop the owner check; keep `speaking` after Stop; animate with reduced motion; send `instructions` when empty; end the reading on a motion change; drop `style` in the copy.

## Checks
Windows and a Note 9 with synthetic data and a local fake voice server. CI for the type check and the full suite.

## Known limits
- Silence inside a sound file counts as audible. An engine's start report can come a moment before the sound.
- A speech server may ignore the style or refuse it; a refusal shows the existing server notice.
