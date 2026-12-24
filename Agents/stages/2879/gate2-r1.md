[EDITORIAL]

# Gate 2, round 1: #2879 operator-settable Undo limits

## Summary
- The behavior is accepted. I found no way for a page to remove a copy the operator's limits keep, beyond the accepted case of an open page or runner (MC-16206).
- One code comment states the opposite of the behavior it sits on (E1). Correct it before the commit. No new Gate 2 is needed for that.
- No new-risk hold. No Maintainer question.
- `pnpm check` was not run here (brief). The owning session still has to show it green; the `.svelte` callers and the typed `nodeCaps` mock depend on it.

Snapshot: worktree undoenv, HEAD de795f4d7 plus uncommitted changes. `git diff HEAD` was byte-identical to `final.diff` at the start and at the end (28 files).

## Findings

### E1. EDITORIAL: the comment on `undoLimitsOf` says an answer without the field means unknown
- Place: `src/ts/process/mcp/folder/folderUndo.ts`, doc comment of `undoLimitsOf`, last sentence: "An answer without the field reads as null too."
- The comment's first sentence uses "the server's answer". Read that way, the last sentence is false. A server answer without `workspaceUndo` becomes `'default'` in `parseWorkspaceUndo`, and `undoLimitsOf` then returns the fixed 50 / 50 MiB / 30 days. The row "(CG) a server answer without the field keeps the fixed limits" checks this.
- The sentence is true only for a `nodeCaps()` object that lacks the property. Only a test mock can produce that (revision-r3 section 4).
- Why it matters: this comment describes which copies are deleted. A later reader could "fix" the code to match it.
- Closure: remove the sentence, or say that a server without the setting has the fixed limits and that null also covers a caps object without the property.

## Non-blocking improvements
- `folderUndoShared.test.ts`, `stubCaps`: the comment "A base without the caps source has no setter" does not describe this ticket's base; de795f4d7 already has `setNodeCapsSourceForTests`. The `?.` never applies here. A plain call would fail loudly instead of running the row on the real server's answer.
- No test holds the rule that `listFolderUndo` reads the limits after the consent check. My mutant X4 (read before it) survives. The plan did not ask for a test, and no reachable state makes the order visible.
- `Agents/stages/2879/STAGE_HANDOFF.md` still has the placeholder `GATE2_RESULT`. It is outside `final.diff`; fill it before the commit.

## Check 1: production code

| Part | Result |
|---|---|
| `undoLimits.cjs` | Matches the r2 rule. Returns only safe integers. One bad variable does not change the others. The value is never logged |
| `server.cjs` | Limits resolved and logged before the workspace root is prepared, so also with a refused root. The caps field is sent only with a workspace engine |
| `parseWorkspaceUndo`, `NO_CAPS` | Missing gives `'default'`; partial or malformed gives null; a failed, refused or non-object answer gives null |
| `undoLimitsOf` | Store without conditional writes: fixed limits, no caps read. The field mapping is right (mutants X1, X2) |
| `capsLink` | Limits read once per link. The index and the protected set are still read inside each retry |
| Boot link | Trim and caps both get the limits. Null returns `true`, so the sweep and the pending resolution still run |
| `listFolderUndo` | Default follows the limit. Its three `.svelte` callers pass two arguments. `listGrantFolderUndo` is unchanged |
| Selectors | Only the numbers became parameters. `selectSweep` still uses its own fixed age |

## Check 2: races, unknown answers, protected entries, other platforms
- Conflict retry: a retry selects again from a new index read, with the same limits. The index is written before any copy is deleted, as before.
- Failed caps read: `getFolderConsent` and the boot both need `workspace` from the same memoized answer, so such a page neither writes nor does boot work. If `capsLink` is reached anyway, it removes nothing.
- Refused root: the page sees `'default'` but `workspace: false`, so it cannot reach a trim. Raised history is safe there.
- Lowest byte limit equals the largest copy (5 MiB) and the comparison is `>`, so one copy alone never exceeds it.
- Protected and pending entries, undo entries and marks: rules unchanged.
- Desktop and Android stores report `conditionalWrites: false`; only `nodeHttpStore.ts` reports true.

