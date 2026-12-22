DIRECTION: the mechanism is sound and S1 is a local fix in section 4 (the preset judgement takes the run kind, and section 4 lists the consumers of the function it changes); ask the maintainer one question (PQ-2, scheduled runs on a plugin model) before revision 4, because irisv2-P3 does not let the designer keep that refusal silently.

# Senior-advisor escalation: Iris v2 unified design after three Gate 1 rejects (irisv2-adv-esc)

## Summary
- Trigger: three consecutive substantive `[REJECT]` rounds at Gate 1 (g1-r1, g1-r2, g1-r3). It applies.
- Subject: finding S1 of `g1-r3.md`, section 4 (H-P3) of revision 3 at `C:/Projects/RisuAI/.claude/worktrees/irisv2-design/Agents/stages/2374/DESIGN.md`, and the source it names.
- Snapshot: worktree `irisv2-design` at 8262c0059. Source read with `sed` and `grep`. No test was run. [R] = read in source this round, [I] = my inference, [U] = not verified.
- S1 is CONFIRMED against source, and it is slightly wider than reported: after revision 3's H-P3 the page runner would also send the request and fail at every due slot, not only the Android preparer.
- The mechanism does not need rethinking. The findings fell from nine to six to one, and each was new and local.
- One premise of section 4 row 7 is only half true: a scheduled run on a plugin model is impossible for the Android background runner, but not for the page runner. So the refusal that S1 wants kept is not a pure technical impossibility, and irisv2-P3 makes that a maintainer decision (PQ-2 below).
- The fix has the same shape whatever the answer. Only the content of the scheduled branch depends on it.
- My six round-3 editorial items are listed at the end for the designer.

## What source says (S1)
Consumers of the judgement H-P3 changes. Search: `utilityRefusal(` and `resolvePresetCopy(` over `src/ts` and `src/lib`, `*.ts` and `*.svelte`, without `*.test.*`. Raw count 8 call sites, listed 8, COMPLETE for that search.

| consumer | kind | plugin model today | after revision 3 as written |
|---|---|---|---|
| `prepareSend` (`utilityConversation.svelte.ts:1374`) | attended | refused `model-refused` | accepted (intended) |
| `runSendWith` (`:1885`, calls `utilityRefusal` directly) | attended | failed turn | accepted (intended) |
| `getUtilityCompaction` (`:2464`) | attended, derived view | shown as refused | accepted (intended, row 4) |
| Compact now (`:2536`) | attended | `refused` | accepted (intended, row 4) |
| `runArmHashOf` (`schedules/runCommands.ts:186`) | scheduled | `hash: null`, refusal `preset-refused` with the text | a hash: the run arms. CHANGED |
| `readItem` of the page runner (`schedules/scheduledRun.ts:148`) | scheduled | `copy` null, the slot is skipped as `preset` (`:230-231`) | `copy` set: the request is sent with `blockPlugins: true` and fails. CHANGED |
| `prepareInner` (`schedules/schedulePrepare.ts:310`) | scheduled, Android background | `unarmed` (`:270-272`) | `needs-plugin` (`:315-317`), shown as "This connection can't be used for scheduled runs" (`runCopy.ts:162`, `en.ts:5083`). CHANGED |

- `runArmHashOf` has six users: create, edit and probe (`runCommands.ts:487,569,677`), the listing (`:996`), the preparer (`schedulePrepare.ts:267`) and the reconcile (`scheduleReconcile.ts:223`) [R]. All of them change with it.
- The page runner sends the request itself, in the page, with no tools (`scheduledRun.ts:467-483`; header: "It runs only on the Tauri store and only while the page is visible", "plugin providers are refused") [R]. It shares `scheduledRequestRest`, which sets `blockPlugins: true` (`scheduledRequestRest.ts:38`) [R]. `request.ts:748` answers that with "Plugin calls are blocked by the caller." [R].
- Desktop has only the page runner (`scheduledRunBoot.ts:242`: any non-Android Tauri page takes the state-file path) [R]. Android adds the background host, which fires prepared entries captured with `previewBody` (`schedulePrepare.ts:323-328`) [R]. `requestPlugin` answers `previewBody` with an error and otherwise calls the plugin in the page (`request.ts:1204-1222`) [R].
- So: the Android background runner cannot run a plugin model. The page runner could; today it refuses by choice. Row 7's reason ("captures the HTTP body and replays it") is true for the first and not for the second.
- No recorded decision covers this. MC-13709 item 4 rules `needs-plugin` only for a preset with active plugin body interceptors at the preparer.

## ROOT CAUSE
- H-P3 changes a function that the code itself calls "the one judgement of whether a preset may be sent" (`resolvePresetCopy` header) [R]. Attended sends and the whole scheduled-run chain read it.
- Section 4 lists refusal sites found by searching for refusal strings. It does not list the callers of the function it changes. G-S1 in round 2 and S1 in round 3 are the same miss, one consumer at a time.
- The scheduled chain reads the judgement in three hand-copied places that must agree (`runArmHashOf` says it "copies the runner's item read step for step") [R]. A check added to one of them by hand would drift.

