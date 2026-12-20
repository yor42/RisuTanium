STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2366 HV-TTS-13 engine: create an assistant from a character (plan, Gate 1 input)

Intended path: `C:\Projects\RisuAI\.claude\worktrees\hvcreate\Agents\stages\2366\PLAN.md`. The designer's Write there was denied by the write-ownership hook (designer role holds no repository grant), so this file is the plan; the Orchestrator copies it into the worktree.

## Summary
- Engine only: a pure mapping (character -> preview data) and an atomic async create (selection -> one new v1 record). No Svelte, no en.ts keys.
- Two new modules under `src/ts/process/utility/assistants/` plus one additive store function pair in `assistantStore.ts`. No format change: the snapshot is a normal v1 record (`v,id,presetId,name?,persona?,icon?,states?`), so keep-set, dirty tracking, delete, duplicate, .bin leave-out and .rtb carriage need no edit (verified list under Invariants).
- Create order: validate selection -> live precheck -> load+prepare every chosen image (no store writes) -> save each prepared image -> abort check -> one synchronous store write that re-reads the live list and preset. A failure after a save leaves the saved files unreferenced for the sweep (ruling 4); nothing is ever deleted.
- Unsupported/missing/oversize images are skipped and reported, never blocking (ruling 2). Snapshot only: no source id (ruling 3).
- Image and asset modules load lazily, so both new modules import Node-safe; a node-environment test counts module-factory loads.
- Critical contract touched: asset lifecycle (references to stored assets) -> opus-reviewer at Gate 2. Open items: duplicate-name behaviour, persona join, default selection.

## Requirements and scope
In scope (maintainer rulings 2026-12-20, INHERITED FROM BRIEF):
1. Persona draft parts: `description` (desc) and `personality` on by default; `scenario`, `systemPrompt`, `creatorNotes` listed but off; each text editable. Never mapped: greeting/alternates, examples, lore, scripts (custom/trigger/virtual), chats, history, memory, grants, workspace, TTS/voice configs, URLs, credentials, bias, sdData, backgroundHTML, notes, every other field.
2. Portrait (`image`) -> icon candidate; `emotionImages` and image `additionalAssets` -> state candidates; at most `MAX_ASSISTANT_STATE_IMAGES` (16) chosen; names normalized/validated by `isAssistantStateName`; every image re-prepared by `prepareAssistantImage`; skipped ones reported, never blocking.
3. Snapshot: no source id or link on the record; no refresh.
4. Failure/cancel after a save: files left for the sweep; no record; no reference in `DBState.db`; other assistants and the source character unchanged.
5. Macro/CBS/script text copied literally; nothing evaluated; no static import of parser, CBS, scripts, triggers or plugins by the new modules.
Out of scope: Svelte screens, character-menu entry, import wiring (`importCharacterProcess` with `returnCharacter`), voices/TTS, refresh, en.ts copy.

## Approach and stages
Stage A (one PR, engine only; coder then tests by a test writer, same checkout serialized):

A1 `assistantFromCharacter.ts` (pure, synchronous; imports only `assistantModel` helpers/constants):
- `interface CharacterSource { name?, image?, desc?, personality?, scenario?, systemPrompt?, creatorNotes?, emotionImages?, additionalAssets? }`, all `unknown`; a structural subset of `character`, so a live character and an import's returned character both fit. No other field is read.
- `type PersonaPartName = 'description'|'personality'|'scenario'|'systemPrompt'|'creatorNotes'`; `interface PersonaPart { part, text: string, on: boolean }`; all five parts always listed in that order; non-string reads as `''`.
- `type CandidateSkip = 'bad-key'|'not-image'`; `interface ImageCandidate { origin: 'portrait'|'emotion'|'asset', index: number, key: string, name: string /* '' for portrait */, status: { ok: true } | { ok: false, reason: CandidateSkip } }`.
- `interface CharacterMapping { name: string, persona: PersonaPart[], portrait: ImageCandidate | null, states: ImageCandidate[] }`.
- `mapCharacterToAssistant(source: CharacterSource): CharacterMapping`: name trimmed (non-string -> ''); malformed list entries (not an array, non-string members) skipped without throwing; key not in `isAssistantImageKey` form -> `bad-key`; `additionalAssets` ext (3rd member, lower-cased) outside `png, apng, jpg, jpeg, gif, webp` -> `not-image`; state names via `normalizeStateName`, else fallback `emotion-<n>`/`asset-<n>`, then de-duplicated with a ` 2`, ` 3` suffix kept within 64 units. Unbounded candidate count (the 16 cap applies to the selection).
- `normalizeStateName(raw: unknown): string | null`: strip C0/DEL, trim, cut to 64 UTF-16 units without splitting a surrogate pair, re-trim; null when the result fails `isAssistantStateName`.
- `composePersona(parts): string`: enabled parts whose text is not blank, in fixed order, joined by `\n\n`, text verbatim (no substitution) (Open item 2).
- Never mutates its input (reads only; copies arrays).

