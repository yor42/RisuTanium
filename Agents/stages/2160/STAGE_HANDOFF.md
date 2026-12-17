# #2160 A1 stage handoff

Completed: A1 persistent Hybrid assistant data and lifecycle (PR for #2160). Plan: `Agents/stages/hybrid-v2/A1-PLAN.md` with Gate 1 amendments. MC entries: `Agents/mc/2160.md` (MC-12550..MC-12558).

Decisions: config-root `utilityAssistants` and `defaultUtilityAssistantId`; write-once `assistantId` record extra; delete-step registry (D1 grants order 100, B1 memory order 200, register at app init); assistant preset replaces the screen choice for a bound send; failed step keeps the assistant; cap 100; `.bin` export drops both keys and names the list; `.bin` import keeps the page's values.

Gates: Gate 1 round 1 REJECT (3 plan fixes applied), Gate 2 opus-reviewer REJECT on F1 (throwing invalidate), fixed, re-check EDITORIAL. Targeted tests and svelte-check pass.

Known limitations for next stages: A2 must surface orphans on Home and make compaction use the assistant's preset (F3); a registrant's `invalidate` must be idempotent; step registry is in memory; stopped run's own settle still writes its conversation (F4); duplicate ids in a corrupt list (F7). Next: A2 (Home UI), A3 (startup resume), D1, B1; start only after the maintainer is asked.
