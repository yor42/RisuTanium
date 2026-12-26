STATUS: PLAN READY

# #2385 plan r3: emotion images in the side chat's novel view

Base 835ab064c, Tier 2, one PR. Spec: MC-16740 to MC-16743, MC-16745, MC-14716, MC-350. MC-16744 is a product ruling: no tag route, no follow-up issue.

## Summary
- `emotionMethod` is one optional key on the assistant record: `'device' | 'model' | 'decision'`. Absent or unknown reads as off.
- The novel view subscribes to the existing `subscribeFinalReplies` while it is mounted. The engine file is not edited.
- A Node-safe module cuts the visible tail, asks one adapter, and never throws. One bound of 30 s covers every method.
- With a method on, one of the added emotions always shows after a finished reply (MC-16745). With one emotion image it shows without a request.
- Page memory keeps one pick per conversation until reload, checked against its turn and assistant. It survives a visit to another side chat, and a stale pick cannot show. A quick look at the chat view no longer loses a running pick.
- The emotion-model method calls `requestChatDataMain`, not `requestChatData`. The latter would run plugin replacers and the open character's `request` trigger on the reply, plus retries and fallback models.
- Two findings beyond the sizing: (a) `transformers.ts` can start a second 135 MB download, or leave long-term memory with a disposed model, while a load runs. Stage 2 corrects the loader with a use count, so no model is disposed while a call still needs it. (b) The decision request must also be hidden from plugin body interceptors.
- No open product question. The defaults from the grilling (D1 to D11) are listed under Recorded defaults.

## Changes from r2
| Finding | Disposition |
|---|---|
| F1 (SUBSTANTIVE): the loader disposes a model in use | **ADDRESSED.** The four r2 rules are replaced by a use count (stage 2, L1 to L6). Two additions to the reviewer's sketch: a replaced model that is still in use can be found and shared again, because a count on the current record alone still allowed a second download and a second copy (A, B, A); and `ready` is dropped, because a count of zero already means "loaded and idle". Both closure tests are added: T24 (guard, passes on the base) and T25 (reproducer). T26 and T27 cover return to A, a third model, failed loads and a throwing dispose. T2 now also requires the pick to succeed. "Dispose at once" and nine more loader mutants are listed. |
| F2 (EDITORIAL): `.emotionHelp` reads as if images show while Off | **ADDRESSED.** Reworded as an instruction, with the "neutral" advice kept. |
| Improvement 1: do not abort on detach | **ADDRESSED.** Detach only unsubscribes. The running pick lives at module level, so a later mount can still cancel it. A failure that lands while no novel view is mounted is silent and does not use up its one toast: the toast would otherwise appear over the chat view, or over a roleplay chat after the layer closes, about an image that is not on screen. |
| Improvement 2: drop the 100-entry eviction | **ADDRESSED.** The constant, half of T23, its mutant row and its limitation are gone. |
| Improvement 3: late device failure | **ADDRESSED.** It uses `raceAbort`'s existing `onLateValue`, a few lines, with three gates (stage 2, step 6; stage 3). |
| Improvement 4: thinking models | **ADDRESSED** as a limitation line for the PR. |

The S3 limitation of r2 ("one emotion pick may fail with a toast") is deleted: that pick now succeeds. What remains is the reload cost and two models in memory for a short time.

## Requirements and scope
In: three opt-in methods, per-assistant choice, "Add emotion image", novel-view display, seven locales.
Out: the tag route, Quick Chat, Utility and Hybrid screen faces, read aloud, picks for replies that finish outside the novel view.
Roleplay emotion code (`index.svelte.ts`, `emotionClassifier.ts`, `emotionDecision.ts`) is **not edited**.

## Approach and stages

### Stage 1: record and pure rules
**`assistants/assistantRead.ts`** (leaf, no page store)
- Move `ASSISTANT_STATUS_NAMES` and `ASSISTANT_DEFAULT_STATE` here. `assistantModel.ts` re-exports them, so no importer changes.
- Add:
```ts
export const ASSISTANT_EMOTION_METHODS = ['device', 'model', 'decision'] as const
export type AssistantEmotionMethod = 'off' | (typeof ASSISTANT_EMOTION_METHODS)[number]
export function readEmotionMethod(stored: unknown): AssistantEmotionMethod   // exact member, else 'off'
// AssistantView gains: emotionMethod: AssistantEmotionMethod   ('off' on an unreadable view)
```
**`assistantModel.ts`**: `UtilityAssistantRecord.emotionMethod?: string`; header comment documents the key; re-export the type.

**`assistantStore.ts`**
```ts
export function setAssistantEmotionMethod(id: string, method: AssistantEmotionMethod): AssistantWrite
```
- Same shape as `setAssistantMemory` (container, target refusals, spread, one assign). `'off'` deletes the key; `'off'` on an absent key writes nothing. A known method overwrites an unknown stored value, because that is an explicit choice.
- `duplicateAssistant` copies the key only when `readEmotionMethod` returns a known method. The dialog names it (stage 4).
- `buildRecord`, `seedBuiltinIris` and `createAssistantRecord` stay unchanged: new assistants, the built-in seed and "Create from character" start off.

