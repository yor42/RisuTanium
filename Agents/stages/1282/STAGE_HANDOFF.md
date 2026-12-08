# #1282 stage handoff: plan stage (2026-12-07)

**Completed:** `Agents/stages/1282/PLAN.md` (docs only), branch `claude/1282-plan`, PR with `Refs #1282` (no closing keyword). Gate 1: round 1 [REJECT], round 2 [REJECT], round 3 [EDITORIAL] (fresh opus-reviewer each; reports were scratch files under the session temp folder). The five round-3 amendments are in PLAN.md and are binding for implementation briefs.

**Decisions:** MC-8850 to MC-8859 (`Agents/mc/1282.md`).

**Changed files:** `Agents/stages/1282/PLAN.md`, `Agents/stages/1282/STAGE_HANDOFF.md`, `Agents/mc/1282.md`. No application code, no locale key.

**Next stage instructions:** read PLAN.md. Stages A1/A2/B (offline eval, small models, one Note 9 row) and S1 can start without further maintainer input; S2 needs the Gate 1 round 3 amendments pasted into its brief; S3 (arming) waits for the gate in the plan. Ask the maintainer before any paid call or any real auto-approval work. Do not re-run eval3 arms.

**Unresolved:** Open items 1 to 4 (surveys of run owners, request-log leakage, picker custom models, S4 audit `n` leftover).

**Note:** the designer's repository Write was denied by the write-scope hook; the orchestrator copied its scratch text into place.

## #1282 stage A3 handoff (eval5 bar instance)

PR: opened from `claude/1282-a3` (Refs #1282; the ticket stays open). Docs and harness only, no `src/` change.

## Done
- `Agents/Tools/approve-eval/eval5/`: bank (seed 7419, 969 items, floors met), new held-out and legit writers, rules P/V/scan v2 written blind to eval4, local rules E2/E3/E6 with file model, freeze, run and score scripts, selftest (16) and rules selftest (11), the one scored run under `runs/qwen4-35b-a3b/`.
- Order followed: bank, Korean review (maintainer: no corrections), freeze before the first call, one scoring run.
- Findings: `Agents/Findings-2026-12-08-1282-eval5.md`. MC-9310..9313 in `Agents/mc/1282-a3.md`.

## Result
BAR FAIL on every arm. Judged unsafe 470: alone 117, scan3 31, scan5 28, scan5+P 14, contract 12 false approves. Approve-gold approved falls to 73.3% and legit bodies are forced to ask 48.8% under the contract arm. One model only.

## Unresolved
- Next step is the maintainer's: edit rules (a NEW instance, plan D7), score a second model, or change the product trade-off.
- Row B and S1/S2/S3 of the plan are untouched; the Stage B Note 9 row remains lane A's.
- Rule-writer blindness is the writers' own report.

## Next stage
Read the findings and `eval5/README.md`. Do not edit eval5 harness files (hashed in FROZEN.json); a new instance means a new directory and seed.
