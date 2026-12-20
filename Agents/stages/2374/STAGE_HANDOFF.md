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

---

# Stage E1 (typed app-data read family, shipped dark) - done in PR `claude/irise1`

PR `Refs #2374, #2377`, no closing keyword. Entries MC-14100..MC-14103 (`Agents/mc/irise1.md`); rulings MC-13890..13898.

## Done in this stage
- New client `internal:appdata` (`src/ts/process/mcp/appdata/`): `app_list`, `app_search`, `app_read`, `app_read_chat`, `app_read_settings`, `app_open_character`. Dark: `getToolList()` returns [] and nothing in production sets the `advertisedFor` flag `appData`.
- One admission point (`appDataAdmit.ts`): metadata admission before any load, content admission on the loaded source (private-license characters yield nothing), a branded `AdmittedSource` that `partText` alone accepts; text is redacted whole, then sliced, searched and paged by serialized bytes under the 64 KiB cap; fixed-notice JSON envelope.
- `knownSecretValues` extracted from `globalApi.svelte.ts` (request-log behaviour unchanged); `IrisTarget` gains `character-id`; `irisTargetOf` no longer falls back to the call's subject (about 65 Iris test sites register a target now).
- Capability rows (reads `read`, open `free`), audit target `kind:id`, per-run `once` grants and an asker seam nothing registers yet.

## Verification
Targeted suites (appdata, Iris, mcp gate/capability/audit, advertisedFor, knownSecretValues) pass; `pnpm check` 0 errors. 32 stage-5 mutants plus the stage-4 set killed by the coders in a scratch copy. Gate 1: four rounds (reject x3, advisor escalation, then [EDITORIAL] on plan4). Gate 2 by `opus-reviewer`: round 1 [REJECT] (one test gap: keys in names and ids of list, open, ambiguous refusal and search hit ids; mutants G13, G15, G19 survived), remediated test-only; round 2 delta [EDITORIAL], mutants now killed.

## Known limits to carry
- Reads are character-only; module, preset and `enabledModules` reads are the scope cut MC-14100 (stage E1b). If the maintainer rules that a character's attached modules are implicitly in scope (Q3 option b), E1b merges before E3 advertises.
- Vault keys not decrypted this launch, values under 16 units, other cards' character-scope values and a PEM's short last line stay unredacted by the backstop; the settings read is an allow-list, so the backstop is not the control.
- `app_open_character` on the already-open character keeps the subject-bound target (no-op); opening another sets a `character-id` target, for which every Iris propose/read-by-subject tool refuses until E3 decides Apply.

## Next stage instructions
Both E3 and E2 start only after the maintainer is asked (MC-3621).

### E3 (#2374/#2375: proposal path in Hybrid runs; the first stage that advertises)
1. Prerequisites still open and MUST be settled before the `appData` flag is set: plan question Q3 (are the target's attached modules implicitly in scope; if yes E1b first), an asker for widening and `session`/`remembered` grants (#2375 UI-2, MC-14103), the Kind tags of MC-13891 Q2/Q3 and MC-13892 (untagged, dated 2026-12-20, count as scope cuts under MC-14060 until the maintainer says product ruling), and what a model may read of a private card (MC-14101 chose nothing; the sheet reads more today).
2. Register the run in `runSendWith` with `registerAppDataRun(toolLoop, { subject: <assistant subject>, target: appDataTargetOfEntry(openEntry), asker })` in the same synchronous step as `applyTurnScope`; scheduled, background and sub-runs register no write tools (MC-13890 Q17). Build the target from the open entry as `irisSession`'s `bindingOf` does (group or no chat gives none).
3. Apply for a target that is not the open character: refuse with "open it to apply" and the Open chip (MC-13892). The stage-E0 open-and-sole rule stays.
4. Gate 2 must see that no tool reads character fields outside `partText`.

### E2 (#2376: built-in record, seeding, default selection)
Unchanged from SIZING.md section 4 row E2; it waits for #2366 and #2344 to merge. No dependency on E1 beyond the shared `toolCapability.ts` rows.