**New `assistants/assistantEmotion.ts`** (pure; imports only `assistantRead`, `emotionClassifierInput` and `thoughtRegion`)
```ts
export function emotionLabels(states: AssistantView['states']): string[]
export function visibleReplyTail(raw: string): string
export function matchEmotionAnswer(raw: string, labels: readonly string[]): string | null
```
- `emotionLabels`: stored order, minus `default` and the six status names; `[]` for null.
- `visibleReplyTail`: remove `thoughtRegion(raw)` from the **whole** text (text before + newline + text after), then `emotionClassifierInput`. `''` means no call. Visible text between two hidden blocks is dropped with them, as in Read aloud.
- `matchEmotionAnswer`:
  1. Strip the thought region from the answer and trim it.
  2. If it starts with `{`, parse it and take `.emotion`.
  3. Byte-exact match wins.
  4. Else compare NFC, lower-cased, with outer punctuation, symbols and spaces stripped.
  5. Else accept a label contained as a whole word (no letter or digit on either side).
  6. Steps 4 and 5 count only when exactly **one** label matches. A label that folds to `''` (an emoji) matches only at step 3.

### Stage 2: picker, adapters, loader correction
**New `assistants/assistantEmotionPick.ts`**. Static imports: stage 1 modules, `abortRace`, types. Everything else is `await import()` inside its adapter.
```ts
export type EmotionFailure =
    | { cause: 'no-key' } | { cause: 'key', message: string }
    | { cause: 'decision', status: string } | { cause: 'model' } | { cause: 'device' }
export type EmotionOutcome = { kind: 'pick', name: string } | { kind: 'none' } | ({ kind: 'failed' } & EmotionFailure)
export interface EmotionAsk { labels: readonly string[], text: string }
export type EmotionAdapter = (ask: EmotionAsk, signal: AbortSignal) => Promise<EmotionOutcome>
export const EMOTION_PICK_LIMIT_MS = 30_000
export const emotionAdapters: Record<Exclude<AssistantEmotionMethod, 'off'>, EmotionAdapter>
export async function pickAssistantEmotion(
    view: Pick<AssistantView, 'states' | 'emotionMethod'>, reply: string, signal: AbortSignal,
    options?: { adapters?: typeof emotionAdapters, onLateFailure?: (failure: EmotionFailure) => void }): Promise<EmotionOutcome>
```
Order inside `pickAssistantEmotion`:
1. Off or no labels: `none`, no adapter call.
2. Exactly one label: return it with no call (MC-16745). This holds for every finished reply, so it comes before the text check.
3. An empty tail: `none`, no adapter call.
4. `raceAbort(signal, work, { label, timeoutMs: EMOTION_PICK_LIMIT_MS, onLateValue })`. `work` runs the adapter with the abandon signal and turns a thrown error into `failed` with the method's cause (`decision` uses status `'-'`), so a late error is also a value.
5. Not settled, or `signal.aborted`: `none`. A name outside `labels`: `none`. Every `none` or `failed` keeps the `done` image. No adapter offers a "none of these" answer.
6. `onLateValue` calls `onLateFailure` only when the method is `device`, the value is `failed` and `signal` is not aborted. Every other late value is dropped, a late pick included. The other two methods are left out because the abandon signal itself makes them fail.
7. Logs carry the cause and status only, never the reply, key or provider text.

**`device`**
- `new HypaProcesser('multiE5Small')`, always explicit. `addText(labels.map((l) => 'emotion:' + l))`, then `similaritySearchScored(text)`; the top row wins and the prefix is cut by length. AMENDED after the Note 9 run: the label is embedded in lower case and mapped back to its stored name, because capitalised names scored much worse (`measure/label-phrasings.txt`).
- `HypaProcesser` adds the E5 prefixes (`passage: `, `query: `). The document text equals roleplay's, so label vectors are shared in the vector cache.
- **No recent-emotion penalty, in any method.** Roleplay subtracts up to 0.025, which is as large as the usual gap between E5 scores, so it would rotate images rather than read the reply. Without it there is no history to keep.
- Wait: nothing waits for the pick, since the `done` image is already showing. After 30 s the result is dropped. A first download usually takes longer, so the first replies may show only the `done` image; the download goes on and later replies use it. If it fails after the 30 s, the failure is still reported (step 6).

**`model`**
```ts
requestChatDataMain({
    formated, bias: {}, maxTokens: 100, useStreaming: false, noMultiGen: true,
    tools: [], schema: emotionClassifierSchema([...labels]), extractJson: 'emotion',
}, 'emotion', signal)
```
- Route: with no `staticModel`, mode `'emotion'` uses the roleplay emotion slot, else the auxiliary model (`auxSlotModel`).
- Call `suppressInterceptorsFor(signal)` on **the same signal object** first; suppression is by identity.
- Why not `requestChatData`: it runs `replacerbeforeRequest` and `replacerafterRequest`; with no `subject` it runs the **open roleplay character's** `request` trigger on the text; and it retries and walks fallback models, against "one extra request per reply" (MC-16740). Side-chat replies already use `requestChatDataMain`.
- Our `schema` replaces the chat's own JSON schema, as `schema ?? db.jsonSchema`. Do **not** set `noJsonSchema`: it would drop ours too.
- No `currentChar`, no `subject`. The only reader of `currentChar` in the request code is the non-streamed Ollama reply trimmer, which accepts a missing one (side-chat replies already omit it).
- Usage: mode `'emotion'` already files under "Emotion images" in usage statistics. It does not count toward the conversation's token cap.
- `maxTokens` is 100, not roleplay's 30: a 64-character label in a non-Latin script plus the JSON wrapper can exceed 30.
- Prompt: a fixed English system text ("Choose the one label that best matches the speaker's emotion at the end of the message. Answer with that label only, exactly as written.") plus `Labels: ` and `JSON.stringify(labels)`; the tail is the user message. The user's roleplay `emotionPrompt2` is not used, because it is written for outfits and actions.
- `success` goes to `matchEmotionAnswer`, null is `none`. `fail` is `failed/model`. `streaming` or `multiline` is `failed/model`, with the stream cancelled.

