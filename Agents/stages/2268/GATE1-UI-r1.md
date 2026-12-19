[REJECT]

# Gate 1 r1: #2268 B1c screens, DESIGN-UI.md (session b1cui)

Reviewer: opus-reviewer, fresh, read-only on the repository. Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/b1cui at 2c71d8c8e (HEAD verified), only change on the tree is the untracked file under review, Agents/stages/2268/DESIGN-UI.md. Svelte 5.57.3 resolved (worktree node_modules); async mode is on in vite.config.ts:24 and vitest.config.ts:6-30.

## Summary

The consent and persisted-write contracts hold in the design: every consent-bearing write goes through memoryActions (strict equality lives there), the host registers in an effect at the ManagerScreen root, and the recall field only reaches the writer through `setRecall(text)` / `resetRecall()`. The G1 unreadable-recall derivation is exactly equivalent to the writer's own predicate. The key list covers all 14 RefusalKey members with matching param names, and all 25 held F9 mutants are mapped.

One SUBSTANTIVE finding blocks: the header Back button (ManagerScreen.goBack) closes the notes view directly through `nav.back()`, skipping the open note editor, so one tap on the visible Back arrow discards the editor's draft (AS-10, AS-15). The fix is small and fully specifiable (finding 1). A re-review can be limited to that delta plus the EDITORIAL bindings below.

## Findings

### 1. SUBSTANTIVE (fix-in-this-PR): header Back skips the editor layer and drops the draft

- Observation (source): `ManagerScreen.svelte:100-113` `goBack()` on the assistants tab calls `assistantNav.back()` directly; `assistantNav.svelte.ts:47-61` `back()` clears `notesFor` (the notes view) when no manager dialog is open. It never consults the Back stack, so the editor's own Back handler (registered later, `backHandlers.ts:83`) never runs for the header button. The header is not inert while the editor is open (the editor is inline in the pane, not a dialog).
- Design: section 2 row "Notes sub-view" states the notes view is "closed ... by the header Back (ManagerScreen.svelte:104)", and drafts live in a per-notes-manager Map that is dropped on unmount (section 1, editor row; PLAN B1c-2 item 3). So header Back with the editor open unmounts AssistantNotesManager and loses the draft (up to 2,000 code points), with no notice, while hardware Back first closes only the editor. T-1e(2) and DV-2 exercise only `dispatchBack()`/hardware Back.
- Contract: PLAN AS-10 ("Back or Escape in the editor keeps the draft") and AS-15/U12 (Back closes the innermost layer). Failed acceptance row for the visible Back control.
- Binding resolution (designer picks one, states it in the slot table):
  (a) One Back path: on the assistants tab, the header Back runs the same innermost-first close as hardware Back (for example `goBack()` calls a nav hook the notes manager sets while its editor is open, `closeInner: (() => boolean) | null`, which `nav.back()` calls first and which closes the editor keeping the draft); or
  (b) `goBack()` on the assistants tab delegates to the Back stack. Check (b) against the presets-tab handlers and the ManagerCover bridge before choosing it.
- Tests: add to T-1e(2): "editor open, draft typed, header Back -> editor closed, notes view still shown, reopen restores the draft; a second header Back closes the notes view and focuses the notes entry". New mutant UM12: header Back calls `nav.back()` without closing the editor first; must fail T-1e(2).

### 2. EDITORIAL: F11 Escape analysis (c) and the Risks line are wrong about typing targets

`hotkey.ts:139-147` returns early for an unmodified key whose `document.activeElement` is an INPUT or TEXTAREA (`isTypingTarget`, :500-511), before the Escape branch at :360-397. So Escape in the search field, the recall field or the editor's textarea never reaches `dispatchBack()`. Statement (c) ("Escape in the search field or the recall field reaches dispatchBack()") and the Risks line ("Escape in the search field closes the notes view") are false; today Escape there does nothing. Statement (b)'s rationale ("without the stop, one press would close the editor and then dispatchBack() would close the notes view") holds only when focus is on a non-text control of the editor (Save, Cancel). The editor's `stopPropagation` stays required for that case; T-2e's `document` spy still kills M45. Binding: correct (b)/(c) and the Risks line; no test change.

