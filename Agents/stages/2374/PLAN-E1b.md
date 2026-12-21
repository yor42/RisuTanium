
# #2374 E1b plan: module, preset and enabledModules reads (PR 1, still dark)

Target path `Agents/stages/2374/PLAN-E1b.md` (designer repository write denied by the ownership hook; orchestrator copies).

## Summary
- `module` and `preset` kinds for `app_list`/`app_read`, `enabledModules` in `app_read_settings`, all through the two-phase admission (`appDataAdmit.ts`), branded `AdmittedSource`, `partText`, redact-whole-then-slice, 64 KiB cap, fixed envelope. Still dark: `getToolList()` `[]`, no production `appData:` flag.
- "Attached" (MC-14280) = refs in the target character's own `modules` list, matched by id or non-empty namespace (`matchesModuleRef`, `process/moduleRefs.ts`); not `enabledModules`, chat, persona or Module Integration refs.
- Field allow-lists; secret-capable fields proven below are never composed. Stage A settled by MC-14280; stage B (presets) waits on Q2.

## Requirements and scope
In: R1 list modules (scope Q1); R2 read attached modules: `info` (name, id, namespace, description), `lorebook`, `regex`, `scripts` (trigger), `background` (`backgroundEmbedding`); R3 `enabledModules` ids in settings; R4 (after Q2) list presets, read the in-scope preset: `info`, `prompt_template`, `regex`; R5 module/preset text only via `partText` on an `AdmittedSource`.
Out: search over modules/presets (D3), stub bodies (D4), asker kinds for modules/presets (E3 keeps two kinds), writes (E6), `taskPresets` (D5), advertising (E3).
Workflow: none visible. Limits: a stub module reads "not loaded"; a module attached only via chat, persona or `enabledModules` is listable, not readable.

## Approach and stages
Base origin/main ef18e6644; one PR `Refs #2374, #2377`, no closing keyword.
A1 `appDataAdmit.ts`: `AdmittedSource` becomes a union on `kind`: `character` (`character`, `chat`, `redact` unchanged), `module` (`module: RisuModule`, `redact`), `preset` (`preset: botPreset`, `redact`); brand unexported. `listableModules(modules)`: object (stubs included; they carry id, name, namespace, description per `ModuleEntry`, `store2/format/types.ts`), non-empty string `id`, one holder. `admitModule(slot, modules, moduleScope)`. `loadAdmittedModule`: `isModuleStub` (`storage/moduleStub.ts`) gives `not-loaded`; never `acquireModule` (installs, may ask; rejected in MC-14102); redactor `buildRedactor(db, null)`. `attachedModuleRefs(source)`: string elements of `character.modules` of a `character` source; the one non-output field reader besides phase-1 metadata, used only for scope.
A2 new `appdata/appDataModules.ts`: `targetChaIdsOf(loop)` (exported from `appDataRun.ts`: initial and current target only, never once-grants); `moduleScopeOf(loop, options)`: per target chaId, holder, `admitItem`, `loadAdmitted(item, 'info')`; only an `ok` source contributes refs; result = listable module ids matching them. Private, group, unreadable or absent target adds nothing (Q3). No cache.
A3 `appDataText.ts`: `partText`/`entryCount` switch on `source.kind`; lore, regex and trigger composers shared with characters (same labels and order); every branch ends in `source.redact(raw)`.
A4 `appDataClient.ts`, `appDataResolve.ts`, `appDataRun.ts`: `kind` enum `character|module|preset`; part enum is the union; a part invalid for the kind is `BAD_ARGS`. `resolveModule` mirrors `resolveCharacter`. Out of scope: new `MODULE_SCOPE = 'Error: that module is not attached to the open character.'`, never asks, audited once per run with target `{kind:'module', id}` (audit target kind is a string, `toolAudit.ts`). Paging reuses `appDataPage.ts`.
A5 settings: `['enabledModules', 'string-list']`: strings only, each redacted (`names`) and clipped to `CLIP_ID_NAME_BYTES`, at most 100, `enabledModulesTruncated: true` when cut; ids only.
B presets (after Q2): `listablePresets(db.botPresets)` (object, non-empty `id`, one holder); the active slot (`botPresets[botPresetsId]`) composes from `savedPresetFor(db, slot)` (`storage/database.svelte.ts`; new object from the working settings, what a save would store now), others from the stored slot. `info`: `name`, `id`, `temperature`, `maxContext`, `maxResponse`, `frequencyPenalty`, `PresensePenalty`, `top_p`, `top_k`, `repetition_penalty`, `min_p`, `top_a`, `mainPrompt`, `jailbreak`, `globalNote`; `prompt_template` entries: `type`, `type2`, `role`, `role2`, `name`, `text`, `innerFormat`, `defaultText`, `rangeStart`, `rangeEnd`, `depth` (`process/prompt.ts`); `regex`: character composer.
Secret-capable fields (never composed):
- Preset: `openAIKey`, `proxyKey` (`SECRET_FIELDS` scope `botPreset`, `secretFields.ts`); `forceReplaceUrl`, `forceReplaceUrl2`, `textgenWebUIStreamURL`, `textgenWebUIBlockingURL`, `koboldURL`, `proxyConnectionId` (`SHARE_ENDPOINT_FIELDS`, `shareStrip.ts`); `currentPluginProvider` (plugin); `reverseProxyOobaArgs`, `ooba`, `ainconfig`, `NAISettings`, `customFlags`, `localNetworkMode`, `image`, model/fallback fields.
- Module: `mcp` (server URL), `cjs`, `lowLevelAccess`, `assets`, `icon`, `hideIcon`, `customModuleToggle`, `risutanium_asset_*`. `SECRET_FIELDS` has no module scope; free text relies on the known-value backstop as character text does (`appDataSecretValues` already adds all preset and database credentials).