Executed, selector comparison (`g2-fuzz/fuzz.mjs`): 3000 random journals with pending, protected, undo and mark entries.
- Old and new selectors at the default limits: 0 differences.
- At random limits: 0 removals of a protected (non-mark) or pending entry, 0 removals inside the caps or the age limit, 0 groups left over the caps while an entry could still go.
- At the highest limits: 0 non-mark entries evicted.
- A first version of my check flagged 181 protected marks. That was my check: marks hold no copy, and the base removes them the same way.

## Check 3: tests
Executed in the worktree: `folderUndoShared`, `nodeUndoLimits`, `nodeWorkspaceRoot`, `folderJournalBootNode`, `assistantChangesNote`. 5 files passed; 138 passed, 1 skipped (`g2-run1.log`).

Executed in a scratch copy (`g2-mutants.log`), group "the Undo limits of the server" and the two running-server rows:

| Run | Result |
|---|---|
| Unmutated | 10 passed |
| Production files from de795f4d7 | The 9 (RR) T rows, S1 and S3 fail on their own assertions; T8 (CG) passes |
| M1 (`capsLink` uses fixed limits) | Killed by T1, T4 |
| M6 (null becomes fixed limits) | Killed by both T7 rows |
| X1 (bytes fixed in the mapping) | Killed by T6 |
| X2 (days fixed in the mapping) | Killed by T5 |
| X3 (`capsLink` without its null guard) | Survives, same effect: the selection throws, the link logs it and removes nothing |
| X4 (list reads limits before consent) | Survives; see improvements |

- The titles match what the rows prove. No required row of r2 or r3 is missing.
- Accepted from the evidence files after a check of their logs: 46 mutant records, all with exit 1; 11 compatibility logs, all green, 1154 tests; `run3.log` shows exactly the 7 C2 rows red with the old locale texts. I did not rerun those.

## Check 4: texts and records
- Readme: each statement checked against source, including the days limit at page load only, the runner page, the capped byte value and the environment `runnerContainer.cjs` passes on. ASCII only. True and not overstated.
- English note: the new clause is true and covered by MC-16204. The key, the parameter and the other sentences are unchanged. In `ToolApprovalPrompt.svelte` it is used only on the assistant card for file changes.
- 7 translations: one line per file, only that clause changed. Each says "while its Undo copy is kept" with the words the locale already uses. Korean leaves out "its"; the subject keeps the meaning. The file-changes and grant-changes notes and both delete notes are untouched.
- ui-copy questions: no key, interpolation or markup change; no old text pinned by a test; one added condition, which MC-16204 rules.
- MC-16200 to 16207: consistent with the diff, with MC-16150, 16151 and 16153, and with the answers in the brief's background. I cannot check the wording of the options that were not chosen. #2888 exists, is open and describes the deferred part.
- `rows.md`: every number matches `live/drive.log`. The log is later than the last edit of every production and language file. It says what was not real and that the other languages were not seen.

## Check 5: scope
- 28 files: the plan's table plus the evidence file `rows.md`. The production changes are only those planned.
- Line endings: git reports CRLF in the working copy for all 26 source, test and readme files. The two new `Agents` files are LF.
- #2612: none of its schedule, runner or tool files is touched. Both tickets edit the 8 language files. I did not compare the changed line positions; the plan names a different place in `en.ts` for that ticket. Check with `git merge-tree` before the merge.

## Accepted limitations, checked and unchanged
MC-16202 (a typo in a raised limit removes copies beyond the default), MC-16205 (scope cut for this ticket only), MC-16206 (page or runner left open across a raise). The readme names all three.

## Limitations
Windows only. No browser, model, schedule runner or Docker run by me; the live rows are checked against their log, not repeated.

## Artifacts (this folder)
`gate2-r1.md`, `g2-run1.log`, `g2-mutants.mjs`, `g2-mutants.log`, `g2-fuzz/`. The scratch copy `g2-mut/` is deleted, its junction removed first. No repository file was changed.
