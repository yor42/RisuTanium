# #1773 STAGE_HANDOFF (2026-12-11)

**Completed:** measurement-only PR (`Closes #1773`; the parent #1715 stays open): `Agents/Findings-2026-12-11-1773-chat-open-path.md`, `Agents/mc/1773.md` (MC-10590), this file. No application code.

**What was learned (nothing decided):** a light probe (no `innerText`) re-measured the heavy-chat open on Note 9 phone 2 (MEASURE build of `7e0535e23`). Cold opens show placeholder rows at 0.7-0.85 s and text at 1.27 s (restored-chat sidebar tap, n = 3) or 1.66 s (from Home, n = 3); warm opens show text at 2.14 s (n = 27) after one 1.7 s click-handler task. #1763's cold 2.43 s did not reproduce (different phone, build and probe; cause not established). Profiled: DOMPurify `sanitize` is 17-18 % of a warm open and 27-33 % of a cold open's second half, with the row parse 29-45 %; Svelte flush 27-37 %; a forced `getAnimations` rescan (`cardAnimationHold`) is 0.42-0.45 s of script in cold opens; Lua is 7-14 % of an open (not 1 %).

**Changed files:** the three documents above only. Raw data stays in `%TEMP%\risu-b715\1773\` (not committed).

**Tests:** none (docs-only; CI skips Markdown and `Agents/**`).

**Unresolved / limits:** `__risuSanitize` counters not read; one phone and one fixture; profiler overhead and probe overhead unmeasured; roles inferred from minified text; `textAt` is a DOM callback time, no pixel check; APK is `7e0535e23`, one chat/parser-touching commit older than main (#1769).

**Proposed follow-up tickets (not filed; the maintainer decides):** (1) read `__risuSanitize` for one cold and one warm open (no code); (2) warm open as many short tasks (code, product-visible placeholders: maintainer ruling); (3) `cardAnimationHold` mount-scan A/B; (4) identify the Lua trigger the open runs (investigator); (5) optional: reconcile #1763's 2.43 s with both probes on one phone and build.

**Device:** phone 2 lease `r1773-n9` released clean by the reset helper's `end` (end census equals the baseline). No device rows owed.

**Next stage:** none scheduled; starts only after the maintainer is asked.