A2 `assistantStore.ts` additions (shared file; additive; existing functions untouched):
- `interface AssistantDraft { presetId: string, name?: string, persona?: string, icon?: string, states?: Readonly<Record<string, string>> }`.
- `precheckCreateAssistant(presetId): AssistantRefusal | null` -> `'container' | 'limit' | 'preset-gone' | null`, same rules as `createAssistant` (limit on `list.length`, unreadable entries count).
- `createAssistantRecord(draft): AssistantImageWrite`: synchronous; reads `liveList()` and `presetExists` then assigns once with no await (same discipline as `createAssistant`). Order: container, limit, preset-gone, icon `bad-key`, each state `bad-name`/`bad-key`, more than 16 -> `state-limit`. Builds a fresh object from named fields only: `v:1`, `id: uuidv4()`, `presetId`, `name` (trimmed, omitted when blank), `persona` (as given, omitted when blank, matching `setAssistantPersona`), `icon` (omitted when absent), `states` (fresh plain object; omitted when empty). Never writes `memory` or any other key; existing entries pass through by reference.
- A private helper shared by the two new functions; `createAssistant` and `AssistantRefusal` unchanged (exhaustive switches elsewhere).

A3 `assistantSnapshotCreate.ts` (async; static imports: `assistantModel`, `assistantStore`, `import type` from `assistantImages`; value imports of `assistantImages` and `globalApi.svelte` only via `await import(...)` inside functions):
- `interface SnapshotDeps { load(key: string): Promise<Uint8Array | null>, image: AssistantImageDeps }`; the default is built lazily from `loadAsset` and `defaultAssistantImageDeps`.
- `type SnapshotSkipReason = 'source-too-large'|'unsupported'|'too-many-pixels'|'animated-too-large'|'undecodable'|'missing'|'bad-key'`; `interface SnapshotSkip { slot: 'icon'|'state', key: string, name?: string, reason: SnapshotSkipReason }`.
- `type SnapshotRefusal = 'container'|'limit'|'preset-gone'|'bad-name'|'state-limit'|'bad-key'|'save-failed'|'aborted'` (a subset of `AssistantImageRefusalReason`, so `assistantImagePickText` already words every refusal; `aborted` -> null).
- `interface SnapshotSelection { presetId: string, name: string, persona: string, icon: string | null, states: ReadonlyArray<{ name: string, key: string }> }` (keys are SOURCE keys from the mapping).
- `checkCharacterImage(key, slot, signal, deps?): Promise<{ ok: true } | { ok: false, reason: SnapshotSkipReason | 'aborted' }>`: load + `prepareAssistantImage`, bytes discarded; for preview statuses, called by the UI per candidate.
- `createAssistantFromCharacter(selection, signal, deps?): Promise<{ ok: true, id: string, skipped: SnapshotSkip[] } | { ok: false, reason: SnapshotRefusal, error?: unknown }>`:
  1. sync: aborted -> `aborted`; any state name failing `isAssistantStateName` or repeated -> `bad-name` (Open item 1); more than 16 -> `state-limit`; `precheckCreateAssistant` refusal returned. No load yet.
  2. per image (icon, then states in order): abort check; key not key-form -> skip `bad-key` (load never called); `load` returns non-`Uint8Array`/empty or throws -> skip `missing`; `prepareAssistantImage(new Blob([bytes]), slot, deps.image, signal)`; `aborted` -> return `aborted`; other refusal -> skip. Prepared results held in memory; no store writes.
  3. abort check; `deps.image.save(bytes, ext)` per prepared image; throw -> `{ ok:false, reason:'save-failed', error }`; abort check after each save.
  4. abort check; `createAssistantRecord({ presetId, name, persona, icon?, states? })` (no await between); refusal returned as is.
  Text-only selection never loads `assistantImages` or `globalApi`.

