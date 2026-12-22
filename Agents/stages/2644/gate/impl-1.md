STATUS: DONE WITH ONE EXPECTED RED (localeParity until the translator adds the key); no commit made

## Summary
E9 is implemented in C:\Projects\RisuAI\.claude\worktrees\irise9 and all rows E9-T1..T15 pass. Every mutant M1..M17 was killed by the named test. `pnpm check`: 0 errors (9 pre-existing warnings, none in my files). The wide rerun is 616 of 617 files green; the only red file is src/lang/localeParity.test.ts (7 locales), because only en.ts has `utility.appDataAskConversation`; the translator owns the other 7 (brief).

## Incidents (both repaired, no repository effect left)
1. Earlier: one script wrote src/ts/process/utility/appDataAsker.ts in the MAIN checkout via a relative path; the content was moved into the worktree and the main file restored with `git checkout -- <file>`. `git -C C:\Projects\RisuAI status --short -- src` is empty now.
2. M6 (below) temporarily edited src/ts/process/utility/assistants/builtinIrisReconcile.ts, which is outside the write grant. It was restored byte-for-byte (hash equal to the backup, absent from git diff). Needed because the mutant is defined on that file.

## Changed files (all CRLF, checked by CR=LF count per file)
Source: appDataSessionGrants.ts (new, no imports); appDataRun.ts (grantKey, scopeOf union, latch clears assistant-wide, grantForConversation returns boolean and re-checks revoked/abort/stillAllowed); appDataClient.ts (ask returns false|'run'|'conversation'; conversation only for a character question; grant recorded and audited `session` only when recorded else `once`; confirmPrivate only on 'run'); appDataAsker.ts (offerConversation; wider only on an offered character card; 'wider' maps to 'conversation' only if offered and not aborted; pageConfirm splits `wider` out to satisfy the overloads); alert.ts (widerLabel, overloaded alertConfirm); AlertComp.svelte (wider button between Stop and Yes, data-count = 2 + stop + wider); pattern-dialog.css (one data-count="4" rule: confirm button full width, mirrors the 3-button rule); utilityConversation.svelte.ts (runSendWith appDataInput literal only: grantKey, offerConversation: true); assistantStore.ts (setAssistantReadsAppData(off) clears before any return, so a refusal also clears; removeAssistantRecord clears); conversationStore.ts (clear in deleteConversation, deleteAllConversations, deleteOldest, tombstoneConversation); en.ts (one key).
Tests: appDataSessionGrants.test.ts (new), clientFixtures.ts (startRun grantKey), appDataClientAsk, appDataRun, appDataAsker, AlertComp.askStop (also widened two existing `answers` types), assistantStore.svelte, conversationStore.svelte, hybridAppDataRun.svelte, irisClient, accessibilitySettingsData.irisEnabled.

## Required rows (all pass)
T1, T2 (hybrid plus module-level latch with a sibling conversation of the same assistant, N1), T3, T6, T9 in hybridAppDataRun (42 tests passed with the leaf file); T4 (including B's Carol replacing A's entry, N5), T13 in appDataRun.test.ts; T4b, T14 in assistantStore.svelte.test.ts; T5 in appDataSessionGrants.test.ts; T6b, T11 in appDataAsker.test.ts; T6c, T12 in appDataClientAsk.test.ts; T7 in accessibilitySettingsData.irisEnabled.test.ts; T8a..d in conversationStore.svelte.test.ts; T10, T10b in AlertComp.askStop.svelte.test.ts; T15 in irisClient.test.ts.
Test-design notes: Escape does not close an `ask` prompt (alertEscape table: ask is 'ignore'), so T10's fail-closed check uses the signal abort path, which resolves false; headless and Back answer 'no' by the unchanged `headlessAnswerFor`.
Red evidence classes: T10, T11, T12 rows can fail on base by assertion; T5, T13, T14 (and T15) are compatibility guards; the rest are mutant-only as the plan states.

## Mutants (edit in the worktree, run, restore from %TEMP%\risu-irise9\mut\Mn.orig, hash-compared; script run-mutants.ps1 there; outputs out-*.txt)
- M1 grants keyed by assistant only (`grants.get/set(conversationId` -> assistantId): killed by E9-T1 (hybrid) and 4 leaf rows.
- M2 latch does not clear: killed by E9-T2 (hybrid) and the module-level latch row.
- M3 setter does not clear: killed by E9-T3 (expected 2 confirms, got 1), E9-T14 rows.
- M4 conversationGrantsOf ignores assistantId: killed by E9-T4 and 3 leaf rows.
- M5 privateGrantsOf unions the conversation set: killed by E9-T6 ("called 2 times, got 1").
- M6 irisToggled writes readsAppData directly (outside-grant file, temporary): killed by E9-T7 (`expected ['x'] to deeply equal []`).
- M7 removeAssistantRecord does not clear: killed by E9-T4b.
- M8a..d one delete path each: killed by E9-T8a, T8b, T8c, T8d (`expected ['bob'] to deeply equal []`).
- M9 ask honours 'conversation' without the abort/stillAllowed post-check: killed by E9-T9.
- M10 asker passes wider on a private question: killed by E9-T6b (`expected 'conversation' to be false`).
- M11 'conversation' on a private question treated as yes: killed by E9-T6c.
- M12 alertConfirm returns 'wider' when not offered: killed by E9-T10b (`expected ['wider'] to deeply equal [false]`).
- M13 asker maps wider without offerConversation: killed by E9-T11 and T6b.
- M14 runSendWith omits grantKey: killed by E9-T1, T2, T3, T6 (4 failed).
- M15 audit says once for a conversation grant: killed by E9-T12.
- M16 clearAssistantConversationGrants ignores assistantId: killed by E9-T14, E9-T4b and a leaf row.
- M17 recordConversationGrant merges: killed by E9-T4 and a leaf row.

## Reruns
`node node_modules/vitest/vitest.mjs run` over: appdata/tests, utility/tests, assistants/tests, assistantManage, ManagerAssistantReadsAppData, ManagerAssistantDetail.builtin, irisEnabled, bootstrap.builtinIris, irisClient, irisCardSink, src/lib/Others/AlertComp*, alertPrompts, src/ts/alert*, keyListenersUnderAlert, pluginBootAsk.alertComp, HypaV3Modal managers.confirm, UtilityScreen.reading, assistantsDirty, assistantImageKeepSet, src/ts/iris/, storage/tests/store2/, src/lang: Test Files 616 passed, 1 failed (localeParity, 7 tests: the missing key in the 7 other locales); Tests 14786 passed, 7 failed, 72 skipped. No teardown flake seen. After the final pageConfirm fix I reran appDataAsker, AlertComp.askStop, hybridAppDataRun and the leaf tests: all pass (22 and 42 tests).
`pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): first run had 1 error (the overload call in pageConfirm), fixed; final: 0 ERRORS, 9 WARNINGS (all pre-existing, in other files).

## Final state
`git diff --stat`: 20 modified files plus 3 untracked (appDataSessionGrants.ts, its test, and the pre-existing Agents entries); all inside the grant except the temporary M6 edit (restored). Main checkout `src` is clean.

## Omissions and open items
- Other 7 locales: translator owns them; localeParity stays red until then.
- N4 device look at 360 CSS px for the four-button dialog is owed (not done, no device).
- Remaining gaps per plan: PQ-E9-1 / #2755 (peer fast-forward) and remembered grants #2650 are out of scope.
- The `wider` option is declared on `alertConfirm` only; no other alertConfirm caller changed (no `wider` passed elsewhere).
