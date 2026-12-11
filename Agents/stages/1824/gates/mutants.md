STATUS: 23 mutants M1..M23 (M6a/M6b, M10a/M10b split: 25 runs counted below)

Baseline unmutated in scratch: 2 files, 74/74 passed.
Method: node scratch script (runmut.cjs) applies each recipe by regex on pristine copies, runs the two test files with the JSON reporter, restores. All recipes applied (no pattern misses). Per-run JSON: json-<id>.json; summary.json holds full failing names.

| mutant | failing count | failing tests | expected | verdict |
|---|---|---|---|---|
| M1 | 40 failing | T-1, T-10, T-11, T-11b, T-13, T-14, T-15, T-15b, T-15c, T-16, T-16b, T-17, T-2, T-3, T-4, T-5, T-8, T-9, T-9b, T-B1, T-B10, T-B11, T-B12, T-B13, T-B2, T-B3, T-B4, T-B5, T-B6, T-B7, T-B8, T-C1, T-C2, T-C3, T-C3b, T-C4 | expected: T-3,T-14,T-B1,T-C1 | KILLED |
| M2 | 1 failing | T-B5 | expected: T-B5 | KILLED |
| M3 | 1 failing | T-B4 | expected: T-B4 | KILLED |
| M4 | 18 failing | T-B1, T-B11, T-B13, T-B2, T-B3, T-B5, T-B6, T-B7, T-B8, T-C1, T-C2, T-C3, T-C3b, T-C4 | expected: T-B1,T-B8 | KILLED |
| M5 | 3 failing | T-10, T-11, T-B3 | expected: T-B3 | KILLED |
| M6a | 1 failing | T-B7 | expected: T-B6,T-B7 | KILLED |
| M6b | 1 failing | T-B7 | expected: T-B7 | KILLED |
| M7 | 13 failing | T-10, T-14, T-15, T-3, T-B1, T-B10, T-B12, T-B13, T-B3, T-B5, T-B7, T-B8, T-C1 | expected: T-C1 | KILLED |
| M8 | 1 failing | T-C2 | expected: T-C2 | KILLED |
| M9 | 2 failing | T-C3, T-C3b | expected: T-C3,T-C3b | KILLED |
| M10a | 1 failing | T-C3b | expected: T-C3b | KILLED |
| M10b | 6 failing | T-10, T-11, T-B13, T-C1, T-C3b, T-C4 | expected: T-10,T-B11,T-B13 | KILLED |
| M11 | 1 failing | T-B5 | expected: T-B5 | KILLED |
| M12 | 21 failing | T-1, T-10, T-11, T-11b, T-13, T-14, T-15, T-15b, T-16, T-16b, T-2, T-4, T-5, T-8, T-9, T-9b, T-B10, T-B11, T-B12, T-B13, T-B8 | expected: T-14,T-B8,T-B12,T-B13,T-10 | KILLED |
| M13 | 1 failing | T-B9 | expected: T-B9 | KILLED |
| M14 | 9 failing | T-B1, T-B13, T-B2, T-B5, T-C2 | expected: T-B1,T-B2 | KILLED |
| M15 | 10 failing | T-B2 | expected: T-B2 | KILLED |
| M16 | 2 failing | T-C3, T-C3b | expected: T-C3 | KILLED |
| M17 | 4 failing | T-10, T-B13, T-B5, T-B6 | expected: T-B5 | KILLED |
| M18 | 1 failing | T-B11 | expected: T-B11 | KILLED |
| M19 | 1 failing | T-C4 | expected: T-C4 | KILLED |
| M20 | 3 failing | T-10, T-B13, T-B6 | expected: T-B6,T-10,T-B13 | KILLED |
| M21 | 1 failing | T-B7 | expected: T-B7 | KILLED |
| M22 | 1 failing | T-B2 | expected: T-B2 undefined-data | KILLED |
| M23 | 2 failing | T-C3b, U-14 | expected: U-14,T-C3b | KILLED |

Killed: 25 of 25 runs. Survived: 0.


Mismatches vs expected killers: none missing (every expected killer failed in each run, except M6a: only T-B7 failed, T-B6 did not; M10b: T-B11 did not fail, others did; M22 killed by the T-B2 undefined-data row). Extra killers are listed in the table (M4, M7, M10b, M12, M14, M16, M17 kill more tests than the recipe predicts). M10a killed only by T-C3b; M23 killed by U-14 and T-C3b (both explicit). Recipe interpretations: M17 = early skip return between the counter increment and the try; M12 = a chunk-running flag gates onTripSync; M10b = hook records nothing, record added in chunk catch and handler-trip branch.
Side-effect check: monaco-editor files newer than start: 0; real node_modules top level changed only .vite-temp (vitest cache); repo root changes are .git and Agents (other sessions). Nothing under C:\Projects\RisuAI edited by this run.