## Expected files
New: `src/ts/process/utility/assistants/assistantFromCharacter.ts`, `src/ts/process/utility/assistants/assistantSnapshotCreate.ts`, tests `assistants/tests/assistantFromCharacter.test.ts`, `assistants/tests/assistantSnapshotCreate.svelte.test.ts`, `assistants/tests/assistantCreateRecord.svelte.test.ts`, `assistants/tests/assistantFromCharacterNodeLoad.test.ts`. Edited: `assistants/assistantStore.ts` (additive). Session records: `Agents/stages/2366/STAGE_HANDOFF.md`, the session's `Agents/mc/` file. Not edited: `assistantModel.ts`, `assistantImages.ts`, `globalApi.svelte.ts`, `assistantRefusalText.ts`, `assistantImageText.ts`, `en.ts`, locales.

## Invariants and compatibility
- Record format v1 unchanged; no migration (MC-350 not triggered). Reader `readAssistants` already reads every key written.
- Keep-set: `getUncleanablesSync` walks `db.utilityAssistants` with `collectCharMetaAssetRefs` (globalApi.svelte.ts:2327, REOPENED); the store2 config list does the same under scope `all` (assetList.ts:237-239, REOPENED). So snapshot keys stay kept after the source character leaves `db.characters`.
- Dirty tracking: the single whole-list assign through `assign()` is the path `createAssistant` uses; covered by `storage/tests/assistantsDirty.svelte.test.ts` (INHERITED: file existence only, not reopened).
- `.bin`: `utilityAssistants` deleted from the export (backuplocal.ts:415-418, REOPENED), assistant-only keys not selected (binAssetSelection.ts:16-17, REOPENED), list named in the leave-out (backuplocal.ts:1310, binLeaveOut.ts:149). `.rtb` carries the field (rtb/settingsFields.ts:226). No change needed (MC-175/MC-223/MC-774).
- Duplicate copies `v,presetId,name,memory,persona,icon,states` (assistantStore.ts:128-168, REOPENED); delete removes by id; both treat the snapshot as any record.
- Hybrid send uses the persona "as written" (hybridPersona.ts:6-15, REOPENED): literal macros stay literal downstream.
- Writers never overwrite a non-array container, never drop unreadable entries, and spread nothing from the draft.
- Content-addressed save: `saveAsset` keys by sha256 (globalApi.svelte.ts:398-430, REOPENED); identical prepared bytes from two snapshots share one key.
- `loadAsset` returns null on a missing key off Tauri and throws on Tauri (globalApi.svelte.ts:349-367, REOPENED); both map to skip `missing`.

## Acceptance scenarios
S1 text-only create end to end. S2 images: chosen ok images become icon/states; unsupported/oversize/undecodable/missing/bad-key skipped and reported, rest created. S3 failed save mid-way. S4 refused write at write time (limit, preset gone, container, aborted). S5 cancel at each stage. S6 two snapshots from one character. S7 source deleted, snapshots and keys kept. S8 source character unchanged. S9 literal macros, no execution, excluded fields absent. S10 exact record keys. S11 16-cap, bad and duplicate names. S12 Node-safe import. S13 existing list identical after every failure.

