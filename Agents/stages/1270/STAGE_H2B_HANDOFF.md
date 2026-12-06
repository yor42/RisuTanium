# #1270 stage H2b handoff: send, reply and Compact now hooks

## Completed

- Branch `claude/1270-h2b`, PR "Refs #1270". Base origin/main 214b8a9ec (H2a, PR #1451). Commits: 1f497d920 reproducers and guards (written before the code), 5ce1c8f0e implementation and locales, 93b9e6aaf Gate 2 remediation (tests only).
- `hookEngine.ts`: `evaluateBeforeSend` (lock first, then the first matching deny in list order, context items capped; its own try/catch returns `error`), `beforeSendAuditKey` (`before-send:<id|locked|error>`), `hookContextAt` for run-start, after-reply and run-end (context only; its own try/catch returns no items), `fitHookContextItems`, `hookSystemBlock` (`Workspace rules set by the user:` then `- <label>: <text>` lines). `matchRule` is still called only from here.
- `utilityConversation.svelte.ts`: before-send in `prepareSend` right after the model check, before `presetName`, `utilityAvailable`, the cap and delete questions and every write; Continue is judged the same way. `SendRefusal` `'hook-blocked'` and `'hooks-unreadable'`. The system block joins after the pinned skill: before-send context, run-start, then queued context. One module-private slot keyed `${mode}:${conversationId}`, filled by after-reply (done replies only) and run-end while the run and conversation still match, cleared synchronously right before `requestChatDataMain`, in `clearOpenConversation` and in `openUtilityConversation`. A send carrying before-send or queued context sizes in full and stores no `lastPrompt` (`hookVaries`). Compact now: `compactUtilityNow` returns `'refused'` and `getUtilityCompaction` reports `'refused'` (after the `'running'` branch) while the hooks are locked. `InstructionSummary.hookLabels` (memory only, set only when non-empty).
- `toolAudit.ts`: `AuditInput` `mode` and `conv`, used only by the before-send refusal; every other caller builds byte-identical entries.
- Locales: `refusalHookBlocked`, `refusalHooksNewer`, `refusalHooksCorrupt`, `refusalHooksConfig` in en.ts and the 7 locales (translator; the session reworded the Korean deny string). The three lock strings use the ruled English words.
- No MC entries: nothing in this stage needed a new or derived ruling (MC block 8580..8589 unused).

## Decisions and deltas against PLAN.md

- D1: `hookLabels` is optional and written only when non-empty, so a workspace without hooks keeps the exact summary object (I8; utilityWorkspaceRun.svelte.test.ts asserts it with `toEqual`). H3 reads `?? []`.
- D2: S11 leg 2 (no workspace, no evaluation) sits in the throw-seam file; the run-start leg is pinned separately without the seam (Gate 2 remediation, mutant B18c).
- D3: the tool-argument and tool-result canary legs are not repeated here; H2b changes no tool path. S10 adds a before-tool-call deny leg with a canary in `write_file.text` driven through `authorizeToolCall` (Gate 1 note 1).
- The in-page `.rtb` restore never reaches `clearOpenConversation`: every restore path ends in a page reload (rtbRestoreFinish.ts `finishRtbRestore`, rtbSettingsRestore.ts, rtbBootRestore.ts), which drops the slot. No restore hook was needed (PLAN open item closed).
- Send-path search re-run on 214b8a9ec: still two request sites in `src/ts/process/utility` (`runCompaction` and `runSend`); `compactUtilityNow` was the only bypass of `prepareSend` and is now locked.

## Gate record

- Stage plan by the designer (Opus), three deviations, so a narrow Gate 1 (Sonnet adversarial-reviewer) ran: [EDITORIAL], 3 notes; the S1c prompts setup and an S10 tool-canary leg were applied in the tests, the S11 leg 2 scope recorded as a limitation.
- Gate 2 round 1 (fresh opus-reviewer) [REJECT]: finding 1, no test pinned that the mode reaches the before-send deny (reviewer mutant G28 survived). Findings 2-5 editorial. Remediation 93b9e6aaf (tests only) adds the Hybrid-only deny, reply-text and stopped-outcome facts, Hybrid run-start modes, the queue and occurrence caps and the no-workspace run-start, and restores two final newlines.
- Gate 2 round 2 (fresh opus-reviewer) [EDITORIAL]: one note, two test labels swapped between (G) and (N) (S13g needs the new code, S13b passes on base); fixed. The finding 4 disposition (known limitation) accepted; the reviewer killed its own mutants R1, R4 and R5 by assertion.

## Tests

- Reproducers on the base (1f497d920 = 214b8a9ec plus tests): 4 files, 131 tests, 33 failed, all by AssertionError (orchestrator re-run), 98 passed.
- At HEAD: src/ts/process/utility and src/ts/process/mcp 118 files, 2295 passed. The repo-wide source-scan set plus those folders (at 5ce1c8f0e): 297 files, 8330 passed, 3 skipped. svelte-check 0 errors, the 5 warnings that were already there. localeParity green.
- Mutants (scratch copy): 31 of 33 plan mutants killed by assertion (M31b by the rejection its test asserts resolves); survivors B12a, B12b and B18c were test gaps, fixed in 93b9e6aaf and killed by assertion there, with the reviewer's G22, G27, G28 and G29. The clear in `clearOpenConversation` is equivalent by design (a New always changes the key).

## Next stage

H3 (Tier 2, native Sonnet reviewer, opus only if mutator semantics change): `WorkspaceHooks.svelte`, presets, the ToolApprovalLog `whyText('hook')`, the instructions panel reading `hookLabels ?? []`, device rows D1-D4, `Closes #1270`.

## Device rows owed

None for H2b alone (the refusal text renders through the existing status line). H3 owes D1-D4; D2 (a before-send block in Utility and Hybrid, typed text kept, message readable at 360 px) and D3's Compact now row exercise this stage's code.

## Unresolved

- Known limitation (Gate 2 finding 4): a Stop during the last prompt estimate, after the queued context was composed, still uses up the queued slot, because the clear sits right before the request as PLAN section 2 requires. Cost: one missing context line on the next send; no security or data effect.
- Carry to H3 (Gate 2 finding 5): every locale keeps the English word "Hooks" in `refusalHooksCorrupt`; align it with the H3 section label in each locale.
- Known limitation (Gate 1 note 3): the throw-seam S11 leg sees only the before-send evaluation; the context events are pinned by B18c's non-throwing leg.
- Collision: #1268 S3s (uncommitted at review time) edits toolAudit.ts (`auditSpawnDecision`), en.ts and the locales at other positions. Disjoint hunks; whichever merges second rebases additively and re-runs localeParity and the toolAudit tests.
