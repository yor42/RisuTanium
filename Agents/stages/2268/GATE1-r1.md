[REJECT]

# Gate 1 round 1: #2268 Hybrid v2 B1c memory UI plan (opus-reviewer)

## Summary

The plan is close to ready. Its consent order (ask before the flag, every exit is `dismiss`), the two writer tables, the stage split, the tiers and the gate routing all trace to MC-13360 to MC-13369 and to the B1a contract. The load-bearing citations I spot-checked hold at 62f014a5b. Five SUBSTANTIVE gaps remain. Each is a small plan amendment, not a redesign:

- S1: a missing or unmounted dialog host turns every first enable into a silent no-op, and the F6 contract does not say how long the outlet must stay mounted.
- S2: the profile "Older chats" control has no rule against optimistic state. The only segmented primitive is bind-only, so after Cancel it can show "Included" while the stored answer is exclude.
- S3: an emptied recall-count field binds to `null`, and `null` is the writer's "reset to default". The T-3b case meant to catch this passes vacuously on the default fixture.
- S4: `setRecallCount` returns `limit` for both an out-of-range value and the 256 KiB cap. Section 4 maps `limit` to the range text, so a full profile gets "Enter a whole number from 1 to 32". That breaks MC-13367.
- S5: the editor's Escape is not specified as consumed. If F6 lives in Settings, the document-level Escape steps the Settings shell back, which unmounts the manager and drops the draft (MC-13366).

There are no rebuttals to rule on; this is round 1.

## Findings

### S1. Missing host gives a silent dismiss, and the outlet's lifetime is unspecified. SUBSTANTIVE, fix-in-this-PR

- **Plan text.** B1c-1 item 1: "So does any request made while no host is mounted" (resolves at once to `dismiss`/`false`). Section 1, slot table: "Dialog outlet, once", with no lifetime stated. The B1c-3 profile section is mounted "on F6's list screen".
- **Failure scenario.** F6 mounts the outlet on its list screen, and its detail view replaces the list. When the user turns on memory in the detail view, `requestLegacyAnswer` finds no host and resolves `dismiss`, and `enableAssistantMemory` stores nothing (correct per MC-13262). The user sees no dialog and no message, and the switch stays off on every press. The same happens to Delete note / Delete all (`requestConfirm` gives false: nothing happens) and to the Included change.
  - Consent stays safe, because the failure falls on the safe side. But it converts a wiring failure into silence, and it fails AS-2, AS-8 and AS-14 with nothing to diagnose. PC-1 would catch it only if the PC row happens to exercise the failing layout.
- **Required change.**
  1. Section 1: the outlet stays mounted for as long as any B1c component is mounted (on a root shared by the list, detail and notes views, or one outlet per view).
  2. A request with no host still resolves `dismiss`/`false`, so nothing is stored. It also logs `console.error` and returns a distinguishable result (for example a `'no-host'` sentinel mapped by the caller to `refusal.failed`), so the notice region says something. Equivalently, the caller shows `refusal.failed` when the host reports itself absent.
  3. Tests: a T-1a/T-1b case where a request without a host leaves the switch off and shows `refusal.failed`; and a B1c-1 wiring test that mounts the F6 host file and serves one request from the detail view.
  4. Mutant: the no-host path stays silent.
- **B1c-1 item 4.** "Set `busy`, then await, then clear `busy`" must be a `try/finally`, and a throw must map to `refusal.failed`. Otherwise a throwing writer leaves the switch permanently ignored until remount (see E6).

### S2. The profile "Older chats" control can show consent that was not given. SUBSTANTIVE, fix-in-this-PR

- **Plan text.** B1c-3 item 2: "Moving to Included first calls `requestInclude`. Only `true` writes `include`." The wireframe shows `( Included|Left out )`.
  - T-3b checks only that "Included asks first, and Cancel writes nothing". No invariant says what the control shows.
