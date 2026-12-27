[EDITORIAL]

Commit read: d4116e4d166dfade42bdef8bdd3151171dbf7870, against bc86c5d25ef8e22980fd24b0808c3a12b3c76786 (the fixes only). PR #3061, re-check of Gate 2.

## Summary

- No fix puts saved data at risk, leaks a key, lets an outsider act or leaves the app stuck. No SUBSTANTIVE finding, no Maintainer question.
- Settled: A-E1, A-E2, A-E3, A-E4, B-E1, B-E3, B-E5. **B-E4 is not settled:** the new test passes even with the guard removed, so it is weaker than before (R1).
- The condition in `cleanResultLines` that leaves out "can't read" is right.
- `movedBack` names the right places. In Japanese and Korean it can also be read as "both kinds go into a subfolder" (R2).
- The Spanish "Saved." is feminine, for "la lista", and is now also shown after a rename (R3).
- R1 to R3 are small and should be corrected in this PR.

Everything is from reading source at the commit. No test, mutant, check or build was run; the common brief leaves them to CI.

## Were the findings settled?

| Finding | Settled | Why |
|---|---|---|
| A-E1 `clean.record` | yes | Rust answers `record` only when the record is not readable (`clean.rs`, `list_anew`). The new sentence says that, in all eight languages, and "Sync first" is the way out. A record from a newer build ends as `newer`, not here |
| A-E2 failed save before Check | yes | The branch is gone. The comment is true: `saveFirst` reports no failure, and the repair takes only objects whose hash the folder already names. A throw still ends with the general error text, and the renamed test says no more than that |
| A-E3 place of a moved file | yes | The result now names the place, see R2 for the wording |
| A-E4 "Clean up" without a list | yes, for files that already have an age | See "The waiting line" below |
| B-E1 rename | yes | It ends with "Saved."; both failures still show a message. See R3 |
| B-E3 CSS comment | yes | The new rule has the higher specificity, so the box is at the first line. The height of the label is unchanged |
| B-E4 row test | **no** | R1 |
| B-E5 held Enter | yes | `dispatchEvent` answers false only through the guard's `preventDefault`; without the guard the test fails |
| B-E2 | stays a known limitation, as the brief says | not looked at again |

## Findings

### R1. EDITORIAL, fix-in-this-PR. The row test now passes with the guard removed
- Where: `src/lib/SettingsShell/data/DataSyncFolderRow.svelte.test.ts:271-292`, "while a press that is no Sync runs, everything is disabled and the main button keeps its name". Guard: `if (unavailable) return` in `press`, `DataSyncFolderRow.svelte:65`.
- By reading, with that line removed:
  1. The first click sets `loading`, loads the host and calls `pressCheck`. `page.order` becomes `['host', 'check']`.
  2. The new `until(... aria-disabled is null)` waits until `loading` is false again and then settles, so the first press has written its two entries.
  3. The second click adds nothing in the same turn, because `press` awaits its import first.
  4. `vi.waitFor` runs its callback at once, before any interval (checked in the installed vitest 4.1.12). It sees `['host', 'check']` from the first press and passes.
- So the comment "it alone is in the order, so the one before it did nothing" is not true. The removed `expect(page.order).toEqual([])` caught the missing guard on most runs; the new form does not catch it.
- Loss: none in the app. `start()` in the flow refuses a second press by itself and has its own test, and the `aria-disabled` and "More" checks in this test still work. That is why this is not SUBSTANTIVE.
- Smallest correction: put `expect(page.order).toEqual([])` between the wait for `aria-disabled` and the second click. At that point a first press that got through has always finished loading, so the check no longer depends on the speed of the runner.
- Plan-level: no.

### R2. EDITORIAL, fix-in-this-PR. `movedBack` can be read as "both kinds go into a subfolder"
- Where: `syncFolder.clean.movedBack` in the eight language files.
- The places are right. A root is `snapshots/<name>.rts`; an index is `packs/<first two characters of the name>/<name>.rti` (`ObjName::components`, `Id26::shard`). The file types, both folder names, the 7 days and "first two characters" are the same in all eight languages.
- The subfolder stands at the end, after both kinds:
  - ja: it is a separate sentence, "その中の、…フォルダーに入れます", after both files were named. It reads naturally as for both.
  - ko: "…다시 넣되, 그 안에서 … 폴더에 넣으세요" can also refer to both.
  - en, cn, zh-Hant, vi, de, es: the nearest folder is "packs", so the right reading is the likely one, but it is not certain.
