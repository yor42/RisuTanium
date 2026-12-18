# PLAN: #2274 Assistants & presets manager for Utility and Hybrid (designer, revision 5)

Date: 2026-12-18.

**Base.** Worktree `.claude/worktrees/mgr` at `origin/main` b832fc921. Every line is cited at b832fc921. `git status` shows only `Agents/mc/mgr.md` and `Agents/stages/2274/` untracked, so all `src` reads are as committed.

**Inputs.**
- `Agents/stages/2274/SIZING.md`
- `Agents/mc/mgr.md`: MC-13370..13379 and MGR-R1..R12
- `Agents/stages/2268/PLAN.md` section 1 (F6)
- grill `%TEMP%\risu-b715\mgr\grill.md`
- Gate 1 rounds 1-3 (`gate1-r1.md`, `gate1-r2.md`, `gate1-r3.md`) and the senior-advisor's advice `advisor.md`, all in that folder
- the repo copy of revision 3 (`Agents/stages/2274/PLAN.md`), which is the base of this revision

## Revision log

- **Revision 0.** First plan.
- **Revision 1 (grilling).** Applied MGR-R1..R5, MC-13371/13373 and the routine G-items.
- **Revision 2 (Gate 1 round 1).**
  - Escape goes through `hotkey.ts`.
  - Fail-closed per-slot resolver.
  - Fixtures built through `addConnection`.
  - Undo and "used by" cover task-preset pins.
  - Mid-conversation preset switching kept.
  - Override tests added.
  - Applied MGR-R6..R8.
- **Revision 3 (Gate 1 round 2, mechanism reconsidered).**
  - MGR-R10: resolve once at entry, a format allowlist, a final argument key and a belt throw.
  - `prepareSend` refuses damaged presets.
  - `usageLocalOnly`.
  - Required `taskPresetIds`.
  - MGR-R9 (Quick Chat) and MGR-R11 (startup resume).
  - T2.7b re-check test.

### Revision log (Gate 1 round 3 and escalation)

Round 3 rejected on one SUBSTANTIVE finding: F1, Compact now drops the pin. F2-F5 were EDITORIAL. That made three consecutive substantive rejects, so the senior-advisor was consulted (`advisor.md`). The advisor kept MGR-R10 and asked for the F1 delta as a caller-side structural guard. The maintainer then ruled MGR-R12. This revision applies exactly that delta and nothing wider.

- **F1 ADDRESSED, structurally (advisor S1-S3).** M2.7 is rewritten as "Preset resolver and request wrapper".
  - **One resolver.** A module-private `resolvePresetCopy` is the only place a `PresetCopy` is built. `prepareSend`, `compactUtilityNow` and the `getUtilityCompaction` view all use it.
  - **Required pin.** `connectionPin` is required and nullable on `PresetCopy`.
  - **One wrapper.** A module-private `requestWithPreset` takes the `PresetCopy`. It is the only caller of `requestChatDataMain` in Utility (replacing `:904` and `:1801`), so the model and the pin travel together (MC-7202).
  - **Tests.**
    - T2.12b is the Compact now reproducer, with a proxy row and an `xcustom` row.
    - T2.12c is a per-entry table over `sendUtility`, `continueUtility` and `compactUtilityNow`.
    - T4.17 adds the same rows for a bound Utility conversation in M4.
  - **The advisor's check** (no `PresetCopy` literal and no `requestChatDataMain` reference outside the resolver and the wrapper) is a Gate 2 review check, with diagnostic scan T2.27. It is not the guard: the required parameter and the behavioural tests are the evidence (advisor DO NOT 3).
- **Compact now refusal surface ADDRESSED (advisor S4).** The button path ignores an engine `'refused'` (`UtilityScreen.svelte:163-172`). So the **view gate** carries MGR-R1's named refusal and its button:
  - `getUtilityCompaction` reports `'pin'` or `'preset-damaged'` with the refusal text and the preset id.
  - The screen shows that text and a "Fix in manager" button beside Compact now. The `/compact` toast uses the same text.
  - `compactUtilityNow` refuses on the same resolver result, so the engine stays binding.
  - T2.18 now targets the view.
