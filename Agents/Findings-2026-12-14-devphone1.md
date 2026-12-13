# Findings 2026-12-14: device batch devphone1 (#1831 residue, #1761, #1843 B3) on one MEASURE build, Note 9 phone 1

Records only. No application code changed. Refs #1831, #1761, #1843; no closing keyword (lane A closes a tracker by hand). Perf figures are soft (MC-7895); correctness rows bind. Raw run results are in `Agents/stages/devphone1/evidence/`; screenshots and logs stay in `%TEMP%\risu-devphone1\` (not committed).

## Setup

- Build: MEASURE release (`build-apk.ps1 -Kind release -Measure`) of origin/main `8ca3aeb8b`, unsigned sha256 `71F7BE49EDBE66B6984131884F891D06D6BFD64920F52E7A66AE74FEA190F6E9`, built in `.claude/worktrees/apk-devphone1` under the `android-build` lease and heavy slot A (both released after the build). Installed test-signed by `sign-install.ps1`.
- Device: Note 9 phone 1 (`29f3cde9193f7ece`), lease `dp1-n9` (one grant, renewed in the background), reset helper `start` and `end` (end census equal to baseline, released clean, `needsReset false`). Wi-Fi off at the start and end of every run. The Fold 7 and phone 2 were never touched. Synthetic data only. One device-tester dispatch per run.
- Premise check: of the three tickets, almost every row had already run. #1761 part 1 is merged (`Findings-2026-12-11-1761-34s-tasks.md`, named the tasks) and needed no device time. #1831's other rows ran in `Findings-2026-12-11-device-batch3-b1.md`, rounds 2 and 3 of devbatch-1212 (`Findings-2026-12-13-devbatch-round2.md`, `...-round3.md`) and #1762 is closed. What stayed owed was the plain-HTTP row, the #1718 D-2 retest, the #1843 rows (T23, T21, T17) and the 25 h leg. Row text was reworded from current source first (`evidence/row-recipes.md`).

## Verdicts

| Row | Ticket | Verdict | Evidence |
|---|---|---|---|
| #1718 D-2 residue (toast screenshot and notice timing, runaway cards) | #1718 / #1831 | RAN, observations | runA2: RUNAWAY_CHUNK chat open: one 5,199 ms task and the notice at chat open (unnamed form, shown about 10 s); send 1 and 2: no task >= 1 s, no notice, reply, chat +2 each. RUNAWAY_SYNC send 1: one 5,073 ms task, named notice ("RUNAWAY_SYNC's trigger script was stopped because it ran too long."), send 2 clean. OK_CONTROL clean. Screenshots exist (`r1-open-n1.png`, `r2-send1-n1.png`). The old wording "notice about 5 s after send" for CHUNK no longer applies on main (#1824 moved it to chat open). |
| #1798 plain-HTTP Chrome row (sealed export + restore, `aead worker=`) | #1798 / #1831 | NOT RUN: INFEASIBLE | runC: the maintainer ruled a Wi-Fi window on 2026-12-14, but the guard refuses `shell svc wifi enable` on phone 1 (exit 89, DZ-8 network on); no variant tried; Wi-Fi stayed off. Host server answered 200 on both LAN IPs. Also: no source route reads the `aead worker=` note without JS (ring only, `row-recipes.md` row 1). |
| T23 warmth with the mounted-message cap (classic list) | #1843 / #264 | RAN, partial (soft) | runB, classic screen, 3 arms (N30, N300 as the matched control, by the fixture manifest (0 editoutput, editdisplay and Lua scripts; runB does not state it), N10000), 240 s window, 158-159 swipes each. The cap works as designed when driven by a programmatic top/bottom pass: mounted 30 -> 240 at the top, back to 100 at the bottom (N300, N10000); N30 stays 30. During the swipe windows the count stayed constant (30 / 100 / 100) because swipes never reached the top. Long tasks in the 60 s probe: 0 / 0 / 2 (212, 180 ms). CPU s/min only for N10000 (app about 29-32, sandbox about 18-25, two short windows; `dumpsys cpuinfo` is a stale 5 min cache, so N30 and N300 CPU NOT measured). Meminfo only for N10000. Phone was already cool (30-33 C), so the thermal gate was one 30 s step. Not a heat/battery claim. |
| T21 cold chat open, n=5 per character | #1843 / #217 | RAN (soft) | runB: N10000 click to first text 681-716 ms in page (host poll 1,037-1,077 ms), first long task 756-802 ms; N300 465-594 ms (host 721-822 ms), first task 73-80 ms then 397-491 ms. Mounted 30 at first text. Each open follows a Home navigation inside a launch (the app reopens in the last chat), so this is cold process, warm route. |
| T17 25 h asset-sweep leg | #1843 / #214, #261 | NOT RUN (maintainer: skip for now) | Blockers: the lease's reset rules (`pm clear` at every end and for every next holder) wipe the profile, and `assets20k.bin` had 0 sweep candidates in the earlier 2026-12-07 R1 record (`items 0`; not re-read in this batch). Alternative routes were explored (below). |
| T17 alternative: manual "Clean Up Unused Files" on orphans from an interrupted import | #1843 | RAN, PASS (observation) | runD: restore of `assets20k.bin` force-stopped about 4.5 s into "Copy files"; after relaunch `__risuSweepDryRun.orphans()` listed 7,011 assets, all not in the head (2,704,780 B), library of the earlier restore intact; Settings > Backup & Files > Clean Up Unused Files planned "Delete 7011 unused file(s) (about 2.6 MiB)", confirmed, "Deleted 7011 unused file(s)." after about 55 s; `orphans()` 0 afterwards; library (6 characters, a chat) intact. One attempt. It proves the Android store listing, keep-set and delete I/O; it does not prove the 24 h age rule, the 30 s startup trigger or the age record. |
| Age rule and server delete path, host | #1843 | PASS (host) | `node node_modules/vitest/vitest.mjs run` of `sweepRun`, `sweepAgeRecord`, `gcPassAged`, `sweepDryRunMeasure`, `sweepRunNode`: 5 files, 156 tests passed, on this tree (injected clock; `sweepRun` C1 "first pass records, pass 24 h later deletes"; the Node file runs the real `server.cjs`). |
| #1761 part 1 | #1761 | nothing owed | Already merged (`Findings-2026-12-11-1761-34s-tasks.md`). Part 2 (marks proposal) remains a code ticket; no row ran here. |
| #1831 rows T27, T33, S-C, S-E, D1/D2, DV-back1, D4, #1740 | #1831 | not rerun | Answered in `Findings-2026-12-11-device-batch3-b1.md` and round 3 (PASS entries there); this batch does not change them. Still open: plain-HTTP (above), #1718 D-2 (above: residue only), `rtbRestoreCopiedKept` notice not seen (round 3). |