### 3. EDITORIAL (known-limitation): the "Settings over a pending sheet" risk is misstated

Ctrl+S (`defaulthotkeys.ts`, action `settings`; `hotkey.ts:225-227`, not blocked because `pageCovered()` does not see a PatternDialog, `alertPrompts.ts` pageCovered) can open Settings while a memory sheet is pending. The hidden PatternDialog remains the topmost shell (`patternFocus.ts` registerShell/isTopmostShell), so its window capture listener (`PatternDialog.svelte:87-99`) still consumes Escape in Settings (the first Escape cancels the hidden sheet: a non-consent outcome, nothing stored) and `trapTab` blocks Tab in Settings until then. The design says the sheet "stays pending ... then reappears". Binding: restate the known limitation accurately (desktop keyboard only; first Escape in Settings cancels the hidden sheet and stores nothing; Tab is held until then). No guard: the host cannot read `settingsOpen` under memoryImports (ii).

### 4. EDITORIAL: recall field shows an unconfirmed value after a refused valid commit (U10)

Section 1 resets the field only for invalid input. A valid value refused by the writer (`refusal.fullSize` at the byte cap, PLAN S4; also `recallNewer`/`newerContainer` races) leaves the typed number in the field while the stored/effective value is unchanged, which U10 forbids ("neither shows a value the user has not confirmed"). Binding: on every non-ok `setRecall` result, reset `currentTarget.value = String(effective)` (same imperative reset as M58). T-3b: in the S4 case (byte cap, key absent, 16) also assert the field's DOM value is "8".

### 5. EDITORIAL: guard the notes slot against a gone assistant

Section 2 passes `assistantLabel(view)` into AssistantNotesManager from ManagerAssistants. If another page removes the assistant while the notes view is open, `findAssistant(nav.notesFor)` is undefined before ManagerAssistants' leave effect (`ManagerAssistants.svelte:17-22`) runs, and `assistantLabel(undefined)` (`assistantModel.ts:110-116`, reads `view.name`) throws in the render. Binding: mount AssistantNotesManager only while `findAssistant(nav.notesFor)` is defined (render nothing otherwise; the effect then leaves for the list). Test row (T-1e or T-2a): remove the assistant through the store while notes are open -> list shown, no error.

### 6. EDITORIAL: UM7 is an equivalent mutant

`dispatchBack()` stops at the first handler that returns true (`backHandlers.ts:83-90`). A second handler registered by the notes manager that also calls `nav.back()` closes the notes view and ends the press; the ManagerAssistants handler does not run, so "one Back closes two layers" cannot happen and T-1e(2) cannot kill UM7. Binding: drop UM7 or replace it with UM12 (finding 1).

### 7. EDITORIAL: memoryNotice's bound fallback hides a dropped param (UM5)

Section 3: the mapper reads params by name "with the exported bound as fallback". With real engine params the fallback produces the same text, so the "drops a param" half of UM5 is not killable by T-1c', and an engine regression that stops sending params would be masked. Binding: either remove the fallback (a missing param is a programming error: log it and show `refusal.failed`), or keep it and have T-1c' feed synthetic param values distinct from every bound (for example `{max: 7}`, `{kb: 3}`, `{def: 5}`, `{min: 2, max: 9}`) and assert those digits appear.

### 8. EDITORIAL: assert the click guard of the aria-disabled switch

PLAN section 6 uses `aria-disabled` on the switch, which needs its own click guard. UM3 is mapped to T-1e(4)/T-1a, which as written assert the attribute only. Binding: T-1a and T-1e(4) also click the switch while `disabled` (and while inert/unreadable-off) and assert no `alertdialog` appears and `DBState` is unchanged.

### 9. EDITORIAL: wording nits

- Section 2 "the only `{#key}` is the preset editor, :160": ManagerAssistants.svelte:45 also has `{#key nav.selectedId}`. The conclusion (host outside every keyed view) still holds.
- `escapeBidiControls` lives in `src/ts/process/mcp/bidiEscape.ts` (self-contained, no imports); name the path.

