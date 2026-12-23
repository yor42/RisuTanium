# Findings 2026-12-23: Note 9 owed rows (UI-1 #2647, UI-2 #2648, E2b-DEV1 #2642, #2546 native restore refusal)

Refs #2647, refs #2648, refs #2642, refs #2546. Docs only; nothing closed. Source records are in `%TEMP%\risu-b715\rowsN9\run{A,B,C,D}\result.md` (each has the exact guard commands, `adb-commands.log` and `shots\`; scratch, not committed). Dispatches `rowsn9-runA..runD` (device-tester, Sonnet), briefs `%TEMP%\risu-b715\rowsN9\brief-run*.md`.

## Verdict

| Row | Source | Result |
|---|---|---|
| N1 layer open and close, Back | #2760 | **PASS** (observed) |
| N2 send, reading chip clear and re-read, persistence over close and reopen | #2760 (MC-15485) | **PASS** for the chip; the body "contains marker" check was **NOT POSSIBLE** (the mock logs sizes only) |
| N3 reply keeps running after close and after Back | #2760 (MC-15489) | **PASS** (observed) |
| N4 novel view: paging, no extra request, view kept in memory | #2760 (MC-14716, MC-15488) | **PASS**; the sprite part is **BLOCKED** (no allowed route to put an image on the phone; 0 of 3 tries) |
| N5 entries: general button, History marker and resume, Home recent skips side chats, Utility notice | #2760 (MC-15481, MC-15482, MC-15487) | **PASS** (observed) |
| D1 chat-view cards, Show more, create Apply and Undo | #2774 | **PASS for rendering and Undo; FINDING**: the Undo toast is not visible while the layer is open (#2789) |
| D2 novel view, cards in the 160 px box | #2774 | **PASS**, same toast finding |
| D3 delete card, Apply, Undo | #2774 | **PASS** (red frame, deselect observed, row reads "then restored it") |
| D4 Iris limits wrap and refusal at 2 | #2774 | **PASS** (TalkBack part skipped) |
| D5 dark and light card contrast | #2774 | Observed (Default and Light; Dark not tried) |
| D6 create, open, Undo | #2774 (MC-15572) | **PASS** (observed); the timed "within 6 s" window was not met by hand, see limits |
| E2b-DEV1 500 side chats | #2642 | **NOT RUNNABLE**: no allowed seeding route |
| NR-1..NR-3 (#2546) | #2747 | **BLOCKED**: never exercised inside an `.rtb` copy, see finding 4. NR-4 was observed after a `.bin` restore only. The PR's claim is neither confirmed nor refuted |
| E5 #2643, E6 #2645 | stage handoffs | No Note 9 row is owed in either handoff or plan (read, not run) |

## Inventory (step 1)

Sources read: PR #2760 body and `Agents/stages/2647/STAGE_HANDOFF.md`; `Agents/stages/2648/STAGE_HANDOFF.md`, `PLAN-r1.md` "Device rows owed" and `PLAN.md` D6; `Agents/stages/2642/STAGE_HANDOFF.md` and PLAN row E2b-DEV1; `Agents/stages/2643` and `2645` (grep for device and Note 9 rows: none); PR #2747 body "Owed"; `Agents/Live-State.md` State 2026-12-23 owed list; the 2026-12-22 Findings files.

Runnable (one build, one profile each; N1-N5 and D1-D6 share the side-chat fixture, so they ran in dispatch A on one install): N1-N5, D1-D6, E2b-DEV1 search, NR-1..NR-4 (needs `pm clear`, its own dispatch).

NOT RUNNABLE or already settled elsewhere (no attempt made):

- Live-State item (1) #2733 laptop row: a laptop, not a Note 9.
- Item (3) stage F #2678 PC rows: PC rows, recorded by #2777.
- Item (5) SAF S3 D-20 deviations: need a judgement of an existing Findings file, not a device row.
- #2505 D6a Settings-picker route: no allowed guard route to a file under a folder (MC-14262). D9: passed in `Agents/Findings-2026-12-22-native-restore-f5-rows.md`. D12: passed there with caveats.
- #2507 restore past 2 h: not practical (Findings native-restore-f5).
- #2506 refused-unseal log: no fault-injection route on a device build.
- #2305 DV-8, DV-10 (reboot refused by the guard), DV-12 (overnight Samsung device), DV-16 on Android 16 (no such phone), DV-11 (`bmgr` produced no data), DV-15 (the Wi-Fi window never associated, cause unread).
- #2514 TTS D10 (engine cannot be disabled), D12 (TalkBack needs `settings put secure`), D13 (Tab S9: a maintainer ask via AskUserQuestion; not asked here), D14 (may-duck ducking). The Note 9s also have no speech engine in the WebView (runB, runC: "speechSynthesis is not defined").
- Tab S9 and Fold 7: not touched.

## Build identity

- Commit: `origin/main` d0b2c011972f113fc2a69f05a42b98eabb87389f (merge of #2785), worktree `.claude/worktrees/rowsN9`, branch `claude/rowsN9`. `git status` showed only the known `AndroidManifest.xml` and `gradlew` eol churn; `git diff --ignore-cr-at-eol --stat` was empty (`%TEMP%\risu-b715\rowsN9\git-status.txt`, `diff-ignore-eol.txt`).
- `Agents/Tools/device/build-apk.ps1 -Kind debug`, APK `app-universal-debug.apk` SHA-256 `794F22221F5D8FFFEE1D91E3A0A15221A14A59DCE45D0CBA7CCF6DC8C67F56B3`; the device `base.apk` read back equal (`apk-readback match=yes`, runA, phone 2). App 0.1.3 (versionCode 1003); WebView 159.0.8154.107; Android 10, SM-N960N.
- Build traps (for the next builder): the shared `C:\Projects\RisuAI\node_modules` has svelte 5.57.3 while main pins 5.61.1, so the build's `risu-svelte-proxy-patch` check failed twice (first with a junction to it, then to another worktree's partial `node_modules` that has no `.bin`). A `pnpm install --frozen-lockfile` in the rowsN9 worktree itself (own `node_modules`, shared tree untouched) fixed it. The shared tree needs a maintainer-side install.
- Leases: build slot `rowsn9-build`; phone 2 `rowsn9-phone` (runA, runB), phone 1 `rowsn9-phone2` (runC) and `rowsn9-phone3` (runD). All released; each helper `end` returned baseline equal and `needsReset false`. Wi-Fi off at start and end of every run, no Wi-Fi window. The two phones were not run in parallel (phone 1 was free later; runs were sequential).
- Signer mismatch on phone 2 (MC-3874): one `uninstall` then install of the pinned APK; synthetic data only.

## Findings

1. **Undo toast hidden under the side-chat layer (issue #2789).** With the layer open the toast stack measured z-index 59 under the layer's 60; `elementFromPoint` at the toast centre returned the layer's textarea; screenshots show no toast; the toast stayed in the DOM at least 14 s and about 70 s in the first run. Applies to create (D1, D2) and delete (D3) in chat and novel view. The Undo that ran did so by DOM click. With the layer closed the toast shows above the composer (D6). `ToastHost.svelte` pauses the stack and puts it one level under the layer on purpose while a modal layer is open (`pauseWhile(() => modalLayerOpen())`); what is not established is whether the side-chat layer should count as such a modal layer.
2. **Side-chat entry needs two Accessibility switches** (runA): "Iris assistant" and "New chat screen (preview)" must be on; with the classic chat screen no handle was present. Recorded as observed, not judged against the plan.
3. **Built-in Iris preset ships with a model that needs a network** (`gemini-3-flash-preview`); with only the mock reachable the first three sends failed with a DNS error until the preset's model was set to Custom API by hand. A fixture note, not a defect claim.
4. **#2546 cannot be exercised with a `.bin`.** runC (phone 1, three restores of the 228 MB `.bin` fixture): no refusal line, a Utility send inside the "Copy files" phase (bar 50) was accepted and sent. By source reading (not device-verified) `restoreSendRefusal.ts` gates on `nativeRestoreJobActive()`, which only the native `.rtb` restore sets (`nativeRtbRestore.ts`); the `.bin` path sets a different flag. So this is a fixture error, not evidence about the PR. runD tried an `.rtb` (228,498,988 bytes saved from the restored library) and was stopped before the restore: `pick --name local-20261223.rtb` gave PICK-LOCK no-match (exit 3) because the picker listed three rows of that name (two of them for files that had been removed by `rm`; the cause is not established). An earlier attempt, runB on phone 2, also ended BLOCKED: the native picker opened in `RisuSafSelftest`, the fixture was not on screen, and the brief's rule (one Back, stop) applied before any restore started. NR-4 passed as observed in runC after a `.bin` restore (send answered, no refusal line; read-aloud failed with the engine error).
5. **Blank frame after the stop in runD.** After the single Back, three screenshots over about 12 s were an empty dark frame while the DOM reported the page visible and focused. No repair was tried; helper `end` ran `pm clear`. Not investigated.
6. runC also saw, at the end of the third `.bin` restore, the confirm "Changes made in this tab since it last saved could not be saved first ... Continue? NO YES"; it was not pressed and its outcome was not read.

## Limits

- n = 1 per row, one phone per row set, Android 10, debug build, mock provider. A PC number does not stand for these; Note 9 numbers are Note 9 only.
- Screenshots the runner marks "not opened" are not evidence; the verdicts above rest on the DOM readings and the screenshots it states it read.
- D1 and D6 undo timings: the Undo happened 30 to 70 s after Apply by DOM click, not within 6 s (the toast was invisible, finding 1).
- N4's sprite part and the status-image path stay owed (an assistant with state images could not be set up through an allowed route).
- E2b-DEV1 and the `.rtb` leg of #2546 stay owed. Suggested follow-ups (not filed): a `save-gen` option that writes `sideChatOf` records for DEV1; a brief that uses a uniquely named `.rtb` (a fresh file name per run) for NR rows.
- Deviations from the brief: runC and runD briefs carried a malformed doubled `--log` drive path; the runners used the single path. runD also had a refused follow-up `tap` (exit 99, stale locate) and a shell-syntax error on an `ls`. The build result lists `dirty: true`, which is the eol-only manifest and gradlew churn, and five lingering conhost/java processes. The NOT RUNNABLE reasons were taken from the cited Findings files by search and not independently re-read by the verifier. Two guard-accepted calls outside the brief's list (`shell rm /sdcard/Download/<name>.rtb`, by exact name) came from a retry note I wrote; two refused calls by runD (`monkey` exit 89, `pidof`) reached nothing.
