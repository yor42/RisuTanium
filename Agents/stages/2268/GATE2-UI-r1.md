[EDITORIAL]

# Gate 2 r1: #2268 B1c screens (session b1cui), commit 50124b193 on base 2c71d8c8e

Reviewer: opus-reviewer, fresh; not the designer, the coder or a Gate 1 reviewer. I was read-only on the repository. Mutants ran only in a scratch copy.

## Summary

- Token mapping: the brief asks for [PASS] / [PASS WITH FIXES] / [REJECT], and the role requires [APPROVE] / [EDITORIAL] / [REJECT] on line 1. [EDITORIAL] here equals the brief's [PASS WITH FIXES]: no SUBSTANTIVE finding. The five EDITORIAL items are small, each can be checked by itself, and none blocks the merge.
- **Contract 1 holds (consent order and security boundary).**
  - The memory flag and `utilityMemory` change only through `memoryActions`. Those actions write only on strict equality with a consent value.
  - The host passes the PatternWarning answer through as given. Back answers `'cancel'`, and unmount settles the request as `'cancel'`. No host means `no-host`, which the UI shows as `refusal.failed`.
  - The host registers in an `$effect`. A real `{#key}` remount harness proves it: registering at initialisation is killed by two tests.
  - The page has exactly one host (ManagerScreen, inside `manager-dialog-host`).
  - No screen passes `options.request`. Nothing imports the dialogs or the forbidden writers through a namespace or a dynamic import.
- **Contract 2 holds (persisted writes from screens).**
  - Recall: the screen sends only digit strings in 1..32 (the `setRecall` regex and range), or null through Use default. The engine refuses to overwrite an unreadable value, and the screen disables both controls.
  - The answer about older chats changes only through `changeAnswer`. Delete all runs only through `deleteAllNotes`.
  - Note writers map their refusals. Drafts are kept when a write is refused.
- **Back / Escape layering is correct.** Header Back, device Back and Escape in the editor each close one layer. All three keep the draft.
- Executed:
  - 14 targeted test files, 313/313 green, including localeParity and pluralCounts.
  - `svelte-check --tsconfig ./tsconfig.json` (the `pnpm check` script): 0 errors. 9 warnings, none in a changed file.
  - 22 reviewer mutants in scratch: all 22 KILLED. They include the brief's red-before-green spot checks: consent strict equality, host registration timing, header-Back draft and recall invalid input.

## Findings

### F1. EDITORIAL (known-limitation): an open editor whose note disappears closes and drops its draft without a notice

- Observation:
  - In `src/lib/Utility/memory/AssistantNotesManager.svelte`, the "stale editor" `$effect` runs when the edited note leaves `view.notes`, or when an Add editor sees the container turn inert.
  - It calls `nav.drafts.delete(key)` and sets `nav.editing = null`, and it shows no notice.
  - The test "a note removed by another page while its editor is open closes the editor and its draft" (`AssistantNotesManager.svelte.test.ts`) pins this behaviour.
- Where it differs from the design: DESIGN-UI rev 2, section 1, row "deleting / gone", gives a "refusal notice". "Editor and drafts" says that "a refused Save keeps both".
  - impl2.md lists the behaviour under "Behaviour built", not under "Deviations".
  - The user's typed text vanishes without explanation. It could not have been saved to that note anyway, because the note is gone.
- Why not SUBSTANTIVE:
  - No stored data is lost, and the case is not a Back / Escape / header path, so MC-13366 is not breached.
  - It needs a cross-page or tool write that removes the note, or the container turning inert, while the editor is open.
