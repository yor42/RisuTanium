# #1114: classic delete of a non-active preset moved the active index 2 to 0 (DQ-R12 D1)

Read-only investigation, 2026-12-01, ticket session for #1114 (`Refs #1114` only). Base: origin/main `7d2ac6a37`. No application code, test or locale was changed. Agents/** is not CI-covered, so this PR runs no CI.

## Verdict

**Upstream behaviour, not new in #148 B1a.** The classic remove has always switched to preset 0, removed the slot and reloaded preset 0, whichever preset was removed. B1a only wrapped that sequence with the keep-copy step and left the three `changeToPreset` lines as they were. Studio's delete is the part that is new (commit `1033287c6`, "Stage a of #710", with B1a's keep step): it keeps the active preset when a non-active one goes. So the two delete paths now disagree, and the disagreement is deliberate on Studio's side.

## Evidence

(1) Upstream. Local ref `upstream/main` (`edcd687e2`, 2026-11-28; read with `git show`, nothing fetched from RisuAI/Realm services), `src/lib/Setting/botpreset.svelte`, the remove handler: `changeToPreset(0)` (line 252), `botPresets.splice(i, 1)`, `DBState.db.botPresets = botPresets`, `changeToPreset(0, false)` (line 256), with no check of whether `i` is the active index. `changeToPreset` (`src/ts/storage/database.svelte.ts:2628-2637`) sets `db.botPresetsId = id` unconditionally. So deleting any non-active preset in upstream's classic list ends with `botPresetsId === 0`. The 2023 commit `96ad8b493` (kwaroran, "removing index 0 presets overides next preset") added the `changeToPreset(0, false)` reload; that is where the reset-to-first sequence comes from.

(2) B1a. Pre-B1a classic handler (`git show 99c16aad3^1:src/lib/Setting/botpreset.svelte`, lines 316-325): `changeToPreset(0)`, `splice(targetIndex, 1)`, `changeToPreset(0, false)`, the same three calls and the same end state. B1a (`d07149906`, PR #1099) rewrote the handler into `removePreset` and moved the three calls into `remove` (`src/lib/Setting/botpreset.svelte:97-101`), run after the confirm and the kept copy. Behaviour on the active index is unchanged: before and after, the index ends at 0. DQ-R12 D1 therefore had no before-build baseline but did not need one; the pre-B1a source gives the same result.

(3) Studio. `deletePresetById` (`src/ts/studio/presetListActions.ts:72`) runs `removeConfirmedPreset` (lines 101-116):
- non-active preset: `removePresetKeepingActive` (`src/ts/storage/presetListOps.ts:70-82`) removes it and, when it lay before the active one, lowers `botPresetsId` by one; the active preset stays the same preset and live settings are not reloaded. Tests L-a4 and L-a5 (`presetListActions.svelte.test.ts`, lines 182 and 191) and the L-a2b reorder cases assert this; the two files' 46 tests pass on this base.
- active preset: classic's sequence (lines 109-113: `changeToPreset(0)`, splice, `changeToPreset(0, false)`), so the active index ends at 0. Agents/Findings-2026-12-01-device-run-dq-r12.md (D1 rows, lines 33 and 37) records index 0 after the Studio active delete, as designed.
The Studio non-active delete in D1 did not record the active index afterwards, so the device run does not show Studio keeping it; the unit tests do.

(4) Classification: **upstream behaviour** (classic path); the Studio non-active path is a deliberate fork-side improvement, not a regression. The reproduction is by reading the identical call sequence on three bases (upstream, pre-B1a, current) plus `changeToPreset`'s unconditional assignment; no scratch run was made because the sequence has no branch that could keep the index.

## If the maintainer wants classic to match Studio (optional)

The product call is the maintainer's. Smallest correction: in `removePreset`'s `remove` (`botpreset.svelte`), when `now.active` is false, call `removePresetKeepingActive(DBState.db, pid)` for an id-bearing preset instead of the three-call sequence (what `presetListActions.ts:116` does). Caveat: `removePresetKeepingActive` needs an id, so the id-less classic preset (`pid === ''`) keeps the old sequence or needs an index variant; a test mirroring L-a5 for classic would go with it. Risk: classic is the upstream-shaped surface and the reset also reloads preset 0's values into live settings, which the keep-active path skips by design.

Recommendation: close as upstream behaviour; open a small ticket only if the maintainer wants classic to keep the active preset.
