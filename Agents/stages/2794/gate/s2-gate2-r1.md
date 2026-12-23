[EDITORIAL]

# Gate 2 r1: RapidCBS S2, setting, persistence and backup rules (#2812)

Reviewer: opus-reviewer (fresh; did not write or design this change). Round 1; no rebuttals to answer.

## Summary

The diff meets the save-format contract as ruled (MC-15703, MC-15704, MC-15707; MC-350) and as amended by gate1-dispositions.md. Every named failure scenario was checked against source and, where feasible, by execution:

- the key never reaches a `.bin` (killed mutant M24, which equals the base `exportCopyOf`);
- the settings-only `.rtb` allowlist neither writes nor reads it (killed M25);
- an absent key stays absent on load (killed a default-false variant of M6a);
- mounting the row over a database without the key writes nothing (scratch probe on real `SettingCheck`/`CheckInput` with Svelte 5.61.1);
- an upstream `.bin` import leaves it absent (T6b, both arms);
- a full `.rtb` keeps it (T7b).

There are two EDITORIAL findings, both about line endings. Neither changes the committed bytes the gate cares about, and neither blocks. No SUBSTANTIVE finding, no new-risk hold, no maintainer question.

## Changed contracts and failure scenarios checked

| Contract / scenario | Evidence | Result |
|---|---|---|
| `.bin` export: `rapidCbsEngine` deleted silently in `exportCopyOf` | backuplocal.ts:392-393 (beside `irisEnabled` :391); single caller backuplocal.ts:128 (Grep `exportCopyOf\(`: 1 call + 1 definition). No other production `.bin` encoder: Grep `encodeRisuSave(Legacy)?\(` in src/ts outside tests: only risuSave.ts (definition) and bootstrap.ts:329 (`encodeRisuSaveLegacy({})`) | Holds. Executed: T6a passes. Under M24 (delete removed, i.e. the base function) T6a fails `expected true to be false` on `Object.hasOwn(written,'rapidCbsEngine')`; the written bytes are decoded by the real `decodeRisuSave` (exportIrisHistory.svelte.test.ts:363-367) |
| Key leaks into upstream `.bin` | as above | Not reachable |
| Settings-only `.rtb` carries it or turns the engine on | Key absent from `SETTINGS_FIELDS` (settingsFields.ts:103-112; untouched by the diff); T7a | Holds. Executed: M25 (key added to `IRIS_FIELDS` with rule `bool`) makes all 3 T7a tests fail on assertions (allowlist includes it; records contain it; read sets it), not on setup |
| Absent or non-true field reads on | No reader in S2 (Grep `rapidCbs` in non-test src: only the field, row, shell row, delete and locale strings). Row condition is strict `ctx.db.useExperimental === true` (advancedSettingsData.ts:167), per disposition F1 | Holds. The effective predicate is S3's (disposition F4), so it is not judged here. Executed: loosening the condition to `!!ctx.db.useExperimental` fails T5c (`expected true to be false`, the `'true'` string case) |
| Absent = off, no default, no migration (MC-350) | database.svelte.ts:1129-1130 optional field; `setDatabase` (:810-813) unchanged | Holds. Executed: inserting `data.rapidCbsEngine ??= false` after `prepareDatabase` fails the 3 T5a cases (`hasOwn` true). A stored `false` or `true` is kept (guard rows) |
| Rendering the row writes the key without user action | SettingCheck.svelte:16-32 write-back guard; CheckInput.svelte:20 `check = $bindable()`; Svelte 5.61.1 `bind_checked` (node_modules/svelte/src/internal/client/dom/elements/bindings/input.js:224-243) calls `set(input.checked)` when the bound value is `== null`, but SettingCheck's DB-to-local `$effect` resets `localValue` to `undefined` before the write-back effect first runs | Holds. Executed: scratch probe g2RenderWrite.svelte.test.ts (jsdom) mounts real `SettingCheck` with the real `adv.exp.rapidCbs` item over `{useExperimental:true}`. After `flushSync` plus a 50 ms timer, `Object.hasOwn(db,'rapidCbsEngine')` is false; a click then writes `true`. 1 passed. ShellSettingRow only reads (`changedFromDefault`); no default exists, so no dot |
| Upstream `.bin` import leaves it on | T6b over the real store2 commit path: the precondition `storedDatabase(page).rapidCbsEngine === true` shows the root-field change commits through real dirty tracking; after `loadBin` of a file without the key it is `undefined`. Both arms | Holds (compatibility guard, correctly labelled "passes before and after") |
| Full `.rtb` loses it | T7b: real `runRtbExportGuarded` -> `planRestore` -> `commitRestore` | Holds (compatibility guard, labelled as such) |
| I10: upstream fields unchanged | Diff touches no upstream field; `INERT_SETTING_KEYS` and storeImport carry list untouched | Holds |
| Accepted parity (plan "Invariants", Gate 1 F3): a crafted `.bin` holding `true` keeps it on import; fork-to-fork sync carries it, like `irisEnabled` | MC-15704 "like irisEnabled" | Accepted limitation per the Gate 1 record; not reopened (nothing changed that fires a trigger) |

