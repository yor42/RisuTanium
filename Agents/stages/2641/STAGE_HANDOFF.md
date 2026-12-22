# Stage handoff: E3b (#2641), Iris v2 suggestion cards in Hybrid runs

- Deliverable: PR from `claude/e3b` (Closes #2641), base origin/main 79978f89d. Tier 2 critical (save format, persisted read/write, security boundary).
- Plan: `Agents/stages/2641/PLAN.md` (designer revision 2). Gate 1: round 1 [REJECT] (F1 `irisTarget.ts` must stay type-only; F2 Apply live check across awaits and the unmapped `discarded` answer), round 2 [EDITORIAL] (E1-E5, binding on the implementation). Gate 2 (opus-reviewer): round 1 [REJECT] (F1 a size refusal gave the generic "not shown" text), round 2 [APPROVE]. Reports: `Agents/stages/2641/gates/`.
- Decisions: MC-15210 (`Agents/mc/e3b.md`, Kind: scope cut): this PR ships a minimal card list, the Open chip and an advertised `app_open_character`; UI-1 (#2647) keeps the side chat, VN theme and visual card design. Maintainer also chose to fold the two Gate 2 round 2 advisories into this PR (size-text rows for the list and script handlers; size text "Suggest a smaller change, or leave the rest for a later reply").

## Architecture
- Persisted member `irisCards` `{v:1, items}` on the assistant turn (`conversations/irisCards.ts`), modelled on `reminderCards`: pending items keep `tool`, `target`, `args` (no `id`) and `fp`; decided items keep `parts` and `outcome` only (MC-15051). A newer member, a duplicate or bad `n`, or an unknown item is read-only and carried unchanged by every outcome write (MC-350). `irisCardReserve` sits beside `reminderCardReserve` in `boundAssistantTurn` and `fitUsedMemory`.
- Propose admission: `advertisedFor` honours `propose` only with `appData && !readOnly`; `runSendWith` sets it only on persisted, opted-in runs. `IrisClient.callTool` on an app-data loop refuses unless interceptors are suppressed and `stillAllowed`; the target comes from `appDataRun.ts:currentTargetOf` (MC-14563 drop). Character-id resolution lives in `appDataOwner.ts`; `irisTarget.ts` stays type-only. No `internal:risuai` tool is advertised to an assistant (MC-14714, table-driven guard).
- Card sink `irisCardSink.ts`: refuses on abort, revoked runs, the pending-card limit (stored plus this run) and half the turn budget; a size refusal has its own model-facing text (`irisProposalSink.ts:irisSinkRefusalText`).
- Read path and live cache (`irisCardLive.ts`): parse and snapshot re-run at read, `fp` compared, cache keyed by item content, every hit re-checked against live. States: unknown, unusable, not-resident, changed, live.
- Apply (`irisCardApply.ts:applyHybridCard`): from a tap only; `applying` key against double taps, refused while a run is live, re-checked in the applier's synchronous block; not-open stays pending and offers Open (MC-14711); script cards apply only through the E4 review tick on the same live object. Decided outcomes join the next request as `[Note]` lines (`irisCardNote.ts`).
- UI: `src/lib/Utility/IrisTurnCards.svelte` in `UtilityScreen.svelte`; proposed text is escaped text only (I10).

## Files
46 source files (see the PR diff): edits to advertisedFor, irisclient, irisListTools, irisScriptTools, irisProposalSink, irisProposal, irisListProposal, irisApply, irisTarget, appDataRun, appDataText, utilityConversation, conversationModel, usedMemory, conversationStore, UtilityScreen, 8 locales; new irisReadNames, irisCardFacts, irisCardSink, appDataOwner, irisCards, irisCardNote, irisCardLive, irisCardApply, IrisTurnCards, plus tests. Docs: this folder and `Agents/mc/e3b.md`.

## Tests
- Every named mutant in PLAN.md is killed or argued equivalent (`gates/mutants-report.md`, `gates/fix1-report.md`); Gate 2 reviewers re-ran a sample themselves. Rows on new modules cannot run on the base (module absent); their red evidence is the mutant that reverts each hunk.
- New en keys (10) and two reworded keys carry all 7 locales; `src/lang` (localeParity) passes.
- Final targeted run and svelte-check: see the PR body.

## Unresolved and leftovers
- Accepted limitations (PLAN.md Risks, judged acceptable at both gates): R2 a refused settle stores no turn and no cards although the model was told they were shown; R7 `continueCapped` drops the capped turn's cards (reminder precedent); R8 as recorded.
- D1 (stored item identity through a reactive `DBState.db` proxy) is not demonstrated; the content-keyed cache does not depend on it.
- Incident: a subagent's relative-path script left 9 empty untracked files in the main checkout; deleted with the maintainer's approval. No tracked file there changed.

## Next
Lane A merges. Next stages that wait on E3b: E2b (#2642, also waits on E2a), E5 (#2643), E9 (#2644), UI-1 (#2647). This session does not start them.
