[EDITORIAL]

# Gate 2, round 1: PR #3019, batch #2951 + #2938

Commit under review: 5f6c5fe78c160c177e0add1e429255ec672e95f8, branch `claude/folderfix`. The ticket's own change: `git diff b10ed3a50...5f6c5fe78`.

## Summary
- **No SUBSTANTIVE finding.** I found no way to lose a file, write a version between two edits, split a move, or report a restore that did not happen.
- One EDITORIAL finding: the committed stage handoff says that nothing is committed.
- The parts work together: late answers, the new panel, `not-exact` and a trimmed reply.
- CI is green on this exact commit, with `pnpm check`, build, all 6 test shards and the Node server smoke test.
- No Maintainer question. No new-risk hold.
- **Not proven by a run:** a real Linux server on a disk that ignores letter case, and the panel on a phone. The PR text says so.

## Findings

### E1. EDITORIAL, fix-in-this-PR. `STAGE_HANDOFF.md` describes a state that is over
`Agents/stages/2951/STAGE_HANDOFF.md` is part of this PR. It says "nothing is committed", names HEAD 723b4f049, calls the design of the last part "unreviewed", and lists design, code, merge and PR as next steps. All of that is done.
- **Why it matters:** the next session reads this file instead of old transcripts. It would start the design again.
- **Closed when:** the file names the commits, the result of this gate, the open leftovers (#2983, the two runs that are owed) and what is next. No code changes, so no new gate is needed.

## Maintainer questions
None.

## Known limitations
The list in the PR text is complete as far as I can see, and I found no false line in it. I add none.
- MC-16633 (#2983) is the scope cut of this ticket. Accepted, and not used as a criterion.

## Improvements (not blocking)
- **German, `folderPickNoAccess`:** "konnte nicht abgerufen werden" reads like loading data. "Lese- und Schreibzugriff wurde nicht gewährt" would be more natural. The meaning is clear, so this is taste.
- **One rule has no exact test.** A change whose copy was already unreadable when the panel opened then leaves the history. My mutant G1 lets the answer go on in that case, and all rows pass. By reading, that would only restore the other files, which is harmless. The code is right (MC-16631).

## The five checks

**1. Diff against the plans.** It matches `plan-r2`, `plan-r5-part`, `plan-server-part` and `addendum`. Nothing is missing and nothing is extra. How the parts meet:

| Case | Result |
|---|---|
| Late answer in "Undo the rest" | Same ticket and same check as the other panel. The change is gone, the copy is gone, or the other file changed: no file changes, and the right sentence appears (T61) |
| "Undo the rest" after the older-changes notice | Second panel with the notice in it, then "Restored 49 of 49 files." and the row of the file left alone (T62, T65) |
| `not-exact` in the pre-check | The file counts as "can't be checked safely". Its other spelling is left alone too (S8 and my random test) |
| `not-exact` during the Undo | By reading: the read before each write stops the Undo at that file, before anything is written. In the random test, a file the person renamed or changed while the panel was open was never replaced or removed |
| `not-exact` for the AI's own calls | The model is told that no file has exactly that name. The files page says that a name with other capitals is already there |
| Clean-up | An open panel protects nothing. A running answer is protected in the same step that checks the history. Cancel no longer removes that protection |

**2. Merge with main.** The merge changed nothing by hand: git's own merge of the two parents gives the same files. The ticket's changed lines before and after the merge are identical, also in the 8 language files and `toolLoop.ts`.

**3. Tests.**
- **On the base code** (b10ed3a50 with the new tests, 5 files): 67 of 282 fail. The RR rows in these files fail at the behaviour they name, for example 1 of 50 changes kept (T1), `v1` instead of `mine` (T6), `README.md` gone (S8, T66). T68 was not shown on the base before; it fails there too.
- **On the final code:** those 5 files pass (282). Five more pass (201 passed, 6 skipped): locale parity, exhaustive, server engine, scheduled-runs dialog, texts.
- **My mutants:** 14 of 15 fail a test. The one that survives is G1, above.
- **My random test:** the real Undo engine and the real server file code, on a disk that ignores letter case. The AI edits, creates, deletes and moves under both spellings. The person edits, deletes, renames or links. Copies get lost, and answers come late.

| Run | Cases | Result |
|---|---|---|
| Final code, disk ignores case | 1,767 in the two logged runs; about half leave a change to undo | no violation |
| Final code, disk respects case | 1,753 | 6 reports, all one harmless kind, below |
| Old server file | 22 | wrong spellings accepted |
| Names compared exactly | 369 | a version between two edits |

  The 6 reports: the person renames a file that the AI made or moved, by letter case only, then undoes the reply. The file stays under the person's name, once with the text from before the AI's last edit. My check called that "not restored". Nothing is lost, and by reading the base does the same.
- **Types:** `pnpm check` passed in CI.

**4. Texts.**
- `en.ts` and the 7 locales say the same for all 6 keys, including the three of stages 1 to 3. Titles and buttons agree with the panel that shows them.
- The wiki matches the behaviour. The old texts are gone from `en.ts` and the wiki.
- No phone text names a computer or network where that is wrong. The codes that still use the desktop table on a phone (`floor-dir`, `app-data`, `invalid`, `not-found`) name neither.
- `folderPickNoAccess` is true for its causes in the native code: a pick without read and write access, or taking the access failed.
- ui-copy questions: no key, placeholder or plural changed. No text lost its reason. No new warning was added. The tests that pin the old texts were updated.

**5. Comments and PR text.** True where I checked.
- "Existing data": the index reader and writer are the same as in 0.1.5. The file in release 0.1.4 is byte for byte the one in 0.1.5. An id can now have a third part since #2888; both releases read ids as plain text.
- Gate 1: four rounds, the last one `[EDITORIAL]`. True. "Gate 2: pending" needs its update.

## Security and path checks
- The real path is still compared first, then the name. Links are still refused.
- Both new file calls go through the call gate. The rows for folders that stop answering now run with those calls.
- Nothing was removed or weakened. I found no exact name that is refused, except in the two cases the PR names.

## Rebuttals
None. This is round 1.

## Evidence
- **Snapshot:** scratch copies from `git archive` of 5f6c5fe78. The base copy has the 17 changed source files of b10ed3a50. The dependencies are the installed ones of the main checkout. Node on Windows 11.
- **Runs**, all through `lightrun.mjs` with exit code 0 or 1, never 75:

| Log | Content |
|---|---|
| `base1.log` | New tests on the base code |
| `new1.log`, `new2.log` | The same and five more files on the final code |
| `mut.log` | Mutants G1 to G15 |
| `zf-new.txt`, `zf-c.txt` | Random test on the final code. A first run also passed, but I did not record its case count |
| `zf-oldserver.txt`, `zf-nokey.txt` | The same with one rule broken, to show that it can fail |

- **CI:** `gh pr checks 3019`, head 5f6c5fe78, all pass; three jobs skipped (wiki sync, Android JVM tests, write guard).
- **By reading only:** the grant path of the new panel beyond T63, the phone's pick codes, macOS servers.
- **Not run by me:** `pnpm check`, build, the full suite (CI did), a phone, a Mac, a real Linux server on a disk that ignores letter case.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\gate2\`: the logs above, `mut.mjs`, `copy\` (with `src\ts\process\mcp\folder\tests\zfuzz.test.ts`), `base\`, `oldsrc\`, `plan014.ts`, `plan015.ts`, `planhead.ts`, `plan.keep`, `server.keep`. Both `node_modules` junctions are removed. The worktree is unchanged, and no process of mine is running.
