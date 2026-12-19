[EDITORIAL]

# Gate 1 r2 (delta): #2268 B1c screens, DESIGN-UI.md rev 2 (session b1cui)

Reviewer: opus-reviewer, fresh (not the r1 reviewer, not the designer), read-only on the repository. Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/b1cui, HEAD 2c71d8c8e0acbdf593ddd5c9f8fcbc4c6f7924b1 (verified); untracked on the tree: Agents/mc/b1cui.md, Agents/stages/2268/DESIGN-UI.md (rev 2, under review), Agents/stages/2268/GATE1-UI-r1.md. Scope: the finding-1 delta, MC-13680 (option A), editorials 2-10 of r1, regressions to existing ManagerAssistants tests and the #2338 sibling (PR #2340). Accepted r1 checks were not re-litigated.

## Summary

Rev 2 fixes r1 finding 1. With the editor as `nav.editing` and `back()` ordered dialog -> editing -> notes -> view, the header Back (`ManagerScreen.goBack` -> `assistantNav.back()`), device Back (the ManagerAssistants `backCloseHandler` -> `nav.back()`) and a non-text Escape (hotkey.ts -> `dispatchBack()` -> the same handler) each close exactly one layer. Adding the `editing` segment to `depth` is required and enough: without it the handler's snapshot stays the same, the handler returns false and the older ManagerCover bridge closes the manager. UM12 and UM13 are killed by the rows named. Editorials 2-10 are applied correctly.

No SUBSTANTIVE finding. Four EDITORIAL bindings, to be applied without re-review: the design must commit to option A now that MC-13680 has ruled (E1); one rule must clear the drafts on every `notesFor` change, with a test and mutant for the ruled "switches to another assistant" event, which currently has neither (E2); the Escape rationale (b) misnames the mechanism that prevents a double close (E3); one `notesFor` writer is missing from the invariant list (E4).

## Findings

### E1. EDITORIAL (fix-in-this-PR, binding): commit the design to MC-13680 option A

- Observation: DESIGN-UI.md line 1 still reads "PLAN READY, OPEN PRODUCT QUESTIONS". Summary item 7, section 1 "Editor and drafts", the section 2 AssistantNav row, the T-2e row and OI-7 still carry both options. T-1e(6) is "added only if option A is chosen". T-2e is "P T-2e, with ...", and P T-2e (PLAN.md:440) includes "unmount drops". Under option A that contradicts MC-13680: a Presets-tab round trip unmounts AssistantNotesManager (ManagerScreen.svelte:147-151), and the draft must survive it.
- Binding: (a) Status line becomes PLAN READY. Close OI-7 citing MC-13680. (b) Delete the option-B text from section 1, section 2 and T-2e. (c) In T-2e, replace PLAN's "unmount drops" with "unmount keeps `nav.editing` and `nav.drafts` (remount shows the editor with the draft)". (d) T-1e(6) becomes a required row of T-1e. (e) The PLAN delta under "Requirements and scope" also records that MC-13680 supersedes PLAN T-2e "unmount drops" and the AS-10 reading of "manager closes" for a tab switch. (f) Optional: add mutant UM19, "the notes manager's teardown clears `nav.editing` or `nav.drafts`", which must fail T-1e(6).

### E2. EDITORIAL (fix-in-this-PR, binding): one clearing rule, and a test for "changes assistant"

- Observation: section 1 says the drafts are "cleared whenever `notesFor` changes or closes". Section 2 is narrower and scattered:
  - `back()` clears the drafts when it closes the notes view.
  - `openDetail` and `openNotes` clear them "when the assistant differs", without saying what the assistant is compared with.
  - The ManagerAssistants leave effect sets only `editing = null`.
  - `openProfile` sets `notesFor = null` without clearing.

  The drafts Map is keyed by `'new'` or a note id, not by assistant. A path that changes the assistant without clearing would therefore show assistant A's Add draft in assistant B's editor, and Save would write it to B. That path exists: A's notes are open with a `'new'` draft, another page removes A, and the leave effect (ManagerAssistants.svelte:17-22) sets `notesFor = null` without clearing. The person then opens B and its notes. Today only `openNotes`'s "differs" check stops the leak, and that check works only if it compares with the current `notesFor` (null there). No test or mutant covers the ruled "switches to another assistant" event. T-1e(5) asserts only `nav.editing` null, and T-2e covers only the `back()` clear.
- Binding:
  - (a) State one rule: every write that changes `notesFor` (to null or to another id) also sets `editing = null` and clears `drafts`. Preferably this is one `AssistantNav` method, for example `closeNotes()`, used by `back()`, `openDetail`, `openProfile` and both leave effects (ManagerAssistants.svelte:17-22, ManagerAssistantDetail.svelte:34-39). `openNotes(id)` clears when `id !== this.notesFor`. That set equals MC-13680's events: notes view closes, a different assistant, and the manager closing (a new `nav` per ManagerScreen, ManagerCover.svelte:44-51). Nothing else clears (a tab switch and a Settings/Studio cover do not touch `notesFor`).
  - (b) Extend T-1e(5): after the list is shown, open a second assistant's detail, then its notes, then Add. The field is empty.
  - (c) Add mutant UM18, "the leave effect and `openNotes` do not clear `drafts`". It must fail T-1e(5)(b).
