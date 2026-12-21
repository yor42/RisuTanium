Plan r0 (the base the r1 PLAN.md refers to as "as r0"). Superseded wherever PLAN.md (r1) differs. Recovered 2026-12-20 from the r1 designer's read of the r0 file.

STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

## Summary
- #2369 HV-TTS-03 (Tier 2 UI) on worktree hvvoiceui @ 362f453f2. Wires the merged #2367/#2368 engines into: a Voice section per assistant (Manager), a "Voices on this device" dialog, a typed Test voice box, and Read aloud on finished Hybrid replies in UtilityScreen with owner Stop and global Stop.
- Five new Node-safe speech modules (adapter builder, interim text projection, manual reader, read-aloud orchestration, pure view model) and seven Svelte files. No engine file, tts.ts, ttsPlayback.ts, playback.ts, nativeSpeech.ts, openaiClip.ts or utilityConversation.svelte.ts edits.
- Keyless only (MC-13910): `key: null`, no credentialRef writes; a stored connection that carries a credentialRef is refused, never used anonymously.
- Blocking open item O1: this ticket is the first writer of adapter ids and connection/profile `settings` member names in `consent/voice-profiles.json` (persisted values, approval matrix: always ask). O2-O4 are smaller product questions with recommendations.
- Leftovers for #2371: owner Stop of a clip that is already playing falls back to global stopTTS; clip end is approximated from in-flight 'tts'. Device leftovers: Web Speech in the Android WebView, and autoplay after an awaited request (Note 9 probe).
- Size note: about 43 KB, above the brief's ~15 KB target, because the brief requires the full en.ts key list, the theme part list and the per-test table; everything else is by file:line reference.

## Requirements and scope
Source: issue #2369 acceptance (4 checkboxes), MC-13910..13913, MC-13840/41, MC-13850 items 1-4, MC-13854, brief items 1-13.
In scope:
1. Voice section in ManagerAssistantDetail via child `ManagerAssistantVoice.svelte`. Controls (MC-13912 only): voice selection (Off / Device default / profile), Read replies (Off / On demand), Quick Chat (Off / On demand), language, speaking rate (only when caps.features has 'rate'), Test voice (typed text, Play/Stop), and a button that opens the dialog. Store status and device-local copy.
2. "Voices on this device" dialog (MC-13913): add/edit/remove connections (Device speech; keyless speech server with per-connection allowPrivate) and profiles, set the device default profile, list the assistants using each (affectedAssistants), profile edit shows affected assistants plus Save as copy (copyProfile).
3. Read aloud on UtilityScreen assistant turns: hybrid mode, `state === 'done'`, `content.trim() !== ''`, deliberate click only. Owner Stop, global Stop, repair path, failure copy, cut notice.
4. Interim projection (MC-13911) behind a seam, and an owner-scoped manual reader seam (brief item 7); both are replaceable by #2370/#2371.
Out of scope: Quick Chat compact surface; list-row voice indicator (proposal only, not in MC-13912); After reply / As sentences / volume / style / dictionary / content controls (MC-13912); keys/credential vault; Android TTS bridge; any edit on claude/hvsegment or claude/hvplayer.

## Approach and stages
Stage A (engine-side seams, Node-safe, under `src/ts/process/utility/speech/`):
- `voiceAdapters.ts`: the adapter registry for this ticket.
  - `DEVICE_SPEECH_ADAPTER = 'device-speech'`, `SPEECH_SERVER_ADAPTER = 'openai-speech'` (O1).
  - `interface SpeechServerSettings { baseUrl: string, model: string, format: ClipFormat, allowPrivate: boolean }`
  - `readServerSettings(settings: VoiceJson | undefined): SpeechServerSettings | null` (strict: each member typed, else null).
  - `mergeSettings(previous: VoiceJson | undefined, patch: Record<string, VoiceJson | null>): VoiceJson | null`. It keeps unknown members, because the writer replaces `settings` wholesale (voiceStore.ts:279-288, 290-291).
  - `profileRate(profile): number | null` reads `profile.settings.rate`, a finite number in [0.5, 2].
  - `type BuiltVoice = { ok: true, adapter: SpeechAdapter, caps: SpeechCapabilities, destination: string | null, options: SpeechOptions, privateEnforcement: 'native' | 'literal-only' | 'none' } | { ok: false, reason: 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint', failure?: SpeechFailure }`
  - `buildVoiceAdapter(profile: VoiceProfile, connection: VoiceConnection, env: { inApp: boolean }, seams?: { native?: NativeSpeechSeams, clip?: ClipAdapterSeams }): BuiltVoice`
    - Device: `createNativeSpeechAdapter({ voiceId: profile.voice ?? null })`.
    - Server: refuses a `credentialRef` (`needs-key`). Otherwise `createOpenAIClipAdapter({ ...settings, voice: profile.voice, key: null, allowPrivate: settings.allowPrivate })`, so allowPrivate comes only from this connection. `destination` is `new URL(baseUrl).origin`. privateEnforcement is `inApp ? 'native' : 'literal-only'`.
    - Options: `rate` only when the features include 'rate'; `locale` = profile.language only when they include 'locale'.
  - `adapterSnapshotOf(built, profile): AdapterSnapshot` feeds previewAdapterChange (capabilityPreview.ts:9-25).