**`decision`**
```ts
runEmotionDecision({ labels, state: text, model: DECISION_MODEL,
    readKey: () => currentKey('openrouterKey'), resolve: resolveSecretForProxy,
    fetch: (url, args) => { suppressInterceptorsFor(args.abortSignal); return globalFetch(url, args) },
    signal, timeoutMs: 8000, graceMs: 2000 })
```
- Key handling is roleplay's, argument for argument. The wrapper is the only difference; the module makes its own signal, so suppression has to happen there.
- Map: `pick`; `noKey` to `no-key`; `keyStop` to `key` with its message (names a variable at most); `failed/status` and `failed/error` to `decision`; everything else, timeout included, to `none`.
- Do not call `shouldNotify`: its memory belongs to roleplay, and using it would swallow a roleplay notice.

**`src/ts/process/transformers.ts`, `runEmbeddingUntracked` (shared-cause correction)**
Today `extractor` is assigned only after the load finishes, and an old model is disposed without asking who uses it. So:
- a second call for the same model during a load starts a second full download;
- a call for the previous model during a load uses the disposed one and fails;
- a search that is running on the previous model fails when another model is asked for.

This ticket makes all three reachable from any side-chat reply. A user of another local memory model would get a failed memory search, and `sendChat` then ends without a reply. The damage can last: in the installed library (transformers 3.8.1, web build) each inference is chained on the one before (`webInferenceChain = webInferenceChain.then(run)`), so one run on a disposed session makes every later local inference fail until the page reloads.

Replace the two variables with records and one pointer:
```ts
interface ExtractorRecord { query: string, uses: number, extractor: FeatureExtractionPipeline | null, pipe: Promise<FeatureExtractionPipeline> }
const liveExtractors = new Map<string, ExtractorRecord>()   // the current record and every replaced one still in use
let currentExtractor: ExtractorRecord | null
```
`query` is model plus device, as today. Rules:
- **L1, take.** After the library import, and with no `await` between these steps: look the query up in `liveExtractors`, or add a new record; make it current; raise `uses`. The caller then awaits `pipe` and runs. `uses` falls in a `finally` that covers both the wait and the inference, after the vectors are copied out.
- **L2, replace.** If the record that was current is another one and has `uses === 0`, it is idle: release it. A new load waits for that release, which keeps today's order and today's memory peak. If it is in use, do not release it and do not wait for it.
- **L3, last use.** When `uses` reaches 0 on a record that is not current, release it. The call that finished does not wait for this.
- **L4, release.** Remove the record from the map (only if the map still holds this very record), then dispose its extractor if it has one. A dispose that throws or rejects is logged with `console.warn` and reaches no caller.
- **L5, failed load.** Before the error reaches a caller, remove the record from the map and clear `currentExtractor` if it points to it. Every waiting call gets the error; the next call loads again.
- **L6.** The current model stays loaded while idle, as today.

`uses === 0` always means loaded and idle: a record is created together with its first use, and a failed one is forgotten by L5. No `ready` flag is needed.

