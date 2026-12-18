# PLAN: #2268 Hybrid v2 B1c, UI for assistant cross-chat memory (designer, revision 4 (final): Gate 1 round 3 [EDITORIAL] applied)

**Base.** Worktree `C:/Projects/RisuAI/.claude/worktrees/b1cdesign`, origin/main 62f014a5b.

**Inputs.** `Agents/stages/2268/SIZING.md` (H2 superseded by MC-13360), `GRILL.md`, `GATE1-r1.md`, `GATE1-r2.md`, `GATE1-r3.md`; `Agents/mc/b1cdesign.md` MC-13360 to MC-13369; `Agents/mc/b1design.md` MC-13260 to MC-13269; `Agents/stages/2257/PLAN.md` sections 2-5, 8, 9 and invariants ("B1a PLAN" below); `Agents/mc/charterrec2.md` MC-13231, MC-13232, MC-13234; charter v1.2 sections 3 and 5; the ui-copy skill; `docs/design/THEMING.md` rules 1-5.

**B1a and B1b are not merged.** At 62f014a5b, `git ls-files src/ts/process/utility/assistants` lists no `memory*` file. Every B1a symbol below is therefore the B1a PLAN contract, not code.

**Tests.** Every new test is DESIGNED, NOT DEMONSTRATED. No defect is fixed, so the plan has no regression reproducer.

## Summary

1. **Blocked.** All three stages wait for F6 (an assistant list and detail view, not yet filed; MC-13360) and for B1a and B1b to merge.
2. **B1c-1: switch and first question.** It adds a dialog host, the per-assistant memory switch, the first-enable older-chats question and the refusal texts.
   - The switch shows `DBState` only after `enableAssistantMemory` resolves.
   - Every way out of the question is `dismiss` (MC-13262).
   - The memory block shows the current answer and links to the profile section (MC-13369).
   - Exactly one `MemoryDialogHost` per page, mounted once by F6 at its root; a second mount is refused. Every request resolves to a closed string union, and callers write only on strict equality with the consent value. A request with no host stores nothing and shows `refusal.failed` (Gate 1 S1, N1, N2).
3. **B1c-2: notes manager.** It has text search, an All / Active / Turned off filter (MC-13368), and add, edit, turn off/on, delete with a confirm, and Delete all with a danger confirm.
   - Delete all removes readable notes only (MC-13364).
   - The manager is fully usable while memory is off (MC-13365).
   - Back keeps a draft until the manager closes (MC-13366).
   - A cap refusal names the limit it hit and says the limit is shared (MC-13367).
   - The list of left-out messages has "Use again" only (MC-13362).
4. **B1c-3: profile writers and settings.** It adds `setRecallCount` and `changeLegacyChoice` to `memoryStore.ts` (MC-13361), and one "Memory for all assistants" section on F6's list screen (MC-13369).
   - Neither writer overwrites an unreadable value (MC-350; B1a I2).
   - Changing the answer to Include explains first; changing it to Don't include takes effect at once (MC-13369).
   - The older-chats control and the recall-count field show only the stored value. The UI validates the range before calling the writer, so a `limit` from the writer always means the byte cap (Gate 1 S2-S4).
5. **Host-agnostic.** Components take an `assistantId`. F6 supplies the slots, the Back handling of its own views, the one dialog host, the label string and its theme area (section 1).
6. **Gate 2.**
   - B1c-1 (consent order) and B1c-3 (persisted writers): opus-reviewer.
   - B1c-2: a fresh native Sonnet reviewer plus the ui-copy review questions.

## Requirements and scope

**In scope:**
- the switch: off by default and never auto-enrolling (charter 3; MC-13264);
- the older-chats question, asked once per profile (MC-13231, MC-13260 to MC-13262);
- inspecting, correcting and forgetting notes (charter 5; MC-13364, MC-13365, MC-13368);
- refusal texts for every reason code and every cap (MC-13265, MC-13367);
- the suppression list with "Use again" only (MC-13362);
- the recall count and changing the answer, with their writers (MC-13361, MC-13369);
- every platform Hybrid runs on, Android first (MC-13363);
- the F6 host contract (MC-13360).

**Out of scope:**
- F6 itself;
- a recall-reason display and "forget this" (MC-13362);
- any B1a/B1b behaviour beyond the two MC-13361 writers;
- the assistant delete confirmation: F6 renders `assistantDeleteConfirmText`, which already carries B1a's memory line (SIZING section 7);
- M1-W, D2-1 and the Shared Board;
- any change to the v1 format;
- author filters (MC-13368) and a usage meter (MC-13367).

## 1. Host contract with F6 (MC-13360, MC-13369)

**What F6 must merge before any B1c stage starts:**
- (a) a list of readable assistants, reachable on every platform and closed by Android Back;
- (b) a detail view, or an expanding row, for each readable assistant;
- (c) create, so that an assistant can exist on a device without an import (SIZING refuted premise 2).

Rename, delete and setting the default belong to F6 alone.

**Follow-up for lane A to file: "F6 Hybrid assistant management UI".** Its minimum shape for B1c is the list, the detail view, create, a delete that renders `assistantDeleteConfirmText`, and the slots below. F6 is designed by its own ticket.

| Slot | F6 provides | B1c component (props) |
|---|---|---|
| Detail view, "Memory" section | a mount for a readable `assistantId` | `AssistantMemoryControls` (`assistantId`, `assistantLabel: string`, `onopennotes()`, `onopenprofile()`) |
| Notes sub-view | a full-height, single-column view with F6's header; F6 registers the view-level Back handler that closes it (`registerBackHandler(backCloseHandler(...))`, `backHandlers.ts:153-207`) | `AssistantNotesManager` (`assistantId`, `assistantLabel`, `onclose`) |
| List screen, once | a "Memory for all assistants" section that `onopenprofile` scrolls to and focuses (MC-13369) | `ProfileMemorySettings` (no props) |
| Dialog host, exactly one per page | one mount at the root F6 shares across the list, detail and notes views, outside the scroll column and outside any transformed, filtered, keyed-animated or inert ancestor (`ModeVisibilityConfirm.svelte:9-13`); `background` lists the page roots to make inert. **Lifetime:** the page's; it is not remounted when the view changes. A second mount is refused (B1c-1 item 1; Gate 1 N2) | `MemoryDialogHost` (`background: readonly HTMLElement[]`) |

**F6 also:**
- **Passes the label as a string.** B1c never imports `assistantLifecycle.ts`, because that file imports UC (SIZING load-bearing risk 2).
- **Unmounts or disables B1c controls once an assistant's delete begins.** `deleting` is a plain `Set`, not reactive (`assistantModel.ts:100-117`), so B1c learns of a delete only through a `deleting` refusal.
- **Names its theme area.** B1c uses that area's role tokens and `data-part` prefix (THEMING.md rule 1 and the area-scoped selector rule, `:62`).
- **Leaves Escape to the innermost B1c layer (Gate 1 S5).** While a B1c dialog or editor is open, F6's own Escape path must not close the view underneath it.
  - B1c consumes Escape in its editor (B1c-2 item 3), and `PatternDialog` consumes it in dialogs (`PatternDialog.svelte:89-95`).
  - This matters for a Settings host. The `document` listener at `hotkey.ts:357-377` calls `settingsShellEscape()`, and that runs the shell's handler directly without walking the Back stack (`settingsNavigation.ts:86-101`).

**Back order.** B1c's inner Back handlers (open dialog, open editor) register after F6's view handler. `dispatchBack` runs the newest handler first (`backHandlers.ts:83`), so the innermost layer closes first.

## 2. Approach and stages

### B1c-1: dialog host, switch, first question, refusal texts

**1. `src/lib/Utility/memory/memoryDialogs.svelte.ts`.** It holds the registered host and at most one pending request. No request returns a boolean or any other truthy non-consent value (Gate 1 N1):

| Request | Buttons | Resolves to | Consent values |
|---|---|---|---|
| `requestLegacyAnswer(trigger)` | Cancel, Don't include, Include older chats | `'include' \| 'exclude' \| 'dismiss' \| 'no-host'` | `'include'`, `'exclude'` |
| `requestInclude(trigger)` (MC-13369) | Cancel, Include older chats | `'include' \| 'cancel' \| 'no-host'` | `'include'` |
| `requestConfirm(def, trigger)` | Cancel, the action | `'confirm' \| 'cancel' \| 'no-host'` | `'confirm'` |