## Required tests
All are new-API guards: the pre-fix base a443375b4 has no such module, and an import failure does not count, so each test's red-before-green evidence is the named mutant (Mutants). DESIGNED, NOT DEMONSTRATED. Fakes: decoder/canvas from the `assistantImages.svelte.test.ts` pattern; image bytes from `media/imageHeader.testKit`; fake `save` keys `assets/<sha256 hex>.<ext>` like `saveAsset` (MC-329); characters from `createBlankChar()` with fields filled as an import fills them (emotion keys made by the same fake save), else a literal typed `character` if `characters.ts` will not load under the standard three mocks (translator, parser, modules); records from the real producers. Every failure test also asserts S13: `DBState.db.utilityAssistants` is the same reference and JSON-equal to a pre-call snapshot, and no saved key appears in `getUncleanablesSync(DBState.db)`.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 `maps name, five persona parts, desc+personality on, others off` | S9 | guard (new API) | M9 turns red | blank char + fields |
| T2 `macro and script text is copied literally and nothing evaluates it` | S9 | guard | M11: `risuChatParser` spy (mocked parser.svelte) or a mocked `process/scripts` spy called, or text changed | `{{char}}`, `{{random::a::b}}`, `{{#if}}`, `<script>` in desc/personality |
| T3 `no excluded field reaches the mapping or the record` | S9,S10 | guard | M10 red: a `CANARY-<field>` per excluded field (firstMessage, alternateGreetings, exampleMessage, globalLore, customscript, triggerscript, virtualscript, postHistoryInstructions, notes, chats, bias, sdData, ttsSpeech, voicevoxConfig, gptSoVitsConfig.url, backgroundHTML, chaId, creator, tags) found in `JSON.stringify` of mapping or record; off parts scenario/systemPrompt/creatorNotes absent from the record | char with canaries |
| T4 `the source character is deep-equal and frozen-safe before and after map and create` | S8 | guard | M17 red (deep-frozen input throws on mutation; `toEqual(structuredClone)` fails) | deep-frozen char |
| T5 `candidates: portrait, emotions, image assets; bad-key and not-image skipped; malformed entries ignored` | S2 | guard | M15/M21 red | char with mixed entries |
| T6 `normalizeStateName trims, strips controls, cuts at 64 without splitting a pair, rejects reserved; fallback and de-dup names` | S11 | guard | M20 red | strings |
| T7 `createAssistantRecord writes exactly v,id,presetId,name,persona,icon,states` | S10 | guard | M7/M8 red (extra `memory`, `credentials` on a cast draft; `memory` key present) | neighbours by `createAssistant` |
| T8 `createAssistantRecord refusals leave the container and list untouched` | S4,S13 | guard | M6/M19 red: container object, limit with unreadable entries, preset-gone, bad-key, bad-name, state-limit | records by `createAssistant` + v:9 entries |
| T9 `text-only create end to end` | S1 | guard | M22 red (load/save/lazy image import called when no images) | default deps undefined |
| T10 `skipped images do not block creation and are reported` | S2 | guard | M14/M15 red: unsupported header, oversize source (> SOURCE_MAX_BYTES), undecodable (fake decode null), missing (load null, load throws), bad-key (load never called) | testKit bytes |
| T11 `a save that fails mid-way leaves no record and no reference` | S3,S13 | guard | M3 red: save #2 throws; result `save-failed`; key #1 not in keep-set | fake save |
| T12 `the write re-reads the live list and preset after the saves` | S4 | guard | M4/M5/M6 red: inside save, (a) another assistant is created and survives, (b) list filled to MAX -> `limit`, (c) preset deleted -> `preset-gone`, (d) container replaced -> `container`, kept as stored | fake save hooks |
| T13 `cancel at each stage writes no record` | S5,S13 | guard | M1/M2 red: aborted before start (load not called), during load, during prepare (fake decode aborts), after save #1 (save #2 not called), after last save before write; all `aborted` | AbortController |
| T14 `two snapshots from one character get distinct ids and own records, sharing keys` | S6 | guard | M18 red: ids differ, are uuid v4, neither equals `chaId`; same icon key; renaming one leaves the other unchanged | one char, two presets |
| T15 `deleting the source keeps both snapshots and their keys in the keep-set` | S7 | guard | M23 red: remove char from `db.characters`; still-image keys and an animated GIF passthrough key equal to the source key stay in `getUncleanablesSync`; the char's other key leaves it (proves the walk ran) | standard three mocks as assistantImageKeepSet.test.ts |
| T16 `selection limits: 17 states state-limit, bad and duplicate names bad-name, before any load` | S11 | guard | M12/M13 red | selection literals |
| T17 `both new modules load without a window and start no load of image, asset, parser, CBS, script, trigger or plugin modules` | S12 | guard (node env, like utilityConversationNodeLoad.test.ts) | M16 red: factory counters for `assistantImages`, `globalApi.svelte`, `parser/parser.svelte`, `cbs`, `process/scripts`, `process/triggers`, `plugins/plugins.svelte` stay 0 after importing and mapping; `stores.svelte` mocked | node |

