# #2600 (B1): answers to CHECKLIST.md

Filled in by the ticket session from the build reports and the source, before Gate 2. "Test" names a row in `nodeRunnerResume.test.ts` unless another file is given.

| Item | Answer | Where |
|---|---|---|
| 1 capability read | met by #2940 (on main); `schedulePauseCapable` in `nodeRunnerTransport.ts` also does not remember a failed read | `pausedCall.test.ts` (failed capability read) |
| 2 reproducer of G2-1 | met | R20, first test; mutant G4-2 |
| 3 folder turned off after the claim | met: one more read of the entry before `unavailable` or `workspace-off` is recorded | R15, the two "turned off after the claim" tests |
| 4 wording of `error` without a reason | not in this PR: for #2601, to be put into its issue | none |
| 5 R16 cut off by the global switch | met for the switch-off; the restore case of R16 was missing at Gate 2 round 1 (F2) and is added with its remediation | R16 |
| 6 `once` refused when the epoch is null | met, server | `schedulePausesServer.test.ts`, P14 |
| 7 unreadable schedules are `later` | met | R10, "a list this page cannot read is later" |
| 8 bound of two open folder requests | known limitation | none |
| 9 several unclear claims, then a reload | known limitation | none |
| 10 order | met: #2940 and #2949 are both on main and in this branch | none |
| 11, 12, 15 #2949 | met: its lines are unchanged; a resume does not read the loop's own report | R15, "refused unavailable and no added row"; R20 |
| 13 #2940 as merged | met: the loop comes from `loopFor` only | R16 and R20 with `setNodeFolderRequestLimit` |
| 14 MC-16418 and MC-16500 | met: removed from `Agents/mc/pauseb1.md` | none |

## Rows that are met in a weaker or other form than designed

- **R2:** arguments that differ after the 800-character summary, a different summary and a different view text are shown at the approver's unit level (`pausedCall.test.ts`), because a resume sends the recorded arguments themselves.
- **R16:** the minutes limit during an open write is replaced by the global switch (checklist item 5).
- **R1:** Undo is read through `replyUndoState`, not through `scheduledReplyControl`.
- **P4:** the order of writes in `finish` has no row of its own; P7 covers part of it.
- **Deleted schedule (R10):** the runner test shows the record only; the discard on import is I3 in `nodeIntake.test.ts`.
