# #708 stage SC-11 handoff (2026-12-02): the Studio native V1 trigger editor

**Completed:** PR "Refs #708" on `claude/708-sc11` (not history-core). New `StudioTriggerV1.svelte`, `StudioTriggerV1Field.svelte`, pure `ts/studio/edit/triggerV1Specs.ts` (`V1_CONDITION_SPECS`, `V1_EFFECT_SPECS`, warnings, element helpers); `StudioScriptsForm.svelte` mounts the editor in the `v1` and `empty` branches (the classic link stays until SC-12). Zero en keys, so no locale change and no Korean proposals. Parts census 66 to 78 (`StudioScriptsForm.parts.test.ts`; the 8 spec parts plus 4 drag parts); `areaParts.test.ts` unchanged. No history-core, classic, `triggerOps`, `triggerTemplates`, `triggerKinds` or `scriptMode` change.

**Decision:** MC-6840 (maintainer): V1 row and effect drag included, mouse/pen only.

**Gates:** Gate 1 round 1 [REJECT] (F1-F6: field ref lifetime, double mount, out-of-option values, Restore refusal on delete, drag addendum, missing mutants), round 2 [EDITORIAL]. Gate 2 (opus-reviewer): round 1 [REJECT] (F1: a focused select kept a stale ref after the user's Undo, so the next pick was refused; fixed with a red-then-green reproducer), round 2 [EDITORIAL]. Reports: `%TEMP%\risu-b715\sc11\{PLAN-r2,GATE1-r2,GATE2-r1,GATE2-r2}.md`.

**Tests:** 176 files, 3618 passed, 3 skipped over StudioScriptsForm*, triggerV1Specs*, areaParts, localeParity, StudioPresetAdvancedForm.provider and `src/ts/studio/history`; svelte-check 0 errors (5 existing warnings). Gate 2 ran 37 scratch mutants: 35 killed, the survivors are test gaps (below).

**Known limits (PR body):** the V-10 "refused action keeps focus" test never focuses a select, so mutant M36 survives (N1); a select accepts an outside change made between focus and pick (no data lost; V2 behaves the same); the inert-row Remove does not flush a pending field edit (E1); typed text is lost if a row unmounts without blur; open rows are index-based; plan deviations E6 (V-20 D16 fixture uses MIXED_V1_LUA, V-22(d) does not assert the focus target); effect-drag pointer behaviour is jsdom-only.

**Device rows owed (Note 9, synthetic data, none run):** (1) V1 list and an open row at phone width: no horizontal overflow, controls reachable; (2) tap sizes of row actions, type selects, condition/effect add and delete (at least 44 px); (3) IME composition in a condition value and a comment (Enter during composition must not commit, blur commits); (4) Move up/down on a row and an effect; (5) mouse/pen drag handles absent or inert under touch; (6) delete toast Undo and the D16 refusal line on a mixed list.

**For SC-12:** classic link removal and the parity audit (TS35); the pending effect branch still serves stored types outside the 98; Korean wording needs no change.