## Expected files
Modified: `src/ts/process/mcp/appdata/appDataAdmit.ts`, `appDataText.ts`, `appDataClient.ts`, `appDataResolve.ts`, `appDataRun.ts`; tests `appdata/tests/appDataClient.test.ts` (T-KIND1), `appDataClientRead.test.ts` (T-SET1), `fixtures.ts`, `clientFixtures.ts`.
New: `appdata/appDataModules.ts`; tests `appDataModules.test.ts`, `appDataClientModule.test.ts`, `appDataClientPreset.test.ts` (B), `moduleFixtures.ts`.
Untouched: `advertisedFor.ts`, `toolCapability.ts` (rows cover the read tools), `utilityConversation.svelte.ts`, locales (tool texts are model-facing).
Style: touched files are CRLF here; keep endings, new files match siblings; no formatter; no `any`; `unknown` only at the DB boundary then narrowed; no `appData:` property in production (T-ADV2 scans).

## Invariants and compatibility
I1 Module/preset text reaches a result only via `partText`; only `appDataAdmit.ts` makes an `AdmittedSource`. I2 Phase 1 never loads; stubs are never loaded or installed. I3 Module scope comes from an `ok` admitted target. I4 Redaction before slicing. I5 No read mutates `DBState.db`. I6 Character behaviour, texts, envelope unchanged.
No persisted format, `.bin`, `.rtb` or migration change (MC-175/223/350).
Restriction (MC-12904): module reads limited to attached modules; authority MC-14280 (product ruling); protects unasked modules; affects reading a global module; least restrictive alternative a module asker kind (#2375 UI-2). MC-8040: ruled scope, not an added protection.

## Acceptance scenarios
A1 Target Alice `modules: ['m-a','ns-b']`: m-a and the module with namespace `ns-b` read in every part; m-c listed (Q1), refused `MODULE_SCOPE`.
A2 A database key or preset `proxyKey` in module lore, name, id, description or namespace never appears in list, read, preview, page or ambiguity text.
A3 Key-like values in module `mcp`, `cjs`, `assets` never appear.
A4 In-scope stub: `NOT_LOADED`, no loader, list unchanged.
A5 Private target: no attached modules (Q3 a).
A6 Settings `enabledModules`: strings, at most 100, redacted, clipped.
A7 (B) In-scope preset allow-list readable; key, endpoint, plugin fields absent; active preset shows working settings.
A8 Envelopes within 64 KiB; a 3 MiB module lorebook pages, each entry once.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Base origin/main ef18e6644. R tests call `client.callTool`, so the base fails by assertion (`REFUSAL` text, missing settings key), not import.
| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| T-MOD1 | A1 id and namespace attached | R | `Error: that is not available.` not envelope | `moduleFixtures.ts`: `RisuModule` as the importer shapes it, lore in the character lore shape (MC-329) |
| T-MOD2 | A1 unattached: `MODULE_SCOPE`, no ask | R | text is `REFUSAL` | same |
| T-MOD3 | `''` namespace and ref match nothing | C (before and after) | - | - |
| T-MOD4 | A2 keys everywhere incl. page boundary | C | - | `makeDb` keys, preset `proxyKey` |
| T-MOD5 | A3 fields absent (`keysOf` and text) | C | - | `sk-SYNTH...` values |
| T-MOD6 | A4 stub | R | `REFUSAL` | `moduleStubOf(entry)` (`store2/moduleStubMatch.ts`), the real producer |
| T-MOD7 | A5; opened `character-id` target's modules in scope | R | every module read refused | private Alice, Bob via `app_open_character` |
| T-MOD8 | duplicate id unlisted, unreadable | C | - | two `dup` |
| T-MOD9 | `greetings` on a module is `BAD_ARGS` | R | `REFUSAL` | - |
| T-MOD10 | A8 paging | R | refused | 3 MiB lore |
| T-MOD11 | target `modules` edited mid-run changes scope | R | refused | - |
| T-SET2 | A6 | R | key missing | 150 ids, number, object, key-valued id |
| T-FRZ2 | I5 deep-equal db, active slot identity kept | C | - | snapshot |
| T-ENV3 | envelope and notice | C | - | - |
| T-PRE1 | A7 readable per Q2 | R (B) | `REFUSAL` | presets from `presetFromWorkingSettings` with keys set |
| T-PRE2 | A7 key, six endpoint, plugin, ooba-args fields absent | C | - | key-like value in each |
| T-PRE3 | active preset = working settings | R (B) | refused | db `mainPrompt` differs from slot |
| T-PRE4 | out-of-scope preset refused (Q2 a) | R (B) | text differs | - |
Edited: T-KIND1 (keep `'Character', '', 5, undefined`), T-SET1 (twelve keys), `fixtures.ts` `admittedOf`. Run: `src/ts/process/mcp/appdata`, `utility/tests/advertisedForAppData.test.ts`, `mcp/tests/toolCapability.test.ts`, `src/ts/tests/knownSecretValues.test.ts`; `pnpm check`.

## Mutants to kill
| id | mutant | must fail |
|---|---|---|
| M1 | module scope check removed | T-MOD2 |
| M2 | refs from `enabledModules` | T-MOD1, T-MOD2 |
| M3 | namespace match dropped | T-MOD1 |
| M4 | empty namespace matches | T-MOD3 |
| M5 | once-granted characters' modules in scope | T-MOD2 variant (granted Bob holds m-c) |
| M6 | `info` composes `cjs`/`mcp`/`lowLevelAccess` | T-MOD5 |
| M7 | module text unredacted | T-MOD4 |
| M8 | redaction per page | T-MOD4 boundary |
| M9 | stub composed or loader called | T-MOD6 |
| M10 | private target adds refs | T-MOD7 |
| M11 | holder count dropped | T-MOD8 |
| M12 | scope cached per run | T-MOD11 |
| M13 | enabledModules: non-strings, no cap or no redaction | T-SET2 |
| M14 | preset allow-list gains `proxyKey` or an endpoint | T-PRE2 |
| M15 | active preset from stored slot | T-PRE3 |
| M16 | `savedPresetFor` result assigned to the slot | T-FRZ2 |
| M17 | part-per-kind check dropped | T-MOD9 |
Mutants only in a scratch copy outside the repository.

## Risks and trade-offs
- Stub prevalence unmeasured (TODO(evidence)): a cold target's modules may read "not loaded". `readStubBodies`/`modulesCopyAt` (`plugins/apiV3/moduleStubCopy.svelte.ts`) reads all stubs in one pass and its corrupted-lore path installs; a follow-up may adopt it (D4).
- `moduleScopeOf` loads the target per module call (cold read for a cold target).
- `savedPresetFor` purity INFERRED from its body; coder confirms, T-FRZ2 guards.
- Unknown keys in free text stay unredacted (accepted E1 limit).

## Premises
P1 `character.modules` refs by id or namespace - REOPENED (`database.svelte.ts`, `moduleRefs.ts`). P2 stub metadata - REOPENED (`ModuleEntry`, `moduleStubOf`). P3 preset secret fields - REOPENED (`secretFields.ts`, `shareStrip.ts`, `botPreset`). P4 active preset lives on the db root until saved - REOPENED (`saveCurrentPreset`). P5 admission, envelope, cap, redaction - REOPENED (`appdata/*.ts`). P6 E1b before E3 - INHERITED FROM SIZING / MC-14100, MC-14280.

## Open items
Q1 (product) Module listing: (a, recommended) names and ids of all, as MC-14101 item 3 for characters; (b) attached only.
Q2 (product, blocks B) Readable presets: (a, recommended) the active preset only, others listed and refused; (b) all through the allow-list, no ask; (c) "Not in this ticket, build later" (scope cut, follow-up under #2374); (d) never.
Q3 (product) Modules of a private target: (a, recommended) follow the card (none until it is readable; in E3 after its confirm); (b) always in scope.
Decisions for `Agents/mc/irise3.md`: D1 "attached" as above (Kind: product ruling; session design under MC-14280); D3 search stays character-only (Kind: scope cut; follow-up later #2374 stage); D4 stub bodies not read (Kind: scope cut; follow-up issue under #2374); D5 `taskPresets` not a kind (Kind: scope cut; #2375).
Route: Tier 2 critical (security): Gate 1, Sonnet coder, Gate 2 `opus-reviewer`; contract: read admission and allow-lists; failure: a key or a non-attached module reaching a model.

## Maintainer answers (2026-12-21, AskUserQuestion; session irise3)
- Q1 (a): list names and ids of ALL modules; only attached modules are readable (product ruling).
- Q2 (b), NOT the recommendation: ALL presets are readable through the allow-list with no ask. Stage B reads any preset (active slot from working settings per PLAN, others from stored slot); T-PRE4 becomes "every preset readable, secret-capable fields absent"; M14/M15/M16 stand. Preset names/ids are not secret but run through the redactor.
- Q3 (a): a private target contributes no attached modules until its card is confirmed (E3).
