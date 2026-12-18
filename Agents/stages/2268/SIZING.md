STATUS: COMPLETE (read-only; execution: none, source reading only)

# SIZING packet: #2268 Hybrid v2 B1c (UI for assistant cross-chat memory)

Investigator packet (native investigator, dispatch b1cdesign-size1), copied verbatim except one path typo fixed. Maintainer rulings taken after this packet: MC-13360 to MC-13363 (`Agents/mc/b1cdesign.md`); MC-13360 chose "Wait for F6", so the H2 recommendation below is superseded.

Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/b1cdesign, HEAD 62f014a5b (origin/main). B1a/B1b contract read from Agents/stages/2257/PLAN.md sections 1-5 and Agents/mc/b1design.md. All paths below are relative to the worktree.

## REFUTED PREMISES (read first)

1. There is NO user-facing surface that names, picks, creates, renames, sets-default or deletes a Hybrid assistant. CONFIRMED by:
   - `rg createAssistant|setDefaultAssistant|deleteAssistant|renameAssistant|assistantLabel` over src excluding tests: the only non-definition hits are inside `src/ts/process/utility/assistants/*` (assistantStore.ts:53,74,141; assistantLifecycle.ts:53,99). `deleteAssistant`, `createAssistant`, `setDefaultAssistant` and `assistantDeleteConfirmText` have zero non-test callers. 12 test files call them (assistantDelete.svelte.test.ts, StartupResumeSwitch.svelte.test.ts, ...).
   - The brief's "Hybrid chat header" shows no assistant: `src/lib/Utility/UtilityScreen.svelte:349-357` header is Back button + h1 title + `AllowanceChip` only. `getUtilityAssistant()` (utilityConversation.svelte.ts:394) has no UI consumer. The bound assistant is not displayed anywhere, only the read-only banner when it is gone (UtilityScreen.svelte:476-477).
   - Home (`src/lib/UI/Home/HomeHybrid.svelte:31`) uses `liveAssistants()` only to compute a Set of ids for the "assistant gone" note on rows. Home starts are by workspace chip or persona preset (HomeHybrid.svelte:111-129), never by assistant.
2. The only way a user-visible effect of an assistant exists today: `StartupResumeSwitch.svelte` (shown only when `defaultAssistant() !== undefined`, line 16-19) and `startupResume.ts` / `hybridEntry.ts:99-109` (bind by `assistantId`). So the only readers of a default assistant are the startup resume; there is no UI path that makes an assistant exist. On a real profile an assistant can exist only via `.bin`/`.rtb` import or a future UI (F6, unfiled). TODO(evidence): no other creation path found; rerun `rg "utilityAssistants"` if a PR lands first.
3. "Hybrid chat header menu for the bound assistant" does not exist as a menu. No dropdown/kebab exists in UtilityScreen header; controls are inline toggle buttons (`editing`, `managing`, `historyOpen`, UtilityScreen.svelte:405,412,446) that reveal inline panels.
4. Consequence: B1c cannot "put a switch on an assistant row"; it must either host a minimal assistant list itself or wait for F6. This is the main scope decision for the maintainer (see section 8, Decision D1).

## 1. Existing surfaces and candidate hosts

Where an assistant appears in UI today (complete list from `rg -il assistant` over src/lib excluding unrelated Iris/HypaV3/Studio hits; assistant-related are these):
| Surface | File:line | What |
|---|---|---|
| Startup resume switch (Settings > Display view, index 3) | `src/lib/SettingsShell/SettingsShellPage.svelte:148` mounts `StartupResumeSwitch.svelte`; visibility gate `StartupResumeSwitch.svelte:16-19` | device pref, no assistant name shown |
| Home recent rows note | `HomeHybrid.svelte:91-92`, `homeHybrid.ts:25-33` | "assistant gone" text only |
| Hybrid screen read-only banner | `UtilityScreen.svelte:476-477` | assistant deleted/unreadable |
| Entry binding (no picker) | `hybridEntry.ts:59,99-109`, `workspacePick.ts:36-40`, `utilityConversation.svelte.ts:402` (`setUtilityAssistant`) | programmatic only; sole caller is `startupResume.ts:74` |
| Delete confirmation text | `assistantLifecycle.ts:84-97` (`assistantDeleteConfirmText`) | composed text, no renderer today |

Label helper exists: `assistantLabel(view)` (assistantLifecycle.ts:53-59: own name, else preset name, else `#index+1`). Note it lives in assistantLifecycle.ts which imports UC (line 5), so a Svelte component importing it pulls the Utility graph; `memoryLifecycle.ts` is deliberately kept off that import (PLAN section 2 B1a item 4).