## Findings

1. EDITORIAL (known-limitation; a fix before staging costs nothing): three new test files have mixed line endings in the working copy.
   - Evidence (byte count of the working copies):
     - src/ts/setting/advancedRapidCbsRow.test.ts: 67 LF, 1 CRLF (line 68).
     - src/ts/drive/tests/rtb/settingsExcludesRapidCbs.test.ts: 49 LF, 1 CRLF (line 50).
     - src/ts/storage/tests/databaseRapidCbsDefault.test.ts: 91 CRLF (lines 10-99 and 119) and 28 LF (lines 1-9 and 100-118).
   - Every modified tracked file is clean: CRLF only, `i/lf w/crlf`, and `git diff --check` exits 0.
   - Consequence: none for the committed blob. `core.autocrlf=true` and no `.gitattributes` rule cover these paths, so `git add` stores LF (git warns that it will replace CRLF). Executed, read-only: for each file, `git hash-object -- <path>` (filters applied, no `-w`) equals `git hash-object --no-filters` of an LF-only copy in scratch (e88e7f59..., 33121c18..., 480a3aff...). The committed blobs are therefore LF-only; nothing was staged. The brief's "no mixed endings" is not met in the working copy.
   - Required change: before staging, rewrite the three files with CRLF throughout, as their tracked siblings are checked out.
2. EDITORIAL (known-limitation): src/ts/drive/tests/exportIrisHistory.svelte.test.ts loses its final newline.
   - Evidence: the base blob ends with LF; the working copy ends with `})` and no newline. The diff shows `\ No newline at end of file` on the `+` side only.
   - Consequence: cosmetic.
   - Required change: end the file with a newline again. binImportAssistants.svelte.test.ts already had no final newline on the base, and it is unchanged at the end.

## Tests: classification and meaning

| Test | Class | Red-on-mutant evidence |
|---|---|---|
| T5a databaseRapidCbsDefault.test.ts (3 absent cases) | reproducer | Mine: the default-false mutant fails all 3. The coder's M6a (`??= true`) also killed (code-r1.md, not re-run) |
| T5a stored false/true | compatibility guard (labelled) | n/a |
| T5c advancedRapidCbsRow.test.ts row test | reproducer | Mine: the loose-condition mutant is killed. The coder's M6d and M6e were killed (not re-run) |
| T5d per-locale link (8 cases) | reproducer | Mine: M-L on ko.ts (link removed, link text kept) fails only the `ko` case (`expected '...' to contain '](https://github.com/yor42/RisuTanium…'`); localeParity stays green under it, as expected. The coder's M-L en was killed |
| T6a exportIrisHistory | reproducer, red on base | Mine: M24 (equal to the base function) fails 1 of 9 |
| T6b binImportAssistants (both arms) | compatibility guard (labelled) | n/a; the precondition assert is present (Advisory 1) |
| T7a settingsExcludesRapidCbs | reproducer for M25 (passes on base, as the plan states) | Mine: M25 fails 3 of 3 |
| T7b rtbRapidCbsRoundTrip | compatibility guard (labelled) | n/a |

No test asserts mocked success as proof of native behaviour. T7b's header says that a pass says nothing about a native writer.

## UI copy (16 strings: 2 keys x 8 locales), ui-copy review questions

Structural checks:
- Q2: keys added only in `help` and top level, next to `automaticCachePoint` in every locale.
- No `{}` interpolation and no CBS tokens. The URL, `\n\n`, "RapidCBS", "GPL-3.0-or-later" and "CBS" are byte-identical in all 8 help strings (Grep).
- localeParity passes. productName passes: no "RisuAI".
- Quoting style follows each file: ja/en unquoted keys, the others quoted.

