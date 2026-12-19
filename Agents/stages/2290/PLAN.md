STATUS: PLAN READY

# #2290 Manager M4: delta plan (one assistant record for both modes, persona)

Base plan: `Agents/stages/2274/PLAN.md` section "M4" (steps 1-4), rows A17-A19 and A26, tests T4.1-T4.17, and the M4 mutants. This file re-anchors that section to origin/main **24e49c2d1** and adds the rulings MC-13550 and MC-13551 (`Agents/mc/m4.md`). Every `file:line` is on 24e49c2d1 unless marked `m2:`.

Designer: Opus, 2026-12-19. This is revision 2, after Gate 1 round 2.

Premise marks: REOPENED means read again on 24e49c2d1 or on origin/claude/m2 7590ded81. INHERITED means taken from the base plan or the brief.

## Summary

- **Sites.** Every base-plan M4 site still exists, most moved by a few lines (M3, B1b, D1-3a/3b).
  - Two sites changed shape. `homeStartTargetExists` and the persona rule now go through M3's `canStartHybrid` (`hybridPersona.ts:11`). M3's `startAssistantHybridOnly` (`managerStart.ts:51-53`) closes the Utility start of an assistant.
  - One site was missing: a workspace pick in a bound chat changes the preset selection (`applyWorkspacePreset`, Gate 1 finding F1).
- **MC-13550** replaces O-4.
  - A bound Utility chat gets memory recall and becomes a memory source under the assistant's memory switch.
  - `suppressesInterceptors` gains the binding.
  - Unbound Utility chats and workspace chats do not change.
- **MC-13551.** An unlocked bound chat that switches to Hybrid keeps its binding only when `canStartHybrid` holds. Otherwise it unbinds and keeps the preset selection.
- **D1-3b folder grants.** No production code opens a grant run yet; D2-1 will. Once the mode gate lifts, a bound Utility run reaches the assistant's preset, its memory and the interceptor shield, and **no folder grant**. Nothing in the grant path keys on mode.
- **Quick Chat (MC-13540)** already satisfies the rule. M4 only widens `canStartHybrid` to accept the assistant persona.
- **M2 dependency.** T4.17 needs M2, and Gate 2 runs after the M2 merge.

## Ruling applied (MC-13550)

1. **Recall.**
   - `memoryScopeFor` (`utilityConversation.svelte.ts:1117-1126`) drops `mode !== 'hybrid'` from `:1119`. Every other condition stays: bound, no workspace, `assistantAcceptsWork`, `memory === true`.
   - Recall (`:1854`) and render (`:1887`) are already mode-neutral. The scope reaches them through `prepared.memoryScope` once `prepareSend` stops nulling Utility's `assistantId` (`:1173`).
2. **Sources.** `isEligibleConversation` (`memoryEligibility.ts:29-31`) becomes:

   `readOnlyReason(item) === null && item.record.workspaceId === null && (item.record.mode === 'hybrid' || readAssistantBinding(item.record).kind === 'bound')`

   Why (REOPENED):
   - B1a and B1b read eligibility only through `memorySources.ts` and `memoryRecall.ts`. `conversationIsSource` (`memorySources.ts:51-60`) already requires `binding.kind === 'bound' && binding.id === scope.assistantId`, so the predicate admits exactly the Utility records that memory can use.
   - Keying on the binding, rather than dropping the mode test, keeps unbound Utility text excluded inside the pure classifier.
   - `readOnlyReason` limits `mode` to `RUNNABLE_MODES` (`conversationModel.ts:44`, `:160`).
   - An unreadable binding stays excluded.
   - Unbound Hybrid stays eligible as today; it never reaches `memorySources`.
   - The new import from `conversationModel` is already allowed by `memoryBoundary.test.ts`.
   - Records without a marker era need `legacyChats: include`, as Hybrid ones do.
3. **Interceptors.** `suppressesInterceptors(mode, workspaceId, assistantId)` (`:898-900`) returns `mode === 'hybrid' || workspaceId !== null || assistantId !== null`.
   - `runSendWith` (`:1594`) passes `prepared.assistantId`.
   - `compactUtilityNow` (`:2165`) passes the binding, read once with `compactionPresetId`.
   - Sub-tasks share `root.signal` (`subRun.ts:52, 82`). The automatic compaction uses `run.signal` (`:924`, after `:1594`).
   - Update the comments at `:894-897`, `:1590-1593` and `:2164`.
4. **Unchanged.**
   - Unbound Utility keeps its interceptors (`hybridSendChannel.test.ts:204`).
   - A workspace chat gets no memory (`:1119`; the eligibility check `workspaceId === null`).

## Site table

