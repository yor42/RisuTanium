STATUS: DONE (both findings and the small note fixed; one out-of-scope item found for the parent, see Open items)

# Remediation of Gate 2 round 1, commit 2a (#2585 / #410 S5, PR 2)

## Summary
- Finding 1 and finding 2 are fixed. The stop of `recoverPending` now passes its message on. The plan sentences are amended.
- All 32 test files of `src/ts/drive/sync/tests` pass. Both required mutants are red.
- Open item: the slot commands (`tauriSyncNative`) reject with a bare string, so `syncRun` rejects instead of returning a stop. It is in `syncNative.ts`, which was outside my files. Read from source, not executed.
- Not run: `pnpm check`, cargo, build (the brief excluded them). Nothing committed or staged.

## Finding 1: one `unlinked` tip beside an `ok` own root
Change: `tableT` in `syncCases.ts`, arm `unlinked` is now `own === 'damaged' ? ask('competing') : dirty ? ask('unlinked') : pull('unlinked')`. The `older` arm with own `ok` stays `internal`. Each arm has a one-line or two-line invariant comment.

Rows:
- `syncCases.test.ts`: T8c clean (`pull`), dirty (`unlinked`), broken (`broken-sync`); one more assertion in "the pull outcomes carry the repair and the notice" (`repair: true`, notice `unlinked`); the "impossible combination" test keeps only the `older` half.
- `syncRun.test.ts`, describe "S5-CASES: a PC further behind than a lineage reaches": real encoded roots, all present. 256 and 257 with no change (pulled, notice null / `unlinked`, then `unchanged`); 256 with a change (`diverged`); 257 with a change, Use (question writes nothing, pulled, one tip, then `unchanged`); 257 with a change, Keep mine (pushed, one tip, then `unchanged`).

Red before the change (2 files): 8 failed, 203 passed. Seven are these rows (the 257 run rows answered `internal`, "The roots are in a state they cannot be in."), one is the finding 2 row. The two 256 rows passed before, as guards of the boundary.

### Survey: other places that could assume "an ok own root that is no tip is named by the tip"
| Place | Result for this state | Changed |
|---|---|---|
| `tableT`, two or more tips | Falls to `competing` (or the older cases when own is not `ok`); no assumption | No |
| Ask tip relations and `own` (`tipChoices`, `ownStateOf`, `askOf`) | Tip shows `separate`, `own` is `ok`; correct | No |
| `optionsOf` | `unlinked` offers every tip and Mine | No |
| `mine` (Keep mine) | `kept` is the base id (reads ok), the tip is in `supersedes`, `parent` is base; run row leaves one tip | No |
| `theirs` (Use) | No superseding root (one tip, own not damaged). After the pull the old base root is still named by the root that named it, so no second tip; run row confirms | No |
| Kept choice (`choiceValid`, `judgeChoice`) | `kept` = base must still read ok, and the tip is in `supersedes`; otherwise drop and ask again | No (read, not exercised with a resume at 257) |
| Own-tip repair (`repair: own === 'ok'`, `repairOwnTip`) | Runs before the automatic pull, unlike the absent case: it puts back missing objects of this PC's last root, which is still in the folder. Harmless and consistent with every other pull, so kept | No |
| Warnings (`warningsOf`, `ownUnreadableOf`) | Depend on dirty/push pending and on a damaged own root only | No |

## Finding 2: `folder-changed`
Change: `PUSH_STOPS['folder-changed']` is `unchanged`, so the stop leaves as `{ code: 'folder-changed', message: 'folder-changed' }`. Comment over `PUSH_STOPS` corrected. Row: "S5-MAP: another sync folder at this path ..." (`sessionOpen` rejects; stop as itself, nothing written). `folder-changed` removed from the "push that answers ... is internal" row. Red before: that row got `internal`.

