RECOMMENDATION: adopt mechanism (A), restated as a single-row rule (a card may toggle id X only when exactly one module row matches X and that row carries no `mcp`), and move mechanism (B) out of the guard and into the test oracle, as a bounded exhaustive with/without-X comparison against the real selection. No maintainer question is required.

# Advisor report irise6-adv-1: #2645 Iris v2 E6, global-module toggle versus "MCP never model-writable"

Role: senior-advisor, direction only. Trigger: three consecutive substantive Gate 1 `[REJECT]` (g1-r1.md, g1-r2.md, g1-r3.md, line 1 of each read). The trigger applies.
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/irise6` at `df95629ab450c8d4a7b5880567ec79610dfd8144`, only `Agents/mc/irise6.md` untracked (`git log -1`, `git status --short`). Read only; no fetch, no repository write, no LSP.
Inputs read: PLAN-E6-r3.md (lines 1-135, 150-427), g1-r3.md (whole), g1-r1.md and g1-r2.md (verdict line and the MCP finding lines by Grep), `shadow.mts`, `Agents/mc/irise6.md`, MC-13891 Q4 (Maintainer-Context.md:56310), MC-14713 (Maintainer-Context.md:59313), gates.md lines 100 and 224.

## Summary

- The three rejects are one defect seen three times: the plan asks "which MCP rows can this id reach?" and answers with a hand-written model of the runtime's filter-plus-dedup selection. Each revision widened the model by one step and each review found the next step.
- Mechanism (A) stops modelling. It admits only the toggles whose effect on every possible selection is exactly one row, the row the card names. "MCP never" then becomes a property of that one row. A proof is given below, and a bounded exhaustive check I ran found 0 counterexamples for (A), against 1,790 for the r3 rule and 5,250 for the r2 rule in the same space.
- Mechanism (B) is unsound as a guard (it reads one chat's context) but is exactly the right oracle. The r3 oracle shared the predicate's blind spot; the replacement must quantify over row tables and reference sets.
- Mechanism (C) is (A) with "simple" left undefined. (A) is the definition.
- No blocker. One editorial-size item elsewhere in r3 deserves a decision before round 4: the wording of the refusal (it must not make MCP state readable).
- This is a predicate change inside a plan, not an MC-697 rewrite. No maintainer approval is needed for it and the reject streak is not reset; round 4 counts.

## ROOT CAUSE

1. The invariant was stated negatively and narrowly: "no MCP row is reached by the id". Enforcing a negative over the runtime's selection requires a complete model of how that selection can change, and the selection has three interacting parts: match by id, match by namespace (`moduleRefs.ts:50-52`), and first-holder-per-id dedup after the filter (`moduleRefList.ts:50-68`). r2 modelled the first, r3 the first two, and reviewer correction 1 would model all three.
2. The oracle was derived from the same model as the predicate. S-T8c compares the helper with `moduleListOf([id])`, a reference set holding X alone. Displacement needs a second reference in the set, so the oracle could not see it. A test written from the predicate's own picture of the runtime confirms the picture, not the runtime.
3. The plan's rejection of (B) was correct as far as it went, and that hid (B)'s real use. `getModuleMcpEntries` goes through `getModules(subject)` and `moduleRefIdsOf`, which add the current chat, character, persona and persona set (`moduleRefList.ts:24-47`), and it skips stubs and workspace URLs (`modules.ts:1193`). A before/after diff in one context is therefore not a guard. The same comparison, run over all contexts in a test, is the oracle the plan lacked.

## MISSED INSIGHT

State the invariant positively: **an applied toggle changes, in every reference context, exactly one row of the selection, and it is the row the card names.**

- Under that invariant, "MCP never" is a check on one row. The Low Level Access line (MC-15543) is exact in its literal wording ("for this module"). The card is honest: it does not switch on a module it does not name.
- The r3 rule and correction 1 both leave a second, non-MCP defect in place: enabling X also turns on every non-MCP namespace holder of X for all chats, and those rows appear on the card only if they have Low Level Access on. The person taps "Turn on for all chats: A" and B comes on too. In the bounded check, correction 1 has 0 MCP violations but 3,930 cases where a row other than the named one changes. That is a propose-then-apply problem (MC-13892) independent of MCP, and (A) removes it for free.
- Proof that (A) closes the class, for any table size and any context. Let `own` be the only object row for which the runtime's `matchesModuleRef(row, {X})` is true. For any reference list S: the filtered list for S plus X equals the filtered list for S plus `own` (already present or added at its table position), because no other row matches X. No other row has id X (it would match X by id), so `own` neither shadows nor is shadowed in the dedup step, and the dedup of every other row is unchanged. So the two selections differ by `own` at most. The MCP rows therefore differ only if `own` carries `mcp`, which the rule refuses. The argument does not read `enabledModules`, so a card with several ids composes: each step meets the same precondition on the same rows.
- The guard depends only on the module rows, not on the chat, the open character or the enabled list. That is the chat-independence the plan asked for when it rejected (B).

## RECOMMENDED STRATEGY

### 1. Mechanism

- Keep the r3 helper's shape and its three call sites (propose, read, the synchronous apply block before `decide`). Change two things:
  - The helper returns every object row the real `matchesModuleRef` accepts for the id alone. Drop the string-id filter (this is R3-F1's second gap; with the filter kept, the bounded check finds 4,660 violations, shortest table 2 rows).
  - The rule becomes: allowed only when that result is exactly one row and the row's `mcp` is falsy (a resident object or a stub's `true` both refuse; `codec/modules.ts:56-57`). Zero rows (unknown id) and two or more rows refuse.
- The listable check stays for addressing. The rule above already implies id uniqueness over all object rows, so it does not rest on `listableModules` skipping non-string ids (`appDataAdmit.ts:210-238`).
- Low Level Access line: computed on that one row. The "referenced set" extension from r2 is superseded, because a toggle with any other matching row is now refused. Record it in the disposition as superseded, not dropped, so round 4 does not read it as a regression. Open item "Confirm 1" goes away; A13 and S-T9 shrink.
- Closure argument: keep it, restated for the single-row rule, and add the preset path (g1-r3 E-1, see section 4).
- Enforcement and oracle roles of (B): after an allowed toggle is applied through the real apply path, the real `getModuleMcpEntries()` is deep-equal before and after (row S-T8e below). (B) is a test, never a runtime check.

### 2. Limitations: no maintainer question needed

Each carries the product-restriction fields of gates.md:224 in one or two sentences in the plan's Risks section.

| limitation | authority (kind) | why no question |
|---|---|---|
| A module carrying `mcp` cannot be toggled by a card, either direction | maintainer ruling MC-13891 Q4 and MC-14713 (1), applied by the orchestrator at r1 F2 | The ruling text names MCP/stdio as never writable by any model. Refusing is the strict, reversible direction: a later ruling can relax it without data consequences. |
| An id that any other row uses as its namespace cannot be toggled by a card, even when no row is MCP | design choice enforcing the ruling above and MC-13892 (the tap approves what the card shows) | The affected workflow is organically empty: module ids are fresh v4 values at every creation and import site (`modules.ts:654`, `:829`, `:849-867`; `moduleListOps.ts:21-27`), and the namespace is a hand-typed label for Module Integration (`en.ts:1603`). The person can still toggle in Settings. Least restrictive alternative: correction 1, rejected in section DO NOT. |
| A workspace-URL MCP module and a same-id row hidden by dedup are refused although the runtime would attach nothing today | design choice, already accepted in PLAN-E6-r3 Risks | Unchanged from r3. |
| A reference in `enabledModules` that is a namespace or a stale id cannot be turned off by a card | follows from the listable rule in r3 | `enabledModules` may hold namespace refs (`modulePresets.ts:3-4`, written at `:379`). A card addresses a module row by id only. State it; nothing to build. |
| The refusal itself tells the model "this module is not toggleable by a suggestion" | inherent in enforcing the ruling | See section 4, item 1, for the wording condition that keeps it to that one bit. |
| Non-object rows in `db.modules`; a stub entry that disagrees with its body | MC-011 (no recovery design for already-corrupted fork-local state) | The guard must not throw on them (skip non-objects). The runtime itself throws on a null row, so no toggle changes what attaches there. No test beyond "does not throw". |
| Crafted non-string ids | none needed | Not a limitation any more: dropping the filter closes it. |

### 3. Limitations and choices that would need a maintainer question (none recommended now)

- Accepting R3-F1 as a known limitation. Not recommended: (A) closes it at lower cost than recording it.
- Removing global-module toggles from E6-1. This contradicts MC-13891 Q4 and MC-14713 (1), which list them as writable. Use it only as the fallback in NEXT INVESTIGATION branch 4. Paste-ready AskUserQuestion text for that case:
  - Question: "Iris suggestion cards that turn a module on or off for all chats have failed plan review four times on one rule (a card must never change which MCP servers attach). What should E6 do with them?"
  - Option 1: "Keep them with the strict rule: only a module that no other module points to by namespace, and that has no MCP server."
  - Option 2: "Not in this ticket, build later." (scope cut bounding #2645 only; follow-up issue filed; MC entry with `Kind: scope cut`)
  - Option 3: "Never / not wanted." (product ruling; amends the writable list of MC-13891 Q4)
  - Option 4: "Allow MCP modules too, and show a line naming the module as an MCP module." (product ruling; amends the "never" list of MC-13891 Q4)
- Optional, not blocking: the orchestrator may want the r1 F2 reading on record as a maintainer answer, since g1-r1 listed it under Maintainer questions and the orchestrator answered it. If so, options 1 and 4 above are the two answers. Either answer keeps the single-row helper (with option 4 only the `mcp` half of the rule becomes a fact line), so the designer need not wait.

### 4. Other points in r3 to reconsider

1. **Refusal wording is a read channel (decide before round 4).** MC-13891 Q4 says MCP/stdio is never readable by any model. App-data reads do not expose module `mcp` today (Grep `mcp` in `appDataText.ts`, `appDataAdmit.ts`, `appDataModules.ts`, `appDataClient.ts`: 2 lines, both imports). r3 does not say what the propose-time refusal and the `unusable` reason tell the model. Direction: one generic reason for every non-toggleable module, with no MCP word, no server name and no URL; the same reason for the MCP cause and the shared-reference cause. Add an assertion to S-T8a/S-T8b that the two refusal texts are identical and contain neither "MCP" nor the fixture URL.
2. **g1-r3 E-1 (preset path to `moduleIntergration`): adopt.** Also settle what "`IRIS_PRESET_FIELDS` is the read set minus `id`" means (PLAN-E6-r3 line 157). If the list is computed from the read set, a later widening of the preset read would silently widen the write list, which is the opposite of the "separate written-key allow-list" of MC-13891 Q4. It should be a literal constant; a test may assert it equals the read set minus `id` today, and R-T1 asserts it refuses `presetModuleIntegration` / `moduleIntergration`.
3. **g1-r3 E-2 (S-T8c class): moot.** S-T8c is replaced (section 5).
4. **Duplicate entries in `enabledModules` (g1-r3 non-blocking): adopt as a refusal.** With outcome-first commit, a disable of an id that occurs twice decides `applied` while the id stays on (`moduleListOps.ts:94-104` removes the first occurrence). Refuse a disable unless the id occurs exactly once, next to the existing non-array refusal. It is one condition and it removes the only known read-back mismatch.
5. **Invariants and acceptance text.** Replace "the referenced-set refusal" (PLAN-E6-r3 lines 192, 360) with the single-row rule; reword A12 ("a card toggles only an id that exactly one row matches, and never a row carrying MCP") and A13 (the line names the toggled module).
6. **No action, noted so round 4 does not reopen it.** E6-2 module cards on a module that carries MCP write only the four listed fields, none of which the selection, the dedup or `getModuleMcpEntries` reads. The module name does appear in the stdio consent prompt, but consent is keyed by module id and spec hash (`stdioApproval.ts:244-272`), and the rename is a tapped card with a Studio History step. Under the honest-agent posture this needs no rule.
7. **Out of class, no action.** A boot module preset replaces `enabledModules` at launch (`modulePresetLaunch.ts:52-88`), so an applied toggle can be replaced on the next launch exactly as a hand toggle is. `risuaccess/modules.ts:489-497` toggles the enabled list with no MCP check; MC-14714 keeps those tools away from assistants, so it is outside #2645.

### 5. Test rows

All new-helper rows are class R, mutant-only (the helper is absent on base).

| id | row | note |
|---|---|---|
| S-T8a | own-id MCP module, resident object and stub flag: enable and disable refused at propose (nothing stored), at read (row gained `mcp` after propose), in the apply block (frozen proposal) | unchanged from r3, plus the refusal-text assertion |
| S-T8b | any other row holding X as namespace refuses X at the three sites: MCP resident, MCP stub, **non-MCP** (expectation flipped from r3), and a non-string-id holder. An empty namespace on another row does not refuse. A row whose own namespace equals its own id does not refuse | regression reproducer for R2-F1 and for R3-F1's second gap |
| S-T8d | dedup shadow, the g1-r3 fixture: A `{id X}`, M1 `{id Z, namespace X}`, M2 `{id Z, namespace Y, mcp}`, Y referenced. Enable and disable of X refused at the three sites | regression reproducer for R3-F1; it must be shown red under the r3 rule (mutant 1 below) |
| S-T8c (replaced) | bounded exhaustive oracle with the real `moduleListOf` over a `DBState.db.modules` fixture. For every table up to 3 rows over a small alphabet, every listable id T and every reference set S drawn from the other reference strings: if the rule allows T, then `moduleListOf(S + T)` and `moduleListOf(S)` are the same rows in the same order once T's own row is removed, and T's own row has falsy `mcp`. Also assert the run is not vacuous (some toggles allowed, some refused) | alphabet must contain: a non-string id, a duplicate id, a namespace equal to a candidate id, a second namespace value, the empty namespace, `mcp` as object and as stub flag |
| S-T8e | apply path: with MCP modules attached through other references, an allowed enable and an allowed disable through `applyOwnedCard` leave the real `getModuleMcpEntries()` deep-equal | ties the row property to the function MCP attach reads (`mcp.ts:299-319`) |
| S-T9 | LLA line for the toggled row only: resident with the flag, stub carrying it, not for `false`, not on disable | the namespace-holder row is removed (that toggle is refused; covered by S-T8b) |
| S-T6 (extended) | disable refused when the id occurs twice in `enabledModules`; nothing decided | item 4 above |
| R-T1 (extended), S-C2 | preset parse and a frozen proposal refuse `presetModuleIntegration`; the closure rows name every reference input | item 2 above |

Sizing of the oracle (measured, plain Node on this PC, selection re-stated without `DBState`; CI and the rune proxy will be slower): 65,640 tables (40 row shapes, up to 3 rows, 8 reference sets each) in 0.9 s; 219,660 tables (60 shapes) in 2.0 s. The shortest counterexamples for the historical defects are 1 row (r1 F2), 2 rows (R2-F1 and the non-string id) and 3 rows with one extra reference (R3-F1), so a 3-row bound contains every known instance.

### 6. Mutants

| mutant | must fail |
|---|---|
| 1. refuse only when a matching row carries `mcp` (the r3 rule) | S-T8b (non-MCP holder), S-T8d, S-T8c. Measured: 300 oracle violations, shortest table 3 rows with S = {Y} |
| 2. keep the string-id filter in the helper | S-T8b (non-string id), S-T8c. Measured: 4,660, shortest 2 rows |
| 3. check the id row only (the r2 rule) | S-T8b, S-T8c. Measured: 15,360, shortest 2 rows |
| 4. drop the own-row `mcp` check | S-T8a, S-T8c. Measured: 79,220, shortest 1 row |
| 5. test `mcp` only as an object with a URL (stub flag missed) | S-T8a (stub), S-T8c. Measured: 39,610, shortest 1 row |
| 6. drop the check at parse; 7. drop it in the apply block; 8. apply block reads the id row instead of calling the helper | S-T8a/b/d at that site |
| 9. oracle weakened to the reference set holding T alone | must make mutant 1 survive S-T8c; this is the evidence that the oracle, not the fixtures, closes the class. Record it once in the Gate 2 evidence |
| 10. LLA line never shown, or read from another flag | S-T9 |
| 11. cause-specific refusal text | the refusal-text assertion |
| 12. disable allowed with a duplicated id | S-T6 |
| 13. add `presetModuleIntegration` to the preset write list | R-T1 |

The r3 mutants "`moduleRowsReachedBy` deduplicates by id", "match an empty namespace" and "LLA line over the id row only" are withdrawn: the first two are killed by the oracle through mutants 1-3 or cannot be expressed without editing `moduleRefs.ts`, and the third is now the specification.

## NEXT INVESTIGATION

1. Oracle runtime through the real `moduleListOf` and the `DBState` fixture. If the 3-row run over the full alphabet stays under about 5 s locally: keep it. Otherwise: shrink the alphabet (not the 3-row bound) and assert the four named witnesses as explicit cases.
2. Where the refusal reasons are worded. If the propose refusal or the `unusable` reason differs by cause, or names MCP: unify (section 4, item 1). If already one generic reason: add only the assertion.
3. `IRIS_PRESET_FIELDS`. If computed from the read set: make it a literal and add the equality test. If already a literal: add only the `presetModuleIntegration` refusal and mutant 13.
4. Round 4 result.
   - `[APPROVE]` or `[EDITORIAL]`: proceed.
   - `[REJECT]` with a counterexample to the single-row rule (a toggle the rule allows that changes any row other than its own): stop revising. That would contradict the proof above, so first run the counterexample through the oracle; if it reproduces, ask the fallback question in section 3 before any fifth revision.
   - `[REJECT]` on something else: ordinary revision; the advisor trigger has already been spent on this mechanism.
5. If a reviewer classes the non-MCP namespace refusal as "a restriction with no authority" (gates.md:224): ask the optional question in section 3 instead of arguing it for a round.

## DO NOT

- Do not use (B), a before/after diff of `getModuleMcpEntries`, as the guard. It sees the open chat's references only, so a module already attached to the open chat hides a toggle that attaches it everywhere else; it skips stubs, which attach once loaded; and with outcome-first commit it would need a revert path inside a critical commit order.
- Do not adopt reviewer correction 1 (reached rows plus same-id rows) as the mechanism. It is sound for MCP (0 violations in the bounded check), but it keeps the dedup model in the closure argument, it leaves cards that switch on modules they do not name, and it makes the Low Level Access line model displacement as well.
- Do not keep `moduleListOf([id])` as the oracle, and do not write the new oracle from the rule's own reasoning (for example, by listing only fixtures the rule was designed for).
- Do not edit `moduleRefs.ts`, `moduleRefList.ts` or `modules.ts` to make the oracle easier. They are the run path for every chat, and the plan lists them as untouched.
- Do not make the refusal explain itself with MCP details. That converts a write ban into a read.
- Do not cut the feature or ask the scope question now. The ruling lists global modules as writable and (A) delivers them for every organically occurring module.
- Do not add tests or handling for null rows or entry/body disagreement beyond "does not throw" (MC-011, and the honest-agent posture).
- Do not treat this as an MC-697 rewrite. Nothing is implemented; the change is one predicate, one helper filter and the test table.

## UNCERTAINTY

- The bounded check is a diagnostic experiment, not a test of E6 code. It imports the real `matchesModuleRef` from the worktree and re-states `moduleListOf`'s filter and dedup (the real file imports Svelte stores). It is bounded at 3 rows (wide alphabet) and 4 rows (reduced alphabet). The unbounded claim rests on the proof in MISSED INSIGHT, which is reasoning, not execution.
- "MCP attach reads modules only through `getModuleMcpEntries`": I checked two queries. `getModuleMcpEntries|getModuleMcps|activityUrlsOf` over `src` excluding tests: 11 lines, all in `modules.ts` and `mcp.ts`, COMPLETE for that query. `\.mcp\b` outside `process/mcp/` excluding tests and imports: 23 lines, all read; only `modules.ts:1193-1196` reads the URL for a connection. Readers inside `process/mcp/` other than `mcp.ts` were not opened one by one; g1-r3 reports that enumeration and I reuse it.
- Whether toggling a module that carries MCP is "writing MCP" is the orchestrator's reading of MC-13891 Q4. I consider it the natural reading and the reversible direction, but it was not put to the maintainer (section 3).
- "Organically empty" for the namespace-equals-id case is inferred from the id assignment sites and the help text, not from the maintainer's library. A hand-typed namespace equal to another module's id is possible; the cost is then a refused card and a manual toggle.
- The oracle timings are from plain Node on the maintainer's PC and are lower bounds for CI.

## Evidence

- Commands: `git log -1 --format=%H`, `git status --short` in the worktree (result above). `node` v24.19.0, two inline scripts fed on stdin (no file written), run from `%TEMP%`.
- Run 1, wide alphabet (ids `X`, `Z`, `7`, empty; namespaces absent, empty, `X`, `Y`, `Z`; `mcp` absent or object), up to 3 rows: 65,640 tables, 55,220 toggle cases, 8 reference sets each.

  | rule | allowed | refused | MCP-set violations | other-row changes | refused with no MCP change in any context |
  |---|---|---|---|---|---|
  | r2 (id row only) | 27,610 | 27,610 | 5,250 | 9,840 | 0 |
  | r3 (matching rows, string ids) | 24,090 | 31,130 | 1,790 | 6,320 | 60 |
  | correction 1 (plus same-id rows) | 21,700 | 33,520 | 0 | 3,930 | 660 |
  | (A) single row | 17,770 | 37,450 | 0 | 0 | 4,590 |

  The last column is the price of each rule inside this synthetic space, where namespaces equal to ids are deliberately dense. It does not estimate real libraries.
- Run 1, reduced alphabet, up to 4 rows: 111,150 tables, 88,428 cases; (A) 0 and 0; correction 1: 0 MCP violations, 3,672 other-row changes; r3: 4,440; r2: 9,072.
- Run 2 (mutant table of section 6): 60 shapes including the stub flag, up to 3 rows, 219,660 tables; counts as listed there; (A) allowed 39,610 with 0 violations.
- Source read at df95629ab: `process/moduleRefs.ts` (whole), `process/moduleRefList.ts` (whole), `process/moduleListOps.ts` (whole), `process/modules.ts` 648-656, 822-832, 930-989, 1180-1209, `process/mcp/mcp.ts` 290-379, `process/mcp/stdioApproval.ts` 232-272, `process/mcp/appdata/appDataAdmit.ts` 203-251, `process/modulePresets.ts` 1-60, 220-250, 350-385, `process/modulePresetLaunch.ts` 40-95, `process/mcp/risuaccess/modules.ts` 470-504, `storage/database.svelte.ts` 845-850, `storage/store2/codec/modules.ts` (Grep `mcp|namespace`), `pluginImport/offer.ts` 240-262.
- Artifacts: this file only.
