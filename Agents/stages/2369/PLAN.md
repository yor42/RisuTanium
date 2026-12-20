STATUS: PLAN READY (Gate 1 r2 EDITORIAL, 2026-12-20)
Base text: "as r0" below refers to `PLAN-r0.md` in this folder.

## Summary
- #2369 HV-TTS-03 (Tier 2 UI) on worktree hvvoiceui @ 362f453f2. Revision r1 after Gate 1 round 1 [REJECT] (g1r1.md, F1-F6, E1-E7). It wires the merged #2367/#2368 engines into four surfaces: a Voice section per assistant (Manager), a "Voices on this device" dialog, a typed Test voice box, and Read aloud on finished Hybrid replies in UtilityScreen, with owner Stop and global Stop.
- Five new Node-safe speech modules (adapter builder, interim text projection, manual reader with a reader-local clip player, read-aloud orchestration, pure view model) and seven Svelte files. No edit to any engine file, tts.ts, ttsPlayback.ts, playback.ts, nativeSpeech.ts, openaiClip.ts or utilityConversation.svelte.ts.
- Keyless only (MC-13910): `key: null`, no credentialRef writes. A stored connection that carries a credentialRef is refused, never used anonymously. Kind ids and member names follow MC-13914.
- r1 changes:
  - The confirm now covers every route switch: device default (F1) and pick (F2), with a defined no-route snapshot.
  - The allowPrivate tests go through the real transport selection (F3).
  - Owner Stop and supersede release only the reader's own clip (F4, Orchestrator arbitration: the reviewer's "Simpler path").
  - The dialog background is ManagerScreen's `sheetBackground` (F5).
  - Save as copy rebinds the editing assistant, whether it used the profile directly or through the device default (F6).
- One open product question (O1, non-blocking for implementation): owner Stop of a Web Speech reading cancels the browser's single speech queue. This is merged engine behaviour, and no alternative exists within the constraints.

## Requirements and scope
Source: issue #2369 acceptance (4 checkboxes), MC-13910..13915, MC-13840/41, MC-13850 items 1-4, MC-13854, brief items 1-13.

In scope:
1. Voice section in ManagerAssistantDetail via the child `ManagerAssistantVoice.svelte`.
   - Controls (MC-13912 only): voice selection (Off / Device default / profile), Read replies (Off / On demand), Quick Chat (Off / On demand), language (hidden for a voice without 'locale', MC-13915.2), speaking rate (only when caps.features has 'rate'), and Test voice (typed text, Play/Stop).
   - A button that opens the dialog.
   - Store status and device-local copy.
2. "Voices on this device" dialog (MC-13913).
   - Add, edit and remove connections: Device speech, and a keyless speech server with a per-connection allowPrivate.
   - Add, edit and remove profiles, and set the device default profile.
   - List the assistants that use each item (affectedAssistants).
   - Shared-profile edits offer Save as copy under the MC-13915.1 rule (see Approach).
3. Read aloud on UtilityScreen assistant turns.
   - Shown only in hybrid mode, for `state === 'done'` and `content.trim() !== ''`. It starts on a deliberate click only.
   - Owner Stop, global Stop, the repair path, failure copy and the cut notice.
4. The interim projection (MC-13911) behind a seam, and an owner-scoped manual reader seam (brief item 7). #2370 and #2371 replace both.

Out of scope:
- Quick Chat compact surface; list-row voice indicator.
- After reply, As sentences, volume, style, dictionary and content controls (MC-13912).
- Keys and the credential vault; the Android TTS bridge.
- Any edit on claude/hvsegment or claude/hvplayer.

## Approach and stages
Stage A: engine-side seams, Node-safe, under `src/ts/process/utility/speech/`.

`voiceAdapters.ts`: the adapter registry for this ticket.
- `DEVICE_SPEECH_ADAPTER = 'device-speech'`, `SPEECH_SERVER_ADAPTER = 'openai-speech'` (MC-13914).
- `interface SpeechServerSettings { baseUrl: string, model: string, format: ClipFormat, allowPrivate: boolean }`
- `readServerSettings(settings: VoiceJson | undefined): SpeechServerSettings | null`. Strict: each member must be typed, otherwise null.
- `mergeSettings(previous: VoiceJson | undefined, patch: Record<string, VoiceJson | null>): VoiceJson | null`. It keeps unknown members, because the writer replaces `settings` wholesale (voiceStore.ts:279-292).
- `profileRate(profile): number | null` reads `profile.settings.rate`, a finite number in [0.5, 2].
- `type BuiltVoice = { ok: true, adapter, caps, snapshot: AdapterSnapshot } | { ok: false, reason: 'unknown-adapter' | 'needs-key' | 'settings' | 'endpoint', failure?: SpeechFailure }`
- `buildVoiceAdapter(profile, connection, env: { inApp: boolean }, seams?: { native?: NativeSpeechSeams, clip?: ClipAdapterSeams }): BuiltVoice`
  - Device: `createNativeSpeechAdapter({ voiceId: profile.voice ?? null })`.
  - Server:
    - A `credentialRef` is refused (`needs-key`).
    - An empty `profile.voice` gives `settings` (openaiClip.ts:85-87).
    - Otherwise `createOpenAIClipAdapter({ ...settings, voice: profile.voice, key: null, allowPrivate: settings.allowPrivate })`, so allowPrivate comes only from the connection argument.
  - The snapshot: `destination` is `new URL(baseUrl).origin` for the server and null for the device. `voiceId` is `profile.voice ?? null`. `options` are the profile's rate and language. `privateEnforcement` is `'none'` for the device, otherwise `inApp ? 'native' : 'literal-only'`.
  - Request options: `rate` only when the features include 'rate'; `locale` = profile.language only when they include 'locale'.
