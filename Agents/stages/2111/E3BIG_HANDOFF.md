# #2111 stage handoff: E3 400k Fold 7 findings (branch `claude/e3big`)

Refs #2111 (no closing keyword: the maintainer owns closure). Docs only; no application code, no device touched. Base `origin/main` `8b8335347`.

## Completed

- `Agents/Findings-2026-12-18-2111-e3-400k-fold7.md`: the maintainer's Fold 7 run of the 450,000-entry synthetic `.rtb` (41,110,218,419 B), read from the raw files copied unchanged to `Agents/stages/2111/evidence/e3-400k-fold7/` (`restore-timing.jsonl`, which holds two runs: only `mxskwtyn-alduak` is analysed; `restore-profile.json`; `derive.mjs` and its `derive-output.json`).
- `Agents/mc/e3big.md`: MC-13090 to MC-13093.

## Reading (MEASURED unless marked)

- 905.3 s, 400,000 entries copied, 441.8 files/s (about 786 files/s counting only entries made while visible). The header says 400,000 because the earlier 50k run had already written the first 50,000 assets (INFERRED, strong: first 4.56 GB of both files identical, plan skips present hash-named assets).
- Page hidden 82.5 to 497.0 s (414.6 s; the maintainer: another app took focus). 29 to 41 files/s over it (19 to 27x slower), 3 to 5x slower in its first minute, then about 355 s with no progress: one 354.8 s source read, no native row for 356 s, no tick row for 377 s (INFERRED: page suspended; the cause and layer are unmeasured; not attributable to source or write side).
- Visible per-slice read 0.11 to 0.28 ms to file offset 41 GB: PLAN 2.4 "at or below the Note 9's" branch holds. After resume page-side costs returned to the start values, then every stage drifted up together (CRC 2.4x late): a common factor, no visible count term (one reset experiment). flightWait was 8 events, 0.7 s, not zero.
- Untested: real library content mix, whether the original run had hidden periods (the maintainer reported screen on and app in front), temperature, a second run, this run's source route and folder, whether the variant was cleared between runs.

## Gate 2

Fresh `doc-verifier` (dispatch `e3big-g2`): 62 claims, 47 verified, 15 corrections, all applied (findings section 9).

## Unresolved and next stage

1. The maintainer decides whether a second visible run (hand-back line: source folder and route, variant cleared or not) or any follow-up in findings section 8 is wanted. Proposals only; no ticket was created. Nothing starts without the maintainer.
2. #2111 stays open.
3. The 450k fixture under `%TEMP%\risu-b715\e3kit\fixture450` is still scratch (about 38 GiB).
