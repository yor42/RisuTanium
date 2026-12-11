# Stage handoff #1760

- Completed: PR for `claude/1760` (docs only): `Agents/Tools/device/README.md` (new section "Heap source for MEASURE probes and device rows"), `Agents/Findings-2026-12-11-1760-heap-source.md`, `Agents/mc/1760.md`, this file.
- Decisions: MC-10520 (CDP heap-read with `--gc` plus sandbox PSS median; `performance.memory` unusable). Guard and brief template unchanged: the forward and meminfo forms are already allowed and no new form is named.
- Tests: no code changed; no test run. Device proof: phone 2 `2ac80128013f7ece`, lease `r1760`, rows R0-R5, raw in scratch `%TEMP%\risu-1760\run\result.md`.
- Unresolved: `smaps_rollup` stays refused by the guard (a guard change would be a separate ticket); the dispatch `t1760-dev1` is recorded `failed` in controller state because `finish` ran without `--status`; peak sampling during a run is still the row's job (loop of `heap-read.mjs` or `pss-sampler.ps1`).
- Next stage: none. Rows owing a heap number (#1673 T5-D3, #1634 stage rows, #1715) follow the README recipe when next run.