| Site | Base-plan ref | Current (24e49c2d1) | Status | Change |
|---|---|---|---|---|
| `setUtilityAssistant` | `:407` | `utilityConversation.svelte.ts:409-421`, gate `:413` | moved | drop `mode !== 'hybrid'`; the lock and `assistantAcceptsWork` checks stay |
| `setUtilityMode` | `:466-467`, lock `:461` | `:460-475`: lock `:467`, clear `:472-473` | moved, **ruled by MC-13551** | replace the clear: switching to `'hybrid'` while `assistantId !== null && !canStartHybrid(assistantId)` sets `assistantId = null` and leaves `utilitySelection.presetId` alone. Any other switch keeps the binding. `canStartHybrid` comes from `hybridPersona.ts` (no import cycle) |
| `askingRunLines` | `:647` | `:648`, gate `:654` | moved | drop `mode === 'hybrid' &&` |
| `openAsConversation` | `:1130` | `:1142`, gate `:1155` | moved | `assistantId: utilityConversation.assistantId` |
| `prepareSend` | `:1148` | `:1167`: gate `:1173`, override `:1183-1189` | moved | drop the mode gate |
| persona line | resolver `:1193` | main: literal `:1211-1219`, persona `:1218`; `m2:` the `resolvePresetCopy` copy line | changed (M2 not on main) | step 1 and "M2 dependency" |
| `memoryScopeFor` | O-4 (unchanged) | `:1117-1126`, gate `:1119` | **changed by MC-13550** | drop the mode gate |
| `suppressesInterceptors` | O-4 `:891-893` | `:898-900`; calls `:1594`, `:2165` | **changed by MC-13550** | add the binding |
| `memoryEligibility.ts` | O-4 `:30` | `:29-31` | **changed by MC-13550** | predicate above |
| `compactionPresetId` | `:1969` | `:2066-2073`, gate `:2067` | moved | drop the mode gate |
| open path | `:2212` | `:2310-2315` | moved | `readAssistantBinding(target.record)` for any runnable mode |
| **workspace pick** | missing (F1) | `workspacePick.ts:13-30` → `workspaceConfig.ts:1421-1434` (input `:1399`); callers `WorkspacePicker.svelte:23`, `hybridEntry.ts:186` | **new site** | `WorkspacePresetInput` gains `bound?: boolean`; `pickUtilityWorkspace` passes `bound: utilityConversation.assistantId !== null`; `applyWorkspacePreset` returns `'unchanged'` when `bound`, in any mode and before the `preset-missing` branch. The `:1426` persona rule stays for unbound chats |
| `homeStartTargetExists` | `workspacePick.ts:39` | `workspacePick.ts:37-57`, gate `:40` | changed by M3 | Utility: `assistantAcceptsWork` and the preset exists. Hybrid: `canStartHybrid` |
| `startUtilityConversation` | `hybridEntry.ts:184` | `hybridEntry.ts:202-204` | moved | gains `assistantId`; `startHomeConversation` (`:153-194`) is already mode-neutral |
| Home row note | `homeHybrid.ts:29` | `homeHybrid.ts:29` | same | drop `record.mode === 'hybrid'`; `HomeUtility.svelte:31` passes `assistantIds` |
| `canStartHybrid` | step 1 | `hybridPersona.ts:11-18` (M3) | new site | the preset exists and (the assistant persona is non-blank or `hasPersona(preset)`) |
| `managerStart` | n/a (M3 leftover) | `managerStart.ts:38-58`, refusal `:51-53` | M3 leftover | delete `:51-53` |
| `assistantModel` | step 1 | record `:23-29`, view `:34-44`, reader `:55-78`, doc `:4-11` | moved | `persona?: string`; view field `persona: string \| null` |
| `assistantStore` | `:128-135` | `duplicateAssistant` `:116-138`, doc `:5-13` | same | add `setAssistantPersona`; duplicate copies a string `persona` |
| Quick Chat | stays Hybrid | `hybridEntry.ts:54-72`, gate `:63-68` | unchanged code | widening of `canStartHybrid`; the switch follows MC-13551 silently (MGR-R9) |
| startup resume | stays Hybrid | `startupResume.ts:91`, guard `:123` | unchanged | widened via `canStartHybrid` |
| delete count | n/a | `assistantLifecycle.ts:61-70` | already mode-neutral | none |
| UtilityScreen picker | step 3 | `UtilityScreen.svelte:380-402` (`bind:value` `:383`); `chosen` `:136-147`; mode radio `:369` | to build | step 5 |
| `hybridNoPersona` hint | n/a | `UtilityScreen.svelte:418-420` | changed | step 5 |
| Home chips | step 3 | `HomeHybrid.svelte:114-142`, `HomeUtility.svelte:110-133` | to build | step 6 |
| Manager detail | step 1 | `ManagerAssistantDetail.svelte:98-137`; start `:140-152` | to build | step 7 |
| Duplicate dialog | n/a | `ManagerDuplicateDialog.svelte:49-53` | to extend | add the persona line (MGR-R3) |

## Steps

**Stage A: engine (one coder, Opus).**

