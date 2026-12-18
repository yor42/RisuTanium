# SIZING: #2274 Assistants & presets manager for Utility and Hybrid (Tier 2, design only)

Date 2026-12-18. Base: `origin/main` 4ccf23932 (worktree `.claude/worktrees/mgr`). In-flight work read: PR #2275 (B1a, branch `claude/b1a`, 36 files). Sources: two read-only investigator reports (scratch, `%TEMP%\risu-b715\mgr\inv-a.md` and `inv-b.md`) and the session's own reads named below. Decisions: MC-13370 to MC-13374 (maintainer direction) and MC-13375 to MC-13379 (maintainer rulings), all in `Agents/mc/mgr.md`. Line numbers are at the base commit.

**Tier: 2.** Persisted format (new optional fields on the preset and assistant records), a security-relevant gate (which chats may bind an assistant, and so which folder grants and memory a chat reaches), the delete lifecycle UI, and a new top-level surface with a new theme area.

## 1. Trigger and decisions

Maintainer direction (MC-13370 to MC-13374): presets and assistants get a standalone manager, separate from starting a chat; a preset is the base unit (a saved full setup); an assistant is preset plus memory plus folder grants and is one record for Utility and Hybrid; New Chat only picks; B1c's UI and the A3 default-assistant switch land in the manager. Rulings after sizing (MC-13375 to MC-13379): preset stores a connection reference and its own sampler values with global fallback; the assistant's own persona overrides the preset's; "initial chat" means an empty chat with the composer (no first-message field); workspaces stay a per-chat pick beside assistant grants; the manager is its own full-screen surface; deleting an in-use preset warns with the names of the assistants that use it.

## 2. Load-bearing premises (observed at the base)