### 10. EDITORIAL (known-limitation, MC-3638): a manager pack can hide the refusal notice

`manager-memory-notice` is a safe (non-reach) part, so a manager.css may hide it. One-line known limitation in the PR body; no new guard. The consent sheet's `pattern-warn-*` parts are not nameable by a manager sheet (membership rule).

## Checks performed (no finding)

- Consent order: screens call only `turnMemoryOn`, `turnMemoryOff`, `deleteNote`/`deleteAllNotes` (memoryActions), `changeAnswer`, `setRecall`, `resetRecall`, plus `createNote`/`editNote`/`setNoteDisabled`/`unsuppressSource` (no consent required; not in FORBIDDEN_DIRECT, memoryImports.test.ts:18-21). Strict equality is in memoryActions.ts:59-170; no-host maps to `refusal.failed`. Host: registerHost in `$effect`, unregisterHost in teardown, PatternWarning answers -> `answerRequest(token, 'confirm'|'secondary'|'cancel')` (PatternAnswer, patternWarning.ts:7; memoryDialogs.svelte.ts:66-73). REASONED, not executed.
- Host placement: `manager-dialog-host` is a root child of ManagerScreen outside every `{#if}`/`{#key}` view (ManagerScreen.svelte:174-179); ManagerScreen is mounted once per manager open inside ManagerCover's `{#await}` (ManagerCover.svelte:44-51), hidden not unmounted under Settings/Studio. One host per page holds.
- Back order: editor handler registers after ManagerAssistants' handler (registered when `inner` becomes true, ManagerAssistants.svelte:27-35); the host's handler registers when a request is pending, newest of all. `backCloseHandler` blurs and flushes before close (backHandlers.ts:185-206), so a typed recall value commits on Back through `change`: a user-typed value, validated by `setRecall`.
- Escape in dialogs: PatternDialog consumes Escape in a window capture listener (PatternDialog.svelte:87-99) before hotkey.ts's document listener.
- Disabled prop: `nav.deleting` is a SvelteSet (assistantNav.svelte.ts:24) held from tap to result (assistantActions.ts:43-66); `busy` already derives from it (ManagerAssistantDetail.svelte:30). Disabling instead of unmounting satisfies PLAN section 1 ("unmounts or disables").
- G1: `readRecallCount` returns the stored value iff it is an integer in 1..32, else 8 (memoryModel.ts readRecallCount); `setRecallCount` treats a stored value as unreadable iff present and not an integer in 1..32 (memoryStore.ts:282-285). Hence `raw.recallCount !== undefined && raw.recallCount !== state.recallCount` is exactly the writer's unreadable predicate (8 is valid, so no invalid value can equal the fallback). Accept the read; a view export is optional.
- Keys: 75 leaves counted, equal to PLAN section 5; all 14 RefusalKey members (memoryRefusalKey.ts:19-33) present; params `fullNotes{max}`, `fullSize{kb}`, `noteTooLong{max}`, `recallNewer{def}`, `recallInvalid{min,max}` (memoryRefusalKey.ts:71-99, :137).
- OI-4: pluralCounts.test.ts:57-60 and :66-71 do require the digit at 0; a per-case `zeroWord` flag is a proportionate amendment (alternative: leave `summaryNotes` out of the table). Accept.
- OI-1 theming: managerParts.test.ts rules confirmed (:67-73, :75-80, :82-86, :88-92, :94-97); the census closure follows `.svelte` imports from ManagerScreen, so the memory components and PatternWarning/PatternDialog enter it; the 18 pattern names match PatternDialog.svelte:113-126 and PatternWarning.svelte:91-164. managerCriticalClosure.test.ts scans src/lib/Manager only. darkBase.test.ts reads only ManagerScreen's own CSS imports (:190-193), unaffected. stateAttributes uses `data-current`/`data-selected` only, unused here. Recommended option acceptable; fallback `memory-*` also acceptable.
- Held mutants: 25/25 mapped (M1, M4, M8, M9, M13, M14, M18-M20, M22, M24, M26-M30, M40-M43, M45, M51, M52, M58, M59). M59 kill relies on the inherited async-mode remount order; vitest runs async mode, so the `{#key}` case is red under the mutant (old host still registered at the new host's init -> refused, then unregister leaves no host -> `'no-host'` + console.error). M58 red: one-way `value` unchanged, Svelte does not rewrite the DOM. M20 red with `vi.mock` of memoryModel (bound flows to the store, refusalKey and the mapper). REASONED, not executed (nothing to run before implementation).
- MC-13540 / MGR-R9: no UI change needed; the switch governs the bound assistant's recall (STAGE_HANDOFF-b1ce.md, ENGINE-SPLIT Quick Chat note). Accept.

## Evidence

- EXECUTED: `node C:/Users/yor42/AppData/Local/Temp/b1cui/g1r1-closure.mjs <worktree>/src` (scratch replica of memoryImports.test.ts closure (i), regexes copied verbatim). Result: TextAreaInput 845 files, PatternWarning 21, backHandlers 826, conversationStore 826, formatWhen 1, lang 12, Button 1, SelectInput 2, memoryActions 833, memoryStore 828, compositionGuard 1: forbidden reached none. Non-vacuity: ConversationHistory.svelte reaches utilityConversation.svelte.ts; ManagerAssistantDetail.svelte reaches both forbidden files. Confirms the designer's closure lead on 2c71d8c8e.
- Source reads (Read/Grep, 2c71d8c8e): memoryDialogs.svelte.ts, memoryActions.ts, memoryRefusalKey.ts, assistantMemoryView.ts, memoryStore.ts:1-340, memoryModel.ts readRecallCount/readMemory, memoryImports.test.ts, ManagerScreen/ManagerAssistants/ManagerAssistantDetail/ManagerAssistantList/ManagerCover/ManagerDuplicateDialog.svelte, assistantNav.svelte.ts, assistantActions.ts, assistantModel.ts:85-125, backHandlers.ts:55-214, hotkey.ts:1-410 and :500-511, PatternDialog.svelte, PatternWarning.svelte, patternWarning.ts, patternFocus.ts (returnFocus, watchFocus, trapTab, registerShell), alertPrompts.ts pageCovered, defaulthotkeys.ts, areaParts.ts:100-159, registries/manager.ts, managerParts.test.ts, managerCriticalClosure.test.ts, darkBase.test.ts:20-110 and :190-193, stateAttributes(.test).ts, pluralCounts.test.ts, ManagerAssistants.svelte.test.ts:439-499, THEMING.md:37-63 and :148-156, docs/workflow/ui-copy.md, PLAN.md:55-294 and :294-510, ENGINE-SPLIT.md, STAGE_HANDOFF-b1ce.md.
- No tests or pnpm check were run: Gate 1 reviews a plan; no implementation exists.

## Previous-round rebuttals

None (round 1).

## Simpler path (advisory, MC-777)

Finding 1 comes from structure: the manager has two Back paths, the Back stack (hardware Back, Escape) and the header button's direct `nav.back()`. Every new inner layer (the editor now, later ones too) must be wired into both or it is skipped by one. Routing the header Back through the same innermost-first mechanism (one Back path for the assistants tab) removes the failure class rather than patching this layer. Otherwise none found: the screen set is proportionate to the accepted PLAN.

## Open items

- Designer revision: finding 1 (mechanism choice, slot table row, T-1e(2) row, UM12); fold the EDITORIAL bindings 2-9 into the same revision; record 3 and 10 as known limitations.
- Re-review scope suggestion: the finding-1 delta and the binding resolutions only; all other checks above stay valid on 2c71d8c8e.

## Artifacts

- C:/Users/yor42/AppData/Local/Temp/b1cui/g1r1-closure.mjs (scratch closure replica)
- C:/Users/yor42/AppData/Local/Temp/b1cui/g1r1.md (this file)
No repository file was written; no git or index operation was run.