- `readAloudText.ts` (MC-13911 seam; #2370 replaces):
  - `interface InputLimit { value: number, unit: 'codePoints' | 'utf8Bytes' | 'providerTokens' }`
  - `interface ProjectedText { text: string, cut: boolean, skipped: boolean }`
  - `projectReadAloudText(content: string, limit?: InputLimit): ProjectedText`. Rules, in this order:
    1. CRLF/CR become LF.
    2. Fenced code: a line whose first non-space character (at most 3 leading spaces) starts a run of 3 or more backticks or tildes opens a fence. The fence closes at the next line with the same character repeated at least as many times and nothing else but spaces; an unclosed fence runs to the end. The whole block is replaced by a paragraph break. Inline single-backtick code is kept as text.
    3. URLs: Markdown links `[label](url)` keep `label`; `<scheme://...>` autolinks, bare `https?://`, `ftp://` and `www.` tokens are removed up to whitespace or `<>()"`. Trailing `.,;:!?` and an unmatched closing `)` stay in the text, so sentence ends survive.
    4. Runs of spaces and tabs collapse to one space. Three or more newlines become one blank line. Each line and the whole text are trimmed.
    5. `skipped` is true when rule 2 or 3 removed anything.
    6. Limit: none, or the text fits → `cut: false`. Otherwise take the longest prefix within the limit that ends at a sentence boundary. A boundary is the end after `.!?…。！？` plus any closing `"'”’)]」』`, followed by whitespace or end of text, or a blank-line paragraph break. With no boundary, take the last whitespace inside the limit. With none of either, hard-cut at the limit on a code-point boundary (never splitting a surrogate pair). Then `cut: true`.
    7. Measure: codePoints counts the string iterator; utf8Bytes uses TextEncoder byte length per code point; providerTokens is counted as code points (stricter than tokens).
    8. An empty result gives `text: ''`, and the caller shows "nothing to read".
- `manualReader.ts` (brief item 7; #2371 replaces):
  - `type ReadingEnd = { kind: 'done' } | { kind: 'stopped' } | { kind: 'superseded' } | { kind: 'failed', failure: SpeechFailure }`
  - `interface ReadingContext { conversationId: string | null, assistantId: string | null, mode: 'hybrid' | 'preview' }`
  - `interface ManualReaderDeps { stopAll: () => void, playClip?: (clip: SpeechClipOutput, signal: AbortSignal) => Promise<SpeechPlayResult>, ttsBusy?: () => boolean, subscribeBusy?: (cb: () => void) => () => void }` (defaults: playSpeechClip, inFlightKinds().includes('tts'), subscribeInFlight; all Node-safe)
  - `interface ManualReading { readonly key: string, readonly context: ReadingContext, readonly phase: 'preparing' | 'playing' | 'ended', readonly cut: boolean, readonly end: Promise<ReadingEnd> }`
  - `startManualReading(input: { key: string, context: ReadingContext, adapter: SpeechAdapter, request: SpeechRequest, cut: boolean }, deps: ManualReaderDeps): ManualReading`
  - `currentManualReading(): ManualReading | null`; `subscribeManualReading(listener: () => void): () => void`
  - `stopManualReading(reading: ManualReading): boolean` (false = not the owner, nothing done)
  - `stopAllSpeech(stopAll: () => void): void`
  - `stopReadingIfContextChanged(now: ReadingContext): boolean`; `resetManualReaderForTests(): void`
  - Behaviour:
    - Start first supersedes the current reading: it aborts that reading's controller, and calls `deps.stopAll()` when the old reading is a clip in phase 'playing'. The old reading ends `superseded`. Only then does it call `adapter.start(request, ctrl.signal)`, so the new era is captured after the stop (openaiClip.ts:116, nativeSpeech.ts:136).
    - When start resolves while this reading is no longer current, or its signal is aborted, it never plays. A native handle is `stop()`ped.
    - clip → `playClip(output, signal)` → ok → phase 'playing'. The reading ends 'done' when `ttsBusy()` turns false (approximation, #2371 leftover).
    - native → phase 'playing' → `await handle.play()` → end done/failed/stopped.
    - stream → failed 'unavailable'.
    - Owner Stop: a no-op unless `reading === current`. It aborts the controller; if the reading is a clip in 'playing', it also calls the reading's stored `stopAll` (global fallback, leftover #2371). It ends 'stopped'.
    - `stopAllSpeech` calls stopAll(), aborts the current controller and ends the reading 'stopped'.
    - Imports only types, playback.ts, inFlightWork.ts. Never tts.ts: stopAll is injected, because tts.ts statically loads database/globalApi (tts.ts:1-23).
- `readAloud.ts` (orchestration, no UI):
  - `type ReadAloudResult = { kind: 'started', reading: ManualReading } | { kind: 'silent', reason: VoiceSilentReason, repair: VoiceRepair } | { kind: 'unusable', reason: 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint' } | { kind: 'unavailable' } | { kind: 'empty' } | { kind: 'dropped' }`
  - `interface ReadAloudEnv { inApp: boolean, stopAll: () => void, currentContext: () => ReadingContext, lookup?: AssistantLookup, seams?: ... }` (lookup defaults to lazy `import('./voiceAssistantLookup')`)
  - `readAloudTurn({ key, context, content }, env)`. Sequence:
    1. `await refreshVoiceSnapshot()`.
    2. If `!sameContext(env.currentContext(), context)` → 'dropped'.
    3. `resolveVoice({ assistantId: context.assistantId, expectedAssistantId: context.assistantId, trigger: 'manual', surface: 'hybrid', snapshot, lookup })` → silent → 'silent'.
    4. buildVoiceAdapter fails → 'unusable'.
    5. `caps.availability === 'unavailable'` → 'unavailable', with no start call.
    6. Project with `caps.maxInput` → '' → 'empty'.
    7. Re-check the context → 'dropped'.
    8. startManualReading.
  - `previewVoice({ assistantId, text, selection: 'device-default' | 'profile', profileId? }, env)` resolves the profile with resolveProfile (voiceResolve.ts:62) and builds the adapter, using the same projection and the same reader with key 'preview' and mode 'preview'. It ignores the Read replies level, because Test voice works with Read replies Off. It imports nothing from utilityConversation, memory, runs or chat.
  - `readingShouldStop(event: VoiceEvent, reading: ManualReading): boolean`. True for assistant-deleting/removed of `reading.context.assistantId`, for profile-revoked or connection-revoked whose affectedAssistants include it, and for binding-changed of it.
- `voiceView.ts` (pure, returns copy KEY names, not strings, so it stays Node-safe):
  - `storeNotice(status, nodeHosted) → { place: 'device' | 'server', status }`
  - `silentCopy(reason) → { key, action: 'set-up' | 'repair' | 'settings' | null }`: set-up reasons → set-up; repair reasons → repair; voice-off and reading-off → settings; assistant reasons → null.
  - `failureCopy(kind) → key`: unavailable → failDevice; voice-unavailable → failVoiceMissing; network/timeout/server/http/not-found/rate-limited → failServer; blocked-private → failPrivate; wrong-content-type/malformed/oversized/redirect-refused → failUnplayable; aborted/stopped → null; everything else → failGeneric.
  - `sectionView(snapshot, assistantId)` returns selection, options with labels and destination, mode/quickChat with `kept` when the stored level is not off/manual, the profile language/rate, the affected list and status.
  - `dialogView(snapshot)` returns connection and profile rows, usedBy ids, profiles per connection, the default id, and unknown-kind rows (read-only, removable).
Stage B (Manager UI): ManagerAssistantVoice, the dialog and its forms, the nav and open plumbing, and parts.
Stage C (Utility UI): UtilityReadAloud per turn, UtilityReadingBar, readAloudState, the context watcher.
Stage D: en.ts keys, then the translator role writes 7 locales; part registries; tests.

State flow: components import only types, `src/lang`, `src/ts/platform` (isTauri, isNodeServer; platform.ts:20) and UI primitives statically.
- ManagerAssistantVoice on mount: `const api = await import('.../speech/voiceUiEntry')`, a re-export barrel of voiceStore writers, voiceView, readAloud and voiceAdapters. Then `snapshot = await api.refreshVoiceSnapshot()`, then `unsubscribe = api.subscribeVoiceEvents(() => snapshot = api.getVoiceSnapshot())`. If the component is destroyed before the import resolves, it neither subscribes nor writes.
- The dialog repeats the refresh on open.
- UtilityReadAloud loads the barrel on the first click only. readAloudState holds the page's reading UI state and subscribes to manual-reader and voice events after the first load.
- UtilityScreen gets an `$effect` that runs `stopReadingIfContextChanged({ conversationId: utilityConversation.conversationId, assistantId: utilityConversation.assistantId, mode })` when any of the three changes. It is a no-op while the module is unloaded.
- Writes: selection uses `setBinding(id, { selection, profileId })`. Levels use `setBinding(id, { mode | quickChat })`. Language uses `upsertProfile(pid, { language | null })`. Rate uses `upsertProfile(pid, { settings: mergeSettings(...) })`. Connection uses upsertConnection/removeConnection; profile uses upsertProfile/removeProfile/copyProfile; default uses setDefaultProfile. New ids come from uuid v4. A refused `VoiceWriteResult` maps to writeLimit or writeFailed in a manager-alert.
- Shared-profile edits (language, rate, profile form): when `affectedAssistants(pid)` names any assistant other than the editing one, the edit is staged and a shared notice lists the names with "Change for all" and "Save as copy" (O2).
- Confirm (MC-13850 item 4): compute previewAdapterChange(from, to) before saving any of these:
  - a connection kind or base URL edit, run once per profile of the connection;
  - a profile's connection change;
  - a Voice-section selection whose route moves to network or to another destination (O4).
  When `confirm` has locality-to-network, network, destination or locale entries, or `dropped` or `voiceReset` is set, show ManagerVoiceConfirm inline (not alertConfirm, which would stack over the inert PatternDialog). Cancel writes nothing.

Keyboard, focus, RTL, narrow:
- Every control is a native button, select or input, `min-h-11` with `risu-focus-ring`.
- The dialog is PatternDialog (`role="dialog"`, `cancelSafe`, `trigger` = the "Voices on this device" button, `background` = the manager root, as BackupChooserSheet does). PatternDialog already traps Tab and returns focus (PatternDialog.svelte:59-69). Escape closes an open form first, returning focus to that row's Edit button, then the dialog. AssistantNav.back() and the Back handler close it as the duplicate dialog does.
- Repair: the silent and failure notice sits right after the turn's button in DOM order, `role="status"`, with a `<button>` (Set up voice / Fix voice / Voice settings). It calls `openManager({ tab: 'assistants', focusAssistantId, mode: 'hybrid', focusVoice: true })`. ManagerScreen sets `assistantNav.voiceFocus = true`, and ManagerAssistantVoice focuses its heading (`tabindex="-1"`) once and clears the flag.
- RTL: logical utilities only (ms/me/ps/pe, text-start, start/end), flex with gap. No left/right.
- Narrow: UtilityReadingBar sits outside the scrolling turn list in the region next to the composer (the coder traces the exact container; INHERITED layout is not verified). It is `flex-wrap`, with Stop as the first focusable child so it never wraps off-screen. Labels use `[overflow-wrap:anywhere] min-w-0`.
- One polite status region in the bar announces only phase changes (Getting ready, Reading aloud, Stopped); there are no per-sentence announcements.

## Expected files
Add:
- speech/voiceAdapters.ts, speech/readAloudText.ts, speech/manualReader.ts, speech/readAloud.ts, speech/voiceView.ts, speech/voiceUiEntry.ts (barrel)
- src/lib/Manager/{ManagerAssistantVoice, ManagerVoicesDialog, ManagerVoiceConnectionForm, ManagerVoiceProfileForm, ManagerVoiceConfirm}.svelte
- src/lib/Utility/{UtilityReadAloud, UtilityReadingBar}.svelte, src/lib/Utility/readAloudState.svelte.ts
- tests listed below.
Change:
- ManagerAssistantDetail.svelte (one import and one element after ManagerAssistantStatusImages)
- ManagerScreen.svelte (dialog host branch `kind === 'voices'`; focusVoice)
- src/ts/manager/assistantNav.svelte.ts (`AssistantDialog | { kind: 'voices', from: string }`, `voiceFocus = $state(false)`)
- src/ts/manager/managerOpen.ts (`focusVoice?: boolean`)
- UtilityScreen.svelte (per-turn child, bar, context effect)
- themePack/areaParts.ts, themePack/registries/manager.ts
- src/lang/en.ts plus the 7 locales (translator)
- speech/tests/speechNodeLoad.test.ts (extend)
Untouched: ttsPlayback.ts, playback.ts, adapters/*, tts.ts, voiceStore/voiceDoc/voiceResolve/voiceEvents/voiceTypes, utilityConversation.svelte.ts, QuickChatCompact.svelte.

### en.ts keys (new object `utility.voice`; English per ui-copy: plain, sentence case, no blame; translator writes 7 locales)
Section/status: sectionTitle 'Voice'; loading 'Loading voices…'; deviceOnly 'Voices stay on this device. Restoring a backup does not bring them back.'; serverOnly 'Voices are saved on the server this page uses, for every browser that opens it. Restoring a backup does not bring them back.'; statusSessionOnly "Voice changes couldn't be saved. They last until you close this page."; statusUnreadable "This version can't read the voice file here, so it is left as it is. Changes made now are not saved.".
Controls: voiceLabel 'Voice'; voiceOff 'Off'; voiceNotSet 'Not set up'; voiceDeviceDefault (name) => `Device default (${name})`; voiceDeviceDefaultUnset 'Device default (not set)'; voiceOption (label, place) => `${label} · ${place}`; placeDevice 'this device'; voiceMissing 'The chosen voice is missing. Choose another one.'; readReplies 'Read replies'; levelOff 'Off'; levelManual 'On demand'; levelKept 'Another setting (kept until you change it)'; quickChat 'Quick Chat'; quickChatHelp 'Quick Chat never reads more than this assistant allows.'; language 'Language'; languageHelp 'A language tag such as en-US. Leave empty to follow the voice.'; rate 'Speaking rate'; rateReset 'Reset'; sharedNotice (names) => `This voice is also used by ${names}.`; changeForAll 'Change for all'; saveAsCopy 'Save as copy'; testTitle 'Test voice'; testSample 'Hello. This is how I sound.'; testPlay 'Play'; testStop 'Stop'; testNeedsVoice 'Choose a voice to test it.'; manageVoices 'Voices on this device'.
Dialog: dialogTitle 'Voices on this device'; defaultVoice 'Device default voice'; defaultNone 'None'; connectionsTitle 'Connections'; addConnection 'Add connection'; kindLabel 'Kind'; kindDevice 'Device speech'; kindServer 'Speech server (no key)'; kindUnknown "A kind this version doesn't support"; name 'Name'; serverAddress 'Server address'; serverAddressHelp 'For example http://192.168.1.20:8880/v1. Speech is requested from /audio/speech there.'; model 'Model'; format 'Audio format'; allowPrivate 'Allow this server on my local network'; allowPrivateHelp 'Turn on only for a server you run at home or at work. A server on this device works without it.'; allowPrivateLiteral 'In a browser, only number addresses are checked.'; profilesTitle 'Voices'; addProfile 'Add voice'; profileConnection 'Connection'; profileVoice 'Voice'; profileVoiceDefault "The device's default voice"; profileVoiceManual 'Voice name the server expects'; makeDefault 'Make device default'; usedBy (names) => `Used by ${names}`; usedByNone 'Not used by any assistant'; usedByRemoved 'a removed assistant'; connectionUsedBy (names) => `Voices using it: ${names}`; removeConnectionConfirm (names) => `Remove this connection? These voices stop working: ${names}.`; removeProfileConfirm (names) => `Remove this voice? These assistants go quiet: ${names}.`; save 'Save'; cancel 'Cancel'; edit 'Edit'; remove 'Remove'; close 'Close'; writeLimit 'This device has reached its limit here. Remove one first.'; writeFailed "That change couldn't be made. Check the fields and try again."; invalidAddress 'Enter a full server address starting with http:// or https://.'; needsKey "This connection needs a key, which this version can't use yet."; unknownKind "This voice uses a kind this version doesn't support.".
Confirm: confirmTitle 'Check this change'; confirmNetwork (origin) => `Reply text will be sent to ${origin}.`; confirmDestination (from, to) => `Speech moves from ${from} to ${to}.`; confirmOffDevice 'Speech will no longer stay on this device.'; confirmDropped (options) => `These settings don't work with the new voice and will be dropped: ${options}.`; confirmLocale (from, to) => `Language changes from ${from} to ${to}.`; confirmVoiceReset 'You will need to choose the voice again.'; confirmContinue 'Continue'; optionRate 'speaking rate'; optionLocale 'language'; optionPitch 'pitch'; optionStyle 'style'.
UtilityScreen: readAloud 'Read aloud'; stopReading 'Stop reading'; stopAllSpeech 'Stop all speech'; reading 'Reading aloud'; preparing 'Getting the voice ready…'; stopped 'Stopped reading'; readCut 'Read the first part only. The rest is too long for this voice.'; readSkipped 'Code blocks and links were skipped.'; nothingToRead 'Nothing to read aloud. This reply is only code or links.'; silentSetUp 'No voice is set up for this assistant.'; silentRepair "This assistant's voice is missing or broken."; silentOff 'Voice is off for this assistant.'; silentReadingOff 'Read aloud is off for this assistant.'; silentAssistant "This conversation's assistant isn't available to read aloud."; setUpVoice 'Set up voice'; fixVoice 'Fix voice'; voiceSettings 'Voice settings'; tryAgain 'Try again'; failDevice "Device voice isn't available here. You can keep reading or choose another voice."; failVoiceMissing "The chosen device voice isn't on this device. Choose another in Voice settings."; failServer "Voice server didn't answer. You can keep reading or try again."; failPrivate 'This server is on your local network. Allow it in Voices on this device.'; failUnplayable "The voice server sent audio this app can't play. You can keep reading or try again."; failGeneric 'Voice unavailable. You can keep reading or try again.'.
Function-valued keys follow the existing `duplicateTitle: (name) =>` form (en.ts:6721).

### Theme parts
Manager closure (census decides; expected): new `manager-voice` (section root, reach), `manager-voice-status` (status and device-local text, safe), `manager-voice-test` (reach), `manager-voice-shared` (shared notice with buttons, reach), `manager-voice-confirm` (reach), `manager-voices-dialog` (dialog body root, reach), `manager-voices-list` (reach), `manager-voices-row` (reach), `manager-voices-used-by` (safe), `manager-voices-form` (reach). Reused without list edits: manager-section, manager-field, manager-field-label, manager-alert, manager-badge, manager-switch, -track, -thumb (allowPrivate switch). PatternDialog adds only names already in FOREIGN. Add the new names to MANAGER_PART_NAMES (areaParts.ts:148) and the reach ones to MANAGER_REACH (registries/manager.ts:14). Use literal data-part only (managerParts.test.ts:94-99).
UtilityScreen: no utility part registry exists (REOPENED), so the new Utility components carry `data-testid` only and no `data-part`. A manager-* name there would fail managerParts.test.ts:101-104.

## Invariants and compatibility
- I1 No persisted format change. The voice file stays v1 and device-local, and nothing reaches the DB, `.bin` or `.rtb` (MC-13840, MC-175/223/774 untouched). The values written are O1's ids and settings names, all free strings/JSON within existing bounds (voiceDoc.ts:218-269). None contains a secret fragment (voiceDoc.ts:25).
- I2 Writers keep unknown members: settings are merged, never rebuilt. An unknown adapter entry is shown read-only and kept unless the user removes it.
- I3 No key leaves this ticket: `key: null` always, and a connection with a credentialRef is refused.
- I4 allowPrivate is read from the connection being built only.
- I5 One manual reading per page, and owner Stop never stops another owner's reading (except the documented clip fallback).
- I6 No speech starts without a click on Read aloud or Play. No effect, mount, history load, visibility, focus or permission event calls readAloudTurn or previewVoice.
- I7 A reading never moves to another conversation, assistant or mode. The route is captured at click, and a context change aborts a pending reading or drops it after the refresh.
- I8 Preview creates no chat, conversation, memory item, run or turn.
- I9 Node-safe module load for every new speech module. UtilityScreen stays out of the eager graph (utilityEagerGraph.test.ts:8-15). utilityConversation.svelte.ts is untouched (utilityConversationNodeLoad.test.ts).
- I10 MC-350: unreadable-kept and session-only are shown and never "repaired". Writes in those states stay in the engine's memory semantics.

## Acceptance scenarios
- S1 Preview plays typed text through the selected voice and creates no chat, memory item or run. Stop stops it.
- S2 Read aloud shows only on hybrid, done, non-empty assistant turns. A click starts reading. Mount, history load and audio-permission return never start one.
- S3 A pending reading is aborted or dropped when the conversation, its assistant or the mode changes. Changing the default assistant or the selected roleplay character does not redirect it.
- S4 Owner Stop stops only its own reading and is a no-op for a superseded one. A new Read aloud supersedes the old one. Stopping a playing clip falls back to global stop.
- S5 Global Stop stops everything (stopTTS).
- S6 A missing server, failure and silent route show copy that names the next step, and a keyboard-reachable repair button opens the assistant's Voice section with focus.
- S7 Native speech unavailable shows "Device voice isn't available here" without calling start.
- S8 The projection drops code and URLs, cuts at a sentence boundary within the limit, and the UI says it stopped early.
- S9 An adapter or destination change asks for confirmation, and Cancel writes nothing.
- S10 allowPrivate applies per connection, and the copy explains it.
- S11 The status copy shows session-only and unreadable-kept honestly, with the device-local or server copy.
- S12 The Voice section shows rate only when 'rate' is supported. Stored levels not offered are kept.
- S13 The dialog lists users per profile, and profile edit offers Save as copy. Remove shows who goes quiet.
- S14 Dialog keyboard: Tab is trapped, Escape closes form then dialog, and focus returns. RTL and narrow labels render with logical classes.
- S15 Node load, part registries and localeParity pass.

## Required tests
UI tests mock only existing modules (speech adapters via `globalThis.speechSynthesis` fakes or `vi.mock` of the existing `speech/transport` selectTransport, the existing `src/ts/storage/store/appStore` byte store, `src/ts/process/tts` stopTTS, `AudioContext` stub). On 362f453f2 they therefore fail at an assertion (control absent), not at import. Unit tests of new modules fail pre-fix only by a missing module, which proves nothing. They are class "guard (new module)" and the mutants are their evidence. Voice-file fixtures are produced by the real writers (upsertConnection/upsertProfile/setBinding/setDefaultProfile against the mocked byte store, as voiceStoreWriters.test.ts does; MC-329). An unreadable file is raw invalid bytes placed in the byte store. All reproducers are DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-U1 | S1 Voice section Test: Play calls the native fake `speak` once with the typed text; `sendUtility`, `newUtilityConversation`, memory writers and the run starter are never called (spied) and their modules are not loaded by the preview path | regression reproducer (feature absence) | 362f453f2: no `manager-voice-test` control → getByTestId throws in assertion | writers-produced file: device connection + profile + binding(profile); speechSynthesis fake |
| T-U2 | S2 hybrid UtilityScreen with history-loaded done turns: Read aloud button present only on done non-empty assistant turns; on mount, after history load and after dispatching `visibilitychange`/`focus`/AudioContext `statechange`, speak/transport called 0 times and byte store `read` for the voice key 0 times; one click → 1 call | regression reproducer (feature absence, the click half) / guard (the never-autoplay half passes pre-fix, say so) | base: no `utility-read-aloud` button | utilityConversation seeded as existing UtilityScreen.hybrid tests do |
| T-U3 | S2 failure then permission return: first click → clip play fails (AudioContext stub throws); later window focus/visibility/`statechange` → transport called still once | guard on base (passes vacuously), reproducer for M19 | base passes vacuously (no button) | clip via mocked selectTransport returning synthetic `audio/mpeg` Response |
| T-U4 | S3 deferred transport; click; then set `utilityConversation.assistantId` (or conversationId, or mode) → the reading's signal aborts, AudioContext never created, the second assistant's voice never built | regression reproducer (feature absence) | base: no button | two assistants with different profiles (writers) |
| T-U5 | S3 deferred refresh (byte store read held); change conversation before it resolves → result 'dropped', no adapter built; separately change `DBState.db.defaultUtilityAssistantId` and selected character during a pending start → playback proceeds with the captured profile, once | regression reproducer (feature absence) | base: no button | as T-U4 |
| T-U6 | S6 no binding → click → notice "No voice is set up" + `Set up voice` button reachable by Tab right after the turn button; Enter → `openManager` called with `{ focusAssistantId, focusVoice: true }`; Manager mount focuses Voice heading | regression reproducer (feature absence) | base: no button | assistant without binding |
| T-U7 | S6 server failure copy: transport rejects (network) → "Voice server didn't answer..." + Try again; 'blocked-private' → failPrivate copy | regression reproducer (feature absence) | base: no button | keyless server connection, allowPrivate false |
| T-U8 | S7 no speechSynthesis global → click → failDevice copy, `start` never reached (spy on fake Utterance ctor 0) ; Voice section Test shows same | regression reproducer (feature absence) | base: control absent | device connection |
| T-U9 | S4/S5 bar: while reading, `utility-reading-bar` Stop visible at 320px container; Stop all speech → mocked stopTTS called once | regression reproducer (feature absence) | base: no bar | native fake that never ends |
| T-U10 | S8 reply with fence+URL and 5000 code points via a server connection: transport body `input` has no fence/URL, ≤4096 code points, ends at sentence end; cut notice shown | regression reproducer (feature absence) | base: no button | synthetic reply text |
| T-M1 | S9 dialog: edit server base URL to another origin → confirm panel lists destination; Cancel → byte store `write` not called; Continue → upsertConnection written | regression reproducer (feature absence) | base: no dialog | writers-produced server connection |
| T-M2 | S10 two server connections, allowPrivate true on A only: built adapter for B (private literal URL) returns blocked-private; A proceeds (mocked transport) ; switch toggles only A's settings in the written file | regression reproducer (feature absence) | base: no dialog | writers-produced |
| T-M3 | S11 status copy: byte store write throws → statusSessionOnly text; invalid bytes in file → statusUnreadable text; `isNodeServer` true → serverOnly text | regression reproducer (feature absence) | base: no section | raw bytes / throwing store |
| T-M4 | S12 rate shown for device voice, absent for server voice; stored `mode: 'after-reply'` shows levelKept selected and no write on render | regression reproducer (feature absence) | base: no section | writers-produced; after-reply via setBinding |
| T-M5 | S13 profile used by 2 assistants: usedBy lists both labels; edit language → shared notice; Save as copy → file has a new profile, source unchanged | regression reproducer (feature absence) | base: no dialog | writers-produced |
| T-M6 | S14 dialog: focus in dialog on open, Tab cycles inside, Escape with form open closes form and focuses row Edit; Escape again closes and focuses trigger | regression reproducer (feature absence) | base: no dialog | jsdom-free (happy-dom fine, no sanitizer) |
| T-R1 | S4 manualReader: owner stop of current native reading aborts its signal; returns true | guard (new module) | missing module | fake adapter |
| T-R2 | S4 owner stop of a superseded reading returns false and does not abort the new reading's signal nor call stopAll | guard (new module) | missing module | two fake adapters |
| T-R3 | S4 supersede: second start aborts first controller before second `adapter.start` runs (call order) | guard (new module) | missing module | spies |
| T-R4 | S4 owner stop of a clip in 'playing' calls stopAll once; in 'preparing' does not | guard (new module) | missing module | fake playClip |
| T-R5 | S3 start resolves after supersede/abort → playClip/handle.play never called; native handle.stop called | guard (new module) | missing module | deferred adapter |
| T-R6 | S5 stopAllSpeech calls stopAll and ends current 'stopped' | guard (new module) | missing module | spies |
| T-R7 | S3 stopReadingIfContextChanged: same context no-op; different assistantId/conversationId/mode aborts | guard (new module) | missing module | — |
| T-R8 | readingShouldStop for each event type | guard (new module) | missing module | — |
| T-P1..P6 | S8 projection: P1 fences (backtick, tilde, longer close, unclosed, indented ≤3, 4-space not a fence); P2 URLs (bare, www, autolink, markdown label kept, trailing period kept); P3 sentence cut incl. CJK `。` and closing quotes; P4 no boundary → whitespace → hard cut, `cut` true; P5 astral/emoji counting in codePoints and utf8Bytes never splits a pair; P6 all-code input → '' | guard (new module) | missing module | literals |
| T-A1 | voiceAdapters: device builds native with voiceId; options include rate/locale only with features | guard (new module) | missing module | NativeSpeechSeams host fake |
| T-A2 | connection with credentialRef → `needs-key`; unknown adapter id → `unknown-adapter`; built server adapter's transport sees no Authorization header | guard (new module) | missing module | ClipAdapterSeams transport fake |
| T-A3 | allowPrivate taken from the connection argument only; mergeSettings keeps unknown members | guard (new module) | missing module | — |
| T-V1/V2 | voiceView: silentCopy/failureCopy total over every VoiceSilentReason and SpeechFailureKind; storeNotice per status/nodeHosted | guard (new module) | missing module | — |
| T-N1 | S15 speechNodeLoad extended: import the six new modules in `node`; mocks add `src/ts/process/tts`, `src/ts/stores.svelte`, `src/lang`, utilityConversation; assert none loaded; readAloudText/manualReader run | guard (passes after; pre-fix import fails, proves nothing) | — | — |
| T-N2 | managerParts.test.ts unchanged, run: lists equal census | compatibility guard (passes before and after once lists updated) | — | — |
| T-N3 | localeParity.test.ts, hybridCopy.test.ts run | compatibility guard | — | — |
| T-N4 | existing UtilityScreen.*, ManagerAssistants*, ManagerScreen.themeSurface, utilityEagerGraph, runDormancy, utilityConversationNodeLoad, voice*/speech* suites | compatibility guard (pass before and after) | — | — |

Run: the targeted vitest files above, then `pnpm check`. A reproducer counts only after its 362f453f2 red run is recorded (stash-free: run the new test file against a scratch checkout of the base).

## Mutants to kill
| id | mutant (breaks one rule) | must fail |
|---|---|---|
| M1 | projection keeps fenced blocks | T-P1, T-U10 |
| M2 | projection keeps bare URLs | T-P2, T-U10 |
| M3 | cut at the raw limit instead of a sentence boundary | T-P3, T-U10 |
| M4 | `cut` always false (no notice) | T-P4, T-U10 |
| M5 | count UTF-16 units instead of code points | T-P5 |
| M6 | owner stop ignores ownership (aborts current) | T-R2 |
| M7 | no supersede abort before the new start | T-R3 |
| M8 | no stopAll fallback for a playing clip | T-R4 |
| M9 | stale start result still plays | T-R5 |
| M10 | stopAllSpeech skips `stopAll` | T-R6, T-U9 |
| M11 | context watcher removed / compares only conversationId | T-R7, T-U4 |
| M12 | readAloudTurn drops the post-refresh context check | T-U5 |
| M13 | server adapter passes a key thunk or ignores credentialRef | T-A2 |
| M14 | allowPrivate OR-ed across connections / read from first connection | T-A3, T-M2 |
| M15 | confirm skipped on destination change | T-M1 |
| M16 | unreadable-kept rendered with the persisted copy | T-M3 |
| M17 | preview routes through sendUtility | T-U1 |
| M18 | `$effect` on mount auto-reads the last done turn | T-U2 |
| M19 | retry on focus/visibility after a failure | T-U3 |
| M20 | rate shown without the 'rate' feature | T-M4 |
| M21 | manualReader statically imports tts.ts | T-N1 |
| M22 | repair action rendered as a non-focusable span | T-U6 |
| M23 | mergeSettings rebuilds settings (drops unknown member) | T-A3 |

## Risks and trade-offs
- R1 Clip owner Stop while playing silences all speech, character TTS included (global fallback). The clip end is approximated by in-flight 'tts' (another TTS keeps the bar up). Both are bounded and documented for #2371.
- R2 Autoplay: AudioContext is created after awaited I/O. Android WebView `mediaPlaybackRequiresUserGesture` may block it, which is the same exposure as character TTS (ttsPlayback.ts:72-82). A Note 9 probe is a device leftover. There is no auto-retry by design.
- R3 Web Speech availability in Tauri Android is unverified (2368 leftover 1). The UI degrades to failDevice copy.
- R4 Shared-profile edits change other assistants' voices; the notice plus Save as copy mitigate it (O2).
- R5 A settings merge is read-modify-write from the snapshot, so a concurrent edit from another page between refresh and write can be overwritten for `settings` only. This is accepted for a device dialog.
- R6 PatternDialog phone layout with long lists: scroll inside the dialog body. The coder checks pattern-dialog.css max-height.
- R7 About 90 new keys, so translator load. Copy is kept short to limit RTL and narrow overflow.
- R8 Native speech has no maxInput, so long replies are not cut for it (MC-13911 cuts at "the voice's input limit"). The engine's watchdog grows with text length (nativeSpeech.ts:239).

## Premises
- REOPENED: playSpeechClip stops observing the caller signal after start (playback.ts:14-40). Native handle stop on caller abort (nativeSpeech.ts:165, 199-213). Era capture in start (openaiClip.ts:116, nativeSpeech.ts:136).
- REOPENED: stopTTS (tts.ts:641-649); tts.ts statically imports database/globalApi (tts.ts:1-23).
- REOPENED: VoiceAdapterId is opaque and its registry is "a later ticket" (voiceTypes.ts:14-15) → O1. Writer field lists and wholesale settings (voiceStore.ts:279-292). Secret fragments (voiceDoc.ts:25). Bounds (voiceDoc.ts:218-269). copyProfile does not rebind (voiceStore.ts:442-474). setBinding defaults manual/manual/conversation (voiceStore.ts:426-436).
- REOPENED: resolveVoice manual/hybrid semantics and REPAIR_OF (voiceResolve.ts:36-46, 146-175). resolveProfile (:62).
- REOPENED: openaiClip limits, caps and `key: null` (openaiClip.ts:28-52, 103-112). Native caps: features rate/pitch/locale, no maxInput (nativeSpeech.ts:97-104).
- REOPENED: previewAdapterChange fields (capabilityPreview.ts:9-94).
- REOPENED: inFlightWork has no imports (subscribeInFlight :198, inFlightKinds :134). ttsPlayback clip registry (ttsPlayback.ts:17-99).
- REOPENED: manager census rules, foreign list incl. pattern-* (managerParts.test.ts:59-104). Lists (areaParts.ts:148-166; registries/manager.ts:14-25). No Utility part registry and no data-part in UtilityScreen (areaParts.ts exports; grep).
- REOPENED: PatternDialog props/trap (PatternDialog.svelte:8-69). Duplicate dialog host (ManagerScreen.svelte:185-188). AssistantNav (assistantNav.svelte.ts:5-6, 33, 80-83). ManagerRequest (managerOpen.ts:14-24, 36). ManagerScreen focusAssistantId (:51-53).
- REOPENED: conversationId is always a string (utilityConversation.svelte.ts:203, 257, 1103). isNodeServer (platform.ts:20). Eager-graph and dormancy guards (utilityEagerGraph.test.ts:8-15; runDormancy.test.ts:16). utilityConversationNodeLoad.test.ts exists.
- INHERITED FROM SIZING: UtilityScreen turn markup and turnMeta id may be '' (Q3; key falls back to `#index`). ManagerAssistantDetail layout (Q4). stopTTS callers (Q1). Locale file list (Q9). hvplayer has no changes and hvsegment is unmerged (Q8; re-check `git diff --stat origin/main...claude/hvplayer` before coding).

## Open items
- O1 (persisted values; approval matrix "always ask"; BLOCKS Stage A voiceAdapters). Adapter ids and settings member names this ticket writes into `consent/voice-profiles.json`. Recommended: `'device-speech'` and `'openai-speech'`. connection.settings `{ baseUrl, model, format, allowPrivate }`; profile.voice = native voiceURI/name or server voice name; profile.language; profile.settings.rate. No version bump: the format is open (voiceTypes.ts:5-9).
- O2 Save as copy: recommended behaviour is that the copy replaces the source for the assistant the edit came from (when it uses the source directly). Other assistants keep the original, and the copy is never made device default. Alternative: the copy rebinds nobody.
- O3 Language for voices without 'locale' support (speech server): recommended hide it, matching MC-13912's rejected "show disabled". Alternative: always show it as stored data.
- O4 Selecting a network voice in the Voice section (from Off, unset or device) asks for the same confirm as an adapter change. That is the recommended reading of MC-13850 item 4; the alternative is to confirm only inside the dialog.
- For the Orchestrator: the coder must trace UtilityScreen's scroll container for the reading bar's placement. Translator dispatch for 7 locales after en.ts is final. Device leftovers R2/R3 need a Note 9 row.
- Artifacts: this file only. No scratch files.

## Orchestrator addendum (maintainer answers, 2026-12-20)
O1 approved as recommended (MC-13914). O2 recommended: this assistant switches (MC-13915.1). O3 hide (MC-13915.2). O4 confirm on pick (MC-13915.3). No open product items remain.