- Remedy (either one, the session's choice):
  - (a) When the stale effect closes an edit editor, show `refusal.noteGone`. When it closes an Add editor over an inert container, show `newerContainer`. Add one assertion to the existing test.
  - (b) Add one known-limitation line to the PR body.
- plan-level: no.

### F2. EDITORIAL (known-limitation): a blank note cannot be saved, a product rule nobody ruled on

- Observation:
  - `AssistantNoteEditor.svelte`: `saveDisabled = over || value.trim() === ''`, with `aria-disabled` and a click guard.
  - The engine's `createNote` accepts empty text (`memoryStore.ts` `createNote`).
  - impl2.md deviation 2 discloses this as an assumption.
  - Effect: editing a note down to blank is impossible; the user must Delete it.
- Why it is fine: it is reasonable and low-risk. It is still a product choice that is not in MC-13360..13369.
- Remedy: one known-limitation / assumption line in the PR body, or drop the rule. No AskUserQuestion is needed unless the session prefers to ask.
- The blank Save gives no reason on the disabled button (the over-cap case does, through `noteTooLong`). This is acceptable.

### F3. EDITORIAL (fix-in-this-PR optional, translator's call): the Korean `legacyFiles` modifier attaches to the wrong noun

- English: "text from attached files that isn't marked" ("not marked" describes the text).
- ko.ts `utility.memory.legacyFiles`: the participle phrase meaning "not marked/shown" sits directly before the noun for "attached files", so the sentence reads as "text of attached files that are not shown" (romanized: "pyosidoeji aneun cheombu pail-ui tekseuteu").
- Suggested reading, for the translator to decide (MC-058): put "from attached files" first and "unmarked" directly before "text" (romanized: "cheombu pail-eseo on, pyosidoeji aneun tekseuteu").
- ja (the text "from attached files" and "not distinguished") and de ("Text aus angehaengten Dateien ..., der nicht gekennzeichnet ist") carry the meaning correctly.
### F4. EDITORIAL (nit, optional): two writer calls have no try/catch, unlike their siblings

- Calls without a try/catch:
  - `AssistantNotesManager.turnOffOrOn` calls `setNoteDisabled` directly.
  - `AssistantExcluded.useAgain` calls `unsuppressSource` directly.
- Calls with one: `save` in the same file, and every `memoryActions` path, catch a thrown error, log it and show `refusal.failed`.
- Effect: the writers return result objects and do not normally throw. A thrown error would escape as an unhandled error in a click handler, and no notice would show.
- Consistency only; not blocking.

### F5. EDITORIAL (nit, optional): chat titles in two strings are not bidi-escaped

- Note text and excerpts go through `escapeBidiControls`. The chat titles interpolated into `sourceChat(title)` (the note meta line) and `excludedRow(title)` (AssistantExcluded) do not.
- Effect: a title with an RLO/LRI control can reorder the surrounding "From "..."" or "A message in "..."" text. This is cosmetic, because both are plain text nodes with no markup.
- The design required escaping only for the note text and its excerpts, so this is not a deviation.

### Disclosed deviations (impl1/impl2), checked and accepted with no finding

- **Add-Save closes the editor.** This matches DESIGN-UI rev 2 ("Save success deletes the draft entry, then `editing = null`"). Focus returns to Add, and `noteAdded` is announced. It differs only from the PLAN rev 4 text, which rev 2 supersedes.
- **`refusalText` is duplicated** in AssistantNotesManager and AssistantExcluded (8 lines). Both copies wrap `refusalKey` + `memoryNoticeText` in a try/catch that falls back to `refusal.failed`. The duplication is harmless; folding it into `memoryNotice.ts` later is optional.
- **New files are LF in the working tree.** `git ls-files --eol` shows `i/lf` for every new and changed file, which is the same as the repository's committed convention: the existing CRLF files are also `i/lf`, CRLF only through checkout. The committed blobs are therefore consistent. No finding.
- **The T-1e rows live in `ManagerAssistants.svelte.test.ts`** rather than a new `ManagerScreen.memoryOutlet` file. All six T-1e rows and the extra "next assistant" row are present, and they drive the real ManagerCover/ManagerScreen (`openAssistants`) or a real `createAssistantNav()`.

## Contract checks (source read; mutants where noted)

### 1. Consent order and the security boundary

- `MemoryDialogHost.svelte`:
  - `registerHost(token)` runs inside `$effect`, and its teardown calls `unregisterHost(token)`.
  - `request = $derived(registered ? pendingRequest() : null)`.
  - A Back handler (`backCloseHandler`, close = `answerRequest(token, 'cancel')`) is registered only while a request is pending.
  - `onanswer` passes the PatternWarning answer unchanged.
- `memoryDialogs.svelte.ts` (unchanged engine): `answerRequest` acts only for the registered token.
  - The legacy map is `confirm -> include`, `secondary -> exclude`, else `dismiss`. Include and confirm are strict `=== 'confirm'`.
  - `unregisterHost` settles `'cancel'`.
- `memoryActions.ts` (unchanged): writes happen only on `'include'` / `'exclude'` / `'confirm'`. `no-host` gives `refusal.failed`, and dismiss/cancel give `key: null`. Turning memory off never asks.
- Single host: `MemoryDialogHost` is mounted once, in ManagerScreen. ManagerScreen is mounted once, by ManagerCover, which App.svelte mounts once.
  - Grep over `src/**/*.svelte` for the five component names finds production mounts only in ManagerScreen, ManagerAssistantDetail, ManagerAssistantList and ManagerAssistants (plus the test harness).
  - The memory controls exist only under ManagerScreen, so the host is always mounted while they are reachable. A no-host outcome is therefore only possible during the one frame before the effect, and it shows `refusal.failed`, never success.
- KL-3: no namespace or dynamic import, and no `options.request`. Two greps:
  - Over `src/lib/Utility/memory`, for `import *`, `import(`, `request[:=]` and the forbidden names. Raw hits are only in `memoryActions.ts` (the allowed seam) and `memoryDialogs.svelte.ts` (definitions); MemoryDialogHost imports only `answerRequest / pendingRequest / registerHost / unregisterHost`.
  - Over `src/lib/Manager/*.svelte`, for `import *`, `import(`, `memoryDialogs`, `memoryStore`, `memoryActions` and `utilityMemory`. The only hits are ManagerCover's two pre-existing dynamic imports (`./ManagerScreen.svelte` and `src/ts/alert`).
  - COMPLETE for both directories.
- The notes manager imports `createNote / editNote / setNoteDisabled` (memoryStore) and `deleteNote / deleteAllNotes` (memoryActions). AssistantExcluded imports `unsuppressSource`. None of these is in the guard's `FORBIDDEN_DIRECT` list for a raw-writer import, which matches design G2. `memoryImports.test.ts` is green.

### 2. Persisted writes from the screens

- **Recall.**
  - `ProfileMemorySettings.commit` calls `setRecall(field.value)`. The regex `^\d+$` and the 1..32 range give `recallInvalid` otherwise.
  - The handler then always resets `field.value = String(effective)`.
  - Use default calls `resetRecall()`, the only null writer. It is disabled when nothing is stored or the value is locked.
  - When the stored value is unreadable (`raw.recallCount !== undefined && !== recallCount`), the input and Use default are both disabled. The engine `setRecallCount` also refuses `unreadable` before any write.
- **Older chats.** The group renders only for a readable answer. `aria-pressed` comes from the stored answer, and the only writer is `changeAnswer`.
- **Delete / Delete all.**
  - The screens build the `ConfirmDef` and call `deleteNote` / `deleteAllNotes`. A single delete uses `confirm`; Delete all uses `danger`, with the kept line shown only when `unreadableNotes > 0` (MC-13364).
- **Drafts.**
  - The editor writes `nav.drafts` on every `input`. TextAreaInput with `optimaizedInput={false}` sets `value` and then calls `onInput` synchronously, so the draft holds the latest text.
  - Save deletes the draft only after `onsave` returns true. Cancel deletes it. Escape and `back()` keep it.
  - `closeNotes()` is the single place that clears it. `openDetail`, `openProfile`, `back()` (from the notes level) and both leave effects call it, and `openNotes(id)` clears when the id differs, which meets Gate 1 r2 E2.
- **Disabled or deleting assistant.**
  - `AssistantMemoryControls` uses one `$derived switchDisabled = disabled || (!on && (inert || unreadableAnswer))` for both `aria-disabled` and the click guard.
  - The profile link and the notes entry use `disabled={disabled}`, and `disabled = nav.deleting.has(id)`.
  - The notes view cannot be open during an F6 delete, because the detail is unmounted while notes are open. Its writes also map the engine's `deleting` refusal (mutant G22 is killed).

### 3. Back / Escape layering, including MC-13680

- **Header Back.** `ManagerScreen.goBack` (unchanged) calls `assistantNav.back()`, which closes in the order dialog -> editing -> notes (sets `notesReturnFor`, calls `closeNotes`) -> view.
- **Device Back.** The ManagerAssistants `backCloseHandler` stays registered while `inner`. `depth` now includes `editing`, so closing only the editor changes the snapshot. G21/UM13 is killed by both device-Back rows.
- **Escape.**
  - The editor's wrapper listener always calls `stopPropagation`; it also calls `preventDefault` and closes when the IME is not composing.
  - hotkey.ts: the document listener returns early for a typing target, and it dispatches Back only when the event is not `defaultPrevented` (re-read at hotkey.ts:113-147).
  - The window capture listener (`captureKeydown`) does not act on Escape, so the editor listener is reached first.
- **MC-13680.**
  - The drafts Map and `editing` live on `nav`, which ManagerScreen creates.
  - A tab switch unmounts only the pane. T-1e(6) proves that the real editor and the typed draft survive the round trip.
  - The manager's close unmounts ManagerScreen, so `nav` is dropped with it.
  - Switching to another assistant clears the draft (the T-1e(5) UM18 row and the openNotes row).
- **Focus.**
  - `notesReturnFor` gives the notes entry focus once, and `onfocusdone` clears it (UM6/UM11 rows).
  - `profileFocus` scrolls to and focuses the section once.

### 4. Phone-first layout, theme tokens and accessibility (PLAN section 6)

- Every new control carries `min-h-11` and `risu-focus-ring`. Rows and action groups use `flex-wrap`, and text uses `[overflow-wrap:anywhere]`.
- Colors come only from `src/styles.css` tokens. A grep of the new `.svelte` files for hex, `rgb(`, Tailwind palette colors and `style=` has 0 hits (COMPLETE for `src/lib/Utility/memory/*.svelte`).
- Switch: `<button role="switch" aria-checked aria-disabled aria-busy aria-describedby>` with its own click guard.
- Dialogs: PatternWarning/PatternDialog (alertdialog, focus trap, Cancel focused first, focus returns to the trigger, background inert). The UM2 and T-1e(1) rows cover this.
- Note actions: `aria-labelledby` = [the action's own id, an sr-only excerpt of 60 code points, bidi-escaped]. UM9 is killed (impl2).
- Search and filter have visible `<label for>`. The counter is not live, and over the cap `noteTooLong` becomes the field's description.
- The status regions render from mount. A repeated text is cleared, then set on the next animation frame.
- The older-chats group is `role=group aria-labelledby`, with `aria-pressed` from the stored answer.
- No `any`, no lazy `unknown` and no `$DBState`. Comments state invariants and cite no line numbers. The `{@const}` values in AssistantExcluded are read in the markup, so the dev-only `{@const}` trap does not apply.
- 360 dp rendering itself is a device row (DV-1). Not exercised here.

### 5. Theming block

- `areaParts.ts`: a separate `MANAGER_MEMORY_PART_NAMES` block (10 names), spread as the last element of `MANAGER_PART_NAMES`.
- `registries/manager.ts`: a separate `MANAGER_MEMORY_REACH` (8 names), spread into `MANAGER_REACH`. `manager-memory-summary` and `-notice` stay safe, as KL-2 states.
- `managerParts.test.ts`: `MEMORY_DIR` is added to the literal-part scan and excluded from the "outside" rule. `FOREIGN` gains the 18 `pattern-*` names, the same list as DESIGN-UI section 2.
- managerParts, managerCriticalClosure and memoryImports are green.

### 6. Locales

- All 7 locales carry the 75 keys. localeParity and pluralCounts are green (executed).
- Spot check of ko, ja and de (full blocks read): every key is present and every interpolation is preserved with the same parameter names and order (`max`, `kb`, `def`, `min/max`, `min/max/def`, `count/max`, `name`, `title`, `when`).
- The C2 (`fullSize`) and C4 (`clearCount` "permanently", `clearKeepsNewer` "kept") wording is carried in all 7 locales: ko, ja, de read in full; cn, es, vi and zh-Hant checked by grep. Only F3 is a wording issue.
- The `pluralCounts.test.ts` `zeroWord` flag is limited to `summaryNotes` and pinned by its own test (OI-4).

## UI-copy review questions (new en strings; destructive strings first)

- **Structural checks.** Keys, signatures and interpolations match the `RefusalKey` union, and the param names match `memoryRefusalKey.ts`. memoryNotice.test.ts uses synthetic params, and UM5, UM5b and UM14 are killed (impl1, plus this review's green run).
- **In-context findings.**
  - Q1, the rule behind each string:
    - Destructive (risk proportionality, "identify what will be lost"):
      - `clearTitle(name)` "Delete all memory notes of "{name}"?"
      - `clearCount` "{n} notes will be deleted permanently."
      - `clearKeepsNewer` "{n} notes saved by a newer version of the app will be kept."
      - `clearAll` "Delete all notes", which is both the trigger and the danger primary button, so the two agree.
      - `deleteNoteTitle` "Delete this note?" and `deleteNoteDo` "Delete note", with a 120-code-point excerpt.
    - The C4 wording ("permanently" / "will be kept") keeps the loss-versus-unchanged distinction, as the critical-data rule asks. "Permanently" is accurate: the app has no undo or trash for notes. It is not a new caveat; it names the loss. ACCEPTED.
    - Cap refusals (MC-13367, "name the limit, shared by all assistants"):
      - C2 `refusal.fullSize` "Memory is full. It's limited to {kb} KB, shared by all assistants."
      - `refusal.fullNotes` "Note not saved. Memory holds up to {max} notes, shared by all assistants."
      - C2 follows the common-outcome rule across its three operations (`enable`, `add-note` / `edit-note` size, `set-recall`). In each, the cause (full) is what the person needs; the switch stays visibly off, the draft stays, and the recall field resets to the stored value. ACCEPTED.
      - Optional only: a remedy is not spelled out (delete notes). Not required, because the cause plus "shared by all assistants" implies it, and the notes manager is one tap away.
  - Q2: interpolations are unchanged across locales. Plural logic: count branches for `summaryNotes`, `notesUnreadable`, `clearCount` and `clearKeepsNewer`, tested per locale (MC-5631 pattern). Parity passes.
  - Q3, nothing lost:
    - The `clearKeepsNewer` line appears only when k > 0, so the partial-delete distinction is kept.
    - `notesUnreadable` keeps "It's kept." (C3, data unchanged).
    - `newerContainer` and `newerLegacyChoice` keep "can't be used or changed here" (temporary unavailability, not loss).
  - Q4, components read for each context-dependent string:
    - `notesOff` sits beside Add, and Add's `aria-describedby` points to it.
    - `summaryOn` / `summaryOff` / `summaryNotes` / `summaryChatsIn` / `summaryChatsOut` are standalone fragments separated by `aria-hidden` middots (C1 resolved at the caller).
    - `recallDefault` "(default)" shows only when nothing is stored.
    - `recallNewer` shows only for an unreadable stored value.
  - Q5: no new warning beyond what the design and MC-13366..13369 require.
  - Q6: American spelling. The terms "notes", "older chats", "assistant", "Turned off" / "Turn off" and "Use again" are consistent across the controls, the notes manager, the profile section and the sheets.
  - Q7: tests that pin text use `language.utility.memory.*` rather than literals. The exceptions are the `pluralCounts.test.ts` rows, which were updated to the C4 text in the same PR.
  - Q8: no markdown, CBS or HTML rendering. Everything is a plain Svelte text interpolation.
  - Q9, shared keys:
    - `refusal.failed` "Couldn't change memory." covers no-host, a thrown error, `preset-gone` and unknown reasons across enable, delete, delete all, change answer, save, toggle and use again. "Couldn't change" is true for each, so the common outcome holds.
    - `refusal.deleting` and `assistantGone` are distinct (UM5).
  - Q10, can the reader tell refused from successful?
    - Refusals render in `text-draculared`; `noteAdded` renders in `text-textcolor2`.
    - A cancelled or dismissed sheet shows nothing (`key: null`), which is correct: the choice not to proceed is not an error.
    - Exception: F1, where an editor closes silently.

## Previous-round rebuttals

None: this is Gate 2 round 1. For Gate 1 r2's E1-E4: E1 (option A), E2 (one clearing rule via `closeNotes`, UM18), E3 (the editor comment names both `preventDefault` and `stopPropagation` with the correct reasons) and E4 are all present in the implementation. Gate 1 r2's open items are discharged:

- UM18 and UM19 were run and killed (impl2; UM18 re-killed here as G13/G14).
- UM16 is KILLED, not equivalent: confirmed here as G20.

## Evidence

**Snapshot**
- Worktree `C:/Projects/RisuAI/.claude/worktrees/b1cui`, HEAD 50124b193efffa77707b5b139472727b523ea53a (verified with `git rev-parse HEAD`).
- `git status --short` was empty at the start and the end of this review.
- Diff: `git diff 2c71d8c8e..50124b193`, 38 files, +4573/-28.
- node_modules is a junction (the worktree's own), Windows 11, vitest 4.1.12.

**EXECUTED**
1. `node node_modules/vitest/vitest.mjs run` on 14 files: AssistantExcluded, AssistantMemoryControls, AssistantNotesManager (.drafts, .paging, main), MemoryDialogHost, ProfileMemorySettings, memoryNotice, ManagerAssistants.svelte.test.ts, managerParts, pluralCounts, localeParity, memoryImports, managerCriticalClosure. Result: 14 files passed, 313 tests passed. Log: `C:/Users/yor42/AppData/Local/Temp/b1cui/g2/tests1.txt`.
2. `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` (the `pnpm check` script). Result: `COMPLETED 11838 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`. No warning names a changed file. Log: `.../g2/check.txt`.
3. Scratch baseline: a copy of `src`, the root configs, `public`, `patches` and `docs/design`, plus a junction to the worktree's node_modules. The 6 directly mutated test files ran 113/113 green (`.../g2/baseline.txt`).
4. Reviewer mutants, driven by `.../g2/runmut.mjs` and `runmut2.mjs`. Each mutant is applied, the named tests run, and the file is restored. Raw output: `.../g2/mutants-g2.txt` and `mutants-g2b.txt`. **22 of 22 KILLED**:

   | ID | Mutation | Killed by |
   |---|---|---|
   | G1 | host Back answers `confirm` | M4 Back test |
   | G2 | host maps the Cancel button to `secondary` (Cancel would store Don't include) | legacy three-button test |
   | G3 | host registers at init | both M59 tests: the keyed-remount harness and the effect-timing test |
   | G4 | `back()` editing layer deletes the draft | 6 tests in drafts + ManagerAssistants, including the header-click typed-draft row |
   | G5 | Escape deletes the draft | drafts test |
   | G6 | Escape without `preventDefault` | drafts test |
   | G7 | a refused Save closes the editor and drops the draft | 3 tests |
   | G8 | recall field not reset after invalid input | 2 tests (M41/M58 row and UM15) |
   | G9 | screen clamps the recall input | M41 |
   | G10 | recall field enabled when the stored value is unreadable | M42 |
   | G11 | switch guard ignores an unreadable answer | UM8 row |
   | G12 | click guard ignores the `disabled` prop | T-1a + T-1e(4) |
   | G13 | `openNotes` does not clear on an assistant change | |
   | G14 | `closeNotes` keeps the drafts | |
   | G15 | save refusal shown as nothing | 3 tests |
   | G16 | kept line never shown | M16/M17 |
   | G17 | `unregisterHost` does not settle | 2 tests |
   | G18 | Use default enabled with nothing stored | |
   | G19 | Add editor always treated as stale | 16 tests |
   | G20 | UM16, no `notesView` guard | both T-1e(5) rows: not equivalent |
   | G21 | UM13, `depth` without `editing` | both device-Back rows |
   | G22 | toggle refusal not shown | deleting-state test |

   - After each batch, SHA-256 of every mutated scratch file equals the worktree file, and the worktree `git status` is empty.
   - Red-before-green (brief's spot checks): consent strict equality (G1, G2), host registration timing (G3), header-Back draft (G4, the real header-click row) and invalid recall input (G8, G9) all fail on the defect and pass on the commit.
   - These are mutation kills on NEW tests. No pre-fix base exists, because the screens do not exist on 2c71d8c8e.
5. Greps: KL-3 imports (see contract 1), mount sites, literal colors, `any`/`unknown`, and `git ls-files --eol` for the changed files (all `i/lf`).

**SOURCE READ** (on 50124b193)
- In full: MemoryDialogHost, AssistantMemoryControls, AssistantNotesManager, AssistantNoteEditor, AssistantExcluded, ProfileMemorySettings and memoryNotice. Also the diffs of assistantNav.svelte.ts, ManagerScreen, ManagerAssistants, ManagerAssistantDetail, ManagerAssistantList, areaParts.ts, registries/manager.ts and managerParts.test.ts.
- Engine context: memoryDialogs.svelte.ts, memoryActions.ts, assistantMemoryView.ts, memoryRefusalKey.ts, and memoryStore `setRecallCount` / `createNote`.
- Framework and app code: TextAreaInput.svelte:40-205 (onInput order), hotkey.ts:40-154 (listeners and the typing-target return), ManagerCover.svelte (whole), ManagerScreen.svelte:40-132.
- Tests: the ManagerAssistants test diff (T-1e), AssistantNotesManager.svelte.test.ts (setup, add/edit, states), and MemoryDialogHost test and harness.
- Locales: en diff, ko, ja, de in full; cn, es, vi, zh-Hant by grep.
- Docs: DESIGN-UI rev 2, GATE1-UI-r2, Agents/mc/b1cui.md (MC-13680), MC-13363..13369 (Agents/mc/b1cdesign.md), PLAN section 6, STAGE_HANDOFF-b1ce "Unresolved", impl1.md, impl2.md, ui-copy SKILL.

**REASONED, not executed**
- Android-specific Back with an active IME composition (blur commits the composition before close).
- The 360 dp layout.
- TalkBack announcements.
- KL-1 (Settings over a pending sheet).
- These are device rows DV-1..DV-5.

## Open items

- F1: the session picks (a), a notice plus one assertion, or (b), a PR-body known-limitation line. Either is incremental; no re-review is needed beyond checking the diff.
- F2: a PR-body line, or drop the rule.
- F3: the translator's call (Korean, MC-058).
- F4 and F5: optional.
- PR-body known limitations carried from the design: KL-1, KL-2, KL-3 (KL-3 now checked: no namespace or dynamic import and no `options.request`).
- Device rows DV-1..DV-5 remain with the session.

## Artifacts (scratch, outside every repository)

- `C:/Users/yor42/AppData/Local/Temp/b1cui/g2r1.md` (this file)
- `C:/Users/yor42/AppData/Local/Temp/b1cui/g2/`:
  - Diffs: `core.diff`, `en.diff`, `ko.diff`, `ja.diff`, `de.diff`, `mgrtest.diff`.
  - Logs: `tests1.txt`, `check.txt`, `baseline.txt`, `mutants-g2.txt`, `mutants-g2b.txt`.
  - Mutant drivers: `runmut.mjs`, `runmut2.mjs`.
  - `mut/`: scratch copy with a node_modules junction to the worktree's node_modules. Delete only the junction link, never recursively through it.

No repository file was written, and no git or index operation that writes was run.
