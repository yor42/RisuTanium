# #1709 stage handoff: S2b (page production writer: page-born bytes go to the native stage as binary frames)

Date: 2026-12-11. Ticket: yor42/RisuTanium #1709 (parent #1696). Branch `claude/1709-s2b`. This PR: "Refs #1709" (S2b of S2a, S2b, S3, S4). S2a merged as PR #1725.

## Completed in this PR

- S2b from plan r4a (`%TEMP%\risu-b715\r1709\plan\plan-r4a.md`, sha256 9C838DF3...8C5E): route contract RC-1..RC-9, N1..N6, budget contract BC-1..BC-6.
- `src/ts/android/stageWriter.ts` (new):
  - the page slot budget `StageSlots`, whose caps come from `stageContract.json`;
  - the boot probe, which answers `on` only on an own-seq -3 ack;
  - ack routing; the latch; the observer hooks, which are measure only;
  - `resetStageWriterForTests`.
- `src/ts/storage/tauriByteTransport.ts`, the Android branch of `createChunkedWriter`:
  - the route is fixed at a writer's first hold;
  - frames are 4 MiB (`STAGE_FRAME_BYTES`), and each frame is committed with `stage_commit_chunk` after its ack;
  - the commit for frame k+1 waits for frame k's answer, and the final key goes only with the last commit;
  - a hide, or a latch met at the next post step, moves the rest of the write to `write_chunk`. The move waits for the unanswered commit, never resends a committed frame, and never sends `write_chunk` after a rejected commit;
  - a fault on the writer's own frame or commit fails that write;
  - every fault latches the page to base64 for the session. A seq-0 ack latches and fails no writer by itself;
  - nothing frames below the 1 MiB floor, while hidden, for native fills, or before the probe answers.
- `bootstrap.ts` starts the probe on the Android transport, after `sweepAllWriteTemps`.
- `stageFrame.ts` gains the probe frame. The bench in `stageBench.ts` gains `writeProduction`, `forceBase64ForMeasure` and `observe`, and goes through the budget.
- Desktop, web, the Node server and `.bin` are unchanged.

## Decisions

- Gate 2 accepted the coder deviations D1-D5:
  - D1: `acquire` answers a token or `'switch'`;
  - D2: the ack waiter is registered before `postMessage`;
  - D3: `acquire` runs expire/serveHead first;
  - D4: the probe starts from bootstrap;
  - D5: there is no probe kick for a fill.
  It also accepted D-1, E-7 and NI-1.
- MC entries in `Agents/mc/1709.md`:
  - the PA/PB/PC headers are renamed to MC-10280/10281/10282;
  - MC-10283: the stage ships in release, superseding MC-10152;
  - MC-10284: DV-b1 closes on the probe ack, and its UI-write part is owed.
- Commits:
  - 210098f03 (the APK source, before the rebase: d2e11ed6e);
  - a714ebfc5, the Gate 2 editorial fixes. It changes tests, one comment and the test-only reset, so the APKs stand.
  - a records commit (MC-10284 and this file).

## Tests and evidence

- Pre-push on a714ebfc5: 245 vitest files, 7634 tests pass and 3 are skipped. These cover every readFileSync source-scan test, localeParity, StudioPresetAdvancedForm.provider, fieldRegistry, areaParts and the S2b set. svelte-check: 0 errors, the same 5 warnings.
- B-R1 regression reproducer: it fails on the pre-fix transport with "expected 0 write_chunk invokes, got 1" and passes after the fix. B-LA is a compatibility guard and passes on the base.
- Mutants, in scratch: MP1..MP62 were run. 57 were killed in the first pass; MP40 hung in the transport files and was killed cleanly by `stageWriter.test.ts`. The survivors MP14, MP19, MP21, MP27 and MP59 were killed by 5 added tests. The Gate 2 reviewer's mutant A (`stagedAny` set after the post) is killed by the added B-4 case.
- Gate 2: opus-reviewer at xhigh, [EDITORIAL], no blockers (F1-F6). F1, F2, F4, F5 and F6 are fixed in a714ebfc5. F3, a commit-message overstatement, is corrected in a714ebfc5's message and in the PR body.
- APKs built from d2e11ed6e. The lock is 2739691756694A9C...54E6, the same as S2a.

  | APK | sha256 | lib | release-absence | dyn-syms |
  |---|---|---|---|---|
  | PR (pure release) | 9935C146...D3C4 | CFD97CB0...3732 | OK release | both exports present |
  | RS (`-Measure`, no Rust measure feature) | AEC51ADB...4801 | E83BE670...DEB6 | OK release | both exports present |

