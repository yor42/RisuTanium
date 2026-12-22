# E3b implementation report (#2641), dispatch e3b-impl

Worktree: C:/Projects/RisuAI/.claude/worktrees/e3b (branch claude/e3b). No git writes made. All files CRLF (checked: 36 changed/new files under src, zero LF-only lines).

## Status
DONE except one amendment: src/ts/process/utility/tests/conversationStore.svelte.test.ts is not in allowedWrites (edit denied). Its T13 closed-export-list test fails until the key is added (see Amendment request).

## Files changed (existing)
src/lang/en.ts; src/lib/Utility/UtilityScreen.svelte; src/ts/iris/{irisApply,irisListProposal,irisListTools,irisProposal,irisProposalSink,irisScriptTools,irisTarget}.ts; src/ts/process/mcp/appdata/{appDataRun,appDataText}.ts; src/ts/process/mcp/irisclient.ts; src/ts/process/utility/advertisedFor.ts; src/ts/process/utility/conversations/{conversationModel,conversationStore,usedMemory}.ts; src/ts/process/utility/utilityConversation.svelte.ts.
Test files edited: iris/tests/irisApply.svelte.test.ts (T5b); mcp/appdata/tests/appDataText.test.ts (T24); mcp/tests/irisClient.test.ts (T3, T3 unsuppressed, T4, T22, T18, T-ID, T23, T23b); utility/tests/advertisedForAppData.test.ts (T1, T27, T25); utility/tests/hybridAppDataRun.svelte.test.ts (T-RUN1 expectation, T1, T2, T14, T14b, T17, unsaved T1).
## Files new
src/lib/Utility/IrisTurnCards.svelte (+ .svelte.test.ts T26); src/ts/iris/{irisCardApply,irisCardFacts,irisCardLive,irisCardSink,irisReadNames}.ts; src/ts/process/mcp/appdata/appDataOwner.ts; src/ts/process/utility/conversations/{irisCardNote,irisCards}.ts; tests: iris/tests/{irisCardApply.svelte,irisCardLive,irisCardSink}.test.ts, conversations/tests/irisCardsCompat.test.ts.

## Per-step notes and deviations
- Steps follow PLAN rev 2 with G1 E1-E5 applied (E1 pairs in IRIS_DECISIONS; E2 order classification, live read, same cached object, `applying` key `conversationId|turnId|n`; E4 `ctx` added to boundOwner; E5 hybrid wording points creator notes at `app_read` part `creator_notes`).
- Deviation 1: four en keys `hybridParts{Lore,Regex,Greetings,Script}` (plan said one or two).
- Deviation 2: sink refusal text is the existing generic "not shown" text; the sink returns a boolean only, so no "suggest less" hint.
- Deviation 3: review guard in applyHybridCard: a card needing review and not ticked returns `ignored`, card stays pending (T10).
- Deviation 4: private-character refusal for the two fallback reads lives in IrisClient.callOnAppData, not in the tools.
- Cold-stub fixtures use `coldstorage: 'unit-1'` (the field holderOf and characterIdLookup read) instead of coldStubFixture.ts.
- Test harness note: a Proxy over the history service must bind methods and call the real whenReady after the gate, else the apply fails for a harness reason and T13c passes vacuously (found and fixed through the mutant run).

