# #1266 (T3) stage S2 handoff

Stage S2 covers keyed conversations, the writer with dirty tracking, the History UI and footer, the limits UI and persisted Continue. Branch `claude/1266-s2`, one commit on origin/main 4d4ade8dc, PR body "Refs #1266". The plan is `PLAN.md` (v4), and S1 is in `STAGE_S1_HANDOFF.md`. Rulings: MC-7200..7208 (`Agents/mc/1266-plan.md`) and this stage's `Agents/mc/1266-s2.md`: MC-7500 (Q7 wording), MC-7501 (stage start) and MC-7502 (device picker taps for this run). MC-7503..7509 are unused.

## What S2 delivers
- Writer: `process/utility/conversations/conversationStore.ts` implements mutations 1-12 and 14; 13 is S1's `writeUtilityLimit`.
  - Copy-on-write, with a new `utilityConversations` list assigned synchronously.
  - In-memory tombstones.
  - Byte totals memoised by object identity.
  - `requestSaveNow` after 3, 9, 10, 11, 12 and 14.
  - It never mutates a placeholder, and Delete one and delete-oldest leave a placeholder that shares the id (G2-2).
  - Entry guard (ENTRY_MAX_BYTES); a page guard makes E6 unreachable, and the encoder skip stays as a backstop.
  - Stored error: scrubbed with `fetchLogRedactor` and the `Bearer\s+\S+` rule, then cut (E12).
  - Steps keep no tool arguments. The X7 interim rule applies because `redactedStepSummary` is not on main yet.
  - Hooks (`requestSaveNow`, `fetchLogRedactor`) are installed by `globalApi.svelte.ts`. With no hooks, a stored error becomes `[redacted]`.
- Send pipeline (`utilityConversation.svelte.ts`): `prepareSend` runs steps 1-6, including the model/format refusal (G2-1: no record, no prompt, input kept), and `runSend` runs steps 7-9.
  - Count and total prompts: delete-oldest never offers the open conversation, and oldest means least recently updated.
  - A decline runs the conversation unsaved and asks again at the next send. An accepted delete-oldest saves the whole unsaved conversation (R3).
  - A saved open conversation at the total limit is refused with `storage-full` (a design decision accepted at Gate 2).
  - Persisted Continue (mutation 14) is id-checked and runs after steps 1-6 (R10). R3-E5: fullness is measured on the conversation after the pair is removed and the resend appended.
  - X6: `toolLoop.conversation = {key: 'utility:<id>', mode}`. Integration with #1265 S2b: the run calls `noteActiveConversation(key)`, and New, open-other and delete of the open conversation call `noteActiveConversation(null)`.
- UI:
  - `UtilityScreen.svelte` shows the not-saved note for the unsaved case only, with a reason line. It also shows the interrupted marker (never written), the read-only banners and the capped-turn Continue.
  - "Saved copy shortened" (MC-7207a) appears in-session and after a reload.
  - New `ConversationHistory.svelte`: the list, the badge ("other" for a mode this build cannot run, Hybrid included), the workspace filter, Resume, "Open (read-only)" for a newer mode, Delete, Delete all and the unreadable footer.
  - New `ConversationLimits.svelte`: five limits, each with Off.
- S1 carry items: E5 (conversation label in `unsavableItemNotice`), E6, the entry guard, R3-E5 and E12 are done. E13 needed nothing.
- Strings: about 60 new or changed en keys, with all 7 locales (translator). The Korean strings are provisional and listed in the PR body. Q7 (MC-7500) is applied.

## Gates and tests
- Gate 1: v4 accepted at the plan stage. S2 did not revise the plan.
- Gate 2:
  - Round 1, opus-reviewer: [REJECT] with G2-1..G2-4 SUBSTANTIVE and E-1..E-7 EDITORIAL.
  - Round 2, a fresh opus-reviewer re-check: [REJECT]. Every round 1 item was resolved, and N-1 (a CI-red `usageCallSites.test.ts` mock) was SUBSTANTIVE. N-2..N-4 were EDITORIAL.
  - Round 3, a fresh adversarial-reviewer (the change since round 2 is test-only, MC-3767): [APPROVE].
  - Reports: `%TEMP%/risu-b715/1266s2/gate2-opus-r1.md`, `gate2-opus-r2.md`, `recheck-r3.md`.