In context:
- Q4/Q8: the help renders through `Help` -> `alertMd` -> markdown. The sanitizer keeps an https href and sets `_blank` (parser.svelte.ts:182-186), so the Markdown link becomes an anchor. In CJK locales, punctuation directly after `)` does not break link parsing.
- Q1/Q5:
  - The help text is new by ruling (MC-15707).
  - "Some cards may render differently" is a caveat, adopted by the Orchestrator's disposition (Advisory 2, "copy as given"). It describes the recorded MC-15780 Tier C limitation, so no finding.
- Q6: sentence case is used. "CBS" is the established term (en.ts:1576, :1623, :2101). The ko label "(실험적 기능)" matches existing ko labels (ko.ts:1275, :1278).
- Q3/Q9/Q10: one row, one key, no failure path. Nothing is lost.
- Translations were read for meaning and are faithful in all 7 locales. cn and zh-Hant render "cards" as "角色卡", which is correct in context.
- Q7: no test pinned old text (all keys are new).

## Accepted limitations carried (not findings)

- The row has no effect until S3/S4 ship the loader and the engine.
- The help link 404s until S3 creates `THIRD_PARTY_NOTICES.md` at the repository root.
- `setValue` -> `sync()` is S3/S4's (disposition C1); T5c's `setValue` undefined assertion is an S2 fact to update then.

Records: plan-v1.md "Risks", gate1-dispositions.md C1/F4. Checked: no trigger fired, because the diff has no reader and no loader.

## Maintainer questions

None.

## Non-blocking improvements

None.

## Commands and evidence (snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/rcbs2, HEAD 286b3e12a plus the uncommitted diff of 14 modified and 4 untracked files listed by `git status --short`; worktree unchanged by this review, re-checked with `git status --short` and `git diff --stat` = 14 files, 58+/1-)

- `git -C <wt> diff`, `git -C <wt> status --short`, `git -C <wt> diff --check` (exit 0), `git -C <wt> ls-files --eol -- <changed files>` (all `i/lf w/crlf`), `git config core.autocrlf` = true, `core.safecrlf` unset; byte-level CR/LF counts of all 18 changed files (PowerShell ReadAllBytes).
- Targeted run in the worktree: `node node_modules/vitest/vitest.mjs run` with the 6 new/extended files, advancedShellSettingsData.test.ts, settingsSearch.test.ts, `src/lang` and settingsExcludesLastHomeMode.test.ts. Result: 25 files passed, 467 tests passed, exit 0 (vitest 4.1.12).
- `svelte-check --tsconfig ./tsconfig.json` (the `pnpm check` script, run as `node node_modules/svelte-check/bin/svelte-check` with NODE_OPTIONS=--max-old-space-size=8192, no pnpm): `COMPLETED 12995 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. The warnings are existing svelte `state_referenced_locally` warnings and tsconfig "would overwrite input file" notices; none is in a changed file. This run includes the translator's 7 locales, which the coder's run predated.
- Mutants: each in the scratch copy only, run with `node node_modules/vitest/vitest.mjs run <file>`. After each, the scratch file was restored from the worktree and the SHA-256 match was confirmed.
  - M-L ko: killed (1 of 10 fails, the ko case).
  - M24: killed (1 of 9 fails).
  - M25: killed (3 of 3 fail).
  - Loose row condition: killed (T5c).
  - Default-false on load: killed (3 T5a cases).
- Render probe: g2RenderWrite.svelte.test.ts, 1 passed (assertions: key absent after mount; `true` after click).
- Svelte version for `bind_checked`: node_modules/svelte -> .pnpm/svelte@5.61.1 (package.json version 5.61.1), input.js:224-243.

## Artifacts (outside the repository)

- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs2/g2scratch/base/: a copy of the worktree's src, patches and root config. node_modules is a junction to C:/Projects/RisuAI/node_modules, removed with `cmd /c rmdir` at the end (see below). The probe file is src/lib/Setting/Wrappers/g2RenderWrite.svelte.test.ts.
- C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs2/g2-targeted.txt (targeted run log) and g2-check.txt (svelte-check log).
- This report.
