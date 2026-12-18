[ACCEPT WITH CHANGES]

# Gate 2 factual check: #2257 documentation (doc-verifier, fresh)

## Summary
Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\b1design, base 0684680ae, only untracked docs (`git status --short`: `?? Agents/mc/b1design.md`, `?? Agents/stages/2257/`). Execution: Read and PowerShell line dumps, regex greps, `update-decision-index.ps1 -Check` (exit 0). No repository writes.
Result: 56 claims checked, 54 CONFIRMED, 2 minor text defects (editorial, non-blocking). No design choice was re-reviewed. No blocker.

## Required corrections (exact text)
1. PLAN.md "Expected files", B1a: "Sum: 541-762 before locales". The listed ranges sum to 541-761 (new files 450-620, changed files 91-141). Change "762" to "761". The same figure appears in the PLAN Revision log E13 row ("sum 541-762") and SIZING section 5 ("541-762"). The stated 530-760 is unaffected.
2. SIZING.md section 3 item 1 cites "CS:461-490" for whole-conversation deletes. `deleteConversation`, `deleteAllConversations` and `deleteOldest` span CS:461-495. Optional: change to "CS:461-495".

## Optional notes
- PLAN uses short names: `memoryEligibility.ts` is `process/utility/conversations/memoryEligibility.ts`, `codec/bodies.ts` is `storage/store2/codec/bodies.ts`, `google.ts:66,120` is `process/request/google.ts`. All resolve; the first two are ambiguous without the directory. The plan's abbreviations list names UC, CS and CM only.
- `bootstrap.ts:107-114` starts at the `if (!loaded) {` line; the registration try/catch is 110-114. Accurate as a range.
- MC-12897 item 2 says workspace chats get project-local recall with user control. The plan reads that as "no memory in a workspace until M1-W". That is a design choice already accepted at Gate 1, so I did not re-review it.

## CLAIMS CHECKED (56; 54 CONFIRMED, 2 minor wording defects above, 0 WRONG on substance, 0 UNVERIFIABLE)

