# #1271 stage handoff: S1 dormant Hybrid engine seam

## Completed

- PR on branch `claude/1271-s1` (Refs #1271), base origin/main ca0f9cd8d (S0 #1361 and #1265 S1-S4 merged). Plan: `Agents/stages/1271/PLAN.md` S1 section, T1-T7, T9-T19, M8-M29, M50.
- `utilityConversation.svelte.ts`: open-state `mode` (`UtilityMode = 'utility' | 'hybrid'`, initial 'utility'); `getUtilityMode`, `setUtilityMode`, `enterUtilityMode` with `RUNNABLE_MODES` as the single door; open adopts only a runnable record mode; New and deletes keep the mode. The mode is read once in `prepareSend` and carried in `GoSend` for the record, the key `<mode>:<id>`, `advertisedFor`, persona, suppression and usage. `suppressesInterceptors(mode, workspaceId)` registers every Hybrid run and every workspace run right after the tool loop is built (before instructions, auto compaction and the main request) and in Compact now. Main request and `runCompaction` pass `usagePurpose: mode`.
- `taskPreset.ts`: `persona?: string` (literal for good), `personaOf`, `hasPersona`; `validateTaskPreset` unchanged.
- `utilityPrompt.ts`: `assembleUtilityPrompt(..., persona = '')`, system parts [persona, instructions, workspace], each kept iff not blank, verbatim.
- `conversationStore.ts`: `newConversationRecord` takes `mode` (optional, default 'utility'; both production callers pass the captured mode).
- `usageTypes.ts`: `UsagePurpose` adds 'hybrid'.
- Dormant: `RUNNABLE_MODES` stays ['utility'] (conversationModel.ts untouched); no entry point, UI, en.ts key or locale.
- Tests: new `hybridSend.svelte.test.ts` (T1, T3-T7, T9-T11, T18, T19), new `hybridSendChannel.test.ts` (T7 end-to-end, streamed GoogleCloud through the real transport), `utilityPrompt.test.ts` (T2), `taskPreset.svelte.test.ts`, `usageCallSites.test.ts` (T19), `taskPresetsHidden` (T12), `codecTaskPresets` (T13), `conversationRtb` (T14), `exportTaskPresets`, `storeImport`, `storeImportStream` (T15); mode resets in `conversationPipeline` and `compaction`. T16 cited: `drive/tests/rtb/settingsFields.test.ts` and `rtbSettingsRoundTrip.test.ts` already exclude `taskPresets`. T17: Iris suites green, unchanged.

## Decisions

- No maintainer decision was needed; no MC entries for S1 (block MC-7970..7979 unused).
- Orchestrator ruling: `newConversationRecord`'s `mode` is optional with default 'utility' because test files outside S1's file list call it without one; the default is always a runnable kind, so an omission can never write a kind this build opens read-only (accepted by Gate 2).

## Gate record

- Gate 1 (Sonnet adversarial-reviewer, brief against PLAN.md): [REJECT] on two test-design gaps (mode leaking across tests because New keeps it; CG legs must not read the new field). Both carried into the brief as items 14b/14c with F3/F4; no design change.
- Gate 2 (opus-reviewer, contracts (a) record mode writer and runnable-only state, (b) Hybrid registration, (c) ledger code 'hybrid'): [EDITORIAL], all three contracts hold; RR legs re-run red by assertion on ca0f9cd8d (18 RR, 10 new-API legs excluded); 6 of 7 reviewer mutants killed. E2 (a CG leg under an RR heading) and E4 (I1 golden lacked blank instructions; mutant G7 survived) fixed in tests; E1 (working-copy line endings of three test files) has no repository effect; E3 below.

## For S2

- E3 (Gate 2): `enterUtilityMode` while a send is `preparing` runs New (nothing asked for a first send), then `setUtilityMode` refuses because `preparing` is still true, so it resolves false after clearing the conversation. S2's `openHybridEntry` should refuse while `preparing` before calling it, or treat false as "screen state may have changed".
- F3 (Gate 1): the `as UtilityMode` casts are sound only while `RUNNABLE_MODES` is a subset of `UtilityMode`; keep them in step at the flip.
- S2 flips `RUNNABLE_MODES` to ['utility', 'hybrid'] (MC-7206); run U3 on this S1 merge before re-pointing the 'hybrid' unknown-mode pins and record the result in the S2 handoff.
- The S1 seam tests set `utilityConversation.mode = 'hybrid'` directly; after the flip they can use `setUtilityMode('hybrid')`.

## Unresolved

- None. Device rows: none (S2 owns D1-D9).
