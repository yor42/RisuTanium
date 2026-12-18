[EDITORIAL]

# Gate 1 review, round 1: #2193 SR-1 tool-rounds setting (PLAN.md on DESIGN.md Part A)

## Summary
- Reviewer: opus-reviewer (fresh, independent of the designer). Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sr1`, HEAD bc637622b2c4d13beb36010d5ec334b238b60e5a, only change the untracked `Agents/mc/sr1.md`. Inputs: `%TEMP%\risu-sr1\PLAN.md`, `SIZING-rounds.md`, DESIGN.md:1-76, MC-13140, MC-13230 (charterrec2.md:7-30), MC-13250..13253 (sr1.md). Floor read as 4 (MC-13253), as the brief instructs.
- Verdict: the mechanism, the persisted-format contract and the test plan are sound against current source. I found no SUBSTANTIVE defect. Five EDITORIAL findings. E1 should be folded in before the implementation brief goes out: substituting 4 for 3 mechanically gives wrong L=4 expectations in two acceptance and test rows, and it leaves the new below-floor boundary (3) untested.
- Nothing was executed: no tests, mutants or `pnpm check`. Part A is not implemented on this base (`subRun.ts` and `delegateclient.ts` do not exist), so every check below is a source reading against bc637622b. No repository writes. Scratch artifact: this file only.

## Findings

### E1 EDITORIAL (fix before the brief; plan text): the floor-4 substitution makes some test rows wrong
Follow-up class: fix-in-this-PR (plan-text revision; no new Gate 1 round needed).
M3's arithmetic is right: a child gets `L − r − 2` tool rounds when the parent delegates in round r. The parent's `delegate_task` response is charged by `beginToolRound` before dispatch (`toolLoop.ts:280-295`). Replacing "3" with "4" word for word in rows written from that formula gives wrong numbers:
- AS-S3 "Child at L=3: wind-down only, then parent round 3" becomes "Child at L=4: wind-down only, then parent round 4". That is wrong for a delegation in round 1. Correct: at L=4, delegate in round 1 → child round 2, wind-down 3, parent reserved round 4.
- A-T3..A-T5 row "At L=3 a delegate in round 1 gives wind-down at 2 and parent at 3" becomes "wind-down at 2, parent at 4". Wrong: the wind-down is at 3.
- The L=3 rows had a purpose: covering the zero-child-round path (wind-down only). Keep that coverage at L=4 with a delegation in round 2: wind-down 3, parent 4. That case is L-A5's "late delegation" at the floor.
- The boundary below the new floor is 3. S-T1 should read 3 → 4 (with 0, 2, −5 → 4) and keep 4 as stored. S-T2 and S-T16 should refuse 3 as well as 2. Without a 3 case, an off-by-one mutant (the setter still accepting 3, the old floor) survives S-T2 and S-T16, because both test only 2. The reader rows with 0/2/−5 → 4 would still kill a reader mutant that keeps MIN=3. Add "MS6b setter accepts 3" → S-T2, S-T16.
- Rewrite AS-S2 "At L=3 it caps at the 4th tool response" as "At L=4 it caps at the 5th". Update Q1, L-A5 ("any delegation at L=3") and R-S5 to MC-13253. The `TOOL_ROUNDS_MIN` doc line should state the reason: 4 leaves a child one round when it is delegated in round 1.

### E2 EDITORIAL (hardening, optional): `roundLimitOf` trusts `maxRounds` blindly
Follow-up class: known-limitation or fix-in-this-PR, at the implementer's choice.
Enforcement is `state.rounds >= LIMIT` (`toolLoop.ts:290`). A `maxRounds` of NaN or Infinity makes that comparison never true, so the loop never caps (the brake is gone). In the plan the only production writer is `readToolRounds` (always a clamped safe integer), and `ToolLoopState` is already writable by anything holding it (`rounds`, `capped`). So this is not a defect today. The setting is meant to be owner-neutral, though (MC-13208; a later N9 background parent sets it too). A one-line fail-closed guard would make the brake independent of every future writer: `Number.isSafeInteger(m) && m >= 1 ? Math.min(m, <ceiling>) : TOOL_LOOP_MAX_ROUNDS`. Put the ceiling constant in `toolLoop.ts`, or validate integer ≥ 1 only. `toolRounds.ts` imports `toolLoop.ts`, so the reverse import would be a cycle. A unit row in S-T4 (NaN/Infinity on a test root → caps at 25) would pin it.

### E3 EDITORIAL: S-T10 / A-T12 source-guard scope and the latent fresh-25 path
Follow-up class: fix-in-this-PR (test spec wording).
- I-S2 says "No child-path module holds a 25 or `TOOL_LOOP_MAX_ROUNDS`". `toolLoop.ts` is on the child path (`beginToolRound`) and legitimately keeps the constant as the default. `toolAuthorize.ts` (`decideToolCall`) has no `25` today (grep: 0 hits), but scanning it for a literal 25 would break on any future unrelated 25. Name the scanned files exactly: `subRun.ts`, `delegateclient.ts`, `delegateSink.ts`, plus an identifier-only check (`TOOL_LOOP_MAX_ROUNDS`, `newToolLoop`) where `toolAuthorize.ts` is included.
- One fixed-25 fresh allowance remains on the child's request path: `requestChatDataMain` does `targ.toolLoop ??= newToolLoop(abortSignal)` (`request.ts:712`), and `beginToolRound` has the same fallback (`toolLoop.ts:285`). If the child's `deps.request` argument ever omits `toolLoop`, the child gets a fresh root with 25 rounds and no parent link. That would break MC-13230 ("no second fixed ceiling of 25 in a child path") and I-A2. Part A always passes the child state, and A-T3 at L=40 (wind-down at 39) and A-T8 would fail on such a regression. Name it as a mutant: "MS26 the child request omits `toolLoop`" → A-T3 at L=40, A-T8. The current MA4 ("child via `newToolLoop`") is a different edit.

### E4 EDITORIAL: reader consistency and copy nits (O3)
Follow-up class: known-limitation.
- With "not a safe integer → 25", a stored 99999 runs at 250 but a stored 1e20 runs at 25. That is harmless (both stay inside the range) but inconsistent. Optionally, map any finite number to clamp(trunc). The ruled behaviour (MC-13250 note: read clamped, kept as stored) holds either way.
- `settingsShellDataLeaveOutToolRounds` / `backupToolRoundsConfirm` say "you set". The kind is also present for a junk value (S-T11 "junk counts"). The wording is acceptable, but the copy reviewer should know.
- The settings-only rule `num` carries 40.5 and −3 (finite numbers). The restoring device stores them verbatim and reads 25 or 4. That is consistent with MC-350 and S-T13. State 40.5 → 25 in S-T13 so the reader/rule split is pinned.

### E5 EDITORIAL: S-T12 fixture provenance
Follow-up class: fix-in-this-PR (test spec wording).
"Page absent + file 7 → absent" and "page 40 + file 7 → 40" need a file that carries the key. The post-change real exporter strips it (`delete plain.utilityToolRounds`), so that fixture cannot come from "real exporter output" as the plan says (MC-329 wording). Name the producer: the legacy encoder over a crafted tree, as the skill-library import harness does for its file-side keys. Reserve "real exporter output" for the upstream-shaped and fork-exported files.

## Rebuttals from the previous round
None (round 1 of this plan; the settled Part A points were not reopened).

## Changed-contract checks against source (reasoning, not execution)

### 1. Security boundary (read-only child, no fresh allowance, Stop, offer rules)
- Single enforcement point: `beginToolRound` (`toolLoop.ts:284-296`), the only `rounds >= TOOL_LOOP_MAX_ROUNDS` check. CONFIRMED by grep. Constant readers outside tests: `toolLoop.ts:9,260,290`, `IrisModal.svelte:509`, `IrisSheet.svelte:157` (Iris display only). Reading L through `roundLimitOf(rootOf(state))` therefore covers parent, child ceiling, wind-down and reserved round, provided Part A's A3.1 rewrite routes child rounds there, as designed.
- Loop creators: `request.ts:282` (`requestChatData`), `request.ts:712` (`requestChatDataMain`, fallback only), `irisSession.svelte.ts:296`, `utilityConversation.svelte.ts:1524`. CONFIRMED at `UC:1524` (`newToolLoop(run.signal)`, conversation key `${mode}:${conversationId}` at :1528). One set point serves Utility and Hybrid. Hybrid opens the same `UtilityScreen` (`HomeRunCard.svelte` → `hybridEntry.openUtilityScreen`).
- Fresh allowance: the setting never gives a child its own allowance. MS13 and A-T3 at L=40 kill a child reading its own field. The remaining fresh-25 path is the `??=` fallback (E3).
- Stop, offer rules (`delegate_task` only with `pure` on and no workspace), the read-only allow-list: unchanged by this plan. Part A A3.3/A3.4 and A-T1/A-T14/MA21 stand.
- Continue: `continueUtility` (`UC:1880-1894`) calls `runSend`, which builds a new loop at :1524. A Continue is therefore a fresh loop at the L in effect then, the existing behaviour (MC-13230 "preserve the existing Continue behavior at the effective limit"). `CONTINUABLE_CAPS = ['rounds','errors']` and `canContinueCapped` (`conversationModel.ts:50,190-191`) are unchanged. CONFIRMED.

### 2. Persisted format (`utilityToolRounds`)
- Store2: config is re-encoded whole on every pass (`split.ts:2009-2027` → `configFields(db)` `split.ts:63-74`, every key outside `CONFIG_PARTITIONED_FIELDS`, unknown keys included). A config-root assignment plus `requestSaveNow()` is therefore persisted with no per-field dirty registration. P9 and P12 hold. S-T15 is the executable check.
- .bin export: `exportCopyOf` starts from `{ ...db, account: undefined }` (`backuplocal.ts:333`), so on base an unknown root key reaches the .bin. S-T11's "assertion red" claim is CONFIRMED by mechanism. The full and partial exports both go through `encodeDatabaseWithLateColdStorage` → `exportCopyOf` (`:119-120`) and both call `confirmForkOnlyLeaveOut` (`:1914`, `:2347`) before the writer. The per-kind chain (`:1381-1396`) and the summary input (`:1401`) are the two places to extend. The "sixteen per-kind prompts" comment (`:1367`) needs updating. `binLeaveOutSummary` order (`binLeaveOut.ts:120-123`) and `leaveOutSheetDef`/`leftOutKindLabels` (`dataLeaveOutSheet.ts:99-101,154`) match the plan. A new appItems entry joins the single app-data consequence line (`:122-125`), so `assertAllConsequencesShown` still holds. `leftOutKindLabels` returns from every case, so a missing case is caught by `pnpm check` (map callback would return `string | undefined`).
- .bin import: `applyImportOverlay` (`importTree.ts:288-347`) is shared by the whole prepare (`:483`), the stream prepare (`importStream.ts:189`) and the boot import (`bootImport.ts:230`, no page carry → key absent → 25). `storeImport.ts:905-934` reads the page with `getDatabase()` and passes both request objects (`:967`, `:1007`). Risk: if `importStream.ts:67`'s `Pick` is left out, it still compiles (optional field), but S-T12's stream arm would fail. The `binImportSkillLibrary` harness runs both arms through the page import and compares them (`binImportSkillLibrary.svelte.test.ts:306-394`). CONFIRMED adequate.
- Settings-only .rtb: allow-list `SETTINGS_FIELDS` (`settingsFields.ts:97-104`). `SETTINGS_FIELD_RULES` is `Record<SettingsField, FieldRule>`, so a missing rule is a build error. The exporter takes the snapshot per key from `SETTINGS_FIELDS` (`rtbSettingsExport.ts:94`). Restore writes only the fields read (`rtbSettingsRestore.ts:91-97`). The disjointness test (`settingsFields.test.ts:38-42`) passes as long as the field is not added to `EXCLUDED_BY_NAME`, which matches the plan. CONFIRMED.
- Full .rtb: carries config as a whole, so S-T14 is correctly a compatibility guard.
- MC-350: the reader never writes (MS5 → S-T1/S-T3). The overlay carries the page's value verbatim (S-T12 'x'). Only an explicit setter call replaces a stored out-of-range value (R-S5, a user action). Acceptable.

### 3. Round arithmetic with L in 4..250
- Parent alone: L rounds go, the (L+1)th tool response caps (`toolLoop.ts:290-295` semantics).
- Child delegated in round r: child rounds while root < L−2, so L−r−2 rounds. Wind-down is charged while root < L−1 (round L−1). A further child tool response → `childCapped`. Parent reserved round L, and tools after it → `capped:'rounds'`. At L=4: r=1 gives 1 child round, r=2 gives wind-down only, r=3 gives `childCapped` at once, r=4 gives `childCapped`, and the parent's next tools cap. Consistent with A3.2 and MC-13253's premise.
- Cap text: providers build it without state (`gateResult`/`endStreamForGate` `toolLoop.ts:342-354` → `capResult`/`capError` → `toolLoopLimitText` with the constant). The settle overwrite in the rounds branch (`UC:1793-1800`, next to the error-cap overwrite at :1795) stores the right number. The `utilityHardening.svelte.test.ts:104` expectation still holds at default (compatibility guard). The child cap text must not leak into the child's result: MS15 → S-T7. This interacts with Part A A3.4's "a fail becomes text", so the sub-run has to replace the child's cap failure with the marked partial result. The plan states this (M6).

## Red-before-green assessment
- The plan labels the classes honestly: "guard" rows fail on base only for missing API, and their evidence is the named mutant kills. I CONFIRMED the three "assertion red" claims by mechanism (not executed): S-T11 (base spread copies the key into the .bin, `backuplocal.ts:333`), S-T12 (base overlay neither sets the page value nor deletes the file key, `importTree.ts:288-347`), S-T13 (base settings exporter iterates only `SETTINGS_FIELDS`).
- Mutant-to-test mapping: every MS1..MS25 maps to a test that would observe the edit, with two gaps. The setter floor off-by-one (E1, MS6b) and the child request without `toolLoop` (E3, MS26) need explicit rows. MA4..MA9 at three L values (25, 4, 40): adequate once the L=4 rows are corrected (E1).

## O2 / O3 / O4 rulings requested of Gate 1
- O2 (per-run snapshot): acceptable without a maintainer question. Every run and every Continue honours the saved value as of its start, which meets "persist the selected value and honor it in execution" (MC-13230). A live change would move the child ceiling under rounds already charged and break A3.2's fixed-L step order (M4's rationale holds). MS16/S-T9 and MS17/S-T8 pin both directions. Record it in the PR body as a design choice.
- O3 (junk → 25, safe integer → clamp; explicit save replaces): acceptable under MC-13250's note and MC-350. Nits in E4.
- O4 (separate leave-out kind): acceptable. It avoids changing a locale function signature in 8 files and matches MC-13251's "listed in the existing left-out sheet". The copy reviewer judges help key 2.

## Simpler path (MC-777, advisory)
None found that removes a failure class. The complexity comes from the existing structure: a cap text built without state at 17 provider sites, and the five-way .bin/.rtb/store2/import carriage every fork-only config-root field already follows. The plan reuses both instead of rewriting. A marginally simpler alternative: give `newToolLoop` an optional `{ maxRounds }` argument instead of assigning after creation. That keeps "set only at creation" a property of the API (and gives E2's validation a home), and the Iris and general callers stay unchanged. Equivalent in risk; implementer's choice.

## Evidence (commands and reads; all read-only)
- `git -C <worktree> rev-parse HEAD` → bc637622b…; `git status --short` → `?? Agents/mc/sr1.md` only.
- Reads: `toolLoop.ts:1-76,200-359`; `UC:1505-1544,1730-1809,1860-1904`; `backuplocal.ts:96-121,332-419,1140-1415`; `binLeaveOut.ts` (whole); `dataLeaveOutSheet.ts` (whole); `importTree.ts:88-119,280-354`; `bootImport.ts:1-40,200-239`; `settingsFields.ts` (whole); `rtbSettingsRestore.ts:75-134`; `settingsFields.test.ts:30-139`; `split.ts:40-79,1995-2034`; `request.ts:690-714`.
- Greps: `TOOL_LOOP_MAX_ROUNDS|toolLoopLimit` in src (outside lang): 13 hits, listed above, COMPLETE. `utilityLibraryLimits|utilityHistoryLimits` non-test: 30 hits, COMPLETE (carriage sites). `applyImportOverlay\(|prepareImport\(` non-test: 3 callers (importTree:483, importStream:189, bootImport:230 via prepareImport), COMPLETE. `exportCopyOf|confirmForkOnlyLeaveOut\(` non-test: 1 copy site, 2 confirm sites, COMPLETE. `\b25\b` in `toolAuthorize.ts`/`toolLoop.ts`: 1 hit (`toolLoop.ts:9`). `BinLeaveOutEntry` consumers: 21 files; the non-test production ones with a per-kind switch are `dataLeaveOutSheet.ts` only (`dataSheets.svelte.ts` and `dataBackupFlow.ts` have no kind switch), PARTIAL for Svelte components outside `src/ts` (only the two test files under `src/lib` matched).
- Not executed: vitest, mutants, `pnpm check`. All test and mutant claims above are reasoning.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-sr1\G1-r1.md` (this file). No other scratch, no repository writes.
