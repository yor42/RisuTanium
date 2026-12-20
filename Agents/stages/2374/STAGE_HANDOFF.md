# #2374 stage handoff: Iris v2 stage E0 (re-bind propose/apply core to a target)

Tracker #2377 (`Agents/stages/2377/SIZING.md`), rulings MC-13890..13898 (`Agents/mc/irisrulings.md`), this stage's entry MC-13950 (`Agents/mc/irise0.md`). PR `Refs #2374, #2377`, no closing keyword (E0 is not the whole of #2374).

## Done in this stage
- New leaf `src/ts/iris/irisTarget.ts` (type-only imports): `IrisTarget`, `registerIrisTarget`/`irisTargetOf` (loop registration authoritative, fallback to the call's subject), `resolveIrisTargetCharacter`, `irisIdNamesTarget` (the one id guard), `irisCardTarget` (reads the card's recorded `chaId`).
- Tools (`irisclient.ts`, `irisListTools.ts`, `irisScriptTools.ts`), the three proposal parsers and `irisApply.ts` use it; `irisSession.svelte.ts` registers the run's target beside the proposal sink. The sheet still passes the same `RunSubject` to the request. No behaviour, format or copy change.
- New tests: `irisTarget.test.ts`, `irisApplyTarget.svelte.test.ts`, `irisSessionTarget.svelte.test.ts`; existing tests unedited.

## Verification
Targeted run (iris, mcp tests, Others, skills registry golden, keyListeners): 331 files, 5506 tests passed. `pnpm check`: 0 errors. Mutants M1..M10, M2a..h, cold/group/sole-holder: all killed in a scratch copy. Gate 1 [EDITORIAL], Gate 2 verdict in the PR.

## Known limits to carry
- `IrisTarget` records no chaId; the id guard still compares to the live resolved owner. Apply keeps the open-and-sole rule (Studio History writes only the selected character).
- `irisTargetOf` falls back to the call's subject when a loop has no registration; E1/E3 should register a target on every run that advertises Iris tools and then drop the fallback.

## Next stage instructions (E1, #2374: app-data read family)
1. Start only after the maintainer is asked (MC-3621). Read SIZING sections 3 (M3), 7.1 (S1, S3, S7, S8, S9, S10), 10 (E1 tests) and rulings MC-13891 (read scope grant D1 style, chats only for the target's current chat, settings read-only allow-list) and MC-13890 Q17 (scheduled/sub runs never advertise write tools).
2. Build the typed read client (new internal client) on `irisTargetOf`: every read names a character through the run's target or a granted scope, and the grant check lives inside the handler. Add `INTERNAL_CAPABILITIES` rows, the `advertisedFor` flag (ships dark until E3), redaction as backstop, per-result byte cap, audit, the `open_character` tool that only sets the target (no navigation, MC-13892).
3. Decide with a designer how a Hybrid run registers a target (kinds beyond character) and remove the `ctx.subject` fallback in `irisTarget.ts` once every Iris-tool run registers one.
4. Open question for E3/E5, not E1: Apply for a target that is not the open character (recommended: refuse with "open it to apply" plus the Open chip; the alternative changes the Studio History contract).
5. Tier 2 critical (security): designer plan, independent Gate 1, Sonnet coder, Gate 2 with `opus-reviewer`; mutants on the grant check and the settings allow-list; synthetic data with key-like fields.