- Severity: the leaked text would be visible before any Save, and the path needs another page to delete the assistant. No silent data loss, so not blocks-merge. The mechanism is mostly specified; the binding makes it exact and testable.

### E3. EDITORIAL (fix-in-this-PR, wording only): the Escape rationale (b) misnames what prevents a double close

- Observation: section 2, "Escape path" (b), says that on Save or Cancel "the stop is what keeps one press to one layer: without it the document listener would call `dispatchBack()` after the editor closed". hotkey.ts calls `dispatchBack()` only when `!ev.defaultPrevented` (hotkey.ts:389; its comment at :394-395 says an inner layer marks the key handled). The editor calls `preventDefault()` on every non-composing Escape, so `preventDefault` alone already prevents the second close. `stopPropagation` keeps every other document/bubbling listener off the key, and it is what P T-2e's `document` spy observes (M45).
- Binding: reword (b) to say both calls are made and why: `preventDefault` stops hotkey.ts's `dispatchBack()`, and `stopPropagation` stops any other document listener and is what T-2e's spy asserts. No test change: M45 stays killed by the spy.
- Note: r1 finding 2 carried the same imprecision ("The editor's stopPropagation stays required for that case"). This corrects the reason, not the outcome.

### E4. EDITORIAL (nit): the invariant's writer list omits one `notesFor` writer

- ManagerAssistantDetail.svelte:34-39 also writes `nav.notesFor = null`. It cannot run while the notes view is open, because the detail is not mounted then (ManagerAssistants.svelte:39-47). The invariant `editing !== null implies notesFor !== null` therefore holds, but section 2's list of writers should name this one. E2(a) covers it.

## Checks performed (no finding)

1. **Header Back fix.** REASONED from source.
   - `goBack` on the assistants tab calls `assistantNav.back()` (ManagerScreen.svelte:100-113). With the editing layer first after `dialog`, one click closes only the editor. A second click closes the notes view and sets `notesReturnFor`.
   - The original r1 defect would fail T-1e(2)'s header step ("`manager-assistant-notes` still shown"). UM12 (`back()` skips editing) fails that step and also T-2e ("editor gone" after `nav.back()`, because `editing` stays set).
2. **Device Back.** REASONED.
   - The ManagerAssistants handler registers while `inner` is true (ManagerAssistants.svelte:27-35). `inner` does not depend on `editing`, and `editing !== null` implies `notesFor !== null`, so the handler is registered and `isOpen` is true while the editor is open.
   - `backCloseHandler` (backHandlers.ts:185-206) takes the snapshot, blurs, flushes, closes, and returns `snapshot() !== before`. Closing only the editor changes neither `notesFor` nor `view`, so `depth` must include `editing` or the handler returns false.
   - `dispatchBack()` then continues newest-first (backHandlers.ts:83-94). The ManagerCover bridge is next: it registers when `managerOpen` rises (ManagerCover.svelte:21-28), before the screen's inner handler. Its `closeManager` changes its snapshot and the manager closes. So the design's UM13 kill (T-1e(2) device step, "notes view and `manager-screen` still shown") holds.
   - Single close: the first true handler ends the press. A newer memory-host handler exists only while a request is pending, and it answers the sheet first, as intended.
   - The draft survives: it is written on every `input`, before the blur and flush.
3. **Escape.** Source read.
   - hotkey.ts returns early for a typing target (:139-147, `isTypingTarget` :500-511: INPUT, TEXTAREA, contenteditable, editContext). In the textarea, only the editor's own listener closes the editor.
   - The design's dispatch conditions for non-text controls match hotkey.ts:383-397.
   - A dialog consumes Escape in its window capture listener (accepted at r1).
   - Escape on a non-text control outside the editor (a row action, the header Back) reaches `dispatchBack()` and closes one layer, the same as device Back. No double close on any path; see E3 for the reason.
4. **Option A events.** Source read. MC-13680 rules "notes view closes", "switches to another assistant" and "manager closes".
   - The manager's close unmounts ManagerScreen and with it `nav` (`{#if shown}` around `{#await}`, ManagerCover.svelte:44-51; `createAssistantNav()` per screen, ManagerScreen.svelte:49).
   - Settings and Studio only hide and inert ManagerScreen (ManagerCover.svelte:10-13, :45), so the drafts survive.
   - A tab switch unmounts ManagerAssistants but leaves `notesFor`, `editing` and `drafts` untouched; T-1e(6) asserts the editor and the draft are back.
   - No clear is placed on an unruled event. The gap on the "changes assistant" event is E2.