| Case | Result |
|---|---|
| Memory loading X, then the pick asks for Y | Y loads beside it; X serves the memory search, then is released |
| Memory running on X, then the pick asks for Y | Same; X is released after its last user |
| Pick loading Y, then memory asks for X | X loads at once and does not wait for Y's download; Y serves the pick, then is released |
| A in use, B, then A again | The live A is shared and is current again, with no second load; B is released after its last use |
| Pick loading Y, memory uses X, then another pick asks for Y | The running Y download is shared |
| X in use, Y loading, then Z | Three records for a moment; X and Y go after their last use |
| Load of Y fails, X was idle | X was already released (today's order); the next call for X or Y loads it |
| Load of Y fails, X still in use | X finishes normally; the next call loads what it asks for |
| Dispose throws | Logged; neither the finished call nor the new load fails |

A lone sequential caller sees no change. A call waits only for its own model and for the dispose of an idle one, never for another model's download.

Checked on a scratch model of the loader (`%TEMP%/risu-b715/vnemotion/d3-scratch/loader3.mjs`, run with `node`; a fake pipeline, not the real library): the rules pass every row of T1 to T3 and T24 to T27, and each loader mutant below fails at least one of them.

### Stage 3: novel view
**New `src/lib/SideChat/sideChatEmotion.svelte.ts`**
```ts
export function sideChatEmotionFor(conversationId: string, turnId: string, view: AssistantView | undefined): string | null
export function attachSideChatEmotion(
    subscribe: (listener: (event: FinalReplyEvent) => void) => () => void,
    deps?: { find: typeof findAssistant, pick: typeof pickAssistantEmotion, toast: (text: string) => void }): () => void
export function resetSideChatEmotionForTests(): void
```
- State: one `$state.raw` `Map<conversationId, { turnId, assistantId, name }>`, replaced by a new map on each store. Beside it, plain module variables: the running pick's `AbortController`, the number of attached views, and the causes already told.
- `sideChatEmotionFor` reads the conversation's entry and returns the name only when the turn and assistant ids match, `view.emotionMethod !== 'off'` and `view.states` has the name.
- Listener: `cancel` aborts the running pick. `final` finds the assistant; if the method is on, it aborts any earlier pick and starts a new one, detached. Other events are ignored.
- After the pick, store or notify only if this pick is not aborted **and** `event.isCurrent()`. The controller stays in place after the pick settles, so a later `cancel` or `final` also ends a late report.
- `onLateFailure` goes through the same notify step and the same check.
- The notify step also needs an attached novel view. Without one it does nothing and does not mark the cause as told.
- Detach only unsubscribes (once). It neither aborts the pick nor clears the map. `isCurrent()` blocks a stale result while nobody listens: a send, a clear or an opened conversation moves the epoch.
- **When an entry goes:** the next pick of the same conversation replaces it; a page reload clears all. An entry is three short strings, so there is no limit. Between a new message and its pick the old entry may remain, but its turn id no longer matches, so it cannot show. No clean-up on delete, send or switch is needed.
- Returning to a side chat restores the image because reopening reads the stored turn ids and the stored `done` state.

**`SideChatNovel.svelte`**
- `$effect(() => attachSideChatEmotion(subscribeFinalReplies))`.
- `emotion = runStatus === 'done' ? sideChatEmotionFor(conversationId, latestId, assistant) : null`.
- `spriteKey` is the emotion's own key when set, else `resolveAssistantImage` as today. `alt` is the emotion name, else the status label.
- Update the component comment ("nothing here asks a model for anything" is no longer true with a method on).

| Case | Result |
|---|---|
| Reply ends while the novel view shows | `done` image, then the emotion image |
| Reply ends in chat view or with the layer closed | No request; later the novel view shows `done` until the next reply |
| Chat and back after a pick | Emotion still shown, no new request (MC-16742: it stays until the next message) |
| Toggle or close during a pick | The pick goes on. Its emotion is there when the novel view opens again. A failure is silent while no novel view is mounted |
| Toggle or close during a pick, then a new send from the chat view | The old result is dropped by `isCurrent()`; its request is not aborted and ends by itself or at 30 s |
| New send | `cancel` aborts a running pick; the old entry's turn id no longer matches |
| Visit another side chat (switch assistant or character) and return | A stored pick shows again until that chat's next message; no request. A pick still running when the user left is dropped, so that reply shows `done` |
| New or "Start a fresh side chat" | New conversation id, so no emotion until its first reply |
| Refused send | No `cancel`; the emotion returns after the preparing state |
| Two quick replies | The second aborts the first; only the second can store |
| Method set to off, or image removed | Status image at once |
| Method switched between two on values during a pick | The running pick may still land; the next reply uses the new method |
| Image replaced | New image under the same name |
| Error, stopped, running, waiting | Status image; no `final` event for error or stop |

No wrong flash: the emotion needs status `done` and the latest turn's id, and `AssistantImage` keeps the old picture until the new one has loaded.

**Telling the user.** One toast per cause per page session (`decision` also per status), only after a real reply and only while a novel view is mounted. Timeout, no pick and stop are silent. A device download that fails after the 30 s is told if its reply is still the current one. The Manager shows the missing-key line whenever the decision method is chosen without a key. There is no inline error in the novel view.

### Stage 4: Manager
**`ManagerAssistantStatusImages.svelte`**: turn the row body into a snippet. Order: fixed rows, then the new block. The block is hidden when `view.states === null`.
1. `h4` "Emotion images" and a help line.
2. `<select>` for the method, labelled, `min-h-11`, full width, `aria-describedby` on the sentence below. Under it: the chosen method's cost and privacy sentence; "Add an emotion image to use this." when the method is on and there are no emotion images; `language.emotionDecisionNoKey` for decision with no key (same check as `OtherBotSettings`).
3. The stored emotion rows (existing row markup).
4. Add form: labelled text input (`maxlength=64`) and an "Add emotion image" button, wrapping at phone width, both `min-h-11`. The button is disabled while the name is blank or images are disabled. Enter in the field does the same as the button, except during IME composition. The error line is `role="alert"` and linked by `aria-describedby`.

New props: `onmethod(method)` and `onadd(name): Promise<ImagePickOutcome>`.

**`ManagerAssistantDetail.svelte`**: `onmethod` calls the setter through `report`. `onadd` runs `precheckAssistantStateImage` **before** the chooser, so a full list is reported first, then the existing `pickImage` path, which must return its outcome.

**New `src/ts/manager/assistantEmotionName.ts`**
```ts
export type EmotionNameCheck = { ok: true, name: string } | { ok: false, reason: 'invalid' | 'status' | 'taken', name?: string }
export function checkEmotionName(raw: string, states: ReadonlyMap<string, string>): EmotionNameCheck
```
Clean with `normalizeStateName` (null is `invalid`). Then compare, NFC and case-insensitively, with the fixed names (`status`) and stored names (`taken`).

Behaviour:
- Success clears the field and the new row appears.
- A cancelled chooser keeps the text and writes nothing. It may never resolve on some platforms, so the form sets no busy state of its own; the existing `picking` starts only once a file arrives.
- A refusal for a name that has no row shows in the form.
- Removing an emotion row moves focus to the name field, because the row is gone.

`data-part`: reuse `manager-section`, `manager-field-label`, `manager-field`, `manager-alert`, `manager-assistant-images-heading` and `manager-assistant-images-help`. No new part name, so no registry change. New `data-testid`s are free.

**`ManagerDuplicateDialog.svelte`**: one more "The copy gets" line when the method is on.

### Stage 5: strings
Proposed `en.ts` text. Reused as is: `emotionMethod`, `emotionMethodDecision`, `emotionDecisionNoKey`, `errors.emotionDecisionNoKey`, `errors.emotionDecisionFailed`.

| Key | Text |
|---|---|
| `utility.manager.images.emotionHeading` | Emotion images |
| `.emotionHelp` | Choose a method to show the closest image in a side chat's novel view after each reply. Add a "neutral" image for ordinary replies. |
| `.emotionOff` | Off |
| `.emotionDevice` | On this device |
| `.emotionModel` | Emotion model |
| `.emotionDeviceHelp` | Downloads a model of about 135 MB once, starting with the first reply. Images change once it has finished. Replies stay on this device. |
| `.emotionModelHelp` | Sends the end of each reply to the emotion model chosen for roleplay, or to the auxiliary model if none is chosen. One extra request per reply. |
| `.emotionDecisionHelp` | Sends the end of each reply to OpenRouter with your key, as one small paid request. It does not appear in usage statistics. |
| `.emotionNeedsImage` | Add an emotion image to use this. |
| `.emotionName` | Emotion name |
| `.emotionAdd` | Add emotion image |
| `.emotionNameInvalid` | This name can't be used. Enter another one. |
| `.emotionNameStatus` | A status already uses this name. Enter another one. |
| `.emotionNameTaken(name)` | "{name}" already exists. Use Change image to replace its image. |
| `utility.manager.duplicateKeepsEmotion` | The same emotion method |
| `errors.emotionModelFailed` | The emotion model request failed; the image was not changed. |
| `errors.emotionDeviceFailed` | Couldn't load the on-device emotion model; the image was not changed. |

"neutral" is an example of a name the user types, so translators may use their own word.

Changed: `stateLimit` becomes "An assistant can have up to {max} status and emotion images. Remove one to add another." `statusHelp` stays: it is still true for the status rows, and emotion images have their own line.

## Expected files
- New: `src/ts/process/transformers.extractorLoad.test.ts`, `assistants/assistantEmotion.ts`, `assistants/assistantEmotionPick.ts`, `src/lib/SideChat/sideChatEmotion.svelte.ts`, `src/ts/manager/assistantEmotionName.ts`, and tests.
- Edited: `assistantRead.ts`, `assistantModel.ts`, `assistantStore.ts`, `transformers.ts`, `SideChatNovel.svelte`, `ManagerAssistantStatusImages.svelte`, `ManagerAssistantDetail.svelte`, `ManagerDuplicateDialog.svelte`, `en.ts`, seven locales (translator).
- Not touched: `utilityConversation.svelte.ts`, `index.svelte.ts`, `emotionClassifier.ts`, `emotionDecision.ts`, `speech/**`, `fastForward/**`, `codec/**`.

## Invariants and compatibility
- I1: With the method off, no classifier code loads and no request is made.
- I2: Thoughts and tool blocks never reach any adapter. They are removed before the tail is cut.
- I3: The device method never uses `db.hypaModel` and never calls a remote embedding service.
- I4: No plugin hook, body interceptor or character trigger sees the text. (A plugin **provider** chosen as the emotion model receives it: the user chose it, as for replies.)
- I5: A pick never delays, fails or edits a reply, and is never saved.
- I6: An unknown stored method reads as off and survives every other edit.

| Path | What happens to `emotionMethod` | Checked in |
|---|---|---|
| 0.1.4 (fork commit 5c72b686f) and 0.1.5 | Ignored; kept by every edit (record spread); dropped by Duplicate | `assistantStore.ts` in both |
| `.rtb` | Carried with the whole list | `settingsFields.ts` |
| `.bin` export | Assistants are left out with the existing warning, so no new warning | `backuplocal.ts`, `binLeaveOut.ts` |
| `.bin` import | The page's own list is kept; the Iris reads-off step spreads the record | `importTree.ts`, `builtinIrisImport.ts` |
| Fast-forward merge | `utilityAssistants` moves or conflicts as one field | `prepare.ts` |
| Iris seed and reconcile | Never written or changed; Iris starts off and can be set | `builtinIrisReconcile.ts` |
| Settings report | Only the assistant count, so no change | `settingsReport.ts` |
| Asset sweep | The value is not an asset key, so no effect | `assetList.ts` |

The local git tag `v0.1.4` is upstream's from 2023. Use the commit above.

## Acceptance scenarios
- A1: Default assistant: one request per reply, status images only.
- A2: Method on, novel view: `done`, then always one of the added emotions, until that chat's next message, also after visiting another side chat or switching to the chat view during the pick.
- A3: Every row of the stage 3 table.
- A4: Hidden text never leaves; a reply with only hidden text makes no call.
- A5: Labels with capitals, spaces or non-Latin script can be picked by all three methods.
- A6: Each failure leaves the reply and the status image alone, with at most one toast per cause.
- A7: The choice saves per assistant; an unknown value shows Off and stays stored.
- A8: Add, refuse, cancel, limit and remove work with keyboard and at phone width.
- A9: Replies during the first download share one download, also when a memory search with another local model ran in between.
- A10: An emotion pick never makes a memory search fail or wait for a download that is not its own.

## Required tests
Classes: RR = regression reproducer, CG = compatibility guard, NB = new behaviour (no pre-fix base; proven by its mutant). The RR rows are DESIGNED, NOT DEMONSTRATED: run them on 835ab064c first. They fail in the scratch model of the base, which is not a pre-fix failure.

T1 to T3 and T24 to T27 share one file, `transformers.extractorLoad.test.ts`, and one fake `pipeline`: loads, inferences and disposes can each be held; the result has the library's shape (`{ data: Float32Array }`, one vector per text, distinct per model); an inference checks "disposed" when it **runs and when it ends**, not when it is called, because the library starts the session in a later microtask.

| Id | Test | Class |
|---|---|---|
| T1 | Two calls for one model during a held load. Base: `pipeline` called twice; expected once, both resolve | RR |
| T2 | X idle, Y loading (held), then a call for X. Base: X's call runs on the disposed X and fails. Expected: it resolves while Y is still held; then Y arrives and its caller resolves too | RR |
| T3 | A failed first load is retried by the next call; sequential X then Y with X's dispose held: Y's load starts only after the dispose has finished | CG |
| T4 | `assistantModel.test.ts`: known methods read as themselves; absent, `'later'`, `1`, `null` and `{}` read as off | NB |
| T5 | `assistantStore.svelte.test.ts`: set, change and off (key deleted, other keys kept); refusals. Duplicate copies a known method and drops an unknown one | NB |
| T6 | Same file: rename and the reads switch keep `emotionMethod: 'later'` | CG |
| T7 | `assistantsDirty.svelte.test.ts`: the setter marks the page dirty | CG |
| T8 | `assistantEmotion.test.ts`: labels; the tail with a `<Thoughts>` block shaped as `formatThinkingOutput` writes it (over 2,000 characters, with a canary), a tool block shaped as `mcp.ts` writes it, a leading closer, and an unclosed opener giving `''` | NB |
| T9 | Same file: the matcher with "Very Happy", "嬉しい", JSON and bare answers, a thought before the answer, `unhappy` against `happy`, and two matches giving null | NB |
| T10 | `assistantEmotionPick.test.ts` with fake adapters: off, no labels and hidden only make no call and pick nothing; one label is picked with no call, also for a hidden-only reply; throw, timeout (fake timers), abort and a foreign name never reject. After the timeout: a `device` rejection calls `onLateFailure` once; a `model` or `decision` rejection, a late device pick, and a device rejection after the signal was aborted do not | NB |
| T11 | Device adapter: real `HypaProcesser`, fake `runEmbedding`, `db.hypaModel = 'openai3small'`: only `multilingual-e5-small`, with E5 prefixes; `globalFetch` never called; best score wins | NB |
| T12 | Model adapter at the wire (harness as in `interceptorSkip.test.ts`): real `requestChatDataMain`, chat JSON schema on, a plugin replacer, a body interceptor and an open character with a `request` trigger. One request to the emotion slot's model, our schema only, no tools, no hook called; auxiliary model when the slot is empty | NB |
| T13 | Decision adapter: real `runEmotionDecision`, fake `globalFetch`: URL, Bearer key, byte-exact labels, suppressed signal; no key gives `no-key`; a later roleplay `shouldNotify` still returns true | NB |
| T14 | `assistantEmotionNodeLoad.test.ts` (node): importing both modules and running an off pick loads no request, embedding, transformers, `globalApi` or decision module | NB |
| T15 | `sideChatEmotion.svelte.test.ts` with a fake `subscribe`: two finals out of order; cancel; `isCurrent` false; one toast per cause. Detach during a pick: later events are ignored, the pick is not aborted and is stored; if it fails instead, no toast, and the same cause does toast after the next attach. A new attach's `cancel` aborts a pick begun before the detach. A late failure toasts for the current reply and not for an old one | NB |
| T16 | `SideChatNovel.svelte.test.ts`, method `model`: held second request shows `done`, then the emotion with its name as `alt`; next send shows thinking; a second reply shows `done` before its own pick | NB |
| T17 | Same file: reply in chat view, then toggle: no request. Pick, toggle away and back: still shown, no request. Toggle away during a held pick, let it land in the chat view, toggle back: the emotion shows, one classifier request in total. Failed and stopped replies: no request. Removing the image or turning off returns the status image | NB |
| T18 | Existing T28 and **T29 unchanged** | CG |
| T19 | `assistantEmotionName.test.ts`: cleaning, `Done` and `DONE` refused, `Happy` against `happy` refused, `__proto__` refused | NB |
| T20 | `tests/ManagerAssistantEmotion.svelte.test.ts`: choice saved with its sentence; unknown value shows Off and stays; no-key line; add stores the cleaned name; limit told before the chooser opens; cancel keeps the text; refusal shown in the form; removal moves focus; labels and `min-h-11` | NB |
| T21 | Existing `ManagerAssistantImages`, `managerParts`, `localeParity`, `emotionClassifier`, `emotionDecision` and `emotionDecisionSend` tests, unchanged | CG |
| T22 | `ManagerAssistants.svelte.test.ts`: the duplicate dialog shows the emotion line only when a method is on | NB |
| T23 | `SideChatNovel.svelte.test.ts`: pick in side chat A, open B and pick there, return to A: A's emotion shows with no new request; A's next send replaces it | NB |
| T24 | Closure test 1. X loading (held) for A, B asks for Y, X arrives: A resolves with X's vectors, B with Y's. Passes on the base; r2's rules would fail it | CG |
| T25 | Closure test 2. X loaded with two held inferences, B asks for Y: X is not disposed before **both** have settled, all three resolve, X is disposed exactly once. Base: X is disposed as soon as B asks | RR |
| T26 | Shared and released: (a) after T24's order X is disposed once and Y is kept (base: X is never disposed); (b) A in use, B loading, A again: one load of A, all resolve, only B is disposed (base: the second A call fails); (c) Y loading, X used, Y again: one load of Y (base: two); (d) X in use, Y loading, Z: Z does not wait, all resolve, X and Y are disposed once (base: X's call fails) | RR |
| T27 | Failures: (a) X idle, the load of Y fails, then X and Y both work again (base: X fails on the disposed model); (b) the same with X in use: X's call resolves (base: it fails); (c) a rejecting dispose fails neither the new load nor, after a last use, the finished call, and leaves no unhandled rejection (base: the call for Y fails) | RR |

