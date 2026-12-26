# #2385 sizing: emotion images in the side chat's novel view

Base: origin/main 835ab064c. Tier 2 (new persisted key in an assistant record; reply text to outbound classifiers). **One PR**, no engine/screen split.

## Rulings
MC-16740 to MC-16744 (`Agents/mc/vnemotion.md`), MC-14716, MC-13897, MC-15486, MC-15488, MC-350.

## Mechanism, from source
- **Settle point.** `utilityConversation.svelte.ts` already exports `subscribeFinalReplies`: a `final` event once per foreground `hybrid`-surface reply that ended `done` with text, after the run ended and `persistSettled`; `cancel` on a new send, clear or open; `isCurrent()` on the event. Its listener is synchronous, never awaited, and a throw is contained. `SideChatLayer.svelte` sends with `surface: 'hybrid'`. The engine file therefore needs no edit. The only subscriber today is `UtilityScreen.svelte` (Read aloud).
- **View.** `SideChatNovel.svelte` picks its image with `resolveAssistantImage(assistant, assistantRunStatus(...))`. Test T29 asserts that the default asks no model; that stays true with the method off.
- **Labels.** `AssistantView.states`, minus `default` and `ASSISTANT_STATUS_NAMES`. At most 16 entries in total. Names are user text (case, spaces, any script).
- **Hidden text.** The event's text is the raw turn content, which can hold thought and tool blocks. `thoughtRegion` in `speech/segmenterProjection.ts` is the pure rule Read aloud uses. #2984 (nodevoice) edits speech modules: import it, do not change it.
- **Methods.**
  - On device: `HypaProcesser` with an explicit `'multiE5Small'`, never `'auto'`: `db.hypaModel` may be a remote service, which would send the text out. 118.3 MB model plus 17.1 MB tokenizer from huggingface.co, cached in `tfCache`; Note 9: load 7.4 s, PSS about 657 to 785 MB. It shares one extractor with long-term memory, so a user of another local memory model pays a reload. The download cannot be aborted; only its result can be dropped. E5 similarity scores are close together.
  - Emotion model: `requestChatData(..., 'emotion', signal)` with `emotionClassifierInput`, `emotionClassifierSchema`, `parseEmotionAnswer`, `recentEmotionHint`, `tools: []`. `parseEmotionAnswer` strips spaces and lowercases the answer and then compares with the raw label, so a label with a capital or a space never matches exactly. RP behaviour must not change.
  - Decision model: `runEmotionDecision` (injected key reader, fetch and deadline 8 s + 2 s), byte-exact labels, never throws.
- **Unavailable or no pick:** the view keeps the `done` image, which falls back to `default`, then the icon. No reply is affected.
- **Saved.** One optional key in the assistant record (name for the designer). 0.1.4 and 0.1.5 keep unknown record keys on every edit (`{ ...found.record }`) and drop them in Duplicate. An unknown value must read as off and stay stored. The picked emotion is memory only: after a reload the view shows the status image. Settings report, `.rtb`, `.bin` left-out handling, `prepare.ts`, `importTree.ts`, `builtinIrisImport.ts` and `builtinIrisReconcile.ts` name assistant fields and must be checked.
- **Manager.** `ManagerAssistantStatusImages.svelte` lists the fixed names plus stored ones; `setAssistantStateImage` already accepts any valid new name and enforces the 16 limit. Missing: the name input and the method choice. `normalizeStateName` cleans a typed name.

## Not in scope
The tag route (MC-16744), group side chats beyond what the layer does today, Quick Chat and the Hybrid screen's face, Read aloud.

## Running tickets
nodevoice: `src/ts/process/utility/speech/**` and the Read aloud part of `UtilityScreen.svelte`. wsconflict: `store2/fastForward/prepare.ts`, `codec/split.ts`. Neither is edited here; if one must be, lane A is told first.