- **Callers write only on strict equality with a consent value** (`=== 'include'`, `=== 'exclude'`, `=== 'confirm'`), never on a truthiness test or `!== 'cancel'`. The switch's `ask` seam returns `'include'`/`'exclude'` unchanged and maps `'dismiss'` and `'no-host'` to `'dismiss'`, the seam's type (B1a PLAN:90); it remembers `'no-host'` so the notice appears after `enableAssistantMemory` resolves.
- **Non-consent outcomes.** Cancel, Escape, Back, the registered host's unmount, and a second request made while one is pending (a programming race only, since the background is inert) resolve to `'dismiss'` or `'cancel'`.
- **No host (Gate 1 S1).** With no registered host, a request logs `console.error` and resolves `'no-host'`. Every caller stores nothing (MC-13262) and shows `refusal.failed`.
- **One host per page (Gate 1 N2).** `registerHost(token)` records the first host and returns true. While a host is registered, another registration returns false and logs `console.error` in every build (a throw would take down F6's tree; the log is what T-1b asserts). `unregisterHost(token)` acts only for the registered token: it resolves a pending request to its non-consent value and clears the registration. A refused host's unmount changes nothing.

**2. `MemoryDialogHost.svelte`.** It calls `registerHost` in `onMount` (or an `$effect`), never during component initialisation, and `unregisterHost` in that effect's teardown; when refused, it renders nothing and registers no Back handler (Gate 1 F1).
- **Why not at initialisation.** Under the app's Svelte async mode (`vite.config.ts:24`, `vitest.config.ts:6-26`), a keyed remount creates the new branch before it commits the old branch's destruction (Svelte 5.57.3 `BranchManager.ensure`, `dom/blocks/branches.js:186-236`; the repository notes the same order in `Chats.bodyReload.svelte.test.ts:4-5`), and the commit callbacks run before user effects (`reactivity/batch.js:426-431`). A registration at initialisation would find the old host still registered and be refused; a registration in an effect finds it gone.

The registered host renders `PatternWarning` (`PatternWarning.svelte:8-19`).
- **Back:** while a dialog is open, the host registers a `backCloseHandler`, as `ModeVisibilityConfirm.svelte:37-41` does. `PatternDialog` registers none, and `pageCovered()` does not see it (`alertPrompts.ts:331-333`).
- **Answer mapping.** Older-chats question: `confirm` → `'include'`, `secondary` → `'exclude'`, `cancel` → `'dismiss'`. `requestInclude` / `requestConfirm`: `confirm` → `'include'` / `'confirm'`, `cancel` → `'cancel'`.
- **Escape** is the dialog's own cancel (`PatternDialog.svelte:45-48`).
- **Unmount** calls `unregisterHost` (item 1).

**3. The dialog shape.** Both older-chats dialogs use `severity: 'confirm'` (`patternWarning.ts:36`).
- First focus goes to Cancel (`:60-64`).
- On close, focus returns to the trigger; the background is inert while open (`PatternDialog.svelte:61-108`).
- The root is `data-part-critical` (`PatternWarning.svelte:91`).
- The first-enable question has three consequences: `legacyFiles`, `legacyNotesOnly` and `legacyScope`. It has three buttons: Cancel, Don't include, and Include older chats.
- The change-to-Include dialog has two consequences, `legacyFiles` and `legacyScope`, and two buttons, Cancel and Include older chats (MC-13369).

**4. `AssistantMemoryControls.svelte`.**
- **State.** `on = $derived(findAssistant(id)?.memory === true)` (`assistantModel.ts:74`, `:90-92`). There is never a local copy.
- **Turning on (Gate 1 S1, E6).**
  - Set `busy`, then `await enableAssistantMemory(id, ask)` inside `try/finally`, and clear `busy` in `finally`.
  - `ask` wraps `requestLegacyAnswer(button)`, as item 1 describes.
  - A thrown error is logged and shows `refusal.failed`.
  - A press while `busy` is ignored.
- **Turning off.** `setAssistantMemory(id, false)`. It never asks, and it keeps the answer and the notes (B1a PLAN 2.3).
- **Results.** A refusal fills the notice. Every result re-renders from `DBState`.
- **Standing states.** These are read through B1a's reader and attached to the switch with `aria-describedby`.
  - An `inert` container or an `unreadable` answer: the switch can still turn memory off. It cannot turn memory on, and it is `aria-disabled` while off.
  - The switch can always turn memory off, because `setAssistantMemory` writes the assistant record, not the container.
- **Effective-state line.** This is the one distinctive element (section 6). It shows:
  - "On" or "Off";
  - the note count;
  - the answer, when it is readable;
  - a "Change for all assistants" link that calls `onopenprofile` (MC-13369);
  - a "Memory notes" entry that calls `onopennotes`, available in every state except an inert container (MC-13365).

**5. `memoryRefusalText.ts`.** It maps `(operation, reason, cap?)` to text (section 4).
- The map is exhaustive over B1a's `MemoryRefusal` and `AssistantRefusal` (`assistantStore.ts:15`).
- `preset-gone` and any unforeseen code fall back to `refusal.failed`.
- **State-dependent texts (Gate 1 E2).** The caller receives only `(enable, reason)`, so two reasons are resolved against current state:
  - `unreadable`: the text is `newerLegacyChoice` when the reader finds the stored answer unreadable, and `refusal.assistantNewer` otherwise.
  - `deleting`: the text is `refusal.deleting` while `isAssistantDeleting(id)` is true, and `refusal.assistantGone` otherwise. An import can remove the assistant while the dialog is open, and `assistantAcceptsWork` then reads false (`assistantModel.ts:115-117`).
- `'no-host'` and a thrown error map to `refusal.failed`.

**6. `assistantMemoryView.ts`.** A pure module that writes nothing. For one id it gives:
- the readable notes and the suppressions;
- the unreadable entries carrying the id (the B1a `describe` rule, B1a PLAN 2.4);
- the container state and the answer state;
- `capHit(view, op)`, described in B1c-2 item 4.

**7. Wiring.** The F6 host file gets the host mount at its root and the detail-view mount. The stage adds about 24 locale keys.

### B1c-2: notes manager and left-out messages

**1. `AssistantNotesManager.svelte`.**
- **Layout:** a heading with the label and the count, a search field, an All / Active / Turned off select (MC-13368), Add, the list, the unreadable-count line, and Delete all notes.
- **Memory off:** the manager stays fully usable, Add included, and a standing line, `notesOff`, says memory is off (MC-13365).
- **Inert container:** the manager shows only `newerContainer`, with no controls.

**2. Rows.** Each row has three parts.
- **Text.** Bidi controls are escaped, as `McpServerSheet.svelte:38-44` does. The text is clamped to six lines, with a Show all toggle.
- **Meta line** (`text-2`): the author (user, or an assistant via raw v1 data); "Edited {when}"; "Turned off"; the source, "From \"title\"" via `readableConversations()`, else "From a deleted chat". `conversationStore.ts:1-11` imports no UC; the lookup is at `:85`.
- **Actions.** Edit, Turn off/Turn on, Delete.

**3. Editor.**
- **Field.** A `TextAreaInput` with a code-point counter that appears from 1,800. Save is blocked above `MAX_NOTE_CODE_POINTS`.
- **Add** calls `createNote` with the user as author.
- **Edit** calls `editNote` with the text only. B1a sets `edited`; the author never changes.
- **Drafts (MC-13366).** Drafts live in a component-local `Map`, keyed by note id or `'new'`.
  - Back and Escape close the editor and keep the draft. Back uses a handler registered while the editor is open, following the precedent at `UtilityScreen.svelte:119-130`.
  - **Escape is consumed (Gate 1 S5).** The editor's keydown handler always calls `stopPropagation()`, so the key never reaches the `document` listener that steps a Settings host back (`hotkey.ts:357-377`; the window capture handler ignores Escape, `:53-64`). Unless the IME is composing (`isImeComposing`, as `PatternDialog.svelte:94`), it also calls `preventDefault()` and closes the editor; while composing, the editor stays open.
  - Reopening that note, or Add, restores its draft. A successful Save clears it. The Cancel button discards it, because Cancel is an explicit choice. Every draft goes when the manager unmounts. A refused write keeps the draft and focus.

**4. Caps (MC-13367).** A `limit` refusal shows one message. It names the limit it hit, with the number taken from B1a's exported bound, and says the limit is shared by all assistants.
- **Notes cap.** On Add, when the readable notes in the profile already reach `MAX_NOTES`, the message is `refusal.fullNotes(MAX_NOTES)`.
- **Size cap.** Every other case, including an edit that grows a note, gets `refusal.fullSize(kb)`, where `kb = MAX_BYTES / 1024`.

B1a's `limit` reason does not say which cap was hit, so `capHit` derives it from the same bounds. B1a's scope is unchanged (MC-13361 adds only the two writers).

**5. Deleting (MC-13364).** Both deletes proceed only on `=== 'confirm'` from `requestConfirm` (Gate 1 N1).
- **One note.** `severity: 'confirm'` and a 120-code-point excerpt.
- **Delete all.** `severity: 'danger'`, which has an arm delay (`PatternWarning.svelte:40-60`). The dialog states the count. When some notes are unreadable, it also says they are kept.
- **What Delete all removes.** It calls `clearAssistantNotes` and removes readable notes only. Newer-build notes and the left-out list stay (MC-13364). If B1a's `clearAssistantNotes` does otherwise when it merges (O2), B1c-2 stops and reports. It does not substitute a per-note loop.

**6. Focus.** After a delete, focus moves to the next row's first action, or else to the heading (`tabindex="-1"`). After Delete all, focus moves to the heading. After Add, focus stays in the cleared field, and the status region says `noteAdded`.

**7. `AssistantExcluded.svelte`.** It is shown only when the assistant has suppressions. Each row reads "A message in \"title\"" or "A message in a deleted chat", with its date and a "Use again" button that calls `unsuppressSource`.

**8. Rendering 500 notes on a Note 9.** 500 is the profile cap.
- **Paging.** 50 rows at first, plus 50 per Show more. This reuses the `HISTORY_PAGE` pattern and its key (`ConversationHistory.svelte:9-10`, `:44-49`; `en.ts:6270`). A change to the search text or the filter resets the count to 50, as `ConversationHistory.svelte:47-50` does for its filter (Gate 1 E7).
- **Not windowing.** Rows vary in height (up to 2,000 code points each), the tree has no windowed list (SIZING section 2), and paging caps the DOM at about 50 rows.
- **Search** runs over a `$derived` lowercase copy that is recomputed only when the container changes.
- **Measurement.** DV-3 checks this against a soft target (MC-7895).

### B1c-3: profile writers and the profile section

**1. Writers in `memoryStore.ts`.** Both are copy-on-write. Neither has an `await` between reading the live container and assigning it (B1a PLAN 2.2). Neither takes an assistant id. Both keep unknown keys, and a refusal changes nothing. **Each writer's rows are ordered: the first matching row wins**, so the inert and unreadable refusals apply before any `null` or value row (Gate 1 F2).

| Writer | Case | Result |
|---|---|---|
| `setRecallCount(value: number \| null)` | the container is inert | refused, `container` |
| | the stored value is present but not an integer in 1..32, whatever `value` is (`null` included) | refused, `unreadable`; the key is kept (MC-350; Gate 1 F2) |
| | a non-null `value` is not an integer in 1..32 | refused, `limit` (Gate 1 E-b) |
| | `value` equals the stored value | ok, nothing is assigned |
| | `value` is `null` and the key is present | deletes the key; a shrink, so no cap check |
| | `value` is `null` and the container or the key is absent | ok, nothing is assigned (Gate 1 E3) |
| | the container is absent and `value` is a number | creates `{v: 1, recallCount}` |
| | the canonical size grows (the key is added, or a replacement gains a digit, as from 9 to 10) | checks the 256 KiB cap (`limit`), following B1a's add-or-grow rule (B1a PLAN 2.2, R2-E6; Gate 1 E3); under the cap, writes the value |
| | any other number (the size does not grow) | writes the value |
| `changeLegacyChoice(choice)` | the container is inert | refused, `container` |
| | the stored answer is unreadable | refused, `unreadable` |
| | the container or the answer is absent | refused, `absent`: only `enableAssistantMemory` stores the first answer (MC-13231) |
| | the answer is the same | ok, nothing is assigned |
| | the answer is different | writes `{...stored, v: 1, choice, at: now}` with no cap check (reason below) |

**Why an unreadable recall count is refused, even on an explicit set.** MC-350 ("data a build cannot read is kept, never overwritten") and B1a I2 settle it, and `setLegacyChoice` refuses in the same way. A value such as 40 may be a newer build's valid choice. The cost: this build cannot change that value.

**Why `changeLegacyChoice` checks no cap (Gate 1 E4).** Withdrawing consent must never fail on a cap. Toward include, `'include'` and `'exclude'` are the same length, so the record can grow only by a difference in the digit count of the `at` timestamp, and there is none while `Date.now()` has 13 digits. That growth is bounded, so both directions follow one rule.

**What `limit` means for `setRecallCount` (Gate 1 S4).** The UI checks the range before it calls the writer (item 2), so a `limit` that reaches the UI always means the byte cap, and the UI shows `refusal.fullSize(kb)`. The writer keeps its range guard as a defensive refusal for other callers, and T-3a still covers it.

**2. `ProfileMemorySettings.svelte`.** It is mounted once on F6's list screen as "Memory for all assistants". The assistant blocks link to it and carry no second copy of its controls (MC-13369).
- **Recall count (Gate 1 S3).** A plain `<input type="number" min="1" max="32" step="1">`, plus a "Use default" button.
  - The field's `value` is bound one way to the effective value, and a change is committed on `change`.
  - It does not use `NumberInput`. That component uses `bind:value` on a number field (`NumberInput.svelte:20`, `:25`), and Svelte 5.57.3 binds an empty or unparseable number field as `null` (GATE1-r1). `null` is the writer's reset.
  - The commit handler reads `currentTarget.value` as a string. Only a string of digits whose integer is in 1..32 is passed to `setRecallCount`.
  - Any other input (empty, text, 2.5, 0, 33) writes nothing, shows `recallInvalid`, and resets the field imperatively with `currentTarget.value = String(effective)`. The one-way `value` has not changed, and Svelte skips writing an unchanged value, so the binding alone would leave the bad text (Gate 1 E-b).
  - Only "Use default" passes `null`.
  - The section shows the effective value, and "(default)" when that applies.
  - A `limit` refusal shows `refusal.fullSize(kb)` (item 1).
  - An unreadable stored value shows 8 with `recallNewer`. The input and "Use default" are then disabled (Gate 1 E3).
- **Older chats.**
  - When no answer exists, it shows `legacyNotAsked`. When the answer is unreadable, it shows `newerLegacyChoice`.
  - Otherwise it shows two buttons, Included and Left out, in a `role="group"` labelled by `legacyLabel` (Gate 1 S2). Each button's `aria-pressed={stored === value}` is derived from B1a's reader, with no local copy.
  - Why buttons: a button has no native checked state, so a one-way binding cannot drift. A native radio could drift (the browser checks the clicked radio before the handler runs, and a one-way `checked` does not re-sync when the stored value has not changed). `SegmentedControl` is bind-only and sets its own value in its click handler (`SegmentedControl.svelte:17`, `:62`).
  - Pressing the button that is already pressed does nothing: no dialog, no write (Gate 1 E-b).
  - Pressing Left out writes at once.
  - Pressing Included first calls `requestInclude`. Only `=== 'include'` writes `include`; `'cancel'` writes nothing, and `'no-host'` writes nothing and shows `refusal.failed` (MC-13369; Gate 1 N1).
  - Left out stays pressed while the dialog is open and after Cancel.
- **Inert container (Gate 1 E3).** Both controls are disabled, and the section shows `newerContainer`.

## 3. Switch and first question: rules

- **Off by default.** A record without `memory` reads false (`assistantModel.ts:11`). B1c never writes on mount or on view. Only the user's switch, through `enableAssistantMemory`, turns memory on (charter 3; MC-13264).
- **No optimistic state.** `aria-checked` comes from `DBState` only, so a dismiss leaves the switch off (MC-13262). The switch is `aria-busy` while busy.
- **When the question is asked.** Only inside `enableAssistantMemory`, and only while the answer is absent (B1a PLAN section 5). It is never asked on disable, over an unreadable answer or over an inert container.
- **Copy (GRILL Q5, ui-copy: outcomes, not implementation).** The question says two things: older chats may contain unmarked file text, and without them memory uses notes only. The switch help makes no unconditional promise about earlier chats. The effective-state line is the only place that states the current answer.

## 4. Refusal surfaces (MC-13265, MC-13367)

**Notice region.** Each component renders one `<p role="status" aria-live="polite">` from mount, empty at first, so that a change to it is announced. (`McpServerSheet.svelte:67-69` creates its region together with the text, which some readers miss.) The next action clears the notice. When the same text repeats, it is cleared and set again on the next frame.

**Standing states** are plain text linked through `aria-describedby`, not live regions.

| Operation | Reason | Text |
|---|---|---|
| any assistant-scoped write | `deleting` | `refusal.deleting` while `isAssistantDeleting(id)` is true, else `refusal.assistantGone` (Gate 1 E2) |
| set flag | `absent` / `unreadable` | `refusal.assistantGone` / `refusal.assistantNewer` |
| enable | `absent` | `refusal.assistantGone` |
| any container write | `container` | `newerContainer` |
| enable | `unreadable` | `newerLegacyChoice` when the stored answer is unreadable, else `refusal.assistantNewer` (Gate 1 E2) |
| change answer | `unreadable` | `newerLegacyChoice` |
| edit, delete, turn off/on, use again | `absent` / `unreadable` | `refusal.noteGone` / `refusal.noteNewer` |
| add, edit that grows | `limit` | `refusal.fullNotes(max)` or `refusal.fullSize(kb)` (B1c-2 item 4) |
| set recall count | `limit` / `unreadable` / `container` | `refusal.fullSize(kb)`, because the range is validated before the call (Gate 1 S4) / `recallNewer` / `newerContainer` |
| set recall count, before the call | input not an integer in 1..32 | `recallInvalid` |
| change answer | `absent` | `legacyNotAsked` |
| any request | `'no-host'`, or a thrown error | `refusal.failed` (Gate 1 S1) |
| `preset-gone`, unforeseen | any | `refusal.failed` |

## 5. Copy table (`language.utility.memory`; draft under the ui-copy skill)

**Style:** sentence case, straight quotes, American English and proper plurals (MC-5630, MC-5631); names are quoted as `assistantDeleteConfirm` quotes them (`en.ts:6231`). **Translation:** the translator writes the 7 non-English locales (cn, de, es, ja, ko, vi, zh-Hant) in each stage's PR (MC-058). **Tests:** `localeParity.test.ts:72` must pass; the count keys `summaryNotes`, `notesUnreadable`, `clearCount` and `clearKeepsNewer` join `pluralCounts.test.ts`. **Reused keys:** `language.cancel` and `language.utility.history.showMore(count)`.

| Keys | English draft |
|---|---|
| `switchLabel`; `switchHelp` | Memory across chats; When on, this assistant can use its notes and, if you include them, older chats. |
| `summaryOn`, `summaryOff`; `summaryNotes(count)` | On, Off; No notes / 1 note / {count} notes |
| `summaryChatsIn` / `summaryChatsOut`; `profileLink` | Older chats included / Older chats left out; Change for all assistants |
| `legacyTitle`; `includeTitle` | Use older chats for memory?; Include older chats? |
| `legacyFiles` | Older chats may contain text from attached files that isn't marked. |
| `legacyNotesOnly` | If you don't include them, memory uses notes only. |
| `legacyScope` | Your answer applies to all assistants. |
| `legacyInclude` / `legacyExclude` | Include older chats / Don't include |
| `newerContainer` | Memory was saved by a newer version of the app and can't be used or changed here. |
| `newerLegacyChoice` | Your answer about older chats was saved by a newer version of the app, so it can't be changed here. |
| `refusal.deleting`; `refusal.failed` | This assistant is being deleted.; Couldn't change memory. |
| `refusal.assistantGone` / `refusal.assistantNewer` | This assistant no longer exists. / This assistant was saved by a newer version of the app and can't be changed here. |
| `refusal.noteGone` / `refusal.noteNewer` | This note no longer exists. / This note was saved by a newer version of the app and can't be changed here. |
| `refusal.fullNotes(max)` | Note not saved. Memory holds up to {max} notes, shared by all assistants. |
| `refusal.fullSize(kb)` | Not saved. Memory is limited to {kb} KB, shared by all assistants. |
| `notesOpen`; `notesHeading(name)` | Memory notes; Memory notes of "{name}" |
| `notesOff` | Memory is off for this assistant, so these notes aren't used. |
| `notesEmpty` / `notesNoMatch`; `notesSearch` | No notes / No notes match; Search notes |
| `filterLabel`, `filterAll`, `filterActive`, `filterOff` | Show, All notes, Active, Turned off |
| `noteAdd`, `noteField`, `noteSave`, `noteAdded` | Add note, Note, Save, Note added |
| `noteLength(count, max)`; `noteTooLong(max)` | {count} / {max}; Notes can be up to {max} characters. |
| `noteEdit`, `noteTurnOff`, `noteTurnOn`, `noteDelete`, `noteOff` | Edit, Turn off, Turn on, Delete, Turned off |
| `noteShowAll` / `noteShowLess` | Show all / Show less |
| `authorYou` / `authorAssistant` / `edited(when)` | Written by you / Written by the assistant / Edited {when} |
| `sourceChat(title)` / `sourceGone` | From "{title}" / From a deleted chat |
| `notesUnreadable(count)` | 1 note was saved by a newer version of the app and isn't shown. It's kept. / {count} notes were saved by a newer version of the app and aren't shown. They're kept. |
| `deleteNoteTitle`, `deleteNoteDo` | Delete this note?, Delete note |
| `clearAll`; `clearTitle(name)` | Delete all notes; Delete all memory notes of "{name}"? |
| `clearCount(count)` | 1 note is deleted permanently. / {count} notes are deleted permanently. |
| `clearKeepsNewer(count)` | 1 note saved by a newer version of the app is kept. / {count} notes saved by a newer version of the app are kept. |
| `excludedHeading`; `excludedRow(title)` / `excludedRowGone`; `excludedUndo` | Left out of memory; A message in "{title}" / A message in a deleted chat; Use again |
| `profileHeading` | Memory for all assistants |
| `recallLabel`; `recallHelp(min, max, def)` | Items recalled per message; {min} to {max}. Default {def}. |
| `recallDefault`, `recallReset`; `recallInvalid(min, max)` | (default), Use default; Enter a whole number from {min} to {max}. |
| `recallNewer(def)` | Set by a newer version of the app. This version uses {def}. |
| `legacyLabel`, `legacyIncluded`, `legacyLeftOut` | Older chats, Included, Left out |
| `legacyNotAsked` | Not answered yet. You're asked when you first turn on memory. |

**Keys per stage:** about 24 in B1c-1, about 32 in B1c-2 and about 10 in B1c-3. The ui-copy review at each Gate 2 settles the wording, including "Left out of memory", which gives no origin (GRILL observation).

## 6. Visual direction, accessibility, wireframes

**Visual direction (frontend-design, subordinate to tokens).**
- Only the host area's role tokens; no literal colours or sizes (THEMING rule 1).
- No all-caps eyebrows, no card kit, no decorative numbering, no decorative icons.
- The one memorable element is the effective-state line: a single quiet `text-2` sentence ("On, 12 notes, older chats left out") followed by its link.
- Motion only in answer to an action. The switch knob may use the area's motion token, with no motion under reduced motion (rule 4).
- A visible focus ring on every control, every control `min-h-11`, and a single column at 360 dp with row actions wrapping under the text.

**Parts.** `<area>-memory-switch`, `-summary`, `-notice`, `-notes`, `-note`, `-note-actions`, `-note-editor`, `-search`, `-excluded` and `-profile`. Dialogs keep their critical `pattern-warn-*` parts.

**Accessibility.**
- **Switch.** A `<button role="switch" aria-checked>` with `aria-describedby`, the idiom of `StartupResumeSwitch.svelte:30-43`. It uses `aria-disabled` rather than `disabled`, so it stays focusable and its reason is read; it needs its own click guard.
- **Dialogs.** `alertdialog` with the opening text announced (`PatternDialog.svelte:76-85`). Tab is trapped, Escape and Back act as Cancel, and focus returns to the trigger.
- **Note actions.** Each `aria-label` carries the note's excerpt.
- **Fields.** Search and the filter have visible labels. The counter is not live; over the cap, the over-cap text becomes the field's description.
- **Keyboard.** Every action is reachable with Tab and fires on Enter or Space. Escape on an editor acts as Back does and is consumed (MC-13366; Gate 1 S5).
- **Older-chats buttons.** The group is labelled, and `aria-pressed` comes only from the stored answer (Gate 1 S2).

**Wireframes.**

```
Switch block (F6 detail)               Change to Include (sheet)
+------------------------------------+ +----------------------------------+
| Memory across chats        [ o--] | | Include older chats?             |
| When on, this assistant can use   | | - Older chats may contain text   |
| its notes and, if you include ... | |   from attached files that ...   |
| On, 12 notes, older chats left out| | - Your answer applies to all ... |
|   [Change for all assistants]     | | [ Cancel ]  (first focus)        |
| [ Memory notes                  > ]| | [ Include older chats ]          |
| (status line, empty)              | +----------------------------------+
+------------------------------------+
Notes manager (F6 sub-view)            F6 list screen, once
+------------------------------------+ +----------------------------------+
| < Memory notes of "Mina"   12 notes| | Memory for all assistants        |
| Memory is off for this assistant...| | Items recalled per message [ 8 ] |
| [ Search notes                    ]| | 1 to 32. Default 8. [Use default]|
| Show [ All notes v ]   [ Add note ]| | Older chats ( Included|Left out )|
| Prefers metric units in answers.   | +----------------------------------+
| Written by you, edited Dec 18      |
| [Edit] [Turn off] [Delete]         |
| [ Show more (12 left) ]            |
| 2 notes were saved by a newer ...  |
| Left out of memory                 |
| A message in "Trip plan" [Use again]
| [ Delete all notes ]               |
+------------------------------------+
```

## 7. Stages

| Stage | Non-test LOC | Test LOC | Tier | Gate 2 | Depends on | Serialization |
|---|---|---|---|---|---|---|
| B1c-1: dialog host, switch, first question, refusal texts, view helper, F6 mounts | 330-480 | 500-700 | 2 | opus-reviewer (consent order: ask before flag; dismiss stores nothing; strict consent equality) | B1a #2266, B1b #2267, F6 merged | `en.ts` + 7 locales; the F6 host file |
| B1c-2: notes manager, drafts, cap texts, left-out list | 390-570 | 550-800 | 2 | fresh native Sonnet + ui-copy review questions (Opus copy review for destructive strings, ui-copy.md step 4) | B1c-1 | `en.ts` + 7 locales; the F6 host file |
| B1c-3: two writers, profile section | 170-270 | 330-480 | 2 | opus-reviewer (persisted writers, MC-13361) | B1c-1 | `memoryStore.ts`; `en.ts` + 7 locales; the F6 host file |

One Gate 1 covers all three stages. No senior-advisor review is needed: the format does not change (both writers write existing v1 members, B1a PLAN section 3), and the UI is cheap to reverse. B1c-2 and B1c-3 may land in either order after B1c-1.

## Expected files

**New, in `src/lib/Utility/memory/`:** `memoryDialogs.svelte.ts` (60-90 lines), `MemoryDialogHost.svelte` (70-100), `AssistantMemoryControls.svelte` (120-170), `memoryRefusalText.ts` (40-60), `assistantMemoryView.ts` (50-80), `AssistantNotesManager.svelte` (290-420), `AssistantExcluded.svelte` (60-90), `ProfileMemorySettings.svelte` (110-170).

**Changed:** `memoryStore.ts` (+50-90); the F6 host file (+2-6 per stage); `en.ts` and the 7 locale files; `pluralCounts.test.ts`.

## Invariants and compatibility

- **U1** No B1c read or mount writes `DBState`, and components keep no saved state. A draft is in-memory UI state that is never persisted (B1a I1).
- **U2** The switch shows the stored flag and is never set before `enableAssistantMemory` resolves.
- **U3** Every request resolves to a closed string union; none returns a boolean or another truthy non-consent value. Cancel, Back, Escape, the registered host's unmount and a second request resolve to `'dismiss'` / `'cancel'`; a missing host resolves to `'no-host'`. Callers write only on strict equality with a consent value, so none of these stores anything (MC-13262, MC-13369; B1a I13; Gate 1 N1).
- **U4** Only the user's switch turns memory on (charter 3; MC-13264).
- **U5** The two writers never write an inert container, never overwrite an unreadable value, keep unknown keys, and change nothing on refusal (MC-350, MC-13265; B1a I2, I12).
- **U6** No B1c module has a runtime import, direct or transitive, of UC (`utilityConversation.svelte.ts`) or `assistantLifecycle.ts`. No B1c module imports `defaultAssistant` (MC-13232) or any `stores.svelte` binding other than `DBState`; `import type` is allowed (Gate 1 E-a).
- **U7** There is no recall-reason display and no "forget this" (MC-13362).
- **U8** Profile-wide values (the answer, the recall count, the caps) are shown with their scope and edited in one place (charter 3; MC-13367, MC-13369).
- **U9** Delete all removes readable notes only (MC-13364).
- **U10** The older-chats control and the recall-count field show only the stored value. Neither keeps a local copy, and neither shows a value the user has not confirmed (charter 3; Gate 1 S2, S3).
- **U11** Exactly one dialog host serves a page; a second mount renders nothing and logs, and only the registered host's unmount settles a request. A request with no host stores nothing and shows a reason. No B1c action fails silently (MC-13262; Gate 1 S1, N2).
- **U12** Escape in a B1c layer closes only that layer (MC-13366; Gate 1 S5).
- **Compatibility.** No format change. `.bin` and `.rtb` behaviour stays as B1a defines it (MC-13263, MC-13269). Upstream data is untouched (MC-175, MC-223). v1 stays frozen (MC-350).

## Acceptance scenarios

- **AS-1** A new assistant shows memory off. Viewing it writes nothing.
- **AS-2** The first enable asks.
  - Include and Don't include each store the answer and turn memory on.
  - Cancel, Back, Escape and leaving the view store nothing and leave memory off; the next attempt asks again.
  - With no dialog host mounted, turning memory on leaves the flag off and stores no answer, and shows `refusal.failed`. Delete note and Delete all remove nothing, and the change to Included leaves the stored answer unchanged; each shows `refusal.failed` (Gate 1 S1, N1).
  - With a second host mounted, one dialog appears; unmounting the second host leaves it open (Gate 1 N2).
- **AS-3** A second assistant turns on without asking.
- **AS-4** Turning off never asks and keeps the answer and the notes.
- **AS-5** With an inert container: memory cannot be turned on, and the reason is shown; memory can be turned off; the notes manager and the profile section show only the reason; nothing is written.
- **AS-5b** With an unreadable answer (Gate 1 E1): memory cannot be turned on, and the answer cannot be changed; the reason is shown; memory can be turned off; the notes manager stays fully usable (MC-13365).
- **AS-6** For an assistant being deleted, every action shows the deleting text and writes nothing.
- **AS-7** Add, edit, turn off/on and delete all work, including while memory is off; the manager then shows `notesOff` (MC-13365). An edit keeps the author and shows Edited.
- **AS-8** Deleting one note asks for confirmation. Delete all asks through a danger confirm that names the count and the newer-build notes that are kept. It removes readable notes only, and the left-out list stays. Cancel changes nothing (MC-13364).
- **AS-9** A write past a cap is refused. The message names the limit hit, using the exported number, and says the limit is shared by all assistants. The draft stays (MC-13367).
- **AS-10** Back or Escape in the editor keeps the draft. Reopening that note, or Add, restores it. Save clears it, Cancel discards it, and closing the manager drops it (MC-13366). Escape is consumed, so a Settings host does not step back out of the notes view (Gate 1 S5).
- **AS-11** Search, combined with All / Active / Turned off, finds notes (MC-13368). A change to either resets paging to 50 (Gate 1 E7).
- **AS-12** Left-out messages are listed, and Use again removes a suppression.
- **AS-13** The recall count shows its effective value and scope. Set, reset and invalid input behave as described in B1c-3. An emptied or unparseable field writes nothing, keeps the stored value and shows it again in the field (Gate 1 S3, E-b). At the byte cap, a valid value is refused with `refusal.fullSize` (Gate 1 S4). An unreadable value shows 8 and is never rewritten.
- **AS-14** Changing the answer to Include explains first (Cancel has first focus); changing it to Don't include takes effect at once; pressing the answer already stored does nothing (Gate 1 E-b). The assistant block shows the answer and links to the profile section; there is no second copy of the controls (MC-13369). The control shows only the stored answer: Left out stays pressed while the dialog is open and after Cancel (Gate 1 S2).
- **AS-15** Android: Back closes the innermost layer; a single column at 360 dp; touch targets of at least 44 px; the editor stays above the keyboard.
- **AS-16** 500 notes are usable on a Note 9 (soft target).
- **AS-17** Locale parity and plural forms pass.

## Required tests

**Classes.** **NEW:** there is no pre-fix base, because the symbols do not exist yet; the test's value is the mutants it kills. DESIGNED, NOT DEMONSTRATED. **GUARD:** passes both before and after. The staging base is origin/main after B1a, B1b and F6 merge.

**Fixtures (MC-329).** Assistants come from `createAssistant`. Notes and suppressions come from B1a's writers. Conversations come from the conversation store's own writers. Newer-build data is raw JSON of the kind a later build would leave: a `v: 2` container, a `v: 2` note carrying the id, an answer of `{v: 2}`, and `recallCount: 40`. An assistant-authored note is raw v1 `NoteRecord` JSON, because no writer creates one.

**Environment.** vitest with `// @vitest-environment jsdom`, `mount`/`flushSync`/`unmount`, and `resetBackHandlersForTests` (SIZING section 6); the dialog module's registration is reset between tests. Paths are under `src/lib/Utility/tests/` unless named.

| ID | Covers | Class | Fixture |
|---|---|---|---|
| T-1a `AssistantMemoryControls.svelte.test.ts` | AS-1 to AS-6: no write on mount; `aria-checked` false while the question is open; include / exclude / cancel; a second assistant is not asked; disable never asks; inert and unreadable states; the deleting text; a double press starts one flow; the status region exists from mount; the answer is shown in the line; `onopenprofile` and `onopennotes` fire, with the notes entry present while off; with no host mounted, a press leaves `memory` false in `DBState`, stores no answer and shows `refusal.failed` (S1, N1); a throwing `enableAssistantMemory` shows `refusal.failed`, and a later press starts a new flow (E6) | NEW | real writers; raw newer JSON; no host for the S1 case |
| T-1b `MemoryDialogHost.svelte.test.ts` | the three-button mapping; the two-button `requestInclude` (no Don't include button, first focus on Cancel, `'include'` only on Include); every outcome of every request is one of its listed strings (`typeof` string, never a boolean) (N1); Escape, `dispatchBack()` and the registered host's unmount give `'dismiss'` / `'cancel'`; a second request gives `'dismiss'` / `'cancel'`; a missing host gives `'no-host'` and logs `console.error` (S1); **two hosts mounted:** the second logs `console.error`, a request renders exactly one `alertdialog` and registers one Back handler; unmounting the second host leaves the request pending and the dialog shown, and unmounting the first then resolves it to `'dismiss'` (N2); inside a `{#key}` harness around the host, bumping the key and then making a request renders exactly one dialog, logs no `console.error` and does not resolve `'no-host'` (F1); focus returns to the trigger; the background is inert; the root is `data-part-critical`; the consequence lines equal the `legacy*` keys | NEW | trigger and background elements; a `{#key}` harness |
| T-1c `memoryRefusalText.test.ts` | every (operation, reason) pair has text; `deleting` differs from `absent`; the E2 rules: `(enable, unreadable)` gives `newerLegacyChoice` when the stored answer is unreadable and `refusal.assistantNewer` when it is readable; `deleting` for an id that is neither deleting nor found gives `refusal.assistantGone` | NEW | reader states built as in T-1a |
| T-1d `memoryImports.test.ts` | U6 (E-a, following B1a T-B11, B1a PLAN:348): (i) a transitive runtime-import closure from `src/lib/Utility/memory/*` (relative and `src/...` specifiers, `import type` and dynamic imports excluded, never `node_modules`) contains neither `utilityConversation.svelte.ts` nor `assistantLifecycle.ts`; (ii) a direct named-binding check on each B1c file: no `defaultAssistant`, and every runtime binding imported from `stores.svelte` is `DBState` | GUARD (new files) | source files |
| T-1e `<F6 host>.memoryOutlet.svelte.test.ts`, beside the F6 host file | S1 wiring from each view (E-c): mount the F6 host; (1) detail view: turn memory on, the older-chats question appears, and an answer is stored; (2) notes view: Delete note shows the confirm, and confirming removes the note; (3) list view: pressing Included shows the explanation, and confirming stores `include` | NEW | real writers |
| T-2a `AssistantNotesManager.svelte.test.ts` | AS-7 to AS-9: only this assistant's notes; the unreadable count includes only entries carrying the id; Add as the user, also while off, with `notesOff` shown; edit sets `edited` and keeps an assistant author; turn off/on; delete with confirm, where Cancel changes nothing; Delete all's danger text (the count, plus the kept line only when non-zero); after Delete all, the unreadable notes carrying the id and the suppressions remain; cap texts equal `fullNotes(MAX_NOTES)` and `fullSize(...)`, with `MAX_NOTES` mocked to 3 to prove the number is not a literal; `limit` keeps the draft; an inert container shows no controls; with an unreadable answer the manager stays fully usable (E1); with no host, Delete note and Delete all show `refusal.failed` and the notes are unchanged (S1, N1); focus after a delete | NEW | two assistants, mixed notes, full-size container |
| T-2b `AssistantNotesManager.paging.svelte.test.ts` | AS-11, AS-16 logic: 120 notes give 50 rows, and Show more adds 50; search ignores case; after Show more, a change to the search or the filter shows 50 rows again (E7); All / Active / Turned off; no author filter option; the counter counts code points (2,000 emoji are allowed, 2,001 are blocked) | NEW | 120 notes via `createNote` |
| T-2c `AssistantExcluded.svelte.test.ts` | AS-12: only this assistant's suppressions; the title, or the deleted-chat text; Use again unsuppresses exactly that key; hidden when there are none | NEW | `suppressSource` |
| T-2d `assistantMemoryView.test.ts` | per-id notes; unreadable entries carrying the id; states; `capHit` | NEW | raw and writer-built |
| T-2e `AssistantNotesManager.drafts.svelte.test.ts` | AS-10: Back and Escape keep the draft; reopening restores it; Add and edit drafts are separate; Save clears; Cancel discards; unmount drops; an Escape keydown dispatched in the editor never reaches a spy listener on `document`; with `isComposing` set, Escape still does not reach `document` and the editor stays open (S5) | NEW | notes via `createNote`; a `document` keydown spy |
| T-3a `src/ts/process/utility/assistants/tests/memoryStore.profile.test.ts` | every row of the B1c-3 writer table, in order; a stored `recallCount: 40` with `value` `null` is refused `unreadable` and the key stays 40 (F2); including `null` over an absent container or key (nothing assigned) and 9 to 10 at the byte cap (`limit`) (E3); a refusal leaves the container reference and its content unchanged; an equal value writes nothing | NEW | absent, usable, inert, unreadable count and answer, a container at 256 KiB |
| T-3b `ProfileMemorySettings.svelte.test.ts` | AS-13, AS-14: the default; set 20; from a stored 20, an empty field, text, 2.5, 0 and 33 each leave the key at 20, show `recallInvalid` and leave the field's DOM value `"20"` (S3, E-b); Use default removes the key; with the container at the byte cap and the key absent, 16 shows `refusal.fullSize` and writes nothing (S4); an unreadable value shows 8, with the input and Use default disabled; an inert container disables both controls and shows `newerContainer` (E3); the absent / unreadable / readable answer views; Left out writes at once; Included asks first; while the dialog is open and after Cancel, Left out has `aria-pressed="true"`, Included `"false"`, and the stored answer is still exclude (S2); pressing Included while the stored answer is include, and Left out while it is exclude, opens no dialog and writes nothing (E-b); with no host, Included shows `refusal.failed` and the stored answer is still exclude (S1, N1) | NEW | as T-3a |
| T-L `localeParity.test.ts`, `pluralCounts.test.ts` | AS-17 | GUARD | locale tables |

## Mutants to kill

| ID | Mutation | Test that must fail |
|---|---|---|
| M1 | The switch sets local `on = true` before the await. | T-1a |
| M2 | `cancel` maps to `exclude`. | T-1b |
| M3 | `secondary` maps to `include`. | T-1b |
| M4 | The host registers no Back handler. | T-1b |
| M5 | The registered host's unmount leaves the promise pending. | T-1b |
| M6 | A second request replaces the first. | T-1b |
| M7 | Disable calls `enableAssistantMemory`. | T-1a |
| M8 | An inert container leaves turning on enabled. | T-1a |
| M9 | The status region is rendered only together with its text. | T-1a |
| M10 | The `busy` guard is removed. | T-1a |
| M11 | `deleting` maps to the `absent` text. | T-1c |
| M12 | The view counts unreadable notes of every assistant. | T-2d, T-2a |
| M13 | The list shows another assistant's notes. | T-2a |
| M14 | Edit is implemented as delete plus create. | T-2a |
| M15 | Cancel on Delete all still clears. | T-2a |
| M16 | The Delete all confirm omits the kept line. | T-2a |
| M17 | Delete all also removes suppressions or unreadable notes (for example by calling `removeAssistantMemory`). | T-2a |
| M18 | Add is hidden or disabled while memory is off. | T-2a |
| M19 | `notesOff` is not shown while memory is off. | T-2a |
| M20 | The cap text uses a literal 500. | T-2a (mocked bound) |
| M21 | `capHit` names the size cap for a full note count. | T-2d, T-2a |
| M22 | A refused add clears the draft. | T-2a |
| M23 | The page size is unbounded. | T-2b |
| M24 | The counter uses `.length`. | T-2b |
| M25 | Search is case-sensitive. | T-2b |
| M26 | Back discards the draft. | T-2e |
| M27 | Add restores another note's draft. | T-2e |
| M28 | Save leaves the draft. | T-2e |
| M29 | Use again unsuppresses by conversation only. | T-2c |
| M30 | `requestInclude` shows Don't include or focuses Include first. | T-1b |
| M31 | `setRecallCount` overwrites an unreadable value. | T-3a |
| M32 | `setRecallCount` writes an inert container. | T-3a |
| M33 | The range accepts 0 or 33. | T-3a |
| M34 | `null` leaves the key in place. | T-3a |
| M35 | A writer builds a fresh container, dropping unknown keys. | T-3a |
| M36 | `changeLegacyChoice` writes over an absent answer. | T-3a |
| M37 | `changeLegacyChoice` overwrites an unreadable answer. | T-3a |
| M38 | `changeLegacyChoice` checks the byte cap. | T-3a |
| M39 | `changeLegacyChoice` drops the record's unknown keys. | T-3a |
| M40 | Moving to Left out opens a dialog, or moving to Included writes without one. | T-3b |
| M41 | The settings UI clamps 33 to 32 and writes it. | T-3b |
| M42 | The input for an unreadable count stays enabled. | T-3b |
| M43 | The older-chats control keeps a local value that is set before the dialog or left at Included after Cancel. | T-3b |
| M44 | The recall field's commit passes the bound value (`null` for an empty field) straight to `setRecallCount`. | T-3b |
| M45 | The editor does not stop Escape's propagation. | T-2e |
| M46 | `busy` is not cleared when `enableAssistantMemory` throws. | T-1a |
| M47 | The no-host path resolves `dismiss` silently, with no `refusal.failed`. | T-1a, T-1b |
| M48 | Delete note ignores `'no-host'` and shows no text. | T-2a |
| M49 | A `limit` from `setRecallCount` maps to `recallInvalid`. | T-3b |
| M50 | `(enable, unreadable)` always maps to `newerLegacyChoice`. | T-1c |
| M51 | A change to the search or the filter keeps the expanded page count. | T-2b |
| M52 | The editor closes on Escape while the IME is composing. | T-2e |
| M53 | The profile section writes `include` on a truthy `requestInclude` result (`if (r)` or `r !== 'cancel'`). | T-3b (no-host case) |
| M54 | Delete note and Delete all proceed on a truthy `requestConfirm` result. | T-2a (no-host case) |
| M55 | `registerHost` accepts a second host, which also renders the pending request. | T-1b |
| M56 | `unregisterHost` ignores the token, so any host's unmount settles the request. | T-1b |
| M57 | Pressing the already-pressed Included opens the dialog. | T-3b |
| M58 | Invalid recall input relies on the one-way binding and makes no imperative field reset. | T-3b |
| M59 | `registerHost` runs at component initialisation instead of in `onMount` or `$effect`. | T-1b (`{#key}` case) |
| M60 | `setRecallCount` checks the `null` rows before the unreadable row, so `null` deletes an unreadable key. | T-3a (stored 40, `null`) |

Mutant runs use scratch only and run in the background (CLAUDE.md rule 5).

## PC and device rows

Synthetic data only. The PR's own session writes these rows from its diff (MC-2713).

- **PC-1 (B1c-1, desktop and browser):** create an assistant in F6, turn memory on, Cancel; on again, Include; a second assistant turns on without asking; the link opens the profile section.
- **PC-2 (B1c-1, keyboard only):** Tab to the switch, Space; focus on Cancel; Tab trapped; Escape cancels; focus back on the switch.
- **PC-3 (B1c-2):** with memory off, add, edit, turn off, delete; type a draft, Escape, reopen (draft back); Delete all with its arm delay; restart.
- **PC-4 (B1c-3):** recall count 1, 32, 0, "abc", Use default; answer to Include through the dialog, back to Left out at once; restart.
- **DV-1 (Note 9):** 360 dp; sheets stack; targets at least 44 px; no horizontal scroll; TalkBack reads switch name, state and reason (tbdriver).
- **DV-2 (Note 9):** hardware Back closes the question (nothing stored), then the editor (draft kept), then the notes view.
- **DV-3 (Note 9, DIAG, soft target MC-7895):** 500 notes restored from a full `.rtb` built on PC by the real writers; manager open-to-paint and search latency; `pm clear` allowed; never the Fold 7; ask before the Tab S9.
- **DV-4 (Note 9):** editing the last note keeps the field and Save above the keyboard.
- Newer-build containers: unit tests only (O5).

## Risks and trade-offs

- **Waiting for F6 (MC-13360).** B1a and B1b stay dormant longer, and the slots may change once F6 is designed. The slot table fixes only the B1c side.
- **An unreadable recall count** cannot be changed in this build. This is accepted under MC-350.
- **Paging instead of windowing.** A user with 500 notes needs Show more or search.
- **`capHit` is derived on the B1c side.** If B1a's cap-check order differs, the wrong limit could be named. T-2d pins it against B1a's merged writer, and O2 confirms the order.
- **A draft lives only as long as the manager.** Closing the manager drops it (MC-13366).
- **The single host depends on F6's wiring.** A missing host, or a page root that remounts with an overlap (a second host refused while the first is still leaving), leaves the page without a host until the next mount. B1c does not repair that by design: there is no promotion queue, because the slot table already forbids keyed or animated ancestors and registering in `onMount` covers a plain keyed remount (Gate 1 F1). It makes the failure visible: each request then stores nothing, shows `refusal.failed` and logs. T-1e checks F6's wiring from all three views (Gate 1 S1, N2, E-c).
- **Strict equality is a convention, not a type rule.** TypeScript accepts `if (r)` on a string union. The unions make every non-consent value explicit, and M53, M54 and the no-host cases pin each caller; Gate 2 checks every request call site (Gate 1 N1).
- **`legacyNotesOnly` becomes inexact once D2-1 ships.** After that, Don't include still allows newer, marked chats (O3).

## Premises

**REOPENED** (read at 62f014a5b): every `file:line` cited above, plus THEMING rules 1-5, the `gates.md` tier table, charter sections 3 (`:83-87`) and 5 (`:144`), and MC-13364 to MC-13369 (`Agents/mc/b1cdesign.md:31-67`). Revision 2 also reopened `hotkey.ts:53-64` and `:357-377`, `settingsNavigation.ts:86-101`, `SegmentedControl.svelte:17` and `:62`, and `NumberInput.svelte:20` and `:25`. Revision 3 reopened `stores.svelte.ts` exports (`DBState` at `:126` beside the RP stores such as `selectedCharID` `:41` and `CharEmotion` `:43`), B1a PLAN:348 (T-B11's transitive and direct split) and `ModeVisibilityConfirm.svelte:9-13` (the fixed dialog layer needs a mount outside animated or inert ancestors). Revision 4 reopened Svelte 5.57.3 `branches.js` `ensure` (the new branch is created at `:198`/`:204` before `#commit` at `:228`/`:235`; the resolved package in the main checkout, as the worktree has no `node_modules`), the async flag (`vite.config.ts:24`, `vitest.config.ts:6-26`) and `Chats.bodyReload.svelte.test.ts:4-5`.

**INHERITED FROM GATE1-r1:** Svelte 5.57.3 binds an empty or unparseable number field as `null` (`input.js:287-288` in the resolved package).

**INHERITED FROM GATE1-r2 and GATE1-r3:** Svelte 5 `set_value` skips an unchanged bound value (GATE1-r3 reopened `dom/elements/attributes.js:91-108`; T-3b's DOM-value assertion and M58 pin it); commit callbacks run before user effects (`reactivity/batch.js:426-431`, GATE1-r3, not reopened here); the runtime-import closures of `stores.svelte.ts`, `assistantModel.ts`, `conversationStore.ts`, `backHandlers.ts`, `PatternWarning.svelte` and `TextAreaInput.svelte` contain neither UC nor `assistantLifecycle.ts` (a regex scan, a lead; T-1d (i) is the check).

**INHERITED FROM SIZING:** no assistant UI exists; the delete confirmation renders nowhere; primitives, test patterns and locale mechanics.

**INHERITED FROM B1a PLAN** (contract, not code): writer names, reason codes, caps, container and answer states; the `ask` seam type `'include' | 'exclude' | 'dismiss'` (:90); the order inside `enableAssistantMemory`; the `describe` attribution rule; note writers check `assistantAcceptsWork`, not the memory flag (needed for MC-13365); `clearAssistantNotes` keeps unreadable notes and suppressions (now required by MC-13364; confirmed at merge, O2).

## Open items

No open product questions remain.

- **O1.** File F6 (lane A) with the minimum shape in section 1, including exactly one dialog host at its page root.
- **O2.** When B1a merges, confirm: what `enableAssistantMemory` returns on dismiss; `setAssistantMemory`'s refusal type; that `clearAssistantNotes` keeps unreadable notes and suppressions (MC-13364), otherwise B1c-2 stops; that note writers do not require the memory flag (MC-13365); the exported bounds (`MAX_NOTES`, `MAX_BYTES`, `MAX_NOTE_CODE_POINTS`, 1, 32, 8); the cap-check order; that the reader exposes the answer state and each entry's `assistantId`; whether `enableAssistantMemory` reports an assistant removed during the dialog as `deleting` or `absent` (Gate 1 E2); that the B1a writers read `MAX_NOTES` through the exported binding, so T-2a's mocked bound reaches them; that the B1a memory modules B1c imports keep T-1d (i) clean (GATE1-r2 could not scan them).
- **O3** (narrowed by GRILL Q5). Add to F2 (D2-1): revisit the single string `legacyNotesOnly` once marked chats exist.
- **O4.** MC-13360 also blocks B1c-3's writers. Keep it that way: without a caller, the writers would sit dormant.
- **O5.** A newer-build live row would need a fixture producer, and none exists.
- **O6.** The `data-part` prefix and the tokens are fixed when F6 names its area.

## Revision log (revision 1: grilling answers)

All ADDRESSED: Q1 per MC-13364 (B1c-2 item 5, U9, AS-8, M15-M17); Q2 per MC-13365 (M18, M19); Q3 per MC-13366, Cancel discards as an explicit choice (B1c-2 item 3, AS-10, M26-M28); Q4 per MC-13367 via `capHit` (M20, M21); Q5 outcome wording, O3 narrowed; Q6 per MC-13368; Q7/OPQ-1 and Q8/OPQ-2 per MC-13369 (`requestInclude`, one profile section; M30, M40); the "Left out of memory" copy goes to the Gate 2 ui-copy review; `clearAssistantNotes` behaviour is required by MC-13364 and confirmed at merge (O2).

## Revision log (Gate 1 round 1)

Verdict `GATE1-r1.md`, [REJECT]. All ADDRESSED, no rebuttals; GATE1-r2 confirmed each as resolved: S1 (outlet lifetime, loud no-host, `try/finally`; T-1e, M46-M48), S2 (two-button group with derived `aria-pressed`; M43), S3 (plain number input, string validation; M44), S4 (range in the UI, `limit` means the byte cap; M49), S5 (Escape propagation always stopped, IME case; M45, M52), E1 (AS-5b), E2 (state-dependent texts; M50), E3 (writer rows, inert and unreadable profile states), E4 (no-cap rationale), E5 (transitive scan, refined by E-a), E6 (`busy` in `finally`), E7 (paging reset; M51), tests note (O2).

## Revision log (Gate 1 round 2)

Verdict `GATE1-r2.md`, opus-reviewer, [REJECT], the second consecutive substantive reject. The session directed N1 and N2 and accepted E-a to E-c as stated. No maintainer question is needed.

| Finding | Disposition | Change |
|---|---|---|
| N1 (`'no-host'` truthy on the boolean requests) | ADDRESSED per session direction (the reviewer's option (b) family: closed string unions) | B1c-1 item 1: a request table, each union with explicit consent values, no booleans; callers write only on strict equality; the `ask` seam maps `'no-host'` to `'dismiss'`. Item 2 mapping. B1c-2 item 5 and B1c-3 item 2 name `=== 'confirm'` / `=== 'include'`. U3 rewritten, so U3, item 1 and T-1b state one set of values. T-1a asserts the flag and answer are unchanged with no host; T-2a the notes; T-3b the stored answer still exclude; T-1b asserts every outcome is a string. M53 (T-3b), M54 (T-2a). Risk row on strict equality. |
| N2 (two hosts undefined) | ADDRESSED per session direction | "One outlet per view" dropped from the summary, slot table and U11. Exactly one host per page at F6's root; `registerHost` refuses a second (renders nothing, logs `console.error`; no throw, so F6's tree stays up); only the registered host's unmount settles a request. T-1b two-host case; M55, M56. AS-2, O1, risk row (overlapping remount). |
| E-a (RP-store check cannot be transitive) | ADDRESSED | U6 and T-1d split as B1a T-B11: transitive runtime closure for UC and `assistantLifecycle.ts`; direct named-binding check for `defaultAssistant` and any `stores.svelte` binding other than `DBState`. O2 item for B1a's modules. |
| E-b (writer row; field reset; already-pressed button) | ADDRESSED | Writer row "a non-null `value`"; imperative `currentTarget.value = String(effective)`; pressing the already-pressed answer does nothing. AS-13, AS-14; T-3b; M57, M58. |
| E-c (T-1e covers only the detail view) | ADDRESSED | T-1e serves one request from each view: the switch (detail), Delete note (notes), Included (list). |

**Mechanism reconsidered (AGENTS.md, second reject).**
- **No shared outlet** (each component renders its own `PatternWarning`) would remove the registry and the no-host path, but it puts the fixed dialog layer inside F6's scroll column and keyed views in every component, which `ModeVisibilityConfirm.svelte:9-13` says breaks it. Not taken.
- **The reviewer's option (a)** (falsy answers plus a `memoryDialogHostMounted()` check before asking) is equally safe, but every caller must remember a second call. The session directed the unions.
- **Kept:** one shared host with closed string results. It changes no stage, tier or gate.

**Also changed:** B1c-1 and B1c-3 test LOC grow slightly. Duplicated text was cut: the earlier revision logs were condensed, and list-shaped paragraphs were merged. Nothing else changed.

## Revision log (Gate 1 round 3)

Verdict `GATE1-r3.md`, opus-reviewer, [EDITORIAL]: N1, N2 and E-a to E-c resolved, no regression, no substantive finding. The session directed both fixes; this is the final revision.

| Finding | Disposition | Change |
|---|---|---|
| F1 (registration phase; "cannot repair" overstated) | ADDRESSED per session direction | B1c-1 item 2: `registerHost` in `onMount` or `$effect`, never at initialisation, with the source reason. T-1b `{#key}` case; M59. Refusal-only kept (session decision: no promotion queue); the risk row now says "does not repair that by design". |
| F2 (`null` over an unreadable count matches two rows) | ADDRESSED | B1c-3 item 1: the rows are ordered and the first match wins; the unreadable row names `null` and keeps the key. A closing "any other number" row makes the ordered table complete. T-3a case (stored 40, `null`); M60. |

Nothing else changed.

**Artifacts:** this file (drafted in scratch and copied into `Agents/stages/2268/PLAN.md` by the session, because the write guard denies the designer role a repository write).