### Survey: what can be raised before any table runs
| Source | Code | Leaves `syncRun` as | Actionable by a person |
|---|---|---|---|
| `session_open` (`session.rs`) | `folder-changed` (header, marker, bind) | `folder-changed` (now) | yes |
| | `busy` | `busy` | yes, retry |
| | `io` | `io` | yes, retry |
| | `session-gone` | `session-gone` | yes, retry |
| | `internal` | `internal` | n/a (fault) |
| | `not-bound` (no folder bound, or the root changed) | `internal`, message `not-bound` | NO: the person could pick the folder again, but the code is lost to the message |
| | `marker-not-ok` | `internal`, message `marker-not-ok` | NO: same |
| | `bad-key-body` | `internal` | n/a (fault of the page) |
| | platform gate code (non-desktop) | `internal` | not reachable from a desktop page |
| Key session: `slotsList` in `unlock` (`slots.rs`) | `io`, `busy`, `not-bound` as bare strings | `syncRun` REJECTS with the string (no stop) | NO |
| Key session: unlock outcomes | marker / newer / damaged / arriving / wrong | `{ kind: 'unlock' }` | yes |
| Key session: key derivation, `sessionClose` | derivation errors propagate; close errors are swallowed | throw / none | n/a |
| Flush (`deps.flush`) | none: the wired `saveFirst` returns on its time bound and does not reject; a rejection would propagate out of `syncRun`, as in `pushSnapshot` | n/a | n/a |

`not-bound` and `marker-not-ok` are not stop codes of `SyncStopCode`; I did not add any.

## Small note: stop of `recoverPending`
`syncRun.ts` now calls `pushStopped(recovered.stop.code, recovered.stop.message)`. No row: `recoverPending` currently returns `stop: null` on every path (it throws otherwise), so this branch cannot be reached from a test.

## Plan amendments (`Agents/stages/410/PLAN-S5.md`), each marked "(amended at Gate 2 of commit 2a)"
1. Paragraph after Table T (old line 218): only the `older` case is impossible/internal; `unlinked` with own ok behaves as T8a.
2. The sentence at old line 569: same split.
3. Outcome table (old line 612): `folder-changed` moved out of the `internal` row into its own row.
4. Test row S5-CASES (old line 887): impossible combination is `older` only; adds the `unlinked` real-root rows.

## Evidence
Commands (from the worktree), memory checked before each start (waited when below 5/6 GB):
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncCases.test.ts src/ts/drive/sync/tests/syncRun.test.ts --maxWorkers=2`: before the code change 8 failed / 203 passed; after 211 passed.
- All 32 `*.test.ts` files in 7 batches of at most 5, `--maxWorkers=2`: 104, 216, 173, 348, 241, 300, 20 = 1402 passed, 0 failed.
- Mutants in `...\sync5\fix2a\copy` (same 2 files): m1, the old `unlinked` arm: 7 failed / 204 passed. m2, `folder-changed` mapped to `internal`: 1 failed / 210 passed. A first mutant attempt ran no tests because my copy had left out `src/ts/android`; rerun after copying all of `src`.
- The `node_modules` junction of the copy was removed with non-recursive `rmdir`; the shared folder is present. `pnpm` was never called.

## Changed lines
| File | Added | Removed |
|---|---|---|
| `src/ts/drive/sync/syncCases.ts` | 4 | 4 |
| `src/ts/drive/sync/syncRun.ts` | 5 | 4 |
| `src/ts/drive/sync/tests/syncCases.test.ts` | 10 | 7 |
| `src/ts/drive/sync/tests/syncRun.test.ts` | 77 | 3 |
| `Agents/stages/410/PLAN-S5.md` | 5 | 4 |

Line endings kept (TypeScript CRLF, plan LF). `git status` shows the same 24 entries as before; other people's edits untouched. `syncRunAnswers.test.ts` and `syncNativeFake.ts` were not changed.

## Deviations
- None in scope. Note for whoever repeats the line-ending check: `grep -c $'\r'` under this shell reported CR lines in the LF plan file; I rechecked by bytes.

## Open items (amendment request, not done)
1. `tauriSyncNative` in `src/ts/drive/sync/syncNative.ts` does not run its commands through `command()`, so a slot failure is a bare string. Failure: `io`, `busy` or `not-bound` from `slotsList` makes `syncRun` (and `pushSnapshot`, the pull) reject instead of returning a stop. Causal link: `stopOf` and `stopFromError` only read `SyncNativeError`. Smallest correction: wrap the five slot commands in `command()`, with a test; `not-bound` would then read `internal` unless item 2 is also taken.
2. `not-bound` and `marker-not-ok` leave as `internal`. Whether S5 names them as stops of their own is a plan decision (the card belongs to S7).
