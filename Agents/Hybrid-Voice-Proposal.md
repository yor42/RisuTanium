# Hybrid voice for user-created assistants · Bring Your Backend

**Risutanium · design proposal · 20 December 2026 · draft for maintainer review**

[Campaign #2150](https://github.com/yor42/RisuTanium/issues/2150) · [Tracker #2373](https://github.com/yor42/RisuTanium/issues/2373) · [Source: main](https://github.com/yor42/RisuTanium/tree/main) (traced at a443375b4, which was main on 2026-12-20) · [Implementation backlog](Hybrid-Voice-Backlog.md)

**How to read this file.** Source links point at main and carry no line anchors, because lines drift. The symbols and files they name were re-traced on 2026-12-20 (see [Verification status](#9-verification-status)). Claims marked **UNVERIFIED** or **OPEN** have not been traced or decided. Nothing here is a maintainer ruling until it is asked at a ticket's sizing and recorded as an MC entry.

## Decision in brief

Risutanium should let a user pick a character, choose the model that answers and independently choose how that character sounds. A character can be a fully functional text assistant with no speech service configured. Changing the speech backend should leave the character, conversations, tools and memory intact.

**Bring Your Backend (BYBE)** means the frontend owns the user experience, assistant identity, text selection, permissions, queue and interruption. An adapter translates that intent into the chosen backend’s protocol. The backend owns synthesis, any voice conversion and its own resource management. Users can mix local, self-hosted, hosted and device-native options where adapters support them.

**Text generation and storage must work independently of speech.** An unavailable voice, a slow backend or a user who stops listening must have no effect on generation, tool decisions, persistence, memory or usage accounting.

| Decision requested | Recommended first release | Consequence |
|---|---|---|
| Who owns the voice? | Stable assistant UUID, shared identity across chats. Keep the binding on this device initially (**OPEN**: where it is stored, see section 3). | Two assistants sharing a preset can sound different. A new persisted kind needs the byte store and a forward migration (MC-350), so "no database migration" is not assumed. |
| Where does it speak? | Visible, focused Hybrid surface. Quick Chat has its own opt-in. | A completed task, reopened chat or background window stays quiet. |
| When does it start? | Manual by default. Offer automatic playback after completion, then an explicit early-speech option. | Users can choose between low latency and certainty about final wording. |
| What can leave the app? | Only the selected assistant's eligible visible answer, through a locally configured connection. | No implicit plugin, translation, cloud or global-key fallback. |
| What happens on interruption? | Stop audio immediately. New accepted foreground turn supersedes old speech. | User can keep reading or typing while the model finishes. |
| Which backend ships first? | Implement the shared contract with a configurable HTTP speech adapter and a device-native speech adapter where available. | Two different playback paths test portability. No mandatory service, voice catalog, accelerator or account. |

These are proposed defaults. No MC entries exist for this work. Tracker #2373 and tickets #2366 to #2372 carry it (see the [backlog](Hybrid-Voice-Backlog.md)). One existing decision touches it: MC-7887 (#1271, 2026-12-05) says the first Hybrid does not speak replies with TTS. This proposal extends Hybrid to speech, so the maintainer needs to confirm that MC-7887 is superseded for this work (see section 9, conflicts).

## 1. Start with the character

### Proposed creation flow

[ManagerAssistantCreate](https://github.com/yor42/RisuTanium/blob/main/src/lib/Manager/ManagerAssistantCreate.svelte) currently creates an assistant from a task preset and optional name. Extend that screen with **Create from character** alongside the existing flow. Offer the same action from a character’s menu. The existing assistant editor also needs an independent Voice section so a user can configure a hand-written persona without importing anything.

1. **Choose a source.** Select an existing character, use the existing card import flow, or start from a blank assistant. Show a preview before copying anything.
2. **Review identity.** Offer name, portrait, selected expressions and an editable persona draft derived from user-selected description or personality fields. Let the user exclude roleplay-specific text. Preview unmapped macros literally. Never evaluate scripts or macros during import. Default to a snapshot with its own assistant UUID.
3. **Choose a task preset.** Keep chat model selection, workspace access, memory and tool consent in their existing flows. A character’s greeting, examples, lore, scripts, chat history, credentials, URLs, grants and provider settings do not automatically become assistant configuration.
4. **Choose speech or skip.** Pick a device profile, create a connection, or finish in text-only mode. A portable voice label can suggest a match. Only the user can approve a route. No backend request during import.
5. **Try the result.** Preview one editable line and inspect what would be sent. Let the user change voice or skip setup without losing the character. Save a new independent assistant. A failed import should leave the source intact and avoid a half-created assistant.

**Lifecycle.** Editing or deleting the source character leaves a snapshot usable. Retain copied assets using the assistant asset lifecycle. For a later refresh action, show a field-by-field diff and preserve local edits unless explicitly replaced. Never silently relink a missing source by matching its name. A linked character mode would require separate conflict and deletion rules.

| Example | Character and chat model | Voice choice | Expected result |
|---|---|---|---|
| A user’s illustrated librarian | Local chat model | Device speech, selected system voice | Reads selected paragraphs on demand without a separate speech server |
| A bilingual travel guide | Hosted chat model | User-run HTTP service with two language-specific voices | Uses a user-approved language mapping or asks when no matching voice exists |
| A custom game narrator | Self-hosted chat model | Hosted speech API with a paid voice | Preview the destination and cost implications. Automatic playback requires opt-in |
| A private coding partner | Any compatible task preset | No speech on the laptop, local voice on desktop | Character identity stays the same. Code and tool output remain silent |

### Why sentence playback helps

For a complete-file backend, first sound normally waits for the entire request. Send the first stable sentence, then prepare the next while it plays. If a three-second clip takes one second to prepare, about two seconds remain for the next clip and network jitter. This is an illustrative budget. A slower backend may need longer buffering or manual playback. A native engine may own its own queue and offer no synthesis timing at all.

Measure the first eligible text, first sound and gaps independently. Pay attention to request minimums, rate limits and per-call billing. A provider that charges by request may be better served by grouping a paragraph or submitting a completed answer. Let the user choose responsiveness or fewer requests.

## 2. Where to attach it

| Current behavior verified in the checkout | Design consequence |
|---|---|
| [Assistant records](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/assistants/assistantModel.ts) use stable IDs, tolerate unknown fields and share presets. [Duplication](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/assistants/assistantStore.ts) creates a new ID. | Key voice preferences by assistant ID. Never resolve by name, active character, preset or current default. |
| [Character auto-speech](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/index.svelte.ts) and [character TTS](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/tts.ts) pass through character-specific logic and hooks. [Hybrid suppresses body interceptors](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts). | Avoid constructing a fake character or invoking sayTTS(null, …). Share lower-level audio and transport primitives after checking their interception behavior. |
| [readStream](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts) replaces the entire text each time. [Turn metadata](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts) already supplies an assistant turn ID. | Pass the latest snapshot with explicit identity. Appending each incoming value would repeat previous sentences. |
| [turnScope](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/turnScope.ts) normally streams only when zero tools are advertised. [The request](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts) uses that policy. | Support completed-answer segmentation from day one. Simply having a tool available can preclude early speech, even if it is never invoked. Preserve that policy. |
| [Settlement](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/utilityConversation.svelte.ts) must proceed without additional waits. A save failure can override a successful provider response. | Publish a best-effort final event after the existing settlement path. Do not await audio between reply settlement, persistence and keep-alive release. |
| [UtilityScreen](https://github.com/yor42/RisuTanium/blob/main/src/lib/Utility/UtilityScreen.svelte) and [QuickChatCompact](https://github.com/yor42/RisuTanium/blob/main/src/lib/QuickChat/QuickChatCompact.svelte) both render turns. | One service produces speech. Screens present controls. A component mounting or a history list rerendering must never start narration. |
| [Playback](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/ttsPlayback.ts) registers clips before decoding and closes their contexts. [Stop](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/tts.ts) also cancels browser speech. | Preserve global Stop coverage and in-flight accounting. Give Hybrid a narrower stop action and its own managed output session. |

## 3. What the user sees

### Manager → Assistants → selected assistant → Voice

Add a section to [ManagerAssistantDetail](https://github.com/yor42/RisuTanium/blob/main/src/lib/Manager/ManagerAssistantDetail.svelte), adjacent to persona and appearance. The list row needs only a small voice indicator and accessible summary. Keep model settings and endpoint management out of the main row.

| Control | Illustrative selection | Behavior |
|---|---|---|
| Voice on this device | Library reader · System speech | Off, use device default, or a named voice profile. Show the destination and voice together. |
| Read replies | On demand | Off / On demand / After reply / As sentences arrive. Disable the last choice until verified for that provider. |
| Quick Chat | On demand | Separate ceiling on automation. Never enables speech that the assistant has disabled. |
| Spoken content | Conversational text | Conversational / include headings and lists / selected text only. Code and URLs require deliberate selection. |
| Language and pronunciation | Follow reply · personal dictionary | Explicit language, provider default or an approved language mapping. No silent translation or backend switch. |
| Delivery | Provider default | Show expressive styles or instructions only when supported. Offer Reset and a user-written preview. |
| Playback | Volume 85%, speed 1.0× | Device output gain and playback rate. Distinguish from model speaking speed. |
| Test voice | An editable sample in the selected language | Play, stop, inspect the spoken text and compare profiles. Do not create a chat or memory entry. |

**First-run experience.** Choose a device voice, a saved connection or Add backend. Ask only for the fields that adapter needs. Offer voice discovery where supported and allow manual IDs otherwise. Display the destination before testing. A failed preview leaves the previous selection intact. When autoplay is blocked, offer Enable audio on a user gesture and drop the backlog.

**In the conversation.** Put Read aloud and Read from here on eligible assistant turns. A compact playback strip shows the assistant, sentence position, pause/resume, stop, repeat sentence and skip. Show a count such as 2 of 5 only when the total is known. During live generation show Reading sentence 2. The composer stays usable. On narrow screens keep Stop visible and move secondary actions to a menu. Expose keyboard labels and avoid announcing every sentence through an ARIA live region on top of TTS.

**Localization.** Use separate labels for Read aloud, Read on completion, Read while answering, Stop reading and Mute this conversation. Keep “Stop generating” visually distinct. Explain connection failures in terms of the user’s choices, such as “Voice unavailable. You can keep reading or try again.” Offer Retry and Voice settings. Review labels in all supported locales, including narrow layouts and right-to-left presentation.

### Voice identity and device routing

Separate preferences into three layers. This lets the same assistant speak on desktop and remain quiet on a phone using the same synced account.

1. **Device connection** selects an adapter and, where applicable, a user-approved destination, credential reference, model and audio format. Device speech needs no URL. Store no raw secrets in assistant data, transcripts, exports or logs. A credential is never stored in this layer's own data: it lives in the connections vault and the connection holds only a reference (see "Credentials" below).
2. **Voice profile** names a connection and the adapter’s voice selection. An engine with a single implicit voice needs no voice ID. Optional language, style and pronunciation settings are applied only if supported. Multiple assistants may share a profile. Editing it shows affected assistants and offers Save as copy.
3. **Assistant binding** holds the chosen profile and playback preferences. A temporary conversation mute lasts until explicitly cleared or the conversation session ends. The current foreground surface can only reduce permissions.

```json
{
  "v": 1,
  "connections": {
    "reader": {
      "adapter": "device-speech"
    }
  },
  "profiles": {
    "library-reader": {
      "connectionId": "reader",
      "voice": "user-selected-system-voice",
      "language": "en-GB"
    }
  },
  "bindings": {
    "<assistant UUID>": {
      "profileId": "library-reader",
      "mode": "manual",
      "quickChat": "manual",
      "content": "conversation"
    }
  }
}
```

This is a proposed shape of non-secret data only. It holds no keys. Scope keys to the current local user or database context where several users share an origin.

#### Where this data can live (traced 2026-12-20)

**VERIFIED in the code at a443375b4:**
- [deviceSettings.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/chatShell/deviceSettings.ts) reads and writes plain `localStorage`; a read falls back to the default and a write that throws is dropped (it has no in-memory session store). It holds small UI choices (enter mode, chat sort). It is **not** a precedent for this data: AGENTS.md says persisted kinds use the page's byte store (`src/ts/storage/store/appStore.ts`) and that no platform bypass is added. Do not copy its storage; a session-only fallback has to be built if wanted.
- The page byte store ([appStore.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/storage/store/appStore.ts)) exists on Tauri (files store) and on the Node server (HTTP store). On any other page it throws `AppStoreUnavailableError` and nothing is stored. Its key space today holds the main file, numbered backups, snapshots, cold-storage units, `store2/`, `derived/` (for example the ChroMemory vectors and `derived/plugin-boot/loading.json`), `modeldata/providerlists.json` and the `consent/*.json` files. The last three are small device-local JSON kinds written through the byte store (for example `consent/schedule-state.json`, whose header says it is never in the database, a `.bin` or a `.rtb`). They hold consent and state, not UI preferences, so they are a precedent for option (a) below, not a ready home: a new kind also needs a key rule, an entry in the desktop durable-write allowlist (`tauriDurableWrite.ts`) and a garbage-collection scope.
- Other existing "device-local" data: UI choices in `localStorage` (carried in a `.rtb` only when the key is in `UI_PREFS_KEYS` in [sideStoreConfig.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/drive/rtb/sideStoreConfig.ts), whose comment excludes "keys naming a database object", so a binding keyed by an assistant UUID would not travel under that rule) and the consent stores above (tool grants, folder links, grant history, script approvals and program approvals are the five cleared on `.bin` import and `.rtb` restore, see [deviceConsentClear.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/drive/deviceConsentClear.ts)).
- Assistant records live in `DBState.db.utilityAssistants` (the main file), per the header of [assistantModel.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/assistants/assistantModel.ts); unknown fields are tolerated there.

**OPEN (the maintainer decides at HV-TTS-01 sizing; none of these is recommended here):**
- (a) A new device-local byte-store key for connections, profiles and bindings. It needs key rules, an explicit decision on `.rtb` and `.bin` inclusion, garbage-collection scope, and a versioned format with a forward migration so a later build never overwrites data it cannot read (MC-350).
- (b) A field on the assistant record in the main file. Simpler, but it travels in `.bin` unless translated or left out, and it is then not device-local.
- (c) A hybrid: the non-secret binding in one of the above, credentials only in the vault.
- Whether a restore onto a new device is meant to carry voices. The proposal's stance is that it does not; the UI copy must then say so.
- Whether `.bin` fork → upstream export must leave the binding out and name it in the leave-out warning (MC-223, MC-774).

The reader and writer stay pure and injectable so the storage choice is a seam, not a rewrite.

#### Credentials

**VERIFIED:** connection keys live in `db.connections` as [`Connection`](https://github.com/yor42/RisuTanium/blob/main/src/ts/connections/connections.ts) records (`key`, or an opaque `keyWrapped` Keystore envelope). Keys of non-chat services go through named slots (`SERVICE_SLOTS`, for example `elevenLabKey`, `huggingfaceKey`, `fishSpeechKey`) read by `serviceKey` and `currentServiceKey`. A service connection holds only a key; its URL stays in the feature's own settings, so the key is not bound to the URL. The vault state (`keyVaultStore.svelte.ts`) has readable, needs-re-entry and temporarily-unavailable states.

**Rules this feature follows (existing decisions and tickets, not new ones):**
- Never plain `localStorage` for a key. Reuse the connections vault and Keystore wrapping (#495; the issue is closed).
- Key destination (MC-883 Q5): the app-wide TTS key is sent only to the default OpenAI host. For a different `baseURL`, existing speech refuses with a named error (`ttsAppKeyForeignHost`) before the request when a non-default `baseURL` would receive the app-wide key; [ttsKeyDestination.test.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/tests/ttsKeyDestination.test.ts) holds this. A Hybrid speech connection therefore carries its own key and never borrows the app-wide or chat-provider key.
- Export: a key the Keystore can no longer decrypt is written empty, never as ciphertext, after a confirm whose cancel writes no file, in `.bin` and `.rtb` alike (MC-3074, MC-3076). **VERIFIED by reading, not by running:** the code exists and does not cite those ids. See `src/ts/drive/exportKeys.ts` (one confirm naming the keys it cannot write; a decline writes nothing; a key whose plain text is empty is skipped, so no ciphertext is written), `ExportKeyReader` in `src/ts/connections/keyVaultStore.svelte.ts`, `binTranslate.ts` and `backuplocal.ts`. End-to-end behaviour (cancel writes no file) was not executed.
- Restored keys: a `.rtb` restore stages keys in a device-local store that the next boot applies (`restoredKeys.ts`). **OPEN:** whether a new speech connection must follow that restore path.

**OPEN:** `ConnectionProvider` is a closed union of provider names and `SERVICE_SLOTS` is a fixed list. Whether a user-defined speech connection is a new provider and slot kind, or a new reference type, changes a persisted format in the main file and has `.bin` round-trip consequences (MC-175). **UNVERIFIED** how upstream-format files treat an unknown provider.

| Event | Resolution |
|---|---|
| No binding, legacy unbound chat, unknown version, missing profile or deleting assistant | Stay silent. Show Set up voice or Repair binding when explicitly requested. Preserve unknown data on read. |
| Rename assistant, change model preset, switch workspace | Keep binding by exact ID. A workspace change stops current sound and reevaluates authorization for the next turn. |
| Duplicate assistant | New UUID starts silent. Offer Copy voice settings, starting on demand. No automatic playback consent transfers. |
| Delete assistant or revoke connection | Invalidate active speech first. Remove only the local binding once deletion succeeds. Keep shared profiles. |
| Edit voice, style or output device mid-reply | Stop the old queue. Apply changes on the next answer or explicit replay. Never switch speakers halfway through a line. |
| Import or sync | Keep connection details and opt-ins on the device. Later, sync a portable voice label only if requested. Require local remapping. |
| Unavailable backend or missing system voice | Keep the text and offer Retry or Choose voice. Never redirect to a different service, voice or account silently. |

**Precedence.** Safety gates and explicit mute win. Resolve the captured assistant binding, then apply the more restrictive surface rule. Use the device default only on an explicit inherit choice. Manual replay may bypass an auto-read mute if the user explicitly presses Play, but it cannot bypass a disabled voice, missing route, deleted assistant or background restriction. A preview uses only its typed test line.

## 4. Sentence pipeline

```mermaid
flowchart TD
    A[Accepted foreground Hybrid turn] --> B{Eligible and enabled?}
    B -->|No| Z[Text only]
    B -->|Yes| C{Live text and early speech allowed?}
    C -->|Yes| D[Check cumulative snapshots and stable boundaries]
    C -->|No| E[Wait for successful final answer]
    D --> F[Filter and normalize eligible spans]
    E --> F
    F --> G[Submit eligible segment]
    G --> H[Prepare audio or native voice]
    H --> I[Play in order on one output]
    I -->|Capacity available| G
    J[Stop or ownership change] --> K[Invalidate epoch, abort, silence and release]
```

### Two entry paths, one owner

**After reply.** On final success, submit the first useful segment according to the chosen adapter and request budget. For full-file synthesis, use separate requests to overlap playback and preparation. For native speech, let the player advance when the current utterance ends. For a metered provider, honor the configured grouping or whole-reply preference. This path also covers manual replay, non-streaming answers and tool-bearing turns.

**As sentences arrive.** At send acceptance, capture the immutable tuple below. Pass a narrow optional observer into the foreground read path. The observer receives only the current visible assistant response string. It does no network I/O, UI work or awaited processing inside the stream loop. Coalesce pending snapshots so the latest one wins. Always deliver a separate terminal event even if a snapshot is pending.

```ts
type SpeechOwner = {
  assistantId: string
  conversationId: string
  turnId: string       // assistantMeta.id, not a list index
  runId: string        // captured before the engine clears runId
  epoch: number        // increases on interruption and replay
}
type SpeechEvent =
  | { kind: 'snapshot', owner: SpeechOwner, text: string }
  | { kind: 'final', owner: SpeechOwner, text: string }
  | { kind: 'cancel', owner: SpeechOwner, reason: string }
```

A transient session token can identify an unsaved foreground chat if no durable ID exists. Never persist a chat solely to obtain a speech ID. Manual replay creates a fresh playback epoch for the selected turn. A completed run may legitimately finish speaking after the engine clears its live run ID. Compare against the captured session and current surface, not a requirement that the original run still be live.

### Snapshot algorithm

1. Keep the latest raw snapshot, a source offset for the committed prefix and an unfinished suffix. Use source-text offsets consistently throughout. Pronunciation expansion must never advance the raw cursor.
2. If a snapshot equals the previous one, do nothing. If its prefix matches through the committed offset, replace only the unfinished part. Maintain parse state for split delimiters and enough context to classify punctuation. Reparse a bounded tail when possible.
3. Consider a sentence complete after terminal punctuation, optional closing quote or bracket, and evidence of a following boundary. As a starting experiment, require a following lexical token or a stable 180 ms boundary with no ambiguous suffix. A final event can flush a safe tail without punctuation. A timeout alone never authorizes reading incomplete markup, numbers or a speculative clause.
4. Assign an increasing sequence number and source range. A filtered span still advances the cursor. A message containing “네. 네.” can legitimately have two identical sentences. Deduplicate by source range and epoch, never globally by text.
5. On revision before the committed offset, invalidate queued audio. If nothing has played, restart from the verified final text. If playback has begun, stop automatic narration for that turn and offer Replay final answer. Never silently repeat the whole answer. Speech already heard cannot be retracted.
6. On success reconcile the final text with the cursor, then flush once. On failed, capped, stopped, aborted or save-forced failure, cancel pending work and never flush partial text. Early speech remains opt-in because a later failure can follow words already heard.

**Example stream**

| Cumulative text | Expected action |
|---|---|
| I found it | Hold |
| I found it. | Candidate boundary |
| I found it. The | Commit “I found it.” once |
| I found it. The next train | Replace the unfinished tail |
| I found it. The next train leaves at noon. | Queue sentence two when stable or final |
| Same value on final | No duplicate |
| Instead, the first sentence changes to “I was mistaken.” after it played | Stop. Offer replay of the corrected answer |

### Multilingual segmentation and pronunciation

Choose the speech locale from an explicit user selection, an approved profile mapping or the adapter default. Treat the interface locale as a hint only. Use a locale-aware sentence segmenter when available and a conservative fallback otherwise. A change in script must never trigger an unapproved network route. Keep displayed text and memory unchanged.

| Example | Expected handling |
|---|---|
| Dr. Lee arrives at 3.30 p.m. | Avoid boundaries inside abbreviations, times and initials. |
| Le prix est de 12,50 €. | Keep decimal punctuation and currency together. |
| “Ready?” she asked. | Prefer keeping a short question with its attribution. |
| 오늘 오후 3시에 만나요. | Optional Korean normalization can read 세 시. Avoid expanding it twice. |
| 確認します。少々お待ちください。 | Recognize boundaries without intervening whitespace. |
| هل أنت مستعد؟ لنبدأ. | Recognize Arabic question marks and preserve logical character order. |
| A user’s invented name or acronym | Offer a profile-specific pronunciation alias and preview. |
| Mixed scripts, emoji or an indivisible URL | Preserve grapheme boundaries. Skip nonverbal decoration by preference. Never split a protected span to meet a size limit. |

**Choose segment length by route.** Prefer complete sentences and merge very short fragments when the next one is ready. Split long spans at a safe clause, then a locale-appropriate word boundary. Enforce the backend’s limit in its declared unit after normalization, including UTF-8 bytes where applicable. If a protected or indivisible span exceeds it, omit it with a visible explanation or offer selection. Avoid a hardcoded character count shared across languages. Keep pronunciation changes in one place per route.

**Speech-safe projection.** Feed the renderer's eligible assistant prose through a dedicated plain-text projection. Hold partial thought, code, HTML and link markers across snapshots. Skip reasoning, tool calls, tool outputs, approval prompts, step traces, memory injections, attachments, raw links, citation targets, code blocks and tables by default. Preserve human-readable link labels. Malformed or unclosed protected spans remain silent. If the provider can mix internal content with visible text without reliable boundaries, disable early speech for it. Never send a full raw turn to a remote processor for filtering. A final answer can itself contain sensitive prose, so display the destination and allow selection-only reading.

### Queue, playback and backpressure

| State | Rule |
|---|---|
| Collecting | Keep one latest text snapshot and offsets. Do not enqueue a job per token. |
| Synthesizing | Default to one outstanding request per route. Allow lookahead only where the adapter supports it and the user’s rate and cost limits permit. |
| Playing | Schedule the next request as soon as clip 1 is ready. Initially allow one playing clip and at most one prefetched or synthesizing clip. |
| Buffered | Hold additional text as ranges. Stop submitting when the next slot is occupied. Decode off the rendering loop. Avoid creating one AudioContext per sentence. |
| Paused | Suspend playback and stop new submissions. Keep at most the current and next clip. Resume only after checking the same owner. |
| Interrupted | Increase the epoch synchronously before aborting requests. Fade or stop nodes, clear pending text, discard decoded results, and release in-flight tokens once. |
| Degraded | On a provider or decode error, stop at that sentence. Show Retry sentence and Continue without voice. Avoid automatic paid retries or reading later sentences out of order. |

For decoded audio, use a single reusable AudioContext with a gain node and scheduled AudioBufferSourceNodes. Decode the actual response MIME type. Keep clip ownership until ended, stopped or a watchdog releases it. Account for in-flight fetch, decode and playback separately from model work. Reuse or extend existing global stop and cancellation logic without closing a shared context after each clip. Inspect encoder padding before adding artificial gaps. Start with no added pause at ordinary sentence boundaries, then tune paragraph pauses by ear. Avoid crossfading consonants. For native speech, dispatch one utterance at a time with owner-checked end and error callbacks. Hide unsupported seeking or pause actions.

**Invalidation checks** belong before network submission, after fetch, after decode, before scheduling, in the ended callback and on retry. AbortController alone cannot prevent an already-resolved decode from playing. A stale completion must never advance a different queue.

### Ownership and interruption matrix

| Event | Audio action | Text action |
|---|---|---|
| Stop reading | Stop the current playback epoch, suppress further snapshots for it | Generation and saving continue |
| Stop generation | Cancel its queued and playing speech | Existing stop behavior wins |
| New accepted user turn, regenerate, continue after cap or branch edit | Invalidate superseded speech | Use existing accepted-send semantics. A refused send must not create a queue. |
| Start typing | Keep playing by default. Offer optional interrupt-on-type later. | No effect on composer or IME composition |
| User presses microphone | Stop output before capture to avoid self-transcription | No automatic send |
| View changes, window hidden, minimized to tray, screen locks, ownership lost | Stop and drop backlog. Require explicit replay on return. | Background work follows its own existing rules |
| Quick Chat expands into full chat | Transfer a single lease only if demonstrably the same visible turn. Otherwise stop. | No resend or duplicated run |
| Approval opens | Silence ordinary narration. Never read sensitive permission details automatically. | Approval flow remains authoritative |
| Another assistant or window tries to speak | Explicit user playback takes precedence. Background automatic speech cannot steal focus. | No cross-chat change |
| Scheduled run, reminder, compaction, memory work, subagent, report opened from history | Silent by default. Offer manual reading of the final user-visible report where appropriate. | No new execution privilege or background dependency |

When multiple renderers exist, elect one playback owner per device session. Start with the active foreground renderer. Use a native coordinator or a supported cross-tab lease plus invalidation messages if concurrent surfaces are possible. If ownership cannot be established, keep automation off. Never infer ownership from a component merely being mounted.

## 5. A backend contract the frontend can rely on

Use the same voice settings and interruption rules across three output types. The adapter owns vendor-specific request fields, response parsing, event ordering and cancellation. The frontend owns approval, text selection and audible playback policy.

| Adapter type | Minimum setup | Playback strategy | Useful extra capabilities |
|---|---|---|---|
| Device or browser speech | User-selected voice or system default | Submit a single utterance and await completion | Language, rate, pitch, boundary events. Some device voices use network services. Show locality as unknown when it cannot be verified. |
| Complete audio response | Approved connection with any required auth, model and voice | Fetch one clip, decode, play and optionally prepare the next | Voice discovery, format choice, pronunciation dictionary, speed |
| Streaming audio | Approved stream transport and audio framing | Buffer frames, sequence by request and stop on invalidation | Partial audio, server cancellation, timing marks and word highlighting |

**Suggested frontend interface**

```ts
type SpeechCapabilities = {
  output: 'native' | 'clip' | 'stream'
  voices: 'implicit' | 'manual' | 'discoverable'
  locality: 'device' | 'network' | 'unknown'
  maxInput?: { value: number, unit: 'codePoints' | 'utf8Bytes' | 'providerTokens' }
  features: ReadonlySet<'rate' | 'pitch' | 'style' | 'locale' | 'pause' |
    'timestamps' | 'cancelRemote' | 'referenceVoice'>
}
interface SpeechAdapter {
  capabilities(): SpeechCapabilities
  listVoices?(signal: AbortSignal): Promise<VoiceChoice[]>
  start(segment: SpeechSegment, signal: AbortSignal): Promise<SpeechOutput>
}
```

Here VoiceChoice is an opaque ID plus display metadata. SpeechSegment contains only the approved spoken text and supported profile options. SpeechOutput is a discriminated union of a typed audio clip, a framed stream, or a native playback handle with completion and stop. An adapter instance receives an already approved connection. It cannot choose a different destination from generated text. For a native handle, defer actual speaking until the player grants the slot.

**Connection setup.** Offer device speech and an OpenAI-compatible adapter first. In the latter, a user-supplied base URL, model and voice map to POST /audio/speech relative to that base, with input and response_format. This is one protocol example. Other adapters may have no model field, require a speaker number, accept a style token or use a proprietary protocol. The key for that service is stored as its own vault connection (section 3, "Credentials"), never borrowed from the chat provider or the app-wide TTS key. A user with a compatible service should only need to paste settings. A new protocol requires an adapter or a user-run bridge.

**Custom HTTP option.** As a later extension, support declarative field mappings for approved POST endpoints with typed placeholders for text, voice and supported options. Build requests with a serializer, keep secrets in the connection layer, validate MIME type and size, and reject executable templates or arbitrary script evaluation. Do not follow backend-supplied audio URLs without destination validation. Imported presets remain inert until reviewed.

**Capability discovery.** Ship conservative defaults in each adapter. Request discovery only after user approval. Allow manual IDs where supported. A missing voice-list or health endpoint must not disable synthesis. Show incompatible options as unavailable with a short reason. When a profile changes backend, preview the mappings, preserve the previous settings until save and ask before dropping an unsupported style or switching from local to hosted processing.

**Custom character voices.** A user may pick a stock voice, a backend-managed custom voice ID, or a local reference understood by an adapter. Keep reference audio outside shared character metadata. When enrollment requires sending a recording, show the recipient, what will be uploaded and any known retention settings before the user chooses to proceed. Prefer reusable backend IDs over resending recordings. A service that only returns final speech needs no knowledge of how the voice was created.

### Backend and playback improvements

| Priority | Work | Verification |
|---|---|---|
| P0 | Cancellation and bounded queues | Abort local work immediately. Use remote cancellation only where available. Measure time to silence separately from time to server idle. |
| P0 | Cost and rate controls | Offer per-reply budgets and grouping for metered routes. Explain that an aborted request may already have incurred a charge. Do not automatically retry ambiguous failures. |
| P0 | Failure containment | Bound payloads, decoded duration, queue depth and timeouts. Handle quota, authentication, content rejection, device loss and format errors separately. Keep chat usable. |
| P1 | Per-route scheduling | Compare manual, after-reply, early and grouped playback under network jitter, provider throttling or local resource contention. |
| P1 | Consistency | Check pronunciation, level, pacing and pitch across sentence joins. Keep the selected voice stable throughout a turn. |
| P1 | Language support | Test a preferred locale, mixed-language replies and provider-native normalization. Require an approved mapping before changing voices. |
| P2 | Streaming audio | Evaluate framed audio and cancellation only where supported. Compare startup, gaps and intelligibility with complete clips. |
| P2 | Timed expression | Use optional word or phoneme timing for highlights and avatar motion. Fall back to actual playback activity. |

**Delivery.** Let users name styles appropriate to their characters, from an animated storyteller to a precise technical reader. Apply only settings their adapter understands. Keep the user’s voice direction separate from the assistant persona and system prompt. A future allowlisted mood hint can select an approved style but cannot choose a connection, change permissions or expose hidden text.

**Avatar integration.** [Assistant status](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/assistants/assistantStatus.ts) describes run activity. Keep it authoritative. Add an independent audible indicator driven by actual playback. An optional speaking image or subtle level meter can use that signal without changing the meaning of thinking, working, waiting-approval, error or done. Approval and errors take visual priority. Disable motion when reduced motion is requested.

**Later conversational features.** Push-to-talk with output interruption is a better first step than open-mic duplex. Add explicit half-duplex controls, then evaluate echo cancellation and voice activity detection. Keep microphone access off until requested. For long technical answers, offer Read selection, Read from here or Read first paragraph. A separate AI-generated spoken summary changes content and may add cost. Make it explicit, previewable and independent from exact read-aloud.

## 6. Privacy, storage and diagnostics

- Start with speech off and require an explicit connection choice. Show the destination host and whether text leaves the device. A downloaded assistant or a model reply cannot install a route. Remote voice synthesis needs separate opt-in before any chat text is sent.
- Do not inherit a chat provider key, plugin hooks, character credentials or arbitrary headers from another provider. Route credentials only to the user-approved endpoint. Reject destination-changing redirects. Check browser, native and proxy paths independently. Keep Hybrid interceptor suppression intact.
- A browser running on a phone resolves 127.0.0.1 to that phone. A Node proxy resolves it on the server. Label the real execution host. Do not silently reinterpret loopback, enable a public bind or weaken mixed-content rules. A future remote route needs deliberate authentication and transport design.
- Keep utterances and decoded audio in memory, with bounded buffers and no persistent speech cache by default. Any provider retention or temporary-file behavior should be disclosed where known. Never imply that an unknown provider deletes recordings.
- Record local timings and outcomes without text, filenames, prompts, API keys, speaker WAVs or stable user identifiers. Use ephemeral per-turn correlation IDs. If a clip is explicitly exported, clarify that the file may reveal private content.
- Provide a diagnostics panel with route, model, queue depth, current segment, first eligible sentence, request start, response received, decode end, scheduled start, device output estimate, underruns, stop time and dropped stale results. Label estimated playback separately from measured audible output. Show provider timings only when reported and accessible. Treat missing metrics as unknown.

## 7. Relationship to current work

The GitHub review found the following relevant items; states were re-checked on 2026-12-20 (PRs #2329, #2340, #2363 and #2269 are merged; #2192, #2194, #2257, #2258, #2259, #2260, #2305, #2322, #2323, #2346 and #2347 are open; #2336 is closed). The voice work now has tracker #2373 and tickets #2366 to #2372. Treat the rest as coordination points. None is assumed to authorize the voice feature or block a local manual prototype.

| Work | Implication for speech |
|---|---|
| [#2150 Hybrid Assistant v2](https://github.com/yor42/RisuTanium/issues/2150) · [#2329 shared assistant and persona](https://github.com/yor42/RisuTanium/pull/2329) | Keep assistant identity, model preset, workspace, conversation and output routing separate. Scope the first UI to Hybrid even though records are shared with Utility. |
| [#2340 Manager](https://github.com/yor42/RisuTanium/pull/2340) · [#2363 avatar and status images](https://github.com/yor42/RisuTanium/pull/2363) | Reuse editor conventions and runtime presentation. No new persisted run state for speaking. |
| [#2269 Quick Chat](https://github.com/yor42/RisuTanium/pull/2269) · [#2259 desktop tray](https://github.com/yor42/RisuTanium/issues/2259) | Compact and full surfaces share one playback owner. Test close-to-tray before considering background audio. |
| [#2257 cross-chat memory](https://github.com/yor42/RisuTanium/issues/2257) | A speaker profile is configuration. Avoid writing spoken projections, pronunciation expansions or generated summaries into recall. Preserve authorship when later adding shared boards. |
| [#2192 reminders](https://github.com/yor42/RisuTanium/issues/2192) · [#2194 scheduled runs](https://github.com/yor42/RisuTanium/issues/2194) · [#2346 Run now](https://github.com/yor42/RisuTanium/issues/2346) | A report arriving, a reminder opening or a user triggering a scheduled job does not imply permission to play the resulting content aloud. |
| [#2258 Android host](https://github.com/yor42/RisuTanium/issues/2258) · [#2305 device verification](https://github.com/yor42/RisuTanium/issues/2305) · [#2260 Node architecture](https://github.com/yor42/RisuTanium/issues/2260) · [#2347 Node state](https://github.com/yor42/RisuTanium/issues/2347) | Defer background playback, cross-host routing and persistent audio ownership to separate design. Keep the first player on the foreground client. |
| [#2322 approval hooks](https://github.com/yor42/RisuTanium/issues/2322) · [#2323 durable pause](https://github.com/yor42/RisuTanium/issues/2323) | Pausing audio and pausing a tool run are separate operations. Never replay approval dialogs or revive speech on resume. |

## 8. Release gates and recommendation

1. **Ship manual playback first.** A user can create an assistant from a character, bind a compatible voice, preview, read a completed Hybrid answer and stop it. Two assistants sharing a preset retain distinct voices. Existing roleplay behavior and unbound Utility remain unchanged.
2. **Ship completed-answer segmentation.** Ordered playback with one segment of lookahead where supported, and no changes to tool streaming policy. Measure against whole-response synthesis on the same answers.
3. **Trial early speech behind a setting.** Admit only eligible foreground streams. Require regression tests for revision, hidden spans, stale callbacks and failure. Keep completed-answer mode available as the reliable fallback.
4. **Optimize based on traces.** If most answers wait on tools, improve the first final segment and output queue. If backend contention dominates, tune scheduling. If short segments damage delivery, merge at phrase boundaries before attempting lower-level streaming.

Use the [backlog and verification plan](Hybrid-Voice-Backlog.md) to split reviewable work. This is a design proposal grounded in the inspected checkout and issue review. The proposed adapters, character conversion and cross-device experience still need implementation and testing.

### Implementation constraints from repo rules

- **Engine/UI split (maintainer, 2026-12-19).** Each ticket that has a screen is split: the engine (pure modules, stores, adapters, tests) lands first; the polished UI follows in a separate session using the `frontend-design` skill. Project theme tokens from `src/styles.css` still win. New theme parts register in `MANAGER_PART_NAMES` and `MANAGER_REACH` (`MANAGER_REACH` in `src/ts/themePack/registries/manager.ts`, `MANAGER_PART_NAMES` in `src/ts/themePack/areaParts.ts`). Copy follows [ui-copy.md](../docs/workflow/ui-copy.md), and every new `en.ts` key ships with all seven non-English locales in the same PR (MC-058).
- **Node-safe lazy load.** `utilityConversation.svelte.ts` is imported in Node tests and the Node server. A module-load import that touches `window` breaks that, as [utilityConversationNodeLoad.test.ts](https://github.com/yor42/RisuTanium/blob/main/src/ts/process/utility/tests/utilityConversationNodeLoad.test.ts) shows for the notification probes. Speech code (adapters, player, Web Speech and AudioContext use) is imported lazily, on first use where a window exists, and a Node-load test proves it.
- **No external probes.** Tests use synthetic local servers and mocks. No request goes to RisuAI or Realm services and no external community service is probed (AGENTS.md; MC-081 and MC-205 concern the cryptokey endpoint and non-interference, and reading documentation online is fine). A paid or hosted benchmark needs the maintainer's consent per run. Device rows follow the project device rules (Note 9 playground devices; the Fold 7 is never touched, the Tab S9 is asked).

## 9. Verification status

Traced against main at a443375b4 on 2026-12-20. "VERIFIED" means a named file was read; it does not mean tested at runtime.

| Item | Status |
|---|---|
| Source files and symbols named in sections 1, 2 and 4 (assistant model and store, readStream, turnScope, settlement, UtilityScreen, QuickChatCompact, ttsPlayback, stopTTS, assistantStatus) | VERIFIED to exist. Line anchors were dropped; re-check behavior claims at each ticket's sizing. |
| Device-local persistence precedent | CORRECTED: `deviceSettings.ts` uses `localStorage`, so it is not a precedent for this data (section 3). |
| Where profiles and bindings are stored | OPEN, maintainer decision (section 3). |
| Enforcement of "undecryptable key exports empty" (MC-3074, MC-3076) | VERIFIED by reading (`exportKeys.ts`, `ExportKeyReader`, `binTranslate.ts`, `backuplocal.ts`); not executed. |
| Web Speech availability in the Tauri Android WebView and the desktop WebView | UNVERIFIED. `tts.ts` guards on `typeof speechSynthesis` and `SpeechSynthesisUtterance`, so a missing API is a silent skip today; whether the voices list is non-empty per platform is unknown. |
| AudioContext autoplay rules in each WebView | UNVERIFIED. |
| Quick Chat tray ownership, close-to-tray audio release | UNVERIFIED; depends on #2259 and #2260, both open. |
| Whether an unknown connection provider survives an upstream-format round trip | UNVERIFIED. |
| Timing, cost and latency numbers in this proposal | Illustrative. No measurement was made. |

### Conflicts with existing decisions that I could not resolve

1. **MC-7887** (#1271): "the first Hybrid does not speak replies with TTS". This proposal adds speech to Hybrid. The maintainer needs to confirm that it supersedes MC-7887 for this work.
2. **MC-204 items 4 and 5** (character TTS): a continuation speaks only its addition, and when earlier text changed, speech starts at the first point that differs. The proposal's rule for a revised committed prefix (stop and offer Replay) and for "continue after cap" (invalidate superseded speech) differs. Whether Hybrid inherits MC-204 or sets its own rule is a maintainer choice. MC-204 item 3 (Stop is a full stop that cancels requests in flight) is consistent with the proposal's global Stop.
3. **MC-204 item 2** (what is spoken: CBS-parsed text with closed `<Thoughts>` removed) applies to character speech. Hybrid persona text is literal (MC-7889), so the proposal's own speech-safe projection stands apart. Whether the two projections should share rules is open.
4. **AGENTS.md** says #495 is "still open"; the issue is closed (2026-11-22). The proposal cites it as closed. AGENTS.md may need a one-line update; this PR does not change it.