## MISSED INSIGHT
- Enumerate by the callers of what changes, not by where the refusal text appears. The table above is that list; it has eight rows and it is complete for the search stated.
- The rule belongs inside the shared judgement, selected by the kind of run. Then all three scheduled reads keep agreeing without any of them being edited by hand.
- "Scheduled runs cannot use plugin models" is two different facts: impossible in the background, merely not built in the page. The ruling treats those differently, so the design has to as well.

## RECOMMENDED STRATEGY
1. Ask the maintainer PQ-2 (below) now. It blocks only H-P3's scheduled branch; nothing else in the design waits on it.
2. Revision 4 changes section 4 only, plus the editorial items. Keep every other section as accepted.
3. In section 4:
   - Replace "every plugin refusal point" as the completeness claim with the consumer table above, one H-P3 decision per row. Keep the existing site table as the second view.
   - State the rule: the preset judgement (`utilityRefusal`, and `resolvePresetCopy` which calls it) takes the kind of run, attended or scheduled, as a required input with no default. All eight call sites then state their kind. The three scheduled reads pass "scheduled".
   - Attended kind: as revision 3 (a plugin model is sent with no tools, before the format gate).
   - Scheduled kind: per PQ-2. For answers 1 and 3 it refuses inside the judgement, so create, edit, probe, the listing, the reconcile, the page runner and the preparer all behave exactly as today. The preparer's own `needs-plugin` check stays as an unreached second line and needs no new copy.
   - Correct row 7: it no longer says "unchanged, a technical impossibility". It says the scheduled kind keeps refusing at the judgement, and gives the true reason for the answer chosen.
   - Text: `refusalPluginModel` ("Utility does not support plugin models.", `en.ts:6471`) becomes false for attended runs after H-P3. Its only remaining use is the scheduled refusal, so reword it to name scheduled runs (all 8 locales, I8, ui-copy). For answer 1 it must not claim the run is impossible; "not supported yet" is the honest form. The reviewer's suggested reason ("replays a captured request") is true only for the Android background runner; do not use it for the creation refusal.
4. Tests for answers 1 and 3 (add to section 4):
   | id | scenario | class | pre-fix base / expected failure | fixture |
   |---|---|---|---|---|
   | HP3-T5 | create, edit and probe of a scheduled run on a `pluginmodel:::x` preset each return `preset-refused`; no arm is written; `runArmHashOf` gives `hash: null` | C | passes before and after (assert the reason and the missing arm, not the text) | `runCommandsFixture.ts` with HP3-T1's provider fixture |
   | HP3-T6 | an armed run whose preset is then changed to a plugin model: the page runner records the slot `skipped` and its request seam is never called; the preparer answers `unarmed`, never `needs-plugin` | C | passes before and after | `scheduledRunHarness.ts` |
   | HP3-T7 | the text shown for T5 is the scheduled-run wording | R | DESIGNED, NOT DEMONSTRATED: on 8262c0059 the text is the attended wording, so the assert fails | same as T5 |
   - Mutants: the plugin branch returns "send" for every kind, which is revision 3 as written (T5 fails: the run arms; T6 fails: the request seam is called); only `runArmHashOf` passes the scheduled kind while `readItem` passes attended (T6 fails); an attended caller passes the scheduled kind (HP3-T1 fails with a refusal).
   - This meets g1-r3's closure condition (a class C row at creation, the mutant, row 7 corrected) and adds the runner row the wider consumer table calls for.
5. If the answer is 2 (build it now), do not fold it into revision 4 as a sentence. It is scheduler work with its own unknowns (NEXT INVESTIGATION) and should be a ticket of its own under #2150, ordered after H-P3 and not blocking E2a or E8. Revision 4 then still ships the answer-1 behaviour in H-P3 and names that ticket.
6. Limit the round-4 Gate 1 re-check to section 4 and the editorial items.
7. Stop rule: if round 4 finds yet another H-P3 consumer, do not write a revision 5. Move H-P3's mechanism into its own stage plan with its own Gate 1 (it is a separate ticket under #2150 already), and leave in this design only what Iris v2 depends on: attended Hybrid sends and the Iris sheet send a plugin model with no tools.

## Maintainer question PQ-2 (ask with AskUserQuestion; blocks H-P3's scheduled branch only)
Context to show: a scheduled run whose preset uses a plugin model is refused today when the run is created. A plugin lives in the app's page, so such a run could only ever fire while the app is open; the Android background runner can never run it. On desktop every scheduled run already fires only while the app is open.
- 1 (recommended) "Not in this ticket, build later". H-P3 keeps the refusal at creation, with text that says scheduled runs do not support plugin models yet. A follow-up issue under #2150 lets them fire while the app is open. Proposed `Kind: scope cut`, naming that issue.
  - Why first: scheduled behaviour stays exactly as today, so nothing regresses; H-P3 stays a small prerequisite for E2a and E8; the scheduler is a durable subsystem with its own rulings (MC-13709), and the page-only run has unverified parts.
