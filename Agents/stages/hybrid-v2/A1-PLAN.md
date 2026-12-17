STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# A1 plan: persistent Hybrid assistant data and lifecycle (#2160)

Intended path `.claude/worktrees/assist2160/Agents/stages/hybrid-v2/A1-PLAN.md`. The repository write was denied by the ownership hook because this designer has no grant, so the plan is at this scratch path. The Orchestrator copies it into place.

Base `origin/main b51df35f1`. `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`. Line ranges were verified at that base.

## Summary
- Two config-root fields, `utilityAssistants` (open-JSON records `{v:1,id,presetId,name?,memory?}`) and `defaultUtilityAssistantId`. No manifest key, no REQ token, no codec change. One optional record extra, `assistantId`, written once by `newConversationRecord` for Hybrid only.
- A pure lifecycle module (create, rename, repoint, duplicate, set/clear default, resolve). A delete with an ordered step registry that D1 grants and B1 memory register into later.
- Binding lives in the open state next to `workspaceId` and locks with the same predicate. Orphan or malformed bindings open read-only (new tier `'assistant'`). A missing preset refuses the send as `preset-gone` until repointed.
- Backups: settings-only `.rtb` excludes both keys. The `.bin` export deletes both and names the list (the default id is not named). `.bin` import keeps the page's list and default id, following the `slashCommands` template `ced4a8110`.
- UI: one read-only banner branch in `UtilityScreen.svelte`, because otherwise an orphan shows "newer version". There is no editor or Home UI (A2).
- 8 new `en.ts` keys plus 7 locales.
- Five open product questions (Q1 to Q5). Q1 and Q2 block stages S2 and S3 respectively.

## Requirements and scope
In: everything in issue #2160's A1 paragraph and the brief (open-JSON list, default id, write-once `assistantId`, identity lock, rename/model change keep identity, duplicate gets a fresh id, presets may be shared, missing-preset repair before send, orphan resolution by exact id only, delete hook contract, settings-only exclusion, `.bin` delete plus named warning, `.bin` import plumbing, existing chats stay unbound, MC-350 load in place).
Out: Home UI, picker, Set/Clear-default buttons (A2), startup resume (A3), grants (D1), memory (B1), any assistant editor. Home rows (`src/lib/UI/Home/homeHybrid.ts:25`) do not mark orphans; that is an A2 leftover.

Minimal UI decision: none beyond the banner. A1 functions have no UI caller, so tests drive them. The banner is required: `src/lib/Utility/UtilityScreen.svelte:453-457` shows `readOnlyNewer` for every non-null `readOnly` that is not the workspace case, so a new `'assistant'` tier would show a false message.

## Approach and stages
S1, data and lifecycle. New `src/ts/process/utility/assistants/assistantModel.ts`, pure with no UC import:
- `UtilityAssistantRecord {v:1; id:string; presetId:string; name?:string; memory?:boolean; [extra:string]:unknown}`.
- `readAssistants(stored: unknown): AssistantView[]`. It never throws and never writes. A record is readable when it is an object with `v===1`, a non-empty string `id` and a non-empty string `presetId`. A non-string `name` reads as none and a non-boolean `memory` reads as false; both are kept as stored. For a repeated id the first readable record wins and later ones read as unreadable. A container that is not an array gives no views.
- `findAssistant(id)`: exact id among readable views, else undefined. Nothing ever resolves by name, preset or position.
- `defaultAssistant()`: a non-string or unknown stored id reads as none and is never rewritten.

New `assistantStore.ts`, the writer:
- Every write builds a new list and assigns `DBState.db.utilityAssistants` whole, with no `await` between read and assign, mirroring `src/ts/process/customCommands.ts:278-371`.
- Calls: `createAssistant({presetId,name?})` (the preset must exist; id from `uuid` v4), `renameAssistant(id,name)` (`''` deletes the key), `setAssistantPreset(id,presetId)` (repair or repoint, identity kept), `duplicateAssistant(id,name?)`, `setDefaultAssistant(id)`, `clearDefaultAssistant()` (`delete`, never `undefined`).
- `duplicateAssistant` gives a fresh id and copies only `v`, `presetId`, `name` and `memory`. Extras are not copied, because they may carry identity-scoped data from a later build.
- Refusals: `'container'` (a non-array value is never overwritten), `'absent'`, `'unreadable'`, `'preset-gone'`, `'limit'` (Q4).
- Edits spread the live record, so unknown keys survive.
- `Database` in `src/ts/storage/database.svelte.ts` gains both optional fields with doc comments in the style of `slashCommands` (`:989-994`).