5. **Existing tests.** REASONED; no test was run.
   - The only tests touching nav Back are in ManagerAssistants.svelte.test.ts: T3.5 (:456-485) and F1 (:487-). T3.5 uses `openDetail`, `openNotes`, `dispatchBack()` and `nav.back()` with `editing` null, so the changed `back()` and `depth` give the same results.
   - No test reads `depth` as a string. My grep of `src` for `.depth`, `notesFor`, `openNotes`, `createAssistantNav` and `AssistantNav` found only the T3.5 uses and production code.
   - T3.5 will now mount AssistantNotesManager inside the notes slot. Whether the existing `stores.svelte` mock suffices for its reads is an implementation detail for Gate 2, not a plan defect.
6. **#2338 sibling, PR #2340** (open, branch claude/mgrtheme). `gh pr diff 2340` (2026-12-19) changes ManagerAssistants/Detail/List/Create.svelte, ManagerAssistants.svelte.test.ts, areaParts.ts and registries/manager.ts.
   - It does not touch `assistantNav.svelte.ts`, any Back handler or `goBack`.
   - In ManagerAssistants.svelte it only adds `data-part="manager-assistants"`.
   - Its notes says the B1c mount points stay empty and untouched. Its new test asserts only the avatar slot empty (`childElementCount` on `manager-assistant-avatar-slot`), not the B1c slots.
   - Expected conflicts are textual, as OI-3 states. No behavioural regression from the nav change.
7. **Editorials 2-10 of r1.** All applied correctly:
   - 2: typing targets are corrected (but see E3).
   - 3: recorded as KL-1, worded as r1 bound it.
   - 4: a state row, a recall-row sentence, the T-3b S4 DOM value "8", and UM15.
   - 5: the `$derived` `notesView` guard, T-1e(5), and UM16 with its order caveat stated honestly.
   - 6: UM7 dropped, with the reason.
   - 7: fallback removed; synthetic params and the missing/NaN case in T-1c'; UM5b and UM14.
   - 8: one `$derived` for both the attribute and the guard; click assertions in T-1a and T-1e(4); UM17.
   - 9: both `{#key}` blocks are named (ManagerAssistants.svelte:45 verified), and `escapeBidiControls` is at `src/ts/process/mcp/bidiEscape.ts`, verified as an export with no imports.
   - 10: recorded as KL-2.
8. **Rejecting option (b) (header through `dispatchBack()`).** The reasons are accurate.
   - `dispatchBack()` runs every page handler newest-first, takes the `pageCovered()` branch first, and falls to `unhandledPress()`, which can arm the quit guard (backHandlers.ts:71-135).
   - It also blurs and flushes, inside `backCloseHandler`.
   - Option (a) state variant keeps one path per tab without those couplings. ACCEPTED as the designer's choice; r1 offered (a) or (b).

## Previous-round rebuttals

No r1 finding was rebutted: rev 2 marks all ten ADDRESSED, so there is nothing to answer ACCEPTED or NOT ACCEPTED. One item answers r1 finding 1's binding choice: rev 2 declines option (b) and gives reasons. ACCEPTED (check 8).

## Evidence

- EXECUTED:
  - `git rev-parse HEAD` and `git status --short` in the worktree. Result: 2c71d8c8e0acbdf593ddd5c9f8fcbc4c6f7924b1, three untracked Agents files.
  - `gh issue view 2338` and `gh pr list --search 2338` on yor42/RisuTanium. Result: issue OPEN; PR #2340 OPEN.
  - `gh pr diff 2340`, saved to scratch. File list and nav-related hunks as in check 6.
  - Grep over `src` for nav members (results as in check 5).
- Source reads at 2c71d8c8e: assistantNav.svelte.ts (whole), ManagerAssistants.svelte (whole), ManagerScreen.svelte (whole), ManagerCover.svelte (whole), backHandlers.ts:50-219, hotkey.ts:95-154, :355-404, :486-511, ManagerAssistantDetail.svelte:14-73, ManagerAssistants.svelte.test.ts:436-495, bidiEscape.ts (exports), PLAN.md grep for T-2e/M26-M28/M45/M52 (:440, :474-476, :493, :500), Agents/mc/b1cui.md (MC-13680).
- Every kill claim (UM12, UM13, UM18, UM19) is REASONED, not executed. No implementation exists, so neither tests nor `pnpm check` were run.

## Simpler path (advisory, MC-777)

Rev 2 already takes the structural fix r1 pointed at: every assistants-tab layer is state on `AssistantNav`, and both Back controls call one `back()`. E2 is the same idea for drafts: put draft lifetime on the single `notesFor` transition (one `closeNotes()`), not on five call sites. Otherwise none found.

## Open items

- Designer or orchestrator applies E1-E4. These are binding resolutions; no re-review is needed. Gate 2 checks that UM18 (and UM19 if added) is run and killed.
- Gate 2 records whether UM16 is killed or equivalent (carried from rev 2).

## Artifacts

- C:/Users/yor42/AppData/Local/Temp/b1cui/g1r2.md (this file)
- C:/Users/yor42/AppData/Local/Temp/b1cui/g1r2-pr2340.diff (scratch copy of `gh pr diff 2340`)

No repository file was written, and no git or index operation that writes was run.
