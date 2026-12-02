# #708 stage SC-10 handoff (2026-12-01): Special (7), Low Level (4) and Deprecated (7) effect specs

**Completed:** PR "Refs #708" on `claude/708-sc10` (not history-core). 18 rows appended to `V2_EFFECT_SPECS`; with SC-5 to SC-9 every one of the 98 pickable types now has a form (`hasEffectSpec` is true for all of them). `FieldLabelKey` gains `streaming` (existing `language.streaming`, no en key). Tests: `StudioTriggerEffectSheet.specialLowDeprecated.svelte.test.ts` (TS33 a, b, d, f and the deprecated If Else); `triggerV2Specs.test.ts` and the picker test moved off a spec-less example (none is left); the classic S12 form test now expects the Else control for `v2If` too and checks all 98 types against classic's real forms.

**For SC-11/SC-12:** the sheet's and the effect row's pending branch (`studioScriptsEffectPending`) is now unreachable for a picker type; it still serves a stored effect whose type is outside the 98 (unknown, `v2Else`), so do not delete it without checking. SC-10 is not the last stage of #708 (V1 editor SC-11 and classic retirement SC-12 follow).

---

# #708 stage SC-7 handoff (2026-12-01): String (10) and Data (8) effect specs

**Completed:** PR "Refs #708" on `claude/708-sc7` (not history-core). 18 rows appended to `V2_EFFECT_SPECS` in `triggerV2Specs.ts`; `EffectField.typeOptions` (SplitString delimiter has a `regex` type choice) read by `StudioTriggerField.svelte`. Zero new en keys (MC-6080). Tests: `StudioTriggerEffectSheet.stringData.svelte.test.ts` (copy of the SC-6 pattern for String and Data); `triggerV2Specs.test.ts` and the picker test's pending-type cell moved from String to Array (v2MakeArrayVar) as the spec-less example.