Neighbouring suites to run: `src/ts/process/utility/assistants/tests/`, `src/ts/manager/assistant*.test.ts`, `src/ts/storage/tests/assistantsDirty.svelte.test.ts`, `src/ts/storage/tests/store2/assistantImageKeepSet.test.ts`, `src/ts/storage/tests/store2/` (asset lists), `src/ts/drive/` tests naming assistants or binLeaveOut, `src/ts/characterMetaRefs.test.ts`, `src/ts/process/utility/tests/utilityConversationNodeLoad.test.ts`; then `pnpm check`.

## Mutants to kill
Each breaks one rule; run in scratch per ownership rules.
M1 drop the abort check before `createAssistantRecord` -> T13. M2 treat `aborted` from prepare as a skip -> T13. M3 treat a save throw as a skip -> T11. M4 capture the list before the awaits and assign `[...stale, record]` -> T12a. M5 check the preset only in the precheck -> T12c. M6 drop the container check in `createAssistantRecord` -> T8, T12d. M7 build the record by spreading the draft -> T7. M8 write `memory: false` -> T7. M9 default `scenario` on -> T1. M10 map `firstMessage` into persona -> T3. M11 pass persona text through `risuChatParser` -> T2. M12 cap at 17 -> T16. M13 allow duplicate names (last wins) -> T16. M14 return a refusal for an unsupported image -> T10. M15 call `load` on a non-key string / throw on null -> T10, T5. M16 static value import of `assistantImages` in the create module -> T17. M17 sort or trim the character's arrays in place -> T4. M18 use `chaId` or a fixed id -> T14. M19 count only readable entries for the limit -> T8. M20 cut a surrogate pair -> T6. M21 accept `mp3` assets as images -> T5. M22 load the image module for a text-only selection -> T9. M23 store images under a non-key form so the walk misses them -> T15.

## Risks and trade-offs
- Memory: prepare-all-before-save holds up to 17 prepared images (worst ~66 MiB with 16 animated 4 MiB states plus the icon) on a Note 9-class device. Alternative: prepare-then-save per image; ruling 4 permits the leftovers, so it is equally safe and caps memory at one image. Plan keeps the brief's order; Gate 1 may choose.
- Preview cost: `checkCharacterImage` decodes; a character with hundreds of emotion images is slow if the UI checks all. The UI session decides when to check (visible or selected only).
- A preview `ok` can still fail at create (decode differs); it becomes a reported skip.
- `prepareAssistantImage` is serialized globally; a long create delays a concurrent manager image pick (acceptable).
- Leftover unreferenced files after failure rely on the existing sweep (ruling 4); an imported-not-added character's assets are the UI session's concern (same sweep).
- `assistantModel` imports `stores.svelte`, which statically imports `process/scripts` and others; the no-execution guarantee is behavioural (T2) plus the direct-graph check (T17 with `stores.svelte` mocked), not a whole-graph absence.

## Premises
P1 Rulings 1-4 and design requirements: INHERITED FROM BRIEF (maintainer AskUserQuestion 2026-12-20; MC IDs to be recorded by the session). P2 store writer discipline and refusals: REOPENED assistantStore.ts:17-82. P3 image prep API/refusals and abort-after-save behaviour: REOPENED assistantImages.ts:205-296. P4 keep-set walk: REOPENED globalApi.svelte.ts:2319-2328, assetList.ts:234-239. P5 export exclusion: REOPENED backuplocal.ts:415-418, binAssetSelection.ts:16-17. P6 character field names/types: REOPENED database.svelte.ts:1589-1683. P7 `returnCharacter` gives a character whose assets are already saved: REOPENED characterCards.ts:1032-1036. P8 refusal text coverage: REOPENED assistantImageText.ts:38-72, assistantRefusalText.ts. P9 Node-load test pattern: REOPENED utilityConversationNodeLoad.test.ts. P10 assistantsDirty coverage of `assign`: INHERITED (file existence only). No sizing packet path was supplied; the brief served as it. Snapshot: worktree hvcreate at a443375b4, only untracked `Agents/mc/hvcreate.md`.

