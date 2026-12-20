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

## Device (Note 9 phone 2; synthetic data)

Run 1 (rows R0-R7) and run 2 (toast observer over CDP; rows S0, T1-T4, W0-W2; Wi-Fi window by the maintainer's hand, MC-14049):

| Row | Result |
|---|---|
| Confirm on ON (Android text), Cancel leaves it off, OFF has no dialog, no locked note | PASS (run 1 R1; Korean confirm shown, R7) |
| Status line hidden once running | PASS (run 1 R1, run 2 S0) |
| Refusal toast: http connection | PASS (run 2 T4: "This connection can't be used for scheduled runs / Synthetic run H" at save) |
| Native-owned outcome with the page hidden (D1) | PASS (run 2 W1: "Scheduled run failed / Synthetic run J" at return) |
| No repeat toast after kill and relaunch | PASS, weak (run 2 T3: observer attached 2.9 s after start) |
| Switch off in flight: no toast | PASS (run 5 V2: run Q ended `Last: failed`, no toast) |
| Outcome in front (DV-1 shape), offline | PASS (run 5 V1, after #2424 merged: "Scheduled run failed / Synthetic run P") |
| Outcome in front (DV-1 shape), online | PASS (run 6 V3, phone joined the network: "Scheduled run failed / Synthetic run R" 81 s after the slot) |
| Switch back ON reads ON | Run 5: FAIL, the box read off for 8 to 15 s after YES (host read before the switch was sent). Fixed in `ade163fd9`; run 6 L1: checked at 3, 6 and 12 s (still off at 1 s) |
| DV-2, DV-5, DV-6, D3, D4 | NOT RUN (need a successful reply; the native path refuses http; D4 is a soft perf row) |

Runs 5 and 6 used debug APKs from `fec895518` and `9b3fd8401` (the switch re-read fix).

Device results (this folder): `device-run1.md`, `device-run2.md`, `device-run5.md`, `device-run6.md` (runs 3 and 4 stopped at install, signer mismatch; the maintainer then allowed the uninstall on phone 2, MC-3874). Investigations: `inv-lag.md` (switch re-read lag), `g2-lag.md` (its review, ACCEPT). Investigations: `inv-1.md`, `deep-1.md` (the root cause of #2424).

## Leftovers

- #2424: fixed by PR #2434 (merged); the in-front outcome rows passed after it.
- Run 6 L1 caveat: run Q had already failed offline before the OFF tap, so the re-ON was checked after an OFF with no run in flight; the re-read path is the same. A brief unchecked flash (about 1 s) remains until the sync lands.
- Run 6 incident: a stray tap on the Terms of Service link opened the system "Open with" chooser before V3; nothing chosen, Back once. V3 ran after it, unaffected.
- Wi-Fi window: turning Wi-Fi on does not join a network by itself; the maintainer had to pick the network by hand.
- Scope cut in MC-14043: intake-held and sync-owed stay console-only; follow-up #2426.
- Gate 2 improvement 2: the busy half of the switch's refresh gate is untested (mutant X4 survived).
- Coder mutant M32: a redundant inner try/catch in `nameOf` (survivor, harmless).
- Gate 2 improvement 3: a possible `mb-1` spacing gap under the switch when no status line shows; not judged on device.
- Governance (maintainer, 2026-12-20): let agents switch Wi-Fi on for declared Wi-Fi windows. The guard refuses `svc wifi enable` (DZ-8); lane A owns the guard and live-checks change.

## Next stage

None for #2393 after merge. #2424 is its own ticket.
