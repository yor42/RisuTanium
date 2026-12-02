# #707 stage handoff: spec stage, revision 4 (Studio preset prompt template item list)

Date: 2026-12-02. Session: the #707 spec session (lane A staging prompt `t707-spec`). Base: origin/main `e7029c078`. Branch `claude/707-spec`. PR: the spec PR (`Refs #707`). No application code changed in this stage.

## Completed in this stage

- Maintainer rulings (AskUserQuestion), recorded in `Agents/mc/707-spec.md`:
  - MC-6690: refresh revision 3 in place to revision 4. Touch keeps the drag handle; the row-menu-only touch path of #746 was offered and not chosen.
  - MC-6691: template token totals use Studio's counter, with no remote tokenizer call.
- Spec `docs/design/studio/PRESET_TEMPLATE_SPEC.md` revision 4 (designer, Opus):
  - re-anchored to `e7029c078`;
  - history-core queue behind #706 removed (#706 is closed);
  - MC-4030 parity table added (section 13);
  - stage a now follows the `numberList` precedent;
  - item validation moved to per-write builders;
  - non-normalizing plain-JSON writer;
  - `editWhenAbsent: false`, with the switch through `sessionEdit`;
  - expected-item guard with a composition-following anchor (`createItemAnchor`), in stage a.
- Sizing packet: `SIZING.md`.
- Gate 1 (opus-reviewer, contracts save-format, dirty-dependencies, persisted-read-write-gc), a fresh reviewer each round, reports in `gate1/`:
  - round 1: [REJECT] S1-S4: `cloneValue` and non-object entries; recorded vs normalized value; refusal while there is no template; stage c tier against the open guard design. All fixed.
  - round 2: [REJECT] N1: the gate anchor followed the gate's hold, not the composition. Fixed. S1-S4 verified fixed at source.
  - round 3: [EDITORIAL] E-r3-1..5, applied in this PR by the session (spec change 15). No advisor escalation was triggered: the third verdict was not a substantive reject.

## Stages for the next sessions (order a, then b and c; b and c serialize on shared files)

| Stage | Tier | Model | Gate 2 | History-core slot | Device rows | New en.ts keys (7 locales via translator) |
|---|---|---|---|---|---|---|
| a: value kind `promptItemList`, path, add/remove/move by buttons, text items, switch, expected-item guard | 2 (critical contracts) | Opus | opus-reviewer, plus its own Gate 1 on its base (retention cap) | holds it (only stage that does) | R1 | 2 |
| b: remaining per-type fields, type change, defaults extraction | 1 | Sonnet | native Sonnet adversarial reviewer | none | R2 | none |
| c: warnings, token totals (MC-6691), drag via `createListDrag`, keys, open state; the last stage, `Closes #707` | 1 | Sonnet | native Sonnet adversarial reviewer | none | R3-R6 | about 15 |

Section 7 lists when b or c revert to Tier 2: changing `createItemAnchor`, `createCompositionGate`, the stage-a builders or any history-core file.

## Unresolved

- Design defaults that you may veto, listed in spec section 10. They are not rulings.
- Korean wording proposals are in spec 8.1; the maintainer decides.
- Every RR test is DESIGNED, NOT DEMONSTRATED until its stage shows the failure on its pre-stage base.

## Next stage instructions

Stage a starts from this spec on a fresh base. It runs its own Gate 1, which re-reads the anchors and fixes the retention cap after T-a6's measure. It takes the history-core slot (check that no other session holds it). Its Gate 2 uses opus-reviewer. The next session's orchestrator reads this file, the spec and `Agents/mc/707-spec.md` (or MC-6690/6691 once folded), and starts only after the maintainer is asked (MC-3621, MC-3622).
