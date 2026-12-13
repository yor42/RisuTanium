STATUS: DONE - #1634 S-D PASS, #1964 PASS (counts reported), #1956 PASS

Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C3. Phone 29f3cde9193f7ece (SM-N960N read back by guard getprop). Port 6270 only. Build: MEASURE main 8acea431a as left by C2 (no reinstall, no pm clear). No lease verb called. Guard log: adb-commands.log. Wrapper g.ps1 (serial/ports from cfg.json; grep of my copies found only a comment mentioning 6311, no foreign serial/port default).

Method: Settings > Backup & Files > "Restore from a backup file" (same UI accepts .bin), first YES, second YES + CDP file chooser (pick.mjs, in-page File, sha256 of each file equals manifest.json), then the memory-confirm YES by CDP touch (tapyes.mjs, element-at-point checked). No older-backup confirm appears for a .bin. Nothing was pushed to the phone (no fixture to remove).

## Table
| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| #1634 S-D, arm K (knob `risu-measure-rtb-block=main`) | PASS | Import completed, Home "Characters (485)". Ring: three notes `bin gunzip worker=0 main=1 reason=disabled` | m-ringhist.log (last line with the notes), m-poll.log, m-lt.json |
| #1634 S-D, arm W (knob removed) | PASS | Import completed, Home "Characters (485)". Ring: three notes `bin gunzip worker=410 main=0` (worker path used) | w-ringhist.log, w-poll.log, w-lt.json |
| #1634 S-D `save gunzip` note | NOT OBSERVED | No `save gunzip` note in either arm; after the reload the ring global did not even exist (nothing pushed), so the whole-file decode of 1 MiB or more was not exercised by this import flow | w-ringhist.log, q.mjs readback (TypeError: ring undefined) |
| #1634 S-D worker loading under CSP | PASS | CDP watcher (Log.entryAdded, Runtime.exceptionThrown, console error/warning, securitypolicyviolation listener via addScriptToEvaluateOnNewDocument) running through arm W and its reload: no CSP violation, no exception. Only entries: net::ERR_INTERNET_DISCONNECTED for openrouter.ai and raw.githubusercontent.com (Wi-Fi off, app's own fetches). worker=410 main=0 | csp-watch.log |
| #1964 sort remount | PASS (counts below) | Mounted window 32 cards / 8 rows (grid, scrollTop 0). Each of 8 sort changes (name, recent, order, name, order, recent, name, order): added 32-36 cards and removed 32-36 cards, 8-9 rows added and removed; kept keys 0-2 of 32; mounted count stayed 32. So tiles remount, but only the mounted window (about 1x the window), not the 505 tiles. Not remounting every tile of the library | sort-results-top.json (first run), sort-results-mid.json, probe sortprobe.mjs |
| #1964 sort tap-to-settled | soft | Last DOM mutation after the change event: 221, 208, 210, 108, 185, 166, 172, 182 ms (top run); mid-scroll run (scrollTop 6032, 48 cards mounted): 243 ms, then 169 ms. One long task of 111 ms in one of 10 sorts; none in the others | same json files |
| #1964 scroll/readability | PASS | After a sort the list resets to scrollTop 0 (as designed by resetToken); mid-list run went 6032 -> 0 with 48 -> 32 cards mounted. Screenshot shows Sort "Name" and tiles Amber Anchor, Amber Beacon, ... readable | sort-1-name.png (mid-run), sort-3..8 pngs; sort-1/2 of the top run were overwritten by the mid run |
| #1956 open time | PASS | Cold start (force-stop, am start), Synthetic 0, sidebar, Character, Character Display, tap "Additional Assets": first row mounted 583 ms (cold 1), 750 ms (cold 2, after a second cold start); settled 821 / 855 ms. Old figure 12.6 s. Long tasks after the tap: 177 ms and 97 ms (cold 1) | open-cold1.json, open-cold1.png, open-cold2.json |
| #1956 mounted DOM | PASS | document node count 1267 before the tap, 1601 after (21 asset cells / 22 inputs mounted; aria-setsize 20000); during a full scroll max 1965 nodes, max 45 rows mounted | open-cold1.json, scroll-through.json |
| #1956 scroll whole list | PASS | Scripted scrollTop sweep, 1608 steps of 697 px (clientHeight 774, scrollHeight 1,120,431), 92.9 s. Largest gap between mounted rows 8 px (the row spacing); no blank gap over 24 px at any step beyond the 32.7 px end padding; last row aria-posinset 20000, name extra19999 reachable; screenshot shows extra19987..extra19999 | scroll-through.json, scroll-end.png (first sweep with a 2 px threshold flagged every step because of the 8 px spacing: superseded-scroll-through-gaprule1.json; a sweep started at the end: superseded-scroll-through-from-end.json) |
| #1956 edit persisted | PASS | Real CDP touch on the extra19999 name field, 20 X typed (value extra19999 + 20 X). After a character switch and back the last row read the new value; after a force-stop and cold relaunch the last row again read `extra19999XXXXXXXXXXXXXXXXXXXX` | typing.json, transcript readbacks (last two inputs: extra19998, extra19999XXXXXXXXXXXXXXXXXXXX) |
| #1956 per-key typing cost | soft figure | 20 key events (keyDown+keyUp + 2 rAF round trip): median 407 ms, mean 410 ms, max 494 ms; each key produced a long task of 314-428 ms. The PR names this cost as not addressed | typing.json |

