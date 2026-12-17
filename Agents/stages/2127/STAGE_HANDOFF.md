# #2127 stage handoff: Lua long-task attribution, Note 9 (2026-12-17)

Docs only; branch `claude/lua2127` from origin/main `075ba2e54`. PR: `Refs #1651, refs #1717`, `Closes #2127`.

## Completed
- Stage A of `Agents/stages/1651/SIZING.md`: the owed #1803 `timeline()` Note 9 row, with controls. Result and decision input: `Agents/Findings-2026-12-17-lua-longtask-attribution.md`; per-send derived values: `Agents/stages/2127/evidence/per-send.csv`; MC entries: `Agents/mc/2127.md` (MC-12410..12413, block MC-12410..12419; 12414-12419 unused).
- Headline (MEASURED, one synthetic fixture, Note 9 phone 2, MEASURE build `01ae0f6c1`): one long task of 936-1,067 ms per heavy send (n=12; 3 at or above 1,000 ms) that contains all four `onInput` runs back to back (75-80 % of the task, 0-2 ms between runs); without scripts 112-143 ms (n=4); light script 124-177 ms (n=3); streaming-phase tasks at most 158 ms.
- Recommendation recorded, not decided: open a yield/batching ticket for the trigger-Lua `onInput` chain; do not run #1717 for these tasks; #1651 stays deferred.

## Decisions and mechanisms
- Condition C (400-byte-chunk mock) fits one send in the 4,000-entry ring; condition S (4-byte chunks) is ring-truncated and kept for the streaming phase (MC-12412). Polled-timeline attempts are void.
- No APK built: the #2125 session's MEASURE APK of `01ae0f6c1` was reused (MC-12411). New synthetic fixture, generator not committed (MC-12413).

## Changed files
`Agents/Findings-2026-12-17-lua-longtask-attribution.md`, `Agents/mc/2127.md`, `Agents/stages/2127/STAGE_HANDOFF.md`, `Agents/stages/2127/evidence/per-send.csv`. No application, Rust, Kotlin or CI file; CI skips these paths and no CI-covered file imports them.

## Tests
No code changed. `update-decision-index.ps1 -Check`: current, 4 pending (this PR's). Gate 2: fresh `doc-verifier` (report `%TEMP%/risu-b715/lua2127/gate2/verdict.md`): first pass `revise` (nine corrections: true medians, recorded-Lua share, ring count, temperature, adbg exit wording, which launches were switched, engine:create position, two wordings), all applied and re-checked `pass`; the generator decoder check on the 400 texts is reported by the tooling agent and was not re-verified from run files.

## Unresolved, for the next stage (starts only when the maintainer asks, MC-3622)
- Scratch tooling stays in `%TEMP%\risu-b715\lua2127\tools\` (`gen-fixture.mjs`, `mock-llm.mjs`, `row-driver.mjs` with its v1-v3 variants, `analyze.mjs`); raw jsonl under `...\run\`. If a follow-up needs them, commit them under `Agents/Tools/` in that ticket.
- Not run: CPU profile of the long task; one-script heavy card; HEAVY1462 itself; real provider; second long task of the earlier HEAVY1462 runs (still unattributed).
- Maintainer questions still open from SIZING: Q1 (#1717), Q3 (yield ticket).
- Phone 2 was released clean (helper `end`); phone 1 was never used. No leftover on the device.
