[EDITORIAL]

## Summary
The G1 fix is correct. G2 and G4 are fine. The one finding is a test gap, and it is EDITORIAL.

## Evidence
- I read `git diff` in the worktree and `removeAll`, the stale-editor effect and the focus-restore effect in AssistantNotesManager.svelte.
- I read `deleteAllNotes` in memoryActions.ts.
- I ran `node node_modules/vitest/vitest.mjs run` on the three named test files. Result: 3 files passed, 53 tests passed.
- I did not re-run the red proof. I did not mutate the repository and did not build a scratch copy. The red claim rests on reasoning (finding 5).

## Findings
1. G1, the fix itself. EDITORIAL (no defect found). It closes the editor only after `deleteAllNotes` returns a result with no `key` in it, which is the confirmed-success case.
   - Cancel path: `IGNORED = { ok:false, key:null }`, so `'key' in result` is true. `removeAll` returns early and does not touch the editor or its draft. Cancel is safe by reasoning.
   - Failed delete-all: `FAILED` and `fromWrite` failures also carry `key`. It returns early with the notice, and the editor and draft stay. Safe.
   - Add editor: the guard `nav.editing !== 'new'` leaves Add and its draft alone. After a successful clear the Add editor stays open, and the stale effect only closes Add when `inert`.
   - Stale-effect race: `nav.editing` is set to null in the same synchronous run as the clear. The effect then sees `key === null` and returns, so the noteGone refusal is not shown. `say('')` clears the notice afterwards.
   - Focus: the restore effect runs when `editing` goes from a note id to null. If `activeElement` is not body, it returns. Otherwise it focuses the edit button of the deleted note (gone), then falls back to the heading. `removeAll` then runs `await tick(); heading?.focus()`. Both paths end on the heading, so they do not fight. The new test asserts focus on the heading and passes.
   - No other caller is affected. The change is local to `removeAll`. There is no engine or persisted-format change, and `deleteAllNotes` is untouched.
2. G2, `String.fromCharCode(0x202e)` in two test files. The behaviour is the same as the raw character, and both files pass.
3. G4, whitespace in `save()`. This is the only whitespace change in the diff, and it is harmless.
4. Test gap, EDITORIAL, known-limitation. No test covers Cancel on Delete all with an Edit editor open, or a failed delete-all with an editor open. The code is correct by reasoning, but a future change that moves the close above the `'key' in result` guard would not be caught. The existing Cancel tests (line 337 and M15 at line 389) run without an editor.
5. Red proof: the new test would be red without the fix, by reasoning. It opens an Edit editor, confirms the clear, and asserts `nav.editing` is null and the notice is empty. Without the fix, the stale effect sets noteGone, and the session saw that text. The assertion on the notice text therefore catches exactly the missing fix. I did not re-run the red proof.

## Limitations
G3 (the device re-run of the keyboard scroll) was ignored as instructed.
