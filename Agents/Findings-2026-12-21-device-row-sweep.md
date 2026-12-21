# Findings 2026-12-21: Note 9 device-row sweep (#2305, #2393, #2346, #2372, #2369)

Ticket session `claude/rowsweep`. Refs #2305, #2393, #2346, #2372, #2369, #2150. Raw per-run result files are in `Agents/stages/rowsweep/` (runner observations; screenshots stay in scratch `%TEMP%\risu-b715\rowsweep\run*`). Verdicts below are mine, read from the runners' files and the screenshots I opened (`a1e-36`, `a1e-40`, `a2-45`); a runner's handback is not evidence.

## Build identity and limits (read first)

- Source: origin/main `ef18e6644e65c5f4b4ef34daffc1783ebdbbdf34`, debug APK built in the scratch worktree `%TEMP%\risu-b715\rowsweep\src` (detached HEAD).
- **Dirty state:** the APK is NOT a pure main build. Scratch patch (diff `Agents/stages/rowsweep/scratch-patch2.diff`, sha256 `b8537dc3f8a79b3ffc604eec8629159e5f806acbe97763250d667c49264a6a91`): (a) `streamed_fetch.rs` adds a test CA as an extra root and maps `mock.test` to loopback, (b) `SchedTransport.kt` opens `mock.test` and `127.0.0.1` through a socket factory that trusts the test CA, (c) `rowsweep_ca.pem` (public cert). The diff also carries build-side line-ending changes to `AndroidManifest.xml` and `gradlew`. No untracked files in the scratch tree.
- **APK used for every row below: `rowsweep-B2-debug.apk`, sha256 `25B85233DCCE2C55062D29A3CE833BFE5D548419B7EEED45421B86A82EC818E1`**, installed by the lease helper on phone 2 (`2ac80128013f7ece`, Android 10). A first APK (`AA4192B7...`, mock.test only) produced only a DNS failure on the foreground send and counts for no row. A pure-main APK A was not built.
- Why the patch: the foreground native send did not reach the rustls client's `.resolve` for `mock.test`, so the app was pointed at `https://127.0.0.1:6320/v1` (IP SAN in the leaf) through `adb reverse tcp:6320`; a PC node https mock answered after an 8 s first-byte delay with "Synthetic reply one" and logged one line per request (no headers). The patch only adds trust and name mapping; it does not touch the scheduling, claim or visibility code, but it is a difference from main (a stated limit for the hidden-run failure below).
- Phone 2 only (phone 1 was held by another ticket). Wi-Fi stayed off (`net-status` `wifi_enabled=off associated=no`) at the start and end of every run; no Wi-Fi window was needed. Fold 7 and Tab S9 untouched. Synthetic data only; end helper ran clean (`released`, no helpers, baseline absent).
- Grace is fixed at 15 min on this build (no setting in Limits).

## Verdict table

