STATUS: PLAN READY

# E6 (#2645) plan: wider writes (settings, personas, modules, presets), revision 4

Designer, revision 4 after Gate 1 r3 [REJECT] (g1-r3.md: R3-F1, E-1, E-2, two non-blocking points) and the senior-advisor escalation (adv-1.md), whose direction this revision follows. Round 4 counts toward the reject streak (adv-1 Summary). Base df95629ab (worktree .claude/worktrees/irise6, read only). Spec: Agents/stages/2374/DESIGN.md sections 2, 3, 5, 11, 14, 16, 17. Rulings: MC-13891 Q4, MC-13892, MC-14193, MC-14361, MC-14362, MC-14640, MC-14711, MC-14713, MC-15054, MC-15540, MC-15541, MC-15543 (product rulings); MC-15542 (scope cut bounding #2645 only; deferred Undo goes to UI-2 #2648); the orchestrator's ruling on r1 F2 (MCP is never model-writable, per MC-13891 Q4 and MC-14713). Labels: [R4] reopened this round at df95629ab; [R3]/[R2]/[R1] reopened in earlier revisions and confirmed by the following Gate 1 round; INHERITED FROM SIZING = DESIGN or the E5 handoff, not re-read.

## Summary
- Two PRs, one Gate 1. E6-1 (claude/irise6-1): settings, personas, the persona read kind and the shared owned-card engine; direct writes, no Undo (MC-15542). E6-2 (claude/irise6-2, from main after E6-1 merges): modules and presets through Studio History.
- All four kinds use E5's dispatch pattern: a new sink method `storeOwned`; reader and Apply dispatch by tool before any character rule; old builds read the items as `unknown`.
- Each kind has its own literal allow-list constant, checked at parse, at read and in Apply's synchronous block before the first write.
- New in r4 (R3-F1, advisor mechanism A): a global module toggle of id X is allowed only when exactly one module row matches X by the runtime's own `matchesModuleRef` (by id or by namespace, every object row, no string-id filter), that row's own id is X, and it carries no `mcp`. Then a toggle changes exactly the one row the card names in every reference context, so no dedup model is needed. One generic refusal text covers every refusal cause, so the refusal does not make MCP state readable.
- The with/without-X comparison against the real `moduleListOf` and `getModuleMcpEntries` is a test oracle only (bounded exhaustive), never a runtime guard.
- Also new: the preset path to `moduleIntergration` is named in the closure and pinned (E-1); `IRIS_PRESET_FIELDS` is a literal; a disable of an id held twice in `enabledModules` is refused.
- No open product question. The non-MCP namespace-holder refusal is a design choice with its restriction fields and MC-8040 weighing (Risks).

## Requirements and scope
- In scope: propose-then-apply cards (MC-13892) for:
  1. settings on a written-key list (MC-13891 Q4);
  2. personas: name, description and note;
  3. modules: info, lorebook, regex and background embedding. Never `lowLevelAccess`, `namespace` or `mcp`. Only attached modules (MC-14362), applied under MC-15540;
  4. presets: the MC-14361 non-secret set.
- Also in scope: a persona kind in `app_list`/`app_read` (MC-15541).
- Out of scope: Undo and toast UI (MC-15542, UI-2 #2648), visual card design (UI-1 #2647 / UI-2), the background disclosure list (#2651), new root keys and plugin-provider rules (MC-14640: no refusal is added). `risuaccess/modules.ts` toggles stay outside #2645 (MC-14714 keeps them from assistants).
- Tools are advertised only on Hybrid app-data runs with `propose` [R1 advertisedFor.ts:advertisedFor], not on the Iris sheet [R1 irisclient.ts:irisToolList].

## Approach and stages
### Shared engine (built in E6-1, extended in E6-2)
1. **Format** (`irisCards.ts`).
   - Add the tools to `IRIS_CARD_TOOLS` and a new `IRIS_OWNED_TOOLS`.
   - `IrisCardTarget` gains `{k:'settings'}` and `{k:'persona', id}`; E6-2 adds `{k:'module', id, cha}` and `{k:'preset', id}`.
   - `readTarget` becomes a per-tool table (tool → expected `k` and members). Every `id` and `cha` must be a non-empty string; a mismatch reads null, so the item is `unknown`.
   - `copyTarget` builds each kind from its own members. No `v` change; no new persisted shape beyond the target members (DESIGN section 11).
2. **Stored args.** The owner argument is resolved to `target` and removed from stored `args`; `target` is the only authority.
3. **Sink.** `storeOwned({tool, target, args, fp})` applies `storeLifecycle`'s refusals (abort, `allowed()`, `limit`, kind/tool match, half the turn budget). The character `sink(...)` also refuses `IRIS_OWNED_TOOLS` [R2: today it refuses only `IRIS_LIFECYCLE_TOOLS`].
4. **Facts** (`irisCardFacts.ts`). `beforeFactsOf` gains `{k:'owned', owner, fields:[{path, had, before}]}` and global modules `{id, on}`. Each snapshot refuses a no-op change, so a re-tap after a decided apply reads `changed`.
5. **Reader** (`irisCardLive.ts:readIrisCard`). Owned tools dispatch next to the lifecycle tools, before the `k !== 'character'` check [R1]. Parse (refusal → `unusable`), snapshot (refusal → `changed`), then the `fp` compare (difference → `changed`). Returns `{kind:'live-owned', proposal, item, facts, openable}`; `facts` are live lines read at each read; `openable` is the module predicate. The content-key cache rule applies and each read is re-checked against live data. `unusable` carries no cause [R4 irisCardLive.ts: `{ kind: 'unusable' }` and `Built` reason `'unusable' | 'changed'` only].
6. **Apply** (`irisCardApply.ts:applyHybridCard` → new `irisOwnedApply.ts:applyOwnedCard`), dispatched before the character branch. Keeps the `applying` key, the `utilityRunLive` refusal and `isLive` [R2]. After the loads, one synchronous block:
   - (a) re-check each change path against the kind's allow-list, plus the kind's live refusals (module toggle rule, listable, `enabledModules` shape and occurrence, persona uniqueness, preset gate, module predicate);
   - (b) compare each `before` with live (difference → decide `stale`);
   - then commit, in a kind-dependent order.
   - **E6-1 kinds (settings, persona): outcome first** (E5's `applyLifecycle` order [R2]). (c) `decide('applied')`; if refused, write nothing and return `ignored`. (d) Write: plain assignments, `setModuleGlobal`, `editPersona`; none can be refused once (a)-(b) passed. (e) A read-back mismatch is logged, never re-decided.
   - **E6-2 kinds (module, preset): write, then decide** (E3b order). Studio writes can be refused, so `runIrisTransaction` [R2] rolls back and the read-back tells `applied`, `partial` and `failed` apart. Undo is the Studio History step.
7. **Card UI.** New `src/lib/Utility/IrisOwnedCard.svelte` and a `live-owned` branch in `IrisTurnCards.svelte`. Owned rows keyed by `row.read.proposal` [R2]. `chaId` stays `''` for owned rows; the module Open chip uses `target.cha`; a not-resident module row gets the Load chip (E6-2). Text escaped through `escapeForApproval`, never `{@html}` (I10). No Undo, no toast.
8. **Notes** (`irisCardNote.ts`). Owner name read live: "Settings", `shownPersonaName`, `presetNameOf(id)` or the module name.

### E6-1: settings
- Tool `iris-propose-settings-edit` (`free`, `internal:iris`). Args: any of `temperature`, `maxResponse`, `theme`, `lineHeight`, `enableModules`, `disableModules` (string arrays, at most 20 ids). Any other key is refused.
- Allow-list `IRIS_SETTINGS_WRITE_KEYS = ['temperature','maxResponse','theme','lineHeight','enabledModules']`, a literal kept apart from `appDataClient.ts:SETTING_KEYS` [R2]. `moduleIntergration` is not in it.
- Value rules [R1]: temperature an integer 0..200, `DISABLED_NUMBER` refused; maxResponse an integer 0..2048; lineHeight 0.5..3; theme one of the five `display.theme` options (a test pins the constant).
- **Module rules.** Checked at parse against live `DBState.db.modules` and `DBState.db.enabledModules`; at read a refusal → `unusable`; in apply block (a) a refusal → `unusable`, nothing decided.
  1. `enabledModules` must be an array, else every module change is refused (so `setModuleGlobal`'s `indexOf` cannot throw after `decide`) [R3, R4 moduleListOps.ts:setModuleGlobal].
  2. The id is listable (`appDataAdmit.ts:listableModules`: non-empty string id held by exactly one row) [R4 appDataAdmit.ts:moduleOf, listableModules].
  3. **Toggle rule (R3-F1, advisor A).** `moduleToggleRows(id, rows)` returns every row `r` with `typeof r === 'object' && r !== null` and the real `matchesModuleRef(r, new Set([id]))`, in list order, with no id-type filter and no dedup. The id is toggleable only when that result is exactly one row, that row's `id === id`, and `!row.mcp` (a resident's `mcp` object and a stub's `mcp: true` both refuse [R3 codec/modules.ts:moduleEntryFields; moduleStubMatch.ts:moduleStubOf spreads the entry]). Zero rows, two or more rows (any other row holding the id as its namespace, of any id type, MCP or not), or an MCP own row: refused. Enable and disable alike. One helper `moduleToggleAllowed(id, rows)` serves propose, read and apply block (a).
  4. Disable: the id must occur exactly once in `enabledModules` (`setModuleGlobal` removes only the first occurrence [R4]); enable: it must occur zero times. Otherwise → `changed` at read (snapshot), refused at propose.
  - **Refusal text (advisor 4.1).** Rules 2 and 3 share one model-facing constant, `MODULE_TOGGLE_REFUSED`: "Error: that module cannot be turned on or off by a suggestion. The person can change it in Settings." (sent through the tools' existing `refusal()` shape [R4 irisLifecycleTools.ts, irisListTools.ts: `Error: ${text}`]). It names no cause, no MCP word, no server name, no URL; rule 2 shares it so the check order reveals nothing either. The read and apply refusals carry no text (`unusable` has no reason field). Rules 1 and 4 keep their own texts; they say nothing about rows.
- **Why the single-row rule closes the class** (adv-1 MISSED INSIGHT, restated). Runtime selection is `moduleListOf(ids)` = `db.modules.filter((m) => matchesModuleRef(m, idSet))`, then first row per id [R4 moduleRefList.ts:moduleListOf, deduplicateModuleById]; MCP attach reads that list through `getModuleMcpEntries` [R4 modules.ts:getModuleMcpEntries via getModules]. Let `own` be the only object row matching X. For any reference list S, the filtered list for S∪{X} equals that for S plus `own` (no other row matches X). No other row has id X (it would match X), so `own` neither shadows nor is shadowed by dedup, and every other row's dedup is unchanged. The two selections differ by `own` at most, so the MCP set changes only if `own` carries `mcp`, which the rule refuses. The rule reads only the rows, not the chat, character or enabled list, so it is chat-independent and composes across the ids of one card. Null rows throw in the runtime itself and are skipped by the helper (MC-011; "does not throw" only).
- **Closure: no other E6 write changes which modules are referenced, or which rows match.**
  - Reference inputs (`moduleRefs.ts:referencedModuleIds` [R4]): `enabledModules`, chat `modules`, character `modules`, persona `embeddedModule`, persona set, `moduleIntergration`.
  - E6 writes `enabledModules` only through the toggle rule. `moduleIntergration` has two writers in the fork: the settings root key (not in `IRIS_SETTINGS_WRITE_KEYS`) and the preset SetPath `presetModuleIntegration` [R4 fieldRegistry.ts; presetFields.ts `plain('moduleIntergration', ...)`], whose value becomes the working copy on preset selection (g1-r3 E-1). `IRIS_PRESET_FIELDS` excludes it (the preset read set has no `moduleIntergration` [R4 appDataText.ts preset `info`]); R-T1 pins it. No card writes a chat. The Studio registry has no character `modules` path [R3]. Persona cards refuse `embeddedModule` and never write `risutaniumPersonaModules`; persona binding and sets key by persona id, not name (g1-r3 "Other matcher paths").
  - Row side: no E6 write changes `id`, `namespace` or `mcp`. The only namespace SetPath is `moduleNamespace` [R4 fieldRegistry.ts], excluded from `IRIS_MODULE_FIELDS` and refused at module-card parse (M-T1). No card creates a module.
  - Pins: S-C2 (settings and persona args), M-T1 (module args), R-T1 (preset args).
- **Low Level Access fact line (MC-15543).** For each id in an enable, the card shows `iris.settingsModuleLowLevelOn` "Low Level Access is on for {name}" when the one toggled row has `lowLevelAccess === true` (a stub carries the entry's flag [R2]), with the row's live name. No tick, no refusal, never on a disable. The r3 "referenced set" extension is superseded, not dropped: every toggle that would reach another row is now refused, so the toggled row is the only row a toggle switches.
- Apply: plain assignment on `DBState.db.<key>`; modules through `moduleListOps.ts:setModuleGlobal(id, on)` [R2].
- `temperature` and `maxResponse` are also the active preset's working values; the before compare makes the second of two such cards read `changed`.

### E6-1: personas
- **Read kind (MC-15541).**
  - (a) `AppDataKind` gains `'persona'`, `KIND_PROPERTY.enum` gains it, `PARTS_OF_KIND.persona = ['info']` [R2 appDataClient.ts]. The `app_list`/`app_read` descriptions name personas; `app_search` is unchanged.
  - (b) `listablePersonas` (`appDataAdmit.ts`) lists in list order, by id and shown name, entries whose `id` is a non-empty string held by exactly one entry. `resolvePersona(given, personas)` (`appDataResolve.ts`) resolves an id or exact name to `none`, `ambiguous` or `one`, modelled on `resolvePreset`; the propose tool uses the same resolver.
  - (c) `info` renders `name`, `id`, `description` (`personaPrompt`) and `note` only. `icon`, `largePortrait`, `embeddedModule`, `risutaniumPersonaModules` are never read into the source.
  - (d) INV-M: for the selected index, name, description and note come from the mirror (`username`, `personaPrompt`, `userNote`); otherwise from the entry, with `note ?? ''` [R2 personaList.ts].
  - (e) Behind the client's existing registration check, which runs before arguments are read [R2]. Nothing is asked per item (as presets, MC-14361). Text goes through `partText` with `buildRedactor(DBState.db, null)`.
  - New `AdmittedPersonaSource {kind:'persona', persona:{id,name,description,note}, redact}`; `entryCount` gives null; `wholeText` has an `info` branch.
  - Help key `assistantReadsAppDataHelp` names personas and the settings and persona suggestions; E6-2 adds modules and presets. The translator writes the 7 locales.
- **Card.** Tool `iris-propose-persona-edit`. Args: `persona` (through `resolvePersona`), `name` (one line, at most 200 characters), `description`, `note` (each at most `IRIS_MAX_CHARS`). `icon`, `largePortrait`, `embeddedModule`, `risutaniumPersonaModules` refused. Owner is the stable id; before values follow (d). Apply re-checks that exactly one entry holds the id, then writes through `personaList.ts:editPersona` [R2]. No Undo (MC-15542).

### E6-2: modules
- Tools: `iris-propose-module-edit` (`module`, plus `name`, `description`, `backgroundEmbedding`, `customModuleToggle`); `iris-propose-module-lorebook-edit` and `iris-propose-module-regex-edit` (`module`, plus the list tools' `changes`).
- Allow-list `IRIS_MODULE_FIELDS` = `moduleName`, `moduleDescription`, `backgroundEmbedding`, `customModuleToggle` [R1]. Never `moduleLowLevelAccess`, `moduleNamespace`, `moduleHideIcon`; `enabled` is left out (settings owns it). `mcp` and `namespace` are refused as arguments; the registry has no `mcp` path [R2]. A module card on an MCP module writes only these fields, none of which selection, dedup or `getModuleMcpEntries` reads (adv-1 4.6; no rule needed).
- **Propose scope and `cha`.** `moduleScopeDetail` [R3] gains `holders: ReadonlyMap<moduleId, chaId>`; the last non-private target holding the module wins; a private target (admitted after a confirm in the run) only when no non-private target holds it. `cha = holders.get(id)`. Existing callers ignore the field. The private `moduleSourceOf` resolve becomes an exported helper. Out-of-scope → `MODULE_SCOPE` or `MODULE_PRIVATE` [R4 appDataRun.ts].
- **Apply predicate, no loop** (`moduleOpenFor(module)`): the selected slot (`characters[selIdState.selId]`) qualifies when `holderOf(slot.chaId)` is `resident` and `selected` [R2]; `license !== 'private'` (MC-15540); and `matchesModuleRef({id, namespace}, new Set(moduleRefsOf(slot.modules)))`, where `moduleRefsOf(value: unknown): string[]` is the filter of `appDataAdmit.ts:attachedModuleRefs` [R4], factored out and shared. Non-array or non-string entries give nothing and never throw. Any qualifying selected character counts, not only `cha`.
- **Case mapping.**

  | case | result |
  |---|---|
  | module row none or twin | `unusable` (read and Apply) |
  | the module row is a store2 stub | `not-resident` |
  | predicate holds | write |
  | selected character is private and attaches the module | `not-open`, line `iris.modulePrivateToApply`; pending |
  | otherwise | `not-open`, line `iris.moduleOpenToApply`; pending |

  The Open chip (`changeCharOrAlert` on `cha`) shows only when `holderOf(cha)` is not `gone` and `cha` is not private.
- **Not-resident module card.** A "Load module" chip dynamically imports `studio/assets/moduleStubLoad.svelte`, awaits `requestStudioModuleLoad(id)` [R2: never throws, leaves the stub on failure], re-reads the row. Apply on a stub returns `not-open` without deciding.
- **Write seam.** `openModuleForm.svelte.ts` (import leaf [R2]) gains a plain `granted: string | null`, `withModuleWriteGrant(id, fn)` (refuses nesting; runs synchronous `fn` in `try`/`finally granted = null`) and `moduleWriteTargetId() = granted ?? openStudioModuleId()`. `studioHistoryService.svelte.ts` passes `moduleWriteTargetId` as `openModuleId`; `resolveModuleTarget` reads it per call [R2]. `published`, `withdrawn` and the token are never touched. `await service.whenReady(owner)` precedes the block; the `runIrisTransaction` rollback runs inside the same grant.
- Lists: `loreSnapshot`/`regexSnapshot` split into reader-based cores; the module path uses `createModuleLiveReader(module)`; Apply reuses the `irisListApply.ts` appliers with `deps.owner = moduleOwnerKey(id)` [R1].
- Background (MC-14193): `irisReview.svelte.ts` gains the module `backgroundEmbedding` rule (`needsReview`, `unlocked`, `markFullOpened`). Apply refuses without `takeReviewConfirmation` in the block. Reuses `iris.backgroundConfirm`, `iris.backgroundConfirmLocked` [R1].

### E6-2: presets
- Tools: `iris-propose-preset-edit` (`preset` through `resolvePreset`, plus fields); `iris-propose-preset-regex-edit` (`preset` plus `changes`).
- `IRIS_PRESET_FIELDS` is a **literal** constant of SetPath names, one per preset `info` read key except `id` (name, temperature, maxContext, maxResponse, frequencyPenalty, PresensePenalty, top_p, top_k, repetition_penalty, min_p, top_a, mainPrompt, jailbreak, globalNote) [R4 appDataText.ts preset `info`], plus the prompt template and regex list tools. It is not computed from the read set, so a later read widening cannot widen writes (adv-1 4.2). A test asserts it maps exactly onto the read keys minus `id` today. Values must pass `presetValueAllowed`.
- Never a key, URL, model, provider, plugin, proxy, sub-model, `customProxy*`, `openrouter*` or `presetModuleIntegration` path. Not `SESSION_OWNER_KINDS.preset.setPaths`.
- Route: `resolveOwnerTarget(presetOwnerKey(id), () => null)` and `liveReaderOf` [R1], never `resolveLiveTarget`.
- **Restore gate.** In the block, before the first write: if `presetWriteGated(id)` [R2], return `ignored` without deciding; the card stays pending. The adapter's `not-selected` refusal stays as a second line.
- Owner and undo: session owner `presetOwnerKey(id)`, memory-only, `editable` [R1]. No open rule.

## Expected files
E6-1:
- `process/utility/conversations/irisCards.ts`, `irisCardNote.ts`
- `iris/irisCardSink.ts`, `irisProposalSink.ts`, `irisCardFacts.ts`, `irisCardLive.ts`, `irisCardApply.ts`
- new `iris/irisOwnedKind.ts` (leaf constants, `MODULE_TOGGLE_REFUSED`), `irisSettingsProposal.ts` (`moduleToggleRows`, `moduleToggleAllowed`; imports only `process/moduleRefs`), `irisPersonaProposal.ts`, `irisOwnedTools.ts`, `irisOwnedApply.ts`
- `process/mcp/irisclient.ts`, `toolCapability.ts`
- `process/mcp/appdata/appDataClient.ts`, `appDataAdmit.ts`, `appDataResolve.ts`, `appDataText.ts`
- `lib/Utility/IrisTurnCards.svelte`, new `IrisOwnedCard.svelte`
- `src/lang/*.ts` (8)
- tests, including new `iris/tests/irisModuleToggleOracle.test.ts`

E6-2:
- the same engine files; new `irisModuleProposal.ts`, `irisPresetProposal.ts`
- `irisListProposal.ts`, `irisListKind.ts`, `irisListApply.ts`, `irisReview.svelte.ts`
- `appdata/appDataModules.ts`, `appDataAdmit.ts` (`moduleRefsOf`), `appDataClient.ts`
- `studio/assets/openModuleForm.svelte.ts`, `studio/history/studioHistoryService.svelte.ts`
- `IrisOwnedCard.svelte`, `IrisTurnCards.svelte`, `src/lang/*.ts`, tests

Untouched: `moduleRefs.ts`, `moduleRefList.ts`, `modules.ts` (the run path; not edited to ease the oracle), `UtilityScreen.svelte`, side-chat files, `utilityConversation.svelte.ts`, `settingsFields.ts`, `studioScreen.svelte.ts`, import/backup/`.bin` writers. No root key. Overlap with UI-1 (#2760): `IrisTurnCards.svelte`, `src/lang/*`; import `IrisCard` from wherever main has it at rebase time.

## Invariants and compatibility
- I1/I2: handlers only call `storeOwned`. Every tool `free`, none `data-write`; nothing applies without the person's tap. The persona read adds no tool and no capability row.
- I3: tools only in `hybridIrisTools`.
- I5: old builds, and E6-1 for E6-2 items, read the items as `unknown` and carry them byte for byte.
- I6: dirty tracking covers root assignments, the `setModuleGlobal` reassign, `editPersona` on `DBState.db`, Studio History.
- I7: `irisclient.ts` statically loads none of `irisOwnedApply`, `moduleListOps`, `moduleStubLoad`, the Studio graph.
- I8: localeParity. I10: escaped text only.
- MCP never model-writable or model-readable (MC-13891 Q4, MC-14713): an applied toggle changes, in every reference context, exactly the one row the card names, and that row carries no `mcp` (single-row rule plus Closure). The refusal text is one generic constant.
- MC-175/223/350: only upstream fields change (S-C1, P-C1, M-C1, R-C1).
- MC-14640: no plugin refusal.

## Acceptance scenarios
- A1: a settings card applies within the list.
- A2: an out-of-list key never applies.
- A3: a stale card.
- A4: a persona edit survives `saveUserPersona`.
- A5: a module applies only when attached to a qualifying selected character.
- A6: `lowLevelAccess`, `namespace` and `mcp` are never written.
- A7: a module background needs the tick and shows escaped text.
- A8: presets go through the session route; the active preset writes the working copy.
- A9: preset secret paths and `presetModuleIntegration` never apply.
- A10: an old reader carries E6 items.
- A11: `.bin` round trips.
- A12: a card toggles only an id that exactly one row matches (by id or namespace), whose own id it is, and never a row carrying MCP; in every reference context the toggle changes only that row and never the MCP set.
- A13: on enable, the Low Level Access line names the toggled module when its flag is on.
- A14: Iris can list and read personas, mirror first, no icon.
- A15: a refused outcome write leaves E6-1 data unchanged.
- A16: a restore-gated preset card stays pending.
- A17: every module-toggle refusal gives the same text, with no MCP word, server name or URL.

## Required tests
Pre-fix base for every row: df95629ab. Classes:
- **R, mutant-only:** the tool or helper is absent on base, so the red evidence is the named mutant (E3b/E5 practice). Import failures do not count.
- **R, DESIGNED, NOT DEMONSTRATED:** expected to fail on base with an assertion, as stated.
- **C:** passes before and after.

Module fixtures are built like the real producers (MC-329): resident rows as stored bodies (`codec/modules.ts:storedModule` shape, `mcp:{url:'https://mcp.invalid/a'}`); stubs from `moduleStubOf({...moduleEntryFields(body), unit, al, il})`.

| id | scenario | class | base / expected failure | fixture |
|---|---|---|---|---|
| S-T1 | parse refuses `maxContext`, `language`, `openAIKey`, `plugins`, `moduleIntergration`; accepts the 5 keys | R | mutant-only | none |
| S-T2 | stored args naming `zoomsize` read `unusable`; a frozen proposal with path `openAIKey` through `applyOwnedCard` writes nothing | R | mutant-only | `writeIrisCardOutcome` fixtures |
| S-T3 | temperature changed by hand: `changed`; Discard → `stale`, target stays `{k:'settings'}` | R | mutant-only | conversation store |
| S-T4 | value changes in the `isLive` window → `stale`, value untouched | R | mutant-only | deps hook |
| S-T5 | theme `'custom'` refused; constant equals the `display.theme` options | R/C | mutant-only / C | settings data |
| S-T6 | unknown or already-on id refused; `enabledModules` not an array: refused at read and in the block, nothing thrown or decided; id occurring twice in `enabledModules`: disable refused at propose, `changed` at read, nothing decided in the block; an applied enable persists through a store2 save | R | mutant-only (the in-place-push mutant may be equivalent; record if it survives) | E5-T2 save harness |
| S-T7 | a Hybrid app-data run advertises the settings tool; read-only or scheduled runs do not | R | DESIGNED, NOT DEMONSTRATED: base set lacks the name | `advertisedFor` input |
| S-T8a | own-id MCP row (resident and stub): enable and disable refused at propose (nothing stored), at read (`unusable`; the row gained `mcp` after propose) and in the block (frozen proposal) | R | mutant-only | real producers |
| S-T8b | another row holding X as namespace refuses X at the three sites: MCP resident, MCP stub, **non-MCP** resident, and a holder with a non-string id. An empty namespace on another row does not refuse; a row whose namespace equals its own id does not refuse | R | mutant-only | namespace set before the producer runs; for read/apply the holder is added after propose |
| S-T8d | dedup shadow (g1-r3 fixture): A `{id:'X'}`, M1 `{id:'Z', namespace:'X'}`, M2 `{id:'Z', namespace:'Y', mcp}`, `enabledModules` holding `Y`: enable and disable of X refused at the three sites | R | mutant-only (red under mutant 1, the r3 rule) | real producers |
| S-T8c | bounded exhaustive oracle with the real `moduleListOf` (reads `DBState.db.modules`): for every table of up to 3 rows over the alphabet below, every candidate string T, and every reference list S over the alphabet's reference strings without T: if `moduleToggleAllowed(T, rows)`, then the allowed row has id T and falsy `mcp`, and `moduleListOf([...S, T])` minus that row equals `moduleListOf(S)` (same rows, same order) and their MCP rows are equal. Non-vacuity: some toggles allowed, some refused, and each historical witness (1-row own MCP, 2-row namespace holder, 2-row non-string-id holder, 3-row dedup shadow with S = [Y]) is enumerated and refused | R | mutant-only (red = mutants 1-5) | alphabet: ids `X`, `Z`, a number, empty; namespaces absent, empty, `X`, `Y`, `Z`; `mcp` absent, object, stub `true` |
| S-T8e | apply path: MCP modules attached through other references (a chat `modules` ref, `moduleIntergration`); an allowed enable and an allowed disable through `applyOwnedCard` leave the real `getModuleMcpEntries()` deep-equal | R | mutant-only | real producers; chat and character fixture |
| S-T8f | refusal text: the propose refusals for S-T8a, S-T8b (MCP and non-MCP holders), S-T8d and an unknown id are byte-identical, equal `MODULE_TOGGLE_REFUSED`, and contain neither `MCP`/`mcp` (case-insensitive), the fixture URL, nor a module name | R | mutant-only | as S-T8a/b/d |
| S-T9 | enable card shows the LLA line for a toggled resident with `lowLevelAccess:true` and a stub carrying it; not for `false`, not on disable | R | mutant-only | real producers |
| S-T10 | outcome write refused (`readOnlyReason` record): settings and persona apply write nothing | R | mutant-only | read-only record |
| S-T11 | a no-op change (after = before) is refused at propose | R | mutant-only | none |
| S-C1 | `.bin` from the real exporter holds the applied values | C | passes before/after | `presetMetaBinRoundTrip` pattern |
| S-C2 | settings and persona parse refuse every reference-input key (`moduleIntergration`, `embeddedModule`, `risutaniumPersonaModules`) | R | mutant-only | none |
| P-T1 | parse refuses `icon`, `largePortrait`, an unknown persona, an id held twice | R | mutant-only | personas via `normalizePersonas` |
| P-T2 | selected persona: apply description, then `saveUserPersona()`: entry and mirror both new | R | mutant-only | mirror ahead of entry |
| P-T3 | personas reordered between propose and apply: the same id is applied | R | mutant-only | none |
| P-T4 | hand edit after propose → `changed`; Discard keeps target `{k:'persona', id}` | R | mutant-only | none |
| P-C1 | `.bin` round trip of an edited persona | C | passes before/after | real exporter |
| PR-T1 | `app_list kind:persona` lists unique-id personas by id and shown name (mirror name for the selected one); duplicate-id entries are not listed | R | DESIGNED, NOT DEMONSTRATED: base `kindOf` refuses, so the items assertion fails | `normalizePersonas`, then the mirror edited |
| PR-T2 | `app_read persona info` returns name, id, description, note; selected gives mirror values; no icon data URL, `largePortrait` or module ids | R | DESIGNED, NOT DEMONSTRATED: base refuses | persona with icon and module set |
| PR-T3 | a persona read on an unregistered loop is refused before args | C | passes before/after | no registration |
| PR-T4 | a synthetic known secret in a persona description is redacted | R | mutant-only | `knownSecretValues` synthetic key |
| PR-T5 | an ambiguous name gives the ids refusal; propose and read resolve the same id | R | mutant-only | two same-name personas |
| G-T1 | every `hybridIrisTools()` tool has a `free` row, none `data-write` | C | passes on base | `toolCapability` |
| G-T2 | kind mismatch (settings with `k:'character'`, persona without id, module with `cha:''`) reads `unknown` | C | passes on base; red = mutant | irisCards fixtures |
| G-T3 | I7 load guard | R | mutant-only | load counters |
| G-T4 | `<script>x()</script>` shown as text; no `script` element | C | new component | jsdom `mount` |
| G-T5 | the character sink refuses an owned tool name with a character proposal | C | guard; red = mutant | sink fixtures |
| G-C1 | an E6 item on a reader without the tool reads `unknown`; a sibling outcome write carries it byte-identical | C | passes before/after | canonical JSON |
| N-T1 | note names: "Settings", the selected persona's mirror name, the live preset name, the module name | R | mutant-only | none |
| M-T1 | (a) parse refuses `lowLevelAccess`, `namespace`, `hideIcon`, `mcp`; (b) stored args with them read `unusable`; (c) frozen proposals with paths `moduleLowLevelAccess`, `moduleNamespace` write nothing | R | mutant-only | live module, History fake |
| M-T2a | propose: `cha` is the current target when both non-private targets hold the module, else the initial one; a non-private initial target wins over a confirmed private current one; `copyTarget` keeps `cha` | R | mutant-only | two targets, `moduleScopeDetail` |
| M-T2b | selected = another non-private character attaching the module by namespace: applies | R | mutant-only | two characters |
| M-T2c | selected = a private character attaching it → `not-open` with `iris.modulePrivateToApply`, nothing written, pending | R | mutant-only | `license:'private'` |
| M-T2d | module detached from every character → `not-open`; Open chip hidden when `cha` is gone | R | mutant-only | as above |
| M-T2e | unattached selected → `not-open`; after selecting `cha`, Apply writes; `moduleWriteTargetId()` null afterwards; `openStudioModuleId()`/`withdrawnOpenModuleId()` unchanged; a slot whose `modules` is not an array gives `not-open` without throwing | R | mutant-only | as above |
| M-T3 | background without the tick writes nothing; ticked after open, applies once | R | mutant-only | live module |
| M-T4 | 1,000 characters: tick locked until opened; 100: tick at once | R | mutant-only | as M-T3 |
| M-T5 | `<iframe><script>` background after "Show more": no such elements; Apply disabled until ticked | R/C | mutant-only | jsdom |
| M-T6 | unattached module at propose → `MODULE_SCOPE`, nothing stored | R | mutant-only | `moduleScopeDetail` |
| M-T7 | lorebook card stale after a hand edit; applies as one History step that Undo reverts | R | mutant-only | History fake |
| M-T8 | grant: nested grant refused; `granted` cleared when `fn` throws; with Studio publishing X, a grant on Y writes only Y and leaves `published` at X | R | mutant-only | `openModuleForm` state |
| M-T9 | stub module: `not-resident`, Apply pending, Load chip calls `requestStudioModuleLoad(id)`, row re-reads `live-owned` | R | mutant-only | `moduleStubOf`; loader fake |
| M-C1 | `.bin` round trip of a card-edited module | C | passes before/after | real exporter |
| R-T1 | preset parse refuses key, model, proxy and `presetModuleIntegration`/`moduleIntergration`; frozen `presetApiType` and `presetModuleIntegration` proposals write nothing; `IRIS_PRESET_FIELDS` maps exactly onto the preset `info` keys minus `id` | R | mutant-only | `makePreset` with `PRESET_SECRETS` |
| R-T2 | active preset → `DBState.db.temperature`; inactive → slot; both undo | R | mutant-only | `makePreset`, `botPresetsId` |
| R-T3 | `presetValueAllowed` at parse and apply | R | mutant-only | - |
| R-T4 | `presetWriteGated(id)` true: Apply writes and decides nothing (pending); after the gate lifts, it applies | R | mutant-only | `withdrawOpenPresetId` |
| R-T5 | hand edit → `changed`; Discard keeps target `{k:'preset', id}` | R | mutant-only | - |
| R-C1 | `.bin` round trip of an edited preset | C | passes before/after | `presetMetaBinRoundTrip` pattern |
| R-C2 | a `pluginmodel:::x` preset accepts a temperature card (MC-14640) | C | guard | `makePreset` |

S-T8c sizing (adv-1 measured 65,640 tables in 0.9 s in plain Node; the rune proxy and CI are slower): keep the 3-row bound; if the local run exceeds about 5 s, shrink the alphabet (never the row bound) and keep the four witnesses as explicit cases. Oracle strength check, recorded once in the E6-1 Gate 2 evidence (a test mutant, not a code mutant): weakening S-T8c to S = [] only must let mutant 1 survive it, showing the oracle, not the fixtures, closes the class.

Manual check (not a gate row): apply `theme: customHTML` with an empty `guiHTML`; the chat stays usable and Settings is reachable.

## Mutants to kill (scratch copies only)
E6-1:

| mutant | row that must fail |
|---|---|
| add `maxContext` (or `moduleIntergration`) to the write keys | S-T1 |
| drop the apply path re-check | S-T2 |
| skip the reader `fp` compare | S-T3 |
| skip the before compare | S-T4 |
| accept any theme | S-T5 |
| skip the listable check | S-T6 |
| drop the non-array `enabledModules` refusal | S-T6 (throws after `decide`) |
| allow a disable of an id occurring twice | S-T6 |
| 1. toggle rule refuses only when a matching row carries `mcp` (the r3 rule) | S-T8b (non-MCP holder), S-T8d, S-T8c |
| 2. keep a string-id filter in `moduleToggleRows` | S-T8b (non-string-id holder), S-T8c |
| 3. check the id row only (the r2 rule) | S-T8b, S-T8d, S-T8c |
| 4. drop the own-row `mcp` check | S-T8a, S-T8c |
| 5. test `mcp` only as an object with a URL (stub flag missed) | S-T8a (stub), S-T8c |
| drop the own-id condition (`row.id === id`) | S-T8c (unknown id with one namespace holder) |
| drop the toggle rule at parse | S-T8a/b/d (propose and read) |
| drop it in the apply block, or read the id row there instead of calling the helper | S-T8a/b/d (frozen proposal, holder added before Apply) |
| cause-specific refusal text (or a separate text for the listable refusal) | S-T8f |
| never show the LLA line, or read it from another flag (`hideIcon`) or ignore stubs | S-T9 |
| write before deciding | S-T10 |
| drop the no-op refusal | S-T11 |
| accept `embeddedModule` or `risutaniumPersonaModules` in persona args | S-C2 |
| write the entry without the mirror | P-T2 |
| address the persona by index | P-T3 |
| read the entry for the selected persona | P-T4, PR-T2 |
| allow `icon` | P-T1 |
| list duplicate-id personas | PR-T1 |
| return `icon` in persona info | PR-T2 |
| identity redactor for personas | PR-T4 |
| separate resolvers for propose and read | PR-T5 |
| `copyTarget` drops the persona `id` | P-T4 (Discard) |
| accept `k:'character'` or `cha:''` | G-T2 |
| static import of `irisOwnedApply` | G-T3 |
| `{@html}` | G-T4 |
| drop the owned-tool refusal in the character sink | G-T5 |
| wrong `k` in notes | N-T1 |

Withdrawn from r3 (adv-1 section 6): "`moduleRowsReachedBy` deduplicates by id" and "match an empty namespace" (killed through mutants 1-3 by the oracle, or not expressible without editing `moduleRefs.ts`); "LLA line over the id row only" (now the specification).

E6-2:

| mutant | row that must fail |
|---|---|
| add `lowLevelAccess`, `namespace` or `mcp` to `IRIS_MODULE_FIELDS` | M-T1 |
| drop the module apply re-check | M-T1c |
| first target wins for `cha`; prefer the private holder | M-T2a |
| `copyTarget` drops `cha` | M-T2a, G-T2 |
| `copyTarget` drops the preset `id` | R-T5 (Discard) |
| predicate by `cha` only | M-T2b |
| drop the private exclusion; private holder shows `iris.moduleOpenToApply` | M-T2c |
| skip the predicate | M-T2e |
| raw `slot.modules` passed to `matchesModuleRef` | M-T2e (non-array slot) |
| leave `granted` set | M-T2e, M-T8 |
| grant through `publishOpenModuleId` | M-T2e |
| `needsReview` ignores the module | M-T3 |
| `unlocked` ignores length | M-T4 |
| "Show more" without `markFullOpened` | M-T5 |
| skip the propose scope | M-T6 |
| skip list `fp` | M-T7 |
| allow a nested grant | M-T8 |
| decide on a stub | M-T9 |
| `setPaths` as the preset allow-list | R-T1 |
| add `presetModuleIntegration` to `IRIS_PRESET_FIELDS` | R-T1 |
| `resolveLiveTarget` for presets | R-T2 |
| write the slot for the active preset | R-T2 |
| skip `presetValueAllowed` | R-T3 |
| drop the `presetWriteGated` check | R-T4 |

Suites run in full: `src/ts/iris`, `src/lib/Utility`, `src/ts/process/utility/conversations`, `src/ts/process/mcp` (with `appdata`), the `advertisedFor` tests, `src/lang`, `src/ts/drive/tests/*BinRoundTrip*`, the existing `moduleRefs`/`moduleRefList` tests (untouched; guard for the oracle's dependency). E6-2 also runs `src/ts/studio`. Then `pnpm check`.

## Risks and trade-offs
- **Restriction: an id that any other row matches (another row's namespace equals it) cannot be toggled by a card, even with no MCP row.** Scope: E6-1 settings cards only; Settings still toggles it by hand. Authority: design choice enforcing MC-13891 Q4 / MC-14713 (MCP never model-writable) and MC-13892 (the tap approves what the card shows). Protected asset: the MCP attach set, and the person's approval matching the effect. Failure prevented: a "Turn on/off for all chats: A" card that also switches namespace holders, or reveals or hides a dedup-shadowed MCP row (g1-r3 executed case 1). Workflow affected: organically empty, since module ids are fresh v4 values at every creation and import site and the namespace is a hand-typed Module Integration label (adv-1 section 2, INHERITED, not re-read). Least restrictive alternative: g1-r3 correction 1 (reached rows plus same-id rows) with every switched row named on the card; rejected because it keeps the dedup model in the guard and the LLA line, and still switches unnamed rows (adv-1 DO NOT). MC-8040 ("warn rather than restrict") weighed: the MCP half enforces the user's own ruling, where MC-8040 does not weigh; for the non-MCP half, a warning would need the card to model displacement, the case is rare, and the restriction is reversible without data consequence. If Gate 1 classes it as a restriction with no authority, the orchestrator asks adv-1 section 3's optional question rather than argue a round.
- **Restriction: a module carrying `mcp` cannot be toggled by a card, either direction.** Authority: MC-13891 Q4 and MC-14713 as applied by the orchestrator at r1 F2. Strict and reversible.
- A workspace-URL MCP module or an MCP row dedup hides today is refused although nothing would attach now (fail-closed, accepted at r3).
- A namespace or stale-id entry in `enabledModules` cannot be turned off by a card (cards address rows by id; follows from the listable rule).
- The generic refusal still tells the model one bit: "not toggleable by a suggestion". Where the model can read every matching row's namespace (only in-scope modules show `namespace` [R4 appDataText.ts module `info`]), it could infer the MCP cause by elimination for that module. Accepted: inherent to enforcing the ruling, and limited to modules already in its read scope.
- Non-object rows and stub/body disagreement: skipped, never thrown on (MC-011).
- The E6-2 list refactor touches `irisListProposal.ts`; the character rows must stay green unchanged.
- `temperature`/`maxResponse` have two writers (settings, active preset); the before compare keeps them consistent.
- E6-1 has no Undo (MC-15542); outcome first keeps the stored outcome honest.
- For one synchronous call, the grant swaps the module id the history service sees.
- The persona read widens a `read` tool to new user text inside the same opt-in and help text (MC-15541).
- A boot module preset can replace `enabledModules` at launch, as it does for a hand toggle (adv-1 4.7; out of class).

## Critical contracts changed (opus-reviewer at each Gate 2)
1. **Persisted card format** (targets including `cha`, `copyTarget`). Failure: a module item applies to the wrong owner, or decide throws on canonical JSON.
2. **Security enforcement** (four literal allow-lists, the single-row toggle rule and its generic refusal, preset secret paths). Failure: `openAIKey`, `moduleLowLevelAccess`, `moduleNamespace`, `presetModuleIntegration` or `presetApiType` reaches a write; an applied toggle changes any row other than the named one or the MCP set in some reference context; a refusal names an MCP cause.
3. **Dirty tracking and commit order** (root writes, the `enabledModules` reassign, the persona mirror, E6-1 outcome first). Failure: an applied persona reverted by `adoptMirror`, or a change applied under a refused outcome, or `applied` decided while a duplicated id stays enabled.
4. **Module write grant.** Failure: the grant outlives the block, or published or withdrawn state changes.
5. **Review tick** (MC-14193) on the module background.

## g1-r3 and advisor disposition
| finding | disposition | where |
|---|---|---|
| R3-F1 dedup displacement | ADDRESSED by advisor mechanism A (not correction 1) | E6-1 Module rules 3: exactly one matching object row, own id, no `mcp`; proof restated; Closure restated. S-T8d (g1-r3 fixture, three sites), S-T8c replaced by the with/without-X oracle over tables and reference lists with S = [Y] among them, S-T8e (real `getModuleMcpEntries` through the apply path). Mutants 1-5, own-id, site mutants |
| R3-F1 second gap (string-id filter) | ADDRESSED | Filter dropped; any non-null object row is matched by the real `matchesModuleRef`. S-T8b non-string-id holder; mutant 2 |
| E-1 preset path to `moduleIntergration` | ADDRESSED | Closure names `presetModuleIntegration` and preset selection; `IRIS_PRESET_FIELDS` literal excludes it; R-T1 extended; mutant "add `presetModuleIntegration`" |
| E-2 S-T8c class | ADDRESSED (moot) | S-T8c replaced; all new-helper rows R, mutant-only |
| Non-blocking: duplicate `enabledModules` entries | ADOPTED as a refusal | Module rules 4; S-T6; mutant; Critical contract 3 |
| Non-blocking: LLA over the same rows as the refusal | ADOPTED, by construction | The LLA line reads the one toggled row, the same row the rule admits |
| r2 adopted point "LLA over the referenced set" | SUPERSEDED, not dropped | Toggles reaching any other row are now refused, so the referenced set is the toggled row; Open item "Confirm 1" closed by this |
| Advisor 4.1 refusal as read channel | ADDRESSED | `MODULE_TOGGLE_REFUSED`, shared by listable and toggle refusals; `unusable` has no cause; S-T8f; mutant; residual one-bit inference in Risks |
| Advisor 4.2 literal preset list | ADDRESSED | E6-2 presets; R-T1 mapping assertion |
| Advisor oracle-strength check | ADDRESSED | Required tests, after the table (recorded once in Gate 2 evidence) |
| Advisor restriction fields (gates.md:224) | ADDRESSED | Risks, first two items, with MC-8040 weighing |
| Simpler path (g1-r3) | ADOPTED | Same rule as advisor A. Not an MC-697 rewrite: one predicate, one helper filter, the test table |

r2 and r1 findings: all CLOSED (g1-r3 "r2 closure"; g1-r2 "r1 closure"). R2-F1's helper call sites (propose, read, apply block) are kept; only its predicate changed.

## Premises
- P1 [R1] An unknown tool or `k` reads `unknown` and is carried.
- P2 [R1] Non-character targets read `unknown` today, so owned tools need their own dispatch.
- P3 [R2] The character sink refuses `chaId === ''` and refuses only lifecycle tools by name.
- P4 [R1] A module is "open" only while Studio publishes it; the chat surface is inert while Studio is open.
- P5 [R2] `presetAdapter.resolve` refuses a gated id with `not-selected`; `presetWriteGated` is a plain set check.
- P6 [R2] `editPersona` adopts the mirror and writes the entry plus the mirror (INV-M in personaList.ts).
- P7 [R2] `SETTING_KEYS` holds 11 read keys including the four scalar write keys.
- P8 [R1] `MODULE_INFO_FIELDS` includes `enabled`. P9 [R1] `needsReview` checks `backgroundHTML` only. P10 [R1] `memoryOnly` is editable.
- P11 [R3] A stub carries `namespace`, `lowLevelAccess` and `mcp: true` from its entry; `exportModuleRow` refuses on `row.mcp` [R4 moduleListOps.ts].
- P12 [R3] `moduleScopeDetail` walks `targetChaIdsOf`, loads each admitted target, matches by id or namespace.
- P13 [R2] `holderOf` classifies none, trashed, twin, group as `gone`, a cold stub as `stub`, and gives `selected`.
- P14 [R2] `resolveModuleTarget` reads `openModuleId()` per call; `openModuleForm.svelte.ts` is an import leaf.
- P15 [R2] `applyLifecycle` commits the outcome before the library write. P16 [R2] `requestStudioModuleLoad` never throws.
- P17 [R4] `fieldRegistry.ts`: `moduleNamespace` is the only namespace path; `presetModuleIntegration` exists with value `text`; no `mcp` or character `modules` path [R3].
- P18 [R4] `matchesModuleRef(module, refSet) = refSet.has(module.id) || !!(module.namespace && refSet.has(module.namespace))`, no imports in `moduleRefs.ts`. `moduleListOf(ids)` filters `getDatabase().modules` with it, then keeps the first row per id. `getModuleMcpEntries` = non-stub, non-workspace `mcp.url` rows of `getModules` (memoized over `moduleListOf`).
- P19 [R4] `referencedModuleIds` inputs: enabled, chat, character, persona `embeddedModule`, persona set, `moduleIntergration`. `setModuleGlobal` calls `indexOf`, pushes or splices the first occurrence, then reassigns.
- P20 [R4] `listableModules` lists objects with a non-empty string id held once; `attachedModuleRefs` filters strings from a possibly non-array list.
- P21 [R4] Tool refusals are `[{type:'text', text:'Error: ' + text}]`; `unusable` carries no reason; app-data module `info` shows `namespace`; preset `info` has no `moduleIntergration`; `MODULE_SCOPE`/`MODULE_PRIVATE` live in `appDataRun.ts`.
- P22 INHERITED FROM SIZING: `writeIrisCardOutcome` copies items and carries `unknown` ones; the `applying` key; the E3b order for Studio writes.
- P23 INHERITED FROM adv-1 (not re-read): module ids are fresh v4 at creation and import sites; adv-1's bounded-check counts and timings (diagnostic, not E6 tests).

## Open items
- **Product questions:** none. MC-15540..15543 and the F2 ruling are applied. adv-1 section 3's optional question is held for the orchestrator only if Gate 1 disputes the non-MCP restriction's authority.
- **Confirm (Gate 1; not maintainer questions unless disputed):** when the only holder in the run is a confirmed private target, `cha` falls back to it and the Open chip stays hidden; otherwise a non-private holder is preferred (confirmed at r3; carried). Former Confirm 1 is closed as superseded.
- **Locale keys** (en; the translator writes the other 7; ui-copy review at each Gate 2):
  - E6-1: `iris.ownedSettingsName` "Settings"; `iris.settingsCardTitle` "Change settings"; `iris.settingsModuleOn` "Turn on for all chats: {name}"; `iris.settingsModuleOff` "Turn off for all chats: {name}"; `iris.settingsModuleLowLevelOn` "Low Level Access is on for {name}"; `iris.personaCardTitle` "Change persona {name}"; `iris.personaNote` "Note" (if no existing label fits); `assistantReadsAppDataHelp` reworded.
  - E6-2: `iris.moduleCardTitle` "Change module {name}"; `iris.presetCardTitle` "Change preset {name}"; `iris.moduleOpenToApply` "Open a character that uses this module to apply the suggestion"; `iris.modulePrivateToApply` "A private character is open. Open another character that uses this module to apply the suggestion"; `iris.moduleLoadToApply` "Load module"; `iris.presetPromptTemplate` "Prompt template" (if absent); help text reworded again.
  - `MODULE_TOGGLE_REFUSED` is model-facing English, like the existing tool refusals, not a locale key.
- **Not adopted (non-blocking, r2):** a store2 save row for personas (low risk; P-T2 covers the mirror).
- **Artifacts:** this file only. The repository is untouched; only read-only Read and Grep were used at df95629ab.