## Soft figures, #1634 (page ms; the three notes were each seen three times)
- Arm K: longest long tasks in the import window 160, 144, 136 ms; 46 long tasks, sum 3,543 ms (window 321000-344000 page ms). Import window about 321 s to 343 s page time (about 22 s).
- Arm W: longest 153 ms (at the tap), 113, 98 ms; 35 long tasks, sum 2,594 ms (window 211000-238000). Import about 211 s to 237 s page time (about 26 s). Commit: streamed build 8,864 ms (W) versus 8,016 ms (K).
- The long-task API reports only tasks of 50 ms and above. Differences between arms are one sample each and not a conclusion.
- Poll evaluations stalled during the main-thread arm (CDP calls unanswered for stretches); the ring was read from the poller's history file.

## Disclosures (deviations, incidents, forms outside the template list)
- Guard forms beyond the template list, all accepted (exit 0), playground profile: `shell getprop ro.product.model`, `shell dumpsys battery`, `shell dumpsys thermalservice`, `shell pidof`, `shell am force-stop`, `shell am start -n .../.MainActivity`, `forward tcp:6270 localabstract:webview_devtools_remote_<pid>`, `forward --remove`, `forward --list`, `reverse --list`, `shell pm list packages -3`, `shell sha256sum /data/app` (Permission denied, read-only probe).
- Setup mishaps, all superseded and not used as evidence: (1) arm K attempt 1 and 2: my poller (armpoll2) and autoyes were killed by the lib.mjs 45 s watchdog unless env NOWD=1 is set; the ring was lost at the reload; the imports still completed (485 characters). Their files are superseded-a1-* and superseded-a2-*. Arm K was then redone (third attempt) with NOWD=1, which is the data above. So the 485-character library was imported four times in total (2 superseded K, 1 K, 1 W). (2) in the final K attempt autoyes tapped YES on the memory confirm but the dialog stayed (known miss); I tapped again with tapyes.mjs (host epoch 1797128814806); idle time before it is my miss.
- Sort changes were made by setting the Sort select's value and dispatching a `change` event through CDP (not a native-picker tap), because the Sort control is a native select.
- Programmatic scrollTop sweeps (not finger flings) for the scroll test. Programmatic page scroll made the Home menu button leave the screen once (scrollTo(0,0) recovered it).
- Phone thermal read before arms: CPU 33.4 to 35.0 C (one 40.0 reading waited out before arm W; 34.1 to 34.2 around the sort and cold-open runs, slightly above the 34.0 gate of C1 but below 36.0).
- Wi-Fi off at start and end; the app's own fetches fail with ERR_INTERNET_DISCONNECTED (logged by csp-watch.log, harmless).
- No state hand-edited; localStorage `risu-measure-rtb-block` set to `main` for arm K and removed for arm W (readback null). `risu-measure-import` stays `on` from C1.
- Own host processes: all pids in pids.txt exited or were stopped (read back: all running=False).

## End state
- App installed (MEASURE 8acea431a, test-keystore resigned by C1), left on the assets20k library (20 characters, Synthetic 0 holds 20,000 additional assets, row extra19999 renamed to extra19999XXXXXXXXXXXXXXXXXXXX by the typing test), app pid 18090 in front on the Additional Assets screen.
- `forward --remove tcp:6270` exit 0; `forward --list` shows only the other phone's forward (2ac80128013f7ece tcp:6310, not mine, untouched); `reverse --list` empty (I created none).
- net-status at start and end: `wifi_enabled=off associated=no validated=no`.
- Census at end (census-end.txt): 23 `pm list packages -3` lines, same count as C1/C2; no `dev.risu.*` package; io.github.yor42.risutanium present. Not line-diffed against C2.
- No fixture files were pushed, so none to remove. Lease not renewed or released by me.
