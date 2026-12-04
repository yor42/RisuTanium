# STAGE_S1_HANDOFF #1265 (T2), 2026-12-04

Delivered: capability class table (PR refs #1265, no closing keyword; the issue closes with the last stage).

Changed: `src/ts/process/mcp/toolCapability.ts` (new: `CapabilityClass` 17 ids, `CAPABILITY_CLASSES`, `capabilityFlags`, `baseCapability`, `classifyCapability`, `isInstructionPath`, the internal tool table), `toolPermission.ts` (`classifyTool` derived, exports re-exported), `tests/toolCapability.test.ts` (new). Entries: `Agents/mc/1265-s1.md` (MC-7380..7382).

Not changed on purpose: `toolAuthorize.ts` (gate, grants, dialog are S2). Its own `touchesInstructionFile` still only sets a banner; the class is not read by anything yet.

Decisions: see MC-7380..7382. No `read_skill` row (T4 S4 adds `read_skill -> read`), no folder rows (T6). `list_files`/`search_files` result filtering is a later T2 stage (not built).

Tests: TS-5, TS-12, flag pin (TS-20 flag part), legacy equivalence oracle, escalation matrix. Mutants killed: see the PR body.

Next stage S2 (gate order, refusals, un-offered-answer rule, grants v2, folder consent) reads this file; starts only after the maintainer is asked (MC-3621/3622). S2 must wire `classifyCapability` and `baseCapability` per PLAN section A gate order; amendment E1 applies at gate step (4).

Gate 2 (opus-reviewer, fresh): [EDITORIAL], no blocking finding. Carry-forward notes for later stages:
- S3: `elevate` on `network-mcp`/`stdio-call` means the server grant only; the per-run allowance ("this reply") is for `workspace-write` and `workspace-delete` only (PLAN B).
- T6: the first folder rows must add a legacy-mapping assertion (`folder-read` -> `read`, amendment E1); no tool has that class yet, so nothing tests it.
- M20 was killed in its case form; the raw-leaf form cannot change a result with the current path set.
- `pnpm check` (svelte-check) ran locally: 0 errors.