## Per-issue lines (for lane A; I closed nothing)

- #1831: its only owed rows were the plain-HTTP row (NOT RUN: guard refuses Wi-Fi enable) and the #1718 D-2 retest (residue ran, see above). The tracker cannot be closed on the plain-HTTP row unless a guard form for the Wi-Fi window exists or the maintainer drops the phone leg (a PC Chrome leg on the LAN IP was shown in the #1798 ship check).
- #1761: no row owed; part 2 stays a code-ticket proposal.
- #1843: T23 and T21 have numbers (soft); T23's CPU arms for N30 and N300 and a swipe that reaches the top were not obtained; the 25 h leg stays NOT RUN with an on-device substitute (manual clean-up) that passed.

## Observations worth a ticket decision (not filed)

1. An interrupted restore leaves unreferenced assets in the live store (7,011 of 20,026 here) that stay until a clean-up; the automatic sweep would collect them only after 24 h and a recorded sighting. Behaviour looks as designed (`Findings-2026-12-07-orphan-sweep-plan.md`); recorded for lane A.
2. After a force-stop the app relaunches into the last opened chat, not Home (runB).
3. Chat-open for the 10,000-message chat: first task of 756-802 ms at the tap, three more tasks of 130-608 ms within about 2.3 s (runB). Soft.
4. Options for an automatic-pass proof without 25 h (`evidence/sweep-alternatives.md`): host suites (done), a MEASURE-only min-age override (needs a gated code change, not made), the Node real-clock leg (needs about 48 h per the third-sighting rule).

## Incidents and disclosures

- runA: my brief gave one own port for both the mock and the CDP forward, so the runner stopped (NOT RUN, no state change); runA2 reran it with ports 6272 and 6273.
- runB: one stray tap opened Settings > Plugin and was closed; a `meminfo-snapshot` label with spaces failed for N30 and N300; a foreign `forward` for phone 2 (`2ac80128013f7ece tcp:6316`) was visible and untouched.
- runC: guard refusal exit 89 on `svc wifi enable`; nothing else sent.
- runD: an early placeholder hand-back came before the work finished (the result file is the record); a third confirm in the restore flow was answered YES; one `net-status` call with an empty log variable failed locally (EPERM, nothing sent to the phone); two sidebar taps opened the chat Menu popup, closed without selection.
- Runners used guard forms outside the template list (`forward`, `pidof`, `am start/force-stop`, `input swipe/keyevent`, `dumpsys thermalservice|cpuinfo|battery|meminfo <package>`); all were accepted.
- Phone 1 now holds the c664 library after the 20k restore attempt; the end helper cleared the app (`baseline equal`). The Fold 7 was never touched.