Candidate hosts for a per-assistant memory switch plus notes manager:
- H1: Inline panel in `UtilityScreen.svelte` (the existing toggle-reveals-panel pattern, lines 405-455; e.g. next to `BuiltinToolsToggle`/`ConversationLimits`, which sit inside `{#if historyOpen}` at 451-455). Pros: same pattern as WorkspaceManager/TaskPresetEditor, no new route, theme tokens `text-textcolor`, `border-darkborderc` used there; the engine already knows the bound assistant (`utilityConversation.assistantId`, UC:162). Cons: shows only the assistant of the OPEN conversation, only once bound (binding locks at first send, UC:402-414); an unbound/new chat has no assistant so there is nothing to manage; UtilityScreen.svelte is 592 lines already; reaching it when no chat is bound is impossible, so notes of an assistant with no open chat are unreachable.
- H2: Settings shell page/section (new view or a section in an existing page). Pros: can list all assistants (`readAssistants(DBState.db.utilityAssistants)`), independent of an open chat, hosts a notes manager for any assistant, the `StartupResumeSwitch` precedent is exactly a Hybrid-assistant control mounted in the Display view (SettingsShellPage.svelte:146-149), consistent with the dormant-until-UI ruling MC-13264. Cons: no existing "assistants" page; adding a view needs `SettingsViewId`/`PAGES` edits (src/ts/settingsShell/settingsPages.ts:8-63) plus `current === N` branch (SettingsShellPage.svelte:140-172) plus label key in en.ts and 7 locales; per-assistant rows are not supported by the SettingsItem registry (see section 3), so it must be a bespoke component, not registry rows. Note: StartupResumeSwitch is NOT in the settings search index (grep: appears only in lang files, launchTarget.ts, startupResume*.ts, SettingsShellPage.svelte, areaParts.ts), so a bespoke component loses search unless the owning page adds `ownedIds`.
- H3: Bottom sheet/inline card in the manner of `LibrarySheet.svelte`/`McpServerSheet.svelte` (113 lines; props `workspaceId`, `onclose`; `role=status` notice; hosted inside `WorkspaceManager.svelte:885,899`). Pros: a ready template for refusal notice and list rows. Cons: those are inline cards, not overlays; they need a host (H1 or H2).
- H4: Home card. HomeHybrid has no assistant section (HomeHybrid.svelte:109-130 lists only workspaces and personas). Cons: Home is a launch surface, not management; would add an assistants group the product has not decided.
Smallest honest option (labelled opinion, not a decision): H2, a single Hybrid-assistants section in the Display view directly under `StartupResumeSwitch` or a new "Hybrid assistants" view, because it can reach every assistant and does not depend on an open bound chat. If the maintainer wants no new assistant list, H1 is smaller but manages only the open chat's assistant. Either choice leaves F6 (create/rename/delete/default UI) unfiled; B1c should not absorb F6.

## 2. Reusable primitives (file, how used)

- Confirm/choice dialogs:
  - `PatternWarning.svelte` (src/lib/Nexus/pattern/): sheet with `severity` notice|caution|confirm|danger|blocked; answers `'confirm'|'secondary'|'cancel'` (patternWarning.ts:7), up to 3 consequences visible (VISIBLE_CONSEQUENCES, :40), optional `ack` checkbox, `trigger` for focus return, `background` array for inert. Used by `ModeVisibilityConfirm.svelte` (Back handler via `registerBackHandler(backCloseHandler(...))`, lines 37-41), `ChatShell/ChatDeleteConfirm.svelte` (39 lines), `ConnectionsShellPage`, `data/LeaveOutSheet`. It maps directly to the legacy-chat question: primary=include, secondary=exclude, cancel=dismiss (MC-13262). Mount it outside the scroll column (ModeVisibilityConfirm.svelte:10-13 comment: dialog layer is fixed). `data-part-critical` rule applies to dialogs about data (THEMING.md rule 3).
  - Imperative alerts in `src/ts/alert.ts`: `alertConfirm(msg, {signal, ownScheme, stillWanted})` yes/no (alert.ts:510-517), `alertSelect(items, display?, {cancel})` returns a string (369-380; usable for 3 answers but string-matched), `alertToast(msg)` info toast (455-460, de-duplicates identical visible toasts), `alertError`, `alertNormal`. Utility code calls `alertConfirm` for history delete (ConversationHistory.svelte:91,99,104) and the Hybrid screen imports `alertConfirm, alertToast` (UtilityScreen.svelte:32).
  - The `ask` seam of `enableAssistantMemory` is injected, so either PatternWarning (component host) or `alertSelect` can back it; PatternWarning is the existing design-system dialog (focus management in patternFocus.ts; tests PatternWarning.svelte.test.ts).
