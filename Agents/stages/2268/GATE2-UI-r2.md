[EDITORIAL]

# Gate 2 r2 (delta): #2268 B1c screens, 50124b193..4f1a57de6 (branch claude/b1cui)

## Summary

- Token mapping: the brief offers [ACCEPT] / [EDITORIAL] / [REJECT]. The role's line-1 token is [APPROVE] / [EDITORIAL] / [REJECT]. Here [EDITORIAL] means no SUBSTANTIVE finding: the merge is not blocked, and there are four small EDITORIAL items (G1-G4).
- Every claimed disposition except DV-4 is fixed correctly and covered by a test that, by reasoning, fails on 50124b193. DV-4 is correct by source and by unit test (jsdom), but nobody has re-observed it on a device (G3).
- New behaviour found by a scratch run (G1): the F1 notice also fires after the user's own confirmed Delete all while an Edit editor is open. The red refusal "This note no longer exists." then follows a successful action. This is cosmetic and on a rare path.
- No engine change and no persisted-format change. The delta touches only `src/lang/ko.ts`, three components under `src/lib/Utility/memory/` and three test files. Consent and write order are unchanged.
- Brief correction: the English copy changes (`fullSize`, `clearCount`, `clearKeepsNewer`) and the `pluralCounts.test.ts` rows are not in this delta. They landed in 50124b193 (`git log 2c71d8c8e..HEAD -- src/lang/en.ts src/lang/pluralCounts.test.ts` lists only 50124b193), and r1 reviewed them (GATE2-UI-r1 section 6 and the UI-copy questions). I re-ran `pluralCounts` and `localeParity`, and both pass.

## Findings

### G1. EDITORIAL (known-limitation, or an optional one-line fix): the stale-editor notice fires after the user's own confirmed Delete all

- Observation (executed, scratch test, result below):
  - Open Edit on a note, type, press Delete all and confirm.
  - The stale-editor `$effect` in `AssistantNotesManager.svelte` sees the edited id leave `view.notes`. It closes the editor and calls `say(text.refusal.noteGone)` with the default kind `'refusal'`, which is the red style.
  - `removeAll` then focuses the heading and never clears the notice. The user sees "This note no longer exists." in red right after a successful, confirmed Delete all.
- Why the path is reachable: the Delete all button renders whenever `view.notes.length > 0`, and the open editor does not change that. The per-row Delete cannot trigger it, because the edited row shows the editor instead of its action buttons.
- Why it is not SUBSTANTIVE:
  - The statement is true.
  - The draft could only belong to a note the user just chose to delete.
  - No data is affected.
  - The path is rare.
- Remedy, the session's choice:
  - (a) One known-limitation line in the PR body.
  - (b) In `removeAll`, on success after `await tick()`, call `say('')`. Alternatively close the editor before the write: `nav.drafts.delete(nav.editing)` and `nav.editing = null` when `nav.editing !== 'new'`.
- The brief's question "notice firing on ordinary close/save": it does NOT fire on Save, Cancel, Escape, Back or a tab switch.
  - Save, Cancel and Escape set `nav.editing = null`, so the effect returns early on `key === null`.
  - `editNote` keeps the id, so a successful edit Save is never stale.
  - Add is stale only when the container is inert.
  - `nav.openNotes` and `closeNotes` reset `editing` together with the assistant (`assistantNav.svelte.ts`).

### G2. EDITORIAL (fix-in-this-PR optional, test style): the new F5 tests carry a literal U+202E in source

- `AssistantExcluded.svelte.test.ts` and `AssistantNotesManager.svelte.test.ts` contain the raw RLO character in `record.title = '<U+202E>evil'` and in `not.toContain('<U+202E>')`. A grep for `\x{202E}` finds 4 hits.
- vite-plugin-svelte prints a `bidirectional_control_characters` warning for each of them in every run (seen in my vitest output).
- The same file's UM9 test states the convention: "Built from the code point so this file holds no bidi control character" (`String.fromCharCode(0x202e)`). The rest of `src` uses `\u202e` escapes.
- Remedy: use `'\u202e'` or `String.fromCharCode(0x202e)`. Assertions unchanged.