- 2 "Build it in the plugin ticket". A plugin preset can be scheduled; it fires only while the app is open, and the run's card says so. On Android it never fires in the background.
- 3 "Never". Scheduled runs never use plugin models. Proposed `Kind: product ruling`; it narrows irisv2-P3 to attended runs.

Why this needs asking: irisv2-P3 says a guard refuses only for a real technical impossibility, and its delivery line names "`blockPlugins` on assistant runs". The page runner's refusal is not an impossibility, so answers 1 and 3 both keep something the ruling's wording would lift. That is the maintainer's trade-off, not the designer's.

## NEXT INVESTIGATION (only if PQ-2 is answered 2)
- On Android with the host open, does the page runner claim and run a due slot for an item the host holds no prepared entry for? If yes, a page-only plugin run needs the runner change and a notice. If no, the native claim port must learn a page-only class first, which is a larger change.
- Does a plugin provider's reply satisfy the runner's forced streaming path (`forceStreaming: true`)? If it can return plain text only, the runner needs that branch checked.
- What does the run's card show for a final prepare refusal today? `needs-plugin` would need its own words ("runs only while the app is open") instead of the connection group.

## DO NOT
- Do not add a plugin check by hand to `runArmHashOf` and `readItem` only. Three copied reads must agree; a missed one arms a run that fails, or fails a run that is armed.
- Do not give the new input a default value. A default silently picks a kind for the next caller, which is how this finding arose.
- Do not leave `utilityRefusal` untouched and branch around it in the attended callers: `prepareSend` reaches it through `resolvePresetCopy`, so the judgement would no longer be one.
- Do not word the creation refusal as an impossibility. It is true only for the Android background runner.
- Do not lift `blockPlugins` in `scheduledRequestRest` as part of H-P3 unless PQ-2 is answered 2; that file's contract is that the page runner and the preparer build the same request.
- Do not treat S1 as a reason to add any new refusal for plugin-added providers. Answers 1 and 3 keep one that exists today; they add none.

## UNCERTAINTY
- The page runner's `skipped` reason for HP3-T6 is read from `scheduledRun.ts:220-236` and `:275`, not from a run. The stage plan should confirm the exact recorded reason before fixing the assert.
- Whether the Android page runner fires items without a host entry is not verified (NEXT INVESTIGATION). It affects answer 2 only.
- The consumer table is complete for direct callers by the stated search. Callers through a re-export under another name would not match; I found none in the files I read.
- I did not re-run the round-3 reviewer's other checks; S1 is the only Gate 1 finding judged here.

## Round-3 editorial items from the advisor re-check (full text and evidence in `advisor-r3.md`)
Fold these into revision 4, or carry each as a named input to the stage plan shown. Gate 1's own editorial items E-1..E-6 are in `g1-r3.md` and are not repeated here.
1. Section 5 (E4), classifier. The no-character call still runs CBS on style bodies (`parser.svelte.ts:1131,1295`), and its output changes with the hide-images setting (`:112,163`). `'back'` mode renders no Markdown (`:956`), and asset macros expand only with a character (`:930`).
   - Take style blocks out before the call and classify their raw text.
   - List remote image sources from the input side.
   - Drop the Markdown classes or label them "shown as text".
   - Name assets in the fixed line.
   - Correct the sentence in section 5 and the wording of I10.
   - Rows: hide-images on; `@import` inside a CBS condition.
2. Section 8 (E2b), count formula. As written, a new side chat is asked to delete ordinary conversations when their number is above a lowered limit (`utilityConversation.svelte.ts:1460`). An exempt record skips the count term entirely. Row: ordinary conversations above the limit, first send of a new side chat, no prompt. Mutant: the revision-3 formula. This one is a logic correction, not wording.
3. Section 8, "newest". Order by list position, which is creation order (`conversationStore.ts:86,318`), not by `createdAt`, which is the device clock at draft open (`utilityConversation.svelte.ts:1133`). A clock set back would otherwise make the full record win forever. Add the case to E2b-T11.
4. Section 8, key on both creation paths. A first send builds the record at `utilityConversation.svelte.ts:1775-1779` and, for a conversation that ran unsaved, at `:1790` through `openAsConversation`. Name both. Row: a side chat saved whole later still carries the key. Mutant: pass the key at one site only.
5. Sections 3, 7 and 9 (E5), create card. It has no target, but the read path and Apply classify the target first, so as written it reads `unusable`.
   - Give it its own target tag with no id.
   - State that it reads `live` when its parse passes, and that dispatch by `tool` comes before the target classification.
   - Record the created chaId on the decided item.
   - Say in one sentence that a delete card follows MC-14711 (open first). Deleting without opening would be a new maintainer question.
   - Row: a pending create card survives a reload and applies.
6. Section 3 (E3b), live cache. Say that a cache hit is re-checked with the same before-against-live compare Apply uses, and add the no-reload case to E3b-T7. Compute the content key once per stored item object.
- Open point, not new in revision 3: section 6 does not say what turning Iris off does once the built-in record exists. If the record staying with its switch as set is intended, one sentence is enough; if it is undecided, it is a maintainer question.