S2, binding (blocked on Q1):
- `conversations/conversationModel.ts:90-103`: add `assistantId?: unknown`, plus `readAssistantBinding(record)` returning `{kind:'none'}` when the key is absent, `{kind:'bound',id}` for a non-empty string, `{kind:'unreadable'}` otherwise.
- `conversations/conversationStore.ts:219-228`: `newConversationRecord` accepts `assistantId?: string|null` and writes the key only when it is a string. The record spreads in `appendUserTurn` (`:327-347`), `settleAssistantTurn` (`:350-371`), `writeRecordField` (`:384-396`) and `continueCapped` (`:405-432`) are unchanged; tests pin them.
- UC state (`:132-176`, `:191-212`): add `assistantId: string|null`, reset in `clearOpenConversation` (`:880-905`).
- `setUtilityAssistant(id|null)` is refused when `isUtilityWorkspaceLocked()` (`:349-351`), when the mode is not `'hybrid'`, or when a non-null id is not a readable assistant. `setUtilityMode` (`:379-392`) clears `assistantId` when leaving hybrid.
- Both record sites pass `assistantId: mode==='hybrid' ? utilityConversation.assistantId : null`: `openAsConversation` (`:954-969`, also used by the estimate at `:1058`) and `runSend` (`:1184-1188`). They are the only callers (grep).
- `prepareSend` (`:998-1006`), when bound: the binding must resolve to a readable assistant that accepts work (otherwise refused `read-only`). Its `presetId` replaces the argument (Q1). A missing preset gives the existing `preset-gone` refusal and message.
- `runSend`'s no-wait stale check (`:1154-1159`) also requires the bound id to still accept work. Otherwise it returns `stale`, so no record is ever created or appended under a vanished or deleting id.
- `openUtilityConversation` (`:1846-1868`) reads the binding, sets `assistantId`, and sets `readOnly='assistant'` for unreadable or unresolved bindings (after the record tiers, before `'workspace'`). It never writes the record.
- `UtilityReadOnly` (`:124`) gains `'assistant'`.
- `UtilityScreen.svelte:453-457` gets an `{:else if utilityConversation.readOnly === 'assistant'}` banner (`data-testid="utility-readonly-assistant"`, `utility.readOnlyAssistantGone`).
- `restoreUtilitySelection` (`:225-243`) is unchanged. MC-3820 and MC-8400 hold: the choice stays session-only and refilled from the newest record's preset. The stored default is a separate field. MC-7885 holds: persona is still read from the preset at each send. Identity is locked; the preset is not.

S3, delete contract (blocked on Q2). New `assistants/assistantLifecycle.ts`:
- `registerAssistantDeleteStep({key, order, describe(view): string|null, invalidate(id): void, remove(id): Promise<void>|void}): () => void`. A duplicate `key` or `order` throws. Order bands are reserved: D1 grants 100, B1 memory 200. Test seam: `resetAssistantDeleteSteps()`.
- `assistantAcceptsWork(id)`: readable and not in the in-memory `deleting` set. Registrants must check it synchronously before any late write.
- `deleteAssistant(id, confirm)` runs in order:
  1. Resolve the id; return `absent`, or `busy` if it is already deleting.
  2. Build `AssistantDeleteInfo {name, isDefault, conversations (bound readable count), running, lines (each step's describe, in order)}`.
  3. `await confirm(info)`. This is the only wait before step 6. Decline does nothing.
  4. Re-resolve (`absent` if gone).
  5. Synchronously: add to `deleting`; run UC `invalidateAssistantWork(id)`, which stops a bound open run via `stopUtility` (`:1631`) and sets `readOnly='assistant'`; then each step's `invalidate` in order.
  6. Await each step's `remove` in order. On the first throw, clear `deleting` and return `{ok:false, failed:key}`; the record and the default stay (Q2).
  7. Synchronously: assign the list without the record, delete the default key if it is equal, clear `deleting`, return `{ok:true}`.
  Conversations are never touched (raw history kept; bound ones become read-only orphans).