- Switch/toggle: `CheckInput.svelte` (src/lib/UI/GUI/; props `check`, `onChange`, `name`, `label`, `grayText`; used by `BuiltinToolsToggle.svelte:10`); `StartupResumeSwitch.svelte:30-43` is a hand-built `role="switch"` button with `aria-checked`, `aria-describedby` help and `--settings-*` tokens (the Settings-shell idiom); `SegmentedControl.svelte`, `SliderInput.svelte`, `NumberInput.svelte` exist in src/lib/UI/GUI for the recall count (1..32).
- Lists/search: `ConversationHistory.svelte` (166 lines; `SelectInput` filter, row list, per-row delete via `alertConfirm`); `McpServerSheet.svelte` rows `<li class="... border-darkborderc">` with `data-testid`. No generic searchable-list component found; the notes manager (max 500 readable notes) has no existing virtualized/searchable list to reuse, so a plain list or filter input must be written.
- Inline editors: `TaskPresetEditor.svelte`, `McpServerEditor.svelte` (524 lines), `TextAreaInput.svelte`, `TextInput.svelte` (src/lib/UI/GUI).
- Refusal surface: pattern is an inline `role="alert"` (damaged/refusal, ScriptApprovalDialog.svelte:120, UtilityScreen.svelte:429) or `role="status"` notice string state (McpServerSheet.svelte:26,55,67-69 maps a writer's refusal reason to text through a `refusalText(reason)` function). B1a's reasons `container|absent|limit|deleting|unreadable` plug straight into that shape.
- Back handling: `backHandlers.ts` `registerBackHandler(backCloseHandler({isOpen, snapshot, close}))` (ModeVisibilityConfirm.svelte:37; UtilityScreen imports at line 70).

## 3. SettingsShell structure

- Pages: `src/ts/settingsShell/settingsPages.ts:31-63` const `PAGES` of 12 pages (`models, connections, features, display, input, language, personas, extensions, data, shortcuts, statistics, advanced`), each with views holding a `legacyIndex`; `SettingsViewId`/`SettingsPageId` are closed unions (lines 4-10). `SettingsShellPage.svelte:140-172` is an if-chain on `current` (legacy index), mapping to page components; `LEGACY_VIEWS` Set (:45) marks legacy-drawn views.
- Native pages (Display/Input/Language/Advanced) are built from `ShellSection[]` of rows (`src/ts/setting/shellSections.ts:17-56`): row kinds `setting` (a legacy `SettingItem` + dim/hint), `shell` (component by id, `ownedIds` so search still finds inner rows), `jump`. Search index: `settingsSearch.ts`, `settingsSearchSources.ts`, guards `shellPagesCoverage.test.ts`, `settingLabelKeys.test.ts`.
- Per-assistant rows: the registry rows are static items keyed by an id and bound to a `Database` field via SettingContext; they cannot enumerate a dynamic per-assistant list. A `shell` component row (`condition: ctx => ...`) can render a dynamic list by itself (e.g. ShellComponentRow with `ownedIds`). `StartupResumeSwitch` bypasses the registry entirely (mounted directly at SettingsShellPage.svelte:148). Either approach is viable; the bespoke mount has less test surface (no coverage guards) but is not searchable.
- Adding a whole new page/view requires: PAGES entry, label key (`settingsShellPage*`), an index branch, nav tests (SettingsShell.nav.svelte.test.ts, SettingsShell.views.svelte.test.ts), and coverage tests.

## 4. Theme and UI-S conventions

- docs/design/THEMING.md "Rules for every mockup" (lines 7-13): tokens only (no literal color/size except 0, 1px hairlines, percentages), stable `data-part="<area>-<name>"` names, critical surfaces (data-loss warnings, restore/export dialogs, permission dialogs) mark `data-part-critical` and take tokens only, reduced-effects fallbacks, behaviour independent of pack layout (focus order, roles, labels).
- Utility screens use Tailwind tokens from src/styles.css (`text-textcolor`, `text-textcolor2`, `border-darkborderc`, `bg-bgcolor`, `bg-darkbg`, `text-draculared`, `risu-focus-ring`; e.g. McpServerSheet.svelte:59-68, ScriptApprovalDialog.svelte:79,130) with `min-h-11` touch targets; Settings shell uses `--settings-*` variables (StartupResumeSwitch.svelte:33-46); Home uses `--home-*`. Pick the family of the host surface.
- Do not touch `colorscheme.ts` for this work (AGENTS.md).
- Copy rules: docs/workflow/ui-copy.md defers to the `ui-copy` skill (MC-5574..5576, MC-5602); in scope are labels, hints, empty states, toasts, confirms, aria labels. MC-13261 note says the legacy dialog wording is "settled in B1c copy". Korean ownership is the translator's (ui-copy.md:13-17).

## 5. Locale mechanics

- Add keys to `src/lang/en.ts` (7452 lines; Hybrid copy lives under `language.utility.*`, e.g. `assistantDeleteConfirm` at en.ts:6231-6233; Settings strings are top-level `settingsShell*`, e.g. `settingsShellStartupResume` at :176-177). Non-English locales: 7 files, `cn.ts de.ts es.ts ja.ts ko.ts vi.ts zh-Hant.ts` (src/lang listing). `src/lang/localeParity.test.ts:72` ("every locale mirrors the English locale structure") must pass in the same PR (MC-058: translator role writes strings; preserve interpolation function signatures and maintainer edits). Other string guards in src/lang: `hybridCopy.test.ts`, `conversationStrings.test.ts`, `pluralCounts.test.ts` (counts), `fill.ts` (`fillLang`).
- B1a already adds 4 en keys (leave-out summary, kind label, backup confirm, `assistantDeleteMemoryLine`); B1c adds its own keys after B1a merges, so en.ts + 7 locales are a serialization file for B1c just as for B1a.

## 6. Test patterns

- Svelte component tests: vitest + jsdom + Svelte `mount/unmount/flushSync`, no testing-library. Header `// @vitest-environment jsdom`, `import { flushSync, mount, unmount } from 'svelte'`, `vi.mock` blocks, DBState seeding, `resetPageStorageModeForTests`, `resetBackHandlersForTests` (StartupResumeSwitch.svelte.test.ts:1-30; UtilityScreen.header.svelte.test.ts:1-67). Naming `<Component>.<topic>.svelte.test.ts` beside the component (src/lib/Utility, src/lib/SettingsShell; `*.formControlNames.svelte.test.ts`, `*.valueNames.svelte.test.ts` guard control names). Pure/engine tests in `src/lib/Utility/tests/` and `src/ts/process/utility/tests/`.
- Sanitizer tests need jsdom (n/a here). Prove falsifiability with mutants (mutant scripts, run via background).
- Device-row conventions: docs/workflow/live-checks.md, section "Device and PC checklist" (line 23) and "Device-row template" (line 167); the PR's own session writes its device rows (MC-2713).

## 7. Where the assistant delete confirmation renders today

NOWHERE. `deleteAssistant(id, confirm)` (assistantLifecycle.ts:99-163) takes an injected `confirm: (info) => Promise<boolean>`; there is no component or caller passing one (zero non-test callers). The text is composed by `assistantDeleteConfirmText(info)` (lines 84-97): `assistantDeleteConfirm(name)`, then `assistantDeleteDefault` if default, `assistantDeleteHistory(count)` if bound conversations exist, `assistantDeleteRunning` if running, then `...info.lines` from each registered step's `describe` (infoOf, lines 72-81; step interface assistantDeleteSteps.ts:8-17). So `memoryLifecycle.describe` (B1a, order 200) will be appended as the last lines of the same string, but with no delete UI it is dormant and not user-visible until F6. Consequence for B1c: nothing to wire for delete; B1c must NOT build the delete UI; its acceptance for the delete line stays a B1a unit test. Folder grants (order 100) is already registered the same way (folderGrants.ts:380-386) and equally dormant.

## 8. Stage sizing

Decision needed first (maintainer, product; not mine to make):
- D1 host: H1 (open-chat panel), H2 (Settings section listing assistants), or wait for F6. Without a host, B1c cannot ship (MC-13264).
- D2 whether B1c builds a minimal assistants list (name via `assistantLabel`) or only the memory controls inside a host that F6 later extends.

Proposed split, assuming H2 and B1a+B1b merged (LOC are estimates with ranges, labelled as such):

| Stage | Content | Non-test LOC | Test LOC | Files |
|---|---|---|---|---|
| B1c-1 | Host section + per-assistant memory switch + legacy consent dialog + refusal surface. Switch calls `enableAssistantMemory(id, ask)` with `ask` = PatternWarning (include/exclude/dismiss), disable via `setAssistantMemory(id,false)`; refusal reasons mapped to text; inert/unreadable states shown as "cannot change" | 220-340 | 300-450 | new `src/lib/SettingsShell/AssistantMemory*.svelte` (or `src/lib/Utility/`), `SettingsShellPage.svelte` (1 mount line or branch), maybe `settingsPages.ts` if a view; `src/lang/en.ts` + 7 locales (~12-18 keys) |
| B1c-2 | Notes manager: list (disabled, edited, author, source badges), add, edit (sets `edited`), disable/enable, delete, clear all with confirm, cap `limit` reasons, unreadable-note count line, inert state | 300-450 | 400-600 | new `AssistantNotes*.svelte` (list + editor), en.ts + 7 locales (~20-30 keys) |
| B1c-3 | Recall-count control (1..32, default 8; NOTE: PLAN section 2 says "No B1 writer writes recallCount", so B1c needs a NEW writer in memoryStore.ts) and legacy-choice view/change (setLegacyChoice refuses overwrite? PLAN: only writes on absent; changing an existing choice needs a new writer or semantic) | 80-160 | 120-220 | `memoryStore.ts` (B1a file, new writers), one small component, en.ts + locales (~6-10 keys) |

Risk flag: B1c-3 changes B1a's writer contract (MC-13264 says B1c is UI only; the contract says `recallCount` is unwritten and `setLegacyChoice` never overwrites a readable choice, PLAN section 2 B1a item 2 and E7). Either drop B1c-3 from the scope as "needs a contract amendment (maintainer)" or add the writers through a separate small B1a-amendment ticket. This is the one place where B1c cannot "consume the contract without changing B1a scope". Flag to the orchestrator.

Total if all three: 600-950 non-test, 820-1270 test. Tier: B1c-1/2 Tier 2 (new UI surfaces with persisted-writer interaction, plan review), B1c-3 Tier 1 if no writer change. Critical-contract review (opus-reviewer) is not triggered by pure UI unless it changes persisted writers (B1c-3) or the consent order of `enableAssistantMemory`.

Serialization conflicts:
- Files shared with B1a: `src/lang/en.ts` + 7 locales (B1a adds 4 keys; B1c must start after B1a merges, or rebase conflicts in the same en.ts/locale regions are mechanical but real). B1c does not touch bootstrap.ts, backuplocal.ts, storeImport.ts, importTree.ts, settingsFields.ts, importStream.ts, binLeaveOut.ts, dataLeaveOutSheet.ts, database.svelte.ts, assistantStore.ts (B1a adds `setAssistantMemory`, B1c only calls it) unless B1c-3 adds writers (memoryStore.ts/memoryModel.ts: B1a-owned new files).
- Files shared with B1b: none directly. B1c does not touch `utilityConversation.svelte.ts` or `utilityPrompt.ts`. If H1 is chosen, B1c-1 edits `UtilityScreen.svelte` (592 lines), which B1b does not touch, but UC-adjacent UI editors may be in flight (PLAN B1b row: "never concurrent with ... any UC editor"; UtilityScreen.* tests exist). Check `git diff origin/main --name-only` of open PRs for UtilityScreen.svelte at staging.
- Other tickets: SettingsShellPage.svelte (`current` chain, 213 lines) is touched by any settings page ticket; check open PRs at staging (AGENTS.md: check git state before offering).
- B1c should start only after B1a and B1b merge (needs `memoryStore`, `enableAssistantMemory`, `memoryLifecycle` to exist; nothing in the worktree has them: `rg utilityMemory src` returns no non-test hits, verified by the file-count query returning zero for that term in src outside tests).

## LOAD-BEARING RISKS
- Dormant stacking: without F6 there may be zero assistants on a real profile, so B1c would be untestable on device without import or hand-seeded data; synthetic seeding only (device rules in live-checks.md: no hand-editing app state, never repair).
- `assistantLabel` is in assistantLifecycle.ts (imports UC); a settings component importing it loads the lazily loaded Utility graph (assistantDeleteSteps.ts header documents this concern). Prefer a UC-free label helper or the existing `readAssistants` view plus preset lookup.
- The legacy dialog says "chats without file-context markers"; per MC-13261 until D2-1 every chat is legacy, so "Don't include" means notes only. Copy must say so honestly (ui-copy, MC-13261).
- Dismiss must change nothing (MC-13262) including any optimistic switch state: the switch must reflect `DBState` after `enableAssistantMemory` resolves, not set before.

## UNCERTAIN
- Whether H2 should be a new view or live in the Display view like StartupResumeSwitch: product/IA choice, not decided in MC-13264.
- Whether a notes list of up to 500 rows needs virtualization on the Note 9 (no existing list component to copy); needs a perf look at plan time.
- Exact LOC: estimates from sibling components (McpServerSheet 113, ConversationHistory 166, LibrarySheet 113, McpServerEditor 524), not measured.

## Scratch artifacts
None besides this file (created directory C:/Users/yor42/AppData/Local/Temp/b1cdesign).