| # | Premise | Evidence |
|---|---|---|
| P1 | A preset is `TaskPreset {id, name, instructions, model, temperature?, maxTokens?, persona?}`, an open object whose unknown keys survive. No connection, no other sampler values, no tool or first-message fields. | `src/ts/process/utility/taskPreset.ts:6-26`; stored at `DBState.db.taskPresets` (`database.svelte.ts:961`) |
| P2 | Connection and other samplers come from global settings; the request passes only `staticModel`, `maxTokens`, `temperatureOverride`. | `utilityConversation.svelte.ts:1771-1780`; editor note `en.ts:6312` |
| P3 | Saved connections exist as `Connection {id, name, provider, key, keyWrapped?, url?, options?}` in `DBState.db.connections`. How a request picks among several connections of one provider was NOT traced. | `src/ts/connections/connections.ts:23-31`; `database.svelte.ts:907-909` |
| P4 | An assistant is `UtilityAssistantRecord {v:1, id, presetId, name?, memory?, [extra]}`; readable = v 1, string id and presetId, first occurrence. Max 100. Writers keep unknown keys. | `assistantModel.ts:23-32,63`; `assistantStore.ts` header |
| P5 | No UI creates, renames, re-points, duplicates, defaults or deletes an assistant: those writers have only test callers. | grep of `src` outside tests (both reports) |
| P6 | "Hybrid-only" is enforced at binding and consumption, not in the record: `setUtilityAssistant` refuses unless mode is hybrid; `setUtilityMode` clears the assistant on a mode change; `prepareSend` takes the assistant only in Hybrid; `homeStartTargetExists` requires hybrid for an assistant target. | `utilityConversation.svelte.ts:402-414,453-468,1100,1118,2182`; `workspacePick.ts:39` |
| P7 | Persona is sent only in Hybrid, from the preset. | `utilityConversation.svelte.ts:1163`; `taskPreset.ts:19-25` |
| P8 | A chat references its preset by id at send time; the saved record keeps only `{id, name}`. A bound chat's send uses the assistant's `presetId`. Deleting a preset makes the next send refuse `preset-gone`; no cascade; assistants and workspace configs keep a dangling id. | `utilityConversation.svelte.ts:1127-1155`; `conversationStore.ts:215-217`; `TaskPresetEditor.svelte:55-68`; `workspaceConfig.ts:57` |
| P9 | Assistant delete is `deleteAssistant(id, confirm)`: confirm with `assistantDeleteConfirmText`, then a synchronous invalidate stretch and ordered `remove` steps from a registry (grants 100 on main; B1a adds memory 200), then record removal. Conversations are never touched; bound ones become read-only. | `assistantLifecycle.ts:84,99-163`; `assistantDeleteSteps.ts:22-28`; `folderGrants.ts:369-405` |
| P10 | B1a's memory store is keyed by assistant id and has no mode gate (no `hybrid`/`mode` reference in `memoryEnable.ts` or `memoryStore.ts` on `origin/claude/b1a`). B1a's English strings say "assistant memory notes", not "Hybrid". | session read: `git show origin/claude/b1a:...` grep; `git diff origin/main...origin/claude/b1a -- src/lang/en.ts` |
| P11 | D1 folder grants are keyed by subject `{kind:'assistant'|'utility-task', id}`; `openFolderRun` has no non-test caller, so the send path still authorizes folders by workspace consent. | `folderGrants.ts:22-33,268`; `folderConsent.ts:457`; `utilityConversation.svelte.ts:79-97` |
| P12 | Workspaces (files, skills, MCP, hooks, deny rules, preferred preset) bind per chat, independent of the assistant; both lock together once a chat starts. | `workspaceConfig.ts:27,53-57`; `utilityConversation.svelte.ts:373-391,399-414` |
| P13 | Default assistant: `DBState.db.defaultUtilityAssistantId`; writers `setDefaultAssistant`/`clearDefaultAssistant` (no UI caller). The A3 switch shows only when Hybrid is visible and a default exists. Quick Chat binds the default to an empty Hybrid chat; startup resume uses it. | `assistantStore.ts:141-158`; `StartupResumeSwitch.svelte:18`; `hybridEntry.ts:53-68`; `startupResume.ts:65-129` |
| P14 | Pickers today: UtilityScreen preset select + inline "Edit presets" (TaskPresetEditor) + "Create persona preset"; landings `openPersonaPresetEditor`/`openTaskPresetEditor` (`landing='newPreset'`) from HomeHybrid/HomeUtility; Home chips (new, saved, workspace, preset); Plus sheet Hybrid item; Quick Chat (default assistant); startup resume (default assistant). No assistant picker anywhere. | `UtilityScreen.svelte:107-114,386-443`; `hybridEntry.ts:15,135-176,218-223`; `HomeHybrid.svelte:59-133`; `HomeUtility.svelte:57-129`; `PlusSheet.svelte:326` |
| P15 | A top-level surface is a store plus a branch in `App.svelte` (settings and studio pattern), a `covered` entry, a Back handler and lazy loading. A new themed surface needs a new `ScopedArea` (`areaParts.ts:12`), scope checks (`scope.ts`), a surface declaration and a guarded part-name list with its test. | `App.svelte:65,111-157,320-335`; `areaParts.ts:12,83-107` |
| P16 | Mobile: Studio is the existing list-and-detail editor with stack/drawer/wide by element width; Settings and Home use window width. No shared master-detail component. | `StudioScreen.svelte:85-98`; `studioLayout.ts`; `settingsNavigation.ts:11-15`; `homeLayout.ts:7-29` |
| P17 | Neither presets nor assistants nor workspaces travel in `.bin` (each is named in the leave-out warning first); full `.rtb` carries them; settings-only `.rtb` excludes assistants. MC-3370: Utility and Hybrid stay hidden on Node pages (`utilityVisible`). | `backuplocal.ts:355-357,407-411`; `binLeaveOut.ts`; `settingsFields.ts:206,218`; `utilityGate.ts:12-14` |

Not read (designer to trace before relying on it): the store2 codec and dirty tracking for `taskPresets` and `utilityAssistants` (`codec/split.ts`); how the request resolves a connection for a model; `applyWorkspacePreset` details; native grant semantics beyond the subject.

## 3. Mechanism and subsystems

