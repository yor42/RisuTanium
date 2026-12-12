# Stage handoff #1801 (and #1814 partial)

- Change: new `src/ts/media/canvasToBlobGuard.test.ts` (test only, no behavior change); `Agents/Findings-2026-12-12-1814-toblob-todataurl-resurvey.md`; `Agents/mc/1801.md` (MC-11340).
- Decision: allowlist is `portraitDisplay.ts` (webp, measured fine in #1800), webp-only asserted.
- Tests: guard test 4 passed; two mutants fail it as intended (see findings).
- Unresolved: #1814's toDataURL large-canvas measurement not run; the PR closes #1801 only.
- Next: none required; #1815 owns `lossyCompression.ts`.