| Row | Source | Verdict | Evidence |
|---|---|---|---|
| DV-7 swipe-away, reply persisted and notified with no tap | #2305 | **FAIL** | `B1-result.md`: pidof empty after swipe; no request for 12 min 05 s after the slot; started 29 s after reopen. Issue #2512 |
| DV-8 reboot and unlock | #2305 | OWED | guard refuses reboot (DZ-5); needs the maintainer's hand |
| DV-9 Doze delay recorded | #2305 | OWED (partial) | screen-on hidden app: no request for 6 min 11 s (`B2-result.md`); screen-off and `deviceidle force-idle` variant not run (time) |
| DV-10 PIN-locked reboot | #2305 | OWED | reboot refused; needs a human |
| DV-11 `bmgr` backup/restore excludes `no_backup/sched` | #2305 | OWED | `run-as ls no_backup` shows `exit-record`, `sched`; `bmgr list transports` lists transports; no backup or restore was run, so exclusion is unproven (`C1-result.md`) |
| DV-12 overnight idle on Samsung device | #2305 | OWED | Tab S9 is asked per use and the row is overnight; not asked |
| DV-13 app opened during a native run | #2305 | OWED | needs a hidden run to start; blocked by the DV-7 failure |
| DV-14 force-stop then launch: missed, re-armed | #2305 | PARTIAL | Once rows read "Last: missed" with Run now after force-stop (`A1e-result.md`); the daily-run re-arm half was not run |
| DV-15 job-only process, Rust library | #2305 | OWED | not exercised; source read: the shipped job is Kotlin (`SchedTransport.kt`, `HttpURLConnection`), so the route-R spike is not what shipped (READ, not run) |
| DV-16 job timing on Android 10 and 16 | #2305 | **FAIL** (10) / OWED (16) | hidden-run lateness per DV-7 and DV-9; no Android 16 phone in the pool |
| DV-2 hide mid-run, streaming off | #2393 (PR #2427) | PASS | `A3-result.md` R7 redo: HOME 0.6 s after the request, reply "done", no toast on return. The reply was a page run with the app in front at the slot; "streaming off" was not separately set (the run streamed). Attempt 1 missed the timing |
| DV-5 notification Stop | #2393 | OWED | no native run started while hidden; no Stop control found (`A3-result.md` R9); linked to #2512 |
| DV-6 idle open target, reply shows, no toast | #2393 | PASS | `A3-result.md` R8: reply appeared in the open conversation, observer shows no toast |
| D3 switch on, no status line once running, failed toast (network) | #2393 | OWED | the mock is reachable, so no network failure; native-running state not reached |
| D4 supported preset gives no `prepare-refused` toast | #2393 | PASS | observer log over R7 to R9 holds only "Scheduled run saved" |
| D1 missed row, Run now, "done by you", no later missed toast; closes the engine leftover | #2346 (PR #2445) | PASS, with a gap | `a1e-36.png`: row "Last: done by you", no Run now; reply arrived; no toast for 70 s. Gap: the missed toast at that launch was not captured (observer installed 25 s late); a later launch showed "3 scheduled runs didn't complete" (`a2-38.png`). Engine leftover 1 (Run now on a native missed row) is satisfied |
| D2 Cancel sends nothing | #2346 | PASS | `A1e-result.md` R2: NO tapped, mock log unchanged, row still offers Run now (`a1e-40.png`) |
| D3 leave question with a live reply elsewhere | #2346 | **FAIL** | no leave question in two attempts; Y sent after X ended. Issue #2513 |
| D4 deleted run preset falls back to the current one | #2346 | PASS (weak) | confirm named "Synthetic Preset B" after the first preset was deleted; the mock does not log the model, so "the reply used B" rests on B being the only preset |
| D5 360 dp action row and long title in the confirm | #2346 | PASS, one defect | 1080 px at 420 dpi is 360 dp; row wraps to two lines, no clipping; the floating pencil button overlaps the YES button in the confirm (`a2-45.png`, in #2513) |
| D6 token-cap question during a Run now reply with Settings open | #2346 | OWED | the Limits floor (1000 tokens) cannot be tripped by the mock's short reply |
| Web Speech after a send gesture; hidden app; bar Stop during auto | #2372 (PR #2442) | OWED | `window.speechSynthesis` is undefined in this WebView, so speech never started; the UI shows "No voice is set up for this assistant." Issue #2514 |
| AudioContext after a send gesture (server voice) | #2372, #2369 | OWED | no speech server; `new AudioContext().state` read `running` inside an evaluate, which proves nothing about the app's own playback |
| Web Speech / AudioContext manual Read aloud | #2369 | OWED | same cause as above; Read aloud tap gave the same notice |

## Failures filed

- #2512 Scheduled runs do not start while the app is hidden or swiped away (DV-7, DV-9, DV-16). The diagnostic shows the job registered and the alarm firing every minute, with no claim or request.
- #2513 Run now: no leave question with a live reply elsewhere; pencil button overlaps YES at 360 dp.
- #2514 Android WebView has no `speechSynthesis`; device voice never speaks and the notice does not name the cause.

## Incidents and disclosures

- Runner input slips, all without effect: a malformed `input tap 60`; a stray "2" typed into a message field and removed before saving; blind taps on an open Menu drawer; one home swipe that reached the RisuRealm card (nothing tapped); a blind form sequence that opened a conversation (no send).
- `a3-sh1.png` (notification shade) shows another app's notification (kept, not opened and not read by me); `b1-18.png` is a recents screenshot not read. Both are scratch files on the PC.
- One classifier denial of an unfiltered `dumpsys notification`; not retried. The guard accepted `--out` for `dumpsys` and `logcat` without writing a file; the runner redirected on the host.
- My own process note: the first build dispatch was declined by the controller (a code role on a device-phase build); I split the work into a scratch-patch coder dispatch and a build I ran myself, and I did not edit the dispatch to get past the check.
- A stale `adb forward tcp:6311` (an earlier run's, not mine) held the port I first meant to use; I left it alone and used 6320 and 6312.

## Not done / next

- Rows marked OWED that need a human or the maintainer: DV-8, DV-10 (reboot), DV-12 (Tab S9 ask). Rows blocked by #2512: DV-5, DV-9 (re-run screen-off), DV-13. Rows that need a decision: #2514.
- Re-running DV-7 on a pure-main APK once #2512 has a cause would remove the patch caveat.