1. **Preset record (format).** Add optional `connectionId` and sampler/thinking fields to `TaskPreset`; the request path applies the preset's values and falls back to global settings per field. Affects `taskPreset.ts`, the request call in `utilityConversation.svelte.ts`, and whatever resolves a connection (P3, untraced). Additive; no migration; `.bin` leave-out unchanged.
2. **Assistant record (format) and the mode gate.** Add optional persona fields to the assistant (MC-13376: overrides the preset's persona when non-empty, still sent only in Hybrid). Lift the Hybrid-only binding gate (P6) so Utility chats may bind an assistant (MC-13372); Utility still sends no persona. A bound chat's mode stays fixed once locked.
3. **Manager surface.** New full-screen surface (MC-13379): store, `App.svelte` branch, Back handler, lazy load, new theme area with its guarded part list; list and editor, one pane at a time on phone; entries from Home Utility/Hybrid, the drawer and New Chat's "Manage". Hidden wherever `utilityVisible` is false (MC-3370).
4. **Editors.** Preset editor (rehomes TaskPresetEditor's fields plus the MC-13375 fields); assistant editor (name, preset, persona, default, duplicate, delete, plus mount slots for B1c and later D1-4).
5. **Lifecycle UI.** Assistant delete through `deleteAssistant` with `assistantDeleteConfirmText` and the registry's describe lines (P9); refusal reasons surfaced (container, absent, unreadable, preset-gone, limit, deleting). Preset delete confirm names the assistants using it (MC-13379); afterwards those show "choose a preset".
6. **New Chat picks only (MC-13373, MC-13377).** Remove the inline editor from UtilityScreen and reroute the `newPreset` landings to the manager; New Chat and Home offer presets and assistants as picks; picking opens an empty chat with the composer.
7. **Default assistant** set/clear in the manager, which makes the A3 switch reachable (MC-12820, P13).
8. **Locales**: every new `en.ts` key with all 7 non-English locales in the same PR (MC-058).

## 4. Reconciliation with in-flight and planned work (MC-13372)

| Work | State | Effect of "one record for Utility and Hybrid" | Action |
|---|---|---|---|
| A1/A2 assistant records | merged | Record has no mode field (P4, P6); reused as is. | Only the binding/consumption gates change (subsystem 2). |
| B1a #2266, PR #2275 | open PR | Store keyed by assistant id, no mode gate (P10); copy is mode-neutral. | No change to B1a; can merge as is. Its delete step (200) appears in the manager's delete confirm through the registry. |
| B1b #2267 | filed | Planned as a "Hybrid adapter"; recall and writes would now also apply to Utility chats bound to an assistant. MC-13232 (unbound chats neither query nor feed memory) carries over to unbound Utility chats. MC-13231 (legacy unmarked Hybrid chats asked once) needs a reading for Utility chats, which are never bound today, so none is a legacy bound chat. | B1b's plan states recall is keyed by binding, not by mode. Flag to the B1b session; not a #2274 change. |
| B1c #2268 | design merged, implementation waits (MC-13360) | Its F6 minimum (list, detail, create, delete with confirm text, four slots) is the manager's assistant view. | The manager stage that ships the assistant list/detail satisfies section 1 of `Agents/stages/2268/PLAN.md`. |
| D1-2b #2248 | filed, no PR | Grants are subject-keyed (P11); `.bin` import consent clears are mode-neutral. | No change. |
| D1-3 (held) | not filed | Gate and binding: a bound Utility chat now resolves the assistant subject, not `utility-task`. CAMPAIGN-MAP's "Utility slice: no persistent assistant identity" is overturned by MC-13372. | D1-3's plan takes the bound-chat rule from the assistant binding, mode-neutral. Flag to lane A for the campaign map. |
| D1-4 | not filed | Per-assistant access manager UI. | Lands as a section of the manager's assistant view. BG-3 (opt-in control inside D1-4) follows. |
| A3 #2238 | closed | Switch hidden until a default exists. | Manager's default set/clear makes it reachable; no A3 code change. |
| MC-3370 | stands | Manager entries hidden on Node pages. | Same `utilityVisible` gate. |

## 5. Viable stages (smallest coherent first)

| Stage | Content | Depends on | Touches files other sessions own | Tier / critical contract |
|---|---|---|---|---|
| M1 surface + presets | Manager surface, theme area, preset list and editor (today's fields), preset delete warning, New Chat/Home pick only, `newPreset` landings rerouted, entries | none | `App.svelte`, `HomeHybrid.svelte` (PR #2272 homeq may touch it: check at start), `UtilityScreen.svelte`, `hybridEntry.ts` | 2 (new theme area is a pack contract; UI surface) |
| M2 preset connection + samplers | MC-13375 fields, request plumbing, editor fields | M1 (editor host) | `utilityConversation.svelte.ts` (request call) | 2, critical: save-format |
| M3 assistants view | Assistant list/detail/create/rename/re-point/duplicate/default/delete via `deleteAssistant`; B1c mount slots and the dialog host; refusal texts | M1 | none of B1a's files (uses registry only) | 2, critical: persisted lifecycle (delete UI must use the lifecycle, never `removeAssistantRecord`) |
| M4 one record for both modes | Assistant persona fields (MC-13376), lift the Hybrid-only binding gate, assistant picks in New Chat/Home for both modes, Quick Chat/startup resume unchanged in Hybrid | M3; after B1a merges | `utilityConversation.svelte.ts` (binding, send), `workspacePick.ts`, `hybridEntry.ts` | 2, critical: save-format and security-boundary (binding decides grants and memory reach) |
| then B1c-1..3 (#2268) | as designed | M3 | n/a | as #2268 |

M1 and M2 do not touch B1a's or D1-2b's files. M3 needs only the delete registry, which B1a extends without changing its interface. M4 changes who may bind; it should land after B1a merges and before B1b's plan is gated, so B1b designs against the mode-neutral binding.

## 6. Product decisions

Settled: MC-13370 to MC-13379. Remaining ambiguities go through the grilling step (MC-778) on the draft plan.