- Steps: move a damaged sync, want it back, follow the sentence and make `snapshots/<two characters>/`. The app does not look into folders there, so the undo has no effect and nothing says so. Rare: `snapshots` has no such subfolder, so the person would have to create one, and the list before the confirm showed the exact path.
- Loss: at worst the undo of a sync this PC could not read does not work, and after the 7 days the unused data that only this sync needed can be cleaned up.
- Smallest correction: name the `.rti` case first with its subfolder and the `.rts` case last. For example: "To undo a move within 7 days: put a file that ends in .rti back in the folder "packs", in the subfolder named with the first two characters of its name. Put a file that ends in .rts directly in the folder "snapshots"." The same order in the seven other languages. "Of its name" also removes the reading "the first two characters in the file" (en, es).
- Plan-level: no.

### R3. EDITORIAL, fix-in-this-PR. Spanish "Guardada." after a rename
- Where: `src/lang/es.ts:6345`, `syncFolder.savedList.saved`; used by `Press.rename` in `flow.svelte.ts:824`.
- "Guardada." agrees with "la lista". After "change the name of this PC" it should agree with "el nombre". The other seven languages have a neutral form and are right for both.
- Each successful rename in Spanish shows it. Loss: none.
- Smallest correction: a form that fits both, for example "Se guardó."
- Plan-level: no.

## Judgement: the condition that leaves out "can't read"

**Right as it is.** The line is left out when the stop is `damaged-root` or `damaged-index`, at least one file was moved, and none failed or was skipped.

- The comment is true: `run_apply` takes the stop from the new list, before any move. After the only damaged sync was moved, the old line was false. This is the case of the live PC row.
- With `damaged-root`, `damaged-index` or any other stop nothing is deleted, so no delete result is mixed in.
- A failed move keeps the line, and it is still true then.
- The line is also left out when other unreadable files remain: one the person did not tick (a sync from another version starts unticked), one that is not old enough yet, or one kept for an unfinished pull. The result is then silent, not false. The list before the confirm said it with the same words, and the next clean-up says it again. The reply has no count of what remains, so a more exact condition would need a new field in Rust. That is not worth it.
- The other direction is rare: a file that was skipped because it has disappeared or become readable keeps the line, although it may be false by then. Known limitation.

## The waiting line (A-E4)

- `stop` with no items and `waiting.count` above 0 now says both sentences. A stop for everything has `waiting: null`, so its text is unchanged.
- `waiting` counts only files with an age. While a sync is unreadable, the ages of whole packs are dropped, so data in use is not counted as "not in use".
- The joined text does not contradict itself in any of the eight languages.

## Known limitations

- A damaged file that arrived after this PC's last Sync has no age yet, so the clean-up still says only "can't read" until the next Sync. Files that are held are still not shown when there is no other item.
- "Isn't in use" is said of an unreadable sync too, where this PC cannot know it. Nothing is offered or done at that point.
- When the same file is moved a second time while the first copy is still in "risutanium-set-aside", it gets the ending `.rts.2` or `.rti.2`. `movedBack` does not mention that the ending must be removed.
- Spanish says "traslado" in `undoMove` and "movimiento" in `movedBack` for the same thing.
- After a save that did not succeed, Check works on the last saved state without saying so (A-E2, accepted).

## Not read or not checked

- No test, mutant, type check or build was run. R1 is reasoning over the test, the row and the installed vitest source, not an executed mutant.
- The languages were read for claim and place, not reviewed by a native speaker.
- The live PC evidence was not opened; I used only what the brief says about it.
- The text of the PR was not opened, so I did not check whether it states the limit of A-E2. The code comment does.
- Nothing outside the fixes was reviewed again. The 7 days were taken from the earlier report of part A after reading the age rules in `gc.rs`.

## Commands and artifacts

- Read-only `git diff`, `git grep`, `git status`, `git rev-parse`. Files were read in the worktree, which was clean at the commit before and after.
- This report only. No repository file, index or branch was changed.