- `assistantDeleteConfirmText(info)` composes the en strings (Q3). The module dependency runs one way: lifecycle imports UC; UC imports only `assistantModel`.

S4, backups (the `ced4a8110` pattern):
- `src/ts/drive/rtb/settingsFields.ts:215-216`: add both keys to `EXCLUDED_BY_NAME` (`satisfies keyof StoredDatabase` needs S1's type first).
- `src/ts/drive/backuplocal.ts`:
  - Export: after `:404-406`, `delete plain.utilityAssistants` and `delete plain.defaultUtilityAssistantId`.
  - Leave-out: `assistantsLeftOut(db)` mirrors `:1236-1251`, with labels by Q5.
  - Per-kind prompt: `confirmOmitAssistants` mirrors `:1253-1267`.
  - Chain and summary: add to `:1366` and `:1371`. Update the "fifteen per-kind prompts" comment at `:1338`.
  - The default id is never named.
- `src/ts/drive/binLeaveOut.ts`: kind `{kind:'utilityAssistants',count,unreadable,names}` after `slashCommands` (`:39`, `:66`, `:127-129`).
- `src/ts/setting/dataLeaveOutSheet.ts:112-115,153`: add the cases.
- `src/ts/drive/storeImport.ts`: `pageAssistants(db)` returning both values via `toPlainJson`, next to `:815-823`; the calls at `:907,956,996`.
- `src/ts/storage/store2/legacy/importTree.ts:110,285,322-326,452` and `importStream.ts:67`: add both keys. The file's own keys are deleted and the page's values are set verbatim.
- Bound conversations are already kept by the page overlay (`importTree.ts:295-302`). Task presets are kept at `:287-290`, so no orphan appears.

S5, strings: en first, then the 7 locales by the translator role (MC-058), plus `localeParity`.

## Expected files
- New source: `src/ts/process/utility/assistants/{assistantModel,assistantStore,assistantLifecycle}.ts`.
- Changed source: `database.svelte.ts`, `conversationModel.ts`, `conversationStore.ts`, UC, `UtilityScreen.svelte`, `settingsFields.ts`, `backuplocal.ts`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts`. That is 15 non-locale files.
- Locales: `src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts` (8).
- Existing tests that change: `src/ts/drive/tests/binLeaveOut.test.ts:37-38` (kind order), `src/ts/setting/dataLeaveOutSheet.test.ts`, `src/lang/conversationStrings.test.ts:35-36`.
- New tests are listed under Required tests.

en keys (8):
- `settingsShellDataLeaveOutAssistants(count, unreadable)` and `settingsShellDataKindAssistants` (beside `en.ts:412-430`).
- `backupAssistantsConfirm(what, names, more)` (beside `:4879-4880`).
- `utility.readOnlyAssistantGone` (beside `:6187-6188`).
- `utility.assistantDeleteConfirm(name)`, `utility.assistantDeleteDefault`, `utility.assistantDeleteHistory(count)`, `utility.assistantDeleteRunning`.
- Wording goes through the `ui-copy` skill. The user-facing noun is "Hybrid assistant", to avoid the Iris "assistant" naming trap (sizing section 0 item 4).

## Invariants and compatibility
- I1 (persisted shape): both keys are config-root fields (not in `CONFIG_PARTITIONED_FIELDS`, `src/ts/storage/store2/codec/bodies.ts:14-16`). `configOf` rebuilds config from the whole db every pass (`codec/split.ts:2009-2027`, `:63-74`). Unknown keys, unreadable records, non-array containers and non-string default ids are kept and never rebuilt or normalized on load.
- I2 (dirty tracking): the generic top-level effect deep-snapshots every key except six named ones (`src/ts/storage/dbChangeEffects.svelte.ts:323-342`), so whole assignment, element replacement and key delete all mark the change. No partition narrows it; precedent is `themePackDirty.svelte.test.ts` T2-10a, which covers key add and delete. The writes are debounced; there is no immediate save.
- I3 (write once): `assistantId` is written only by `newConversationRecord`, only for Hybrid, only when bound. No writer adds, changes or removes it afterwards, opening never writes, and no migration binds old chats (no silent ingestion).
- I4 (exact id): resolution uses the exact id among readable records. Name, preset, position or the default never substitute for it. A UUID v4 is never reissued.
- I5 (commit points): a send never writes under an id that does not accept work at the write instant. A delete removes the record only after every registered `remove` succeeded.
- I6 (compatibility): MC-350, no format, unit or REQ change. Absent keys stay absent and readers never write. Android and web are untouched, and the Hybrid gate (`src/lib/Utility/utilityGate.ts:12`) is unchanged. MC-774 and MC-223: the `.bin` drops both keys, names the list before export, and declining writes nothing. MC-175: an upstream `.bin` has no assistant data, and the page's values are kept. There is no downgrade support (MC-350 "Auto migrate, no downgrade"), so no record `req` token is added.

## Acceptance scenarios
- A1 Lenient read and kept-as-stored writes.
- A2 Create, rename, repoint and duplicate keep or issue identities correctly; two assistants can share a preset.
- A3 A Hybrid first send writes `assistantId`. Utility and unbound sends do not.
- A4 Lock: no rebinding after the first turn, preparing or a live run. Later sends, settle, compaction and Continue keep the id.
- A5 Orphan, unreadable binding, or a same-named other assistant: opens read-only and the send is refused with no write.
- A6 Missing preset: `preset-gone` until repointed, then the send works and the id is unchanged.
- A7 Delete order, default cleared or kept, history kept, open run stopped, step failure, decline, re-entrancy.
- A8 Race: deletion while a send waits on the delete-oldest question means no bound record is written.
- A9 Settings-only `.rtb` and the plugin allowlist exclude both keys.
- A10 `.bin` export: both keys deleted, the list named, the default not named, decline writes nothing.
- A11 `.bin` import keeps the page's list, default and bound conversations.
- A12 store2 round trip and load in place.

## Required tests
Base for every reproducer: `origin/main b51df35f1` with no A1 change. Tests that import new modules cannot fail for the intended reason on that base (the import fails), so they are new-behaviour tests in the guard class, and the mutants below must turn them red. Every reproducer is DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 `assistants/tests/assistantModel.test.ts` | A1 | guard (new API) | n/a | hand-written newer-build records (v2, nested extras, duplicate id, `{v:9}` container, numeric default): data a later build writes |
| T2 `assistants/tests/assistantStore.svelte.test.ts` | A2, A1 | guard (new API) | n/a | records made by `createAssistant` (MC-329) |
| T3 `conversationStore.svelte.test.ts` new cases | A3, A4 | reproducer for `newConversationRecord({...,assistantId:'a'})`; guard for the four spread writers | assertion failure: the record lacks `assistantId`, because the input is ignored at runtime | real builder and writers |
| T4 `assistantBinding.svelte.test.ts` (the `hybridSend.svelte.test.ts` harness) | A3 to A6, A8 | guard (new API) | n/a | records via `sendUtility` with mocked provider |
| T5 `assistantDelete.svelte.test.ts` | A7 | guard (new API) | n/a | fake steps logging calls; a bound open run from the T4 harness |
| T6 `drive/tests/rtb/settingsExcludesAssistants.test.ts` | A9 | reproducer for `EXCLUDED_FIELDS` membership; guard (passes before and after) for `SETTINGS_FIELDS` and `allowedDbKeys` (`src/ts/plugins/plugins.svelte.ts:424`) | assertion failure: both keys are absent from `EXCLUDED_FIELDS` | copy of the `settingsExcludesSlashCommands.test.ts` setup |
| T7 `drive/tests/binExportAssistants.svelte.test.ts` | A10 | reproducer; the default-only case "asks nothing" is a guard | the written `.bin` root still has both keys; the `askLeaveOut` summary lacks a `utilityAssistants` entry; declining the per-kind prompt still writes a file | page db set with `Reflect.set` (base) or `createAssistant` (after) |
| T8 `drive/tests/binImportAssistants.svelte.test.ts` | A11 | reproducer | after import the page lacks `utilityAssistants` and `defaultUtilityAssistantId`, so the bound conversation no longer resolves | `.bin` from the real fork export path of T7, plus a `.bin` with no fork keys |
| T9 `storage/tests/store2/assistantsKind.test.ts` | A12 | guard (passes before and after) | n/a | real encoder and assembler as `slashCommandsKind.test.ts`; asserts `KNOWN_REQ` unchanged, absent keys stay absent, and the record extra round-trips through the conversation codec (`codec/conversations.ts:261`) |
| T10 `storage/tests/assistantsDirty.svelte.test.ts` | I2 | guard (passes before and after) | n/a | `registerDbChangeEffects` as `themePackDirty.svelte.test.ts` |
| T11 `binLeaveOut.test.ts`, `dataLeaveOutSheet.test.ts`, `conversationStrings.test.ts` updates | A10 | reproducer for the summary kind order | assertion failure: the order list lacks `utilityAssistants` | existing |
| T12 `UtilityScreen` banner component test | A5 | guard (new tier) | n/a | state `readOnly='assistant'` |

## Mutants to kill
Each mutant breaks one rule; the named test must fail. Run them in scratch only (ownership.md).

| # | Mutant | Test that must fail |
|---|---|---|
| M1 | `newConversationRecord` drops `assistantId` | T3, T4 |
| M2 | `appendUserTurn` writes `assistantId` from state, or as `undefined` | T3, T4 lock |
| M3 | `setUtilityAssistant` ignores the lock | T4 |
| M4 | resolution falls back to name | T4 same-name orphan |
| M5 | a non-string binding reads as unbound | T4 malformed |
| M6 | a bound send uses the argument preset | T4 preset-gone |
| M7 | the stale check skips the assistant | T4 race |
| M8 | record removed before the step removes | T5 order |
| M9 | default not cleared | T5 |
| M10 | delete removes bound conversations | T5 history |
| M11 | a step failure still removes the record | T5 |
| M12 | `confirm` called after `invalidate` | T5 |
| M13 | rename rebuilds the record (extras lost) | T2 |
| M14 | create overwrites a non-array container | T2 |
| M15 | duplicate keeps the id or copies extras | T2 |
| M16 | a Utility-mode record gets `assistantId` | T4 |
| M17 | either `delete plain.*` removed | T7 |
| M18 | the overlay keeps the file's key or drops the page's | T8 |
| M19 | summary omits the kind, or names the default id | T7, T11 |
| M20 | exclusion entry removed | T6 |

## Risks and trade-offs
- R1: the step registry is in memory. A step registered from a lazily loaded module would miss deletes. Contract: D1 and B1 register at app init, and S3 documents this. Gate 2 for D1 and B1 must check it.
- R2: the record is removed last, so a crash between a step's `remove` and the debounced save leaves an assistant without grants or memory. Deleting again is harmless.
- R3: the config unit is re-encoded on every assistant edit (sizing 1.2, size ceiling UNVERIFIED). The Q4 cap bounds it.
- R4: overlap with M1 and D2 in `conversationStore.ts` and UC. Serialize with M1; do not edit the same files in parallel.
- R5: Home rows show orphans as continuable until A2. The banner is the only UI change.
- Trade-off: the record extra is preferred to a record `req` token (no downgrade support). Config-root storage is preferred to a manifest list (sizing decision 1, maintainer ruling 2026-12-17 in the issue).
- Critical contracts for the opus-reviewer:
  - persisted shape and leniency (I1)
  - write once (I3)
  - `.bin` delete, warning and import carry (S4)
  - delete commit order and step failure (S3, I5)
  Failure scenario to name in each review: silent loss of the page's assistants on `.bin` import, or a bound record written under a deleted id.

## Premises
- REOPENED at `b51df35f1`:
  - record spreads (`conversationStore.ts:300,335,358,390,419`)
  - sole record builders (UC `:961,1186`; grep)
  - lock (`:349-351`)
  - open path (`:1814-1870`)
  - `preset-gone` (`:1003-1006`)
  - banner (`UtilityScreen.svelte:133-136,453-457`)
  - partition (`bodies.ts:14-16`, `split.ts:63-74,2009-2027`)
  - generic dirty effect (`dbChangeEffects.svelte.ts:323-342`)
  - export deletes (`backuplocal.ts:392-406`; the only `delete` of these keys is there and in `importTree.ts`, by grep)
  - leave-out (`:1236-1267,1337-1384`)
  - `binLeaveOut.ts:14-39`
  - import overlay (`importTree.ts:278-334`)
  - `settingsFields.ts:184-225`
  - the template commit `ced4a8110` file set
  - MC-3820, MC-7885, MC-8400, MC-774, MC-350 texts
- INHERITED FROM SIZING:
  - the conversation codec decode keeps record extras (the encode `{...item.record}` was seen at `conversations.ts:261`)
  - `StoredDatabase` covers `Database` keys
  - no "every key classified" test exists
  - config unit size ceiling unknown
  - `allowedDbKeys` is an allowlist

## Open items
- Q1 (blocks S2): preset of a bound send.
  - (a) Recommended: the assistant's current `presetId` replaces the screen's choice. This matches spec A.1 ("TaskPreset supplies persona/model") and MC-7885 by extension.
  - (b) Use the screen's choice and keep the assistant as an identity label only.
  - (c) Refuse the send when the two differ.
- Q2 (blocks S3): a registered delete step fails.
  - (a) Recommended: stop, keep the assistant and the default, report the step, allow a retry.
  - (b) Remove the record anyway and report the leftovers.
- Q3: whether A1 ships the delete-confirm text builder and its 4 strings now, or A2 does. Recommended: A1, because the confirm text is part of the hook contract.
- Q4: cap on the number of assistants. Recommended: 100 (the `MAX_CUSTOM_COMMANDS` precedent).
- Q5: `.bin` warning label for an unnamed assistant. Recommended: the name, else the linked preset's current name, else `#n`.
- MC entries for the 2026-12-17 rulings cited in the issue (config-root list, named leave-out, plumbed import) are not in `Agents/mc/` at the base (grep). The session should record them before Gate 1 relies on them.
- Device rows (optional, synthetic data): on PC, the `.bin` export sheet shows the named line; on a Note 9, an install-over loads in place (MC-350).
- Artifacts: this file and the scratch diffs `%TEMP%\a1d-template.diff` and `%TEMP%\a1d-template2.diff` (copies of `git show ced4a8110` parts). There were no repository writes.

## Amendments after Gate 1 round 1 (binding on the implementation)
Maintainer answers 2026-12-17: Q1 (a) assistant's preset replaces the screen choice; Q2 (a) stop and keep the assistant; Q3 A1 ships the confirm text builder; Q4 cap 100; Q5 label = name, else preset name, else `#n`.
- G1-1: the `deleting` set lives in `assistantModel.ts` (no import cycle). Every store mutator (rename, setPreset, duplicate, setDefault) refuses an id in `deleting` with reason `'deleting'`; `createAssistant` is unaffected. Delete step 7 re-reads the live list synchronously at assign time and filters by id, never the list read at step 1 or 4. Tests: T2 mutator refusal; T5 create/rename during step 6 survives step 7. Mutants M21 (step 7 uses the pre-await list), M22 (mutators ignore `deleting`).
- G1-2: delete step 5 does not flip `readOnly`; it stops the bound open run and marks the id as not accepting work through `deleting` only. The open conversation's `readOnly='assistant'` is recomputed from the binding after step 7 (record gone) and is never set on failure. After a failed delete the conversation stays usable (the stopped run stays stopped; the confirm text says a running reply stops). A7 case: step failure then send works; mutant M23 (readOnly set before remove and not recovered).
- G1-3: `.bin` leave-out labels cover unreadable records and a non-array container (`#n`, `#1`); the summary condition is `labels.length > 0`, never the readable count. T7 cases: all-unreadable list, non-array container. Mutant M24.
- G1-4: update both the ":908 five per-kind" and ":1338 fifteen per-kind" comments.
- G1-6: T3 pre-change run uses a cast to avoid the excess-property error; T12 also asserts `readOnlyNewer` is absent for `'assistant'`; add scenario: unsaved Hybrid chat bound to X, X deleted, send refused, New chat clears the binding.