1. **Persona.**
   - `assistantModel.ts` gets the field, the view and the reader. Absent reads `''`. A non-string value reads `null` and is shown as unreadable, never used.
   - `hybridPersona.ts` gains `sendPersonaOf(view: AssistantView | undefined, preset)` (E10). It returns the assistant persona when `view` is defined and its persona is a string with `trim() !== ''`. Otherwise it returns `personaOf(preset)`, which covers every unbound chat (`assistant === undefined` at `:1183`). The persona is sent as written. `canStartHybrid` uses it.
   - On main, `prepareSend:1218` becomes `mode === 'hybrid' ? sendPersonaOf(assistant, found) : ''`. Delegated sub-tasks read `preset.persona` (`:1654`).
   - `assistantStore.ts` gains `setAssistantPersona(id, text)`.
     - It has the same refusals as the other edits.
     - It also refuses `'unreadable'` when the stored `persona` key is present and not a string (MC-350).
     - A blank `text` deletes the key; any other text is stored as typed.
   - `duplicateAssistant` copies `persona` only when it is a string.
   - Update the doc lists at `assistantStore.ts:112-115` and `assistantModel.ts:4-11`.
2. **Gate lift.**
   - Apply each site-table row, including the MC-13551 `setUtilityMode` rule and the workspace-pick row.
   - Fix the Hybrid-only doc comments: `:400`, `:405-407`, `:1112-1116`, `:2062-2065`, `:2308-2309`, `conversationModel.ts:104, 109`, `conversationStore.ts:229` and `workspaceConfig.ts:1415-1419`.
3. **MC-13550.** The three items under "Ruling applied".
4. **Rewrite the existing tests that encode the old rule.** Never delete one silently. Each flips and is listed in the PR with its old and new assertion:
   - `assistantBinding.svelte.test.ts:129-137` (M16) and `:187-195`.
   - `hybridMemorySend.svelte.test.ts:217` and `:279`.
   - `memoryEligibility.test.ts:89` and `:172`: split each into an unbound Utility row (excluded) and a bound one (eligible).
   - `memorySources.svelte.test.ts:59` (seed binds `A` at `:28`): split the same way.
   - `homeHybrid.test.ts:117`.
   - `assistantManage.svelte.test.ts:284`.

**Stage B: minimal UI** (rule of 2026-12-19: existing components and tokens, no restyle, no new theme part).

5. **Picker** (MC-13373, base step 3). This replaces the `SelectInput` contents at `UtilityScreen.svelte:383-391`.
   - Two `<optgroup>`s: "Assistants", then "Presets". Assistant option values carry a prefix local to the component; it is never stored.
   - **Shown value and handler.** The select drops `bind:value` and takes `value={shown}` plus its own `onchange`. That handler is the only UI writer of the selection and the binding.
     - `shown` is the assistant's option while `utilityConversation.assistantId !== null`. Otherwise it is `utilitySelection.presetId`.
     - **Decoding (E8).** The handler tests the assistant prefix first. Its preset branch writes only a value that names an existing `taskPresets` id. A preset id that happens to start with the prefix is never read as an assistant, and nothing unlisted is written.
     - **Assistant pick.** Calls `setUtilityAssistant(id)`. On success it sets `utilitySelection.presetId` to that assistant's `presetId`, never the option value.
     - **Preset pick.** Calls `setUtilityAssistant(null)` first, then sets the selection.
       - That call returns true when the chat is already unbound, locked or not (`:410-411`), so A26 holds.
       - The handler adds no lock check of its own.
     - **Refusal (E7).** On any refusal, the handler sets `event.currentTarget.value = shown`.
       - Svelte keeps a child's write to an unbound prop as a local override until the parent's value changes (`svelte` 5.57.3 `props.js:388-414`; `SelectInput.svelte:18`).
       - Without the reset, the select would keep showing the refused pick.
   - **Screen readiness reads the binding.** The derived `chosen` (`:136`) is the bound assistant's current preset while bound, else the selection's preset. `chosenProblems`, `canRun`, `hybridNoPersona` and `personaHybridOnly` follow it.
   - **Enabling.**
     - Assistant options are enabled only while the chat is unlocked and `assistantAcceptsWork(id)` holds (E7).
     - In Hybrid, an assistant that fails `canStartHybrid` is also disabled (MGR-R6, MC-13551).
     - Bound and locked: preset options are disabled (R-g).
     - Unbound and locked: preset options stay enabled.
   - **Hints.**
     - `hybridNoPersona` shows in Hybrid when `sendPersonaOf` gives a blank.
     - `personaHybridOnly` shows in Utility when it gives a non-blank.
   - **MC-13551 notice (E9).** `setUtilityMode` returns only a boolean. The mode radio's `onchange` (`:369`) therefore compares `utilityConversation.assistantId` before and after the call. When an id became `null`, it sets the screen notice to `startHybridNeedsPersona`. Quick Chat's `setUtilityMode('hybrid')` (`hybridEntry.ts:59`) unbinds without a notice, consistent with MGR-R9 ("opens unbound").
6. **Home chips.**
   - Assistant chips in both modes, using the existing `chipClass` and `data-part="home-quick-start"`. No new part (MC-3638).
   - A Hybrid chip that fails `canStartHybrid` is disabled with `startHybridNeedsPersona`.
   - A Utility chip calls `startUtilityConversation({ assistantId })`.
