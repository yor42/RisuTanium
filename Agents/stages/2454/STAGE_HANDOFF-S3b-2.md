# Stage handoff: S3b-2 unattended tool runs (#2609)

Branch `claude/nodes3b2` off origin/main `8a4d4d5ee`; one PR, closes #2609 (refs #2454). Tier 2, critical contracts security-boundary and save-format (runner write allow-list, outbox `tool-outcomes` blob).

## Outcome
- Unattended branch in `decideToolCall` (`src/ts/process/mcp/unattended.ts`): a scheduled run never asks and never auto-approves; calls outside the allowed set are refused with a reason code (P4). Plugin-added providers are never refused by the guard (MC-14640). `folder_delete` is never advertised to a scheduled run.
- Runner loop factory (`schedules/unattendedRun.ts`, `schedTools.ts`): pure-tool gate, header fitting and clipping, between-step token check against the claim's tokens left (P6); failed reasons `rounds`, `cap-tokens`, `tool-errors`. onException deny/skip/notify per MC-14696/14697.
- Runner-key backstop (P1, `server/node/runnerWriteGuard.cjs`): the runner may write only its own keys plus `consent/tool-audit.json` and `consent/folder-undo/`; enforced at the write and remove handlers.
- Outbox: `exception-report` accepted only with needs `tool-outcomes`, zero body. Page intake loads the report module only when the blob carries tools.
- Failed-run report with Undo (P5) and "Undo this reply" (P3, MC-15720): one sticky task notice for all failed runs that changed files; Review opens a dialog listing them, each with Undo and an in-row conflict choice (MC-15721, MC-15723). Up to 20 runs listed; more are counted. Closing the notice ends Undo for the listed runs. Toast host unchanged from base.
- en.ts keys under `scheduledRuns` plus all 7 locales (translator role); localeParity and pluralCounts pass.

## Rulings (`Agents/mc/nodes3b2.md`)
MC-15720 (product), MC-15721 (product), MC-15722 (scope cut, follow-up #2823 "Recent folder changes" list), MC-15723 (product, amends 15721). MC-15724..15729 unused. QA-5 not asked (delegate writes no saved data; Gate 1 confirmed). QS-7 decided by MC-14827.

## Gates
- Gate 1 on `PLAN-S3b-2.md`: r1 [REJECT] (F1-F6), r2 [REJECT] (N1-N2), r3 [EDITORIAL] (applied).
- Gate 2 (opus-reviewer): r1 [REJECT] (S1 pure-tools bypass fixed; S2 asked → MC-15721), r2 [REJECT] (N1 eviction fixed), r3 [REJECT] (N2 queued choice hidden). Three rejects → senior-advisor (`ADVISOR-S3b-2-g2.md`) → maintainer chose one notice with a list (MC-15723).
- Delta plan `PLAN-S3b-2-undo.md`: Gate 1 r1 [REJECT] (F1-F3), r2 [REJECT] (G1: remove a repeated line; applied, no third round since the fix only deletes a line).
- Gate 2 u1 [EDITORIAL] (`g2-s3b2-u1.md`); E1-E3 fixed and independently re-checked.
- Mutants (scratch copies): 113 run, 107 killed, 3 more killed by remediation, M19/M31/M32 accepted as equivalent (unreachable behind assetKeyFromHex and the earlier 400). Undo-list mutants M6, M6b, M16 killed.

## Tests
Targeted vitest over the touched schedule, mcp, storage, lang and Utility tests; `pnpm check` 0 errors (9 pre-existing warnings). `scheduledRunBootNative` is load-flaky locally (21/21 solo, twice). Full suite is PR CI.

## Known limitations (also in the PR body)
- A workspace folder that is off or missing at run start leaves the run without file tools, unannounced (the `folder` member is not emitted).
- On Node, Undo for failed runs lives in the page; a reload or closed tab ends it like closing the notice. The change log keeps copies until eviction; #2823 lists them.
- A notice posted the moment the page is hidden is not announced to a screen reader.
- Two newer task toasts collapse the notice behind "+1"; it stays reachable.
- A retried refused-only attempt roughly doubles the refusal count.
- Fixture deviations: T3b-35(a) builds the header with the real toolsMember; T3b-27 "near limit" is proven at fitHeader level only.

## Owed
- C11 PC native row (scheduled run with tools on the PC Tauri profile, synthetic data): not run; owed, not faked.

## Next stage
S4b (#2455) after S3b-2, W2b, M2 and FF-conv merge, per `STAGE_HANDOFF.md`. #2823 is independent. Read this file, the plan files and the repository; not transcripts.
