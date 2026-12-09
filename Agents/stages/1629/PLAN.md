STATUS: GATE 1 PASSED, round 4 [EDITORIAL] (`%TEMP%\risu-1629\gate1-r4.md`). E1-E9 are folded into the section "Round 4 editorial folds" at the end, which overrides the text above where they differ. Rounds 1-3 [REJECT] (`%TEMP%\risu-1629\gate1-r1.md`, `-r2.md`, `-r3.md`). Advisor escalation after round 3 (`%TEMP%\risu-1629\advisor.md`) and maintainer decision MC-9842. Dispositions at the end.

# #1629 T5 (of #1619): boot pass trim, plan v4 (2026-12-09)

Base: origin/main eaa0d42a1 (includes T1 #1642, lazy locales). Worktree `.claude/worktrees/1629-t5`, branch `claude/1629-t5`. Tier 2, Opus critical. Changed contracts: boot order before the first save (durability/commit order), dirty-tracking dependencies, connections migration.

Authority:
- `Agents/stages/1619/PLAN.md`: row T5, I-1, A8, R-7.
- Findings: T0a `Agents/Findings-2026-12-08-1619-boot-breakdown.md`, T0b `Agents/Findings-2026-12-09-1619-cold-gap.md`.
- Maintainer decisions: MC-9840 (deferral dropped), MC-9841 (MEASURE marks), MC-9842 (no re-run for plugin-load writes), all in `Agents/mc/1619-t5.md`.
- Sizing: `%TEMP%\risu-1629\sizing-cnf.md`.

Revision v4 follows the advisor, whose diagnosis was that every round 2-3 finding was a proof that two copies v3 created agree. v4 removes the copies:
- One shared tail on both paths.
- One exported "`setDatabase` without the install".
- No question asked in the install pass.
- No write-hook watch (MC-9842).

## Scope

- IN: `checkNewFormat` single pass. On a store2 boot the repairs run on the raw decoded tree before the install, so the boot does not walk the library a second time through the live `$state` proxy.
- IN: MEASURE-only `bootMark`s between `setDatabase-end` and `checkNewFormat-start` (MC-9841).
- OUT:
  - The bootstrap import deferral (MC-9840).
  - `previousOfTree` after Home (T6, #1630).
  - `assignIds`.
  - Repairs for database writes plugins make during plugin load (MC-9842).

## Mechanism and numbers

Device (T0a, Note 9 phone 2, 965 characters, warm median):
- `checkNewFormat` takes 161 ms, about 140 ms of it before its second `setDatabase` body ends.
- The first `setDatabase` body takes about 1 ms on the raw tree.

PC sizing:
- The same steps cost 157-176 ms on the live proxy and 2.4-3.1 ms on the raw tree.
- Gate 1 round 1, scratch: today's shape sends 248 marks to the hook sink for 20 stubs; the raw-first shape sends 1.

Soft bar (MC-7895): with no pending lorebook question, `checkNewFormat-start` to `-end` stays under 30 ms warm on the Note 9.

Some of the saved time moves to `assignIds`, which runs after `loadedStore-set` and now creates the proxies that today's pass created (advisor; about a tenth of the pass, INFERENCE). The device row therefore reports the home-bench Home paint median next to `loadedStore-set`. A gain inside the 65-150 ms spread is reported as unresolved.

Why the window between the install and the old position needs no watch (MC-9842, source re-checked by the orchestrator):
- `loadPlugins` awaits `loadV2Plugin`, which runs no plugin code, then `loadV3Plugins`.
- `executePluginV3` creates the iframe and calls `host.run`, which assigns `srcdoc`. It awaits nothing from the plugin (`src/ts/plugins/apiV3/v3.svelte.ts` `executePluginV3`).
- Plugin calls reach the page only as `message` events.
- The only await between `loadPlugins` and the end of `checkNewFormat` that can yield to the event loop is `navigator.storage.persist()`, and it is taken only in standalone display mode.

## Design

### D1. `prepareDatabase` (`src/ts/storage/database.svelte.ts`)

`setDatabase` is split into two exported functions:
- `prepareDatabase(data)`: the whole present body of `setDatabase` except the final `setDatabaseLite(data)`. In today's order that is the default fill, the `setDatabase-body-end` mark, `changeLanguage(data.language)`, the `changeLanguage-end` mark and `migrateConnectionsOnLoad(data)`.
- `setDatabase(data)`: `prepareDatabase(data)`, then `setDatabaseLite(data)`.

The statements and their order are unchanged, so every caller behaves as before.

`prepareDatabase` mutates `data` in place and installs nothing. It writes the raw tree only when the caller passes one. Its doc comment states that it must never be passed a tree after that tree has been installed. That case cannot arise through `setDatabase`, which always installs last.

### D2. Repairs module and shared tail

New module `src/ts/storage/bootRepair.ts`. `bootstrap.ts` imports it, and the H-B test can import it without bootstrap's whole module graph.

**`repairBootDatabase(db: Database, options: { ask: boolean }): Promise<{ purged: Database['characters'], questionPending: boolean }>`**
- Runs today's `checkNewFormat` data steps, in today's order and unchanged, on the tree passed in:
  - `repairBotPresetsId`
  - the characters map/filter with `applyCharacterDefaults`
  - `repairModuleListLorebooks(db, { ask })`
  - `repairPersonas` and `stampPersonaIds`, with their `markBootWrite` and toast
  - the formatversion blocks
  - `characterOrder` and `mainPrompt`
  - the trash purge
- The move is move-only, apart from the `ask` pass-through and the returned record.

**`repairModuleListLorebooks(db, options?: { ask?: boolean }): Promise<{ questionPending: boolean }>`** (`src/ts/process/moduleLorebookRepair.ts`)
- With `ask` absent or `true`: today's behavior.
- With `ask: false`:
  - A body whose need is `'migrate'` is migrated.
  - A body whose need is `'ask'` is left as it is, and the result reports `questionPending: true`.
  - The null/undefined tidy runs as today.
- The only production caller is the boot. Every other caller passes no options and is unaffected.
- `bootstrap.packSafeOrder.svelte.test.ts` mocks the function with no return value. `repairBootDatabase` treats an `undefined` result as `questionPending: false`.

**`finishBootRepairs(purged)`** (in `bootstrap.ts`) is the shared tail. It runs today's statements after the second `setDatabase`:
1. The three takes: `takePresetIdsMinted`, `takeConnectionsMigrated`, `takeStoredVertexTokenDropped`.
2. `markBootWrite` when any of them is set.
3. `queueInlayCleanupForCharacters(purged)`.

**`checkNewFormat(installPurged)`** is today's pass:
1. `db = getDatabase()`
2. `{ purged } = await repairBootDatabase(db, { ask: true })`
3. `setDatabase(db)`
4. `checkCharOrder()`
5. `finishBootRepairs([...installPurged, ...purged])`

The flag takes have exactly one copy, used by both paths.

### D3. Store2 install (`installStore2Profile`)

After `repairBootTree` and `loadLocale`, on the raw `boot.database`:
1. `prepareDatabase(tree)`. This is today's first `setDatabase` without the install. It includes the language change, so every dialog and toast after it is in the saved language (round 3 E1).
2. `{ purged, questionPending } = await repairBootDatabase(tree, { ask: false })`.
3. `checkCharOrder(tree)`.
4. `setDatabase(tree)`. This is the only install. Its prepare re-runs the fill and the migration over the raw tree, as today's second `setDatabase` did, so `assignPresetIds` mints the id of a preset the repair appended.

`checkCharOrder` runs before the install, where today it ran after the second `setDatabase`. `setDatabase` reads and writes neither `characterOrder` nor character ids, so the result is the same. Running it after the install would walk the proxy again. T5-2 guards this.

The function returns `{ purged, questionPending }`, and `loadData` keeps that record locally.

Marks (MEASURE only): `bootRepair-start` and `-end` around steps 1-3.

A comment at the install states the rule: nothing writes the raw tree after `setDatabase` installs it. Once a proxy source exists, a raw write is hidden (Gate 1 round 1 confirmed the proxy `get`/`set` trap behavior).

### D4. Old position (after `loadPlugins`, unchanged in the order)

- Store2 install recorded and `questionPending` false: `finishBootRepairs(purged)`.
- Otherwise (a legacy read-only page, or a pending lorebook question): `await checkNewFormat(purged ?? [])`. This is today's pass on the live tree. The question is asked once, here, after `assertPageMayGoLive`, the notices and the update question, exactly as today.

The `checkNewFormat-start` and `-end` marks stay around this branch. A MEASURE-only mark `bootRepair-live` records which branch ran.

On a store2 boot with a pending question, the live pass re-runs repairs that already ran on this tree. T5-I guards that running them twice equals running them once.

### D5. MEASURE marks

All marks use `if (MEASURE) bootMark(...)`, labelled per MC-9750:
- Tauri branch: `updateCheck-start`, `updateCheck-end`, `fullscreen-end`.
- Both branches: `pluginAsk-end`, `loadPlugins-end`, `storagePersist-end`.

`src/ts/bootMarks.build.test.ts` already scans every label.

### D6. Comment

The vault comment becomes "right after the boot repairs and the last boot install". The contract comment of `repairModuleListLorebooks` gains one sentence for `ask: false`. Its live-list guarantees are unchanged, because the question is still asked only on the live list.

## Invariants

- **I-1:** every boot mutation happens before the first save, and the first save stays after the last boot mutation.
  - `saveDb()` keeps its position.
  - No save, commit, `markDbWrite` or await is added before `saveDb()`, and none between `loadedStore.set(true)` and `saveDb()`.
- **I-T5a:** with the same ids and clock, a store2 boot installs a database that is content-equal to today's tree after `checkNewFormat`, for a boot with no database write during plugin load (MC-9842).
- **I-T5b:** the first save's write set equals today's.
  - Before `saveDb`, `markDbWrite` returns early, the change effects' first run marks nothing, and units are reused or rewritten by content digest.
  - `previous` is built from the stored bytes, not from the decoded tree (`store2/previousOfTree.ts`), so raw-tree repairs cannot change the reuse baseline.
  - `markBootWrite` fires under the same conditions through the one shared tail.
- **I-T5c:** no dirty-tracking dependency is narrowed. Only proxy writes made before any tracking is active move to the raw tree.
- **I-T5d:** legacy read-only pages run today's `checkNewFormat` unchanged.
- **I-T5e:** every purged character is queued for inlay cleanup exactly once, on both paths.
- **I-T5f:** the repairs are idempotent: running them twice equals running them once.

## Designed behavior changes

- **C1:** plugins loaded at boot see the repaired tree.
- **C2 (MC-9842):** a database write a plugin makes during plugin load, which is possible only on a hosted page in standalone display mode, is not re-repaired in that session. The next boot repairs it.
- **C3:** on a store2 boot the persona repair toast and the expired-trash purge happen during the install, before `assertPageMayGoLive`, the store2 notices and plugin load. They are in the saved language, because `prepareDatabase` ran `changeLanguage`. The lorebook question does not move.
- **C4:** a repair that throws during the store2 install reaches the same outer `alertError` that a throw from `checkNewFormat` reaches today.

## Acceptance scenarios and required tests

All are DESIGNED, NOT DEMONSTRATED.

### Harnesses

**H-A: `src/ts/bootstrap.singlePass.svelte.test.ts`.** Runs the real `loadData` with the real `database.svelte`, the real `stores.svelte` `DBState`, the real `installDbWriteHook` and a counting sink tap.
- The store2 dispatch is registered with a profile built by the real writer (`store2SaveKit`, `codecFixtures`; MC-329).
- Mocked:
  - the platform (Node-server branch)
  - `checkRisuUpdate`, `askAboutPluginsFromLastStart`, `loadPlugins`
  - `src/ts/alert`: spies that resolve
  - `globalApi.svelte`, partially through `importOriginal`: only `saveDb` and `forageStorage` are replaced
  - `src/ts/bootWindow`, partially: `markBootWrite` is `vi.fn(actual.markBootWrite)`
- Determinism: `uuid` is mocked to a counter that is reset per run, and `vi.setSystemTime` fixes the clock.
- To keep the base run meaningful (round 3 E4), the file imports no module this change adds. `bootRepair.ts` and `prepareDatabase` are loaded with a dynamic `import()` inside the tests that need them.

**H-B: the store2 save kit, as in `src/ts/storage/tests/store2/bootTrashPurgeSaved.svelte.test.ts`.** Real save loop and change effects. It imports `bootRepair.ts` and `prepareDatabase`.

### Oracle (in-run, no committed golden)

From a copy of the tree after `repairBootTree`, the oracle runs today's order:
1. `setDatabase(copy)`
2. `repairBootDatabase(getDatabase(), { ask: true })`
3. `setDatabase(getDatabase())`
4. `checkCharOrder()`

The `uuid` counter and the clock are reset before each run.

Blind spot: both sides call the same extracted functions, so the oracle guards order and placement but not their content. Gate 2 therefore checks with `git diff --color-moved=zebra` that the D1 and D2 extractions are move-only, and every changed line inside them is named.

### Fixture

- a character missing defaults
- an expired trashed character with an inlay reference
- an out-of-range `botPresetsId` with a root legacy `proxyKey` and `forceReplaceUrl`: the appended preset's `proxyConnectionId` then shows whether the migration ran before the repairs (round 2 S2, executed by that reviewer)
- a persona without an id
- a missing `characterOrder`
- a module list with a null element
- language `ko`

### Scenarios

| id | scenario | class | base and expected failure | harness |
|---|---|---|---|---|
| T5-1 | Store2 boot without a pending question: the hook sink receives exactly one mark (the root install) from the install's start to `checkNewFormat-end` | regression reproducer | base eaa0d42a1: the live pass writes every chat's streaming fields and each character's `emotionImages` through the proxy, at least one mark per character. Fails. Its red run on the base is recorded in the PR | H-A |
| T5-2 | Content equality: the H-A boot tree equals the oracle's tree (JSON, seeded); `bootRepair-live` absent | compatibility guard (oracle in the same run) | n/a | H-A |
| T5-3 | First-save reuse (A8): after the first pass settles, the set of written units and the stored manifest equal the oracle-fed run. Explicit assertions: the appended preset's stored id equals its live id, persona ids are stored, the purged character is absent from the store | compatibility guard | n/a | H-B |
| T5-6 | Fast-path tail: a single-cause fixture (legacy `proxyKey` only; personas present with ids; no out-of-range preset). `markBootWrite` is called once, and before the first `saveDb` call (`invocationCallOrder`) | guard of the shared tail on the fast path | n/a | H-A |
| T5-L | Language: with the `ko` fixture and a persona repair, the toast text equals the Korean string | guard of C3 / round 3 E1 | n/a | H-A |
| T5-Q | Pending question: a module whose lorebook is not a list. No lorebook dialog opens before `setDatabase`. `bootRepair-live` runs, and the corruption dialog for that module opens once. The person's "keep" leaves the body as written | guard of D3/D4 | n/a | H-A |
| T5-8 | Inlay cleanup: the purged character is queued exactly once, on the fast path and on the pending-question path | guard of I-T5e | n/a | H-A, spy on `queueInlayCleanupForCharacters` |
| T5-I | Idempotence: on the fixture (seeded), `repairBootDatabase` twice with `setDatabase` between gives the same tree as once | guard of I-T5f | n/a | pure, H-B imports |
| T5-10 | Legacy read-only page: today's pass runs (existing legacy boot tests stay green) | compatibility guard | n/a | existing |

### Existing tests that change

- The factory mocks of `src/ts/storage/database.svelte` gain a `prepareDatabase` export, a no-op `vi.fn()` (Gate 1 counted 22 factory mocks). The PR lists the exact files from the failing run before the edit.
- With no watch, the existing `loadData` suites run the real fast path. A suite that injects broken state through its `getDatabase` mock and expects `checkNewFormat` to repair it moves that state into the boot profile, or the install's tree, which is what production does. The PR lists each such file and what moved. Because the install now runs the repairs on `boot.database` and the mock may return another object, repair counts that double in a suite are test artifacts, and the PR names them (round 3 E5).
- `bootstrap.moduleListRace.svelte.test.ts` keeps its premise: the question is still asked on the live list at the old position. Only its module injection may move to the profile.
- `bootstrap.packSafeOrder.svelte.test.ts`: its `repairModuleListLorebooks` mock returns `undefined`, which is tolerated (D2).

Required suites:
- every `src/ts/bootstrap.*.test.ts`
- `src/ts/storage/tests/store2/boot*.svelte.test.ts`
- `src/ts/process/tests/moduleLorebookRepair.test.ts`
- `src/ts/bootMarks.build.test.ts`
- the repo-wide source-scan tests in the session brief
- `pnpm check`

### Mutants

| mutant | killed by |
|---|---|
| M1: repairs run on `getDatabase()` after the install on the store2 path | T5-1 |
| M4: repairs run before the first `prepareDatabase` | T5-2 (the `proxyConnectionId` of the appended preset), T5-L |
| M5: no purge in the install pass | T5-2, T5-3 |
| M3a: the fast path skips `finishBootRepairs` | T5-6 |
| M3b: `finishBootRepairs` drops one take | `bootstrap.connectionsBootWrite`, `bootstrap.vertexTokenBootWrite` (they now run the fast path), T5-6 for the migration take |
| Mq1: the install pass asks (`ask: true`) | T5-Q (dialog before `setDatabase`) |
| Mq2: a pending question is ignored at the old position | T5-Q |
| M6: the live pass ignores the install's purge list | T5-8 |
| M8: `checkCharOrder` not run on the store2 path | T5-2 |
| M9: an unguarded new mark | `bootMarks.build.test.ts` |

## Expected files

- `src/ts/storage/database.svelte.ts`: D1 only.
- `src/ts/storage/bootRepair.ts`: new, the moved repair steps.
- `src/ts/bootstrap.ts`: D2 tail, D3, D4, D5, D6.
- `src/ts/process/moduleLorebookRepair.ts`: the `ask` option and its result, plus the comment.
- New tests: `src/ts/bootstrap.singlePass.svelte.test.ts` (H-A) and `src/ts/storage/tests/store2/bootRepairSinglePass.svelte.test.ts` (H-B, T5-3 and T5-I).
- Existing tests: the mock export and fixture moves listed above.
- `Agents/mc/1619-t5.md`, `Agents/stages/1629/STAGE_HANDOFF.md`.

T6 (#1630) builds on `installStore2Profile` steps 1-4, the returned record and the D4 branch. The handoff names them.

## Device row (owed if no phone is free)

A MEASURE build of this branch on a Note 9 with the 965-character shelf and no plugins, n=5 warm (cold if cheap). The row records:
- `checkNewFormat-start` to `-end`
- `bootRepair-start` to `-end`
- `bootRepair-live`, which must be absent
- `loadedStore-set`
- the home-bench Home paint median
- the spans of the new marks

Compare against the T0a medians and record which phone was used.

## Risks

- **R1:** `assignIds` absorbs part of the gain after `loadedStore-set`. The paint median is reported for this reason.
- **R2:** if a Tauri WebView reported standalone display mode, the plugin race of MC-9842 would exist there too. The consequence is the same as stated (unrepaired for that session, repaired at the next boot). INFERENCE: it reports false.
- **R3:** proxy semantics. No raw-tree write follows the install (the D3 comment; the `prepareDatabase` doc comment).

## Dispositions

| Round | Finding | Disposition |
|---|---|---|
| 1 | S1 identity fallback | Superseded: no watch (MC-9842). Purge list carried to the live pass (D4, T5-8) |
| 1 | S2 harnesses, test breakage | Addressed: H-A and H-B named; existing-test changes listed |
| 1 | S3 goldens, M4 | Addressed: in-run oracle with seeded ids and clock; `proxyKey` fixture |
| 1 | E1-E4 | Addressed: D5, C3, T5-1 counter on the sink, D6 |
| 2 | S1 fast-path tail untested | Addressed: one shared tail (D2), T5-6, M3a/M3b |
| 2 | S2 M4a fixture | Addressed: `proxyKey`/`forceReplaceUrl` |
| 2 | S3 M7 | Superseded: no watch |
| 2 | E1 double question | Superseded: no question in the install pass (D3); asked once at the old position (T5-Q) |
| 2 | E2-E5 | Addressed or superseded (no plugin writers in tests; oracle steps stated; `bootRepair.ts`; no watch to end) |
| 3 | S1 per-flag consumption | Addressed: one copy of the takes shared by both paths; existing per-flag suites now run the fast path (M3b) |
| 3 | E1 English dialogs | Addressed: `prepareDatabase` includes `changeLanguage`; T5-L |
| 3 | E2, E3 | Superseded: no `skipAskIds` |
| 3 | E4 | Addressed: H-A imports no new module statically |
| 3 | E5 | Addressed: existing-tests list |

## Round 4 editorial folds (binding for implementation)

- **E1 (I-1 wording).** No save, commit or `markDbWrite` is added before `saveDb()`. The install pass awaits no person and no task: with `ask: false` its await settles in microtasks. Nothing is added between `loadedStore.set(true)` and `saveDb()`.
- **E2 (mutant table).** M3b, the dropped mint take, is killed by `src/ts/bootstrap.characterIds.test.ts` A8c (i)/(ii) and A16. The dropped migration take is killed by `bootstrap.connectionsBootWrite`. The dropped vertex take is killed by `bootstrap.vertexTokenBootWrite`. T5-6 kills M3a only.
- **E3 (H-A details).**
  1. H-A mocks `src/ts/process/memory/measureFlag` to `MEASURE: true` and spies `bootMark`.
  2. T5-2 captures `$state.snapshot(DBState.db)` at the `checkNewFormat-end` mark, not after `loadData` returns.
  3. The uuid counter is reset at the `bootRepair-start` mark (on base, at `setDatabase-start` for T5-1, which does not compare ids), and again before the oracle's first `setDatabase`.
  4. The oracle input is a second decode of the same profile. The fixture has no character-list defects, so `repairBootTree` changes nothing. Its defaults gap is a missing field, not a malformed entry.
  5. T5-Q observes order through an `alertError` spy that records whether the hook sink has already seen the root install mark.
- **E4 (existing tests).**
  - Where a suite's `setDatabase` mock delegates to `actual.setDatabase`, its `prepareDatabase` mock delegates to `actual.prepareDatabase`.
  - Where it merges a baseline, `prepareDatabase` applies the same merge in place.
  - A no-op is used only where the suite proves nothing about repairs.
  - `moduleListRace`:
    - Modules move into the armed profile.
    - The identity assertions take the live reference at `arrived`.
    - The null-slot guard stays only if the store2 writer can carry a null module. If it cannot, `moduleLorebookRepair.test.ts` keeps that coverage, and the PR says so.
- **E5 (C2 exact).**
  - For a window write, the fast path skips the old-position pass as a whole: the fill, the migration, the vertex drop, the minting, `wrapModuleAssets`, `checkCharOrder` and the repairs.
  - Contract 4 is unaffected: plugins cannot write `botPresets`, `botPresetsId`, the legacy keys or the Vertex fields (`allowedDbKeys`).
  - The same race exists for `characterURLImport` on the Node branch. It writes only after a person confirms, and it ends in its own `checkCharOrder`.
  - `askAboutPluginsFromLastStart` writes only `plugin.enabled`.
- **E6 (known limitation, accepted).** On the pending-question path, the lorebook diagnostic text shows `formatversion` 5 for an older profile, because the install pass bumped it. This is text only, with no data effect.
- **E7 (device row).** The row also reports the total from `store2-boot-end` to `checkNewFormat-end`. `setDatabase-body-end` and `changeLanguage-end` now fall inside `bootRepair-*`, so the per-span T0a comparisons change meaning.
- **E8.** The new `bootRepair-*` marks stay in `bootstrap.ts`, which `bootMarks.build.test.ts` scans, and are not moved into `bootRepair.ts`.
- **E9 (D1 wording).** `prepareDatabase` mutates only the object it is given and installs nothing. It must never be given an installed (proxied) tree.