**For SC-8 to SC-10:** same recipe; when a category stage makes a type spec'd, update the picker test's spec-less example and `triggerV2Specs.test.ts` lists (they name the spec'd categories).

**Next:** SC-8 (Array and Dictionary).

---

# #708 stage SC-6 handoff (2026-11-30): Chat (10) and Alert (3) effect specs

**Completed:** PR "Refs #708" on `claude/708-sc6` (not history-core). 13 rows appended to `V2_EFFECT_SPECS` in `triggerV2Specs.ts`; `FieldLabelKey` widened by `depth`, `conditionLoose`, `conditionStrict`, `conditionRegex` with `fieldLabelText(language, key)` (used by `StudioTriggerField.svelte`), so classic's labels are reused and no en key is added (MC-6020, MC-6021). Tests: `StudioTriggerEffectSheet.chatAlert.svelte.test.ts` (TS33 a/b/d, 82 cells), table-level and classic S12 tests extended to every spec'd type.

**For SC-7 to SC-10:** same recipe: append rows (use `fieldLabelText` for labels outside `triggerInputLabels`); copy the chatAlert test, setting its type list to the new categories. In that test, `pickType` opens the category accordion first, and an enum cell picks an option different from the default.

---

# #708 stage SC-5 handoff (2026-11-30): effect sheet framework and the Control category

**Completed:** PR "Refs #708" on `claude/708-sc5` (not history-core). New pure `ts/studio/edit/triggerV2Specs.ts` (`EFFECT_CATEGORIES`, `V2_EFFECT_SPECS` for the 12 Control types, `hasEffectSpec`, `pickerCategoriesOf`, `elseBranchOf` derived from `replaceEffect`, `planSheetSave`, `displayText`); `StudioTriggerEffectSheet.svelte` (picker then fields, draft copy, Save = one `buildEventEffects` step, modal against Studio root keys and the detail Back layer) and `StudioTriggerField.svelte`; `StudioTriggerEvents.svelte` mounts the sheet and fills the `onpick`/`canEdit` seam (`canEdit = hasEffectSpec`); `StudioTriggerEffects.svelte` `onpick` now carries the row menu's ref and effects snapshot. Zero new en keys (MC-5890); 11 new parts (spec census updated: 67 names, SC-4 keys 21, SC-5 keys 0).

**For SC-6 to SC-10:** add rows to `V2_EFFECT_SPECS` only (field kinds: text, longText, varName, operand, enum, bool, eventName, number, ifTarget; a category stage that meets a new binding adds a kind and names it). A type with a spec becomes editable and pickable by itself; types without one stay pending rows and disabled picker entries (MC-5892). `StudioTriggerEffectSheet.control.svelte.test.ts` is the per-category TS33 pattern. Specs never consult `checkSupported` for edit (Special and Low Level effects stay editable); the picker filters by it. SC-10 owns the Deprecated, Special and Low Level specs; the picker already lists them by `checkSupported` and the live `Boolean(lowLevelAccess)`.

**Decisions:** MC-5890..5894 (`Agents/mc/708-sc5.md`): Else label reuses classic; Dictionary raw key; spec-less types disabled; menu-snapshot refusal; modal sheet.

**Gates:** Gate 1 rejected round 1 (Ctrl+K/Z and the detail Back layer escaped the sheet; `elseBranchOf` must derive from `replaceEffect`; non-string values shown empty), passed round 2 as editorial. Gate 2 (opus-reviewer, security) rejected round 1 on test gaps only (Esc/scrim/Back with a typed draft, redo keys with something to redo, layout-switch Back cells, hostile enum option); round 2 result is in the PR.

**Known limits (PR body):** the full-screen field layer's CSS (no transform/filter/backdrop/contain on the sheet) is device-only; a toast Undo stays live over the sheet; turning Else off on a malformed If pair is a no-op; `backgroundOf` is a private copy of LongTextFocus's helper; classic opening the edit form writes a key on mount (R3, not copied); `packBase.svelte.test.ts` cannot load `@tailwindcss/oxide` through the worktree junction (CI runs it).

**Next:** SC-6 (Chat and Alert specs, Sonnet, Sonnet reviewer) appends rows to `triggerV2Specs.ts`; lane A stages it after the maintainer is asked.

---

# #708 stage SC-4 handoff (2026-11-30): V2 event list and V2 effect list

**Completed:** PR "Refs #708" on `claude/708-sc4` (not history-core). New `StudioTriggerEvents.svelte` (windowed event list, selection mode, row menu, rename cascade, Trigger On, every-trigger marker, row 0 header note, side-by-side or two-level layout, phone Back layer) and `StudioTriggerEffects.svelte` (rows by `effectKindOf`, menus per spec 3.4, delete/unwrap, move, block copy, paste above or at end, pending rows). New pure `triggerMenus.ts` and `triggerSupport.ts` (Special and Low Level type lists, classic drift guard test); `effectSummaryParts` added to `triggerEffectDisplay.ts`; `StudioScriptsForm.svelte` mounts the editor in the `v2` branch; `studioScreen.svelte.ts` and `studioBack.svelte.ts` carry the `formDetailPageOpen` Back flag; 21 en keys plus 7 locales. All writes go through the SC-2b builders and the history seam. No history-core or classic file changed.

**Decisions:** MC-5750..5755 (`Agents/mc/708-sc4.md`): Add effect / Insert above / Edit visible but disabled until SC-5; `triggerSupport.ts`; `studioScriptsEventRestored` key (21 keys, spec census says 20); history-driven focus after undo not built; 1000 px side-by-side threshold on the editor's own width (departs from spec D7's 1280; lane A may veto); the Back flag edits `studioScreen`/`studioBack` (lane A: check #709 for the same lines).

**Gates:** Gate 1 rejected round 1 (phone back layer, checked-set refs, move rule at list ends, effect key gating, three unkillable mutants), passed round 2 as editorial. Gate 2 (opus-reviewer) rejected round 1 on four test gaps only (stale effect menu, T8b effect case, second name commit in one focus, Ctrl+V position), passed round 2 as editorial. Mutants in a scratch copy: 49 of 55 killed on the first pass; the 6 survivors closed by new tests; the Gate 2 reviewers' own mutants killed after the fixes.

**Known limits (PR body):** T15 runs every V2 default in one `start` event rather than the plan's manual/display/request matrix with the flag on and off; defence-in-depth guards masked at the data boundary are untested; undo/redo does not select the changed event (MC-5753); Add effect, Insert above and Edit are inert until SC-5.

**For SC-5:** fill the `onpick` / `canEdit` seam in `StudioTriggerEffects.svelte`; the picker reuses `triggerSupport.ts`; effects with no spec stay pending rows until their category stage.

---

# #708 stage SC-3 handoff (2026-11-30): the Studio scripts form shell

**Completed:** PR "Refs #708" on `claude/708-sc3` (not history-core; the focus parts `studio-scripts-form` / `studio-scripts-charjs` already exist in `fieldRegistry.ts` FIELD_PRESENTATION). New `src/lib/Studio/StudioScriptsForm.svelte` (body predicates `unreadable`/`empty`/`lua`/`legacy`/`v2`/`v1`, chips and mode sheet with recheck, Lua view with popup and Help, legacy view, low-level status, CharacterJS with latch, import with the 3.10 timing and ask, export), `StudioScriptsConfirm.svelte`, `StudioScriptsRows.svelte`; mounts in `StudioDetail.svelte`; `scriptMode.ts` comment fix; 21 en keys plus 7 locales; a display-only default-on `cbsAssist` prop on `LongTextField.svelte` and `LongTextFocus.svelte` (MC-5490). Plan: `Agents/stages/708/SC3_PLAN.md`.

**Mount contract for SC-4/SC-11:** `scriptsBodyOf(list)` (exported from the form's module script). SC-4 mounts only inside the `v2` branch and SC-11 inside `v1`; both are reached only with an editor-readable row 0 (the E4 gate). The V2 and V1 bodies are interim names-only rows (D-SC3-1). The classic link stays on the scripts kinds until SC-12.

**Gates:** Gate 1 rejected round 1 (plain-mode LongTextField chip, four equivalent mutants, missing TS19 owner-gone cells, wrong test census), passed round 2 as editorial. Gate 2 (opus-reviewer, security) rejected round 1 (TS22 at its timeout, silent import catch), passed round 2 as editorial. Mutants: all security and R mutants killed except the post-picker guard alone (equivalent, `planImport` repeats it), the form's row-0 precheck M11 (the builder rechecks; a cell was added) and M9/M14 (defence in depth).

**Known limits (PR body):** two Lua edits read `studioScriptRestoreLine(1)` (journal tail-merge), not 2 as the spec says; English plurals follow spec 6 verbatim ("Imported 1 triggers"); tests build characters with `charWith`, not `createBlankChar`; TS30 popup halves and TS27-U are guards (the popup watch is a destroyed component effect); the 4d text-view safety suite moved to a kind that still shows the text view and the line-757 cell was retired (no loaded character kind lacks a form).

**Leftovers:** carry-overs (d) token chip and (e) hint `aria-describedby` on the 배경 HTML form stay for SC-12 (the `cbsAssist` prop can serve it). Spec owner: TS30 and TS27 class changes, `studioRefusalModuleSharedId` cited but absent, TS36 fixture wording, section 10 PR-C pending rows.

**Next:** SC-4 (V2 event/effect lists, Sonnet) mounts in the `v2` branch. Lane A stages it after the maintainer is asked.

---

# #708 stage SC-2b handoff (2026-11-30): trigger step builders

**Completed:** PR "Refs #708" on `claude/708-sc2b` (not history-core; no UI; no locale keys). New `src/ts/studio/edit/triggerOps.ts`: pure step builders handed to `service.objEdit` as the `regexListOps.ts` builders are: Lua edit and popup close, the mode switch (non-empty: canonical fingerprint, span `list` over the whole list, seam-holdable refusal; empty: untagged template inserts, planned only while the list is still empty), import with its row-0 anchor recheck, V2 events (span `v2` on deletes, rename from row 1, no write to index 0), effect arrays, V1 rows (span `v1` on deletes). Every builder but the switch calls `checkTriggerModeKept`; labels use `replace` with names `lua`/`v2`/`v1`. Each op exposes `refusal()` (`unreadable` / `changedElsewhere` / `modeWouldChange` / `notAllowed`) for SC-3's notices. Tests: `src/ts/studio/edit/tests/triggerOps{,.service.svelte,.module.svelte,.restore.svelte,.cardFixture}.test.ts`, `triggerOpsFixtures.test-helpers.ts`; carry-over (b) closed by a label-only amend of `historyModel.sc1Records.test.ts`. No history-core file changed.

**Decisions:** MC-5450 (maintainer, AskUserQuestion): a row action re-finds its row by strict index plus anchor, else refuses `changedElsewhere` (the S7 regex "follow the unique twin" rule was not chosen). MC block 5450..5459: only 5450 used.

**Gates:** Gate 1 rejected round 1 (three test-plan defects: a builder-refused TS15b fixture, a TS15-P1 fixture classic import cannot produce, `keepMode` wrongly argued equivalent), rejected round 2 (the in-place r2 rewrite dropped a third of the plan; one fixture let MT18 survive), passed round 3 as editorial (E9-E13 applied by the coder). Mutants in a scratch copy under %TEMP%: 63 variants, 55 killed, 7 equivalent (incl. the E10 guard-only MS10 variants), MT8 a real gap closed by a TS-B4 reproducer (verified red under MT8, green on real code). Gate 2 rejected round 1 (F1 popup close wrote a legacy `triggercode` row 0; F2 I-R2 unpinned on rename/type/V1 array/Lua row-0 check; F3 module `already` and Lua revert cells missing), approved round 2 (fresh opus-reviewer; the G1-G4 mutants and an F1 guard mutant are killed by the new cells).

**Known limits (PR body):** Gate 2 E1-E6: popup close's anchor half untested (the effects compare catches the same edits); a row with a bigint or a cycle is not `unreadable`; a stale ref on a shrunken list gets `notAllowed`, not `changedElsewhere`; event and V1-row builders do not refuse when row 0 is not editor-readable (SC-3 brief); the `to` range refusal kind is untested; TS15c (A)/(B) use hand-built events. Coder notes: `triggerListFingerprint` returns '' for a list with no JSON form; the pure test uses a hand-written LiveReader.

**Leftovers:** spec text on P8 (`SCRIPTS_SPEC.md` TS rows near the TS15b/TS15c/TS16 entries) for the spec owner; MS10 mutant definitions should read "whole index-0 path" (E10).

**Routing and process:** designer Opus (three plan versions), Gate 1 and Gate 2 opus-reviewer, coder Sonnet (one instance, resumed for the MT8 cell and the Gate 2 fixes), mutants Sonnet test-warrior in scratch. Plan revisions must be written standalone: an in-place rewrite that says "as before" loses content.

**Next:** SC-3 (`StudioScriptsForm.svelte`, Sonnet) consumes these builders and their `refusal()` kinds; carry-overs (c)-(e) from SC-0 remain for SC-3. Lane A stages it after the maintainer is asked.

---
# #708 stage SC-0 handoff (2026-11-30): the trigger list in the S7 object-list seam

**Completed:** PR "Refs #708" on `claude/708-sc0` (history-core stage, ran alone, no UI except the History panel's step text). The `trigger` row in every S7 table (`objectLists.ts`), plus a new per-list `OBJ_LIST_RULES` table (span, created, restore; null rows keep lore, members and regex identical). Field kind `array`; label action `replace`; op keys `span` (`list`/`v1`/`v2`, uniform per run, `v2` never at index 0) and `created` (first insert into an absent module `trigger`, kept by inversion; the inverse remove deletes the property when the list ends empty); deleted-item `span`. Planner checks T1 (non-array list refused, `studioScriptsUnreadableBlocks`), T4 (a `list` run is the whole list) on every route. New `history/triggerRestore.ts` (`triggerRestoreRule`: inverse replace with a caller-minted id E through a `newId` callback, span acceptance, seam-holdable refusal). `scriptMode.ts`: `isSeamHoldable`, `isEditorReadable`, `liveSpanOf`, `checkTriggerModeKept`. 12 keys in en.ts + 7 locales. Stored history version stays 2; a build without SC-0 refuses each new shape whole (TS31 run on e0a8341e1). Spec fold-ins in `SCRIPTS_SPEC.md` (SC-1 `writeHeld` premise, N-table recheck, SC-0 row, null module `trigger`, TS14 producer).

**N1-N11 against merged S7-0:** N1, N4-N7, N10 present; N3, N8 partial; N2, N9, N11 missing and added here. `studioHistoryService.svelte.ts` and `fieldRegistry.ts` are unchanged.

**Gates:** Gate 1 rejected round 1 (T1 unreachable on two routes, earlier-visit note, a surviving mutant), passed round 2 (editorial). Gate 2 rejected rounds 1 and 2 on test gaps only (TS14c, Rule K span agreement, `created` lost on objRemove inversion), passed round 3. Mutants: 43 plan mutants (MS22 closed by a neutral-label chat row) plus a 46-mutant sweep over every span/created touchpoint, all killed or argued equivalent (M5). No maintainer decision was needed; MC block 5360..5369 is unused.

**Known limits (PR body):** the History panel's `trigger` dispatch line is untested (SC-3 panel tests cover it); "one slot replacement per step" is not asserted (unchanged S5 code); a module whose stored `trigger` is `null` reads as empty, so undoing its first insert leaves `[]`; an own `trigger: undefined` key is treated as absent (memory-only shape).

**Routing and process:** the write guard accepts only worktrees under `C:\Projects\RisuAI\.claude\worktrees\`; a worktree elsewhere blocks every writer. Test-warrior needs an exact instance grant even there. Reviewers must use absolute paths in .NET file calls (one wrote into the worktree through a relative path; restored and verified). Scratch copies need `version.json`.

**Carry-overs for later stages:** (b) T4 case 2 label in `historyModel.s1TextFields`/sc1 tests is a "guard" that fails on main (SC-2b/SC-3); (c) SC-3 adds the `studio-scripts-form` / `studio-scripts-charjs` FIELD_PRESENTATION focus parts; (d) MC-4184 token chip on the 배경 HTML form (interim); (e) the 배경 HTML hint paragraph has no `aria-describedby`; SC-3 panel tests cover the `trigger` step-text dispatch.

**Next:** SC-0 releases the history-core slot when it merges. Then SC-2b (`edit/triggerOps.ts`, Opus, opus-reviewer; builders use the `replace` name vocabulary `lua`/`v2`/`v1`, span `v2`/`v1` on deletes, `list` on switch removes, and call `checkTriggerModeKept`), SC-3 (`StudioScriptsForm.svelte`, Sonnet), then SC-4. Lane A stages each after the maintainer is asked (MC-3621, MC-3622).

---

# #708 stage SC-1 handoff (2026-11-24): history registry rows and the character 배경 HTML form

**Completed:** PR "Refs #708" on `claude/708-sc1` (history-core stage, ran alone): append-only registry rows for character `backgroundHTML` and `virtualscript` (FIELD_SPECS, FIELD_PRESENTATION, TEXT_FIELD_PATHS) after the #681 S3a rows, the amended literal pins, the Character 배경 HTML form `StudioCharacterHtmlForm.svelte` mounted in `StudioDetail.svelte`, the classic link removed for ('character','html') only, `studioCharHtmlHint` in en.ts plus the seven locales, lane A's three SC-2a editorials (triggerKinds comment, move-test partition self-check, spec TS11 rule moved out of "Named exceptions"). Decisions: MC-4118 (slot to SC-1). `ownerHistory.svelte.ts`, `studioSetters.ts`, the object-list files and classic are unchanged. Older registries refuse the new records whole.

**Gates:** Gate 1 passed on round 1 (editorial). Gate 2 [EDITORIAL] on round 1: no substantive defect; the opus-reviewer ran 20 plan mutants (all killed; MS-H7 is killed by the amended item 11 in `StudioDetail.svelte.test.ts`, not by T1 as the plan says) plus 8 of its own in a TEMP copy; its survivor `o_nodestroy` (the form's teardown close, untested; `StudioDisplayForm` has the same pattern) is a known limitation.
**Known limits (PR body):** T4's second case is labelled a guard but fails on main (it stores a `set` op on a path that cannot exist before SC-1); the `%s shows its text` title is wrong for the html case; the `StudioDetail.svelte` comment on `formLive` is ambiguous; MC-4116/4117 exact times unknown.
**Routing and process:** coders were Sonnet (controller routes implement to Sonnet only), translator Sonnet, Gate 2 opus-reviewer xhigh. The harness refuses writes to a worktree other than the session's own, so the first SC-1 worktree was dropped and the branch rebuilt in this session's worktree; each writer needed an exact grant (revoked at hand-back). Mutants ran in a TEMP copy, not in the worktree.

**Next:** SC-1 releases the history-core slot when it merges. SC-0 (trigger list in the seam) needs S7-0 merged; lane A asks the maintainer before each stage start.

---

# #708 stage SC-2a handoff (2026-11-24): classic goldens and pure trigger modules

**Completed:** PR "Refs #708" on `claude/708-sc2a` adds the pure modules `triggerKinds.ts`, `triggerTemplates.ts`, `triggerV2Defaults.ts` and `triggerV2Blocks.ts` under `src/ts/studio/edit/`, two `export` keywords in `referenceTargets.ts`, and the classic-golden tests (recorder driving the real unchanged classic components in jsdom; the oracle `classicTriggerOracle.ts` holds `CLASSIC_V2ELSE_DEFAULT` and any verbatim copies it names; no app code imports it). Classic (`src/lib/SideBars/Scripts`) and all history-core files are unchanged; no locale keys.

**Decisions:** MC-4115 (start SC-2a, Sonnet orchestrator), MC-4116 (non-object effect element is a typeless row, functions never throw), MC-4117 (`replaceEffect` returns null when an Else toggle has no matching `v2EndIndent`). Both are named exceptions to TS11 parity.

**Gates:** Gate 1 passed on round 2 (round 1 rejected on the TS11-E goldens). Gate 2 rejected round 1 (edit cells passed on a `replaceEffect` that lost the edit; test-only fix) and passed round 2 as editorial. Mutants: all 29 run plan mutants were killed; only RM1's Save half (it mutates the test driver) was not run. The Gate 2 reviewer's own 11 mutants: 10 killed; the survivor X7 removes a guard that is redundant in classic too. Lane A's check: 24 of 27 own mutants killed.
**Routing note:** the workflow controller routes implement dispatches only to `sonnet-coder` on Sonnet, so both coders ran on Sonnet, not Opus as lane A asked; Gate 2 was opus-reviewer. The write guard did not recognise the session worktree, so each coder needed an exact instance grant from `register-write-scope.ps1`.

**Known deviations (recorded):** mutants ran in place in the worktree and were restored by hash, against ownership.md (lane A asks for scratch copies under %TEMP% from now on); Gate 2 round 1 F1 was a plan-level finding remediated without going back to the designer. The lane A check fix coder first edited its files through shell writes, which bypass the write-grant hook (the files were in its brief and were then granted exactly; the final edits used the Edit tool); the delta was reviewed by a fresh Sonnet reviewer (approve).
**Lane A check fixes (second push):** `runsOnEveryTrigger` reads `effect[0]` for any non-null object `effect`, as the engine does (reproducer: the object-keyed row `{"0": {type:'triggerlua'}}`); spec 3.4 `endOfLoop` wording corrected (the plan's P1 premise was false: the insert path writes it too) and the MC-4116/4117/typed-edit exceptions added to TS11; a stray 0x0B comment byte removed; 8 move cells relabelled from reproducer to guard. Open leftovers: plan R3 (opening classic's Edit form writes a key on mount) goes to SC-5 and classic retirement; the optional W8 cell; PR body device line is none (no UI change).

**Edit-cell contract (amended at Gate 2):** classic's edited row equals the input row with the typed text set; Studio must equal it directly, with no null masking.
**Known limits (PR body):** `moveEffectUp/Down` are move semantics, not classic's Alt swap; `moveEffect` is classic-compared only at the Up/Down targets; the goldens are recorded live from classic, so snapshot them before classic is retired.

**Next:** SC-2b (step builders) needs S7-0 merged; lane A asks the maintainer before each stage start. SC-1 and SC-0 also wait for the history-core slot.

---

# #708 Studio scripts kind: spec stage handoff (2026-11-24)

**Completed:** spec PR "Refs #708" adding `docs/design/studio/SCRIPTS_SPEC.md` (module and character triggers V2/V1, Lua, character background HTML, CharacterJS). No application code. Gate 1 passed on round 5 (editorial fixes applied); rounds 1-4 rejected, with a senior-advisor mechanism review after round 3. Decisions: MC-4110..4114 in `Agents/mc/708.md` (native V2 and V1 editors for all 101 effect types; import asks when Low Level Access is on; no extra ask on undo/redo/restore; CharacterJS editable text; cross-mode restore = whole-list mode switch restores as inverse replace, others refused).

**Architecture:** trigger lists reuse S7 r6 object-list ops through the history seam; every tagged trigger op carries a required `span` (`list`/`v1`/`v2`) with invariants T1-T4 (spec 4.3). The spec depends on S7-0 (`objectListOps.ts`, `objectLists.ts`, being built in #685); SC-0 needs N2-N11 from section 4.6 where S7-0 lacks them.

**Build stages (spec section 10), models and history-core status:**
- **SC-1** registry rows + 배경 HTML form: history-core (★, runs alone, short PR), Opus, Gate 2 opus-reviewer. Collision to watch: #681 S3a also appends to `FIELD_SPECS` and `TEXT_FIELD_PATHS`, amends the same literal pin in `historyModel.s1TextFields.test.ts` and edits `StudioDetail.svelte`.
- **SC-0** trigger list in the seam: history-core (★, runs alone, after S7-0 merges), Opus, opus-reviewer.
- SC-2a classic goldens and pure modules: no core, Opus (the oracle decides persisted list writes), opus-reviewer.
- SC-2b step builders: no core, Opus (persisted list writes), opus-reviewer.
- SC-3 form shell: Sonnet, opus-reviewer (security).
- SC-4 V2 event/effect lists: Sonnet, opus-reviewer (★ only if focus routing touches a core file, spec 4.3).
- SC-5 effect sheet framework + Control: Sonnet, opus-reviewer.
- SC-6..SC-9 effect categories: Sonnet, Sonnet reviewer.
- SC-10 Special/Low Level/Deprecated: Sonnet, opus-reviewer (Low Level gating).
- SC-11 V1 editor: Sonnet, opus-reviewer.
- SC-12 link removal and audit: Sonnet, Sonnet reviewer; one Note 9 layout check with synthetic data.
History-core files (spec section 10): `fieldRegistry.ts`, `historyModel.ts`, `ownerHistory.svelte.ts`, `studioSetters.ts`, `objectLists.ts` and possibly `objectListOps.ts`, plus `studioHistoryService.svelte.ts` for SC-0. SC-1 does not edit `ownerHistory.svelte.ts`. Only SC-1 and SC-0 edit them; they run one at a time under the lane A lock until each merges. #681's S3a/S3b/S3c are history-core builds queued behind S7-0, so they serialize with SC-1 and SC-0; #709's build (L2 edits `StudioDetail.svelte`) is not history-core. Suggested PR grouping is in the spec.

**Changed files:** `docs/design/studio/SCRIPTS_SPEC.md`, `Agents/mc/708.md`, this file.

**Tests:** none (docs). CI covers `docs/design/**`. All spec tests/mutants are DESIGNED, NOT DEMONSTRATED.

**Unresolved (actionable items from spec section 15 for lane A):**
- Notify the #685 S7-0 session before S7-0 merges: N9 adds per-list columns and the `span` and `created` op keys, N10 a label-agnostic listing rule, N11 a caller-supplied id; the S7-0 tables must leave room for them (else SC-0 grows or spec section 4 is revised, 4.6).
- File two follow-up tickets: "Studio: repair unreadable trigger lists" (E-a) and "Studio: drag-and-drop reorder of triggers and effects" (D8, a classic feature deferred under MC-4030).
- Also open: E-c (#714 coverage of shared-module trigger lists); K7 (homes for `showDeprecatedTriggerV2` and `showDeprecatedTriggerV1` when classic retires); the lock-list decision (Live-State lists three files, the spec's list is longer); the `areaParts.test.ts` guard grant for SC-3, SC-4, SC-5 and SC-11; lane A note on the S2 blind spot for a truthy non-boolean flag.
- Known limits in spec section 11: K10 (MAX_DELETED eviction) and K12 (fallback if S7-0 cannot record absent-list creation).

**Next stage:** lane A schedules SC-1 (can start now, independent of S7-0 but waits for any other history-core edit to merge), then SC-0 after S7-0 merges. Starts only after the maintainer is asked (MC-3621, MC-3622).

## SC-8 (Array and Dictionary)

**Completed:** PR "Refs #708" on `claude/708-sc8` (not history-core). 22 rows appended to `V2_EFFECT_SPECS`; zero new en keys, no `help` (classic has none here; MC-6180). Tests: `StudioTriggerEffectSheet.arrayDict.svelte.test.ts` (SC-7 pattern, 22 types); `triggerV2Specs.test.ts` lists now include Array and Dictionary; the picker test's and the picker-category test's spec-less example moved to `v2Random` (Others).
**Next:** SC-9 (Others, Low Level, Lorebook V2, Special, Deprecated as the spec lists); spec-less example for the picker tests moves again.

## SC-9 (Lorebook V2 and Others)

**Completed:** PR "Refs #708" on `claude/708-sc9` (not history-core). 15 rows appended to `V2_EFFECT_SPECS` (Lorebook V2 8, Others 7); zero new en keys, no `help`, no lore picker (classic has none; MC-6200). Tests: `StudioTriggerEffectSheet.loreOthers.svelte.test.ts` (SC-8 pattern, 15 types, bool touch, empty-form types); `triggerV2Specs.test.ts` lists and no-field list include the new categories; the picker tests' spec-less example moved to `v2SendAIprompt` (Low Level).
**Next:** SC-10 (Special, Low Level, Deprecated); SC-10 is not yet the last stage (SC-11, SC-12 follow). After SC-10 every V2 type has a spec, so the picker tests' spec-less example is gone.
