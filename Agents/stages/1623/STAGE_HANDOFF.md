# #1623 stage handoff: T0a boot phase marks and baseline

PR "Closes #1623". Base origin/main 136dc2554.

- Done: `bootMark` (`src/ts/bootMarks.ts`) and 20 marks under `if (MEASURE)` in `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/database.svelte.ts`, `src/ts/storage/store2/bootDispatch.ts`; real-build guard `src/ts/bootMarks.build.test.ts` (A0; M16 killed); findings `Agents/Findings-2026-12-08-1619-boot-breakdown.md`; MC-9750, MC-9751 in `Agents/mc/1619-t0a.md`.
- Gate 2: [APPROVE] (adversarial-reviewer, report `%TEMP%\risu-1623\g2-report.md`).
- Tests: A0 3/3; `src/ts/storage` plus localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry (596 files passed, 14,804 tests); svelte-check 0 errors.
- Next stages: T1, T2, T5, T6 read the marks from `performance.getEntriesByType('mark')` (`risu:boot:<label>`); baselines are in the findings. T0b starts from the finding that cold and warm marks match within 100 ms, so the cold gap is before the document starts.
- Leftovers: device cells ran on phone 2, not phone 1; the mark heap detail is unusable (quantized); per-phase PSS not taken.
