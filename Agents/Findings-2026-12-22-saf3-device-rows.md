# Findings 2026-12-22: SAF S3 device rows (#2591, D-23 and D-15..D-22; D-13 not run)

Refs #1920, refs #2591, refs #2592. Docs only; nothing closed. Source records: `%TEMP%\risu-b715\saf3dev\run1..run6\result.md` (each has the exact guard commands; `adb-commands.log` per run; screenshots in the same folders).

## Build identity

- Commit: origin/main `3da5aff8c16a06dbb74dbdf24b3d19b5fbcd5d75` (merge of #2706).
- Build: `build-apk.ps1 -Kind release -Measure -MeasureFeature`, then `sign-install.ps1 -SignOnly` (test key). Worktree `%TEMP%\risu-b715\saf3dev\src` (detached, node_modules junction; only the two gitignored generated Android files copied in). `git status` showed only the known `AndroidManifest.xml` and `gradlew` eol churn; `git diff --ignore-cr-at-eol --stat` was empty (`git-status.txt`, `diff-ignore-eol.txt`).
- Signed APK SHA-256 `A8AC2B99E35DA583F2DD87F71419208FF5A66E08B70561500D85FAFE80B793FB`; the device `base.apk` read back equal on phone 1 (run 4) and phone 2 (run 1b/2).
- Phones: Note 9 SM-N960N, Android 10, DocumentsUI versionCode 29, WebView 156.0.8078.47. Rows ran on phone 1 (`29f3cde9193f7ece`). Phone 2 (`2ac80128013f7ece`) was used only for the setup attempt in run 1.
- Installs: both phones carried an app signed with another key; MC-3874 uninstall plus reinstall was done once per phone (synthetic data only, mismatch output logged in run1 and run2 results). Both leases ended with the helper `end` (baseline census equal).
- Model: the repo mock (`Agents/Tools/device/mock-openai.mjs`, `--tool-call`) per step; the 2-call legs used a scratch copy `run4\mock-seq.mjs` (diff `run4\mock-seq.diff.txt`; the repo file is untouched). Tool arguments use folder-relative `path`, `text`, `old_text`, `new_text`.

## Results

| Row | Result | Observed (short) | Evidence |
|---|---|---|---|
| D-23 createDir probe | PASS (partial) | Probe through the page's own `folder_write` over CDP, because this build's `saf_selftest` has no createDir step. Fresh `probe/sub/c.txt`: ok; `ls -l` shows exactly `probe/sub`, no suffix. Case-variant `Probe/x.txt`: definite `not-exact`, nothing created. Same file again with `absent`: `changed`. The exact directory collision (`create_dir_exact` -> `Exists`) is not reachable through `folder_write` (it only creates missing dirs), so it was not observed separately. | run2 `d23.out.txt`, `d23-ls.txt` |
| D-15 write + tier | PASS | Card shows the in-place line, the tier sentence and the phone note; bytes equal by sha256; `new/sub` created, no suffix; Undo of a created file removes it. "Allow file changes for this reply" then a second edit in the same reply ran with no second card (two steps, "Undo this reply"; scratch 2-call mock). The next reply asked again (tier is per reply). Undo of the very first create was not tapped (see Limits). | run3 s27-s34, run4 r07-r08 |
| D-16 overwrite | PASS | Replace and edit cards show the in-place line; bytes equal; Undo restores the earlier sha256. 6 MiB `big.bin` (placed by `cp` from /sdcard/Download): card "Delete big.bin (6.0 MiB)", "No undo for this file", no in-place line, no tier sentence; file deleted; no Undo afterwards. The page's own `folder_write` refused a 6 MiB body with `too-large`. | run3 s36-s37, run4 r09-r10 |
| D-17 conflict | PASS (one sub-claim open) | (a) adb rewrote `a.txt` between preview and approve: the step shows "refused" and the model got "The file changed after the approval; nothing was written."; the adb bytes were kept (sha256). (b) adb rewrote a model-written file, Undo listed the conflict, "Restore anyway" restored the pre-write hash. **Not verified:** that "restore anyway saves the current bytes first" (no UI surface shows the saved copy; no app internals were read). | run4 r11-r17 |
| D-18 undo | PASS (legs a-f) | (a) move to a new dir, (b) rename, (c) delete, (d) "Undo this reply": each restored by sha256 equal to the original; the new dir from (a) stays, empty. (e) 5,242,880-byte `m5.bin` (seed 20261222) moved to `sub/`: Undo 2,117 ms, restored sha256 equal. (f) same content as `d5.bin` deleted: Undo 1,618 ms, sha256 equal. JS heap after: 35.7 MB and 36.2 MB (before: 21.7 MB). `RendererLoss` and renderer-gone/crash: 0 matches in `logcat -d --pid` for both legs. | run5 u01-u13, `logcat-e.txt`, `logcat-f.txt` |
| D-18 invoke-argument shape | NOT OBSERVED | The session-scoped wrap installed but captured no calls (the page probably holds an earlier reference). The shape stays evidenced by T-S3-P14 only (N1). | run5 `hook.js`, `hook2.js` |
| D-19 kill and reload | PASS (a)-(d) | (a) kill in `before-open` hold: file unchanged, nothing listed. (b) kill in `after-half` hold: file left at 9 of 18 bytes, entry listed, Undo through the conflict panel restored the pre sha256. (c) kill during an Undo restore (`after-half`): file left half-restored (4 bytes); after relaunch the model version was recoverable byte-exact through a listed Undo entry. (d) `Page.reload` in a `before-open` hold: entry stayed pending and unlisted during the hold (CDP read: 45 done + 1 pending), the write landed, it resolved at the relaunch and then listed with a working Undo to the pre sha256. (d) shows guard (a) only, not S3P21; the "next write in that root" resolve route was not tested. Kill timing rests on host and page timestamps (no native signal for entering the hold). | run6 a1-d3 |
| D-20 revoke mid-write | PASS with deviations | `saf_measure_release` 4.2 s into an `after-half` hold: the write still completed (17 bytes). The model got "The file was written but couldn't be verified. Undo can restore the earlier version." (no definite code, no outcome-unknown); the entry was listed. **Deviation 1:** the Undo control is not disabled; tapping it printed "Folder access was removed. Pick the folder again to undo." and left the file unchanged (MC-15031 refusal holds). **Deviation 2:** a bare `folder_pick` answered `overlap` (same tree already held, `replacing` not given), so Undo worked only after re-picking through the app's own "Choose folder"; then Undo restored the pre sha256 in the same launch. The literal `verified:false` token was not seen (the page maps it to the unverified wording). | run6 e3-e11 |
| D-21 caps remeasure | RECORDED | Approve to done for the 5.0 MiB delete: 858 ms; the Undo times are in D-18. Journal bytes after 50 ops: not observed (50 ops not run; no UI surface for journal bytes). | run5 `approve-timed.js` |
| D-22 Hybrid parity | PASS | Hybrid chat made through the app UI. D-15 first leg and D-16 first leg: same card text and same results as the Utility chat (in-place line, tier sentence, bytes equal by sha256). The MC-13156 line "On this phone, Hybrid chats use this workspace's folder." is shown under "Folder on this phone". | run5 v04, v05, v09 |
| D-13 second-phone restore | NOT RUN | Needs a `.rtb` restore on a second Note 9 with a scripted re-pick. Phone 2: `pick --confirm folder` exited 4 twice (status 1/1, nothing pressed) at "ALLOW ACCESS TO RISUSAFSELFTEST" on Android 10 / DocumentsUI 29, although the same call exited 0 on phone 1 in every later run. Phone 2 was then released to another waiting session. #2592 stays open (MC-15033). Issue #2723. | run1 `result.md` addenda, s5.png |
| TS-1..TS-3 (Tab S9) | NOT MINE | Never touched. | n/a |

## Picker presses

Every picker press went through guard routes (`folder_pick` over CDP, then one `pick --confirm folder --folder RisuSafSelftest --wait-s 30`); no coordinate taps on picker controls. Rows that genuinely need a real finger: none on phone 1. Phone 2's Allow-access screen needs a guard fix (#2723) or a human tap; D-13 is the only row that depended on it.

## Findings for follow-up

- #2722: the "Folder on this phone" note still says "Assistants can only read this folder" (`folderPhoneNote`), now wrong.
- #2723: `adbg pick --confirm` refuses phone 2's Allow-access screen (needles not matched). Not retried with the guard fix of #2720.
- No row failed, so there are no defect issues for the S3 code itself.

## Limits and disclosures

- Only the newest run's steps carry Undo buttons in the chat view (the History panel lists conversations only), so Undo of an older step could not be tapped; each Undo was taken while its step was the newest.
- D-17 and D-18 used `shell cp` of exact synthetic files from /sdcard/Download into `/sdcard/RisuSafSelftest` (Note 9 playground, denylist profile; the orchestrator authorized the forms in the briefs). The Download files were removed by exact name.
- Operator slip in run 4: a stray UI "Undo this reply" restored `c.txt` once during D-15 setup; the leg was redone from the real state.
- Guard calls outside the template forms, all exit 0 and disclosed per run: `forward --list`, `forward tcp:<p> localabstract:webview_devtools_remote_<pid>`, `input keyevent KEYCODE_WAKEUP`, `am force-stop`, `mkdir -p` of fixture dirs. `apk-readback` was refused (exit 97) in runs 5 and 6 on phone 1 (the readback from run 4 stands).
- Premises still unobserved: S3P21 (reload ordering) and the AOSP `wt` permission-before-truncate order.
- Time bars are soft and were met (each 5 MiB leg under 3 s).