- **Source.** `SegmentedControl.svelte` (the only segmented primitive in `src/lib/UI/GUI`) takes `value = $bindable()` (`:17`) and sets `value = opt.value` inside its own click handler (`:62`, `:93`). It has no change callback. The natural implementation binds a local, watches it and calls `requestInclude`, so the control shows "Included" while the dialog is open. After Cancel it keeps showing "Included" unless the code explicitly resets the local.
- **Failure scenario.** The stored answer is `exclude`. The user taps Included and then Cancel. The section reads "Older chats: Included" while recall leaves older chats out, which contradicts charter 3 ("Show the effective value"). It is also the profile-level counterpart of the U2 rule the plan applies to the switch.
- **Required change.**
  1. Add a U2-like invariant: the older-chats control shows the stored answer only (derived from B1a's reader, with no local copy). While the include dialog is open and after Cancel, it shows Left out.
  2. Either use radio buttons or a hand-built control that calls a handler without mutating its value, or state the reset explicitly.
  3. T-3b asserts the checked/selected state after Cancel. Mutant M43: a local value is left at Included after Cancel.

### S3. An emptied recall-count field resets the stored value. SUBSTANTIVE, fix-in-this-PR

- **Source.** `NumberInput.svelte` uses `bind:value` on `type="number"`. Svelte 5.57.3 (`package.json:120` `^5.57.3`; resolved `node_modules/svelte`, version 5.57.3) converts the value with `to_number(value) { return value === '' ? null : +value }` (`src/internal/client/dom/elements/bindings/input.js:287-288`, used at `:30` and `:74`). An empty or unparseable field therefore binds `null`.
- **Plan text.** B1c-3 item 1: `setRecallCount(value: number | null)`, where `null` deletes the key ("Use default"). Item 2: "Invalid input writes nothing and shows the range."
- **Failure scenario.** The stored count is 20. The user clears the field (or Firefox reports text it cannot parse) and the change commits. If the UI passes the bound value through, `setRecallCount(null)` deletes the key and recall silently returns to 8, with no message.
- **Test gap.** T-3b lists "0 / 33 / 2.5 / text write nothing". With the default fixture (key absent), deleting an absent key writes nothing, so the "text" case passes against the defect.
- **Required change.**
  1. The UI validates before calling. Only the "Use default" button ever passes `null`. An empty or non-finite field shows `recallInvalid` and writes nothing.
  2. T-3b runs the empty and text cases from a stored non-default value (20) and asserts the key stays 20.
  3. Mutant M44: `onChange` passes the bound value straight to `setRecallCount`.

### S4. The recall count's `limit` conflates range and byte cap, so the wrong text appears. SUBSTANTIVE, fix-in-this-PR

- **Plan text.** In the B1c-3 writer table, `setRecallCount` returns `limit` for "`value` is not an integer in 1..32" and for "the key is being added … the 256 KiB cap is checked (`limit`)". The section 4 row "set recall count | `limit` / `unreadable` | `recallInvalid` / `recallNewer`" maps both to "Enter a whole number from {min} to {max}."
- **Failure scenario.** A heavy profile has its container near 256 KiB (500 notes of about 500 bytes each is realistic for the maintainer's usage scale), and the key is absent. The user enters a valid 16 and is told to enter a whole number from 1 to 32. This contradicts MC-13367 ("a cap refusal names the limit it hit and says the limit is shared") and charter 3 ("show … how to change the outcome").
- **Required change.** Pick one:
  - (a) Range validation lives in the UI (it is needed for S3 anyway). A writer `limit` then always means the byte cap and maps to `refusal.fullSize(kb)`. The writer keeps its range guard as a defensive refusal.
  - (b) A distinct code for out-of-range.
- **Tests.** Add a T-3b case "container at the byte cap, set 16 → `fullSize` text, nothing written", and fix the section 4 row.

### S5. Escape in the editor can also step the Settings shell back and drop the draft. SUBSTANTIVE, fix-in-this-PR

- **Source.**
  - `hotkey.ts:111` installs a `document` keydown listener. At `:357-377`, Escape with Settings open calls `settingsShellEscape()`.
  - `settingsNavigation.ts:98-101` runs the shell's registered back handler directly. It does not walk the Back stack, so the editor's newer `registerBackHandler` entry is not consulted.
  - `PatternDialog.svelte:89-95` consumes Escape (`preventDefault` + `stopPropagation`) for exactly this reason: "that handler would … close an open settings panel".
- **Plan text.**
  - B1c-2 item 3: "Back and Escape close the editor and keep the draft."
  - Section 6: "Escape on an editor acts as Back does."
  - There is no requirement to consume the event. The plan calls itself host-agnostic, and Settings was the sizing packet's recommended host (SIZING H2).
- **Failure scenario.** F6 lives in Settings. The user types a draft and presses Escape. The editor closes, the event bubbles to `document`, and the shell steps back out of the notes view. The manager unmounts and the draft is dropped, which breaks MC-13366 and AS-10.
- **Required change.**
  1. The editor's Escape handler calls `preventDefault()` and `stopPropagation()`, except while the IME is composing, as `PatternDialog` does.
  2. A T-2e case asserts that an Escape dispatched in the editor does not reach a `document` listener.
  3. Mutant M45: propagation is not stopped.
- **F6 note.** Section 1 should tell F6 that its own Escape path must close the innermost B1c layer first, or leave Escape to B1c while a B1c layer is open.

### E1. AS-5 contradicts B1c-2 item 1 and MC-13365 for an unreadable answer. EDITORIAL

AS-5 says that with "an inert container **or an unreadable answer** … the notes manager shows only the reason". An unreadable legacy answer leaves a usable v1 container, and the note writers do not depend on the answer. B1c-1 item 4 and B1c-2 item 1 correctly hide the controls only for an inert container. Split AS-5 so that an unreadable answer blocks only turning memory on and changing the answer.

### E2. `enable` plus `unreadable` maps to two texts. EDITORIAL

`enableAssistantMemory` can return `unreadable` for an unreadable answer (B1a PLAN 2.3). Through its final flag write it may also return `unreadable` for an assistant record that became unreadable. It returns `deleting` whenever `assistantAcceptsWork` is false, which includes an assistant removed by an import during the dialog (`assistantModel.ts:115-117`).

Section 4 lists both "enable, set flag | unreadable (assistant)" and "enable, change answer | unreadable (answer)", but the caller receives only `(enable, 'unreadable')`. T-1c's "every (operation, reason) pair has text" cannot express this. Add the rule: on `unreadable`, the text follows the reader's answer state (`newerLegacyChoice`) and is otherwise `refusal.assistantNewer`. Add to O2 whether `enableAssistantMemory` reports a gone assistant as `deleting` or `absent`.

### E3. Gaps in the `setRecallCount` table and the profile section. EDITORIAL

- `null` when the container or the key is absent must be "ok, nothing is assigned". As written, the "container is absent → creates `{v: 1, recallCount}`" row could create `{v: 1}`.
- The add-or-grow rule also covers a replacement that gains a digit (9 → 10). Either say the cap is checked whenever the canonical size grows, or record why a one-byte overrun is accepted.
- ProfileMemorySettings does not say what it shows over an inert container. It should disable both controls and show `newerContainer`. "Use default" should also be disabled over an unreadable stored count (the writer refuses anyway).

### E4. The no-cap rationale for `changeLegacyChoice` covers only withdrawal. EDITORIAL

"No cap check, because withdrawing consent must never fail on a cap" explains the change to exclude. For the change to include, state that the write's growth is bounded by the `at` timestamp's digits and is accepted for the same reason. Otherwise, check the cap in that direction only.

### E5. T-1d scans direct imports only. EDITORIAL

U6 exists because of the runtime load graph (SIZING load-bearing risk 2: `assistantLifecycle.ts:5` imports `utilityConversation.svelte`). B1c imports B1a modules (`memoryEnable.ts`, `memoryStore.ts`) and `conversationStore.ts`. The latter is UC-free at 62f014a5b: its own imports plus `conversationModel.ts` and `checklist.ts` reach no UC. A direct-only scan would not see a later transitive regression. Make T-1d follow relative imports transitively from `src/lib/Utility/memory/*`, or say why direct is enough.

### E6. `busy` must clear in `finally`. EDITORIAL

See S1, last point. Add M46: `busy` is not cleared when the writer throws.

### E7. Paging must reset when the search or filter changes. EDITORIAL

The reused pattern resets the page count when the filter changes (`ConversationHistory.svelte:46-49`, an `$effect.pre` on `filter`). Say that search and the All / Active / Turned off filter both reset the page count to 50.

## Contract checks (what holds)

**1. Consent order.**
- Ask-before-flag holds: the switch is `$derived` from `findAssistant(id)?.memory` (`assistantModel.ts:74`, `:90-92`). M1 and T-1a "aria-checked false while the question is open" pin it.
- The exits map correctly:
  - Cancel goes to `cancel`.
  - Escape goes to `PatternDialog.cancel()`, which calls `oncancel` because `cancelSafe = !!def.actions.cancel` (`PatternWarning.svelte:85-86`, `PatternDialog.svelte:45-48`, `:89-95`).
  - Back goes through the host's own `backCloseHandler`. This is needed because `pageCovered()` does not see a PatternDialog (`alertPrompts.ts:331-333`) and `PatternDialog` registers none. The precedent is `ModeVisibilityConfirm.svelte:37-41`.
  - Unmount resolves to `dismiss`.
- The secondary answer exists for a three-button `confirm` sheet (`patternWarning.ts:36`), and first focus goes to Cancel (`patternWarning.ts:60-64`). Three consequences fit `VISIBLE_CONSEQUENCES = 3` (`:40`).
- A second enable or an import during the dialog is covered by B1a's post-ask re-check (B1a PLAN 2.3, R2-E5, E7) and by the single-pending rule. Remaining gaps: S1 and S2.

**2. Writers.**
- Both writers are copy-on-write with no await, keep unknown keys, refuse `container`/`unreadable` without rewriting, and take no assistant id. The last point matches the `setLegacyChoice` exemption (B1a E1).
- `absent` for `changeLegacyChoice` keeps the first answer inside `enableAssistantMemory` (MC-13231).
- MC-13369's direction rule is in item 2, AS-14, M40 and T-3b.
- Remaining gaps: S3, S4, E3 and E4.

**3. F6 host contract.**
- The slot table is minimal and close to sufficient. Passing the label as a string avoids `assistantLifecycle.ts`. `deleting` is non-reactive (`assistantModel.ts:100-117`), so F6 must unmount or disable B1c controls, and the plan says so.
- The Back-order claim is correct: `dispatchBack` iterates `entries.slice().reverse()` (`backHandlers.ts:83`), and the editor and dialog handlers register on open, after F6's view handler.
- Missing: the outlet's lifetime (S1) and Escape under a Settings host (S5).

**Scope.**
- Nothing exceeds the MCs. MC-13362's deferrals are respected (U7, "Use again" only).
- MC-13363 is honoured: Android-first layout, DV rows, and `min-h-11`.
- Real profiles will have no suppressions until the MC-13362 follow-up, so AssistantExcluded will normally be hidden. This is consistent with the ruling.

**Stages, LOC and tiers.** Tier 2 for each stage is sound. Opus at Gate 2 for B1c-1 (consent order) and B1c-3 (persisted writers) is right. Sonnet plus the ui-copy review for B1c-2 is proportionate: it only calls B1a writers, and its confirm-false-on-dismiss path is tested in B1c-1. One Gate 1 for all three stages and no senior advisor (no format change) are reasonable.

**Tests and mutants.**
- The classes are correctly labelled (NEW: no pre-fix base; GUARD).
- M1 to M42 mostly map to tests that would fail.
- Additions owed: M43 to M46 (S2, S3, S5, E6), the S1 no-host case and the S4 byte-cap case.
- M20 (`MAX_NOTES` mocked to 3) works only if the B1a writer reads the bound through the mocked module. O2 "exported bounds" should confirm this.

**Device rows.** Synthetic only. DV-3 uses `.rtb` built on PC by the real writers. The rows say never the Fold 7 and ask before the Tab S9. OK.

**Locales.**
- The translator writes the 7 locales in each PR, and `localeParity.test.ts:72` must pass.
- The count keys join `pluralCounts.test.ts`, whose shape (`cases` with one/five) accepts them.
- The `language.utility.history.showMore` reuse exists (`en.ts:6270`, under `utility` `:6112` and `history` `:6241`).
- The copy otherwise follows the ui-copy rules, and wording is left to Gate 2. One copy point is owed: the S4 text mapping.

## Simpler path (advisory, MC-777)

None found that removes a failure class. The shared outlet plus module-level request queue exists because `PatternDialog`'s fixed layer must sit outside scroll, transformed and inert ancestors (`ModeVisibilityConfirm.svelte:9-13`). Per-component dialogs would reintroduce that placement problem in every host. S1's cost is a lifetime sentence plus a loud no-host path, not a different mechanism. For S2, native radio inputs (or a two-button group bound one-way to the stored answer) are simpler than adapting the bind-only `SegmentedControl`.

## Evidence

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/b1cdesign`, HEAD 62f014a5b, clean except the untracked `Agents/stages/2268/` and `Agents/mc/b1cdesign.md` (`git status --short`). Execution: none beyond reading; every finding is reasoning over source.

**Read in full or in the cited ranges:**
- PLAN.md, SIZING.md, `Agents/mc/b1cdesign.md`;
- B1a PLAN sections 2 to 5 and the invariants (`Agents/stages/2257/PLAN.md:72-298`);
- `charterrec2.md` MC-13231 to MC-13234;
- charter v1.2 `:80-87` and `:138-144`;
- the ui-copy skill and THEMING rules 1 to 5.

**Citations checked at 62f014a5b (all hold):**
- `backHandlers.ts:83`, `:153-207`;
- `ModeVisibilityConfirm.svelte:9-13`, `:37-41`;
- `PatternWarning.svelte:8-19`, `:40-60`, `:91`;
- `patternWarning.ts:36`, `:40`, `:60-64`;
- `PatternDialog.svelte:45-48`, `:61-108`, `:76-85`;
- `alertPrompts.ts:331-333`;
- `assistantModel.ts:11`, `:74`, `:90-92`, `:100-117`;
- `assistantStore.ts:15`;
- `conversationStore.ts:1-11`, `:85`;
- `McpServerSheet.svelte:38-44`, `:67-69`;
- `ConversationHistory.svelte:9-10`, `:44-49`;
- `UtilityScreen.svelte:119-130`;
- `StartupResumeSwitch.svelte:30-43`;
- `en.ts:6231`, `:6270`;
- `localeParity.test.ts:72`;
- THEMING `:62`.

**Sources for the findings:**
- `assistantLifecycle.ts:1-11` (the UC import at `:5`).
- The `conversationModel.ts` and `checklist.ts` imports (no UC).
- `SegmentedControl.svelte:17`, `:62`, `:93`; `NumberInput.svelte` (`bind:value`, `type="number"`).
- `hotkey.ts:107-134`, `:357-377`; `settingsNavigation.ts:86-101`.

**Resolved dependency.** The worktree has no `node_modules`. I read `C:\Projects\RisuAI\node_modules\svelte` (version 5.57.3, matching the worktree's `package.json:120` `^5.57.3`), `src/internal/client/dom/elements/bindings/input.js:30`, `:74` and `:287-288`.

## Open items

Re-review after the plan amends S1 to S5. E1 to E7 can be folded into the same revision. Nothing needs a maintainer question: S1 to S5 are design corrections within the existing rulings.

## Artifacts

This file only (`C:/Users/yor42/AppData/Local/Temp/b1cdesign/GATE1-r1.md`). No repository writes, no index operations.