- **Summaries follow the preset's overrides (advisor NEXT 2; the coordinator chose "follow").** The wrapper carries `parameterOverrides` and `thinkingOverrides` for the summary too. T2.12d.
- **MGR-R12 applied (the advisor's C2).** A preset pinned to a reverse proxy gains two optional fields, `proxyRequestModel` and `proxyFormat`. They are used only with a `reverse_proxy` pin, and empty or absent means global.
  - The format must be in the MGR-R10 allowlist; otherwise the send refuses as `mismatch`, named, with the button (MGR-R1 style).
  - `pinnedEntry` rule 3 reads the effective format. The entry sets `modelInfo.internalID` and `format` from the preset.
  - The OpenAI builder's `requestModel` (`openAI/requests.ts:227-231`) and the usage ledger label follow the effective model.
  - Tests T2.24-T2.26c and T2.28.
  - The known limitation "proxy request model and format stay global" is removed.
- **`''` written down (advisor MISSED INSIGHT 4).** For a task-preset pin, `''` means "the pinned connection was removed: refuse". This differs from `deleteConnection`'s "reads as none" (`connectionEditor.ts:192-194`), so it is declared once in the format (M2.1) and in that contract comment.
- **F2 ADDRESSED.** The fixtures of T2.7b, T2.12 and T2.20 mock `getModelContextLimit` to a window. M2.6 says that the `estimatePrompt` change is defensive.
- **F3 ADDRESSED.** The OpenAI-builder mutant is marked EQUIVALENT, with the reason. The `requests.ts` `sendPinnedOr` edit is kept as defensive.
- **F4 ADDRESSED (known limitation).** A pinned GoogleCloud connection with an empty URL goes to Google's default host with the pinned key. Invariant 7 and A25 are reworded.
- **F5 ADDRESSED.**
  - The local-count decision keys on the send copy's `connectionPin`, not the live state.
  - `keyField` stays undefined under a pin.
  - The line drift is fixed (`duplicateAssistant` `:116`, `setAssistantMemory` `:141`).
- **Lane A addendum (advisory).** `pinnedEntry` stays pure and exported, and its result (connection, URL, effective request model and format) is exactly what the entry applies, so #2193's `requestTargetIdentity` can key on it later (M2.3; Risks).
- **Gate 1 round 4 scope (routing note for the orchestrator).** Use a fresh opus-reviewer, seeded with round 3's "Security boundary: paths traced" table as accepted evidence. Scope:
  - M2.5, M2.7, the changed test and mutant rows, the invariant 7/8 wording and F2-F5 (the advisor's delta)
  - MGR-R12, which edits M2.1 (stored keys), M2.3 rule 3 and the entry, and adds the builder request-model site. Per the advisor, that part takes the wider M2.3 check.

### Revision log (Gate 1 round 4)

Round 4 returned [EDITORIAL] (`gate1-r4.md`): round-3 F1 closed structurally, no SUBSTANTIVE finding. This revision applies E1-E5 as their Fix lines say, and nothing else.

- **E1 (T2.12c Continue row).** The Continue row now seeds a capped final assistant turn (`capped: 'rounds'`) with its user turn before it, because `continueUtility` refuses anything else as `stale` (`utilityConversation.svelte.ts:1919-1921`). Every T2.12c row now also asserts at least one fetch, so no row can pass with zero requests.
- **E2 (disallowed `proxyFormat`; the `:1522` re-check).** Option taken: judge a proxy pin's `proxyFormat` in the pin step before `utilityRefusal`.
  - The resolver order (M2.5) gains step 3, "pin format": a `reverse_proxy` preset with a non-empty string `connectionId` and an integer `proxyFormat` outside `PINNABLE_FORMATS` gives `'pin-mismatch'`, named, with the button. `utilityRefusal` moves to step 4.
  - So M2.1's and R-b3's "named refusal with its button" now hold for every disallowed integer format, including formats outside `UTILITY_FORMATS` (`:472-477`).
  - `utilityRefusal` gains a pin argument and reads the format through `effectivePinFormat`. `runSend`'s re-check at `:1522` is named as a third caller; it passes the copy's `connectionPin`, so it agrees with the resolver.
- **E3 (global Ooba mode and URL autofill).** A Known-limitations line is added. The M2.3 site table gains class (d), "global body shape": `openAI/requests.ts:183, 523-531` (`reverseProxyOobaMode`/`reverseProxyOobaArgs`), `openAI/requests.ts:562-577` and `anthropic.ts:95-110` (`autofillRequestUrl`). The coder does not stop the stage on these reads.
- **E4 (view details).**
  - The resolver's refusals that come after the lookup carry `found`, and `windowKnown` is computed from the lookup (`found`), not from a successful copy. So a damaged preset whose model has a known window does not show `utility-compact-no-auto`.
  - A12 now says that Compact now shows the named refusal "when Compact now could otherwise run" (that is, when `running`, `read-only` and `too-few` do not apply).
- **E5 (T2.12d).** The fixture sets global `thinking_tokens` above zero, so the base body carries a `thinking` block and the mutant "`requestWithPreset` omits the thinking overrides" is killed.

## Summary

- **The manager.** An App-level cover surface on the Studio pattern, gated by `utilityVisible` (MC-3370). It has a Presets tab and an Assistants tab, each with a list and an editor, and shows one pane at a time below 720 px.
- **Stages.** M1 surface and presets (New Chat only picks). MT `manager` theme area. M2 preset connection pin and samplers. M3 assistants view (F6) and the shared Hybrid persona rule. M4 one assistant record for both modes, plus the assistant persona.
- **The pin (MGR-R7, R10, R12).** Only `reverse_proxy` and `xcustom:::` models, in the OpenAI-compatible, Anthropic or Google format, can pin. The pin is resolved once at request entry. Builders never fall back to a global slot. Every unresolved, replaced, malformed or disallowed-format pin refuses before any request. A proxy pin may carry its own request model and format.
- **Caller-side guard (round 3 F1).** One resolver builds every `PresetCopy` with a required, nullable pin. One wrapper is the only Utility request call, so no Utility request can leave without the preset's pin, model and overrides.
- **Samplers.** A per-parameter override map in `applyParameters`, plus thinking overrides, used by both sends and summaries.
- **Storage.** No codec or dirty-tracking change.

## Requirements and scope

**Workflow** (MC-13370..13379, MGR-R1..R12):

1. **Open the manager** from Home Utility or Home Hybrid ("Manage"), the Home drawer, or New Chat's "Manage". "New Chat" means the Utility screen's start controls plus Home's New button and chips (G-12).
2. **Presets tab.**
   - Create, edit, duplicate and delete. Delete names the assistants that use the preset (MC-13379).
   - A preset on a reverse proxy or custom model in an allowed format may pin one connection of that kind (MGR-R7, R10). A proxy pin may also set its own request model and format (MGR-R12).
   - Otherwise it shows "Global setting", or "Global setting only" for Vertex and Vertex-format custom models (MGR-R2, R10).
3. **Assistants tab (M3).**
   - Create (with an inline preset when none exists), rename and re-point.
   - Duplicate copies setup only, and the dialog says so (MGR-R3).
   - Set or clear the default. The startup-resume switch is in the manager and in Settings (MGR-R5).
   - Delete goes through the lifecycle.
   - An assistant whose preset is gone shows "choose a preset" (MC-13379; E6).
4. **Start chat.** One button per visible mode. Hybrid is disabled with a reason when neither the assistant nor its preset has a persona (MGR-R4). The same rule governs:
   - every Hybrid start from an assistant (MGR-R6)
   - Quick Chat's default binding, which opens unbound instead (MGR-R9)
   - the startup resume, which behaves as if the switch were off (MGR-R11)
5. **New Chat only picks** (MC-13373): presets and assistants, plus a workspace (MC-13378). Nothing is removed. Presets work without assistants in both modes (MC-13371).

**Boundaries.**
- No workspace data change, no memory or grant code change.
- No first-message field, no migration.
- RP presets untouched.
- Settings changes are limited to the Connections page ("used by", delete warning, Undo) and the existing startup-resume switch, which gains a reason line.

**Known limitations.**
- **Global samplers.**
  - An absent preset value uses the global value.
  - Global additional parameters are applied after the preset's values and win. This includes `header::` entries, which are sent as request headers to the pinned endpoint too (`anthropic.ts:439-442`; E4).
  - A preset cannot force "omit".
  - `globalSettingsNote` (`en.ts:6320`) is rewritten to say so.
- **Unpinned presets count tokens as today**, with the global RP model's tokenizer (`utilityConversation.svelte.ts:864-876`, and the settle estimate at `usageCapture.ts:90-105`). For a Google global model with `googleClaudeTokenizing` on, both post text to the global Google account (`tokenizer.ts:186-187, 221-263`; E5). Pinned presets count locally (MGR-R8).
- **OpenRouter free-model list** uses the global key (`requests.ts:236-240`). OpenRouter is not pinnable.
- **Vertex** uses the global token (`google.ts:433-469`; MGR-R2).
- **A pinned GoogleCloud-format connection with no URL** (`connectionEditor.ts:109-111` allows a key without a URL) goes to Google's default host (`google.ts:486, 510-515`) with the pinned key. It is the account the user pinned, so MGR-R1 holds. This is today's behaviour for an unpinned custom model whose connection has no URL (round 3 F4).
- **Global Ooba mode and URL autofill shape a pinned proxy's request** (round 4 E3). For `reverse_proxy` in the OpenAI-compatible format, the builder still reads the global `reverseProxyOobaMode` (system-role mapping, `openAI/requests.ts:183`) and merges the global `reverseProxyOobaArgs` into the body (`:523-531`). The global `autofillRequestUrl` appends a path to the pinned URL (`openAI/requests.ts:562-577`; `anthropic.ts:95-110`). If the global proxy is in Ooba mode, a preset pinned to a second, ordinary proxy therefore sends Ooba keys. The request still goes only to the pinned host with the pinned key, so MGR-R1 and invariant 7 hold. MGR-R12 covers only the request model and the format.
- **Quick Chat compact** shows the pin refusal as text only (`QuickChatCompact.svelte:92-98`).
- **Undo restores a connection with no key** (`connectionEditor.ts:258, 278`; `connectionUndo.ts:9-11`). A pinned send works again only after the key is entered (E1).
- **`utilityVisible`** hides the manager on Node, read-only and plain web pages (`utilityGate.ts`).
- **Before MT** the manager has no pack sheet.

Removed in revision 4: "Proxy request model and format stay global" (MGR-R12).

## Approach and stages

### M1: surface, presets, New Chat picks only

Unchanged from revision 2, where round 2 closed F1 and E6/E7. In brief:

1. **Open state.** `src/ts/manager/managerOpen.ts`: `managerOpen` and `openManager({ tab, mode, newPreset?, focusPresetId?, focusAssistantId? })`. It returns false where `utilityVisible` is false. A loss of visibility closes the manager silently (G-8).
2. **App mount.**
   - An own `{#if $managerOpen && utilityVisible(...)}` block.
   - It uses `display: none` and `inert` while Settings or Studio is open, so it is never unmounted under them (pattern `App.svelte:349-354`).
   - It is loaded through `lazySurface`.
   - `covered` and `screenState` include it.
   - A Back bridge follows the Studio pattern (`App.svelte:152-159`).
3. **Cover readers:**
   - `surfaceGate.svelte.ts:60-64`
   - `hotkey.ts:164`
   - `HomeDrawer.svelte:51-56`
   - `HomeTasks.svelte:87`
   - `chatSurface.svelte.ts:98-171`
   - `hybridEntry.ts:89-100`

   The coder re-greps `studioOpen` and `settingsOpen` and classifies each hit in the stage handoff.
4. **Escape.** A manager branch in the `hotkey.ts` Escape block (`:358-382`).
   - It runs when the manager is open, Settings and Studio are closed, the compact layer is not shown, the event is not `defaultPrevented`, and no alert closed on this key.
   - It calls `dispatchBack()` (`backHandlers.ts:71`).
   - Inner layers win: PatternDialog's window capture (`PatternDialog.svelte:87-99`) and B1c.
5. **Screen.** `ManagerScreen.svelte`.
   - `managerLayoutOf` gives split at 720 px or more.
   - Stack views use `registerBackHandler`.
   - One dialog host, a root child outside the scroll column and the view `{#key}`, which lives as long as `managerOpen`.
   - Theme tokens. Parts named `manager-*`.
6. **Presets.**
   - `ManagerPresetList`/`ManagerPresetEditor` take over `TaskPresetEditor.svelte:22-31, 70-171`.
   - Duplicate copies every key except `id`, with `copyName`.
   - Delete confirms with `presetUsers` (`presetUsage.ts`) and splices.
   - No saved-chat count (G-13).
   - `TaskPresetEditor.svelte` and its 3 tests are removed (MC-13373).
7. **New Chat picks only.**
   - `UtilityScreen.svelte` drops the editor, `editing`/`newPresetTaps` and "Edit presets". "Create persona preset" now opens the manager. The screen gains "Manage".
   - `hybridEntry.ts` drops the `'newPreset'` landing.
   - Home gets "Manage", and the drawer gets an item.
8. **Start chat** (MGR-R4; E6). `managerStartState(mode, target)` in `src/ts/manager/managerStart.ts` returns `{ enabled, reason? }`. The manager closes only when `startHomeConversation` resolves true (`hybridEntry.ts:135-176`).
9. **Locales** go under `language.utility.manager`, all 7 non-English locales included (MC-058).

### MT: `manager` theme area (MC-13379)

As in revision 2. Template `b7da19ef9`:
- `ScopedArea`, `isManagerPart`, `MANAGER_PARTS` (`areaParts.ts:11`)
- `GatedArea`/`PRECEDENCE`/`declared` (`surfaceGate.svelte.ts:15-24`), with `screenMasked('manager') = !managerOpen || settingsOpen || studioOpen`
- `appThemeNames.ts:173`, `apply.ts:221`, intake, scope, `shapeMode`, judge worker
- `declareSurface('manager')`
- `themePackSkippedAreas` (`en.ts:5025`)

MC-3638: no row covers every pack, and no new protected part.

### M2: preset connection pin and samplers (MC-13375, MGR-R1, R2, R7, R8, R10, R12)

1. **Format** (`taskPreset.ts:10-26`). All keys are optional. Values are stored on the provider scale and sent as given, with no ÷100 (E3).

   | key | type, range (validation) | sent as |
   |---|---|---|
   | `connectionId` | string. Meaningful only for `reverse_proxy`/`xcustom:::`. **Absent:** global. **`''`:** the pinned connection was removed, so the send refuses (MGR-R1). **Other string:** pinned. | (entry gate) |
   | `connectionLabel` | string; the connection's name, written with `connectionId` | (refusal text) |
   | `proxyRequestModel` (MGR-R12) | string. Used only for a `reverse_proxy` model with a non-empty string `connectionId`. Absent or `''`: global `customProxyRequestModel`. | `modelInfo.internalID` at entry; the body `model` |
   | `proxyFormat` (MGR-R12) | an integer `LLMFormat` value. Used only as for `proxyRequestModel`. Absent: global `customAPIFormat`. A value outside `PINNABLE_FORMATS` refuses as `mismatch` (M2.3 rule 3). | `modelInfo.format` at entry |
   | `topP`, `minP`, `topA` | number, 0..1 | `top_p`, `min_p`, `top_a` |
   | `topK` | integer, 0 or more | `top_k` |
   | `repetitionPenalty` | number, 0..2 | `repetition_penalty` |
   | `frequencyPenalty`, `presencePenalty` | number, -2..2. This is the provider scale: the global fields are ×100 in storage (`shared.ts:367-373`), but the preset's are not. | `frequency_penalty`, `presence_penalty` |
   | `reasoningEffort` | integer, -1..4 (the global code) | `getEffort(code)` string (`shared.ts:168-192`) |
   | `verbosity` | integer, 0..2 | `getVerbosity(code)` string (`:194-196`) |
   | `thinkingTokens` | integer, 0 or more | `thinking_tokens` |
   | `thinkingType` | `'off' \| 'budget' \| 'adaptive'` | Claude thinking (`anthropic.ts:403`) |
   | `adaptiveThinkingEffort` | string from the global field's set | `anthropic.ts:417` |
   | `deepseekThinking` | `'enabled' \| 'disabled'` | `openAI/requests.ts:496-508` |

   - **The meaning of `''` (MC-350).** It is written once, in the `TaskPreset` doc comment. The `deleteConnection` contract comment (`connectionEditor.ts:192-194`, "reads as none everywhere") gains the task-preset exception: a blanked task-preset pin refuses.
   - **"Use global setting"** deletes `connectionId`, `connectionLabel`, `proxyRequestModel` and `proxyFormat`. Without a pin, the last two have no meaning.
   - **The delete cascade and the `.bin` import** set `connectionId: ''`, keep the label and keep the proxy fields, so a re-pick restores the setup.
   - **`validateTaskPreset`** (`taskPreset.ts:45-65`) flags any present key outside its type or range. This includes a non-string `connectionId`/`connectionLabel`/`proxyRequestModel`, and a `proxyFormat` that is not an integer. Allowlist membership is not a validation problem: the resolver's pin-format step (M2.5 step 3, before `utilityRefusal`) refuses a disallowed integer format as `pin-mismatch` with the named refusal and its button, and entry rule 3 is the belt. Unknown keys are never flagged or rewritten.
2. **Sampler seam.**
   - `requestDataArgument` (`request.ts:76-79`) gains `parameterOverrides?: Partial<Record<LLMParameter, number>>` and `thinkingOverrides?`.
   - `applyParameters` applies each override after the block or global loop, alongside `applyTemperatureOverride` (`shared.ts:156-161, 317, 387`), and only for a listed parameter. Effort and verbosity go through `getEffort`/`getVerbosity`, and the `rename` map applies (Google: `google.ts:330-356`).
   - Callers: `anthropic.ts:389-400`, `google.ts:343-356`, `openAI/requests.ts:475-484`.
   - Thinking overrides replace the reads at `anthropic.ts:403, 417` and `openAI/requests.ts:497-499`.
3. **The pin: resolve once at request entry** (MGR-R10; MGR-R12 edits rule 3 and the resolved step).
   - **`connectionPin` on the request argument.** `requestDataArgument` gains `connectionPin?: { presetId: string, id: unknown, proxyRequestModel?: unknown, proxyFormat?: unknown }`. It stays optional on the shared argument (advisor DO NOT 2); M2.7 makes it unavoidable for Utility. The raw values are copied whenever the preset has each key (`Object.hasOwn`), whatever their type.
   - **`pinnedEntry`.** A pure, **exported** `pinnedEntry(db, arg)` in `src/ts/process/utility/presetConnection.ts` returns either `{ ok: true, conn, field, url, requestModel, format }` or `{ ok: false, reason: 'malformed' | 'missing' | 'replaced' | 'mismatch' }`. The entry gate applies exactly this resolved target (connection, URL, effective request model and format) and nothing else, so a later caller such as the #2193 scheduled-run hash helper `requestTargetIdentity` can key on the same value the request uses (lane A addendum). Only the caller-side resolver and wrapper (M2.7) are module-private. It checks, in order:
     1. **Malformed or removed.** A non-string `id` gives `malformed`, and so does a present non-string `proxyRequestModel` or non-integer `proxyFormat`. `''` gives `missing` (S2).
     2. **Model kind.** `aiModel` must be `reverse_proxy` (field `proxyKey`, provider `reverse_proxy`) or `xcustom:::*` (field `customModels:<id>`, provider `custom`). Anything else gives `mismatch`.
     3. **Effective format.** It must be in `PINNABLE_FORMATS = {OpenAICompatible, Anthropic, GoogleCloud}`; otherwise `mismatch`. That covers Vertex and Vertex-format custom models (S1(a), MGR-R2, R10) and a disallowed `proxyFormat` (MGR-R12). The effective format comes from `effectivePinFormat(aiModel, pin, db)`:
        - for a proxy, the pin's `proxyFormat` when present, else `db.customAPIFormat`
        - for a custom model, `getModelInfo(aiModel).format`; the proxy fields are ignored
     4. **Live preset.** The live preset `pin.presetId` must still have `connectionId === id`; otherwise `replaced`. This closes id reuse (`connections.ts:166-176`) and re-picks.
     5. **Connection exists.** `connectionById(conns, id, provider)` (`connections.ts:221-231`); `undefined` gives `missing`.
   - **Entry gate** in `requestChatDataByFormat`. It sits right after model resolution (`request.ts:685-693`) and before the `reverse_proxy`/`xcustom` blocks (`:715-727`). When `arg.connectionPin` is set:
     - **Refused:** return `{ type: 'fail', noRetry: true, pinRefusal: reason, result: <text> }`. `requestDataResponse` gains the optional `pinRefusal`; `noRetry` already exists at `request.ts:128`.
     - **Resolved:**
       - For a proxy, set `targ.modelInfo.internalID` to the pin's non-empty `proxyRequestModel`, else `db.customProxyRequestModel`, and set `targ.modelInfo.format` to the effective format (the `:716-717` settings, now per preset).
       - Set `targ.customURL` to the result's `url` (`conn.url ?? ''`).
       - Set `targ.key` to the connection's current line: `pickLine(undefined, field, await connectionKey(conn))`, resolved with `resolveSecret` for a real request, as `leaseRequestKey` does at `secretKey.ts:47-53`. Leave `targ.keyField` **undefined** (round 3 F5): a key the caller supplied has no field and never rotates (`secretKey.ts:101-104`).
       - Set `targ.usageLocalOnly = true` and `targ.usageRequestModel` to the model resolved above (item 6).
       - Skip the two unpinned blocks. Nothing else reads a slot for this argument.
     - The gate runs on every `requestChatDataByFormat` call: every send, every compaction and every attempt.
   - **Builders treat a pinned argument's key as final** (S1(b)). A new helper `sendPinnedOr(arg, fallback)` in `secretKey.ts` returns `sendArgKey(arg)` when `arg.connectionPin` is set, even for `''`, and otherwise runs `fallback()`. Sites:
     - `anthropic.ts:91-93`
     - `google.ts:482-484`; `urlCarriesKey` is always true under a pin, because the allowlist excludes Vertex
     - `openAI/requests.ts:585-589`, kept as **defensive only**. `keyIdentifier` is unreachable under rule 2, and `:587` already treats `''` as final (round 3 F3).
   - **Builder request model (MGR-R12).** `openAI/requests.ts:227-231` sets `requestModel` from `db.customProxyRequestModel` for `reverse_proxy`, and the legacy-name map at `:381-407` reads `requestModel` before `arg.modelInfo.internalID` (`:408`). Under a pin, `requestModel` is `arg.modelInfo.internalID`, so the body `model` is the effective model even when the global name is a legacy alias. Anthropic (`anthropic.ts:390`) and Google (`google.ts:492`) already read `arg.modelInfo.internalID`.
   - **Belt and braces.** `leaseRequestKey` (`secretKey.ts:47-53`) throws `ConnectionPinError` for every field when its argument is pinned. After the gate, no builder should lease under a pin. `requestChatDataByFormat` maps a throw to the same `noRetry` fail.
   - **Site table (coder deliverable, checked at Gate 2).** The coder enumerates every key, URL, network, **request-model and format** read reachable from the three allowed builders, and classifies each:
     - (a) final under the pin
     - (b) unreachable under the gate's model-kind and format rules (examples: `requests.ts:238` OpenRouter, `:318` Mistral; `google.ts:437-469` and `:484`, Vertex only)
     - (c) read, never sent:
       - `google.ts:436`, the Vertex private key read for every Google call; it is used only in Vertex branches
       - `requests.ts:541-542`, which only decides whether to delete `logit_bias`; Utility sends `bias: {}`
     - (d) global body shape: a global setting that reshapes the body or the path but sends to the pinned host with the pinned key (Known limitations, round 4 E3):
       - `openAI/requests.ts:183` (`reverseProxyOobaMode`, system-role mapping)
       - `openAI/requests.ts:523-531` (`reverseProxyOobaArgs` merged into the body)
       - `openAI/requests.ts:562-577` and `anthropic.ts:95-110` (`autofillRequestUrl` path)

     The table goes into the stage handoff. Any read that fits none of these stops the stage.
   - **Mid-run.** A tool round inside one request keeps the `arg.key`/`customURL` set at entry (`requests.ts:846` reuses `arg`), so it stays on the pinned account. Every later request entry re-resolves (T2.7b).
4. **Connection lifecycle** (F4, S4).
   - `RemovedConnection['refs']` gains a required `taskPresetIds: string[]`.
   - `deleteConnection` (`connectionEditor.ts:196-236`) blanks the pins and records the ids.
   - `restoreConnection` (`:245-280`) restores a pin only where it reads `''`.
   - `connectionUndoAction` (`connectionUndo.ts:12-35`) copies `taskPresetIds` in its rebuilt `refs` (`:22`).
   - `connectionUsers` adds `taskPresets` to the `presets` and `models` kinds, and `isOrphan` counts them.
   - `usedByText` (`ConnectionCard.svelte:54-68`) adds `connectionsUsedByTaskPresets(n)`. The delete warning (`ConnectionsShellPage.svelte:128-138`) names the task presets.
   - `importableTaskPresets` (`taskPreset.ts:72-78`, `.bin`-only) sets a string `connectionId` to `''`.
5. **Engine and view refusals** (revised; advisor S1, S4).
   - **One resolver result.** Every check below lives in the resolver (M2.7). `prepareSend`, `compactUtilityNow` and `getUtilityCompaction` each map its result to their own result type and keep their own surrounding order. The resolver's order is:
     1. lookup (`'gone'`)
     2. `validateTaskPreset(found)` (`'damaged'`)
     3. pin format (round 4 E2): a `reverse_proxy` preset with a non-empty string `connectionId` and an integer `proxyFormat` outside `PINNABLE_FORMATS` gives `'pin-mismatch'`, named, with the button. This runs before `utilityRefusal`, so a format outside `UTILITY_FORMATS` (`utilityConversation.svelte.ts:472-477`) also gets the named refusal rather than the generic `refusalFormat`.
     4. `utilityRefusal` (`'model-refused'`). It gains a pin argument and reads a reverse proxy's format through `effectivePinFormat` (`:499`), so every caller agrees. Its callers are the resolver (replacing `:1196`, `:2001` and `:2032`) and **`runSend`'s re-check at `:1522`**, which passes the copy's `connectionPin`.
     5. `presetConnectionState` (`'pin-missing'`, `'pin-mismatch'`)

     Every refusal after step 1 carries the looked-up `found` (round 4 E4).
   - **`presetConnectionState(preset, db)`** shares `pinnedEntry`'s rules 1-3 and 5. It gives `'global'`, `'pinned'`, `'malformed'`, `'missing'` or `'mismatch'`. Rule 1 maps a non-string id or a mistyped proxy field to `'malformed'`, a refusing state (round 3 F1 item 2). Step 2 already refuses those, so `'malformed'` here is a second line.
   - **Send** (`prepareSend`).
     - It calls the resolver after the bound preset replaces the selection (`:1162-1164`), at the point where `found` is looked up today (`:1181`).
     - `'gone'` keeps `preset-gone`. `'damaged'` gives `preset-damaged`, using the damaged-preset wording. `'model-refused'` keeps `model-refused`. The pin states give `pin-missing`/`pin-mismatch`, naming the preset and `connectionLabel` (or the connection's name), with a button to `openManager({ tab: 'presets', focusPresetId })`.
     - This covers `sendUtility`, `continueUtility` (through `runSend`), Quick Chat compact (`QuickChatCompact.svelte:91`) and bound sends.
   - **Compact now view** (`getUtilityCompaction`, `:1978-2013`).
     - `CompactNowReason` (`:1943`) gains `'preset-damaged'` and `'pin'`. `UtilityCompactionView` gains `refusal: { text: string, presetId: string } | null`.
     - The resolver replaces the lookup at `:1981` and the `utilityRefusal` test at `:2001`. `'gone'` stays `'no-preset'`. `'damaged'` and the pin states take the place of `'refused'` in today's order (after `'too-few'`), with the named text. `'model-refused'` stays `'refused'`.
     - `windowKnown` is computed from the lookup: the `found` of a successful result, or of any refusal after step 1 (round 4 E4). So a damaged or pin-refused preset whose model has a known window does not show `utility-compact-no-auto` (`UtilityScreen.svelte:552-554`).
     - The resolver is synchronous and writes nothing, so it is safe inside the screen's `$derived` (`UtilityScreen.svelte:160`).
   - **Compact now surface** (MGR-R1, with its button). The button path ignores an engine `'refused'` (`UtilityScreen.svelte:163-172`), so the view carries the refusal:
     - Beside the existing `utility-compact-reason` span (`:547-549`), the screen shows `compaction.refusal.text` and a "Fix in manager" button (`utility-compact-manage`) calling `openManager({ tab: 'presets', focusPresetId: refusal.presetId })`.
     - `compactRefusal()` (`:242-247`), used by `/compact` (`:262-264`), returns the same text.
   - **Compact now engine** (`compactUtilityNow`, `:2020-2077`). The resolver replaces `:2031-2032` and the literal at `:2049`. Any refusal returns `'refused'` before any run starts. A pin or damaged state that appears between the view and the tap is therefore still refused, and the entry gate stays the binding enforcement.
   - **Shared-cause correction.** The damaged refusal is the rule the screen already applies to sends (`UtilityScreen.svelte:143, 153`), now applied to every caller, Compact now included (MC-091; R-h). Invariant 8 holds by construction: no caller can reach the wrapper without a resolver result.
6. **Token count** (MGR-R8, S3; F2, F5).
   - `estimatePrompt` (`:864-876`) gains a `localOnly` argument. `runSend` passes `preset.connectionPin !== null`, keyed on the **send's copy**, not the live state. So the recount after a compaction (`:1782`) stays local even when the connection was deleted meanwhile (round 3 F5). A local count is `encodeWithTokenizer(text, 'tik')` (`tokenizer.ts:49-52`), and the result goes to the argument as `usageInputEstimate`.
   - This change is **defensive**: pinnable models (`LLMProvider.AsIs`) have no known context window today, so `estimatePrompt` is not reached for them in production (round 3 F2). The tests mock `getModelContextLimit`.
   - `UsageCaptureArg` (`src/ts/usage/usageCapture.ts:24-34`) gains `usageLocalOnly`, carried by `snapshotAttempt` (`:108-118`). With it, `estimateTokens` (`:90-105`) counts its input fallback and its output with `encodeWithTokenizer(…, 'tik')` and never calls `ChatTokenizer`/`tokenize`. The entry gate sets the flag, so compaction is covered too.
   - **Ledger label (MGR-R12).** `usageModelKey` (`usageCapture.ts:69-81`) gains an optional request-model argument. `request.ts:729` and `snapshotAttempt` (`:112`) pass `arg.usageRequestModel`, so a pinned proxy entry is labelled `reverse_proxy>` followed by its own model.
   - The `'tik'` engine imports bundled JSON (`tokenizerEngines.ts:40-66`) and makes no remote fetch. Round 3 settled this by reading.
7. **Preset resolver and request wrapper** (rewritten; advisor S1-S3; MC-7202).
   - **`PresetCopy`** (`:1068-1077`, module-private) gains:
     - `connectionPin: { presetId: string, id: unknown, proxyRequestModel?: unknown, proxyFormat?: unknown } | null`, **required**. `null` means the preset has no `connectionId` key; any present key, even `''` or a non-string, gives a non-null pin.
     - `parameterOverrides: Partial<Record<LLMParameter, number>>`, required (it may be empty)
     - `thinkingOverrides: …`, required (it may be empty)
   - **`resolvePresetCopy(db, presetId, persona)`**, module-private, is the **only** place a `PresetCopy` object literal exists.
     - `persona` is `{ kind: 'none' }` for summaries and the view, or `{ kind: 'mode', mode }` for a send. M4 adds `assistantPersona?: string` to the send case.
     - It returns `{ ok: true, found, copy }` or `{ ok: false, reason, text, presetId, found? }`, with the order in M2.5; `found` is present on every refusal after the lookup (round 4 E4).
     - It copies the pin's raw values with `Object.hasOwn`, and builds the overrides only from a preset that passed `validateTaskPreset`.
     - The "summaries are persona-neutral" rule (`:2048`) is kept by `{ kind: 'none' }`. The "a later edit or deletion does not change this send" rule (`:1185`) is kept because the copy is taken once per send.
   - **`requestWithPreset(preset: PresetCopy, rest: PresetRequestRest, signal)`**, module-private.
     - `PresetRequestRest` is `Omit<requestDataArgument, 'staticModel' | 'connectionPin' | 'parameterOverrides' | 'thinkingOverrides'>`, so none of those can be passed beside the copy.
     - It calls `requestChatDataMain({ ...rest, staticModel: preset.model, connectionPin: preset.connectionPin ?? undefined, parameterOverrides: preset.parameterOverrides, thinkingOverrides: preset.thinkingOverrides }, 'model', signal)`.
     - It replaces both Utility calls: `runCompaction` (`:904-917`) and `runSend` (`:1801-1820`).
     - `temperatureOverride` and `maxTokens` stay in `rest`, as today: the main send passes `preset.temperature`/`preset.maxTokens`, and the summary passes `summaryMaxTokens(…)` with no temperature.
   - **Summaries follow the preset** (advisor NEXT 2, "follow"). A Compact now or automatic summary carries the preset's pin, sampler overrides and thinking overrides. A preset with thinking off therefore summarizes with thinking off.
   - **Gate 2 review check** (advisor NEXT 1). In non-test `src`:
     - no `PresetCopy` object literal outside `resolvePresetCopy`
     - no `requestChatDataMain` reference in `src/ts/process/utility`, `src/lib/Utility`, `src/lib/QuickChat` or `src/lib/UI/Home`, other than its import and `requestWithPreset`

     The coder records the enumeration (pattern, scope, raw count, listed sites) in the stage handoff. Diagnostic scan T2.27 repeats it in CI. It is **not** the guard: the guard is the required parameter, the required nullable pin and the per-entry behavioural tests (T2.12b, T2.12c, T4.17).
   - **For later tickets** (advisor DO NOT 5). B1b (#2267) and the scheduled-run host (#2258) send on an assistant's preset only through `resolvePresetCopy` and `requestWithPreset`. The M2 stage handoff and O-4 say so.
8. **Editor.** The Connection row:
   - **Proxy or custom model in a pinnable format:** "Global setting" (no key), a select of that kind, "Missing: «label»", or "Does not serve this model: «name»". The last two have "Choose" and "Use global setting".
   - **`reverse_proxy` model with a pin selected** (MGR-R12) adds two controls:
     - "Request model": a text field, with the global value as placeholder; empty means global
     - "Format": a select with "Global", OpenAI-compatible, Anthropic and Google; "Global" deletes the key

     A stored `proxyFormat` outside the allowlist shows the mismatch line with "Use global".
   - **Vertex model or Vertex-format custom model:** "Global setting only".
   - **Other models:** "Uses your {provider} connection".
   - A present key that the model cannot use shows the mismatch line.

   A model change never rewrites the pin or the proxy fields. Each listed parameter and the thinking controls get a "use global" checkbox, with the ranges in item 1.

### M3: assistants view (F6; MC-13374, MGR-R3..R6, R9, R11)

1. **List and create.**
   - The list shows labels and the default mark, with "N of 100" at 90 or more.
   - Create takes a preset. "New preset" pushes the editor and returns with it selected (G-6).
   - The `limit` message counts unreadable records (G-7).
2. **Detail.**
   - Rename, re-point and default go through the `assistantStore.ts` writers (`:74-172`). B1a's `setAssistantMemory` starts at `:141`. M3 adds nothing to the store.
   - An assistant whose `presetId` does not resolve shows "choose a preset" with the preset picker open (MC-13379; E6). Its Start buttons are disabled with that reason.
   - Start chat uses `managerStartState`.
3. **One persona rule** (MGR-R6, R9, R11). A pure `canStartHybrid(assistantId)` in `src/ts/process/utility/assistants/hybridPersona.ts` is true when the assistant accepts work and its preset exists and has a persona (`hasPersona`, `taskPreset.ts:37-39`). M4 adds "or the assistant has a persona". It is used by:
   - `homeStartTargetExists` (`workspacePick.ts:37-43`): a Hybrid assistant target also needs `canStartHybrid`. The comment at `:38` is replaced.
   - `managerStartState`: the disabled reason `startHybridNeedsPersona`.
   - **Quick Chat (MGR-R9, S5):** `enterQuickChatConversation` (`hybridEntry.ts:61-66`) binds the default only when `canStartHybrid(defaultId)`.
   - **Startup resume (MGR-R11, S6):**
     - `StartupResumeDeps` (`startupResume.ts:40-53`) gains `canStartHybrid(id)`, wired in `productionStartupResumeDeps` (`:58-76`).
     - The guard at `:120` adds `|| !deps.canStartHybrid(assistant.id)`, so both the open and the fresh plan become `null`.
     - The launch is not claimed, and the last-character restore runs (`launchTarget.ts:231-238`).
   - Both startup-resume switches show the reason line when the default cannot start.
4. **Duplicate** (MGR-R3). A dialog names what is copied and states that memory notes and folder access are not. It calls `duplicateAssistant(id, copyName(label))`, which starts at `assistantStore.ts:116`.
5. **Delete** goes only through `deleteAssistant` (`assistantLifecycle.ts:99-163`).
   - The dialog shows `assistantDeleteConfirmText(info)` verbatim.
   - `deletingIds` disables controls.
   - Results get their own texts.
   - No `removeAssistantRecord`.
   - Bound chats open read-only with the reason named (G-2).
6. **Refusal texts.** One key per `AssistantRefusal`.
7. **F6 slots.** The detail "Memory" section, the `notes` view, the list anchor and the root dialog host. Labels are strings. Back order: B1c layers, notes, detail, list, surface.
8. **Startup-resume switch** (MGR-R5). A manager copy of the same preference. The Settings copy stays.

### M4: one record for both modes, persona (MC-13372, MC-13376)

1. **Persona.**
   - `UtilityAssistantRecord.persona?: string` and `AssistantView.persona`.
   - `setAssistantPersona` (empty deletes the key).
   - `duplicateAssistant` copies `persona` (`assistantStore.ts:128-135`).
   - In Hybrid only, the send uses the assistant persona if it is non-blank, else `personaOf(found)`. This comes through the resolver's `assistantPersona` argument; the resolver's line replaces `:1193`.
   - `canStartHybrid` adds the assistant persona.
2. **Gate lift.** These sites become mode-neutral:
   - `setUtilityAssistant` (`:407`)
   - `setUtilityMode` (`:466-467`; the locked refusal stays at `:461`)
   - `askingRunLines` (`:647`)
   - `openAsConversation` (`:1130`), `prepareSend` (`:1148`), `compactionPresetId` (`:1969`), the open path (`:2212`)
   - the `homeStartTargetExists` mode check (`workspacePick.ts:39`)
   - `startUtilityConversation` (`hybridEntry.ts:184`, which gains `assistantId`)
   - the Home row note (`homeHybrid.ts:29`)

   `:1148` and `:1969` are upstream of the resolver, so a bound Utility send and Compact now resolve the assistant's preset (T4.17).

   These stay as they are:
   - persona Hybrid-only
   - Quick Chat and startup resume (Hybrid)
   - `memoryEligibility.ts:30` and `suppressesInterceptors` (`:891-893`) (O-4)
3. **New Chat picker** (F5).
   - An "Assistants" optgroup above "Presets".
   - Unbound conversations keep switching presets at any time.
   - Assistant options are enabled only while unlocked (`:403-415`).
   - A bound locked conversation shows its preset options disabled (R-g).
   - Home adds assistant chips in both modes. A chip that cannot start Hybrid is disabled with the reason.
4. **Copy.**
   - `personaHybridOnly` at the mode control and on the persona field.
   - `readOnlyAssistantGone` (`en.ts:6242`) and `hybridNoPresets` (`:6131`) reworded.

## Expected files

| Stage | New | Changed | Removed | Size |
|---|---|---|---|---|
| M1 | `managerOpen.ts`, `managerLayout.ts`, `managerStart.ts`, `ManagerScreen.svelte`, `ManagerPresetList.svelte`, `ManagerPresetEditor.svelte`, `presetUsage.ts`, tests | `App.svelte`, `hotkey.ts`, `surfaceGate.svelte.ts`, `chatSurface.svelte.ts`, `HomeDrawer.svelte`, `homeDrawerItems.ts`, `HomeTasks.svelte`, `HomeHybrid.svelte`, `HomeUtility.svelte`, `UtilityScreen.svelte`, `hybridEntry.ts`, 8 locales, about 13 tests | `TaskPresetEditor.svelte` and 3 tests | about 27 files, 1,600-2,000 lines |
| MT | `registries/manager.ts`, tests | as `b7da19ef9`, `ManagerScreen.svelte`, 8 locales | none | about 30 files, 800 lines |
| M2 | `presetConnection.ts`, tests | `taskPreset.ts`, `request.ts`, `secretKey.ts`, `shared.ts`, `anthropic.ts`, `google.ts`, `openAI/requests.ts`, `src/ts/usage/usageCapture.ts`, `connections.ts`, `connectionUsers.ts`, `connectionEditor.ts`, `connectionUndo.ts`, `ConnectionCard.svelte`, `ConnectionsShellPage.svelte`, `utilityConversation.svelte.ts` (resolver, wrapper, view), `UtilityScreen.svelte` (Compact now refusal surface), `ManagerPresetEditor.svelte`, 8 locales | none | about 27 files, 1,350-1,550 lines |
| M3 | `ManagerAssistantList/Detail/Create.svelte`, `ManagerDuplicateDialog.svelte`, `ManagerStartupResume.svelte`, `assistantRefusalText.ts`, `hybridPersona.ts`, tests | `ManagerScreen.svelte`, `managerStart.ts`, `workspacePick.ts`, `hybridEntry.ts`, `startupResume.ts`, `StartupResumeSwitch.svelte`, 8 locales | none | about 21 files, 1,300 lines |
| M4 | tests | `assistantModel.ts`, `assistantStore.ts`, `hybridPersona.ts`, `utilityConversation.svelte.ts`, `workspacePick.ts`, `hybridEntry.ts`, `homeHybrid.ts`, `HomeUtility.svelte`, `HomeHybrid.svelte`, `UtilityScreen.svelte`, `ManagerAssistantDetail.svelte`, `managerStart.ts`, 8 locales | none | about 22 files, 1,100 lines |

## Invariants and compatibility

1. **`.bin`.** The leave-out is unchanged, and the warning names it before export (`backuplocal.ts:354-355, 408-411`). Upstream → fork import always works (MC-223). New effect: kept presets get `connectionId: ''`, with their label and proxy fields kept.
2. **`.rtb`.** A full `.rtb` carries everything together. A settings-only `.rtb` excludes connections, presets and assistants (`settingsFields.ts:191, 206, 218`).
3. **MC-350 forward read.** The new keys are optional, and their absence keeps today's behaviour. The meaning of `''` for `connectionId` is declared in `TaskPreset` (M2.1). Downgrade is a limitation.
4. **Unknown keys kept.** Edits assign in place, writers spread, and the codec writes whole objects. Only these write the pin and its proxy fields: the user's pick or clear, the cascade, Undo and the import.
5. **Dirty tracking.** Effect 6a, nothing narrowed.
6. **Delete only through `deleteAssistant`.** A preset delete does not cascade.
7. **Credential routing.**
   - A pinned argument is resolved once, at entry. It sends only the pinned connection's key (final, even `''`) to the pinned connection's URL, in an allowed format, with the preset's request model or the global one.
   - The one exception is a GoogleCloud-format connection with no URL: it goes to Google's default host with the pinned key (Known limitations, F4).
   - No global slot, Vertex token or global network count is reached under a pin.
   - Every failure refuses with `noRetry` before any request (MGR-R1, R2, R8, R10, R12).
   - A pin never writes a global field.
   - Every Utility request, whether a send, Continue, the automatic summary or Compact now, carries the preset's pin, because the only request call takes the `PresetCopy` (M2.7).
8. **Damaged presets** never send or summarize, through any caller (`sendUtility`, `continueUtility`, Quick Chat compact, bound sends, `compactUtilityNow`). This holds by construction: every caller goes through `resolvePresetCopy`.
9. **Duplicate:** setup only (MGR-R3).
10. **Binding** changes only while unlocked. Utility never sends a persona. Unbound preset switching is unchanged.
11. **One persona rule** for every Hybrid start from an assistant: the manager, Home, the startup resume (no plan) and Quick Chat (unbound) (MGR-R6, R9, R11).
12. **MC-3370 gate.**

## Acceptance scenarios

### M1

- **A1.** Home "Create preset" opens the manager on a new preset.
- **A2.** There is no inline editor. "Manage" round-trips with the draft intact. The select and the chips are unchanged.
- **A3.** At 412 px the layout is stacked, and Back goes editor, list, close. Escape on desktop does the same (body or button focus). Escape in a PatternDialog closes only the dialog.
- **A4.** The preset delete confirm names its assistants. They survive and refuse `preset-gone`.
- **A5.** Hotkeys are inert; the drawer and tasks close.
- **A6.** There is no entry where `utilityVisible` is false. A visibility loss closes the manager silently.
- **A7.** Start chat works. Hybrid is disabled with a reason for a persona-less preset. A declined ask keeps the manager open.
- **A24.** Settings opened and closed over the manager keep the view, the draft and the host.

### MT

- **A8.** `manager.css` paints only while the manager is shown. It is off under Settings, and `home.css` is off under the manager. Safe start turns it off.

### M2

- **A9.** Preset `topP`, `topK`, effort and verbosity are sent in each format's shape: `generation_config` renames for Google, and effort and verbosity as strings. Absent keys send global values. A today-shaped preset sends a byte-equal body.
- **A10.** With two proxy connections, the pinned one receives the request. Two custom connections behave the same.
- **A10b (round 3 F1).** Every request the pinned preset makes goes to the pinned connection: Send, Continue, the automatic summary and **Compact now**. This holds for a selected preset, and (M4) for a bound Utility conversation.
- **A10c (MGR-R12).** A preset pinned to a second proxy sends its own request model in its own format. With both fields empty, it sends the global model and format. An unpinned proxy preset ignores the fields.
- **A11.** `thinkingType: 'off'` sends no thinking while the global setting is `budget`, for the send and for its summaries.
- **A12.**
  - After a delete or a `.bin` import, the send refuses before any request, naming the preset and the label, with a button.
  - Compact now is disabled, and when Compact now could otherwise run (no `running`, `read-only` or `too-few` reason applies), it shows the same named refusal with its button.
  - Undo through the toast restores the pin. After the key is entered again (the card asks), the send works (E1).
- **A12b.** Each of these refuses before any request:
  - a pin on a non-pinnable model
  - a pin in Vertex or another non-allowed format, including a Vertex-format custom model and a disallowed per-preset `proxyFormat`
  - a pin replaced by id reuse
  - a malformed pin, through the screen, Quick Chat compact, a bound send or Compact now

  No pinned argument ever reaches a global slot.
- **A12c.** A keyless pinned connection sends with no key to its own URL, in each allowed format.
- **A12d.** A pinned connection's card says "used by" the task preset.
- **A13.** The new keys survive save and reload, and unknown keys survive an edit.
- **A25.** For a pinned connection with a URL, a pinned send, its compaction and its usage settle make no request to `generativelanguage.googleapis.com`, even when the global model is Gemini with `googleClaudeTokenizing` on.

### M3

- **A14.** The assistant lifecycle works and the confirm text is verbatim.
- **A15.** Refusal texts are distinct, and the limit message names the unreadable count.
- **A16.** One host. Notes Back runs before detail Back.
- **A20.** The duplicate dialog names what is and is not copied.
- **A21.** The inline "New preset" returns with the preset selected.
- **A22.** The two switches share one value and both show the reason.
- **A23.** With a persona-less default and the switch on, the launch makes no resume plan and the last-character restore runs.
- **A27.** Quick Chat with a persona-less default opens unbound; with a persona it binds.
- **A28.** An assistant on a deleted preset shows "choose a preset" and cannot start.

### M4

- **A17.** A Utility bound chat uses the assistant's preset (its pin included, for sends and Compact now), saves the binding, and reopens bound. After a delete it becomes read-only with the reason named.
- **A18.** In Hybrid the assistant persona wins, and a blank one falls back. Utility sends no persona and shows the hint.
- **A19.** The binding survives a mode change while unlocked. A locked conversation cannot change mode.
- **A26.** An unbound locked conversation still switches preset. In a bound locked one, the preset options are disabled.

## Required tests

**Base and labels.**
- The pre-fix base is b832fc921 unless a row says otherwise. M4 rows that depend on M2 name the M3 merge as their base.
- Every reproducer is DESIGNED, NOT DEMONSTRATED.
- "Unit (diagnostic)" means a test of a new module, with no pre-fix claim.

**Fixtures** (MC-329):
- Connections through `addConnection`: two `reverse_proxy`, and two `custom` with custom models through the existing setter.
- Pins and proxy fields through the editor's in-place write. At base that writer does not exist, so the same keys are written in place on the live preset, as the editor will write them.
- Cascades through the real `deleteConnection`, `connectionUndoAction` and `importableTaskPresets`.
- Records through the store writers and `newConversationRecord`.

**Network and window.**
- Network assertions stub both the global `fetch` and `globalFetch`.
- Any row that relies on the automatic compaction or `estimatePrompt` mocks `getModelContextLimit` to a window, as the existing harnesses do (`compaction.svelte.test.ts:31`, `hybridSend.svelte.test.ts:34`).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1.1 | A1 | regression reproducer | Click `utility-home-create-preset`: `utilityOpen` stays false. At base it is true. | `hybridEntry.utilityHome` harness |
| T1.2 | A1 | regression reproducer | The same for Hybrid. At base the landing is `'newPreset'`. | same |
| T1.3 | A2 | regression reproducer | No `task-preset-editor` on any remaining landing. At base the newPreset landing renders it. | `UtilityScreen.landing` |
| T1.4 | A5 | regression reproducer | `screenMasked('home', { …, managerOpen: true })` is true. At base it is false. | none |
| T1.5 | A3 | unit (diagnostic) | `managerLayoutOf` at 719 and 720. | none |
| T1.6 | A3 | unit (diagnostic) | With `initHotkey()`: Escape on the body or a manager button gives one `dispatchBack`. A PatternDialog or capture stand-in keeps the view. An Escape that closes an alert does not go back. | jsdom, real `hotkey.ts` |
| T1.7 | A4 | unit (diagnostic) | `presetUsers` lists only readable assistants on that preset; the confirm names them. | `createAssistant` |
| T1.8 | A4 | compatibility guard (passes before and after) | A preset delete removes only the preset; the bound send refuses `preset-gone`. | store writers |
| T1.9 | A6 | unit (diagnostic) | `openManager` returns false on Node, read-only and plain web pages; no drawer item. | page modes |
| T1.10 | A5 | unit (diagnostic) | `chatAct` gate; `followCovered` hides and releases once. | `chatSurface` tests |
| T1.11 | A7 | unit (diagnostic) | Hybrid button disabled with its reason. A declined ask keeps `managerOpen`. | mounted editor |
| T1.12 | locales | compatibility guard (passes before and after) | `localeParity` | none |
| T1.13 | A6 | unit (diagnostic) | A visibility flip closes the manager with no alert. | page mode store |
| T1.14 | A2 | compatibility guard (passes before and after) | Chips (`homeHybrid.ts:78`) and the select list are unchanged. | today's presets |
| T1.15 | A24 | unit (diagnostic) | Settings opened and closed over the manager: same view, draft and host node. | App surface |
| TT.1 | A8 | regression reproducer | A pack `manager.css` with `declareSurface('manager')` gives `media` `all`. At base the file is skipped. | bundled pack plus `manager.css` |
| TT.2 | parts | compatibility guard (new list) | `MANAGER_PARTS` equals the markup scan. | markup |
| TT.3 | A8 | compatibility guard (passes before and after) | Safe-start and intake tests, extended with the new sheet. | corpus |
| TT.4 | A8 | unit (diagnostic) | With the manager and Settings both open, the manager `media` is not `all`. | as TT.1 |
| T2.1 | A9 | regression reproducer | `parameterOverrides: { top_p: 0.5, top_k: 7 }`. OpenAI-compatible sends `top_p` 0.5 and `top_k` 7. Google sends `generation_config.topP` 0.5 and `generation_config.topK` 7 (E2). Anthropic sends `top_p` 0.5. At base the global values are sent. | `utilityOverrides.test.ts` |
| T2.1b | A9 | regression reproducer | Effort and verbosity codes give the literal strings of `getEffort`/`getVerbosity` on a model listing both. At base the global strings are sent. | same |
| T2.1c | A9 | regression reproducer | A `temperature` override on an unlisted model sends no key; on a listed model it sends 0.3. At base the listed case fails. | same |
| T2.1d | A9 | regression reproducer | `frequencyPenalty: 0.5` sends 0.5, not 0.005 or 50 (E3). At base the global value is sent. | same |
| T2.2 | A9 | regression reproducer | A Utility send copies `topP` into `parameterOverrides`. At base it is not copied (`:1186-1194`). | in-place write |
| T2.3 | A9 | compatibility guard (passes before and after) | A today-shaped preset gives a byte-equal body per format, for the send and the summary. | today's preset |
| T2.4 | A10 | regression reproducer | Two custom connections; model `m1` on conn-1; a preset on `xcustom:::m1` pinned to conn-2. The request goes to c2's URL with `K2`. At base it goes to c1 with `K1`. | `addConnection` |
| T2.5 | A10 | regression reproducer | Two proxies, working conn-1, pin conn-2: the request goes to conn-2's URL with conn-2's key. At base conn-1's. | `addConnection` |
| T2.6 | A12b | regression reproducer | An OpenAI catalog model with `connectionPin`: zero fetches, `pinRefusal: 'mismatch'`. At base it sends with the global key. | `addConnection` |
| T2.7 | A12 | regression reproducer | Send 1 is pinned. Then delete conn-2 and add a new proxy reusing `conn-2`. Send 2 is refused by the resolver (`pin-missing`) with zero fetches. At base send 2 goes to the working proxy. | two sends |
| T2.7b | A12b (S7; F2, F5) | regression reproducer | The auto-compaction is triggered (`:1757-1789`). The compaction fetch mock runs `deleteConnection(conn-2)`, then `addConnection` reusing `conn-2` (URL `c3.invalid`), then answers. **The main request** (`:1801-1820`) makes zero fetches to `c3.invalid` or any other host and refuses `replaced`. **During the whole interleave**, no fetch goes to `generativelanguage.googleapis.com`: the global model is Gemini with `googleClaudeTokenizing` on, and the recount at `:1782` stays local. At base the main request goes to the working proxy. Under the mutant "entry re-check removed" it goes to `c3.invalid`. | real send with compaction; `getModelContextLimit` mocked to a window |
| T2.8 | A11 | regression reproducer | `claudeType: 'off'` against global `budget`: no `thinking`. At base it is present. | Claude model |
| T2.9 | A12 | regression reproducer | `deleteConnection` sets the pin to `''`, keeps the label and the proxy fields, and records `taskPresetIds`. At base the pin stays. | editor pin |
| T2.9b | A12 (S4) | regression reproducer | Delete, then `connectionUndoAction(removed, texts).run()`: the pin is `conn-2` again. A pin re-picked before Undo is kept. At base the preset was never blanked, so the assertion is that Undo's refs carry `taskPresetIds` and the pin is restored after the cascade; it fails because the field is absent at base. | toast action, as `ConnectionsShellPage` builds it |
| T2.10 | A12 | regression reproducer | `importableTaskPresets` sets the pin to `''` and keeps the label. At base the pin is kept. | live list |
| T2.11 | A12d | regression reproducer | Pinned-only proxy: `connectionUsers` lists the preset, `isOrphan` is false, and the text is not `connectionsNotUsed`. At base "Not used anywhere". | `addConnection` |
| T2.12 | MC-7202 (F2) | regression reproducer | The automatic summary's request goes to the pinned conn-2 URL with conn-2's key. At base it goes to conn-1 with `proxyKey`. | send harness; `getModelContextLimit` mocked to a window |
| T2.12b | A10b (round 3 F1) | regression reproducer | **Compact now.** Proxy row: a preset on `reverse_proxy` pinned to conn-2, working proxy conn-1, at least `COMPACT_NOW_MIN_TURNS` uncovered turns. `compactUtilityNow` returns `'stored'`; the summary request goes to conn-2's URL with conn-2's key, and no fetch reaches conn-1. `xcustom` row: model `xcustom:::m1` on conn-1, pinned to conn-2: the request goes to c2 with `K2`. At base both rows go to conn-1 (`request.ts:715-727`). | `addConnection`; real fetch stubs; turns through real sends with stubbed replies |
| T2.12c | A10b (advisor) | regression reproducer | A table over the three exported entries, `sendUtility`, `continueUtility` and `compactUtilityNow`, with one pinned proxy preset. The Continue row seeds a capped final assistant turn (`capped: 'rounds'`) with its user turn before it, because `continueUtility` refuses anything else as `stale` (`:1919-1921`). Each row: at least one fetch, every fetch goes to conn-2's URL with conn-2's key, and zero go to conn-1. At base every row goes to conn-1. | as T2.12b; Continue row: capped final assistant turn |
| T2.12d | A11 (advisor NEXT 2) | regression reproducer | Compact now on an Anthropic-format pinned proxy preset with `thinkingType: 'off'` and `topP: 0.5`, global Claude thinking `budget` with global `thinking_tokens` above zero (so the base body carries `thinking`, `anthropic.ts:423-424`): the summary body has no `thinking` and has `top_p` 0.5. At base the summary carries the global thinking block and the global `top_p`. | as T2.12b, with `customAPIFormat` Anthropic and global `thinking_tokens` > 0 |
| T2.13 | A13 | compatibility guard (passes before and after) | New keys, including the proxy fields, plus an unknown key: dirty, and they survive store2. | `store2SaveKit` |
| T2.14 | A12 | regression reproducer | `connectionId: ''` with label `Work`: the refusal names the preset and `Work`, with zero fetches. At base it sends globally. | real `deleteConnection` |
| T2.15 | A12b | unit (diagnostic) | `pinnedEntry` rows: numeric id → `malformed`; numeric `proxyRequestModel` → `malformed`; `''` → `missing`; OpenAI catalog model → `mismatch`; proxy with `customAPIFormat` Vertex and no `proxyFormat` → `mismatch`; proxy with global Vertex but `proxyFormat` Anthropic → `ok` with format Anthropic; Vertex-format custom → `mismatch`; custom model with a `proxyFormat` → its own format (field ignored); preset no longer pinning → `replaced`; unknown id → `missing`; proxy or custom in each allowed format → `ok` with that connection and `keyField` undefined. | `addConnection` |
| T2.16 | A12b | regression reproducer | A proxy pin on a preset whose model was changed to a custom model refuses `mismatch`, naming the proxy, with zero fetches. At base it sends. | editor writes |
| T2.17 | A12, A12b | unit (diagnostic) | Editor rows for each state, including "Global setting only" for a Vertex-format custom model. The proxy fields appear only for `reverse_proxy` with a pin. "Use global setting" deletes all four pin keys. | editor |
| T2.18 | A12 (advisor S4) | regression reproducer | With `connectionId: ''` and label `Work`, `getUtilityCompaction()` returns `canCompactNow: false`, `compactNowReason: 'pin'` and a refusal whose text names the preset and `Work` and whose `presetId` is the preset. `compactUtilityNow` returns `'refused'` with zero fetches. At base the view says `canCompactNow: true`, and `compactUtilityNow` sends to the working proxy. | real `deleteConnection`; enough turns |
| T2.18b | A12 | unit (diagnostic) | Mounted `UtilityScreen` in the T2.18 state: `utility-compact-reason` shows the text, and `utility-compact-manage` calls `openManager({ tab: 'presets', focusPresetId })`. `/compact` toasts the same text. A pinned send refusal's button does the same. | mounted `UtilityScreen` |
| T2.19 | A12b (S2; F1 item 2) | regression reproducer | Preset `connectionId: 5`. Row 1: `sendUtility` called directly, as `QuickChatCompact.svelte:91` does. Row 2: a bound send whose assistant's preset has `connectionId: 5` while the selection is valid. Rows 1-2 refuse `preset-damaged`, `requestChatDataMain` is never called, and there are zero fetches. Row 3: `compactUtilityNow` returns `'refused'` with zero fetches, and the view reason is `'preset-damaged'`. At base all three send. | raw spread records |
| T2.20 | A25 (S3; F2) | regression reproducer | The global `aiModel` is a GoogleCloud-tokenizer Gemini model with `googleClaudeTokenizing` on. A preset on `reverse_proxy` is pinned. The proxy mock answers with no usage. No fetch to `generativelanguage.googleapis.com` occurs before the proxy request (the `estimatePrompt` path). At base `:countTokens` is posted (`tokenizer.ts:240`). | stubbed `fetch`; `getModelContextLimit` mocked to a window |
| T2.20b | A25 (S3) | regression reproducer | As T2.20. After the reply, the usage settle runs (await the `usageSink` entry). No fetch goes to that host after the proxy request, and the sink's `estimated` is non-null. At base `estimateTokens` posts the prompt and the reply. | same |
| T2.21 | A12b (S1a) | regression reproducer | A custom model in VertexAIGemini format, with the preset pinned to custom conn-2: zero fetches, no `vertexAccessToken` call (spy), `pinRefusal: 'mismatch'`. At base it mints a token and sends. | `addConnection` plus custom model |
| T2.22 | A12c (S1b) | regression reproducer | A keyless custom conn-2 (URL only), pinned, in each of Anthropic, GoogleCloud and OpenAI-compatible. The request goes to c2 with an empty key, and no lease of `claudeAPIKey`, `google.accessToken`, `openAIKey` or `proxyKey` occurs (`leaseRequestKey` spy). At base the model's own conn-1 is used, and for a keyless conn-1 the global slot key is leased. | `addConnection` with a blank key |
| T2.23 | belt (F5) | unit (diagnostic) | `leaseRequestKey` with a pinned argument throws `ConnectionPinError` for every field kind. After a resolved entry, `targ.keyField` is undefined. | none |
| T2.24 | A10c (MGR-R12) | regression reproducer | Global `customProxyRequestModel` `m-a`, `customAPIFormat` OpenAI-compatible, working conn-1. A preset on `reverse_proxy` pinned to conn-2. **(a)** `proxyRequestModel` `m-b`: the conn-2 body has `model: 'm-b'`. **(b)** Also `proxyFormat` Anthropic: the conn-2 request is Anthropic-shaped (`/messages` body, `x-api-key`) with `model: 'm-b'`. **(c)** Global `customProxyRequestModel` is the legacy alias `gpt4o` and `proxyRequestModel` is `m-b`: the body `model` is `m-b`, not `gpt-4o`. At base every row sends an OpenAI-shaped body with the global model to conn-1. | `addConnection`; in-place proxy fields |
| T2.25 | A12b (MGR-R12) | regression reproducer | A pinned proxy preset with `proxyFormat` VertexAIGemini. The send refuses `pin-mismatch`, naming the preset, with the button. The Compact now view reason is `'pin'`. Zero fetches and no `vertexAccessToken` call. At base it sends with the global format to conn-1. | as T2.24 |
| T2.26 | A10c (MGR-R12) | compatibility guard (passes before and after on the model and format assertions) | A pinned proxy preset with no proxy fields, and one with `proxyRequestModel: ''`: the body uses the global model and the global format. | as T2.24 |
| T2.26b | A10c (MGR-R12) | compatibility guard (passes before and after) | An **unpinned** `reverse_proxy` preset with `proxyRequestModel` `m-b` and `proxyFormat` Anthropic sends the global model and format to the working proxy. | as T2.24, without `connectionId` |
| T2.26c | A10c (MGR-R12) | regression reproducer | The usage entry of the T2.24 (a) send has `modelKey` `reverse_proxy>m-b`. At base it is `reverse_proxy>m-a`. | as T2.24; `usageSink` |
| T2.27 | advisor NEXT 1 | unit (diagnostic, source scan; not the guard) | In non-test `utilityConversation.svelte.ts`: exactly one `PresetCopy` object literal, inside `resolvePresetCopy`. In `src/ts/process/utility`, `src/lib/Utility`, `src/lib/QuickChat` and `src/lib/UI/Home`: no `requestChatDataMain(` call outside `requestWithPreset`. | source text |
| T2.28 | A13 (MGR-R12) | unit (diagnostic) | `validateTaskPreset` flags a non-string `proxyRequestModel` and a non-integer `proxyFormat`. It does not flag a disallowed integer format, which is rule 3's job. | none |
| T3.1 | A14 | unit (diagnostic) | The dialog text equals `assistantDeleteConfirmText(info)`, including B1a's line. | real B1a step |
| T3.2 | A14 | unit (diagnostic) | Disabled during the delete; a failure names the key; no direct `removeAssistantRecord`. | spy |
| T3.3 | A15 | unit (diagnostic) | Distinct refusal keys. | none |
| T3.4 | A22 | compatibility guard (passes before and after) | Setting or clearing the default toggles the Settings switch. | mounted switch |
| T3.5 | A16 | unit (diagnostic) | One host, a root child, the same node across tabs; notes Back runs first. | mounted `ManagerScreen` |
| T3.6 | A20 | unit (diagnostic) | The not-copied line; `duplicateAssistant(id, copyName(label))`; no grants for the copy. | grant on the source |
| T3.7 | A21 | unit (diagnostic) | The create, New preset, Back flow returns with the preset selected. | empty list |
| T3.8 | A15 | unit (diagnostic) | 98 readable plus 2 unreadable: the message names 2, and "98 of 100" is shown. | raw list |
| T3.9 | A22 | unit (diagnostic) | Both switches share the preference and show the reason. | `startupResumePref` |
| T3.10 | A23 | regression reproducer | `homeStartTargetExists('hybrid', { assistantId })` is false for a persona-less preset. At base it is true (`workspacePick.ts:38`). | store writers |
| T3.11 | A23 (S6) | regression reproducer | `planStartupResume(productionStartupResumeDeps())` with the preference on and a persona-less default returns `null`, with and without a saved eligible chat. At base it returns `fresh` or `open`. | store writers, preference on |
| T3.11b | A23 (S6) | regression reproducer | The launch stretch with the same state calls `startLastCharacterRestore` with `launchClaimed: false` (`launchTarget.ts:231-238`). At base `true`. | launch deps |
| T3.12 | A27 (S5) | regression reproducer | `enterQuickChatConversation` with a persona-less default leaves `assistantId === null`. At base it is bound (`hybridEntry.ts:61-66`). | store writers |
| T3.13 | A28 | unit (diagnostic) | An assistant with a dangling `presetId` shows "choose a preset", and its Start buttons are disabled with that reason. | raw record |
| T4.1 | A17 | regression reproducer | In Utility, `setUtilityAssistant` returns true. At base false (`:407`). | `createAssistant` |
| T4.2 | A17 | regression reproducer | A bound Utility send uses the assistant's preset. At base it uses the selection's (`:1148`). | two presets |
| T4.3 | A17 | regression reproducer | The binding is saved as `assistantId` and reopens bound. After the delete, the conversation is read-only with `utility-readonly-assistant`. At base no key is saved (`:1130`), and it opens writable (`:2212`). | real send |
| T4.4 | A18 | regression reproducer | Hybrid: assistant persona `A` beats preset `P`. At base `P`. | `setAssistantPersona` (raw spread at base) |
| T4.5 | A18 | compatibility guard (passes before and after) | Utility sends no persona. | as T4.4 |
| T4.6 | A18 | compatibility guard (passes before and after) | A blank or non-string persona falls back and is not rewritten. | raw record |
| T4.7 | A19 | regression reproducer | The binding survives `setUtilityMode` while unlocked. At base it becomes null (`:466-467`). | none |
| T4.8 | A19 | compatibility guard (passes before and after) | Locked: `setUtilityMode` is refused, and nothing changes. | none |
| T4.9 | A17 | regression reproducer | `homeStartTargetExists('utility', { assistantId })` is true. At base false. | none |
| T4.10 | A17 | regression reproducer | A Utility row bound to a gone id is noted `'assistant'`. At base null (`homeHybrid.ts:29`). | `newConversationRecord` |
| T4.11 | A20 | regression reproducer | Duplicate copies `persona`. At base it does not. | raw spread |
| T4.12 | A27 | compatibility guard (passes before and after) | Quick Chat with a default whose preset has a persona still binds it. | existing harness |
| T4.13 | A18 | unit (diagnostic) | The `personaHybridOnly` hint shows only in Utility. | mounted `UtilityScreen` |
| T4.14 | A23 | unit (diagnostic) | `canStartHybrid` / `managerStartState`: an assistant persona alone enables; neither disables, with the reason. | store |
| T4.15 | A26 | compatibility guard (passes before and after) | An unbound locked conversation switches preset, and the next send uses it. | real send |
| T4.16 | A26 | unit (diagnostic) | The bound locked case disables the preset options. The unbound locked case enables them and disables the assistant options. | mounted `UtilityScreen` |
| T4.17 | A10b, A17 (advisor) | regression reproducer; **base: the M3 merge** (M2 in place) | A Utility conversation bound to an assistant whose preset is pinned to conn-2, while the selected preset is unpinned on the working proxy conn-1. Row 1: `sendUtility` goes to conn-2. Row 2: `compactUtilityNow` goes to conn-2. At the M3 merge both use the selection's preset (`:1148`, `:1969` are Hybrid-only) and go to conn-1. | `createAssistant`, `addConnection`; as T2.12b |

## Mutants to kill

| Stage | Mutant | Test that must fail |
|---|---|---|
| M1 | `openTaskPresetEditor` sets `utilityOpen` | T1.1 |
| M1 | `screenMasked` ignores `managerOpen` | T1.4 |
| M1 | Escape as a window bubble listener | T1.6 (body) |
| M1 | the Escape branch ignores `defaultPrevented` | T1.6 (PatternDialog) |
| M1 | `presetUsers` too broad | T1.7 |
| M1 | `openManager` skips visibility | T1.9 |
| M1 | visibility effect removed | T1.13 |
| M1 | Hybrid button hidden | T1.11 |
| M1 | closes before the start resolves | T1.11 |
| M1 | `{:else if}` mount | T1.15 |
| MT | `screenMasked('manager')` ignores `settingsOpen` | TT.4 |
| MT | `isManagerPart` accepts `home-` | TT.2 |
| M2 | override applied before the block | T2.1 (by-model) |
| M2 | override applied for an unlisted parameter | T2.1c |
| M2 | raw effort or verbosity code | T2.1b |
| M2 | Google override under the OpenAI name | T2.1 (Google) |
| M2 | penalty override divided by 100 | T2.1d |
| M2 | entry gate skipped (a pinned argument goes to the unpinned blocks) | T2.4, T2.5, T2.6 |
| M2 | model-kind rule removed | T2.6 |
| M2 | format allowlist removed | T2.21, T2.25 |
| M2 | `replaced` (live preset) check removed | T2.7b, T2.15 |
| M2 | `malformed` check at entry removed | T2.15 |
| M2 | the resolver's damaged-preset step removed | T2.19 (all three rows; rows 1-2 assert `requestChatDataMain` is not called) |
| M2 | Anthropic builder ignores the pin (`arg.key ? … : sendKeyLine`) | T2.22 (Anthropic) |
| M2 | Google builder ignores the pin | T2.22 (GoogleCloud) |
| M2 | ~~OpenAI builder checks `keyIdentifier` before the pin, or ignores it~~ | **EQUIVALENT** (round 3 F3). `keyIdentifier` exists only on catalog entries (`modellist.ts:45, 476, 488, 500, 511`), which rule 2 refuses, and `requests.ts:587` already treats `''` as final. No test is required. |
| M2 | `leaseRequestKey` belt throw removed | T2.23 |
| M2 | the entry sets `keyField` under a pin | T2.23, T2.15 |
| M2 | `estimatePrompt` still uses `tokenizeNum` under a pin | T2.20 |
| M2 | the local-count decision reads the live `presetConnectionState` instead of the copy's pin | T2.7b (no Google fetch during the interleave) |
| M2 | `usageLocalOnly` not set at the entry, or ignored by `estimateTokens` | T2.20b |
| M2 | `deleteConnection` does not record `taskPresetIds` | T2.9 |
| M2 | `connectionUndoAction` omits `taskPresetIds` | T2.9b |
| M2 | `restoreConnection` overwrites a re-picked pin | T2.9b |
| M2 | `connectionUsers` omits task presets | T2.11 |
| M2 | `importableTaskPresets` drops the key | T2.10 |
| M2 | **`requestWithPreset` omits the pin** (replaces "`runCompaction` omits the pin") | T2.12, T2.12b, T2.12c |
| M2 | `requestWithPreset` omits the sampler or thinking overrides | T2.12d |
| M2 | `compactUtilityNow` builds its own copy, bypassing the resolver (pin `null`) | T2.12b, T2.12c (Compact now row), T2.27 |
| M2 | `getUtilityCompaction` ignores the pin state (lookup without the resolver) | T2.18 |
| M2 | `compactUtilityNow` ignores the resolver's pin refusal (view-only) | T2.18 (engine assertion) |
| M2 | `''` treated as global at the resolver | T2.7, T2.14, T2.18 |
| M2 | label omitted | T2.14 |
| M2 | "Use global setting" writes `''` | T2.17 |
| M2 | the entry ignores `proxyRequestModel` | T2.24 (a) |
| M2 | the entry ignores `proxyFormat` | T2.24 (b) |
| M2 | OpenAI builder keeps `db.customProxyRequestModel` under a pin | T2.24 (c) |
| M2 | `proxyFormat` not checked against the allowlist | T2.25 |
| M2 | proxy fields applied without a pin | T2.26b |
| M2 | an empty `proxyRequestModel` sent as the model | T2.26 |
| M2 | the usage label ignores the preset's request model | T2.26c |
| M3 | direct `removeAssistantRecord` | T3.2 |
| M3 | dialog drops `info.lines` | T3.1 |
| M3 | refusals share a key | T3.3 |
| M3 | duplicate dialog line or copy name dropped | T3.6 |
| M3 | unreadable count omitted | T3.8 |
| M3 | manager switch uses its own key | T3.9 |
| M3 | `homeStartTargetExists` keeps the no-persona assistant rule | T3.10 |
| M3 | `canStartHybrid` missing from the `planStartupResume` guards | T3.11, T3.11b |
| M3 | Quick Chat binds without `canStartHybrid` | T3.12 |
| M3 | Quick Chat never binds | T4.12 |
| M4 | persona read in Utility | T4.5 |
| M4 | `!== ''` instead of a blank check | T4.6 |
| M4 | `setUtilityMode` clears the binding | T4.7 |
| M4 | binding allowed while locked | T4.8 |
| M4 | open path stays Hybrid-only | T4.3 |
| M4 | `compactionPresetId` stays Hybrid-only | T4.17 (row 2) |
| M4 | `canStartHybrid` ignores the assistant persona | T4.14 |
| M4 | unbound locked select disabled | T4.16 |
| M4 | `duplicateAssistant` copies every key | the existing "unknown key not copied" test, extended |

## PC and device rows

Synthetic data only. Note 9 on a pm-cleared build. Tab S9 asked first. Fold 7 never touched.

| Row | Stage | Device | Check |
|---|---|---|---|
| D1 | M1 | Note 9 | Every entry. Stack layout. Back order with the draft kept. |
| D2 | M1 | Note 9 | A preset persists across kill and relaunch. |
| D3 | M1 | PC Tauri | Escape order (body, button, dialog). Hotkeys inert. |
| D4 | MT | PC | `manager.css` only on the manager. Safe start. |
| D5 | M2 | PC Tauri | Two `reverse_proxy` mocks on their own ports, with synthetic keys. Only the pinned one receives requests, including **Compact now**. With the preset's request model `m-b` and format Anthropic, mock 2 receives an Anthropic-shaped body naming `m-b`. Delete the connection: the send refuses with its name, and Compact now shows the same refusal and its button. Undo, then enter the key again when the card asks: the send works (E1). With the global model set to a Gemini model and Google token counting on, the network log shows no request to `generativelanguage.googleapis.com`. No request leaves localhost. |
| D6 | M3 | Note 9 | Create, duplicate (dialog readable), default and delete. Back closes the dialog first. With a persona-less default and the switch on: relaunch, no resume, and the normal launch restore happens. |
| D7 | M4 | Note 9 | A Utility chat bound to an assistant reopens bound after relaunch. |
| D8 | M1/M3 | Tab S9 (ask) | Split layout. |

## Risks and trade-offs

- **Credential routing (M2).** The failure class behind the rejects is closed structurally at both ends:
  - **builder end:** one resolution at entry, a format allowlist, an argument key that is final under a pin, and a belt throw on any lease
  - **caller end:** one resolver, a required nullable pin and one request wrapper

  The residual risk is an unknown read reachable from an allowed builder. The coder's site table (M2.3, now including request-model and format reads) closes it, checked at Gate 2, together with T2.22's lease spy. Opus coder and opus-reviewer.
- **Resolved-target identity (lane A addendum).** `pinnedEntry` stays pure and exported, and its `ok` result is the target the request actually uses (M2.3). #2193's `requestTargetIdentity` can therefore key on it later without a second resolution that could disagree with the send. No test is added here; a later ticket that keys on it tests that pairing.
- **A later Utility request beside the wrapper** (B1b #2267, scheduled host #2258). Countered by the module-private types, the Gate 2 enumeration, T2.27, and the handoff and O-4 naming the resolver and wrapper.
- **The engine refuses damaged presets, now for Compact now too.** Quick Chat compact, bound sends and Compact now of a preset with invalid fields now refuse, where they used to send. The screen already refused these sends (`UtilityScreen.svelte:153`). The fields involved (a non-string `id`/`name`/`instructions`/`model`, an out-of-range `temperature`/`maxTokens`, a mistyped pin field) made requests that were already broken or ambiguous.
- **Summaries follow the preset.** A preset with an unusual sampler set now applies it to summaries too. That is the point (one preset, one account, one behaviour). A preset whose sampler breaks summaries breaks its sends the same way, and the user fixes both in one place.
- **Refusal cost (MGR-R1).** A re-pick after an import, and key re-entry after an Undo.
- **`connectionLabel`.** It can go stale; it is used only once the pin is gone.
- **Startup resume (MGR-R11).** A persona-less default silently disables the resume. The switches show the reason.
- **Cover joins and mounted-under-Settings memory.** Accepted (revision 2).

### Restrictions

The fields of each are unchanged from revision 3 except where noted.

| | Scope | Authority | Asset protected | Failure prevented | Workflow affected | Least restrictive alternative | MC-8040 weighing |
|---|---|---|---|---|---|---|---|
| **R-a** Vertex global-only | Vertex and Vertex-format custom presets | MGR-R2, MGR-R10 | global Vertex token | mixed credentials | per-preset Vertex account | per-connection token cache (declined) | a warning cannot make mixed tokens safe |
| **R-b** unresolved pin refuses | pinned sends, summaries and Compact now | MGR-R1 | account choice, prompt privacy | prompt sent to an unchosen account | sending until re-picked | fallback with a notice (declined) | a notice cannot unsend |
| **R-b2** pin limited to proxy and custom in three formats | pin UI and entry | MGR-R7, MGR-R10 | same | out-of-band authentication or slot fallthrough | pinning other providers or formats | per-format support (declined) | same |
| **R-b3** (new) per-preset proxy format limited to the allowlist | the `proxyFormat` field, the editor's Format select, the entry | MGR-R12, MGR-R10 | same | a per-preset format reopening the formats R-b2 excludes | choosing Vertex or another format per preset | accept any format and fall back to global (declined: that silently sends in a format the user did not pick) | the editor offers only allowed formats; a stored other integer value refuses by name with a button at the resolver's pin-format step, before `utilityRefusal` (round 4 E2) |
| **R-c** manager hidden | Node, read-only and plain web pages | MC-3370 | pages without Utility | broken entries | managing presets there | none | n/a |
| **R-d** inline editor removed | Utility screen | MC-13373 | one editor | divergence | editing from the screen | keep both (declined) | n/a |
| **R-e** Hybrid start needs a persona | manager, Home, startup resume (no plan), Quick Chat (unbound) | MGR-R4, R6, R9, R11 | Hybrid's persona requirement | persona-less Hybrid starts | starting Hybrid from such an assistant | hide (declined) | shown with a reason; Quick Chat and resume degrade rather than fail |
| **R-f** duplicate copies no notes or access | assistant duplicate | MGR-R3 | identity-scoped data | cross-identity leak | full clone | copy notes (declined) | the dialog says so |
| **R-g** bound locked preset options disabled | Utility select | design choice | an honest UI | a pick with no effect (`:1148`) | none | enabled and ignored | it makes today's behaviour visible |
| **R-h** damaged preset refused by the engine (scope widened to Compact now) | every send caller and Compact now | MC-091 (shared-cause correction) | request correctness; MGR-R1 for malformed pins | a malformed pin or out-of-range value sent | sending or summarizing a damaged preset from Quick Chat compact, a bound chat or Compact now | refuse only malformed pin keys and drop other invalid values (rejected: a silently dropped value means global) | the refusal names the problem and the manager fixes it |

### Mode differences after M4

- Persona Hybrid-only, with a hint.
- Quick Chat and startup resume Hybrid.
- Interceptor suppression by mode.
- Mode fixed once locked.

## Upstream compatibility

- No upstream-visible data change. The new keys, including `proxyRequestModel`/`proxyFormat`, live in fork-only records and are left out of `.bin` with a named warning (MC-774). Upstream's RP presets keep their own `customProxyRequestModel`/`customAPIFormat` (`database.svelte.ts:1933, 1967`), untouched.
- One import effect: kept pins become `''`.
- No upstream port, so the MC-2341, MC-2976 and MC-4470 triage rule is not triggered.

## Proposed implementation tickets (dependency order)

| Ticket | Depends on | Tier, route | Critical contract and failure scenario | Size | In-flight overlap |
|---|---|---|---|---|---|
| M1 | none | Tier 2. Sonnet coder; fresh Sonnet Gate 1 and Gate 2. | none | 27 files, 1.8k lines | homeq (#2272) and B1a (#2275) are merged. D1-2b #2248 merged (PR #2281, 2026-12-18) with no known overlap. Ships first. |
| MT | M1 | Tier 2. Sonnet coder and reviewer, checking MC-3638 invariants 4 and 5. | pack area | 30 files, 0.8k lines | none |
| M2 | M1 | Tier 2. Opus coder; opus-reviewer at Gate 1 and Gate 2; senior-advisor challenge recommended. | **Save format:** `TaskPreset` keys (including `proxyRequestModel`/`proxyFormat` and the meaning of `''`), the import strip, the delete and Undo cascade. **Security enforcement:** the entry pin gate, builder key finality, the caller-side resolver and wrapper. Failures: a global or other-account credential or count under a pin; Compact now or Continue leaving the pin; id reuse re-pointing a pin; Undo leaving a pin blank; a damaged preset sending; a disallowed per-preset format sent. | 27 files, 1.45k lines | B1b PR #2283 (open at Gate 2, 2026-12-18) edits `utilityConversation.svelte.ts`: rebase after it merges, and route its assistant-preset request through `resolvePresetCopy` and `requestWithPreset` (see "For later tickets"). |
| M3 | M1 (and MT before B1c) | Tier 2. Sonnet coder; opus-reviewer at Gate 2. | **Persisted lifecycle:** delete only through `deleteAssistant`; duplicate copies setup only. Also the launch-claim contract of `startupResume` (MGR-R11). Failures: grants or memory left behind or copied; the launch restore lost. | 21 files, 1.3k lines | none |
| M4 | M3 | Tier 2. Opus coder; opus-reviewer at Gate 1 and Gate 2; senior-advisor recommended. | **Save format:** `persona`, Utility `assistantId`. **Security boundary:** the binding's reach, and the pin through a bound Utility conversation (T4.17). Failures: a persona in Utility; a binding changed while locked; a lost binding; a bound Utility send or Compact now on the selection's preset. | 22 files, 1.1k lines | `assistantStore.ts` (B1a merged). B1b (PR #2283, recall dormant) was gated before this plan, Hybrid-only (`memoryEligibility.ts`); M4 states recall and interceptor exposure for bound Utility conversations or lane A files a B1b follow-up (O-4). |
| B1c-1..3 | M3, MT | as #2268 | as #2268 | n/a | n/a |

## Finding dispositions

### Gate 1 round 4

- **E1 ADDRESSED.** T2.12c: capped Continue fixture, and "at least one fetch" in every row.
- **E2 ADDRESSED** by the first option: the pin-format step precedes `utilityRefusal` (M2.5 step 3). M2.1 and R-b3 name it. `:1522` is named as a third `utilityRefusal` caller that passes the copy's pin.
- **E3 ADDRESSED.** Known-limitations line; class (d) "global body shape" in the M2.3 site table. The reviewer's optional product question (per-preset Ooba mode) is recorded as a limitation only, as the reviewer said suffices; it is not raised as an open question.
- **E4 ADDRESSED.** `windowKnown` from the lookup, with `found` on refusals after the lookup; A12 reworded.
- **E5 ADDRESSED.** T2.12d fixture: global `thinking_tokens` > 0.

### Gate 1 round 3 and the senior-advisor escalation

- **F1 (SUBSTANTIVE) ADDRESSED.** Revised M2.5 and M2.7; invariants 7 and 8; tests T2.12b, T2.12c, T2.18, T2.19 row 3 and T4.17; four new mutants. Item by item:
  1. **Item 1:** the required nullable pin on `PresetCopy`, raw copy with `Object.hasOwn`, and no literal outside the resolver.
  2. **Item 2:** `presetConnectionState` maps a non-string id to `'malformed'`. The resolver's damaged step covers `compactUtilityNow`, so invariant 8 keeps its full wording.
  3. **Item 3:** T2.12b, with proxy and `xcustom` rows.
  4. **Item 4:** the mutant is now "`compactUtilityNow` builds its own copy" plus "`requestWithPreset` omits the pin".
- **F2 (EDITORIAL) ADDRESSED.** Window mocks in the T2.7b, T2.12 and T2.20 fixtures; M2.6 says the change is defensive.
- **F3 (EDITORIAL) ADDRESSED.** The mutant row is marked EQUIVALENT with its reason; the `requests.ts` site is defensive.
- **F4 (EDITORIAL) ADDRESSED.** Recorded as a known limitation, with invariant 7 and A25 reworded. Not refused: MGR-R1 is not breached, and the reviewer did not require refusal.
- **F5 (EDITORIAL) ADDRESSED.** The copy-keyed local count (M2.6, T2.7b) and the `keyField` line (M2.3, T2.23) are in. The line drift is fixed: `duplicateAssistant` `:116` (M3.4), `setAssistantMemory` `:141` (M3.2).
- **Advisor S1 ADDRESSED** (M2.7 resolver; M2.5 order). **S2 ADDRESSED** (required nullable pin; `PresetCopy`, `runCompaction` and `openAsConversation` stay module-private). **S3 ADDRESSED** (`requestWithPreset` with an `Omit` rest type). **S4 ADDRESSED** (the view carries the named refusal and button; the engine refuses on the same result; T2.18 points at the view).
- **Advisor tests ADDRESSED.** T2.12b, the T2.12c per-entry table, and the M4 rows in T4.17.
- **Advisor NEXT 1 ADDRESSED.** After revision 4, the resolver holds the only `PresetCopy` literal, and the wrapper holds the only `requestChatDataMain` call in Utility. There is no exception site. Gate 2 checks it, and T2.27 is a diagnostic scan.
- **Advisor NEXT 2 ADDRESSED.** Summaries follow (M2.7; T2.12d).
- **Advisor NEXT 3 / C2 ADDRESSED by MGR-R12.** M2.1 keys, M2.3 rule 3 and the entry, the builder site at `openAI/requests.ts:227-231`, the ledger label, the editor, and tests T2.24-T2.26c and T2.28. Per the advisor, this part takes the wider M2.3 check at round 4.
- **Advisor DO NOT, followed:**
  - The pin is not derived at entry from a preset id; it still travels as data in the copy.
  - `connectionPin` stays optional on `requestDataArgument`.
  - The source scan is diagnostic, not the guard.
  - M2.3 is changed only for the `keyField` line and MGR-R12's rule-3 and model fields, and the stage order is unchanged.
  - Later tickets are pointed at the resolver and the wrapper.
- **Advisor uncertainty (interceptors on bound Utility conversations).** Carried into O-4 unchanged.

### Gate 1 round 2

- **S1 ADDRESSED.** MGR-R10 mechanism (M2.3): the format allowlist covers (a), and builder key finality plus the belt throw covers (b). T2.21 and T2.22.
- **S2 ADDRESSED.** Malformed pins are rejected at the entry. The resolver refuses damaged presets for every caller (M2.5, R-h). T2.19.
- **S3 ADDRESSED.** `usageLocalOnly`, local `estimatePrompt`, T2.20 and T2.20b.
- **S4 ADDRESSED.** Required `taskPresetIds`, `connectionUndo.ts:22`, T2.9b.
- **S5 ADDRESSED.** M3.3 Quick Chat step, T3.12 and T4.12.
- **S6 ADDRESSED (MGR-R11).** T3.11 and T3.11b.
- **S7 ADDRESSED.** T2.7b.
- **E1-E6 ADDRESSED.**

### Gate 1 round 1

The round-2 closure table marks F1, F5 and F6 closed. F2, F3 and F4 are closed through round 2's S1, S2, S4 and S7, and round 3 confirmed it.

### Grilling

G-1..G-14 were addressed in revision 1. G-3 and the rev-1 O-7 are extended by MGR-R6, R9 and R11.

## Premises

| # | Premise | Status |
|---|---|---|
| Q1 | Slot resolution; only `reverse_proxy` and `custom` allow several connections | REOPENED in revision 3: `connections.ts:251-285`, `connectionEditor.ts:96-129` |
| Q2 | Builder key reads with `arg.key ? … : sendKeyLine(globalSlot)` fallthrough | REOPENED in revision 3: `anthropic.ts:91-93`, `google.ts:482-484`, `openAI/requests.ts:585-589` |
| Q3 | Vertex token mint and global reads in `requestGoogleCloudVertex` | REOPENED in revision 3: `google.ts:433-469, 478-509` |
| Q4 | Entry order: model resolution, then the proxy/custom blocks; `targ` aliases `arg`; the proxy block sets `internalID` and `format` from the database; the usage label is computed after | REOPENED (revision 4): `request.ts:680-739` |
| Q5 | `leaseRequestKey` reads `getDatabase()` per call; `pickLine`/`resolveSecret` | REOPENED in revision 3: `secretKey.ts:29-53` |
| Q6 | The usage settle estimates with `ChatTokenizer`/`tokenize` when nothing is reported | REOPENED in revision 3: `usageCapture.ts:24-34, 90-150` |
| Q7 | The live Google count is `tokenizeGoogleCloud` with plain `fetch` `:countTokens` | REOPENED in revision 3: `tokenizer.ts:186-187, 221-263` |
| Q8 | `connectionUndoAction` rebuilds refs literally | REOPENED in revision 3: `connectionUndo.ts:12-35` |
| Q9 | Startup resume guards are in the plan; deps shape | REOPENED in revision 3: `startupResume.ts:1-76, 109-129` |
| Q10 | The launch claim passes `launchClaimed` to the restore | INHERITED FROM gate1-r2 (`launchTarget.ts:231-238`) |
| Q11 | Quick Chat binds the default with no persona check | REOPENED in revision 3: `hybridEntry.ts:48-68` |
| Q12 | `validateTaskPreset` fields; the screen gate | REOPENED (revision 4): `taskPreset.ts:41-65`; `UtilityScreen.svelte:143, 153` |
| Q13 | Global sampler scales; `getEffort`/`getVerbosity` | REOPENED in revision 3: `shared.ts:142-388` |
| Q14 | Auto-compaction precedes the main request within one send; recount at `:1782` | REOPENED (revision 4): `utilityConversation.svelte.ts:1737-1820` |
| Q15 | Codec, dirty tracking, `.bin`/`.rtb` leave-out, `.bin`-only import | REOPENED in revision 0; confirmed by all three Gate 1 rounds |
| Q16 | Hotkey Escape path, App mount, `startHomeConversation` returns | REOPENED in revision 2; confirmed by round 2 |
| Q17 | P1, P3, P7, P8, P9, P12, P13, P16 and P17 | INHERITED FROM SIZING |
| Q18 | `PresetCopy` is module-private with two construction sites (`:1186`, `:2049`). The two Utility request calls are `:904` (`runCompaction`) and `:1801` (`runSend`). `compactUtilityNow` builds its own copy and runs its own lookup and `utilityRefusal`. | REOPENED (revision 4): `utilityConversation.svelte.ts:900-917, 1068-1077, 1142-1199, 1801-1820, 2020-2077`. The completeness of the enumeration is INHERITED from `advisor.md` (Evidence table). |
| Q19 | The view gate is the only visible Compact now refusal: the button and `/compact` read `canCompactNow`/`compactNowReason`, and the button ignores `'refused'` | REOPENED (revision 4): `utilityConversation.svelte.ts:1943-2013`; `UtilityScreen.svelte:160-172, 242-247, 262-273, 539-549` |
| Q20 | The OpenAI builder sets `requestModel` from `db.customProxyRequestModel` for `reverse_proxy`, and legacy aliases win over `internalID`. Anthropic and Google read `internalID`. | REOPENED (revision 4): `openAI/requests.ts:227-231, 381-410, 541-542`; `anthropic.ts:390`; `google.ts:492` |
| Q21 | The usage ledger label for `reverse_proxy` reads `db.customProxyRequestModel`, both at `request.ts:729` and in `snapshotAttempt` | REOPENED (revision 4): `src/ts/usage/usageCapture.ts:69-81, 112`; `request.ts:729` |
| Q22 | `utilityRefusal` reads `db.customAPIFormat` for `reverse_proxy` | REOPENED (revision 4): `utilityConversation.svelte.ts:487-503` |
| Q23 | `AsIs` models never resolve a context window, so the automatic compaction never runs for a pinnable preset in production | INHERITED FROM gate1-r3 F1 (`litellmData.ts:482-491, 555-567`; `openrouterData.ts:72-77`), not reopened |
| Q24 | RP presets carry `customProxyRequestModel`/`customAPIFormat` per preset; the format is a numeric `LLMFormat` | REOPENED (revision 4) by grep: `database.svelte.ts:1933, 1967, 2788, 2816`; `presetFields.ts:296` |
| Q25 | Tool-loop follow-ups reuse the URL and headers built at entry; `'tik'` makes no remote fetch | INHERITED FROM gate1-r3 (Round-2 closure table) |

## Open items

No open product questions. OI-1..OI-4, the round-2 maintainer questions, the round-3 F4 option and the advisor's C2 are settled by MGR-R1, R2, R5 and R9-R12, plus the coordinator's "follow" for summaries.

**Orchestrator items:**
- **O-4.** For B1b (#2267), the scheduled-run host (#2258) and lane A:
  - Any Utility or assistant send uses `resolvePresetCopy` and `requestWithPreset` (M2.7), never a new `requestChatDataMain` call or a `PresetCopy` literal.
  - `memoryEligibility.ts:30` is Hybrid-only.
  - `suppressesInterceptors` (`:891-893`) lets plugin interceptors run on bound Utility conversations with no workspace. B1b states recall and interceptor exposure for bound Utility conversations. That becomes a security choice for the maintainer once assistant data enters Utility.
  - D1-3 takes the bound subject regardless of mode.
  - The campaign-map line "Utility slice: no persistent assistant identity" is overturned.
- **O-5.** CLOSED (`.bin`-only import confirmed).
- **O-6.** One coder check carried into M2: the site table (M2.3), now including request-model and format reads. The `'tik'` check is settled by reading (round 3).
- **O-7 (routing).** Gate 1 round 4 is a fresh opus-reviewer, seeded with round 3's "Security boundary: paths traced" table as accepted evidence. Its scope is the advisor's delta plus MGR-R12's M2.1/M2.3 changes at M2.3 breadth (see the revision log). Per the advisor, a further reject on a caller-side path goes to the maintainer as a product simplification, not to a revision 5. A finding inside M2.3 reopens M2 at full breadth.

## Artifacts and incidents

- **Written:** this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\mgr\PLAN.md`, overwritten for revision 5). Scratch: `C:\Users\yor42\AppData\Local\Temp\risu-b715\mgr\r5-apply.ps1`, the edit script that applied E1-E5 to revision 4.
- **Revision 4 reads:**
  - in full: `gate1-r3.md` and `advisor.md`
  - `Agents/mc/mgr.md` MGR-R12 (`:139-143`)
  - the repo copy of revision 3
  - worktree sources at b832fc921:
    - `utilityConversation.svelte.ts:482-503, 855-924, 1060-1209, 1736-1830, 1938-2082`
    - `UtilityScreen.svelte:140-179, 238-273, 536-557`
    - `request.ts:678-739`
    - `openAI/requests.ts:222-257, 532-553`
    - `taskPreset.ts` (whole)
    - `modelString.ts` (whole)
  - greps:
    - `customProxyRequestModel` in `src/ts/process`
    - `customAPIFormat|proxyRequestModel` in non-test `src/ts`
    - `requestModel|internalID` in `src/ts/process/request`
    - `usageModelKey|modelKey` in `usageCapture.ts`
    - `getGenerationModelString|replyUsageModelKey`
    - `CompactNowReason`
- **Revision 5 reads:** `gate1-r4.md` (whole); the repo copy of revision 4 (compared with this file: identical apart from the STATUS line); `utilityConversation.svelte.ts:468-479, 1514-1529, 1908-1925`.
- **Revision 4 and 5 git commands:** none.
- **Incident from revision 0, on record:** `git fetch origin --quiet` updated the remote-tracking refs. No index, worktree or branch change.
