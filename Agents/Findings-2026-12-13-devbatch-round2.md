# Findings 2026-12-13: device batch round 2, RS bench rows, mock-tooling rows and debug-build rows (devbatch-1212)

Records only. No application code or tool changed. Refs #1726, #1709, #1860, #296, #1899, #1859, #1762, #1831, #349; no closing keyword. Round 1 is `Agents/Findings-2026-12-12-devbatch-rows.md`. Perf figures soft (MC-7895); correctness rows bind.

## Builds and device

- Source: origin/main `71ae287a4` (contains #1970, #1953 mock drop flags; does NOT contain #1972, #1968, #1969). Two builds in the isolated worktree under one `android-build` lease and heavy slot A:
  - RS bench (`-Kind release -Measure -MeasureFeature`), unsigned sha256 `22CAE828F2D1840DCC23AEFF74133EB5B5DB574C2F3E1D42A75BE70B6D4452FE`.
  - DEBUG, sha256 `B6E965F4878B659AEA696738683975A4F9A9DD068FBB855F78715C24A53EC5C2`.
- Phone: Note 9 phone 2 (SM-N960N, `2ac80128013f7ece`), lease `db1212r2-n9`, one device-runner per run (B1..B4). Signer swaps RS to debug to RS needed the MC-3874 uninstall twice (logged in each run's evidence). Wi-Fi off at the start and end of every run; the end helper released clean (`needsReset: false`, baseline `absent`). Never the Fold 7.
- Mock: `Agents/Tools/device/mock-openai.mjs` from main, with `--usage-tokens`, `--non-ascii-header` (PR #1972) and `--drop-after-bytes` (PR #1953); mock flags are host-side, so the older APKs are fine for these rows.
- Evidence: `Agents/stages/devbatch-1212/evidence-r2/<run>/` (results, logs, harness copies, screenshots under 150 KB; 384 files, 3.3 MB). Not committed: raw synthetic store2 pulls (`s2raw*`) and larger files; they stay in `%TEMP%\devbatch-1212\runs\`.

## Verdicts

| Row | Ticket | Verdict | Observation (short) | Run |
|---|---|---|---|---|
| DV-f3 | #1726 screen-off during a write | PASS (diagnostic) | A 64 MiB write repeated 40x so a frame was in flight: 592 posts, 592 acks, 592 commits, 592 answered; 32 posts at the sleep, 0 while hidden; commit never answered before its ack; not latched; stage empty, 0 waiters; data exact after force-stop and restart. | B1 |
| DV-f3z | #1726 CDP freeze during a write | PASS with a caveat (diagnostic) | `Page.setWebLifecycleState` frozen 8 s then active: the write finished ok, data exact after restart. The recorder holds only 9 posts/acks/commits, all before the freeze, none after the resume; the cause of the gap is not established. | B1 |
| DV-f4c | #1726 answered commit survives a kill | PASS (2 of 2 hits in 4 attempts) | Harness read-back bug fixed in a run-folder copy. Hits: waiters 1, frame acked 2232 ms, commit answered 2277 ms, kill, restart: new key exact (size and sha256), tmp absent, stage empty, pid changed. | B1 |
| DV-s5h UI-save half | #1709 | NOT RUN | Two real HOME hides right after UI edits (B4) and the earlier design (B1): `BENCH.store2PutStats` stayed 0/0/0 and no commit note appeared, so the "UI bulk save requested by the hide" cannot be produced from the UI on this build; the edits survived relaunch. Unknown whether the UI edit paths used do not queue a bulk save, or the hide path never fires for them. | B1, B4 |
| #1860 | cap question over Home (MC-10639) | PASS | Mock `--tool-call list_files --usage-tokens 5000`, cap 1000 in the Utility screen, Home before the cap round: the in-run cap question appeared over Home; YES resumed the run, NO ended it. The delete-oldest question was not staged. | B2 |
| #296 DV2b | transport failure mid-body | OBSERVED, notice not read | `--delay-ms 15000 --drop-after-bytes 60`: the app showed its in-app Error modal, no half reply was applied, one request. The system-notice text and silence were not read (a notification-line count form is outside the brief's guard forms). | B2 |
| #1899 | non-ASCII response header, native HTTP | PASS | `--non-ascii-header` against the Android native fetch path (not CDP plain-fetch): reply applied, no error. | B2 |
| #1859 | `lastHomeMode` unwritten after upgrade | PASS, with a deviation | No pre-S5 APK exists, so a profile that predates the field (`c664-scene.bin` restore) was used, not a real APK upgrade. `lastHomeMode` was absent from all 3 store2 config units after launch, restart and a library visit, and present with value `"utility"` after one Home pill switch (the positive control). Only that key was read; the raw config was never printed. | B3 |
| #1762 crash-record view | `bridge=` label | PASS for the label, with a deviation | The Crash record view (opened from the launcher shortcut) shows `bridge=listener` after a plain start and `bridge=legacy` after a `FORCE_LEGACY_BRIDGES` start. The mark rows were sent by two calls to the page's `__risuTaniumExitMarks` host object, not by a real script-tool run. | B3 |

## Per-issue verdict lines (for lane A; I closed nothing)

- #1860: all rows pass, nothing else left (the delete-oldest mid-run question was not staged; the issue says "where it can arise").
- #1899: the native-HTTP row passes, nothing else left.
- #1859: the row passes with the noted deviation (no true APK upgrade); lane A decides whether that suffices.
- #1762: the D4 crash-record view row passes with the noted deviation (marks injected, not from a real tool run); the earlier D4 marks rows already passed.
- #1726: DV-f3, DV-f3z (caveat), DV-f4c pass; open only if lane A wants the DV-f3z post-resume recorder gap explained.
- #1709: open: DV-s5h UI-save half NOT RUN.
- #296 (rows of #349): DV2b observed only; open: the notice text was not read.
- #1831, #349 and the other tickets of round 1: unchanged; round 3 runs the at-scale rows.

## Incident and disclosures

- Wrong-serial incident (B1): the copied harness `common.ps1` reset its serial and port to the phone 1 defaults, so 10 guard calls went to `29f3cde9193f7ece` (held by another session) with own port 6271, outside this lease's range: `net-status`, `pidof`, one `forward tcp:6271 localabstract:webview_devtools_remote_<pid>`, one `screencap`, one read-only CDP DOM read on host port 6271. No input, write, install or reverse was sent. The runner stopped. The forward on 6271 and the screenshot (`s5h\probe.png` in the B1 run folder; not opened by me and not copied into the repository evidence) are left; the phone 1 holder at that time was another session. Later runs (B2..B4) were briefed to grep copied helpers for the phone 1 serial and had 0 calls to it.
- The first B1 dispatch handed back without running because my brief still carried the round 1 pins; I corrected the brief and resumed the same runner. No device was touched in that first hand-back.
- Runners used guard forms outside the template list on the briefed serial (CDP `forward`, `push`, `shell am start` with extras, `input keyevent`, `input swipe`/`tap` for the launcher shortcut in B3, `run-as` reads of one key). One guard exit 97 on a `pull` to an existing folder, retried to a new name per the guard rule (B3). Raw synthetic store2 pulls were left in the B3 run folder, not deleted.
- Phone 2 was empty at the start of B2; a small synthetic profile (Custom API on own port 6311, a workspace, a task preset, a blank character) was built through the UI instead of the scene fixture. The end helper cleared the app.
- Build slots released after the debug build; the build worktree `.claude/worktrees/apk-devbatch-1212` is kept for round 3.
