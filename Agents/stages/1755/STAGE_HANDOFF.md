# Stage handoff: #1755 (G4, persisted V8 code cache sizing) and #1756 (G5, first-call parse attribution)

One PR, docs only, branch `claude/1755-1756`. Closes #1755 and closes #1756 (both delivered). Parent #282 stays open.

## Completed
- `Agents/Findings-2026-12-11-1755-1756-parse-attribution-and-code-cache.md` (the deliverable).
- Device run: Note 9 phone 2, lease `r1756-g5` (released clean by the helper `end`, census equal to baseline), dispatch 1756-dev2; raw files in `%TEMP%\risu-1756\run\`.

## Decisions and findings that carry forward
- Parse and compile events carry no function name or URL; attribution works through the V8 CPU-profiler trace categories and source maps of a rebuild of main `340202b1d` (all 280 module URLs match the installed APK). The profiler inflates the entry task about 30% and cuts pre-parses 1666 to 47: shares carry, absolute times do not.
- Largest single-site items in the entry task: `new Intl.NumberFormat()` in `createKeepAliveConsumer` (33-44 ms profiled, Android only), the bundled skills registry parsing ten `SKILL.md` with `yaml` and `Sha256` at import (47 ms), svelte mount, core-js probes. markdown-it plus linkify-it is about 13 ms: not the lever.
- A persisted V8 code cache is not working for the intercepted asset responses on the device today (no hit in any start) and probably cannot with a header change; not recommended to build. No `AskUserQuestion` was needed: nothing here changes a persisted kind.

## Not done / next stage
- Proposed, not filed: G5a (lazy `Intl.NumberFormat`), G5b (lazy bundled skills registry), G5c (per-module top-level timing in a MEASURE build to split the 59 ms `database.svelte` block), G5d (markdown-it lazy init, only bundled with another), G4a (device probe of the code-cache premise; route C service worker needs the maintainer because it would be a new persisted store). Each next stage starts only after the maintainer is asked (MC-3621, MC-3622).
- Unprofiled A/B of any G5 change on a Note 9 is the acceptance evidence for it; the profiled numbers are upper bounds.

## Tests
None (docs only). `doc-verifier` check: see the PR body.