7. **Manager.**
   - A persona `TextAreaInput` below the preset select, with `assistantPersonaHelp`.
   - An unreadable stored value shows `utility.editor.personaUnreadable`, with the field disabled.
   - The Utility Start button opens through step 2.
   - The duplicate dialog adds `duplicateKeepsPersona` when the source has a persona.

## Invariants and compatibility

- **Persona key** (`UtilityAssistantRecord.persona?`). A new optional key, so no migration (MC-350, MC-13376).
  - Absent reads `''`, which is today's send.
  - A non-string value is never sent and never rewritten:
    - the raw spreads keep it (`assistantStore.ts:83, 108, 150`);
    - `setAssistantPersona` refuses to overwrite it.
  - An older build keeps the key.
  - `.rtb` and the store2 import clone it whole (`importTree.ts:343-346`).
  - `.bin` leaves assistants out with a named warning (MC-774; `backuplocal.ts:417`, `binLeaveOut.ts:149-150`).
- **Binding key** (`ConversationRecord.assistantId` on a Utility record).
  - Same key and same builder as Hybrid (`conversationStore.ts:220-234`).
  - No Utility record holds it today (`:1155`, `:1173`, `:473`), so there is nothing to migrate.
  - An unreadable binding, or one whose assistant is gone, opens read-only `'assistant'`.
  - Downgrade is outside MC-350. An older build opens such a record unbound and keeps the key (`conversationModel.ts:106`).
- **Locked stays locked** (`:413`, `:467`). The binding is written once with the record. While a chat is bound, the selection follows only the binding: the engine (F1 row) and the screen (`chosen`) both enforce this.
- **Persona at send is Hybrid-only.** Summaries carry no persona (`:2147`; `m2:` `{ kind: 'none' }`).
- **Quick Chat and startup resume** stay Hybrid.
- **Upstream** (MC-175, MC-223): no upstream-visible data change and no upstream port, so the triage rule (MC-2341, MC-2976, MC-4470) does not apply.

## Security boundary (what a bound Utility run reaches after M4)

- **Preset and pin.**
  - The run uses the assistant's preset (`prepareSend:1187-1189`; `compactionPresetId:2066-2073`).
  - With M2 merged, every send, follow-up, sub-task and Compact now goes through `resolvePresetCopy` and `requestWithPreset` (T4.17).
  - A gone or deleting assistant refuses (`:1184`, `:1424`; in Compact now, `effectiveId === null`).
  - The screen shows and checks the same preset (step 5). The select never stores a prefixed value (T4.16b).
- **Folder grants: none in M4.**
  - The scope is built without `grants` (`:1643`).
  - `applyTurnScope` is the only writer of grants (`turnScope.ts:46-57`).
  - Nothing in production calls `openFolderRun` (`folderGrants.ts:332`).
  - The grant gate keys on `GrantSubject` (`folderGrants.ts:25`), never on mode.
  - Once D2-1 opens runs, Utility and Hybrid get the same grants.
  - Today the only folder access is a workspace (`:1620-1634`, MC-13378). D1-3b refuses mixed runs.
- **Memory.**
  - Recall and memory sources follow the assistant's memory switch (MC-13550). A workspace chat never recalls and is never a source.
  - Keeping file text out of memory depends on `fileCtx`, whose writes belong to D2-1 (campaign map, O1-O8).
- **Interceptors.** Suppressed for every bound run: send, follow-ups, sub-tasks, and automatic and manual compaction. Unbound Utility is unchanged.
- **Approval cards** name the assistant (`askingRunLines`).

## M2 dependency

- **State of M2.** `origin/claude/m2` 7590ded81 is not on main.
  - It adds `resolvePresetCopy(db, presetId, persona: PresetPersona)` and `requestWithPreset`.
  - It leaves `prepareSend:1173-1189` and `compactionPresetId` upstream of the resolver.
  - In `UtilityScreen.svelte` it touches only the notice and compaction lines.
- **Built on main now:** steps 1-7 and every test except T4.17.
- **At the merge of M2 into claude/m4:**
  1. **`prepareSend:1206-1224`.** Keep M2's resolver. `PresetPersona` gains `{ kind: 'mode', mode, assistant?: AssistantView }`. The copy line becomes `persona.kind === 'mode' && persona.mode === 'hybrid' ? sendPersonaOf(persona.assistant, found) : ''`. The `{ kind: 'none' }` callers stay persona-free.
  2. **`compactUtilityNow:2128-2147`.** Keep M2's resolver. M4 adds only the `suppressesInterceptors` argument.
  3. **Tests.** Write T4.17, then rerun the M4 rows and M2's `presetPin*.test.ts`.
- **Order.** Gate 1 → stages A and B on main → M2 merges to main → merge main into claude/m4 → T4.17 → Gate 2. The PR opens only after T4.17 is red on the pre-M4 tree with M2 merged, and green after.

## Strings

Edit `en.ts`. The translator does the 7 other locales in the same PR, and localeParity must pass (MC-058).