- Mutants: every S2 mutant in the plan list that falls in this scope was killed (coder reports `coder-a-result.md`, `coder-b-result.md`, `remediate-r1-result.md`), as were the reviewers' M1, M2, M10, M11 and M22. T14 is a reproducer, red on the exact base screen file.
- Verification on HEAD b417ad6d9 (before the handoff commit):
  - svelte-check: 0 errors, with 5 pre-existing warnings.
  - Full vitest: 3754 files passed. The single failure is `src/styles/tests/packBase.svelte.test.ts` (`@tailwindcss/oxide` is not resolvable through the node_modules junction; the module is absent from the main checkout too, and S2 touches no styles).

## Known limitations (also in the PR body)
- N-2: no in-session "saved copy shortened" on the save-whole path (after an accepted delete-oldest). It shows after a reload.
- N-3: the `runSend` model-check backstop runs after the writes. Reaching it needs a settings change during the delete-oldest confirm.
- E-5: at the MAX_PAGES boundary (4096 pages) a writer refusal after prepare is a silent `stale`, and a settle refused there drops the reply from the saved copy. The two-step create can leave an empty conversation.
- E-6: the E5 notice names the conversation by its id. It is a backstop-only path.
- Inherited from S1: R3-E2, R3-E4, E4 park dialog, proxy body limit, E8 empty id.

## Device rows (MC-2713, from the actual diff)
APK: release-kind test build of 4e4a61ee3 (signed SHA-256 b1f3d2393b9c0af3291b3896123d70ee6bddf6983a25370b1f04e240cac3d881, test key). Runs are under `%TEMP%/risu-b715/1266s2/dev`, `dev2` and `dev3`, each with a result file, screenshots and the guard log. Every lease was released clean.
- D6 steps 1-3: PASS.
  - Phone 2 (run 1): a connection and a task preset were made through the UI against a local mock. Two Utility conversations were saved by the S2 writer, and History showed "2 saved conversations" with both titles and the Utility badge. After a force-stop and relaunch, History listed the same two in the same order. Resume showed all 4 turns of the first one.
  - Phone 1 (run 2): the same History result.
- D6 steps 4-7 (full `.rtb` export, `pm clear`, restore, compare): OWED, not run.
  - Runs 1 and 2 reached the Android save picker. The guard's `pick` verb locates the Save button but not the filename field.
  - In each run, a picker crop wider than the controls was viewed: a Downloads header and one row, which the maintainer ruled a leftover (MC-7503). The crops were deleted.
  - Run 3 (the maintainer would tap the picker) stopped earlier, at the Utility mode switch. The located tap did nothing, twice.
  - The maintainer chose to leave the leg owed. A later device run, or a guard `pick` extension for the filename field, finishes it.
- S1-D1: moved to a PC row (MC-7503). On a phone the backup scope sheet is not reachable: the Settings shell is off for the mobile GUI.
- Runner deviations, recorded in the result files: input after a failed locate (run 1, twice; nothing left the app), one chained locate and tap, one unneeded `dumpsys window windows` (output not read), and the over-wide picker crops above.
- Leftovers for #1266:
  - L1: the classic panel's "Save RisuTanium Backup (.rtb)" confirm does not say that saved Utility conversations are included (MC-7206 help, MC-7503). It needs a new string, decided in a later stage.
  - L2: the D6 export and restore leg.
  - L3: the S1-D1 PC row.
- The plan's D1-D5 and D8-D10 touch S2 behaviour. They stay owed for the ticket.

## Next stage
S3 adds the token cap, the accumulator and the usage display. It starts only after the maintainer is asked (MC-3621/3622). S3 reads PLAN.md, this file and the S1 handoff. Scratch: `%TEMP%/risu-b715/1266s2/` (reviewer scratch copies have node_modules junctions: remove the junction alone, then the directory).
