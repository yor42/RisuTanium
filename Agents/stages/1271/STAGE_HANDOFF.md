# #1271 stage handoff: sizing and plan (docs-only PR)

## Completed

- Docs-only PR on branch `claude/1271-hybrid-plan` (Refs #1271): the accepted plan `Agents/stages/1271/PLAN.md`, the rulings `Agents/mc/1271-plan.md` (MC-7880..7889, MC-7889a..c) and this handoff. Base origin/main a2e08aaba.
- No application code, tests or locales changed. Nothing was executed beyond source reading; every reproducer in the plan is designed, not demonstrated.

## Decisions

- Hybrid is a mode of the Utility engine (one send path, screen, store and open conversation), not a second engine and not Iris (MC-7883).
- Persona: optional literal string `persona` on a Utility task preset (MC-7880, MC-7889), read live at each Hybrid send (MC-7885), never stored in the conversation record.
- Plugin body interceptors never see Hybrid requests (MC-7886). Gate 1 found that suppression did not reach every channel (`notifyBodyInterceptors`, the Bedrock and Ollama cloud adapters), so stage S0 closes it for every suppressed run (workspace Utility and Iris included) before Hybrid starts.
- `RUNNABLE_MODES` is the only door for the open mode, so a build that cannot run Hybrid never writes a Hybrid record.
- Hybrid spend has its own usage purpose code `hybrid` (MC-7889a).
- No ChroMemory (MC-7881), no character or lorebook reads (MC-7882, a later picked-scope ticket), neutral summaries and no TTS (MC-7887).

## Gate record

- Grilling (MC-778): independent Sonnet reviewer; its questions were asked and answered (MC-7888, MC-7889).
- Gate 1 round 1: Sonnet [REJECT] (interceptor channel gap), opus-reviewer [REJECT] (`notifyBodyInterceptors`; S1 could write a Hybrid record), senior-advisor PROCEED WITH AMENDMENTS (A1-A6; A5 answered as MC-7889a..c).
- Gate 1 round 2: Sonnet [APPROVE], opus-reviewer [EDITORIAL]; the five editorial fixes were applied by the designer and checked by the orchestrator against the diff and source.

## Next stages (each its own ticket session, worktree and PR)

1. S0, Tier 2, opus-reviewer: interceptor suppression on every channel (`forEachBodyInterceptor` check, Bedrock and Ollama cloud signal, channel table and source-scan test). Starts now; independent of Hybrid.
2. S1, Tier 2, opus-reviewer: dormant engine seam (mode state, single door, `enterUtilityMode`, persona slot, record mode, key, suppression predicate, usage code). After S0 merges.
3. S2, Tier 2, Sonnet Gate 2 plus an opus pass on the `RUNNABLE_MODES` flip: entries, switch, notes, editor, workspace rule, usage label, badge, copy, en.ts plus 7 locales (translator), device rows D1-D9 on a Note 9. After S1 merges. Run U3 on S1 before re-pointing the 'hybrid' pins (record the result in the S2 handoff).
4. Later, separate: the picked-scope reader (MC-7882), with the prerequisites in the plan's Leftovers.

Each stage session reads PLAN.md (Approach, Stage table, Required tests, Mutants) and the MC entries; it does not need earlier transcripts. Copy marked "proposed" in the plan may be reworded by the maintainer at the S2 PR.

## Unresolved

- No open product questions.
- The plan is about 40 KB, above the usual by-reference size; it was kept whole rather than split.