## Open items
1. Duplicate state names in a selection (OPEN PRODUCT QUESTION, error behaviour): recommend refusing the whole create as `bad-name` before any load (UI prevents it; mapping already proposes unique names); alternative last-wins.
2. Persona join (OPEN PRODUCT QUESTION): recommend plain `\n\n` join with no labels (labels would need copy in 8 locales); text is editable anyway.
3. Default selection (UI session, OPEN PRODUCT QUESTION): recommend portrait selected when `ok`, states unselected until the user picks; the engine returns no default flag beyond status.
4. UI text: refusals are worded by `assistantImagePickText`; skip reasons `missing` and `not-image` need new copy (and `bad-key` as a skip should not read as "save failed"), so the UI session adds en.ts keys with all 7 locales (MC-058). The engine adds none.
5. Gate 2 needs opus-reviewer (asset lifecycle, #2336 engine), per the issue.
6. Copy this file to the worktree path above (designer write denied).

Artifacts: this file only (scratch dir `C:\Users\yor42\AppData\Local\Temp\risu-2366-design`).

## R1 revision (Gate 1 round 1 [REJECT] F1, F2; orchestrator, supersedes A3 steps 2-4 and T11/T13/M1/M2 where they differ)
Maintainer-level rulings stay as in MC-13870/13871. Orchestrator decisions accepted by the reviewer: duplicate or invalid state names refuse the whole create as `bad-name` before any load; persona join is a plain blank-line join; default selection is the UI session's.

A3 create order (per image, one at a time, so peak memory is one source blob plus one prepared image):
1. Sync pre-checks as before (aborted, names, 16 cap, `precheckCreateAssistant`); no load yet.
2. For the icon, then each state in order: abort check (aborted -> return `aborted`); key not key-form -> skip `bad-key`; `load` null, empty, non-bytes or throwing -> skip `missing`; `prepareAssistantImage`; prepare result `aborted` -> RETURN `aborted` immediately; other refusal -> skip; abort check; `deps.image.save` (throw -> return `save-failed` with error); abort check; remember the new key. A skipped image never stops later images.
3. Abort check, then ONE synchronous `createAssistantRecord` (re-reads list and preset). Refusal returned as is.
A failure or cancel may leave 0..n saved files, all unreferenced (MC-13871). A cancel stops all later load, prepare and save calls.

Test rewrites: T11 save #2 throws -> result `save-failed`, key #1 exists in the fake store, absent from `getUncleanablesSync(DBState.db)`, list unchanged. T13 stages: before start (load not called); during load k; during prepare k (assert result `aborted`, no load/prepare/save for images after k, no record); after save k (no further load/prepare/save); after the last save before the write. M2 (aborted prepare treated as skip) is now non-equivalent because the mutant would go on to save and write: T13 must go red on it, and the run must show it. T10 adds an unsupported image between two good ones and asserts both good ones are saved. Added from the review (F5): key-form non-image bytes (`assets/<hash>.zip`) -> `unsupported`, nothing saved; load returning a Node Buffer works and a zero-length array is `missing`; `load` returning null after image 1 -> skip `missing`; same key chosen for icon and a state. Citation fix: store2 list is `storage/store2/lists/assetList.ts:238`. Memory trade-off section of Risks is void.

## R2 (Gate 1 round 2 [REJECT] F1, [EDITORIAL] F2; orchestrator)
M2 is dropped from the kill list: a real `aborted` from prepare implies the signal is aborted, so a later check returns `aborted` anyway. T13 instead adds a prepare double that returns `aborted` without firing the signal and asserts the create returns `aborted` with no further load/prepare/save and no record (guards the explicit branch). M1 (drop the abort check before `createAssistantRecord`) is killed by a T13 case where the last image is skipped because its load aborts the signal and returns null: no abort check then fires between the last image and the write. Gate 2 runs the mutants for real.
