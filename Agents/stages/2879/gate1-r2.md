[REJECT]

# Gate 1, round 2: #2879 operator-settable Undo limits

Reviewed: `revision-r2.md`, then `addendum.md`, then `plan-r1.md`, against source at de795f4d7 (`claude/undoenv`; the only untracked file is `Agents/mc/undoenv.md`). Scope: the revision and what it affects.

## Summary
- F1 to F4 are all closed. The new byte rule is sound and the caps search is complete.
- Two small SUBSTANTIVE defects block. Both are existing test files the plan does not list, so the "complete" file table is not complete and PR CI would be red:
  - F5: `nodeWorkspaceUndoList.test.ts` breaks at run time. It is in neither the file table nor the targeted run.
  - F6: `bootstrap.upstreamAgreement.svelte.test.ts` no longer type-checks. The plan expects no type error.
- Each needs a one-line test edit plus the table entries. The mechanism, the readme and the product behavior do not change.
- One EDITORIAL finding. No new-risk hold and no Maintainer question.
- Both defects come from plan-r1 decisions that round 1 did not catch. This is the second substantive reject in a row.
- Executed: three Node scripts (one is a TypeScript check with an in-memory patch) and searches. The rest is source reading. No server, vitest, `pnpm` or build was run.

## Round 1 findings

| Finding | Answer | Basis |
|---|---|---|
| F1 byte limit above 9007199254740991 | ACCEPTED | Section 1 accepts every digits-only value from 5242880 and caps it. U1 has `9007199254740992`, sixteen nines and 400 nines; U5 and N1 cover the wire and the page. I reran `r2-probe.mjs`: every value matches |
| F2 `nodeListPrefix.test.ts` | ACCEPTED | In the file table (E3), the targeted run and M31 |
| F3 days and the schedule runner | ACCEPTED | Readme bullet 2 names the runner's page and its restart. Bullet 1 now says "someone opens the app" |
| F4 cost of the Undo list | ACCEPTED | Section 3, the risks and the last readme bullet match `listedItems`, `listedBlobOk` and `ToolStepList.svelte` |

## Findings

### F5. SUBSTANTIVE, `defect`, fix-in-this-PR: the new list default breaks `nodeWorkspaceUndoList.test.ts`
- Contract: "Expected files (complete)" and "Targeted run" in r2, and green PR CI. Same class as F2.
- State: `listFolderUndo(ws, canon)` without a limit, on a store object that has no `capabilities`. The U-T4 rows of `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceUndoList.test.ts` mock `getAppStore` with an object that has only `read`.
- Expected: every existing test the change breaks is listed.
- Predicted:
  - Plan-r1 section 5 makes the default call `undoLimitsOf(store)`, which asks `sharedJournal(store)`, which reads `store.capabilities.conditionalWrites`. That throws a TypeError inside the function's `try`, and the answer becomes `status: 'disabled'` with no items.
  - The row "lists the entries of this assistant only" expects `ok` and two ids, so it fails wherever the limit is read. The row "lists nothing while the consent answers no canon" also fails if the limit is read before the consent check.
  - Today this path never reads `capabilities`, so both rows are green on the base.
- Scope: one test file. `ByteStore` requires `capabilities`, so no product store is affected. The other tests that call the real `listFolderUndo` use the memory store, which has the field.
- Why it matters: the coder's targeted run does not include the file, so the failure would first appear in CI.
- Evidence: source trace, plus `g1r2-probe.mjs`, which runs copies of the two rules over the same store shape: base `ok`, planned `disabled`. The repository test itself was not run.
- Closure: the file is in Expected files and in the targeted run, and its U-T4 rows pass with their assertions unchanged.
- Advisory fix: add `capabilities: { conditionalWrites: false }` to the mocked store. The file's header comment says "`listFolderUndo` is unchanged"; correct that in the same edit.