- Device rows: Note 9 phone 1, lease r1709-n9g, synthetic data. Results are in `%TEMP%\risu-b715\r1709\device\s2b-l1b`, `s2b-l2`, `s2b-l3` and `s2b-l4`; the harness is `device\scripts\run-s2b.ps1`.

  | Row | Result |
  |---|---|
  | DV-b1 (PR build) | Probe posted and acked (-3) on the pure release build. The UI write is not run (MC-10284). |
  | DV-b2 | pass |
  | DV-b3 R-S1 | 3/3 V0 |
  | DV-b4 R-S3 | 3/3 V1 |
  | DV-b5 R-S2-last | 3/3 |
  | DV-b6 R-S4 | 3/3: V0, the old commit refused with the exact text, same pid |
  | DV-b7 R-S5 | 3/3 |
  | DV-b8 R-S6 | 2/2: rejects, the late commit is refused with the exact text, no temp, V0 |
  | DV-b9 | latch on the fault; the next write has 0 frames and is exact; `on` after a reload |
  | DV-b10 | a refused finalKey rejects; the probe stays `on`; the next write frames |
  | DV-b11 | a hidden write has 0 frames and is exact |
  | DV-b12 | 3/3: HOME after 35-47 of 64 frames, one switch, 0 frames after the hide, exact, `on` |
  | DV-b13 | diagnostic: 0 hits in 10 (MC-10159) |
  | DV-b14 | controls pass (base64-loop fallback, see below) |
  | DV-b15 | soft: binary 110-124 MiB/s against base64 25-26 MiB/s for 256 MiB; longest rAF gap about 200-234 ms against 518-702 ms |
  | DV-b16 | NOT RUN (diagnostic; no caller class can be driven from CDP) |
  | DV-b17 | pass, 2/2: 4 x 32 MiB + 64 MiB concurrent, all exact |

## Incidents

- Three harness defects were found by the rows and fixed in scratch; none is a product defect:
  - a dot-sourced helper overwrote the driver's port, serial and lease parameters, so the first runner stopped on port 6271;
  - `measure_stage_status` does not exist without the Rust measure feature (b8, b6);
  - the frame count assumed 8 MiB frames, which was wrong for 4 MiB frames: b4's first kill landed mid-write and correctly read V0, and b12's mid-write check was wrong.
- A stale token of the already released lease r1709-n9f was printed to the session transcript while a dispatch file was edited. There was no exposure outside the transcript.

## Known limitations and leftovers

- Owed device rows:
  - DV-b1's UI-driven write of 4 MiB or more, with data present after a restart, on a release install (MC-10284);
  - DV-b16, the frames per caller class.
- DV-b14's controls ran on the base64-loop fallback, because the `__TAURI_INTERNALS__.invoke` wrapper could not be installed. They exercise the base64 transport, not the production writer's latched path.
- K1/K1b: the hide-rule residuals; stage F (#1726) removes them.
- K3: orphans last up to about 70 s, bounded by the caps.
- K4: CI is blind to Android and `measure`.
- K13: a seq-0'd frame costs its writer one ack timeout.
- F5: `trackDisk`'s settled promise can reject only if a MEASURE observer hook throws. The comment says so.
- F6 is fixed. G2-2 from S2a still applies: `rust-check.yml` does not trigger on `stageContract.json`.

## Next stage (S3, asset batch staged commit)

- Start from plan r4a S3 (and r3/r2 by reference): rows C-1..C-6, MS1..MS13, DV-c1..c5. The S3 PR touches Rust (`asset_batch.rs`, lib.rs), so G2-2 can be closed in the same PR.
- Then S4/DV-s4, the store2 bridge-share measurement for MC-10207, and ask the maintainer before any store2 batch stage.
- The device harness for S3 can reuse `run-s2b.ps1`. Keep the parameter-capture fix and 4 MiB frame counting.
- Ask the maintainer before starting the next stage (MC-3621).
