# #1267 (T4) STAGE_HANDOFF: sizing / Gate 1 plan

Stage: sizing and plan only. Docs-only PR from `claude/1267-plan` (`Refs #1267`). No application code, no tests run.

## Decisions (see `Agents/mc/1267-plan.md`, MC-7210..7223)
- Workspace `config` record rides `record.ws` (store2 type 28); no codec change.
- Library store route R1: `db.utilityLibrary` records + content-addressed `assets/sk-<sha256>.risuskill`, req token `skill-library`, new reachability walker in both collectors.
- Limits `db.utilityLibraryLimits`: per-key integers, 0 = off (X1, shared with #1266); user-configurable, hard ceilings stay.
- `.bin` export drops library, limits and workspace config and names them in the leave-out warning (X2).
- Deny lists `denyTools`/`denyPaths` in the config, fail closed, narrowing only (T2 interface, MC-7222).
- Zip import first; folder import after a device check (MC-7220).

## Gate 1
R1 REJECT, R2 REJECT, R3 EDITORIAL (G1..G8 carried in PLAN.md), senior-advisor challenge adopted. Amendments 3 and 4 reviewed in dispatch 1267-gate1d (verdict in the PR/lane A message).

## Files
`Agents/stages/1267/PLAN.md`, `Agents/stages/1267/sizing.md`, `Agents/stages/1267/STAGE_HANDOFF.md`, `Agents/mc/1267-plan.md`.

## Next stage
Implement S1..S5 in the order in PLAN.md (S4 only after #1265 merges; S2 before #1265 S2a). Each stage: own session, worktree, PR; start only after the maintainer is asked. Apply the G1..G8 checklist and Amendments 3/4.

## Unresolved
Shared-file merge conflicts with #1266 (KNOWN_REQ line in versions.ts, binLeaveOut.ts, dataLeaveOutSheet.ts, backuplocal.ts, en.ts): second merger regenerates goldens. MC block 7210..7219 exceeded (7220..7223 used).

Gate 1 round 4 (amendments 3/4, dispatch 1267-gate1d): REJECT (2 substantive, 9 editorial), answered in Amendment 5; re-check [EDITORIAL] (R1-R3 folded in).
