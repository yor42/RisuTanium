# #1269 stage T6-3b handoff: folder undo journal engine and boot hook

## Completed

- PR on branch `claude/1269-t6-3b` (Refs #1269; the ticket stays open). Scope: the T6-3b row of the PLAN v10 addendum, plus the MC-9442 scope amendments.
- The stage is dark. Nothing calls `journaledWrite` or the undo entry points until T6-4. The boot hook and the workspace delete hook act only on an existing journal, and none exists before T6-4.
- New application code:
  - `src/ts/process/mcp/folder/folderUndoPlan.ts` (pure): the index v1 codec, liveness, the classifier and action planner, caps selection and the sweep set.
  - `src/ts/process/mcp/folder/folderUndo.ts` (I/O):
    - the journal queue and the root lock;
    - `journaledWrite`;
    - pending resolution (`ensureResolved`);
    - listing and visibility;
    - pre-check, choice and the per-file executor;
    - `removeWorkspaceFolderUndo`;
    - `folderJournalAtBoot`.
- Edited application code:
  - `folderConsent.ts`: `folderRootFold` and `listFolderBindings`, read-only (MC-9442).
  - `tauriDurableWrite.ts`: `consent/folder-undo/` is durable.
  - `toolAudit.ts`: `auditRunId`, the `undone` decision and the `undo` source.
  - `workspaceModel.svelte.ts`: workspace delete removes the workspace's journal entries after its consent.
  - `bootstrap.ts`: `void folderJournalAtBoot()` in its own try/catch, right after the vector sweep.
- Tests and fixtures:
  - new: `folderUndoRig.ts` and the `folderUndo*` test files under `src/ts/process/mcp/folder/tests/`, plus `src/ts/bootstrap.folderJournal.test.ts`;
  - edited: `folderWriteFake.ts` (hash parity, `nullMode`), `folderWriteScenarios.test.ts`, `src-tauri/tests/fixtures/folder-write-scenarios.json` (`hash` rows), `src-tauri/src/folder_fs/write_tests.rs` (the `hash` runner, test only), and `tauriDurableWrite.test.ts`.
- `Agents/mc/1269-t63b.md`: MC-9440..9444.

## Decisions

- MC-9440 (maintainer): undo of a move whose destination is read-only stops halfway and reports it (T6-3a leftover E10).
- MC-9441: a journal write that answers `flushed: false` counts as written.
- MC-9442: the scope amendments.
- MC-9443: a no-copy write whose append fails proceeds without an entry.
- MC-9444: the page-reload residual (undo lost, never content).

## Contract for T6-4

- Consume the exported API of `folderUndo.ts`. Results are codes; T6-4 maps them to locale text.
- `journaledWrite` must be called inside the write tools with the card's approved `preHash` and the run's `signal`.
- M144 (Undo offered with an empty scope) is killed only by W19, a T6-4 jsdom row.
- T6-4 also carries MC-9284, MC-9287 and `writtenTextKey`, from STAGE_T2B_HANDOFF.

## Gates

- Gate 1 (opus-reviewer):
  - round 1 [REJECT]: S1, the undo entry's `mode` and `tmp`; S2, B1 could not detect an await;
  - round 2 [EDITORIAL]: E1-E7, applied through the implementation brief.
- Gate 2:
  - round 1, opus-reviewer, [REJECT]: S1, J37 was below the accepted exhaustive row; S2, the resolution abort was untested. Both were test-only; no engine defect was found. E1-E7 were editorial; E3 was a one-line audit fix.
  - re-check, fresh adversarial-reviewer: [ACCEPT].

## Tests and evidence

Run on Windows 11, in the worktree. The PR body carries the final numbers after the rebase.

- Mutants were run in scratch copies:
  - the TS-side T6-3 group and the plan's N rows;
  - 66 in round 3, with 5 survivors (M84a, M123, M140b, N8a, N15) killed by added tests;
  - Gate 2's G1, G5, G8, G13, G23, G38 and G40 killed after remediation.
- Equivalent mutant: M143 alone. The caps rule refuses on its own to evict an undo entry while a step it reverses remains.
- J37 enumerates 137622 cases in about 1 s.
- `cargo test --lib folder`: 136 passed, with the `hash` rows.

## Leftovers

- E7 (Gate 2): the DG diagnostic's write-side missing-parent fixture rows were not added. In the fake, an undo create under a deleted parent answers `changed`; Rust's answer is unverified. This is content-safe, because every call carries `expect_pre_hash`. T6-4 or a follow-up adds the rows.
- B1 deviations, each covered elsewhere and named in the PR:
  - (a) is covered by a Hooks row;
  - (b) by J17;
  - (e) and (f): N8a and N8b are killed by other assertions.
- TO VERIFY: restore keeps `consent/folder-undo/`. No drive code names the prefix, but the full-restore path was not traced.
- Known limitations, listed in the PR body:
  - the reload residual;
  - mark paths are not re-read at execute;
  - a temp left after a failed cleanup;
  - an evicted pending entry's temp;
  - mode staleness after `choose`;
  - `flushed: false`.

## Device rows

None for T6-3b, because the stage is dark. The PC rows D5, D6, D9, D11 and D13 belong to T6-4.

## Next stage

T6-4 (write tools, diff card, approval binding, undo UI), after this PR merges. Read PLAN.md v9 and v10, this file and `Agents/mc/1269-t63b.md`. The maintainer is asked before that stage starts (MC-3621, MC-3622).
