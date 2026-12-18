# STAGE_HANDOFF: #2268 Hybrid v2 B1c, sizing and design (docs only)

Session `b1cdesign`, 2026-12-18, branch `claude/b1cdesign` from origin/main 62f014a5b. Refs #2268 (part of #2150, follow-up F1 of #2257). This stage writes no application code.

## Completed

- Sizing packet: `SIZING.md` (native investigator). Load-bearing finding: no user-facing surface names, picks, creates or deletes a Hybrid assistant; `createAssistant`, `setDefaultAssistant` and `deleteAssistant` have no non-test caller at 62f014a5b.
- Maintainer rulings MC-13360 to MC-13369 (`Agents/mc/b1cdesign.md`), all through AskUserQuestion:
  - MC-13360: B1c waits for F6 (assistant management UI); no interim host. This is the one answer that was not the recommended option.
  - MC-13361: B1c adds `setRecallCount` and `changeLegacyChoice` to `memoryStore.ts`.
  - MC-13362: recall-reason display and "forget this" are deferred to a follow-up after B1b.
  - MC-13363 (QA-6b): everywhere Hybrid runs, Android-first.
  - MC-13364 to MC-13369: the MC-778 grilling answers (`GRILL.md` Q1-Q4, Q6-Q8). Q5 (copy wording) was settled by the ui-copy rule "outcomes, not implementation details", not asked.
- Plan: `PLAN.md` revision 4 (final; designer). Gate 1 record:
  - round 1, opus-reviewer, [REJECT], S1-S5 and E1-E7 (`GATE1-r1.md`);
  - round 2, fresh opus-reviewer, [REJECT], N1, N2 and E-a to E-c (`GATE1-r2.md`); the dialog mechanism was reconsidered after this second reject;
  - round 3, fresh opus-reviewer, [EDITORIAL], F1 and F2 (`GATE1-r3.md`), applied in revision 4.
- Gate 2: doc-verifier, PASS WITH CORRECTIONS (`GATE2.md`; 24 claims, 23 verified; the one citation correction, `ConversationHistory.svelte:47-50`, is applied).

## Architectural decisions (detail in PLAN.md)

- Host-agnostic components that take an `assistantId`. F6 provides the slots, one `MemoryDialogHost` per page at its root, Back handling for its own views and the assistant label string. B1c never imports `assistantLifecycle.ts`.
- Dialog requests resolve to closed string unions. Callers write only on strict equality with the consent value. A missing host stores nothing and shows a refusal.
- The two new writers never overwrite an unreadable value and never rewrite an inert container (MC-350, MC-13265). The `setRecallCount` cases are ordered, first match wins.

## Stages for implementation (each Tier 2, one ticket, session and PR each)

| Stage | Non-test LOC | Test LOC | Gate 2 | Depends on |
|---|---|---|---|---|
| B1c-1 switch, first question, dialog host, refusal texts | 330-480 | 500-700 | opus-reviewer | B1a #2266, B1b #2267, F6 merged |
| B1c-2 notes manager | 390-570 | 550-800 | fresh Sonnet + ui-copy review (Opus for destructive strings) | B1c-1 |
| B1c-3 recall count and older-chats answer writers, profile section | 170-270 | 330-480 | opus-reviewer | B1c-1 |

Serialization: `src/lang/en.ts` + 7 locales (every stage), the F6 host file, `memoryStore.ts` (B1c-3). Every implementation PR carries all 7 non-English locales and passes localeParity (MC-058).

## Unresolved and follow-ups (to file through lane A)

- F6 Hybrid assistant management UI: unfiled; blocks all three stages. Minimum shape relevant to B1c is in PLAN.md section 1.
- Recall-reason display and "forget this" after B1b (MC-13362).
- PLAN.md open items: what B1c-1 must confirm against B1a's code at merge (O2), and the D2-1 copy note (O3).

## Next stage

The next orchestrator reads this file, `PLAN.md` and the merged B1a, B1b and F6 code, not this session's transcript, and starts only after the maintainer is asked (MC-3621, MC-3622).