### 1. Citations (sampled 38 groups, load-bearing weighted)
- `memoryEligibility.ts` CONFIRMED. `:28-31` workspace/mode/readOnly predicate (`workspaceId === null`); `:57-69` `retrievalSources`; no change from base.
- `assistantDeleteSteps.ts:1-47` CONFIRMED. Leaf registry; throws on a repeated key or order; `assistantDeleteStepsInOrder` is a copy; no imports besides a type.
- `assistantLifecycle.ts` CONFIRMED. `:5` imports UC; `:16-31` reserves band 100 grants, 200 memory; `:99-161` marks deleting at `:120`, `stopAssistantRun` at `:123`.
- `bootstrap.ts` CONFIRMED. `:15` import; `:110-114` `registerFolderGrantsDeleteStep()` in try/catch inside `loadData`, before any await.
- `folderGrants.ts:5-6, 380-388, 384, 400-407` CONFIRMED. Idempotent early return; order 100; imports only the leaf and `assistantModel`.
- `assistantStore.ts` CONFIRMED. `:112-138` duplicate copies `v`, `presetId`, `name`, `memory`; `:160-174` `removeAssistantRecord` drops every entry carrying the id, repeats included; `:22-33` pattern holds.
- `assistantModel.ts` CONFIRMED. `:11` memory reserved; `:28` field; `:74` `memory: record.memory === true`; `:115` `assistantAcceptsWork`; `:6-7` ids never reissued.
- UC citations CONFIRMED. `:834-846` `estimatePrompt` is module-private and dynamically imports `../../tokenizer` (`tokenizeNum`); `:1118` assistantId null unless hybrid; `:1147` `getUtilityWorkspace()`; `:1591` `hookVaries`; `:1646` `lastPrompt` stored only when `hookVaries === false`; `:1771` `requestChatDataMain`; `:1812-1818` catch; `:2182-2184` unbound/unreadable give `assistantId = null`; `:402-414` `setUtilityAssistant` locks with workspace.
- `utilityPrompt.ts:18-39` and `:28-31` CONFIRMED. Checklist block is a blank-skipped system message after the summary and before the turns; the parameter list ends at `checklist`, so `memory = ''` after it fits.
- `settingsFields.ts` CONFIRMED. `:5-10` allowlist doc; `:183-187` exclusion doc; `:218` `utilityAssistants` entry; `:234-236` `EXCLUDED_FIELDS` includes `EXCLUDED_BY_NAME`.
- `backuplocal.ts` CONFIRMED. `:410` `delete plain.utilityAssistants`; `:913` and `:1367` say "sixteen"; `:1287` `confirmOmitAssistants`; `:1396` its call, after the slash-commands call.
- `binLeaveOut.ts:18-24, 134-137` and `dataLeaveOutSheet.ts:116-118, 140-160` CONFIRMED. A `utilityAssistants` case is in both; `leftOutKindLabels` is a switch (`:140-142`).
- `importTree.ts` CONFIRMED. `:98-114` request fields; `:289` and `:465` Pick lists; `:331-339` delete-then-restore for assistants; `:483` call into `applyImportOverlay`; SIZING's `:301-306` whole-list replace of conversations holds.
- `importStream.ts:67, 189` CONFIRMED (Pick; `applyImportOverlay(resolved, request)`).
- `storeImport.ts:825-832, 917-918, 967, 1007` CONFIRMED (`pageAssistants`; its call; both request objects).
- `hybridSend.svelte.test.ts` CONFIRMED. `:32-36` mocks `getModelContextLimit` and `../../../tokenizer` (`tokenizeNum`); `:237-247` T3 key regex `/char|chat|lore|persona|memory|trigger/i`; `:167-184` the T1 block.
- `dbChangeEffects.svelte.ts:323-342` CONFIRMED. Effect 6a deep-reads every top-level key except six named keys.
- `store2/codec/bodies.ts:13-16` CONFIRMED (`CONFIG_PARTITIONED_FIELDS` list; every other field is in the config root).
- `advertisedFor.ts:34-45` CONFIRMED. With no workspace only pure and checklist tools are advertised; folder, scripts and servers only appear on the workspace branch.
- `conversationModel.ts` CONFIRMED. `:104-119` `readAssistantBinding`; `:214-226` `readFileContextMark` with the 'absent'/'unknown' shape the new `readMarkerEra` mirrors.
- `conversationStore.ts` CONFIRMED. `:65` tombstone check; `:85-93` `readableConversations`; `:444-447` `continueCapped` builds the new user turn (re-id); `:432-495` mutations.
- ChroMemory CONFIRMED. `chatIndex.ts:154-165, 173-187` (`rank` appends unscored units; `scored` count; `rankWithContext`); `:101-123` reconcile rebuilds; `lexical.ts:139-154` fallback to the lowest-df indexed term; `records.ts:1` type-only import, `:43-50` `MessageRecord`, `:53` `rawHash`; `pack.ts:4` fixed `HEADER`; `dense.ts:4` type-only import.
- Mid-chat system handling CONFIRMED to the extent the plan claims (grep only, premise 24): `claudeMidSystem.ts:74-93`, `request.ts:558-573`, `process/request/google.ts:66,120` all handle `system` role messages.
- `plugins.svelte.ts:424` `allowedDbKeys` CONFIRMED.
- `settingsExcludesAssistants.test.ts` CONFIRMED. `:31-41` (a), (b); `:43` (c); `:59, 112-115` (d); four parts as T-A9 claims.
- `en.ts` (path `src/lang/en.ts`) CONFIRMED. `:415` `settingsShellDataLeaveOutAssistants`, `:434` `settingsShellDataKindAssistants`, `:4899` `backupAssistantsConfirm`. No `AssistantMemory` or `assistantDeleteMemory` key exists yet (grep zero).
- `bootstrap.folderGrants.test.ts` CONFIRMED. `:177-205` the mock sets `world.steps` at grants registration (so the plan's point that T-A5 must read the registry after `bootOnce()` is correct); `:396-400` B1 (f) expects `['grants:100']`.
- Precedent test files all exist (10 in SIZING section 4, plus `advertisedFor.test.ts`, `utilityPrompt.test.ts`, `localeParity.test.ts`).
- SPEC-RECONCILIATION `:252-257` QA-6a/b/c and QA-7; `CAMPAIGN-MAP.md:119` B1.0 row, both CONFIRMED.

### 2. Grep counts (re-run, production code = src excluding tests)
- `memoryEligibility` has no production importer: CONFIRMED. Matches are only the module itself and two tests (`conversationStore.svelte.test.ts:22`, `memoryEligibility.test.ts:17`).
- No `fileCtx` writer: CONFIRMED. Production hits are `FILE_CONTEXT_KEY` and `FILE_CONTEXT_MARKS` plus `readFileContextMark` in `conversationModel.ts:215-225`; every other hit is a test.
- `markerEra` and `utilityMemory` do not exist anywhere in src: CONFIRMED (zero matches; new names are free).
- No per-message edit or delete in Hybrid: CONFIRMED for the searched names (`editTurn|deleteTurn|editMessage|deleteMessage` give zero); the store has only the whole-conversation and `continueCapped` mutations (CS:432-495). The search was by name, so this is name-bounded.
- No assistant management UI caller: CONFIRMED. `createAssistant`, `renameAssistant`, `setAssistantPreset`, `duplicateAssistant`, `setDefaultAssistant` and `deleteAssistant` appear only as definitions or comments in non-test code (no `.svelte` caller); `setAssistantMemory` does not exist (premise 3 and the plan's "add" both hold).

### 3. MC citations
- Every MC ID cited in PLAN, SIZING, STAGE_HANDOFF exists as a literal heading in `Agents/Maintainer-Context.md` or `Agents/mc/*.md`: CONFIRMED (MC-058, 175, 223, 239, 329, 350, 774, 2748, 3044, 5574, 5576, 7895, 12550 to 12558, 12701, 12780, 12842, 12895, 12897, 12898, 12899, 13230 to 13235, and 13260 to 13269 in `b1design.md`).
- Content spot checks CONFIRMED: MC-12553 (B1 memory has its own top-level field; A1 reserves `memory?` and band 200, grants take 100); MC-12555 (a failing step stops the delete); MC-12897 item 1 (personal memory allowed in tool-capable requests) and item 2 (workspace chats, user control); MC-13232 (unbound chats neither read nor feed any assistant); MC-13234 (Board after B1 core, authorship, audience-scoped retrieval, invalidation); MC-13230 item 4 (recall count 8 adjustable default, citing MC-12895 item 2); MC-12895 item 2 (cap 8).
- `Agents/mc/b1design.md` MC-13260 to MC-13269 match PLAN section 8 row for row (whole profile; any chat lacking the era key; dismiss cancels and stores nothing; backups pair; dormant; refuse past cap and inert newer data; duplicate flag only; unreadable notes removed on delete with a no-count line; recall failure sends without memory; suppressions dropped silently). The header's "seven questions" count (OPQ-1 to OPQ-6 with OPQ-4/5 as one, plus grill items 7 and 8) is consistent with 7 + 3 = 10 entries.
- `pwsh -NoProfile -File .claude/scripts/update-decision-index.ps1 -Check`: exit 0. Output lists pending entries from other sessions (e.g. MC-13144 to 13149, 13160, 13161); no duplicate-ID failure.

### 4. Internal consistency
- Line estimates: B1a new files 450-620, changed 91-141, total 541-761 (document says 762, see correction 1); stated 530-760 is a rounded range that contains it. B1b 296-485, stated 300-490: CONFIRMED.
- Stage dependencies: B1a depends on A1 and #2255 and MC-12553, 13260, 13262, 13263, 13265, 13266; B1b on B1a and MC-13261. SIZING section 5 table, PLAN section 1 table and STAGE_HANDOFF "Architectural decisions" agree (B1a before B1b, both Tier 2, `opus-reviewer` at Gate 2, no B1b2, no M1-W, no D2-1 or MC-12898(k) dependency): CONFIRMED.
- Mutant to test mapping: every T-ID cited by MA1 to MA32 and MB1 to MB28 (T-A1 to T-A12, T-B1 to T-B13, "T-A4 retry", "T-B7 window (i) to (iii)") exists in the Required tests table; mutant IDs run MA1-MA32 and MB1-MB28 (MB15a/b split) with no gap. Section 8 test and mutant references (T-A3, MA16-18, T-A8 to T-A11, MA9-13, 19, 23, T-A2, MA20-24, T-B13, MB27, T-A4 with MA27 and MA32) all resolve: CONFIRMED.
- Premises 1 to 26 each carry a source or label; premise 20 range (MC-13260 to MC-13269) matches the file: CONFIRMED.
- Gate 1 quotation: PLAN states round 1 `[REJECT]` with S1-S5 and E1-E17, round 2 `[EDITORIAL]` with S1-S5 resolved and R2-E1 to R2-E7, E16 rebuttal ACCEPTED. `GATE1-r1.md` line 1 `[REJECT]` lists S1-S5 and E1-E17 (22 distinct IDs); `GATE1-r2.md` line 1 `[EDITORIAL]`, lists R2-E1 to R2-E7, "S1 to S5 are all RESOLVED", "The E16 rebuttal is ACCEPTED": CONFIRMED. Revision log rows cover S1-S5, E1-E17 and R2-E1 to R2-E7.
- STAGE_HANDOFF matches PLAN on stages, MC range, completed documents (five files present in `Agents/stages/2257`), gate outcomes, and the unresolved items (design-default caps, unmeasured Note 9 cost F7): CONFIRMED. It says "Gate 2: see the PR body", which is correct while this check is pending.
- Line endings: the five stage/MC files contain no carriage returns (zero `\r` matches); `git status` shows no tracked-file modification, so no line-ending churn.

## OMISSIONS
None safety-relevant. Not checked: runtime behavior (docs-only, no tests run; the plan marks every reproducer DESIGNED, NOT DEMONSTRATED, which is accurate); the investigator packet (not committed); external provider behavior behind premise 24 (grep only, as the plan states).
