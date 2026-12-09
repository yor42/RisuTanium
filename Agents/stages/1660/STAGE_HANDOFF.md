# #1660 stage handoff: design stage complete (docs only, `Refs #1660`), 2026-12-09

## Completed

- Design plan [PLAN.md](PLAN.md) (draft 3). Gate 1: round 1 [REJECT] (one substantive finding: the unload drain missed gate-held and late calls), senior-advisor challenge, round 2 [EDITORIAL] with its three wording fixes applied. Reports, outside the repository (`%TEMP%\risu-b715\1660\`): `gate1-r1.md` (`6D961B6A…E245`), `advisor.md` (`A61E8A33…6501`), `gate1-r2.md` (`BE1D82A9…EB4B`).
- Maintainer rulings MC-9950 to MC-9959 in [mc/1660.md](../../mc/1660.md). MC-9952's recorded basis was corrected in place before merge (MC-9958).
- Note 9 baseline (MEASURED, phone 2, synthetic library, side-branch MEASURE build): PLAN.md section 2.
- Follow-up issue #1664 opened (piece-wise host-to-guest result delivery, measure first; MC-9959).

## Architectural decisions

- Build only H1: a per-plugin host cap of 6 `readImage` and 4 `saveAsset` calls in flight, FIFO, unbounded queue, no time-out, silent, in `makeRisuaiAPIV3` (`src/ts/plugins/apiV3/v3.svelte.ts`) only; no `factory.ts`, protocol, name, permission or persisted change (MC-9952, MC-9953).
- The cap lifts when a plugin starts unloading; everything after that runs as today (MC-9957).
- H2 (counts on light entries) is specified, not built (MC-9956). H3 (byte counter) is a specification for the T-A ticket (MC-9892).

## Changed files

- `Agents/stages/1660/PLAN.md` (new), `Agents/stages/1660/STAGE_HANDOFF.md` (new), `Agents/mc/1660.md` (new). No application code.

## Tests

None run for application behaviour (docs-only PR). The pre-push source-scan tests and `svelte-check` named by the staging prompt are run before the push and reported in the PR.

## Unresolved

- No time-out on a hung read: the I1 session traces the store read path (`readRanged`, Node store); if a read can hang without bound it asks the maintainer (PLAN.md section 8).
- The whole-read freeze (0.75 to 1.2 s) stays; only #1664 or plugin changes reach it.

## Next stage: I1 "Plugins: per-plugin host cap on readImage and saveAsset"

1. Needs a new issue and the maintainer's go (lane A stages it). Tier 1, Sonnet session and coder; Gate 2 by a fresh `adversarial-reviewer`.
2. Read PLAN.md sections 4 (H1), 6 and 8 and MC-9952, MC-9955, MC-9957, MC-9958. Do not read earlier transcripts.
3. Implement in `v3.svelte.ts` only; tests T1 to T7 and T10 as specified in section 6, with mutants in scratch. A change needed outside that file is scope drift to raise.
4. Before merge: the Note 9 device row of section 6 (readers by row shape, `saveAsset` bursts with distinct bytes, MC-9958 rule for the `readImage` burst).