### F6. SUBSTANTIVE, `defect`, fix-in-this-PR: the required caps field is a type error in `bootstrap.upstreamAgreement.svelte.test.ts`
- Contract: `pnpm check` is green (required by the plan and by CI). The plan says that tests with their own `nodeCaps` object "do not name the `NodeCaps` type" and "I expect no type error".
- State: `NodeCaps` gains the required field `workspaceUndo` (plan-r1 section 3).
- Expected: no type error, or the file is listed.
- Observed: one new error, TS2769, at `src/ts/bootstrap.upstreamAgreement.svelte.test.ts:86`. The file uses `vi.mock(import('src/ts/storage/nodeStorage'), ...)`. That form checks the factory against the real module type, so its `nodeCapsMock` must return a full `NodeCaps`. It needs no type name for that.
- Scope: one test file, missing from Expected files. The mocks that already leave out `scheduleRunner` use the string form and are not checked.
- Evidence: `g1r2-types.mjs` uses the repository's TypeScript and tsconfig and checks all 26 `.ts` files that name `nodeCaps`, with `nodeStorage.ts` patched in memory. Base: 0 errors. Patched: 1 error, this one. It does not check `.svelte` files.
- Closure: the file is in Expected files with its mock carrying `workspaceUndo`, the "no type error" sentence is corrected, and `pnpm check` is green.
- Advisory fix: add `workspaceUndo: null` to the mock. It answers `workspace: false`, so no journal work follows.

### E1. EDITORIAL: A11 lost a clause
"Acceptance scenarios (all)" repeats A11 without the addendum's second sentence: the desktop, Android and delete notes are unchanged, checked in the diff. Addendum section A still says these notes are not edited, so the behavior is clear. Put the clause back, because Gate 2 reads this list.

## Questions of the brief

**2. The new byte rule.** I found no new way to delete copies.
- A capped value is far above any reachable sum: 500 copies of 5 MiB are about 2.6 billion bytes. So only changes and days can evict.
- 9007199254740991 passes JSON and the page's safe-integer check. Without the cap, the page would treat all three limits as unknown, as the plan says.
- Changes and days above their range are still refused, as MC-16202 requires. M28 guards that.
- The start line prints the plain number, not an exponent, and in the stated order.

**3. Exact comparisons of the caps answer.** The list is complete: `nodeGuardedRoutes`, `nodeListPrefix` and `nodeCaps`.
- I got the same counts, 63 files and 48 tests.
- I also searched for the answer's keys, for escaped and split forms of the path, and for the caps variable inside equality checks. I opened the reads the plan's table does not name (`nodeServerRoutes`, `nodeExportRoutes` at the limiter row, the offset rows of `nodeCaps`, `nodeLoginKeyWrite`). None compares the body of a successful answer.
- F5 and F6 are not caps comparisons, so this search could not find them.

**4. Consolidated tables.** Apart from F5, F6 and E1, nothing was dropped.
- Every file, test (U, S, N, P, T, G, C) and mutant (M1 to M25) of the two earlier documents is there.
- The changed rows (U1, U3, U4, M12) follow the new byte rule.
- M26 to M33 each change an assertion of their named tests, by reading.
- All existing source, language, test and readme files in the table are CRLF, as stated.

**5. Readme.** True, complete for the rulings, and plain.
- Checked in source: the 5 MiB copy limit (a larger file can only be deleted or moved, and neither can be undone then), days only at page load, the runner exception, and limits read once per page.
- MC-16201 to MC-16203 and MC-16205 to MC-16207 are all carried. The text is ASCII.

## Accepted limitations checked
- MC-16206: a page or runner left open across a raise trims by the old limits. The readme and release note warn about it.
- MC-16205 (scope cut for this ticket): the readme names the effect; follow-up #2888.
- MC-16202: a mistyped raise removes copies beyond the default. Logged and in the readme.

## Simpler path (MC-777, advisory)
None found. This is the second reject, so I looked at the mechanism again: none of the blocking findings F1, F2, F5 and F6 comes from its structure. F2, F5 and F6 share one cause, an incomplete list of the tests a contract change touches. For the next revision, use the type check in `g1r2-types.mjs` and a search for store mocks without `capabilities` instead of another reading pass.

## Evidence and artifacts
- `g1r2-types.mjs` (new): type check before and after the planned field. Run: `node g1r2-types.mjs <worktree>`, about 45 s.
- `g1r2-probe.mjs` (new): the planned list default over the mocked store shape.
- `r2-probe.mjs` (existing): rerun unchanged.
- Read in the worktree: `folderUndo.ts`, `folderUndoPlan.ts`, `folderGate.ts`, `nodeStorage.ts`, `server.cjs` (workspace block, caps), `readme.md`, `ToolStepList.svelte`, `bootstrap.ts`, `index.lazy.test.ts`, `docker-check.yml` and the tests named above, each in the relevant parts.
- Not checked: the plan's claim about other worktrees' edits.
- No repository file was changed.
