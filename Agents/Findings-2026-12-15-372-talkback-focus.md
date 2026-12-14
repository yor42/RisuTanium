# #372 TalkBack focus after the import file pick: evidence and disposition (2026-12-15)

Ticket session `tbfocus`, Tier 1. Runs on Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N, Samsung TalkBack fork), synthetic data, TalkBack driven through `tbdriver` gestures only, Wi-Fi off. APK: release build of origin/main `1330a9029`, re-signed with the test key (sha256 `787A158B8F3BDE2BA74D178794A248534E407EC95C449F8DD7CC7A08EBF448A7` as installed by `sign-install.ps1`). Accessibility settings read before and after each run: `null`, `null`, `0`. Raw files live under `%TEMP%\risu-b715\tbfocus\run2` and `run3` (not durable; this page holds the numbers).

## Which sheet the issue means

The sheet with a Cancel that takes first focus after a pick is the import preflight sheet (`composeImportPreflight`, two or more files; Cancel is `data-part="pattern-warn-cancel"` and `data-pattern-initial`). The restore-a-backup card of the 2026-12-04 diagnostic is a different card: it has no preflight, shows `pattern-task-cancel` for about 1 s and is gone after about 3 s.

## Observations

| Run | Flow | Reading |
|---|---|---|
| run2 R1 | restore a backup, raw-tap pick, no picker dump | TalkBack a11y focus null at +0.5, +1, +2, +4, +8 s; input focus the card title, then the WebView |
| run3 R1b, R2 | 2 files (`c471-card.png`, `c471-card.json`) picked in DocumentsUI, raw-tap pick | sheet opens and stays open; DOM focus on `pattern-warn-cancel`; speech reads the sheet text; `tb.mjs` input focus is the 취소 button with `a11yFocused false`; **a11y focus null at every reading to +8 s** |
| run3 R3 to R7, R9 | at +2 s via CDP: E1 blur and refocus Cancel; E2 focus the card root, then Cancel (R9: the 가져오기 button, then Cancel); E3 `aria-hidden` toggle on the shell, then focus; E4 aria-label change, then focus; E5 scroll, then focus | a11y focus still null at +0.3, +1 and +3 s after each |
| run3 R8 | one genuine `tb.mjs next` at +2 s | a11y focus lands on the whole-window WebView node, not on 취소 |

Counts: two clean baselines (R1b, R2, read at +0.5 to +8 s), five interventions in six reps (E2 ran twice: R4 focused the card root, R9 the real primary button), and one swipe rep. Reps R3 to R9 have only the readings taken 0.3 to 3 s after the intervention (applied at about +2.5 s); there is no a11y reading between the pick return and the intervention in them. In every reading taken a11y focus was null apart from after the swipe. CDP polled every 80 ms during every rep, including baselines (a possible perturbation), and run 3 ran in Korean while run 2 switched to English after its restore.

Reading, from these runs only: on this phone the miss is that TalkBack never takes accessibility focus onto the sheet's controls after the picker returns, while the page's DOM focus and the spoken text are right. The 2026-12-04 finding of focus staying on the picker row `item_root` appeared only in a run that used an `adbg pick` (UiAutomation dump) before the return; without that dump the focus was null, so a harness effect of the dump is possible; no pair of runs with and without the dump was taken, so it stays a hypothesis. None of the five web-layer interventions moved a11y focus, including a manual blur and refocus at +2.5 s. Whether the code's own post-pick refocus (`PICK_REFOCUS_SETTLE_MS`, 600 ms) ran in these reps is not logged. Limits: one phone, nine reps, no TalkBack or WebView build recorded.

## Against the 2026-12-11 repro (`Agents/stages/372/REPRO.md`)

That run used a CDP file chooser (no window return) and saw the miss once in three reps; reps 2 and 3 landed a11y focus on Cancel, apparently because a11y focus already sat on the WebView node (left by the rep-1 control swipe; inferred there, not logged). This run used the real DocumentsUI picker: a11y focus was null in every reading taken and never landed on Cancel. That fits the earlier reading (a): TalkBack follows a DOM focus event into the page only when it already holds a11y focus in that window. The one untested lever is therefore giving the WebView node a11y focus before the DOM focus, which no web-layer call can do; it is the Tier 2 route. The maintainer was shown the nine-rep result and the six failed interventions when choosing to park; this paragraph is the part of REPRO.md the question did not repeat in that question, recorded so a later reopening starts from it.

## Disposition

Maintainer ruling 2026-12-15 (MC-12100, AskUserQuestion in the tbfocus session, answer "Park / close as known limit"): park #372 as a known limit rather than build a native bridge; no application change. The sheet's headline, size and consequences are announced, and one swipe reaches the WebView. A native accessibility-focus bridge (Tier 2) is the only route the evidence leaves, and is not planned.

## Run notes

- Run 1 stopped at the lease helper (its own result file records only the downgrade error; the version and the uninstall are from this session's `dumpsys package` read and the maintainer's AskUserQuestion answer): the pinned APK was older than the installed 0.1.2 (versionCode 1002), `INSTALL_FAILED_VERSION_DOWNGRADE`. With the maintainer's answer the app was uninstalled on phone 1 (synthetic, already pm-cleared) and the base build installed.
- Run 2 hit the guard's PICK-LOCK after an unscrolled `pick`; it stopped and raw taps were used from then on.
