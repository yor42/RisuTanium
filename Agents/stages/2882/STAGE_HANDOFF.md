# Stage handoff, #2882 (claude/teardownflake)

- Cause: `ManagerAssistantVoice.svelte` imports `speech/voiceUiEntry` from a mount effect that nothing awaits. A test file that opens the assistant detail can close while that chain (autoRead, segmenter, segmenterProjection) is still loading; Vitest then reports `EnvironmentTeardownError` and the shard fails with every test passed.
- Change (tests only): the five test files that open the assistant detail (`ManagerAssistantDetail.builtin`, `ManagerAssistantFromCharacter`, `ManagerAssistantImages`, `ManagerAssistants`, `tests/ManagerAssistantReadsAppData`) preload that entry in `beforeAll`. No assertion changed.
- Forced reproduction, using a temporary Vitest config that is not committed: delay the transform of `segmenter.ts` by 4 s and `segmenterProjection.ts` by 30 s, hold one extra import open for 12 s from an `afterAll`, and run the file with `ManagerScreen.themeSurface` at `--maxWorkers=1`. Unfixed: builtin 5 errors (the CI count), FromCharacter 11, Images 14, Assistants 35, ReadsAppData 2, all tests passing. Fixed: all five files pass with no errors.
- Normal runs: the five files, 97 tests, passed 3 times at `--maxWorkers=2`.
- Gate 2: adversarial-reviewer, approved, no findings.
- Real app: no harm seen. The section returns after the import if it was closed.
- Next: merge on green CI.