**New**
- `utility.personaHybridOnly`: "Utility chats don't use a persona."
- `utility.manager.assistantPersonaHelp`: "Used only in Hybrid, in place of the preset's persona. Leave it empty to use the preset's persona. Sent exactly as written: {{user}}, {{char}} and other macros are not replaced."
- `utility.manager.duplicateKeepsPersona`: "The same persona"
- `homeAssistantsHeading`: "Assistants" (next to `homeHybridPersonaPresets`)

**Reused, no new key**
- `utility.editor.persona` (label)
- `utility.editor.personaUnreadable`
- `utility.manager.startHybridNeedsPersona` (the MC-13551 notice and the reason on a disabled chip)
- the optgroup labels `utility.manager.tabAssistants` and `tabPresets`, after the translator confirms they read correctly as group labels

**Reworded** (the meaning now covers both modes)
- `utility.hybridNoPresets`: "No presets yet. Create one to start."
- `utility.readOnlyAssistantGone`: "The assistant of this conversation no longer exists or can't be read, so it is read-only. Copy as Markdown and Save as .md still work."
- `utility.history.assistantGone`: "Its assistant no longer exists or can't be read, so it can only be opened to read."
- `utility.assistantDeleteConfirm`: `Delete the assistant "${name}"?`
- `utility.manager.startHybridNeedsPersona`: "Add a persona to this assistant or its preset to start a Hybrid chat."
- `utility.manager.startupResumeNeedsPersona`: "The default assistant and its preset have no persona, so the app opens as usual at launch."
- `settingsShellDataLeaveOutAssistants`, `settingsShellDataKindAssistants`, `backupAssistantsConfirm`: drop "Hybrid" only. These are backup strings, so the Gate 2 copy check goes to Opus.

**Removed:** `utility.manager.startAssistantHybridOnly`, from all 8 locales.

## Required tests

**Fixtures** are built like the real producer (MC-329):
- records with `newConversationRecord` or a real `sendUtility`
- assistants with `createAssistant`

**Base** is 24e49c2d1 unless a row says otherwise.

**Reproducers** are all **DESIGNED, NOT DEMONSTRATED**, and each must fail on its own assertion. Where the base would refuse during setup, set the binding as state, as `assistantBinding.svelte.test.ts:132` does.

