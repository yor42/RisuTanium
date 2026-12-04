# #1267 stage S1 handoff: bundled skill registry and Iris move

PR: from `claude/1267-s1`, `Refs #1267`. Plan: `Agents/stages/1267/PLAN.md` section 4, Amendment 2 (4.1, 4.2, 4.4), checklist G2.

## Done
- 7 Iris skills moved to `src/ts/skills/bundled/<name>/SKILL.md` (frontmatter added, LF); `.gitattributes` rule `src/ts/skills/bundled/** text eol=lf`.
- New `src/ts/skills/frontmatter.ts` (splitter, yaml 2.9.1, named refusals, `composeSkillFile` writer seam) and `src/ts/skills/registry.ts` (`bundledFor`, `skillContentHash` over `Sha256` from `assetHash.ts`).
- `irisSkills.ts` is a thin view; `irisSkills.test.ts` and `irisCbsReference.test.ts` follow the new paths (writer mode writes frontmatter + body).
- Tests: `src/ts/skills/tests/{registry.golden,frontmatter}.test.ts` (T25-T28, T26+).

## Evidence
- Targeted run (skills, iris skills/prompt/golden/cbs tests, localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, InstructionSources): 12 files, 460 tests passed. Coder's wider `src/ts/skills src/ts/iris` run: 410 of 411; `irisScriptGraph.test.ts` T25 timed out at the 120 s limit in the combined run and passed alone (unrelated to this change).
- Mutants run by the session, all killed: M21 (hash over raw CRLF), M34 (audience), M43 (yaml errors ignored), M44 (raw description); the coder killed M22.
- Bundle size effect of static yaml in the registry chunk: TODO(evidence), not measured.

## Next stage
S2 (config record, resolver) per PLAN.md; it imports nothing from S1 beyond `bundledFor` for the Iris-audience `missing` rule.

## Unresolved
None for S1. No device rows.
