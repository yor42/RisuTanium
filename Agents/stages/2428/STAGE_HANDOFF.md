# Stage handoff: guardpick (#2436 PR 1, then #2428 PR 2)

Date: 2026-12-21. Branch `claude/guardpick`, worktree `.claude/worktrees/guardpick`. The maintainer chose to split: PR 1 is #2436 (system-picker rows); PR 2 is #2428 (Wi-Fi window), built after PR 1 merges.

## Completed in this stage (PR 1, #2436)

- `pick --confirm folder --folder F [--wait-s n]` in `Agents/Tools/device-guard/adbg.mjs`. One call presses "Use this folder" (`android:id/button1` inside `com.android.documentsui:id/container_save`, with a breadcrumb proof that the current folder is `F`), re-reads the screen, proves the Allow dialog (`alertTitle`, `android:id/message`, `buttonPanel` with button2 left and button1 right) and presses Allow.
- Accepted folders: `adbg-synth-*` or exactly `RisuSafSelftest` (MC-14178.1).
- Uniform tap-point rule: a tap that consumes a pick locate and overlaps a protected node is refused with exit 94. This closes the pre-existing `pick --id <container>` + `tap` hole.
- `--wait-s` for pick forms. New exits: 85 (abort after the tree tap), 91 (`--wait-s` timeout), 94 (protected tap point).
- Tests: new `test/pick-saf-folder.test.ps1` and `test/lib/fake-pick.mjs`; `pick-id`, `pick-save-button` and `myfiles-share` were updated. The routes are documented in `docs/workflow/live-checks.md` and `Agents/Tools/device/BRIEF-TEMPLATE.md`.
- Records: MC-14170..14179, plus three pending-id entries in `Agents/mc/guardpick.md` (OI-1 scope cut #2439, OI-2 fold ruling, D-8 INITIAL_URI ruling #2446).

## Gates and evidence

- Gate 1 passed on plan r5 after three rounds. Scratch: `%TEMP%\guardpick\plan.md` and the `gate1*-verdict.md` files.
- Gate 2 (opus-reviewer) returned EDITORIAL. Its fixes are in `pr1-fix.diff`, and a fresh adversarial reviewer verified them (`verify1-verdict.md`).
- All 25 device-guard suites pass. On main, the new tests fail 127 times (red-before-green). Mutants are killed, including G12 by case FA6j.
- Device, Note 9 phone 1, leased. The guard half of D-8 passed: the tree tap at `[37,1964][1043,2094]` and the Allow tap at `[827,1927][995,2057]` both exited 0, and the confirm-record line was logged. The app half failed with `provider-unsupported`. The picker opened on the Downloads root, so the tree came through the Downloads provider.

## Unresolved / owed

- #1920 S1b D-8 is owed until #2446 (`folder_pick` passes `EXTRA_INITIAL_URI`) lands. Then rerun fully scripted: fixture `/sdcard/RisuSafSelftest/{a,b}`, `pick --confirm folder --folder RisuSafSelftest`, `saf_selftest` twice. The recipe is in `origin/claude/saf1b:Agents/stages/1920/STAGE_HANDOFF.md`.
- MC-14174: comparing a scripted grant with a human pick is owed to the maintainer (row owed).
- The drawer route is owed (MC-14177.1: the drawer button has no resource id).
- #2437 and #2439 (coordinate-tap enforcement, a scope cut) are follow-ups.
- Three pending MC ids need lane A's next block.

## Next stage (PR 2, #2428)

Start from origin/main after PR 1 merges, on a fresh `claude/<ticket>` branch. The plan is approved at Gate 1 in r5 (`%TEMP%\guardpick\plan.md`, Wi-Fi window section). It covers:

- a standing rule with no per-run ask;
- a 60-minute window;
- a guard close verb plus a lease-release check;
- Tab S9 not in this ticket;
- the r5 E-conditions.

Implement it with a red-before-green test in `Agents/Tools/device-guard/test`, then run opus-reviewer Gate 2. Ask the maintainer before starting.

## PR 1b (claude/guardscroll), 2026-12-21

Lane A asked for a guard scroll so that #1920 D-8 could reach `RisuSafSelftest` at the picker's Internal storage root. A `pick --name --scroll` form was planned, built and reviewed (Gate 1 rounds 1-3, Gate 2), then dropped unshipped, because device measurements showed that the root list's dump misses rows even when it is stable (MC-14262; MC-14260 and MC-14261 are superseded). The diff is kept only in the session's scratch notes. PR 1b ships docs and records only:
- the live-checks.md SAF note;
- the BRIEF-TEMPLATE rule;
- `Agents/mc/guardscroll.md`.

D-8 route: the S1b measure build's `folder_pick` passes `EXTRA_INITIAL_URI` for `/sdcard/RisuSafSelftest` (#2446). Then `pick --confirm folder --folder RisuSafSelftest`.

The next stage is still PR 2 (#2428), as above.