- `NO_ROUTE: AdapterSnapshot = { capabilities: { output: 'native', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'unavailable' }, destination: null, voiceId: null, options: {}, privateEnforcement: 'none' }` (F2).
  - It is the "from" of every switch that starts with no working route: Off, no binding, default-unset, selection-missing, a broken or unknown-kind profile, or a cleared default.
  - With NO_ROUTE as "from", a network target gives `confirm.locality`, `confirm.network` and `confirm.destination` (capabilityPreview.ts:71-81). A device-speech target gives none of them.
- `routeSnapshot(snapshot, profileId | null, env): AdapterSnapshot`. It builds the profile's snapshot, or NO_ROUTE when the id is null or the build fails. It never starts anything.
- `needsConfirm(preview, kind: 'route' | 'adapter'): boolean`.
  - `'route'` covers switching an assistant or the device default to another profile. It is true when `confirm.network` is set, or `confirm.destination` is set with `to !== null`. Dropped options, voiceReset and locale are not shown, because the target profile keeps its own options.
  - `'adapter'` covers one profile changing its connection, or a connection changing kind or base URL. It is true for those same entries, plus `confirm.locale`, a non-empty `dropped`, or `voiceReset`.
  - Moving to device speech (destination null) never needs a route confirm.

`readAloudText.ts` (MC-13911 seam; #2370 replaces it). Unchanged from r0:
- `projectReadAloudText(content, limit?) → { text, cut, skipped }`.
- Rules in order:
  1. CRLF/CR to LF.
  2. Fenced code (3+ backticks or tildes, at most 3 leading spaces, closed by a run of at least the same length, unclosed runs to the end) becomes a paragraph break. Inline code stays.
  3. URLs: a Markdown link keeps its label. Autolinks, bare `http(s)://`, `ftp://` and `www.` are removed up to whitespace or `<>()"`. Trailing `.,;:!?` and an unmatched `)` stay.
  4. Whitespace collapse and trim.
  5. `skipped` is true when rule 2 or 3 removed anything.
  6. Limit: the longest prefix within the limit that ends at a sentence boundary (`.!?…。！？` plus closing `"'”’)]」』`, then whitespace or end, or a blank-line break). Else the last whitespace. Else a hard cut on a code-point boundary. Then `cut: true`.
  7. Measure: codePoints by iterator; utf8Bytes per code point; providerTokens counted as code points.
  8. An empty result gives `''`.

`manualReader.ts` (brief item 7; #2371 replaces it). r1 redesign per F4:
- `type ReadingEnd = { kind: 'done' } | { kind: 'stopped' } | { kind: 'superseded' } | { kind: 'failed', failure: SpeechFailure }`
- `interface ReadingContext { conversationId: string | null, assistantId: string | null, mode: 'utility' | 'hybrid' | 'preview' }`. The literal union is local, matching `UtilityMode` (utilityConversation.svelte.ts:173) plus 'preview', so the watcher passes `getUtilityMode()` unmapped (E1).
- `interface ManualReaderDeps { stopAll: () => void }`. stopAll is used only by `stopAllSpeech`. There is no playClip, ttsBusy or subscribeBusy.
- `ManualReading`, `startManualReading`, `currentManualReading`, `subscribeManualReading`, `stopManualReading(reading): boolean`, `stopAllSpeech(stopAll)`, `stopReadingIfContextChanged(now)` and `resetManualReaderForTests()` keep their r0 signatures.
- Reader-local clip player `playOwnedClip(clip: SpeechClipOutput, signal: AbortSignal)`, not exported beyond tests. It follows playback.ts:14-40 step for step, but keeps the handle and the link:
  1. `linked = linkedAbort(clip.era, signal)`. An abort on `linked` calls `releaseClip(handle)`. The link is disposed only when the clip ends, not after start, which is the difference from playback.ts:37-39.
  2. `AudioContext` missing or throwing gives a failed 'unavailable'.
  3. `handle = beginClip(context)`. The handle is typed `ReturnType<typeof beginClip>`, because `Clip` is not exported (ttsPlayback.ts:3-8, 25-29). The player listens for `context` 'statechange' before decoding.
  4. `decodeAudioData(clip.bytes.slice(0))`.
     - If it throws: `releaseClip(handle)`, then aborted or stopped when `linked` aborted, otherwise 'malformed'.
     - If `!startClip(handle, decoded, linked.signal)`: aborted or stopped.
  5. On success it returns `{ ok: true, ended: Promise<void>, release: () => void }`, where `release = () => releaseClip(handle)` (idempotent: ttsPlayback.ts:31-32).
     - `ended` resolves at the first of two events. One is `context.state === 'closed'`: `startClip` sets `onended → releaseClip`, which closes the context (ttsPlayback.ts:36, 64). The other is an end watchdog at `decoded.duration * 1000 + 10_000` ms, which calls `release()` itself.
     - On end, the link is disposed.
- Behaviour:
  - Start supersedes the current reading. It aborts that reading's controller and calls that reading's `release()` when it holds a clip. The old reading ends `superseded`. No `stopAll`, no `cancelTTSPlayback` and no `speechSynthesis.cancel` are called for a clip. Only then does it call `adapter.start(request, ctrl.signal)`, so the new era is captured after the release (openaiClip.ts:116, nativeSpeech.ts:136).
  - When start resolves while this reading is no longer current, or its signal is aborted, it never plays. A native handle is `stop()`ped.
  - Clip: `playOwnedClip(output, signal)`. ok gives phase 'playing'. When `ended` resolves:
    - if the reading has already ended, nothing happens;
    - else if `output.era.aborted` (a global Stop from anywhere, through `cancelTTSPlayback`, ttsPlayback.ts:85-99), it ends `stopped`;
    - otherwise it ends `done`.

    Another holder of the in-flight 'tts' token does not keep it open.
  - Native: phase 'playing', then `await handle.play()`, then done, failed or stopped. Unchanged; see O1 for the engine's `speechSynthesis.cancel`.
  - Stream: failed 'unavailable'.
  - Owner Stop is a no-op unless `reading === current`. Then it aborts the controller, calls `release()` for a clip, and ends `stopped`. It never calls `stopAll`.
  - `stopAllSpeech(stopAll)` calls `stopAll()` (= stopTTS, tts.ts:641-649, injected), aborts the current controller and ends the reading `stopped`.
  - Imports: types, `../../abortRace` (no imports), `../../ttsPlayback` (imports only inFlightWork). It never imports tts.ts or playback.ts.

`readAloud.ts` (orchestration, no UI). Unchanged from r0 except the following:
- `ReadAloudResult` as r0.
- `ReadAloudEnv` as r0.
- `readAloudTurn` sequence:
  1. refresh;
  2. context check, else 'dropped';
  3. resolveVoice (manual, hybrid), else 'silent';
  4. build, else 'unusable';
  5. `caps.availability === 'unavailable'` gives 'unavailable' with no start;
  6. project with `caps.maxInput`; '' gives 'empty';
  7. re-check the context, else 'dropped';
  8. startManualReading.
- `previewVoice(...)` as r0. It ignores the Read replies level and imports nothing from utilityConversation, memory, runs or chat.
- `readingShouldStop(event, reading)` as r0. Note: `setDefaultProfile` emits `profile-revoked` for the old default's device-default users before writing (voiceStore.ts:396-401), so a default change stops their reading.

`voiceView.ts` (pure; returns copy key names). As r0, plus:
- `unusableCopy(reason) → { key, action: 'repair' }` (E2):
  - unknown-adapter → unknownKind
  - needs-key → needsKey
  - endpoint → invalidAddress
  - settings → silentRepair
- `storeNotice`, `silentCopy`, `failureCopy`, `sectionView` and `dialogView` as r0. `sectionView` hides language when the profile's adapter lacks 'locale' (MC-13915.2).

Stage B: Manager UI. ManagerAssistantVoice, the dialog and its forms, the nav and open plumbing, and parts.
Stage C: Utility UI. UtilityReadAloud per turn, UtilityReadingBar, readAloudState, the context watcher.
Stage D: en.ts keys, then the translator role writes 7 locales; part registries; tests.

State flow:
- Components import statically only types, `src/lang`, `src/ts/platform` and UI primitives.
- The snapshot each component or the state holds is `$state.raw`, reassigned on every voice event (`snapshot = api.getVoiceSnapshot()`). It is never deep `$state`, so the engine's working copy is not proxied and no UI path can mutate it in place.
- ManagerAssistantVoice on mount:
  - `api = await import('.../speech/voiceUiEntry')` (a barrel of the voiceStore writers, voiceView, readAloud and voiceAdapters; platform stays out of it).
  - Then `refreshVoiceSnapshot`, then `subscribeVoiceEvents`.
  - If the component is destroyed before the import resolves, it neither subscribes nor writes.
- The dialog repeats the refresh on open.
- UtilityReadAloud loads the barrel on the first click only.
- UtilityScreen `$effect`: `stopReadingIfContextChanged({ conversationId, assistantId, mode })` when any of the three changes. It is a no-op while the module is unloaded.

Writes:
- selection: `setBinding(id, { selection, profileId })`; levels: `setBinding(id, { mode | quickChat })`.
- language: `upsertProfile(pid, { language | null })`; rate: `upsertProfile(pid, { settings: mergeSettings(...) })`.
- connections: upsertConnection / removeConnection; profiles: upsertProfile / removeProfile / copyProfile; default: setDefaultProfile.
- New ids come from uuid v4. A refused `VoiceWriteResult` maps to writeLimit or writeFailed in a manager-alert.

Shared-profile edits and Save as copy (F6, MC-13915.1):
- The editing assistant is the Voice section's assistant for language and rate edits, and the dialog's opener `assistantNav.dialog.from` for a profile form edit.
- When `affectedAssistants(pid)` names any assistant other than the editing one, the edit is staged. A shared notice then lists the names with "Change for all".
- Save as copy is offered only when the editing assistant itself is in `affectedAssistants(pid)`, with `via: 'profile'` or `via: 'device-default'`.
  - Ruling text: it "moves only the assistant being edited to the copy". MC-13915 rejected "a copy that rebinds nobody".
  - So the rule is: when the editing assistant reaches the profile directly OR through the device default, it moves to the copy. When it does not use the profile at all, the notice offers only "Change for all" and Cancel, because a copy would rebind nobody.
- Save as copy writes in this order. A refusal stops at that step and shows writeFailed or writeLimit.
  1. `copyProfile(pid, { label: copyLabel(label) })` gives `copyId`.
  2. `upsertProfile(copyId, edit)`.
  3. `setBinding(editingId, { selection: 'profile', profileId: copyId })`. Only selection and profileId are patched, so mode, quickChat and content stay.
- With this order, a failure at step 2 or 3 leaves the editing assistant on its unedited, working original. A failure at step 2 leaves an unused copy in the dialog ("Not used by any assistant"), which the user can remove. No step calls `setDefaultProfile`, and other assistants keep their bindings, including device-default users.
- When the staged edit changes the profile's connection, the 'adapter' confirm runs before step 1.

Confirm (MC-13850 item 4; MC-13915.3; F1, F2):
- Before saving, compute `previewAdapterChange(from, to)` and apply `needsConfirm`:
  1. A connection kind or base URL edit: once per profile of the connection, kind 'adapter'.
  2. A profile's connection change: kind 'adapter'.
  3. A Voice-section pick (F2): `from = routeSnapshot(current resolution's profile or null)`, `to = routeSnapshot(picked profile, or the default for 'device-default')`, kind 'route'. Picking Off never confirms.
  4. A device default change in the dialog (F1): `from = routeSnapshot(old default or null)`, `to = routeSnapshot(new default or null)`, kind 'route'. This is always computed, whether or not an assistant currently uses device-default: the default governs every later device-default assistant too, so the check is not tied to the current list.
- ManagerVoiceConfirm shows inline, not alertConfirm, which would stack over the inert PatternDialog.
- Cancel writes nothing, reverts the control to the stored value (the select shows the stored selection again) and returns focus to the control that asked.
- Escape with the confirm open equals Cancel (E7):
  - Inside the dialog, PatternDialog routes Escape to `oncancel` (PatternDialog.svelte:87-96). The dialog's `oncancel` is layered: an open confirm is cancelled first, then an open form, then the dialog.
  - In the Voice section (no PatternDialog), the confirm root handles `keydown` Escape with preventDefault and stopPropagation, then cancels. The coder checks that the Manager's own Escape handling does not also fire (INHERITED; not traced).

Keyboard, focus, RTL, narrow:
- Every control is a native button, select or input, `min-h-11` with `risu-focus-ring`.
- The dialog is PatternDialog:
  - `role="dialog"`, `cancelSafe`, `trigger` = the "Voices on this device" button.
  - `background = sheetBackground` (F5): ManagerScreen's header, tabs and body roots, excluding the dialog host, exactly as MemoryDialogHost gets it (ManagerScreen.svelte:56-60, 190). ManagerScreen passes it down to the host branch.
  - PatternDialog traps Tab and returns focus (PatternDialog.svelte:59-109).
  - AssistantNav.back() and the Back handler close it as they close the duplicate dialog.
- Repair: the notice sits right after the turn's button in DOM order, `role="status"`, with a `<button>` (Set up voice / Fix voice / Voice settings). It calls `openManager({ tab: 'assistants', focusAssistantId, mode: 'hybrid', focusVoice: true })`. ManagerScreen sets `assistantNav.voiceFocus`, and ManagerAssistantVoice focuses its heading (`tabindex="-1"`) once, then clears the flag.
- RTL: logical utilities only.
- Narrow: UtilityReadingBar sits outside the scrolling turn list, `flex-wrap`, with Stop first. The coder traces the container. Labels use `[overflow-wrap:anywhere] min-w-0`.
- One polite status region announces phase changes only.

## Expected files
Add:
- speech/voiceAdapters.ts, speech/readAloudText.ts, speech/manualReader.ts, speech/readAloud.ts, speech/voiceView.ts, speech/voiceUiEntry.ts (barrel)
- src/lib/Manager/{ManagerAssistantVoice, ManagerVoicesDialog, ManagerVoiceConnectionForm, ManagerVoiceProfileForm, ManagerVoiceConfirm}.svelte
- src/lib/Utility/{UtilityReadAloud, UtilityReadingBar}.svelte, src/lib/Utility/readAloudState.svelte.ts
- the tests below.

Change:
- ManagerAssistantDetail.svelte: one import and one element.
- ManagerScreen.svelte: host branch `kind === 'voices'` with `background={sheetBackground}`; focusVoice.
- assistantNav.svelte.ts: `{ kind: 'voices', from: string }` and `voiceFocus`.
- managerOpen.ts: `focusVoice?: boolean`.
- UtilityScreen.svelte.
- themePack/areaParts.ts, themePack/registries/manager.ts.
- src/lang/en.ts plus the 7 locales (translator).
- speech/tests/speechNodeLoad.test.ts (extend).

Untouched: ttsPlayback.ts, playback.ts, adapters/*, transport.ts, tts.ts, voiceStore/voiceDoc/voiceResolve/voiceEvents/voiceTypes/capabilityPreview, utilityConversation.svelte.ts, QuickChatCompact.svelte.

### en.ts keys (new object `utility.voice`)
English follows ui-copy: plain, sentence case, no blame. The translator writes 7 locales. All keys are as r0, with these changes:
- Changed (E5): deviceOnly 'Voices stay on this device. Backups don't include them.'; serverOnly 'Voices are saved on the server this page uses, for every browser that opens it. Backups don't include them.'
- Title: `dialogTitle` and `manageVoices` keep the MC-13913 title "Voices on this device" on a Node-hosted page. The serverOnly status line explains where they are kept, which adds no variant key (E5, option 2).
- Added:
  - copyLabel (label) => `${label} (copy)`
  - voiceRequired 'Enter the voice name the server expects.' (E4)
- Full r0 key list, kept by reference:
  - Section/status: sectionTitle, loading, deviceOnly*, serverOnly*, statusSessionOnly, statusUnreadable.
  - Controls: voiceLabel, voiceOff, voiceNotSet, voiceDeviceDefault(name), voiceDeviceDefaultUnset, voiceOption(label, place), placeDevice, voiceMissing, readReplies, levelOff, levelManual, levelKept, quickChat, quickChatHelp, language, languageHelp, rate, rateReset, sharedNotice(names), changeForAll, saveAsCopy, testTitle, testSample, testPlay, testStop, testNeedsVoice, manageVoices.
  - Dialog: dialogTitle, defaultVoice, defaultNone, connectionsTitle, addConnection, kindLabel, kindDevice, kindServer, kindUnknown, name, serverAddress, serverAddressHelp, model, format, allowPrivate, allowPrivateHelp, allowPrivateLiteral, profilesTitle, addProfile, profileConnection, profileVoice, profileVoiceDefault, profileVoiceManual, makeDefault, usedBy(names), usedByNone, usedByRemoved, connectionUsedBy(names), removeConnectionConfirm(names), removeProfileConfirm(names), save, cancel, edit, remove, close, writeLimit, writeFailed, invalidAddress, needsKey, unknownKind.
  - Confirm: confirmTitle, confirmNetwork(origin), confirmDestination(from, to), confirmOffDevice, confirmDropped(options), confirmLocale(from, to), confirmVoiceReset, confirmContinue, optionRate, optionLocale, optionPitch, optionStyle.
  - UtilityScreen: readAloud, stopReading, stopAllSpeech, reading, preparing, stopped, readCut, readSkipped, nothingToRead, silentSetUp, silentRepair, silentOff, silentReadingOff, silentAssistant, setUpVoice, fixVoice, voiceSettings, tryAgain, failDevice, failVoiceMissing, failServer, failPrivate, failUnplayable, failGeneric.
- The r0 English strings for unchanged keys stand (r0 PLAN text, Gate 1 round 1 snapshot). Function-valued keys follow `duplicateTitle: (name) =>` (en.ts:6721).

### Theme parts
Unchanged from r0:
- New Manager names: manager-voice, -voice-status, -voice-test, -voice-shared, -voice-confirm, manager-voices-dialog, -voices-list, -voices-row, -voices-used-by, -voices-form. They go into MANAGER_PART_NAMES, and the reach ones into MANAGER_REACH.
- Literal data-part only.
- The Utility components carry `data-testid` only.

## Invariants and compatibility
- I1: No persisted format change.
  - The file stays v1 and device-local. Nothing reaches the DB, `.bin` or `.rtb` (MC-13840; MC-175/223/774 untouched).
  - Values follow MC-13914 within the bounds of voiceDoc.ts:218-269. No member name contains a secret fragment (voiceDoc.ts:25).
- I2: Writers keep unknown members: settings are merged. An unknown kind is shown read-only and is removable.
- I3: `key: null` always, and a credentialRef is refused.
- I4: allowPrivate is read from the connection being built only. It is verified through the real transport selection.
- I5: One manual reading per page.
  - Owner Stop and supersede end only that reading. For a clip they release only the reader's own clip: no stopAll, no cancelTTSPlayback, no speechSynthesis.cancel.
  - For a native reading, the engine's own `stop()` calls `speechSynthesis.cancel()` when the reading is the active owner (nativeSpeech.ts:199-210). That cancels the browser's single queue (O1).
- I6: No speech starts without a click on Read aloud or Play.
- I7: A reading never moves to another conversation, assistant or mode.
- I8: Preview creates no chat, conversation, memory item, run or turn.
- I9: Node-safe load. UtilityScreen stays out of the eager graph, and utilityConversation.svelte.ts is untouched.
- I10: MC-350: unreadable-kept and session-only are shown and never "repaired".
- I11: Every switch whose route lands on a network origin or another destination host shows a confirm before any write, and Cancel writes nothing (F1, F2). The switches are a Voice-section pick, a device default change, a profile connection change, and a connection kind or URL edit.
- I12: Save as copy moves only the editing assistant, never changes `defaultProfileId` and never rebinds another assistant (MC-13915.1).

## Acceptance scenarios
- S1-S8, S10-S15 as r0.
- S4 changed: Owner Stop stops only its own reading and is a no-op for a superseded one. A new Read aloud supersedes the old one. For a clip, Stop and supersede leave other clips and Web Speech playing.
- S9 changed: Every route switch to a network destination asks first: a connection edit, a profile connection change, a Voice-section pick (from Off, unset, broken or device), and a device default change. Cancel writes nothing; Escape equals Cancel.
- S13 changed: The dialog lists users per profile. Save as copy moves the editing assistant (direct or via device default) to the copy and nobody else. Remove shows who goes quiet.
- S14 changed: Dialog keyboard as r0, plus: the dialog and its ancestors are never inert while it is open.
- S16 (new): A reading ends 'done' when its own clip ends, even while another TTS clip holds the in-flight 'tts' token. A global Stop from elsewhere ends it 'stopped'.

## Required tests
Same rules as r0:
- UI tests mock only existing modules and fail on 362f453f2 at an assertion (control absent).
- Unit tests of new modules are "guard (new module)", and the mutants are their evidence.
- Voice-file fixtures are produced by the real writers against the mocked byte store (MC-329).
- Clip fixtures follow the real producer: a fake adapter's `start` captures `era = currentTTSSignal()` as openaiClip.ts:116 does. A competing character clip is registered through the real `playEncodedAudio` (ttsPlayback.ts:72-82), the path character TTS uses.
- The fake AudioContext (an EventTarget subclass, extending playback.test.ts's FakeAudioContext pattern) sets `state = 'closed'` and dispatches 'statechange' on `close()`, as a browser does.
- All reproducers are DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-U1..T-U4, T-U6..T-U10 | as r0 (S1, S2, S3, S6, S7, S4/S5, S8) | as r0 | as r0 | as r0 |
| T-U5 | S3 as r0. The "no adapter built" probe (E3): the profile is device speech, and `globalThis.speechSynthesis` is a counting getter (read only by `capabilities()`/`start`, nativeSpeech.ts:74-78, 88-103). A dropped reading gives 0 getter reads and 0 Utterance constructions. | regression reproducer (feature absence) | 362f453f2: no `utility-read-aloud` button | writers-produced; counting getter |
| T-M1 | S9 dialog base URL edit to another origin: the confirm lists the destination. Cancel gives 0 byte store `write`. Escape with the confirm open gives 0 writes, the dialog still open, and focus on the URL field. Continue gives one upsertConnection. | regression reproducer (feature absence) | base: no dialog | writers-produced server connection |
| T-M2 | S10 (F3) two server connections: A `allowPrivate: true` at `http://192.168.1.21:8880/v1`, B `false` at `http://192.168.1.20:8880/v1`. It uses the real `selectTransport` and browser transport (happy-dom, so `window` exists and `isTauri` is false) with `fetch` stubbed to return a synthetic `audio/mpeg` Response. Test voice on B gives failPrivate copy and 0 fetch calls; on A, 1 fetch. Toggling A's switch writes only A's settings. No `seams.clip.transport` is injected. | regression reproducer (feature absence) | base: no dialog | writers-produced; fetch stub |
| T-M3, T-M4, T-M6-base | as r0 | as r0 | as r0 | as r0 |
| T-M5a | S13 direct: X (editing) and Y both `{selection:'profile', profileId:P}`. Edit language in X's section, see the shared notice naming Y, choose Save as copy. The file then has a new C with the edited language; P unchanged; X `{selection:'profile', profileId:C}` with mode/quickChat unchanged; Y still P; `defaultProfileId` unchanged. | regression reproducer (feature absence) | base: no section | writers-produced |
| T-M5b | S13 via default (F6): P is the default; X and Y `selection:'device-default'`. Save as copy from X gives X `{profile, C}`, Y still 'device-default', `defaultProfileId === P`. | regression reproducer (feature absence) | base: no section | writers-produced via setDefaultProfile + setBinding |
| T-M5c | S13 order: `upsertProfile` on the copy refused (vi.mock partial of voiceStore returning a refused result for the copy id only). X's binding is unchanged (still P) and the writeFailed alert shows. | regression reproducer (feature absence) | base: no section | as T-M5a |
| T-M5d | S13: the dialog opened from Z, which does not use P. The shared notice offers Change for all, not Save as copy. | regression reproducer (feature absence) | base: no dialog | as T-M5a |
| T-M6 | S14 as r0, plus (F5): while the dialog is open, no ancestor of `[role=dialog]` has the `inert` attribute, and the header, tabs and body roots do | regression reproducer (feature absence) | base: no dialog | happy-dom (attribute check; no sanitizer) |
| T-M7 | S9 default change (F1): assistant D `device-default`. In the dialog, make the server profile S default (from device profile V, and separately from none). The confirm names S's origin. Cancel gives 0 `write` and `defaultProfileId` unchanged. Continue gives one write with `defaultProfileId === S`. Making V default from S (to device) shows no confirm. | regression reproducer (feature absence) | base: no dialog | writers-produced |
| T-M8 | S9 pick (F2): from Off, from no binding, from `device-default` with the default unset, and from a device profile, pick a server profile. The confirm names the origin. Cancel gives 0 writes and the select shows the stored value again. Escape gives the same. Continue gives one `setBinding` `{selection:'profile', profileId}`. Picking a device profile from Off gives no confirm. | regression reproducer (feature absence) | base: no section | writers-produced |
| T-M9 | E4: the profile form on a server connection with an empty voice name. Save is refused with voiceRequired, and no write. | regression reproducer (feature absence) | base: no dialog | writers-produced |
| T-R1..T-R3, T-R5..T-R8 | as r0 (T-R7 adds mode 'utility' to 'hybrid') | guard (new module) | missing module | fake adapters |
| T-R4 | S4 (F4) owner Stop of a playing manual clip. Its own context is closed. A character clip started through `playEncodedAudio` on a second FakeAudioContext stays open (`close` not called). `speechSynthesis.cancel` spy: 0. Injected `stopAll`: 0. The reading ends 'stopped'. | guard (new module) | missing module | era from `currentTTSSignal()`; `playEncodedAudio` |
| T-R4s | S4 the same for supersede: a second Read aloud while the first clip plays releases only the first clip. The character clip stays open, there are 0 `cancel` and 0 `stopAll` calls, and the first reading ends 'superseded'. | guard (new module) | missing module | as T-R4 |
| T-R10 | S16 own clip ends (`node.onended()` fired by the fake) while the character clip still holds 'tts' (`inFlightKinds()` includes 'tts'). The reading ends 'done' and `currentManualReading()` is null. | guard (new module) | missing module | as T-R4 |
| T-R11 | S16 `cancelTTSPlayback()` (real) during playing: the reading ends 'stopped' | guard (new module) | missing module | as T-R4 |
| T-R12 | S16 a fake whose `onended` never fires: after `duration*1000 + 10_000` ms (fake timers) the reader releases its clip and ends 'done' | guard (new module) | missing module | fake timers |
| T-P1..P6, T-A1, T-A2 | as r0 | guard (new module) | missing module | as r0 |
| T-A3 | I4 (F3) real `selectTransport` + browser transport in `node` with `vi.stubGlobal('window', {})`, `vi.mock('src/ts/platform', () => ({ isTauri: false }))` (as transport.redirect.test.ts:18-22) and a `fetch` stub. Built from connection B (allowPrivate false, private literal) gives start `blocked-private` and 0 fetch; from A (true), 1 fetch. No `seams.clip`. `mergeSettings` keeps an unknown member. | guard (new module) | missing module | — |
| T-A4 | NO_ROUTE / needsConfirm: NO_ROUTE→server gives network+destination true; NO_ROUTE→device gives false; server→device under 'route' gives false; device→loopback server (locality 'device', clipPolicy.ts:152-156) under 'route' gives true by destination | guard (new module) | missing module | — |
| T-V1/V2 | as r0, plus `unusableCopy` total over the four reasons with action 'repair' | guard (new module) | missing module | — |
| T-N1..T-N4 | as r0. T-N1 also asserts that manualReader loads in `node` without `tts.ts` or `playback.ts` in the module graph. | as r0 | — | — |

Run: the targeted vitest files above, then `pnpm check`. A reproducer counts only after its 362f453f2 red run is recorded, from a scratch checkout of the base.

## Mutants to kill
| id | mutant (breaks one rule) | must fail |
|---|---|---|
| M1-M7, M9-M13, M16-M23 | as r0 | as r0 |
| M8 (redefined) | owner Stop of a playing clip calls the injected `stopAll` (or `cancelTTSPlayback`) instead of `release()` | T-R4 |
| M8s | supersede of a playing clip calls `stopAll` instead of releasing the old clip | T-R4s |
| M8e | clip end detected by "no in-flight 'tts'" instead of its own context closing | T-R10 |
| M8g | an `ended` with an aborted era is reported 'done' | T-R11 |
| M8w | end watchdog removed | T-R12 |
| M8d | the link is disposed right after start (playback.ts style), so owner abort no longer releases | T-R4 |
| M14 | allowPrivate OR-ed across connections / read from the first connection / constant | T-A3, T-M2 |
| M15a | confirm skipped on a connection destination change | T-M1 |
| M15b | confirm skipped on a device default change | T-M7 |
| M15c | confirm skipped on a Voice-section pick | T-M8 |
| M15d | `from = to` (or the call skipped) when there is no current route | T-M8 (from Off/unset), T-A4 |
| M15e | Escape with the confirm open closes the dialog or writes | T-M1 |
| M24 | Save as copy does not rebind the editing assistant | T-M5a |
| M25 | Save as copy rebinds only `via: 'profile'` users (skips device-default) | T-M5b |
| M26 | Save as copy rebinds every affected assistant | T-M5a (Y moved), T-M5b |
| M27 | Save as copy makes the copy the device default | T-M5b |
| M28 | `setBinding` before `upsertProfile` | T-M5c |
| M29 | dialog `background` = the manager root (ancestor of the host) | T-M6 |
| M30 | server profile saved with an empty voice | T-M9 |

## Risks and trade-offs
- R1 (r1):
  - Clips: owner Stop and supersede are now clip-scoped. The global effect and the `ttsBusy` approximation are gone.
  - Residual: a native (Web Speech) reading's owner Stop or supersede reaches the engine's `speechSynthesis.cancel()` (nativeSpeech.ts:199-210, 229-237). That clears the browser's single utterance queue, including a character `sayTTS` utterance. Web Speech has no per-utterance cancel, and nativeSpeech.ts is out of bounds. See O1.
- R1b: The reader-local player duplicates the 20 lines of `playSpeechClip`'s steps. A later change to playback.ts does not reach it. That is bounded by #2371 replacing the module. T-R4 and T-R11 pin the shared-registry behaviour.
- R2 (autoplay after awaited I/O, Note 9 probe), R3 (Web Speech in Tauri Android), R5 (settings read-modify-write), R6 (dialog scroll), R7 (about 92 keys) and R8 (native has no maxInput) as r0.
- R4: Shared-profile edits change other assistants' voices. The notice mitigates it, and so does Save as copy where the editing assistant uses the profile. From an unrelated opener, only Change for all is offered (derived rule; see Approach).
- R9 (new): Save as copy is three writes, so a mid-sequence refusal can leave an unused copy. The original stays intact and the copy is removable.

## Finding dispositions
- F1 ADDRESSED: confirm item 4 (device default change, always computed, kind 'route'); I11; T-M7; M15b.
- F2 ADDRESSED: `NO_ROUTE` and `routeSnapshot` defined; confirm item 3; T-M8 covers Off, no binding, default-unset and a device profile, with Cancel/Escape revert; T-A4; M15c, M15d.
- F3 ADDRESSED: T-A3 and T-M2 use the real `selectTransport` and browser transport with a `fetch` stub and private literal URLs, with no transport seam; M14 must fail both.
- F4 ADDRESSED per the Orchestrator arbitration ("Simpler path"):
  - The reader-local clip player on `beginClip`/`startClip`/`releaseClip` keeps its own handle and link.
  - Owner Stop and supersede release only that clip.
  - The end comes from the reader's own AudioContext reaching 'closed', with a watchdog.
  - The `ttsBusy` approximation and the stopAll fallback are dropped; global Stop stays `stopTTS`.
  - Closure tests: T-R4, T-R4s, T-R10 and T-R11 (the second clip keeps playing, 0 `speechSynthesis.cancel`, done while another 'tts' token is held). M8 is redefined, and M8s/e/g/w/d are added.
- F5 ADDRESSED: `background = sheetBackground`; T-M6 inert-ancestor assertion; M29.
- F6 ADDRESSED: the rule is stated against MC-13915.1. The editing assistant moves whether direct or via device default. Save as copy is offered only when the editing assistant uses the profile. The order is copy, upsert, setBinding. T-M5a-d; M24-M28.
- E1 ADDRESSED: `mode: 'utility' | 'hybrid' | 'preview'`.
- E2 ADDRESSED: `unusableCopy`, T-V1.
- E3 ADDRESSED: speechSynthesis counting getter in T-U5.
- E4 ADDRESSED: voiceRequired, T-M9, M30.
- E5 ADDRESSED: backup wording; the title is kept per MC-13913 with the status line explaining.
- E6 ADDRESSED: moot for clips. R1 now names supersede for the native residual.
- E7 ADDRESSED: layered `oncancel`, and the section confirm handles Escape; T-M1, T-M8; M15e.
- Non-blocking `$state.raw`: ADOPTED (State flow).

## Premises
- REOPENED (r1):
  - `playSpeechClip` disposes the link at return and keeps no handle (playback.ts:14-40).
  - `beginClip`/`startClip`/`releaseClip` are exported; `Clip` is not; `releaseClip` is idempotent and closes the context; `onended → releaseClip`; `startClip` holds 'tts'; `playEncodedAudio`; `cancelTTSPlayback` (ttsPlayback.ts:3-99).
  - `linkedAbort` (abortRace.ts:254-275; no imports).
  - The native handle's `stop` and `play` call `synth.cancel` for the active owner only (nativeSpeech.ts:157-249), and `defaultHost` reads the globals lazily (:74-78).
  - The `sheetBackground` roots and MemoryDialogHost use (ManagerScreen.svelte:56-60, 185-191).
  - PatternDialog makes `background` inert and routes Escape to `oncancel` when cancelSafe (PatternDialog.svelte:13-19, 45-48, 61-109).
  - `previewAdapterChange` rules and `AdapterSnapshot` (capabilityPreview.ts:9-94); `SpeechLocality` includes 'unknown' (types.ts:11); loopback hosts are 'device' (clipPolicy.ts:152-160).
  - `setDefaultProfile` emits profile-revoked before writing (voiceStore.ts:392-424); `copyProfile` does not rebind (:442-474); `setBinding` patches named fields (:426-436).
  - `resolveVoice` reasons and `affectedAssistants` via (voiceResolve.ts:96-203).
  - allowPrivate reaches only `selectTransport`, skipped under a seam (openaiClip.ts:100, 156-161); the browser transport refuses private literals (transport.ts:51-58); `selectTransport` needs `window` and reads `isTauri` (:102-108); the existing test mocks platform this way (transport.redirect.test.ts:18-22).
  - A server voice is required (openaiClip.ts:85-87).
  - `UtilityMode` (utilityConversation.svelte.ts:173, 478; UtilityScreen.svelte:139).
- REOPENED (r0, unchanged): stopTTS and the tts.ts static imports (tts.ts:1-23, 641-649); writer field lists and secret fragments; resolveProfile; openaiClip caps; inFlightWork; the manager census rules; AssistantNav and ManagerRequest; conversationId; eager-graph guards.
- INHERITED FROM SIZING: UtilityScreen turn markup and id fallback (Q3), ManagerAssistantDetail layout (Q4), stopTTS callers (Q1), the locale file list (Q9), and the hvplayer/hvsegment state (Q8; re-check before coding). The Manager's own Escape handling relative to an inline confirm is not traced.
- INHERITED FROM GATE 1 (not reopened): the MC-13850 item 4 wording "any switch to network locality or another destination host" (g1r1 F1 quote).

## Open items
- O1 (error behaviour; non-blocking for implementation; needed before the PR): owner Stop or supersede of a native (Web Speech) reading goes through the merged engine's `speechSynthesis.cancel()`. That also silences a character `sayTTS` Web Speech utterance speaking or queued on the page. No owner-scoped alternative exists: Web Speech has one queue, and nativeSpeech.ts is out of bounds. Recommended: the maintainer accepts it as a platform limit, recorded as an MC entry and named in the PR body, until #2371. Alternative: nothing (ship it unrecorded), which the F4 standard does not allow.
- For the Orchestrator:
  - The coder traces UtilityScreen's scroll container and the Manager's Escape path.
  - The translator dispatch for 7 locales comes after en.ts is final (2 new keys, 2 reworded).
  - Note 9 device rows for R2/R3.
  - #2371 leftover, reduced: "this seam is replaced by the player" only.
  - Gate 1 should check the derived Save as copy offer rule (offered only when the editing assistant uses the profile) against MC-13915.1.
- Artifacts: this file only, rewritten in place. No scratch files.

## Orchestrator addendum (maintainer answers, 2026-12-20)
O1 approved as recommended (MC-13914). O2 recommended: this assistant switches (MC-13915.1). O3 hide (MC-13915.2). O4 confirm on pick (MC-13915.3). No open product items remained at r0. (The O-numbers here are r0's; r1's O1 above is new.)

## Revision r1 changelog
- F1 → Confirm item 4, I11, T-M7, M15b.
- F2 → NO_ROUTE/routeSnapshot/needsConfirm, confirm item 3, T-M8, T-A4, M15c/d.
- F3 → T-A3 and T-M2 through the real transport selection, M14.
- F4 → reader-local clip player (manualReader), T-R4/R4s/R10/R11/R12, M8 redefined plus M8s/e/g/w/d; ttsBusy and the stopAll fallback removed; #2371 leftover reduced.
- F5 → sheetBackground, T-M6, M29.
- F6 → Save as copy rule and order, T-M5a-d, M24-M28.
- E1 → ReadingContext.mode. E2 → unusableCopy. E3 → T-U5 probe. E4 → voiceRequired/T-M9/M30. E5 → copy. E6 → R1. E7 → Escape layering, M15e. `$state.raw` adopted.
- New: O1 (Web Speech queue cancel), R1b, R9, S16, I11, I12.

## Orchestrator addendum r1 (2026-12-20)
O1 (revision r1) accepted by the maintainer as a known platform limit until #2371 (MC-13916); name it in the PR body. No open product items remain.

## Gate 1 dispositions (orchestrator, 2026-12-20)
Round 1 (opus-reviewer) REJECT F1-F6, fixed in Revision r1. Round 2 (fresh opus-reviewer) EDITORIAL N1-N5, applied at implementation:
- N1: drop mutant M8d; the link matters only up to `startClip`, owner Stop calls `release()` directly.
- N2: build the copy label within 80 UTF-16 units (truncate the source label on a code-point boundary first); T-M5a uses a maximum-length label.
- N3: both `defaultVoice` and `makeDefault` go through one guarded function, the only caller of `setDefaultProfile`; T-M7 exercises both.
- N4: the Voice-section confirm takes focus when it opens; Escape inside it cancels (preventDefault + stopPropagation) and returns focus to the control that asked.
- N5: the "so the new era is captured" clause is void; `releaseClip` does not touch the era.
