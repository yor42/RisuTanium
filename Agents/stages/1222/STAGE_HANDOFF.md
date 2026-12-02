# #1222 stage handoff

PR: claude/1222-vector-equality (Closes #1222). Tier 1, tests and docs only; no application code changed.

## Decisions
- Equality guards use the real `runRtbExportGuarded` into the real `finishRtbRestore`, asserted straight after restore (before any boot sweep).
- The `.bin` pin documents the decided behaviour (vector prefix untouched by import); it is not an equality test.
- Spec 3.3 now describes the shipped design and closes open question 4; it points to MC-4390..MC-4394 and MC-6930..MC-6933.
- No new MC entry.

## Files
- New: `src/ts/drive/tests/rtb/vectorFixtures.ts`, `vectorsEquality.test.ts`, `vectorsEqualityStores.test.ts`, `src/ts/drive/tests/vectorsBinPin.svelte.test.ts`.
- Edited: `docs/design/chromemory-spec.md`.

## Tests
- New: 17/17 (7 memory, 6 Tauri windows/android + Node store, 4 `.bin` pin). Neighbours (vectorsSection, rtbExport, rtbRestoreFinish, exportChroMemory): 128 green with the new files.
- Source-scan set (80 files, 1342 tests): green. svelte-check: 0 errors.

## Mutants (scratch copy outside the tree)
| Mutant | Caught by |
|---|---|
| a trim one byte in side-value decode | round trip, sealed, bound record, foreign survives (memory), all three stores |
| b drop unknown sibling key in vectorRecords | round trip, sealed, foreign survives (memory), whole-world on all three stores |
| c clear deletes foreign folders again | foreign-survives and damaged-next-to-newer (memory), foreign on Tauri windows/android and Node |
| d record cap minus one | bound record, adapter/cache agreement, whole-world on all three stores |
| e conditional write or delete | nearly all restore tests |

## Limits
- Tauri fake and Node server prove commands and key rules, not native file-system behaviour.
- The `.bin` pin was not mutation-checked (Gate 2 note).
- Divergences found: none.

## Next
Lane A merges. Optional follow-ups for the maintainer: frozen v1 head/chunk and `.rtb` goldens; whether a `.bin` import should clear vector folders at once instead of at the boot sweep.
