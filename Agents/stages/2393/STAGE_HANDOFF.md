# Stage handoff #2393 (Scheduled runs switch, runner status line, run-outcome toasts)

- Branch `claude/schedswitch`, one PR, `Closes #2393`, `Refs #2150`. Rebased on origin/main after #2346 (Run now, PR #2417) merged; no conflicts.
- Decisions: MC-14040..14049 in `Agents/mc/schedswitch.md` (each with a Kind line). Plan `PLAN-r2.md` + `AMEND.md`; Gate 1 `g1-r1.md` [REJECT] -> `g1-r2.md` [EDITORIAL]; Gate 2 `g2-r1.md` (opus-reviewer) [EDITORIAL], F1 copy, F2 test and the cancel revert applied.

## What changed

- `scheduleRunnerStatus.ts` (new): the runner status as its own seam; a status subscriber is not a report taker.
- `runNotices.ts` (new) + `App.svelte`: one app-wide listener. It toasts `failed`/`skipped`/`missed` outcomes, `prepare-refused` (key, connection, too-large, conversation, generic groups) and `clock-changed`. It debounces (400 ms, 2 s cap), summarises from 3 notices, holds notices while hidden and posts them on return, and stays silent for `failed: stopped`.
- `ScheduledRunsSection.svelte`: a live switch with a per-platform confirm on ON (none on OFF; Cancel reverts the box). The status line shows only when the switch is on, the runner is not running and the page is not read-only. The old locked note is removed.
- `runCopy.ts` + `en.ts` and the 7 locales: the new copy (`failNativeRefused`, outcome/refusal/clock texts and summaries, runner status texts, switch confirms).

## Tests

- Red before green: `red.txt` in the session scratch. The App listener, switch confirm and status rows fail on unchanged code.
- After the final rebase: targeted vitest over schedules, android, Setting, lang and the App listener, plus svelte-check (results in the PR).

## Device (Note 9 phone 2, debug APK from 39b6d1d70, same app code; synthetic data)

Run 1 (rows R0-R7) and run 2 (toast observer over CDP; rows S0, T1-T4, W0-W2; Wi-Fi window by the maintainer's hand, MC-14049):

| Row | Result |
|---|---|
| Confirm on ON (Android text), Cancel leaves it off, OFF has no dialog, no locked note | PASS (run 1 R1; Korean confirm shown, R7) |
| Status line hidden once running | PASS (run 1 R1, run 2 S0) |
| Refusal toast: http connection | PASS (run 2 T4: "This connection can't be used for scheduled runs / Synthetic run H" at save) |
| Native-owned outcome with the page hidden (D1) | PASS (run 2 W1: "Scheduled run failed / Synthetic run J" at return) |
| No repeat toast after kill and relaunch | PASS, weak (run 2 T3: observer attached 2.9 s after start) |
| Switch off in flight: no toast | PASS by shape (run 1 R6), see #2424 |
| Outcome in front (DV-1 shape), offline (F) and online (K) | FAIL, engine defect #2424: the page's own reconcile revokes a claimed Once run, which ends `failed: stopped` and is silent by design. Re-check after #2424 merges. |
| DV-2, DV-5, DV-6, D3, D4 | NOT RUN (need a successful reply; the native path refuses http; D4 is a soft perf row) |

Device results (this folder): `device-run1.md`, `device-run2.md`. Investigations: `inv-1.md`, `deep-1.md` (the root cause of #2424).

## Leftovers

- #2424: engine defect (Once page runs killed in flight; no in-front outcome toast). After it merges, re-run the in-front outcome row on a Note 9.
- Scope cut in MC-14043: intake-held and sync-owed stay console-only; follow-up #2426.
- Gate 2 improvement 2: the busy half of the switch's refresh gate is untested (mutant X4 survived).
- Coder mutant M32: a redundant inner try/catch in `nameOf` (survivor, harmless).
- Gate 2 improvement 3: a possible `mb-1` spacing gap under the switch when no status line shows; not judged on device.
- Governance (maintainer, 2026-12-20): let agents switch Wi-Fi on for declared Wi-Fi windows. The guard refuses `svc wifi enable` (DZ-8); lane A owns the guard and live-checks change.

## Next stage

None for #2393 after merge. #2424 is its own ticket.