## Tests (node node_modules/vitest/vitest.mjs run ...)
- New/edited rows: irisCardApply 15, irisCardLive 12, irisCardSink 8, irisCardsCompat 13, irisClient 24, advertisedForAppData 11, appDataText 7, irisApply 27, IrisTurnCards.svelte.test 6, hybridAppDataRun 30: all pass.
- Broad targeted run (src/ts/iris src/ts/process/mcp src/ts/process/utility src/lib/Utility IrisProposalCard.persona src/ts/themePack src/ts/storage): 1337 files passed, 2 failed: (a) conversationStore T13 closed export list (the denied file, amendment below); (b) storage exportJob EXDEV row, unrelated, passes on main and passes when re-run in the worktree (load flake, 2 of 2 re-runs green). Log: Temp/risu-e3b/impl/t2.txt.
- Included green: irisTarget.test.ts (T5, T-ID unedited), utilityConversationNodeLoad, themePack areaParts.
- svelte-check (node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error, NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 9 warnings (pre-existing).

## Red-before-green
Rows on brand-new modules (irisCardApply, Live, Sink, Compat, IrisTurnCards) cannot run on the base: the module does not exist, so import fails (setup failure, not evidence). For rows on edited modules the evidence is the mutant that reverts the hunk (table below), run by in-place edit then restore: T1/T27 (readOnly honoured), T3 (stillAllowed, unsuppressed), T5b (path re-check), T18 (scopeOf), T24 (name line), T12 (reserve zero). I did not do a separate base checkout run for T22, T23, T23b, T4, T5b; their evidence is the same mutant-style reverts only where listed. Not independently demonstrated: T22, T23, T23b, T4 mutants (not run, see Omissions).

## Mutant table (mutant, killed by, output)
| Mutant | Result |
|---|---|
| honour propose under readOnly | KILLED advertisedForAppData "propose is honoured only with appData and never in a read-only request" |
| drop stillAllowed in IrisClient | KILLED irisClient "T3 a run revoked before the call refuses the proposal and the sink is not called" |
| drop interceptorsSuppressed | KILLED irisClient "T3 a loop whose interceptors are not suppressed..." (new row) |
| skip fp | KILLED irisCardLive T7 "after a reload a hand-edited field reads changed...", list card, script card |
| isLive drops run check (M-F2a) | KILLED irisCardApply T13b |
| isLive drops stored-item check (M-F2c) | KILLED irisCardApply T13c |
| drop path re-check | KILLED irisApply T5b |
| sink drops half budget | KILLED irisCardSink T12 (two rows) |
| sink drops cap | KILLED irisCardSink T11 |
| sink drops allowed | KILLED irisCardSink T3b |
| lookup ignores scopeOf | KILLED irisClient T18 (direct characterIdLookup out-of-scope row) |
| regex name line omitted | KILLED appDataText T24 |
| irisCardReserve zero | KILLED irisCardsCompat T12 reserve and fitUsedMemory rows, plus (before the amendment) none other |
| SURVIVED drop entry run check in applyHybridCard | equivalent: isLive rejects a live-run apply later, result still `ignored` and nothing written |
| SURVIVED drop `applying.has` double-tap guard / isLive applying check | equivalent: the second tap fails the applier's own before-check or the stored-item expected check, one history step, result `ignored`; layered guards |
| SURVIVED propose drops `persisted` | not killable at run level: an unsaved opted-in run in the harness (storage mode none) has no appData input at all; `persisted` false with appData needs the cap-declined or entry-full path, not built |

## Mutants not run
M-F1b, M-F1c, M-F2b, M-F7, M-NB1, M-NB3, M-NB4, M-F4, M-F5, and the T6, T9, T10, T19, T20, T21, T22, T23 named mutants were not run in this session (rows exist and pass; not mutation-checked). M-F1a: not killable through IrisClient because the current target is always in scopeOf; killed only by the direct characterIdLookup row. M-F1c is written as "lookup ignores scopeOf and is registered on every loop" (E3) and relies on T-ID; not run.

## New en.ts keys (en only; translator owns the other 7 locales)
language.iris: hybridCardOpenToApply, hybridCardOpen, hybridCardChanged, hybridCardUnusable, hybridCardNotResident, hybridCardNewer, hybridPartsLore, hybridPartsRegex, hybridPartsGreetings, hybridPartsScript. Reworded: language.iris.assistantReadsAppDataHelp, settingsShellInputIrisLimitsHint (top level). Locale parity for the 7 locales is therefore not yet satisfied.

## Open issues / omissions
- D1 (stored item identity through a reactive DBState.db) not demonstrated; the test stores mock is a plain object.
- T15 test uses loadLocale('ko') and changeLanguage('ko'); it asserts labels differ between English and Korean.
- T17 covered at run level in hybridAppDataRun (forged risu-set refused, no risu-* offered) and advertisedForAppData (no internal:risuai mcpURL); pureToolsRun and subRun fake tables not extended.
- Mutants listed under "not run" above.

## Amendment checklist (brief's numbered items, MC-329)
The brief's numbered amendment checklist was not retained verbatim after context compaction; the plan items answered here are the E1-E5 editorial corrections: E1 done (pairs, T14 decided-item readback in irisCardsCompat); E2 done (order, `applying` key named); E3 recorded, mutant not run; E4 done; E5 done (T25 walks nested strings). Items outside these five should be checked against the brief by the reviewer.

## Amendment request (write-denied file)
File: src/ts/process/utility/tests/conversationStore.svelte.test.ts. In the T13 guard's closed export list, insert `'writeIrisCardOutcome',` between `'writeChecklist',` and `'writeRecordField',` (the line `'totalSavedBytes', 'writeChecklist', 'writeRecordField', 'writeReminderCardOutcome',` becomes `'totalSavedBytes', 'writeChecklist', 'writeIrisCardOutcome', 'writeRecordField', 'writeReminderCardOutcome',`). writeIrisCardOutcome requests no save mark by design (the character write carries the mark; the caller requests the save).
