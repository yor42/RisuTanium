# Stage handoff: RapidCBS S2 (#2812), experimental setting, persistence and backup rules

- Deliverable: PR from `claude/rcbs2` (Closes #2812, Refs #2725). Base origin/main 286b3e12a. Tier 2, critical contract save-format.
- Seeded from `DESIGN.md` (v8, S2 section) and `STAGE_HANDOFF.md`; rulings MC-15703, MC-15704, MC-15707 (Agents/mc/rcbssize.md, Kind: product ruling). No new maintainer decision was needed, so no MC id from block 15800..15809 is used and there is no `Agents/mc/rcbs2.md`.

## What changed
- `Database.rapidCbsEngine?: boolean` (database.svelte.ts), with no `prepareDatabase` default: absent means off, no migration (MC-350).
- Row `adv.exp.rapidCbs` (advancedSettingsData.ts, condition `useExperimental === true`, Help with the flask icon) and `plain('adv.exp.rapidCbs')` in the shell section `adv.experimental` (MC-15703). It binds the field through `bindKey`; there is no `setValue`.
- `.bin`: `delete plain.rapidCbsEngine` in `exportCopyOf` beside `irisEnabled`, silently (MC-15704). `exportCopyOf` is the only `.bin` encoder input, so every `.bin` writer (local, partial, this-tab and the native writer) leaves the key out.
- The settings-only `.rtb`: no edit. `SETTINGS_FIELDS` is an allowlist, and an unknown key is dropped on write and on read. A full `.rtb` and fork-to-fork sync carry the key, like `irisEnabled`.
- Copy: en.ts `rapidCbsEngine` "RapidCBS engine (experimental)" and `help.rapidCbsEngine`, which holds a Markdown link to `https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md` (MC-15707). The translator wrote the 7 locales (MC-058).
- Tests:
  - new advancedRapidCbsRow.test.ts (T5c, T5d);
  - new databaseRapidCbsDefault.test.ts (T5a);
  - T6a appended to exportIrisHistory.svelte.test.ts;
  - T6b appended to binImportAssistants.svelte.test.ts;
  - new rtb/settingsExcludesRapidCbs.test.ts (T7a);
  - new rtb/rtbRapidCbsRoundTrip.test.ts (T7b);
  - localeParity (T8).

## Architectural decisions (orchestrator, design choices)
- F4: S2 adds no "effective on" predicate. The S3 plan defines one (`isRcbsEffective`), so the single predicate lives in S3, and T5b moves there. In S2 the gate is enforced at the row, and mutants M6d and M6e kill it.
- C1: the row's `setValue` -> loader `sync()` call is not in S2. DESIGN puts it in S3 when S2 lands first, but S3 plan v1 declines it and proposes S4. **Lane A records which stage owns it.** T5c's "no setValue" assertion is an S2 fact that the owning stage updates.
- The help link is an absolute GitHub URL, because the sanitizer blanks a relative href. It returns 404 until S3 creates `THIRD_PARTY_NOTICES.md` at the repository root. If S3 picks another path, the help texts and T5d change together.

## Gates (records in `gate/s2-*.md`)
- Plan: designer, `s2-plan-v1.md`.
- Gate 1: fresh opus-reviewer, [EDITORIAL] with F1-F4 (`s2-gate1-r1.md`). The dispositions were applied to the coder brief (`s2-gate1-dispositions.md`). The copy advisories were adopted.
- Implementation: sonnet-coder (`s2-code-r1.md`), then the translator.
- Gate 2: fresh opus-reviewer, [EDITORIAL] (`s2-gate2-r1.md`). The two working-copy line-ending findings (mixed endings in 3 new tests, a dropped final newline) were fixed by the orchestrator before commit. The committed blobs are LF either way.

## Test results
- Targeted, orchestrator run: 24 files, 464 tests passed (`node node_modules/vitest/vitest.mjs run src/lang` plus the S2 test files, advancedShellSettingsData and settingsSearch).
- `pnpm check`: 0 errors (coder run, before the locales; the locale edits are string additions).
- Red-before-green: T6a fails on unmodified `exportCopyOf`.
- Mutants, run in scratch only:
  - killed by the coder: M6a, M6d, M6e, M24, M25, M-L (en);
  - killed by the Gate 2 reviewer: M-L (ko), M24, M25, a loose row condition and default-false-on-load.

## Unresolved / owed
- No device rows: S2 has no runtime effect until S3/S4 (I1).
- C1 ownership (above) is for lane A.
- The S3 session must keep `THIRD_PARTY_NOTICES.md` at the repository root (T5d pins the URL).

## Next
- Lane A merges on green CI at the reviewed head. S4 depends on S1 and S3, and on S2 for the live switch.
