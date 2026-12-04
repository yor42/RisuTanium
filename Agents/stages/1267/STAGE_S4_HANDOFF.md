# #1267 stage S4 handoff: run index, read_skill, capability row

PR from `claude/1267-s4`, `Refs #1267`. Plan: `Agents/stages/1267/PLAN.md` section 5, I6, I13, T8, T9, M16-M19, M24, K3, K5 and T49. MC entry: `Agents/mc/1267-s4.md` (MC-7620; 7621-7629 unused).

## Done
- New `src/ts/process/utility/library/runSkills.ts`:
  - `runSkillCandidates(workspaceId)` lists the bound workspace's references that resolve `ok` or `updated` and are not repeats. It reads config and records only, never an asset. A bundled reference resolves only against workspace-audience skills, so an Iris skill is never a candidate.
  - Labels are qualified (`bundled:<name>`, `user:<name>`) when two candidates share a name (MC-7219).
  - `runInstructionToggles(workspaceId)` reads the two toggles; both are on when the config is absent or unreadable.
  - `resolveRunSkill(candidates, name)` answers one skill, `not-found` or `ambiguous`.
- `mcp/toolCapability.ts`: `read_skill` is class `read` on `internal:workspace` (K3). toolPermission.ts and toolAuthorize.ts are unchanged.
- `mcp/workspaceclient.ts`:
  - `READ_SKILL_TOOL` sits outside `WORKSPACE_TOOLS`, so stored steps do not treat it as a file tool.
  - `readSkillTool` re-reads the candidates at call time and returns SKILL.md by default. Paths are normalized by paths.ts, and output is cut to 64 KiB of UTF-8. Every read failure comes back as an `{error, code}` answer.
  - `libraryRead` is imported lazily: a static import pulled the app store into suites that mock globalApi.
- `utility/advertisedFor.ts`: `read_skill` is added only with a bound workspace and at least one candidate.
- `workspace/instructionSources.ts`: the library skill block comes after the workspace skill index, inside the 48 KiB cap. The `agentsMd` and `workspaceSkills` toggles skip their files entirely. Existing callers are unchanged.
- `utilityConversation.svelte.ts`: the run owner computes the candidates once, before the tool set is fixed, and passes them to `advertisedFor` and to the instructions. At run end it calls `clearLibraryReadMemo()` (S3b E3).
- No en.ts keys: the tool text is model-facing.

## Evidence
- Tests:
  - new `library/tests/runSkills.svelte.test.ts` (T8, candidate filtering, toggles, resolution);
  - new `mcp/tests/readSkillTool.svelte.test.ts` (T9, with a real zip through the app store mock);
  - `toolCapability.test.ts` (TS-5 now includes `read_skill`; it is a read);
  - `toolGateClasses.test.ts` (T49: runs without a dialog, and `denyTools` refuses it by name and by `read`);
  - `advertisedFor.test.ts`;
  - `instructionSources.test.ts` (library block, toggles, cap);
  - `utilityConversation.test.ts` (run wiring, the toggle reaching a run, run-end clear).
- Session run before Gate 2: source-scan set plus mcp, utility, Utility UI, skills and iris: 278 files, 7,825 passed, 3 skipped. svelte-check: 0 errors, 5 existing warnings. Final numbers on the rebased branch are in the PR body.
- Mutants killed:
  - Implementer: M16, M17, M18, M19, M24, toggle ignored, run-end clear removed, capability row removed, truncation removed.
  - Session: U1 (toggles not passed to the run).
  - Reviewer: R1-R5, W1, W4-W6, W8, T1, T2, A1, U2-U4.
- Gate 2 (fresh opus-reviewer, security-boundary): [EDITORIAL], no substantive finding.
  - F1: comment and MC wording corrected; recorded as a limitation below.
  - F2: a run-level toggle test was added (kills U1).
  - F3, F4 and F6 are limitations below.
  - F5 rules that leaving `read_skill` paths out of deny-path matching is a sound reading of MC-7222.

## Known limitations
- F1: if Stop abandons a `read_skill` while its zip is still loading, the read can still store the zip in memory after the run-end clear. The next workspace run's end drops it. The zip is verified and content-addressed, so this costs memory only.
- F3: the bundled leg of `read_skill` (path check, cap) can't be reached today, because T4 ships no workspace-audience bundled skill. Add tests when the first one lands.
- F4: two enabled user skills with the same name both get the label `user:<name>`, so neither can be read (fails closed). Import replaces a same-name record, so only a merged or hand-built list can produce this.
- F6: an AGENTS.md of about 48 KiB can push the library skill list past the cap while `read_skill` stays advertised. The workspace skill index already behaves the same way.
- T2 follow-up (MC-7472, #1265): `list_files` and `search_files` results are not filtered by deny paths. Not fixed here.
- The S5 deny editor hint could say that deny paths cover workspace files, and that `read_skill` or `read` in the tool list blocks library skills (Gate 2 F5 advisory).

## Device rows
None. The plan names no device row for S4.

## Next stage
S5 (screens and locales) per PLAN.md. S5 also calls `clearLibraryReadMemo()` after a Copy. It starts only after the maintainer is asked.