**Mounted rows** use the real `UtilityScreen` and drive the real `<select>` with a `change` event.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T4.1 | A17 | reproducer | Utility `setUtilityAssistant(id)` is true. Base: false (`:413`). | `createAssistant` |
| T4.2 | A17 | reproducer | A bound Utility send uses the assistant's preset. Base: the argument preset (`:1173`). | two presets, real send |
| T4.3 | A17 | reproducer | `assistantId` is saved and the chat reopens bound; after a delete it is read-only `'assistant'`. Base: no key (`:1155`, `:1465`); opens writable (`:2310`). | real send |
| T4.4 | A18 | reproducer | Hybrid: assistant persona `A` beats preset persona `P`. Control row: unbound Hybrid sends `P` (`sendPersonaOf(undefined, ...)`, E10). Base: `P` in the bound row (`:1218`). | `setAssistantPersona` (raw spread at base) |
| T4.5 | A18 | guard (passes before and after) | Utility sends no persona, bound or not. | as T4.4 |
| T4.6 | A18 | guard (passes before and after) | Personas `''`, `'   '` and a non-string fall back to the preset persona. Rename, re-point and memory edits keep a non-string raw value. | raw record |
| T4.6b | MC-350 | unit (mutant-evidenced) | `setAssistantPersona` refuses `'unreadable'` and leaves a stored non-string `persona` unchanged. Base: the export is missing, so the base gives no red; the evidence is the mutant "write whatever is stored" (E11). | raw record |
| T4.7 | A19 | reproducer | An unlocked binding survives `setUtilityMode('utility')`, and survives `'hybrid'` when the assistant has a persona. Base: null (`:473`). | `createAssistant` |
| T4.7b | MC-13551 | guard (passes before and after) | An unlocked chat bound to an assistant with no persona on it or its preset: `setUtilityMode('hybrid')` unbinds and keeps `utilitySelection.presetId`. Passes at base through `:473`; the evidence is the mutants. | `createAssistant` |
| T4.8 | A19 | guard (passes before and after) | Locked: `setUtilityMode` is refused and nothing changes. | none |
| T4.9 | A17 | reproducer | `homeStartTargetExists('utility', { assistantId })` is true for an assistant with no persona. Base: false (`:40`). | store writers |
| T4.10 | A17 | reproducer | A Utility row bound to a gone id is noted `'assistant'`. Base: null (`homeHybrid.ts:29`). | `newConversationRecord` |
| T4.11 | A20 | reproducer | Duplicate copies a string `persona` and not a non-string one. Base: not copied (`assistantStore.ts:128-135`). | raw spread |
| T4.12 | A27 | guard (passes before and after) | Quick Chat binds a default whose preset has a persona. | existing harness |
| T4.12b | A27, MC-13540 | reproducer | Quick Chat binds a default whose persona is on the assistant only, and recalls under the switch. Base: unbound. | QuickChat harness, `hybridMemorySend` seeds |
| T4.13 | A18 | unit (diagnostic) | `personaHybridOnly` shows only in Utility, with a non-blank effective persona. | mounted `UtilityScreen` |
| T4.13b | MC-13551 | unit (diagnostic) | Mounted. In an unlocked chat bound to an assistant with no persona, clicking the Hybrid radio unbinds it, and the notice is `startHybridNeedsPersona`. Control: with an assistant that has a persona, the binding stays and there is no notice (E9). | mounted `UtilityScreen` |
| T4.14 | A23 | unit (diagnostic) | `canStartHybrid` and `managerStartState`: the assistant persona alone enables; neither persona disables, with the reason. `planStartupResume` plans with an assistant-only persona. | store |
| T4.15 | A26, S1 | guard (passes before and after, through `bind:value` at base) | Mounted, unbound and locked (one turn): change the select to `p2`, then send. The request uses `p2`. | mounted `UtilityScreen`, real send |
| T4.16 | A26, F1 | unit (diagnostic) | While bound, the select shows the assistant option. Bound and locked: preset options are disabled. Unbound and locked: preset options are enabled and assistant options disabled. In Hybrid, an assistant with no persona is disabled; an assistant being deleted is disabled in either mode. While bound, `chosen` is the assistant's current preset after a re-point. | mounted `UtilityScreen` |
| T4.16b | A17, S1 | unit (diagnostic; the evidence is the mutants) | Mounted, through the select. **(a)** Unbound and unlocked, pick the assistant option: `assistantId === id` and `utilitySelection.presetId === assistant.presetId`, with no prefix in it. **(b)** Bound and unlocked, pick preset `p3`: unbound, and the selection is `p3`. **(c)** A refused assistant pick (`markAssistantDeleting` after mount, fired as a change event): the binding and the selection are unchanged, and `select.value === shown`. | mounted `UtilityScreen`, `createAssistant` |
| T4.17 | A10b, A17 | reproducer; **base: 24e49c2d1 with M2 merged, before M4** | A bound Utility chat whose assistant's preset is pinned to conn-2, while the selected preset is unpinned on conn-1. Row 1: `sendUtility` goes to conn-2. Row 2: `compactUtilityNow` goes to conn-2. Base: conn-1 (`:1173`, `:2067`). | `createAssistant`, `addConnection`; as M2's `presetPin.svelte.test.ts` |
| T4.18 | MC-13550 | reproducer | A bound Utility ask with memory on and a source chat of the same assistant: the request carries the memory block. Base: no block (`:1119`, `:1173`). | `hybridMemorySend` harness, Utility `askAs` |
| T4.19 | MC-13550 | guard (passes before and after) | With memory off, the request is byte-identical to an unbound Utility send. | as T4.18 |
| T4.20 | MC-13550 | reproducer | `memoryScopeFor` returns a scope for bound Utility, and null with a workspace, unbound, with an unknown id or with memory off. Base: null for Utility. | `createAssistant` |
| T4.21 | MC-13550 | reproducer | A bound Utility record with no workspace: `classifyTurns` gives `'user'` and `'pre-assistant'`, and `memorySourceTurns` lists it, asked from either mode. Base: `'excluded'`. | `newConversationRecord({ mode: 'utility', assistantId })` |
| T4.22 | MC-13550 | guard (passes before and after) | Excluded: unbound Utility; an unreadable binding (`5`, `''`); bound Utility with a workspace. | as T4.21 |
| T4.23 | MC-13550 | reproducer | A bound Utility streamed send with no workspace reaches no body interceptor. Base: intercepted. | `hybridSendChannel` harness, binding set as state |
| T4.24 | MC-13550 | guard (passes before and after) | Unbound Utility with no workspace is intercepted (`hybridSendChannel.test.ts:204`). | existing |
| T4.25 | MC-13550 | reproducer | Compact now on a bound Utility chat reaches no interceptor, and its summary `staticModel` is the assistant preset's model. Control: unbound Compact now is intercepted. Base: intercepted, and the summary runs on the selection's model (`:2067`, `:2165`). | compaction harness, interceptor spy, two models |
| T4.26 | A17 | reproducer | The approval-card lines of a bound Utility run name the assistant. Base: no such line (`:654`). | `toolLoop.conversation.label` |
| T4.27 | A17 | reproducer | `managerStartState('utility', { assistantId })` is enabled for an assistant with no persona. Base: `startAssistantHybridOnly`. | store |
| T4.28 | security | guard (passes before and after) | A bound Utility run sets no `toolLoop.grants`. | `vi.spyOn` on `applyTurnScope` |
| T4.29 | MC-350 | guard (passes before and after) | `persona` and an unknown assistant key survive the store2 import clone. | `importTree` request |
| T4.30 | F1 | reproducer | Empty chats bound (as state) to an assistant on `p2`; `pickUtilityWorkspace(w)`, where workspace `w` remembers `p1`, leaves the selection at `p2`. Row 1: Utility. Row 2: Hybrid with an assistant-only persona. Controls: unbound Utility applies `p1`; unbound Hybrid on a persona preset keeps it (`:1426`). Base: rows 1-2 become `p1`. | `workspaceConfig.test.ts` / `pickUtilityWorkspace` |