Not provable by tests: the real model on a phone. One Note 9 run with synthetic data (MC-1666): choose "On this device", send a few replies in the novel view, and check that the image changes and the replies stay normal.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| Cut the tail before removing hidden text | T8 |
| Skip `thoughtRegion` | T8 |
| Return an unknown stored value as a method | T4 |
| Setter rebuilds the record instead of spreading it | T5 |
| Duplicate copies any stored value | T5 |
| `new HypaProcesser()` or `'auto'` | T11 |
| `requestChatData` in place of `requestChatDataMain` | T12 |
| Remove `suppressInterceptorsFor` (model) / (decision) | T12 / T13 |
| Set `noJsonSchema`, or drop `schema` | T12 |
| Use `parseEmotionAnswer` as the matcher | T9 |
| Accept the first of several matches | T9 |
| Call `shouldNotify` in the adapter | T13 |
| Static import of an adapter dependency | T14 |
| Remove the timeout, or let an adapter error escape | T10 |
| Do not abort the earlier pick, and drop the `isCurrent` check | T15 |
| Abort the running pick on detach | T15, T17 |
| Toast while no novel view is attached, or mark the cause as told then | T15 |
| Report a late failure without the `isCurrent` check | T15 |
| Report a late failure of every method, or ignore the aborted signal | T10 |
| Ignore the turn id in `sideChatEmotionFor` | T16 |
| Drop the `done` status condition | T16 |
| Keep one pick for the whole page | T23 |
| Clear the map on detach or on `cancel` | T23 (T17 for detach) |
| Call the adapter for a single label, or check the tail first | T10 |
| Subscribe from the layer instead of the novel view | T17 |
| Keep the pick in component state | T17 |
| Ignore the method in `sideChatEmotionFor` | T17 |
| Compare names case-sensitively | T19 |
| Open the chooser before the limit check | T20 |
| Assign the extractor record after the load | T1 |
| **Dispose at once:** release the replaced record without checking `uses` | T25, T26, T27 |
| Dispose a replaced model as soon as its load arrives (r2's rule) | T2, T24, T25 |
| Release after the first of several users settles | T25 |
| Raise `uses` only after `pipe` resolves | T26 (c) |
| Look only at the current record, not at every live one | T26 (b), (c) |
| Wait for a running load of another model | T2, T26 |
| Never release a replaced model | T25, T26 |
| Keep a failed record | T3 |
| Let a dispose error reach the caller | T27 |
| Start the new load before an idle old model is disposed | T3 |

If a turn-id mutant survives T16 because the status condition hides it, add the direct case to T15.

## Risks and trade-offs
- **Loader correction.** It touches long-term memory's shared code. The alternative is to accept repeated downloads on mobile data and failing memory searches during a load, which breaks "no failure may block a reply". T1 to T3 and T24 to T27 bound the change.
- **Two models in memory for a short time**, when a memory search and a pick need different local models at once. The alternative, one call at a time, would make a memory search wait for a 135 MB download. The phone cost of the overlap is not measured. An overlap of two loads is already possible on the base.
- **No retry or fallback model** for the emotion-model method. One failed request means one missing emotion.
- **On-device quality** is unproven: E5 scores are close together. The user can switch method.
- **Phone cost of the device method**: memory stays at about 657 to 785 MB PSS while the model is loaded, and the embedding may briefly delay the screen after a reply.

Accepted limitations:
- A reply that ended outside the novel view gets no emotion later.
- A user of another local memory model pays a reload each time use switches between the two models: one per pick once the emotion names have saved vectors, and up to one per new name while they are first embedded on a phone during a memory search. Neither the pick nor the search fails because of it. A failed emotion model load costs the memory model the same reload.
- Calls share a running load, so a download that neither finishes nor fails holds every later call for that model until the app is reloaded. On the base a second call would start a second download.
- If the very first start of the on-device runtime fails (not the download), the library keeps that failure until the app is reloaded, as today.
- Text-completion formats (NovelAI, Kobold and similar) put the open character's name in the prompt, as those builders do for any request without a subject.
- A pick that is still running when the user opens another conversation is lost; that reply keeps `done`. Switching to the chat view or closing the layer does not lose it.
- A failure that lands while no novel view is mounted is not reported; the next one in the novel view is.
- A device download that succeeds after the 30 s gives that reply no image; the next reply gets one.
- A thinking model chosen as the emotion model may use up the 100 tokens before it answers. Each reply then costs a request and keeps `done`, with no message (name this in the PR).
- An aborted paid request may still be billed.
- Create from character can store a label that differs from a status only by case; it stays usable.

## Premises
REOPENED in source this round: `transformers.ts` and its only two callers of `runEmbedding` (`hypamemory.ts`, `hypamemoryv2.ts`); `raceAbort` late values; the epoch, `isCurrent` and cancel sites; the novel view's mount in `SideChatLayer.svelte`; the toast host; in transformers 3.8.1 the inference chain, `dispose` and session creation (which happens after the download, so a load never waits for another model's download).
REOPENED for r2 and unchanged: reopening a conversation keeps its stored turn ids and states; final-reply events and their three cancel sites; both request functions; schema precedence for OpenAI chat, Responses and Google; interceptor suppression by identity; `HypaProcesser` and E5 recipe; the extractor load order; `emotionDecision`; every assistant reader and writer; 0.1.4 and 0.1.5 store code; `thoughtRegion`; Manager image flow; `AssistantImage`.
INHERITED FROM SIZING: download sizes, load time and PSS on the Note 9; the shared-reload cost.
INFERRED, not run with the real library: that a run on a disposed session breaks later inferences (read in the library source; the promise-chain behaviour was executed on its own).
INFERRED, not measured: E5 label score gaps are about as small as roleplay's 0.025 penalty.

