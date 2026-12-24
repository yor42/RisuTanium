[APPROVE]

# Gate 1, round 3: #2879 operator-settable Undo limits

Reviewed `revision-r3.md` against `gate1-r2.md`, with `revision-r2.md` and `plan-r1.md` where referred to, at de795f4d7 (only untracked file: `Agents/mc/undoenv.md`).

## Summary
- F5, F6 and E1 are closed at plan level.
- I found no further existing test or type use that the planned change breaks.
- The order in `listFolderUndo` holds in source. An absent `workspaceUndo` is safe.
- No Opus re-check is needed. r3 pins where the limits are read and states that `undefined` counts as `null`. Neither changes what is deleted in any state the product can reach, and no contract test is weakened.
- No new-risk hold and no Maintainer question.

## Round 2 findings

| Finding | Answer | Basis |
|---|---|---|
| F5 `nodeWorkspaceUndoList.test.ts` | ACCEPTED | In the file table and targeted run (G2). The edit adds `capabilities: { conditionalWrites: false }` and fixes the header comment. Assertions unchanged. With that property the planned list default is the fixed limits and `nodeCaps` is not read; the consent-off row returns before the limits |
| F6 `bootstrap.upstreamAgreement.svelte.test.ts` | ACCEPTED | In the file table, mock gains `workspaceUndo: null`, the "no type error" sentence is replaced. I reran `d4-fix.mjs`: contract only, 1 error (TS2769); with both edits, 0. `pnpm check` green remains for Gate 2 |
| E1 A11 clause | ACCEPTED | Section 5 restores it |

## Question 2: another broken test or type use
None found. My searches, with `git grep` over `src`, `util` and `server`:
- Server module loading: no test or workflow copies a hand-kept list of current `server/node` modules, so the new `require` breaks none (`extractServer` extracts every `.cjs` of an old hash).
- Server output: the checks found are `toContain`, counted markers or filtered lines. None requires an empty or complete log.
- No exact comparison of the `nodeCaps()` result matched `nodeCaps()).toEqual/toStrictEqual/toMatchSnapshot`.
- Read counts: `bootstrap.runnerGate` and `backupStreamNode` count one caps request, which the memoized read keeps. `upstreamAgreement` counts one `nodeCaps` call and stops before the journal (`workspace: false`).
- Store mocks without `capabilities` in test files that name the list or its components: besides the F5 file, four hits (`ChatScreen.packCanvas`, `hoverOnBorderc`, `lightBase`, `packBase`). Each stubs or only names the chat screen or body and does not reach the list.
- Direct `listFolderUndo` test callers match the plan's set.
- `toolApprovalAssistantChangesNote`: the one existing test compares through the language function. No test of the readme text found.
- `.svelte` files are outside the designer's type check. The planned types add an optional parameter and default parameters; I did not read the six files again. `pnpm check` covers them.
- I read the `d4-types.out` result (one new error) and did not rerun the whole-program script.

COMPLETE for these patterns. Nothing was run under vitest, so timing effects of the extra await are not proven either way.

## Question 3: order in `listFolderUndo`
Holds. Source order is `getAppStore`, `journalStep(readIndex)`, the `disabled` return, `boundTo` with its empty `ok` return, then `listedItems(..., limit)`, all in one `try`. The limits read fits between the last two, and `store` is in scope there. A caller without consent never triggers it.

## Question 4: absent `workspaceUndo`
Safe with the falsy test. `null` from `undoLimitsOf` means: `capsLink` returns with no read or write; the boot skips trim and caps and still sweeps and resolves; `?.entries ?? FOLDER_UNDO_CAPS.entries` gives 50 for the list. No throw, no eviction. `'default'` and a numbers object are truthy, so they are unaffected. A mock with no `nodeCaps` export is caught inside `capsLink` and `listFolderUndo`; the boot already calls it in `journalNow` on the base.

## Findings
None.

## Non-blocking improvements
- r3's targeted-run bullet says "instead of only the ones r2 names". It is under "added to r2's list", so `folderJournalBootNode.test.ts` (G1) stays; the coder brief should name it so it is not read as replaced.

## Simpler path (MC-777, advisory)
None found.

## Limitations
No server, vitest, `pnpm` or build was run. Accepted limitations (MC-16205 scope cut for this ticket, MC-16206, MC-16202) are unchanged by r3. No repository file was changed. I ran the existing `d4-fix.mjs`; no new scratch file except this report.
