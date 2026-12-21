# Stage handoff: #2451 S2 (Node always-on, part of #2395)

Branch `claude/nodes2` off `origin/main` `1d237a8b2`. Plan `PLAN.md` with binding amendments `AMEND.md` (Gate 1 r1 [EDITORIAL], `g1-r1.md`). MC entries: `Agents/mc/nodes2.md` (MC-14540..MC-14543).

## What S2 built (page side; the server is unchanged)
- `scheduleStateNode.ts` (loaded on demand only): GET, decide, PUT attempt loop against `/api/schedule/state` with `ifRev` and a fresh `writeId`, 5 re-decides, read-back, 15 s request timeout, Node clear, Stop mark, confirmed-notify seam, `pollNodeState`, closed command gate (`nodeCommandsOpen()` false).
- `scheduleNotices.ts` (pure): displaced reports into `notices` in the same write, cap 8/200, `more`, removal of shown items.
- `scheduleNoticeViewer.ts`: 5 s visible-only poll, show then remove in one write.
- `scheduleState.ts`: dispatch to the Node backend (Tauri path unchanged), `ID_KEYED_MEMBERS` gains `cancels` and `notices`, tolerant kind lookup in the restore clear. Claim port and registry reset their accumulators per attempt, pass `displacedOf` and remove a matching Stop mark. Node boot is viewer-only. `scheduledRuns.outcomesNotKept` in 8 locales.

## For S3a / S4b
- S3a wires `createNodeNoticeNotifier` into `scheduledRun.ts`, reads `cancels` in `noteAttempt`, and compares `restoreGen` for inequality.
- S4b replaces `nodeCommandsOpen()` (MC-14540) and adds the non-holder reason lines.

## Unresolved
- Docker rows are untouched by S2 (no image or signal change).
- POSIX-only rows (S1 Signals, F-D1) run on ubuntu CI only.
- Windows: a non-holder reader can make the holder's rename fail (transient 500); the page re-decides (MC-14541).
- `scheduleIntakeBoot.test.ts` timed out in one cold local run, passing on warm runs; CI is the check.
- D0 lists T1-1, T1-3 and T1-7 as "unchanged rows" without defining them (lane A records note).