## Ordered checklist for the coder
1. Write T1 to T3 and T24 to T27. On the base, T1, T2 and T25 to T27 must fail for the stated reasons, and T3 and T24 must pass. Then correct `transformers.ts` (L1 to L6) and run the loader mutants.
2. `assistantRead`, `assistantModel`, `assistantStore`; T4 to T7.
3. `assistantEmotion.ts`; T8, T9.
4. `assistantEmotionPick.ts` with its three adapters; T10 to T14.
5. `sideChatEmotion.svelte.ts` and `SideChatNovel.svelte`; T15 to T18, T23.
6. English keys, `assistantEmotionName.ts`, Manager components, duplicate dialog; T19, T20, T22.
7. Translator: seven locales, including the changed `stateLimit`; `localeParity`.
8. Run T21 and the mutants, through the queue in RULES.md.

## Recorded defaults (GRILL.md)
- D1: The download starts with the first reply that needs a pick, with no progress shown; the help line says so.
- D2: A reply that ended in chat view or with the layer closed is not classified later; the novel view shows `done`.
- D3: Duplicate copies the method and says so.
- D4: The emotion-model method uses its own fixed prompt, not the roleplay emotion prompt.
- D5: The same emotion may repeat; no repeat penalty.
- D6: One toast per cause per page session, only while a novel view is mounted; a timeout is silent, but a device failure after it is told.
- D7: Plugin replacers, body interceptors and character triggers are skipped for the pick.
- D8: The pick is memory only; after a restart the view shows `done`.
- D9: No rename control. Not in this ticket, build later; removing and adding again works.
- D10: A name that matches a status or a stored emotion, ignoring case, is refused with a message.
- D11: The decision request is not in usage statistics (stated in its help). The emotion-model request is, but does not count toward the conversation token cap.

## Open items
No open product question. Gate 1 round 2 should check:
1. Rules L1 to L6 and the case table, in particular sharing a replaced model that is still in use.
2. The silent failure while no novel view is mounted.
3. The late device failure: three gates (`device` only, signal not aborted, `isCurrent()`).

For the Orchestrator: the tag route is not wanted (MC-16744, product ruling), so there is no follow-up issue. `transformers.ts` is not in the sizing, so tell lane A if another running ticket edits it.

## Gate 1 dispositions (binding for the implementation)
Round 1 [REJECT] (F1, F2), round 2 [EDITORIAL]; reports in `gate/`.
1. F3: read the reload limitation as "one reload per pick once the emotion names have saved vectors; while names are first embedded on a phone, up to one per new name if a memory search with another local model runs at the same time". PR limitation line.
2. T26 gets case (e): X in use, Y loaded and idle, then X again: Y is disposed once. Mutant: release the idle model only on a new load.
3. Step 1 also runs `embeddingBatch.units`, `embeddingDefault.units`, `embeddingRecipe.units` and `inFlightWork.units`.
