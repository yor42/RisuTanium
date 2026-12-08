# #1269 stage T6-4 handoff: folder write tools, diff card, approval binding and undo UI

## Completed

- PR on branch `claude/1269-t6-4` (Refs #1269). T6-4 is the last stage of the plan (PLAN v10 addendum, stage table). After it merges, the ticket's remaining work is:
  - the owed device rows (below);
  - the follow-ups listed under Leftovers.
- Scope: the T6-4 row of PLAN v9, as specified in the stage plan v3 (session scratch; accepted at Gate 1 round 3), plus the MC-9574 scope amendments.
- Lit in this stage:
  - `folder_write`, `folder_edit`, `folder_move` and `folder_delete` are advertised in Utility mode with a bound folder (desktop only).
  - Each call previews (A8), shows the diff card and binds the approval to the exact bytes shown (`folderApproval.ts`). It writes through `journaledWrite` with the approved pre-hash and the run's signal.
  - The undo UI: per-step Undo, "Undo this reply", Recent folder changes in the folder section, and the inline conflict and result panel.
- New application code:
  - `src/ts/process/mcp/folder/folderApproval.ts`: the WeakMap binding, `takeFolderAuthority` and the texts.
  - `folder/folderDiff.ts`: the lazy line diff, clip, counts and card builder.
  - `folder/folderUndoUi.ts`: the engine wiring and the code-to-key table.
  - `src/lib/Utility/folderUndoRun.svelte.ts`: the run-blocked state for MC-9573.
  - `src/lib/Utility/FolderUndoPanel.svelte`.
- Edited application code:
  - `folderGate.ts`: `previewFolderWrite`, the parsed-args snapshot, the floor and deny re-judge on the parsed paths, and refusal of non-text new content.
  - `toolAuthorize.ts`: step 11, placed before the approval slot.
  - `toolApproval.ts` and `alert.ts`: the folder card type.
  - `folderclient.ts`: the write tools.
  - `mcp.ts` and `request/toolLoop.ts`: the step tags (MC-9571) and `ToolStep.undo`.
  - `toolAudit.ts`: `writtenTextKey` for `folder_write`.
  - `advertisedFor.ts`.
  - `ToolApprovalPrompt.svelte`, `ToolStepList.svelte`, `WorkspaceManager.svelte` and `ToolApprovalLog.svelte`.
  - `en.ts` plus the 7 locales.
- Test support: `folderWriteFake.ts` (`folder_read_many`), `folderUndoRig.ts`, and the six missing-parent rows in `src-tauri/tests/fixtures/folder-write-scenarios.json`.
- `Agents/mc/1269-t64.md`: MC-9570..9576.

## Decisions

- MC-9570 (maintainer): the action line on the card.
- MC-9571 (maintainer): step tags. `changed` is refused and not counted; other execution failures are failed; coded refusals are refused with their reason (settles MC-9284).
- MC-9572 (maintainer): the inline panel; AlertComp is unchanged.
- MC-9573 (maintainer): Undo is disabled while a reply in the same workspace runs.
- MC-9574: derived rulings and scope amendments.
- MC-9575: a restore keeps the journal (settles the T6-3b TO VERIFY).
- MC-9576: Rust and the fake agree on the missing-parent rows (settles the T6-3b E7).
- MC-9287: `folderRemoveConfirm` is reworded now that undo history exists.

## Gates

- Gate 1 (opus-reviewer): round 1 [REJECT], round 2 [REJECT], round 3 [EDITORIAL]. The mechanism was reconsidered at the second reject and kept; no edge failed twice.
- Gate 2 (opus-reviewer): round 1 [REJECT].
  - S1: a write or edit whose new text was not decodable text got a card with no diff and still wrote. It is fixed in `previewWrite` and in the card builder, with W5 rows.
  - S2: the W4 journal-disabled row was missing; it is added.
  - E1: the X9 and X5b rows are added. X5a is a known limitation.
- Re-check, fresh opus-reviewer: [APPROVE]. Its notes N1-N3 are known limitations:
  - N1: the card builder's throw has no test of its own; the gate check covers it.
  - N2: the refusal text says the file is not text when it is the new text that is not.
  - N3: a lone surrogate in the new text is written as U+FFFD, the same bytes the card shows.

## Tests and evidence

The PR body carries the final numbers after the rebase.

## Leftovers

- Follow-ups (not in this PR):
  - a retry cap for `changed` (G12);
  - the duplicated helpers in folderclient.ts;
  - the E-a forget residual;
  - the request-log fence risk (T6-2b);
  - the MC-9282 and MC-9286 limitations;
  - the T8 Hybrid ruling (MC-8009(9)).
- Known limitations:
  - X5a, the pre-consent re-check in the undo controller, is untested because it is not separable without a spy on the dynamic import. It is content-safe through the root lock and `expect_pre_hash`.
  - The T6-3b limitations carried, as that handoff lists them.

## Device rows owed (lane A)

- PC T6-4: D5, D6, D9, D11, and D13 if a mapped drive or WSL folder is available.
- PC T6-2b, still owed: D1-D4, D7, D8, D10, D13 and D14.
- Note 9: N1 (the folder feature is hidden).
- Each row's expected result is in the PR body.

## Next stage

None. When the device rows pass and the follow-ups have issues, the ticket can close (MC-2747).
