# #1270 stage handoff: sizing and plan (docs-only PR)

## Completed

- Docs-only PR on branch `claude/1270-plan` (Refs #1270): the accepted plan `Agents/stages/1270/PLAN.md`, the rulings `Agents/mc/1270-plan.md` (MC-8520..8529, several amended the same day) and this handoff. Base origin/main b9f3da867.
- No application code, tests or locales changed. Nothing was executed beyond source reading (the senior-advisor ran wasmoon under Node on the desktop to test the instruction-count timeout); every reproducer in the plan is designed, not demonstrated.

## Decisions

- v1 hooks are declarative rules in `UtilityWorkspace.config.hooks`. No code runs (MC-8520). Hooks exist only on runs with a workspace bound.
- A rule may deny (a refusal, audited) or add labelled, capped context (MC-8521). No allow verb in any type, reader or schema; the T2 gate stays the single choke point. The tool-event deny runs inside `decideToolCall` right after the T4 deny list (senior-advisor change, accepted by Gate 1).
- Events: before-send, run-start, before-tool-call, after-tool-call, after-reply, run-end (MC-8524). before-send matches only the typed message plus mode and preset; after-reply and run-end queue one-shot in-memory context (MC-8527). No conversation, reply, argument or result text is copied into audit, steps, the record or `.rtb`.
- Unreadable hooks fail closed: every send and tool call in the workspace is refused, Compact now included (MC-8526). Newer-build data offers "Update the app" and no removal (MC-350); corrupt rules can be removed behind a confirm; an unreadable add-context-only rule is skipped with a notice; a corrupt whole config has no in-app fix.
- Builds that know T4 but not hooks keep the rules without enforcing them; config stays `v:1` (MC-8528).
- Path protection is the T4 deny list, not hook rules. A bundled preset such as "Protect secrets" adds `denyPaths` entries plus a hook rule for the model-facing note (MC-8525 amendment). User regex is not accepted; matching is literal, glob, class id and app-authored detectors.
- Scripts-as-tools (Lua in a terminable Worker) move to a separate follow-up ticket (MC-8520 amendment). The plan's "Follow-up ticket: scripts" section carries its rulings (MC-8522, MC-8523), the Note 9 kill spike as the entry gate, the sandbox corrections and the consent-clear and `offerServer`/elevate prerequisites.

## Gate record

- Sizing: native Sonnet investigator.
- Rulings asked in four rounds with AskUserQuestion (MC-8520..8529 and their amendments).
- Gate 1 round 1: opus-reviewer [REJECT] (fail closed per event contradicted MC-8526; hook paths bypassed by search, listing and instruction loading; script consent clear missed `rtbBootRestore.ts`). The senior-advisor challenge ran in parallel (in-gate deny, scripts out, presets through the deny list, the Lua count hook is no bound).
- Gate 1 round 2: fresh opus-reviewer [REJECT] (reader row order let a newer block read as corrupt and be deleted; Compact now bypassed the lock).
- Gate 1 round 3: fresh opus-reviewer [EDITORIAL]. It verified both fixes against source and confirmed that Compact now was the only path around `prepareSend`. The designer applied its five editorial fixes (E3-1..E3-5) in the final plan.
- The reject streak ended at two; no advisor escalation was needed.

## Next stages (each its own ticket session, worktree and PR)

1. H1, Tier 2, opus-reviewer Gates 1 and 2: hooks reader (R1-R12 in the fixed order), compiler, matchers, detectors, policy view `hooks`, mutators and `applyHookPreset`. Dormant. Also records the format rules F-a to F-d in `Agents/mc/1270-h1.md`. Its Gate 2 checks the E3-1 per-rule precedence (newer elements judged before known-key type checks; K2, K7, M54), as gate1r3 asks.
2. H2a, Tier 2, opus-reviewer: in-gate tool deny, after-tool context, refusal reason and audit keys. Settle the `toolAuthorize.ts` rebase side with the T5 S4 owner before Gate 1, and apply the T6-2 order rule in `decideToolCall` at whichever of H2a and T6-2 merges second.
3. H2b, Tier 2, opus-reviewer: before-send, run-start, after-reply and run-end, the Compact now lock, send refusals; trace the in-page `.rtb` restore path to `clearOpenConversation`; 4 strings in en.ts plus 7 locales (translator).
4. H3, Tier 2, native Sonnet gates: the Hooks section (`WorkspaceHooks.svelte`), presets, confirm-gated removals, locales, device rows D1-D4. Confirms F5 (detector list) and O6 (preset list and wording) with the maintainer. Its PR says `Closes #1270`.
5. Separate follow-up ticket: scripts-as-tools (lane A files it), starting with the Note 9 Worker kill spike.

Each stage session reads PLAN.md (Approach, Stage table, Required tests, Mutants, Device rows) and the MC entries; it does not need earlier transcripts.

## Device rows owed

None for this docs-only PR. H3 owes D1-D4 (Note 9, 360 px, synthetic data). The scripts ticket's entry gate is a Note 9 Worker kill spike.

## Unresolved

- No open product question for H1-H2b. F5 and O6 are asked at the H3 PR.
- The plan is large (about 105 KB), mostly because of the three disposition tables; it was kept whole so each stage session reads one file.
