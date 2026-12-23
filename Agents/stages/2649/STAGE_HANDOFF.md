# #2649 Iris v2 E8: stage handoff

## Completed
- PR from branch `claude/irise8` (Closes #2649, Refs #2376, #2377). Commit 5848d8d17 (reviewed at Gate 2), merge of origin/main 7dfc6d03f, then the Gate 2 editorial fixes.
- Gates: Gate 1 round 1 [REJECT] (`gate/g1-r1.md`), round 2 [EDITORIAL] (`gate/g1-r2.md`); Gate 2 round 1 [EDITORIAL] by opus-reviewer (`gate/g2-r1.md`); the editorial fixes and the merge were re-checked by a fresh adversarial reviewer.
- Plan: `PLAN.md` (revision 2) with `PLAN-r1.md`; sizing `sizing.md`.

## Decisions (Agents/mc/irise8.md; maintainer answered via AskUserQuestion)
- MC-15610 (scope cut): the chat Iris button is hidden where `utilityVisible` is false; side chats on those pages are follow-up #2786.
- MC-15611 (product ruling): the side chat header offers "Start a fresh side chat" at any time (hidden only while the full-chat offer shows).
- MC-15612 (product ruling): no intro/tip lines and no novel backlog panel.
- MC-15613 (product ruling): the "Tool rounds per reply" field is removed; stored `irisToolRounds` stays and is carried.
- MC-15614 (product ruling): Iris hint and privacy help reworded; the higher-limits hint and help lose the false "25 tool rounds" clause (shared cause, MC-091).
- Orchestrator calls: `modal-iris` removed from the popups registry (Gate 1 F1 option a); `boundCopy`, `clearIrisStore` and `CREATOR_NOTES_TOOL` deleted as dead code; the intro helpers read by `irisDialogue.ts` kept.

## Architecture
- Deleted: `IrisModal.svelte`, `IrisSheet.svelte`, `irisSession.svelte.ts`, `irisListPin.ts`, `src/ts/iris.ts`, `src/ts/iris/irisPersona.ts`, `irisStore`, the RisuAccess read wiring of `irisclient.ts`, the persona and delete-all settings rows, and their tests.
- Moved: the built-in Iris persona text to `src/ts/process/utility/assistants/builtinIrisVoice.ts`, byte-identical, sha256 guarded.
- `IrisPersona` survives as a type export in `irisDialogue.ts`.
- `IRIS_IMPORT_ENABLED = true`.
- Kept (design section 13): `irisDialogue.ts` reader and keys (including `loadIrisBucket` and the unreadable-copy rule, no production caller now), `IRIS_STORE`, `side.iris`, the `irisHistory` leave-out kind, `irisHistoryPresent`, `Database.assistantPersona` (deleted from `.bin`, carried in `.rtb`), the Iris limits, the propose/apply core.
- Locale: 40 keys removed and 5 reworded in all 8 files.

## Tests
- `pnpm check`: 0 errors.
- `vitest run --changed origin/main` (3802 files): 72386 passed; 5 failed tests plus 1 suite load failure, all re-run: 5 files pass when run alone (load timeouts), `src/styles/tests/packBase.svelte.test.ts` fails the same way on the base 80d9e0dca (pre-existing).
- Mutants M1-M22 from the plan: all killed. M6a (stale offer key) first survived; E8-T6e was added and kills it. Mutants ran in scratch copies, except that coder C1 ran M1, M14, M16 and M17 by editing worktree files in place and restoring them (process incident; Gate 2 found no residue).

## Unresolved / owed
- Known limitation: an installed theme pack whose popups rule names `[data-part="modal-iris"]` fails its popups judgement at the next apply (no bundled pack names it; MC-3638).
- Owed device rows (synthetic data):
  - E8-N1 (Note 9): upgrade in place from a build before #2647 that used the old sheet, with a "Test Rin" Iris conversation; after install, History shows exactly one Iris history for Test Rin with its lines, still one after force-stop and relaunch; Settings has no persona or delete-all row.
  - E8-N2 (Note 9, 360 dp): the side chat header shows "Start a fresh side chat" without horizontal scroll; tapping it opens an empty chat; History lists both, the older one marked "earlier"; repeat in the novel view.
  - E8-P1 (PC, CDP): a hosted page from the scratch prod server shows no Iris button with Iris on; the synthetic desktop profile shows it.
  - Still owed from UI-1/UI-2 per `Agents/Findings-2026-12-23-note9-owed-rows.md`: the N4 sprite/status-image part and E2b-DEV1 (500 side chats); both lack an allowed seeding route.
- Process incident: coder C1 ran an offline frozen-lockfile `pnpm install` through the worktree's `node_modules` junction, which updated the shared main-checkout `node_modules` to the origin/main lockfile (svelte 5.61.1). The Monaco `_patch__` link and `patchedDependencies` were checked intact afterwards.
- Follow-up: #2786 (side chats on pages without Utility).

## Next
- Lane A merges and removes the worktree. Device rows above can share a Note 9 run.

- Re-check after Gate 2: [EDITORIAL] (`gate/g2-recheck.md`); its wiki finding N1 (Read app data starts on for the Settings toggle) fixed by the orchestrator, docs only.