### G3. EDITORIAL (evidence wording / open item): DV-4 is fixed by source and jsdom only; the commit's claim is not device-verified

- The commit message says "Editor keeps its field and Save above the soft keyboard". The evidence is jsdom unit tests with a mocked `scrollIntoView` and a mocked `visualViewport`. No Note 9 re-run of DV-4 is recorded after 4f1a57de6, and `DEVICE-UI-dev1.md` predates the fix.
- Mechanism check (reasoning):
  - On the DV-4 geometry, the editor is about 128 px of textarea plus a label, a 44 px Save row and gaps, under 372 px, which is smaller than the pane's 372 px.
  - `scrollIntoView({block:'nearest'})` on the editor root scrolls the `.overflow-y-auto` ancestor so the root fits. That would bring Save into view.
  - With adjustResize, the `visualViewport` 'resize' event fires when the layout viewport shrinks.
  - By the CSSOM "nearest" rule, if the scrollport is shorter than the editor (landscape phone with the keyboard open, or counter/over lines added), the top edge aligns and Save can stay hidden. That is a narrow-geometry limitation, not a defect at the observed geometry.
- Remedy: re-run DV-4 (Note 9, synthetic data, no ask under MC-2744 / Note 9 playground rules) before the PR body calls it fixed on device, or word it "fixed in source, unit-tested; device re-run pending".

### G4. EDITORIAL (nit): stray whitespace change

- `AssistantNotesManager.svelte` `save()`: `written.reason, {` became `written.reason,{`. The change has no purpose; revert the space.

## Disposition check (claimed items)

| Item | Verdict | Evidence |
|---|---|---|
| F1 notice on stale close | Fixed. Also fires on the user's own Delete all (G1). | The effect computes `why = inert ? text.newerContainer : text.refusal.noteGone` from tracked reads and calls `untrack(() => say(why))`. `say` reads and writes `notice` untracked, so there is no loop. Its write of `nav.editing = null` re-runs the effect once and it exits on `null`. The inert branch now renders an sr-only `role=status` region with the same testid, so the Add-over-inert notice has a region. The existing test gains a `noteGone` assertion, and the new Add-over-inert test asserts `newerContainer`. Both fail on 50124b193 by reasoning: the notice there is `''`, and in the inert branch the region does not exist. |
| F2 blank note unsavable | Acceptable as a PR-body assumption, as r1 remedy (b) allowed | No code change. The PR body is not written yet, so this cannot be verified here: TODO(evidence) at PR open. |
| F3 Korean `legacyFiles` | Fixed. The meaning now matches en: text from attached files, with no distinguishing mark. | One line changed, CRLF preserved (CRLF=7613, LF=0). MC-058: whether the translator role or the maintainer authored or approved the wording is not stated in the commit. The session confirms. |
| F4 try/catch | Fixed, consistent with `save` and the `memoryActions` siblings | Only the same writer call is wrapped. The refusal branch and the early `return` are unchanged. The catch logs through `console.error` and shows `refusal.failed`. In `AssistantExcluded` the catch returns before the focus move, so the row stays. Nothing that should propagate is swallowed: these are click handlers whose uncaught throw would only reach the window error handler. Two new tests fault-inject through a `vi.mock` wrapper. They fail on 50124b193 by reasoning, because the throw escapes the handler and no notice is set. |
| F5 bidi-escaped titles | Fixed in both places: `sourceText` and the `excludedRow` interpolation | `escapeBidiControls` is already imported in NotesManager; the import is added in Excluded. Tests assert the escaped `\u202eevil` and the absence of the raw character, so they fail pre-fix. Style issue: G2. |
| S4 duplicate "No notes" | Fixed | The header count renders only when `!inert && view.notes.length > 0`. The unreadable-notes line is still shown separately. The new test asserts no count and a single `notesEmpty` at 0, and the count after one note. It fails pre-fix because `summaryNotes(0)` rendered "No notes". |
| DV-4 keyboard | Correct in source and unit tests; no device re-run (G3) | `reveal` runs on `focusin` and `revealOnResize` on `visualViewport` 'resize' only while focus is inside the root. `behavior:'auto'`, never smooth, which also satisfies reduced motion. All three listeners are removed in the effect teardown; the effect depends only on `root`. Tests cover a focusin call with the right receiver and arguments, resize gated on focus, and add/remove parity after close. jsdom has no native `scrollIntoView` (grep of jsdom 28.1.0 lib: 0 hits), so the test's `deleteProperty` restores the original state. |
| en.ts copy and pluralCounts rows | Not in this delta (they are in 50124b193; reviewed in r1) | See the Summary. |