## Mutants to kill

The base-plan M4 rows stand: T4.5, T4.6, T4.7, T4.8, T4.3, T4.17 row 2, T4.14, T4.16, and "duplicate copies every key". New rows:

| Mutant | Must fail |
|---|---|
| `memoryScopeFor` keeps `mode !== 'hybrid'` | T4.18, T4.20 |
| `memoryScopeFor` drops `memory === true` | T4.19, `hybridMemorySend:266` |
| eligibility drops the mode test entirely | T4.22 (unbound Utility) |
| eligibility uses `kind !== 'none'` | T4.22 (unreadable binding) |
| eligibility stays Hybrid-only | T4.21 |
| `suppressesInterceptors` ignores `assistantId` | T4.23 |
| `suppressesInterceptors` always true | T4.24 |
| Compact now passes null as the binding | T4.25 |
| `compactionPresetId` keeps the mode gate | T4.25 (`staticModel`), T4.17 row 2 |
| `askingRunLines` keeps the mode gate | T4.26 |
| `managerStart` keeps the Utility refusal | T4.27 |
| `homeStartTargetExists` keeps `canStartHybrid` in Utility | T4.9 |
| `noteOf` keeps the mode test | T4.10 |
| `prepareSend` keeps the mode gate | T4.2, T4.18, T4.23 |
| `sendPersonaOf` uses `!== ''` | T4.6 (whitespace row) |
| `sendPersonaOf` ignores the assistant persona | T4.4 |
| `canStartHybrid` ignores the assistant persona | T4.12b, T4.14, T4.7 (persona row) |
| duplicate copies a non-string persona | T4.11 |
| `setAssistantPersona` writes whatever is stored | T4.6b |
| `setUtilityMode` always keeps the binding | T4.7b, T4.13b |
| `setUtilityMode` always clears it (base behaviour) | T4.7, T4.13b (control) |
| `setUtilityMode` unbinds but resets the selection | T4.7b |
| `applyWorkspacePreset` ignores `bound` | T4.30 rows 1-2 |
| `bound` treated as always true | T4.30 (unbound Utility control) |
| the select keeps `bind:value` (shows the preset while bound) | T4.16 |
| preset options enabled while bound and locked | T4.16 |
| the handler writes the raw option value into `utilitySelection.presetId` (S1) | T4.16b(a) |
| the handler returns early while locked (S1) | T4.15 |
| a preset pick does not call `setUtilityAssistant(null)` (S1) | T4.16b(b) |
| no `value = shown` reset on refusal (E7) | T4.16b(c) |
| assistant options ignore `assistantAcceptsWork` (E7) | T4.16 (deleting row) |
| the radio shows no notice after an MC-13551 unbind (E9) | T4.13b |

Mutants run in scratch copies outside the repository (`gates.md`).

## Risks

- **R1 (security, D2-1).** `fileCtx` has no writer yet. After D2-1, text read through a grant in a bound chat with no workspace, Utility included, becomes a memory source unless D2-1 marks those turns in both modes.
- **R2.** Rewritten tests could hide a regression. The PR lists each rewrite with its old and new assertion: `assistantBinding` ×2, `hybridMemorySend` ×2, `memoryEligibility` ×2, `memorySources:59`, `homeHybrid:117`, `assistantManage:284`.
- **R3 (merge).** The M2 merge hits two hunks. The persona moves into the resolver.
- **R4 (scope).** The Home chips (step 6) are the first thing to cut if the 2026-12-19 UI rule is read strictly.
- **R5.** Selection drift is closed in the engine (F1 row), on the screen (`chosen`) and in the select handler (T4.16b). The engine stays the authority (`:1187-1189`, `:2066-2073`).

## Open product questions

None. OQ-1 was settled by MC-13551, option (a).

## Open items (orchestrator)

- MC-13540 is quoted from the brief only and is not on main; its text is INHERITED.
- Pass R1 to D2-1: the `fileCtx` writes must cover bound Utility runs.
- Gate 1 round 3: `opus-reviewer`, delta only (S1 and E7-E11). Senior-advisor challenge as the base plan recommends.

## Revision log

- **Rev 0** (2026-12-19). First delta plan; OQ-1 open.
- **Rev 1** (2026-12-19, after Gate 1 round 1 [REJECT]).
  - OQ-1 settled by MC-13551.
  - F1: added the workspace-pick row, the select's shown value and handler, `chosen` reading the binding, T4.30 and its mutants.
  - Applied E1-E6.
