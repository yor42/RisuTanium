# #2865 stage handoff (2026-12-24)

One stage, one PR (branch `claude/mkvattach`, base fe7c041d2). Decisions: MC-16160, MC-16161 (`Agents/mc/mkvattach.md`).

- Changed: `multisend.ts` (mkv case; picker-path warning, reported before processing), `attachFiles.ts` (mkv in `chatFileExts`), `inlays.ts` (`video/x-matroska`), `util.ts` (`PickOptions.onFiltered`), tests.
- Tests: targeted vitest runs green; regression cases red before the change; mutants caught. `pnpm check`, full suite and build left to CI.
- Gate 2: round 1 [REJECT] (warning lost when another picked file throws), round 2 [APPROVE].
- Unresolved: no native device or WebView check; provider acceptance of MKV untested (accepted limits).
- Next: lane A merges on green CI and removes the worktree.
