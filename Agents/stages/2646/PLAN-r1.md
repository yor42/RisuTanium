STATUS: PLAN READY

# #2646 Iris v2 E7: copy-import of Iris history buckets, merged switched off. Stage plan, revision 1

## Summary
- Base: worktree `C:\Projects\RisuAI\.claude\worktrees\irise7`, origin/main 00b360957, read 2026-12-23. Authority: DESIGN.md (#2374, rev 6) sections 2, 8, 12, 16, 17; MC-14719, MC-15050, MC-15056 (irisv2-P7), MC-14716, MC-6896, MC-350; E2a/E2b handoffs.
- New `src/ts/iris/irisImport.ts` holds `IRIS_IMPORT_ENABLED: boolean = false`, a test-only switch seam, a single-flight pass and two triggers (boot after go-live, toggle success). Each readable bucket becomes one Hybrid conversation bound to `BUILTIN_IRIS_ID` with `importedFrom: <key>`, written in the same synchronous step as the root marker `irisHistoryImports[key] = {at}`.
- The pass never writes `iris_dialogues`. It is whole or nothing: no truncation and no delete-oldest. One notice per pass gives the waiting count.
- `recordTargetOf` gains the character-history branch. The display class is a pure helper; rendering belongs to UI-1.
- Root key per I9: deleted on `.bin` export (silently; resolution of the design's [U] below), kept by `.bin` import (all three files), excluded from settings-only `.rtb`, carried by full `.rtb`, dirty via the generic top-level effect.
- Drift from the design, all corrected here: `recordTargetOf` lives in `conversations/sideChat.ts` and takes a boolean today; `IRIS_STORE` lives in `drive/rtb/sideStoreConfig.ts`; the toggle hook is `builtinIrisReconcile.ts:irisToggled`; design §17 omits seven files this stage must touch.
- No product question is open. Three error-behaviour readings are applied from existing rulings and are flagged for Gate 1 under Open items. None needs a maintainer ask.

## Requirements and scope
In scope (DESIGN §12, MC-14719, MC-15056, MC-15050):
1. Read-only bucket reader and key lister in `irisDialogue.ts`. `loadIrisBucket` stays as it is, because the sheet still uses it until E8.
2. Line mapping, whole-or-nothing refusal, markers, re-import blocks, triggers, single flight and the per-pass notice.
3. `importedFrom` written once through `newConversationRecord`. Its reader, the target branch and the display-class helper.
4. Root key `irisHistoryImports`, handled per I9.
5. Three `en.ts` keys. The translator writes the other 7 locales (I8, MC-058).

Out of scope: any UI (History rows, labels: UI-1 #2647); switching on (E8 #2649); deleting the sheet or delete-all (E8, MC-14719); assistant memory rules for imported conversations, which stay as for any bound conversation (MC-15372 precedent; a Gate 2 read check, no change).

## Approach and stages
One PR, one coder, then a sequential test-warrior. The stages are commit-sized.

**S1 Model and reader (pure).**
- `conversationModel.ts`: typed `importedFrom?: unknown` member; `IMPORTED_FROM_KEY`.
- `readImportedFrom(record)` gives one of:
  - `{kind:'none'}` when the member is absent;
  - `{kind:'general'}` for exactly `IRIS_GENERAL_KEY`;
  - `{kind:'entry', id}` for `dialogue:<non-empty>`;
  - `{kind:'unreadable'}` for anything else.
  - The key literals are duplicated in the model, or imported from a DBState-free leaf; `irisDialogue.ts` pulls in `localforage` and `src/lang`, so the model must not import it (I7). The coder picks the leaf. Gate 2 checks that the node-side import graph is unchanged.
- `exemptFromCount` stays on presence (E2b), unchanged.
- `conversationStore.ts:newConversationRecord` gains an optional `importedFrom?: string`, written once and only when given. This mirrors the `sideChatOf` comment.

**S2 Target and display class.**
- `sideChat.ts:recordTargetOf(read, imported: ImportedFromRead)`:
  - a side-chat key decides first (unchanged);
  - an unreadable side-chat key gives none;
  - an `entry` import gives `{kind:'character', chaId:id}`;
  - a `general` or `unreadable` import gives none;
  - otherwise the result is `rule`.
- The group and orphan cases fall out of the existing `appDataReading.svelte.ts:appDataTargetOfChaId`, whose `listable` rejects groups, trashed holders and missing holders (verified at appDataReading.svelte.ts:31-36). The result is no target, as MC-14719 requires ("bound to no character").
- Call site `utilityConversation.svelte.ts:runSendWith`, at the `recordTargetOf(...)` pair: the saved branch passes `readImportedFrom(savedNow.record)` and the transient branch passes `{kind:'none'}`. An import is always a saved record.
- New pure `sideChat.ts:irisHistoryClassOf(conversation, slots)` gives:
  - `null` when the record is not imported;
  - `general`;
  - `group{id}` when the holder slot has type `group`;
  - `character{chaId}`;
  - `removed{chaId}` when no slot, trashed or not, holds the id (the `sideChatSubjectOf` rule, MC-15050);
  - `unreadable`.

**S3 Bucket reader** (`irisDialogue.ts`, read-only, never `setItem`, `removeItem` or `clear`):
- `irisBucketKeys()` returns `store().keys()` filtered to `IRIS_GENERAL_KEY` and `dialogue:<non-empty>`, sorted. `unreadable:*` and unknown keys are never listed.
- `readBucketForImport(key)` returns one of three results:
  - `{status:'lines', lines}` when the stored value is an array, every element passes `isIrisLine`, and every speaker is `You`, `Iris` or `Note` (plus intro lines that carry a `tip`);
  - `{status:'unreadable'}` otherwise, with no copy written;
  - `{status:'failed'}` when the read rejects.
- A missing value counts as `lines: []`.

**S4 Mapping** (`irisImport.ts:bucketTurns(lines, at, newId)`, pure):
- A line with `tip` (the intro) is dropped.
- Speaker mapping: `You` becomes user. `Iris` becomes assistant. `Note` becomes user with the text `[Note] <text>`, the `irisDialogue.ts:irisRequestWindow` rule.
- Consecutive lines of one role are merged with `'\n'`, the same rule.
- Order is kept. A leading assistant turn is kept: it can only follow a line cap that dropped its question, and the design rules out truncation. `anthropic.ts` inserts a `Start` user message before a leading assistant (anthropic.ts:298). A trailing user turn is kept and reads as interrupted (`isUtilityInterrupted`).
- Turn shapes: user turns are `{id, role:'user', content, at}`; assistant turns are `{id, role:'assistant', content, at, state:'done'}`. Ids come from the app's UUID helper, and `at` is the pass time.
- Zero turns (intro only, or empty) means no conversation and no marker. Nothing is written, and the next pass reads the bucket again.

**S5 Pass and commit order** (`irisImport.ts`).
- The switch is `importSwitchOn() = override ?? IRIS_IMPORT_ENABLED`. The seam `setIrisImportSwitchForTests(on: boolean | null)` exists only for tests; production never calls it. This is an injectable seam, not a source-text guard.
- Gate (G), checked at pass start and again after every await:
  - the switch is on;
  - `utilityAvailable()` holds;
  - `readAssistants(DBState.db.utilityAssistants)` has a readable `BUILTIN_IRIS_ID`;
  - `!restoreInProgress()`;
  - the save loop is neither stopped nor parked (`store2/saveLoop:isSaveLoopStopped` and `isSaveLoopParked`; do not import `utilityConversation.svelte.ts`);
  - `irisHistoryImports` is absent or a plain object. Any other container stops the pass and nothing is written (MC-350).
  - If G fails at the start, the pass returns `off` or `unavailable`. If G fails mid-pass, the pass stops with no notice. The next boot or toggle retries.
- Loop: for each key from `irisBucketKeys()`, one bucket at a time:
  1. Skip the key when it is marked: an own key in the map, or a readable conversation whose `readImportedFrom` names this key. Placeholders cannot be read; the map is the authority for them.
  2. `await readBucketForImport(key)`.
  3. The rest is one synchronous stretch with no await:
     - re-check G and the marker (a concurrent writer or restore);
     - map the lines to turns;
     - refuse when any turn exceeds `turnBudget(limits.turnBytes)`, when `conversationBytes(candidate) > limits.conversationBytes` (limit on), or when `totalSavedBytes() + bytes > limits.totalBytes` (limit on). Limits come from `readUtilityLimits(DBState.db)`;
     - otherwise `createConversation({id, record: newConversationRecord({mode:'hybrid', workspaceId:null, preset:null, firstText: language.utility.irisHistoryTitle, at, assistantId: BUILTIN_IRIS_ID, importedFrom:key}), turns})`. A refusal (`entry-full`, `too-many-pages`, `exists`) counts as waiting;
     - on success only, `DBState.db.irisHistoryImports = {...held, [key]: {at}}`. This is a new object, and unknown entries are kept.
  - No `sideChatOf` is ever written. No `deleteOldest` or `deletionCandidates` is called. No turn is cut: `storedAssistantTurn` and `boundAssistantTurn` are not used.
- Waiting count: refusals only. Unreadable, failed and zero-turn buckets do not count. At the end of the pass, `queueNotice(language.utility.irisHistoryWaiting(n))` runs once when n > 0.
- Single flight: a module-level promise. A trigger during a pass returns the running promise.
- Return value (for tests): `{kind:'off'|'unavailable'|'stopped'|'done', imported, waiting}`.
- No explicit save request is made. The generic dirty effect marks both keys, and the ordinary debounce saves them together. A kill before that save loses both, and the next pass imports again (no duplicate).

**S6 Triggers.**
- `irisImportAtBoot()` from `bootstrap.ts`, in the writable-page block after `saveDb()`, beside `scheduledRunsAtBoot`. It is guarded by `!isRunnerPage()` and called as `void import('./iris/irisImport').then(m => m.irisImportAtBoot()).catch(console.error)`.
  - It is not placed beside `builtinIrisAtBoot`, which runs before `loadedStore` and the first save, and is synchronous by contract (bootstrap.ts:524-530).
- `irisImportAfterSeed()` from `builtinIrisReconcile.ts:irisToggled(true)` when the reconcile result is `seeded`, `repaired` or `present`, through the same dynamic import (E2a's node-env import graph finding S1: no static import of localforage or `globalApi` into that module).

**S7 Root key per I9.**
- `database.svelte.ts`: `irisHistoryImports?: { [bucketKey: string]: { at: number } }`.
- `backuplocal.ts`: `delete plain.irisHistoryImports` beside `sideChatAssistantId`, with no new leave-out line (see the leave-out resolution below).
- `.bin` import keep-list, the `pageAssistants` pattern:
  - `storeImport.ts`: a new `pageIrisHistoryImports(db)`, the destructure, and both request objects (stream and whole);
  - `importTree.ts`: the `ImportRequest` field, the `applyImportOverlay` Pick and body (delete, then set from the request), and the `prepareImport` Pick;
  - `importStream.ts`: the `StreamPrepareRequest` Pick.
- `settingsFields.ts`: `EXCLUDED_BY_NAME` gains the key beside `utilityConversations`.
- Full `.rtb`: carried by the generic config root, with no change (premise P9).
- Dirty tracking: the generic top-level effect (premise P8).

**Leave-out resolution (the design's [U]).**
- Today the `irisHistory` entry depends only on `irisDialogue.ts:irisHistoryPresent()` (backuplocal.ts:1460, binLeaveOut.ts:133). With only the map present, no entry is listed.
- The plan keeps that behaviour. The map holds no user content, only bucket keys and times. The conversations it marks are named by the `utilityConversations` entry, and the buckets by the `irisHistory` entry while the store holds them. That is the `defaultUtilityAssistantId`/`sideChatAssistantId` precedent (silent pointer drop, backuplocal.ts:424-428).
- Pinned by T18b. Gate 1 checks this (Open item O1).

## Expected files
App code (coder):
- `src/ts/iris/irisImport.ts` (new)
- `src/ts/iris/irisDialogue.ts`
- `src/ts/process/utility/conversations/conversationModel.ts`
- `src/ts/process/utility/conversations/conversationStore.ts`
- `src/ts/process/utility/conversations/sideChat.ts`
- `src/ts/process/utility/utilityConversation.svelte.ts` (one call site)
- `src/ts/process/utility/assistants/builtinIrisReconcile.ts`
- `src/ts/bootstrap.ts`
- `src/ts/storage/database.svelte.ts`
- `src/ts/drive/storeImport.ts`
- `src/ts/storage/store2/legacy/importTree.ts`
- `src/ts/storage/store2/legacy/importStream.ts`
- `src/ts/drive/rtb/settingsFields.ts`
- `src/ts/drive/backuplocal.ts`
- `src/lang/en.ts`

Locales (translator): the 7 non-English files under `src/lang/`.

Tests, coder:
- `src/ts/iris/tests/irisImport.test.ts` (new)
- `src/ts/iris/tests/irisImportTrigger.svelte.test.ts` (new)
- `src/ts/iris/tests/irisDialogue.test.ts`
- `src/ts/process/utility/conversations/tests/sideChat.test.ts`: its `recordTargetOf` row moves to the new signature
- `src/ts/process/utility/tests/sideChatTarget.svelte.test.ts`
- `src/ts/process/utility/tests/sideChatSend.svelte.test.ts`

Tests, test-warrior, after the coder hands back:
- `src/ts/drive/tests/binImportAssistants.svelte.test.ts`: its whole/stream arm harness and arm agreement
- `src/ts/drive/tests/exportIrisHistory.svelte.test.ts`
- `src/ts/drive/tests/rtb/settingsExcludesIrisHistoryImports.test.ts` (new)
- `src/ts/drive/tests/rtb/rtbIrisHistoryImports.test.ts` (new; the stand-ins of `rtbBuiltinIrisRestore.test.ts`)
- `src/ts/storage/tests/store2/assistantsKind.test.ts`
- `src/ts/storage/tests/assistantsDirty.svelte.test.ts`

Ownership: one application writer at a time per checkout (coder, then test-warrior, then translator on the 7 locale files only). Serialize-on-merge (§16) for `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`, `utilityConversation.svelte.ts` and `src/lang/*`. Rebase on any of E5/E6 that merges first.

## Invariants and compatibility
- I5 / MC-350:
  - The iris store is never written by the pass (T1, T7).
  - An unreadable map container is never overwritten (T16).
  - New members are open JSON. The map entries are presence markers: any own key blocks, whatever its value, so no `v` field is needed. This deviates from I5's `v:1` wording and follows the design's own §12 shape.
  - Older builds read both members as unknown config and record keys and keep them (T17).
- MC-14719:
  - Unreadable buckets are not imported and are kept with their copy.
  - General and group imports are unbound.
  - The old store stays in `.rtb` (the `side.iris` kind is unchanged).
- MC-15056 and MC-14716: an import never writes `sideChatOf` and never touches an existing side chat (T2, T9). Character imports are targeted (T10).
- MC-15050: imports are exempt from the count and never offered for deletion; total size counts them (existing E2b code; T3d).
- I6: both root assignments go through `DBState.db`.
- I9: export delete, keep-list, excluded list, full `.rtb` (T5, T6, T18).
- I7: `irisImport.ts` is loaded by dynamic import only.
- I8: locales (localeParity).
- MC-175/223/774: upstream → fork `.bin` keeps the page's map and conversations. Fork → upstream drops a fork-only bookkeeping key silently (O1).
- Pair rule: the map never survives where the marked conversations do not, except after a user delete. Every transfer path below moves both or neither:
  - `.bin` import keeps both;
  - the boot import drops both (the `prepareImport` no-carry path);
  - full `.rtb` carries both;
  - settings-only `.rtb` carries neither.

## Acceptance scenarios
- A1: the merged switch is off. Boot and toggle read nothing and write nothing.
- A2: with the switch on, each readable bucket becomes exactly one conversation with the right shape, turns, title and display class. The store is unchanged.
- A3: an over-limit bucket is refused whole, nothing else changes, and one notice is queued. A later pass with room imports it.
- A4: re-import is blocked by either marker, including after the user deletes the conversation, and including a marker written during the read.
- A5: an unreadable bucket, an unknown speaker, or an `unreadable:*` key is skipped and kept, with no copy written.
- A6: transfer: the map is dropped by `.bin` export, kept by `.bin` import (both arms), excluded by settings-only `.rtb`, and carried by full `.rtb`.
- A7: a character history targets its character; group, general and orphan imports target nothing.
- A8: a toggle seed runs the pass without a reboot. Concurrent triggers run one pass.
- A9: a crash cannot separate a conversation from its marker.

## Required tests
Pre-fix base: origin/main 00b360957. Every R row with a base expectation is DESIGNED, NOT DEMONSTRATED until the coder shows the red. "Mutant-only" marks new behaviour with no base form: its red is the named mutant. Fixtures are synthetic and buckets are written as `saveIrisLines` writes them (MC-329).

| id | scenario | class | pre-fix base / expected failure | fixture, file |
|---|---|---|---|---|
| T1 | A pass leaves `iris_dialogues` identical (deep-equal values and key set); `setItem`, `removeItem` and `clear` are never called | C | - | localforage instance stand-in with spies; `irisImport.test.ts` |
| T2 | general, group, character and orphan buckets each give one conversation: `assistantId` built-in, `mode:'hybrid'`, `importedFrom` key, no `sideChatOf`, localized title, exact turns; `irisHistoryClassOf` gives general/group/character/removed | R mutant-only | - | slots with one character, one group; four buckets; `irisImport.test.ts` |
| T3a | merged turn over `turnBytes` 16 KiB: refused, no conversation, no marker, other conversations byte-equal, notice(1); raise the limit, pass again, imported | R mutant-only | - | `utilityHistoryLimits.turnBytes` 16384 |
| T3b | conversation over `conversationBytes` 64 KiB with every turn under budget: refused | R mutant-only | - | many 10 KiB turns |
| T3c | total full (`totalBytes` 1 MiB, ordinary conversations near it): refused, no ordinary conversation deleted | R mutant-only | - | records from `newConversationRecord` |
| T3d | `count` 1 with one ordinary conversation: import succeeds, nothing deleted, `nonExemptReadableCount` stays 1 | C | passes on any build with E2b's exemption | - |
| T3e | `createConversation` refuses (`setConversationWriterParams` with tiny `maxPages`): no marker, waiting counted | R mutant-only | - | writer params |
| T4a | marker in the map, conversation deleted: second pass imports nothing | R mutant-only | - | - |
| T4b | no map entry, conversation with `importedFrom` present: no import | R mutant-only | - | hand-built record via `newConversationRecord` |
| T5a | `.bin` import keeps the page's map by value and keeps the imported conversation; a later pass imports nothing | R | DESIGNED, NOT DEMONSTRATED: on base the root comes from the file, which lacks the key, so `stored.irisHistoryImports` is undefined | file is a block-format save of a profile without the key: what the real exporter writes (T18a proves the exporter drops it); both arms; `binImportAssistants.svelte.test.ts` |
| T5b | the file carries its own map (older fork build): dropped; a non-object page container survives verbatim | R | DESIGNED, NOT DEMONSTRATED: base keeps the file's map | same harness |
| T6a | `EXCLUDED_FIELDS` contains the key; `SETTINGS_FIELDS` does not | R (list membership) / C (allowlist) | on base the exclusion assert fails | `settingsExcludesIrisHistoryImports.test.ts` |
| T6b | settings-only records built over a db with the map carry neither key nor marker text; `allowedDbKeys` lacks it | C | passes before and after | real `buildSettingsRecords`; `allowedDbKeys` per `settingsExcludesAssistants.test.ts` |
| T6c | full `.rtb` written by real `writeRtb`, restored by `planRestore`/`commitRestore`: map and imported conversation both present | C | passes before and after (generic config) | `rtbIrisHistoryImports.test.ts` |
| T7 | bucket as a non-array, with a bad element, and with an unknown speaker; plus an `unreadable:x` key: none imported, no `unreadable:` copy written, store unchanged, waiting 0 | R mutant-only | - | `irisImport.test.ts`; reader rows in `irisDialogue.test.ts` |
| T8 | `IRIS_IMPORT_ENABLED === false` (value assert); with no override `irisImportAtBoot` and `irisImportAfterSeed` return `off`, never call `keys()`, write nothing | C (merged-state guard; E8 flips it) | module absent on base | `irisImport.test.ts` |
| T9 | an existing general side chat with the built-in (created by a real first send through `runSendWith`), then import of `current_dialogue`: exactly one record with `sideChatOf {k:'general'}`, byte-equal; `findSideChat` returns it; the import is separate | R mutant-only | - | `sideChatSend.svelte.test.ts` harness |
| T10 | imported `dialogue:X` sent with Y selected: target X; X trashed: none; `dialogue:<group>` and `current_dialogue` with Y selected: none | R | DESIGNED, NOT DEMONSTRATED: on base `recordTargetOf` gives none for any `importedFrom`, so "target is X" fails | `sideChatTarget.svelte.test.ts` `openSaved` |
| T11 | switch on (seam): `irisToggled(true)` on a profile without the built-in seeds, then the pass imports with no boot call | R mutant-only | - | `irisImportTrigger.svelte.test.ts` (E2a's builtinIris test stand-ins) |
| T12 | the conversation and the marker land with no await between: a microtask queued from a set-trap on `utilityConversations` sees the marker already present | R mutant-only | - | Proxy over the `DBState.db` stand-in |
| T13 | two overlapping triggers: one `keys()` call, one conversation per key | R mutant-only | - | deferred `getItem` |
| T14 | a marker written while a bucket read is pending: no conversation for that key | R mutant-only | - | deferred `getItem` |
| T15 | gates: built-in absent or unreadable, `utilityAvailable` false, save loop stopped: no pass; restore starting during a read: no write, no notice | R mutant-only | - | mocks of `restoreInProgress`, `saveLoop`, `utilityAvailable` |
| T16 | map container is a string or array: nothing written, container byte-equal | R mutant-only | - | - |
| T17 | store2 encode/assemble round trip of the map and of a record `importedFrom`, verbatim, `manifest.req` unchanged | C | passes before and after | `assistantsKind.test.ts` |
| T18a | real `SaveLocalBackup` `.bin`: written db has no `irisHistoryImports`; the page keeps it; nothing asked for it | R | DESIGNED, NOT DEMONSTRATED: base writes the key into the file | `exportIrisHistory.svelte.test.ts` |
| T18b | only the map present (empty store): no `irisHistory` summary entry | C | passes before and after | same file |
| T19 | assigning the map marks the page dirty through `registerDbChangeEffects` | C | passes before and after (generic effect) | `assistantsDirty.svelte.test.ts` |
| T21 | `bucketTurns`: intro dropped, merge with `\n`, `[Note] ` prefix, leading assistant kept, trailing user kept, `state:'done'` | R mutant-only | - | `irisImport.test.ts` |
| T22 | one notice per pass with the refused count; none at 0; unreadable/zero-turn not counted | R mutant-only | - | `queueNotice` spy |
| T23 | `readImportedFrom` and `newConversationRecord` with `importedFrom` (written only when given, as a string); `recordTargetOf` table incl. side-chat-first precedence | R mutant-only | - | `sideChat.test.ts` |

Targeted run:
- tests: `src/ts/iris`, `src/ts/process/utility`, `src/ts/drive`, `src/ts/storage/tests`, `src/lang`;
- `pnpm check`;
- Node `vitest.mjs` in scratch copies (no pnpm through a junction).

## Mutants to kill
Each mutant breaks one rule. The named test must fail.

| id | mutant | killed by |
|---|---|---|
| M1 | check only the root marker | T4b |
| M2 | check only `importedFrom` | T4a |
| M3 | `await` (or `yieldToEventLoop`) between `createConversation` and the map assign | T12 |
| M4 | cut the over-budget turn instead of refusing | T3a |
| M5 | call `deleteOldest(deletionCandidates(...))` on a total-size refusal | T3c |
| M6a | drop `pageIrisHistoryImports` from `storeImport.ts` | T5a |
| M6b | drop the delete in `applyImportOverlay` | T5b |
| M7 | read through `loadIrisBucket` | T7 (copy key written) and T1 |
| M8 | write `sideChatOf: {k:'general'}` on the general import | T2, T9 |
| M9 | `recordTargetOf` returns `rule` for imports | T10 |
| M9b | it returns `none` for `entry` | T10 |
| M10 | no toggle trigger (boot only) | T11 |
| M11 | `IRIS_IMPORT_ENABLED = true` | T8 |
| M12 | triggers skip the switch check | T8 |
| M13 | drop the `EXCLUDED_BY_NAME` entry | T6a |
| M14 | drop `delete plain.irisHistoryImports` | T18a |
| M15 | an unreadable container read as `{}` and overwritten | T16 |
| M16 | no G re-check after the read | T15 (restore case) |
| M17 | marker checked only before the read | T14 |
| M18 | single flight removed | T13 |
| M19 | intro kept, or leading assistant dropped, or no merge | T21 |
| M20 | `Note` sent without `[Note] ` | T21 |
| M21 | unknown speaker imported | T7 |
| M22 | a notice per bucket, or unreadable buckets counted | T22 |
| M23 | `exemptFromCount` ignores `importedFrom` | T3d (count 1 asks to delete) |
| M24 | built-in readability gate removed | T15 |
| M25 | marker assigned before a refused `createConversation` | T3e |

## Risks and trade-offs
- After E8 the notice repeats on every boot while a bucket waits. That is the design's "one notice per pass", accepted.
- A leading assistant turn on a Google model: `google.ts` has no leading-model fix like `anthropic.ts` [U]. It occurs only for a cap-trimmed bucket, so the risk is low. A diagnostic (D) request-build check is optional. If the request is refused, the user sees the ordinary send error and no data is affected.
- Intro-only buckets are read again on every pass. That is cheap, and no marker is invented for them.
- The title is stored in the import-time language. The display class is computed at display time, and UI-1 may show it instead.
- Scale: at most one conversation per bucket, and buckets are at most one per character, group or general. The total-size limit bounds them.

## Failure scenarios and changed contracts (Gate 2, opus-reviewer)
Changed contracts:
- Persisted format: new root key; record member `importedFrom` now written.
- Commit order: conversation and marker in one synchronous step.
- Migration: a one-way copy from `side.iris` that keeps its source.
- `.bin` import keep-list, settings-only exclusion and `.bin` export delete.

| scenario | guarded by |
|---|---|
| F1 (S16) crash between the two writes | T12 |
| F2 re-import after a user delete | T4a |
| F3 re-import after `.bin` import | T5a |
| F4 settings restore marks unimported buckets | T6 |
| F5 store written | T1, T7 |
| F6 truncation | T3a |
| F7 delete-oldest | T3c |
| F8 side chat created or rewritten | T2, T9 |
| F9 wrong target | T10 |
| F10 switch on at merge | T8 |
| F11 container overwrite | T16 |
| F12 write during restore | T15 |
| F13 map leaks into `.bin` | T18a |
| F14 older-build loss | T17 |

## Premises
- P1 REOPENED: bucket keys, `IRIS_GENERAL_KEY`, prefixes, `isIrisLine`, and `loadIrisBucket` writing `unreadable:<key>` (`irisDialogue.ts:100-124`). Writers use only `You`, `Iris` and `Note` (`irisSession.svelte.ts:371,410,561`). The intro is the only line with a `tip` (`irisDialogue.ts:53-57`). `IRIS_STORE` is in `drive/rtb/sideStoreConfig.ts:14` (drift).
- P2 REOPENED: `recordTargetOf(read, importedFromPresent)` lives in `conversations/sideChat.ts:84-92`, and the call site is `runSendWith` (utilityConversation.svelte.ts:1878-1897). `appDataTargetOfChaId` uses `listable` (appDataReading.svelte.ts:32-36).
- P3 REOPENED: `exemptFromCount` covers `importedFrom` (conversationModel.ts:177-179). `deletionCandidates` and `nonExemptReadableCount` exclude exempt records (conversationStore.ts:111-136).
- P4 REOPENED: `createConversation` is `addWhole`, which takes a whole conversation and refuses `entry-full`, `too-many-pages` and `exists` (conversationStore.ts:333-363). Limits come from `readUtilityLimits` (conversationLimits.ts:58-73); `turnBudget` is in conversationModel.ts:379.
- P5 REOPENED: `reconcileBuiltinIris` and `irisToggled` (builtinIrisReconcile.ts:35-109). `builtinIrisAtBoot` runs before `loadedStore` (bootstrap.ts:524-530). The post-`saveDb` async block is at bootstrap.ts:595-662.
- P6 REOPENED: keep-list sites: storeImport.ts:847-848, 957, 1010, 1050; importTree.ts:123, 305, 366-382, 518; importStream.ts:67. The page's `utilityConversations` are kept by the `.bin` import (importTree.ts:317-322).
- P7 REOPENED: export deletes (backuplocal.ts:424-428); the leave-out flow (backuplocal.ts:1460, 1471; binLeaveOut.ts:133); `EXCLUDED_BY_NAME` (settingsFields.ts:207-249).
- P8 REOPENED: the generic top-level effect deep-snapshots every root key except six (dbChangeEffects.svelte.ts:323-342).
- P9 INHERITED FROM SIZING (E2b handoff, assistantsKind T30): the store2 config root and full `.rtb` carry unknown root keys verbatim with no req token. T17 and T6c re-pin it.
- P10 REOPENED: `anthropic.ts:298` inserts `Start` before a leading non-user message. INHERITED: `google.ts` behaviour [U].
- P11 INHERITED FROM SIZING: the list order equals creation order across load paths (E2b plan premise, Gate 1 accepted).

## Open items
- O1 (Gate 1, not a product question): the map is deleted silently on `.bin` export, and no `irisHistory` line appears when the map is the only Iris data. Rationale: bookkeeping without user content; the precedent is the `sideChatAssistantId` and `defaultUtilityAssistantId` silent drops; the conversations and buckets are named by their own entries. If Gate 1 reads AGENTS.md's naming rule as covering it, the alternative is that `irisHistory` is also true when the map has an entry. That costs one input line and makes T18b R.
- O2 (Gate 1): a bucket with a speaker outside `You`/`Iris`/`Note` is treated as not fully readable (skipped and kept), applying MC-14719 and MC-350 instead of dropping lines. No build ever wrote one (P1).
- O3 (Gate 1): a leading Iris line is kept as a leading assistant turn (the design's no-truncation rule) rather than dropped by the `irisRequestWindow` start rule.
- O4: locale keys, all under `language.utility`. The other 7 are the translator's.
  - `irisHistoryTitle`: "Iris history"
  - `irisHistoryRemovedCharacter`: "Iris history of a removed character". No E7 call site; added for UI-1, as E2b added `sideChatRemovedCharacter`.
  - `irisHistoryWaiting(count)`, two branches:
    - count 1: "An Iris conversation doesn't fit your saved-conversation limits and wasn't added to History. Raise the limits or delete saved conversations to add it on the next start."
    - otherwise: `${count} Iris conversations don't fit your saved-conversation limits and weren't added to History. Raise the limits or delete saved conversations to add them on the next start.`
- O5: E8's plan inherits T8, flipped, as its R row (DESIGN §13).
- Artifacts: this file only. No repository writes and no scratch files.