- **Rev 2** (2026-12-19, after Gate 1 round 2 [REJECT]).
  - This is the second consecutive substantive reject. The mechanism was reconsidered and stays: S1 is a test-coverage gap on the select handler, not a design flaw. The reviewer confirms no new defect in the changed contracts. The only behaviour change is that the handler now spells out the reset on refusal, the `assistantAcceptsWork` enabling check and the prefix decoding.
  - S1: T4.15 drives the mounted select; added T4.16b rows a-c and three mutants.
  - Applied E7-E11: the refusal reset and the deleting-assistant enabling check (E7), prefix-first decoding (E8), the radio notice mechanism with T4.13b (E9), the `sendPersonaOf` signature with an unbound control row in T4.4 (E10), and the T4.6b label (E11).

## Finding dispositions (Gate 1 round 1)

- **F1 (SUBSTANTIVE): ADDRESSED** in revision 1. The round 2 report confirms it CLOSED.
- **E1-E6: ADDRESSED** in revision 1. The round 2 report confirms all of them CLOSED.

## Finding dispositions (Gate 1 round 2)

- **S1 (SUBSTANTIVE): ADDRESSED.**
  - T4.15 now drives the mounted select (unbound, locked, change to `p2`, send). It stays a guard, because at base `bind:value` passes it.
  - New T4.16b covers (a) an assistant pick storing the assistant's `presetId`, never the option value, (b) a preset pick in a bound, unlocked chat unbinding, and (c) a refused pick leaving the binding, the selection and `select.value` unchanged.
  - Three mutants added as proposed: raw value → T4.16b(a); lock early-return → T4.15; no unbind → T4.16b(b).
  - Source check: `setUtilityAssistant(null)` returns true when already null (`:410-411`), so the preset branch is not refused while unbound and locked.
- **E7: ADDRESSED.** Confirmed that `SelectInput.svelte:18` uses `bind:value` on a `$bindable` prop. The handler resets `event.currentTarget.value = shown` on any refusal, and assistant options require `assistantAcceptsWork(id)`. T4.16b(c), the T4.16 deleting row and two mutants cover this. I did not open the Svelte `props.js` lines myself and rely on the reviewer's citation.
- **E8: ADDRESSED.** Step 5 tests the assistant prefix first and writes only an existing preset id.
- **E9: ADDRESSED.** The radio `onchange` compares the binding before and after, and T4.13b plus a mutant cover it. Quick Chat's silent unbind matches MGR-R9.
- **E10: ADDRESSED.** The signature is `sendPersonaOf(view: AssistantView | undefined, preset)`, and T4.4 has an unbound Hybrid control row.
- **E11: ADDRESSED.** T4.6b is labelled "unit (mutant-evidenced)".

## Premises

- **REOPENED:**
  - every current-code citation above
  - `SelectInput.svelte:18-51`
  - `workspacePick.ts:1-30`, `WorkspacePicker.svelte:16-30`, `workspaceConfig.ts:1399-1434`
  - `memorySources.svelte.test.ts:25-31, 55-62`
  - `startupResume.ts:123`
  - `utilityConversation.svelte.ts:409-421, 909-924`
  - the M2 hunks (`git diff 24e49c2d1...origin/claude/m2`)
  - the D1-3b handoff
  - `memorySources.ts`, `turnScope.ts`, `subRun.ts`, `importTree.ts:343-346`
  - the `en.ts` keys
  - `Agents/mc/m4.md`
- **INHERITED from the Gate 1 round 2 report:** Svelte 5.57.3 `props.js:388-414`, the unbound-prop override.
- **INHERITED from the base plan:** the A-rows, R-g, the tier and route, and the size (about 27 files).
- **INHERITED from the brief:** the text of MC-13540 and the 2026-12-19 UI rule.

Artifacts: this file and scratch `%TEMP%\risu-b715\m4\m2-uc.diff`. No repository file was written.

## Gate 1 outcome

| Round | Reviewer | Verdict | Disposition |
|---|---|---|---|
| 1 | fresh opus-reviewer | [REJECT] F1 (workspace pick in a bound chat); E1-E6 | revision 1 |
| 2 | fresh opus-reviewer (retry after a container restart lost the first run) | [REJECT] S1 (no test of the select handler's writes); E7-E11 | revision 2; mechanism reconsidered at the second reject and kept (test coverage only) |
| 3 | fresh opus-reviewer, delta | [EDITORIAL] N1, N2 | applied below; Gate 1 passed, no further round |

**Round 3 editorial corrections (binding on the coder; they override step 5 and T4.16/T4.16b where they differ):**
- **N1.** The Utility select uses a Svelte function binding, `bind:value={() => shown, pick}`. `pick(value)` holds the decode (assistant prefix first) and the assistant and preset logic. `onchange` only resets `currentTarget.value = shown` when the value differs. T4.16b(c) asserts `select.value === shown` after `flushSync`, a tick and a timer, the way the repository's mounted tests flush (the reviewer's executed table: the plain `value={shown}` shape reverts to the refused option after the flush).
- **N2.** `assistantAcceptsWork` reads a non-reactive module `Set`, so the option's enabled state is computed at render. The T4.16 "being deleted" row marks the assistant with `markAssistantDeleting` before mount, in a Utility-mode row, so its mutant is killed.
- Report: `%TEMP%\risu-b715\m4\g1-r3.md`.