## Previous-round rebuttals

- None. r1 raised F1-F5 as EDITORIAL and nothing was rebutted.

## Evidence (executed unless marked reasoning)

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b1cui`, HEAD 4f1a57de699c6ee4cd4328e7812cfee89d80fd8b.
  - `git status --short` is empty before and after my runs.
  - node_modules is a junction, so pnpm was not used.
- `git diff --stat 50124b193..4f1a57de6`: 9 files. 2 are Agents docs. In `src`: ko.ts, 3 components, 3 tests. The full src diff is saved to scratch.
- Targeted tests:
  - Command: `node node_modules/vitest/vitest.mjs run` on `src/lib/Utility/tests/AssistantNotesManager.svelte.test.ts`, `src/lib/Utility/tests/AssistantNotesManager.drafts.svelte.test.ts`, `src/lib/Utility/tests/AssistantExcluded.svelte.test.ts`, `src/lang/localeParity.test.ts` and `src/lang/pluralCounts.test.ts`.
  - Result: exit 0, 5 files, 214 tests passed. Output includes 4 `bidirectional_control_characters` warnings (G2).
- Type check:
  - Command: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`, the `pnpm check` script run directly.
  - Result: exit 0, 11838 files, 0 errors, 9 warnings. The warnings are only in `tsconfig.json`, the `WindowedSegment` harnesses and the `tests/fixtures/Hold*.svelte` fixtures; none is in a changed file.
- G1 scratch reproducer (executed against 4f1a57de6 source):
  - Setup: a config outside the tree that reuses the worktree's `vitest.config.ts`, with root set to the worktree and the test dir in scratch, under jsdom.
  - Steps: mount the dialog host and the manager, two notes, Edit the first, type, Delete all, wait for the arm delay, confirm.
  - The assertion `notice === text.refusal.noteGone` PASSED (1/1), which shows the notice fires after the user's own successful Delete all. Not run on 50124b193, where by reasoning no notice is set.
- Red-before-green for the new tests: by reasoning from the 50124b193 source in the diff, not by mutant execution. Each assertion reads state that the pre-fix code leaves `''`, absent or unescaped, or a spy that was never called (see the table).
- EOL check: ko.ts is all CRLF. The six other changed files are all LF and match the index eol (`git ls-files --eol`).

## Open items

- G3: device re-run of DV-4 on Note 9, or PR-body wording that does not claim device verification.
- F2 assumption line and G1 limitation (if (a) is chosen) in the PR body: TODO(evidence) when the PR opens.
- F3 translator provenance (MC-058): the session confirms.

## Artifacts (scratch, outside every repository)

- `C:\Users\yor42\AppData\Local\Temp\b1cui\g2r2-diff.txt` (src diff)
- `C:\Users\yor42\AppData\Local\Temp\b1cui\g2r2-vitest.txt` (targeted test run)
- `C:\Users\yor42\AppData\Local\Temp\b1cui\g2r2-check.txt` (svelte-check output)
- `C:\Users\yor42\AppData\Local\Temp\b1cui\g2r2-scratch.txt` (scratch reproducer run)
- `C:\Users\yor42\AppData\Local\Temp\b1cui\g2r2scratch\vitest.scratch.config.mts`, `deleteAllWhileEditing.svelte.scratch.test.ts`
