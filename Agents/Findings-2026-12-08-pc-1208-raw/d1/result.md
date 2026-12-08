STATUS: RAN, all D1 rows observed (a, b, c, d); no attempt succeeded

## Summary
Exe copy d1\RisuTanium.exe: size 103397888, sha256 262B41573FDD592E5646B06A47715DA047190FE7D66F3322007F8AEFA90887CF (matches the supplied hash). Run script d1\scripts\d1.mjs; raw log d1\raw\d1-log.txt (final run), d1\raw\d1-log-run1.txt (first run, see Disclosures). PIDs d1\pids.txt (5312, 53660), launch env d1\launch-readback.txt. WebView2 (Browser field): Edg/158.0.4370.61. CDP port 9961 (free at start).

## Pre-checks
LOCALAPPDATA profile CreationTime 2026-11-16 18:06:54; APPDATA same date. Top-level entries: EBWebView, `.cookies` (2 B file), `.folder-roots` (dir) - accepted by maintainer amendment. `.folder-roots.json` absent at first start. No RisuTanium process at start.

## D1-a fresh start (final run, file absent beforehand)
Launched pid 5312. First paint 655 ms after spawn: title "RisuTanium", readyState interactive, 4 body children. File then existed: size 18 bytes (brief expected 22; `{"v":1,"roots":[]}` is 18 characters), mtime 2026-12-08T03:00:35.598Z.

## Attempts (all by Node fs; every result is the error, none succeeded)
Alias printed by `cmd /c for %I in (...)`: `C:\Users\yor42\AppData\Local\IOGITH~1.RIS\FOLDER~1.JSO` (file part FOLDER~1.JSO as expected).

| attempt | D1-b (run 1 of app) | D1-c (relaunch) | D1-d (after folder_forget_all) |
|---|---|---|---|
| long read | EBUSY errno -4082 | EBUSY -4082 | EBUSY -4082 |
| long append | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| long rename | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| long delete | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| 8.3 read | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| 8.3 append | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| 8.3 rename | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |
| 8.3 delete | EBUSY -4082 | EBUSY -4082 | EBUSY -4082 |

(Node maps Win32 error 32 to EBUSY; the numeric Win32 code itself was not read.) File size/mtime unchanged by the attempts (18 B, 03:00:35.598Z).

## D1-c relaunch
After close (below), from a separate process the file opened for read: 18 bytes `{"v":1,"roots":[]}`, mtime unchanged. Relaunch pid 53660: first paint 596 ms, title "RisuTanium", readyState complete; file held (table).

## D1-d write path
`window.__TAURI_INTERNALS__.invoke('folder_forget_all')` via CDP Runtime.evaluate: reply `ok:{}` (not refused). mtime moved 03:00:35.598Z -> 03:00:40.616Z, size 18. Eight attempts held as in the table. `Get-ChildItem -Force -Filter '.folder-roots*'` in the exact folder after: `.folder-roots` (1), `.folder-roots.json` (18), `.folder-roots.json.aside-dev-pc-1208` (18). No temp or side names other than the aside I created. Same listing after final close.

## Teardown
Closing: CDP `Browser.close` alone closed the webview but left the host process alive with the hold still in place (run 1: still alive and file EBUSY 20 s later; the CDP port refused connections). `Process.CloseMainWindow()` on my own PID (verified exe path = the d1 copy) then exited it within ~500 ms, in both launches of the final run. Final readback: no RisuTanium process, no msedgewebview2 with dev-pc-1208 in its command line, port 9961 has only TIME_WAIT entries (owner 0).

## Disclosures
- Run 1 (log d1-log-run1.txt): my 8.3 alias parse was wrong (quoted path), so its short-name attempts returned ENOENT, not a test; long-name attempts were EBUSY x4 with the file held. Browser.close did not exit the app; I sent CloseMainWindow to my own PID (verified path), it exited, then the post-exit read in that run was not reached cleanly (the run script aborted at EBUSY before exit). That run created `.folder-roots.json` (18 B). Before the final run I renamed it to `.folder-roots.json.aside-dev-pc-1208` (kept, not deleted) so D1-a was a true fresh start. The aside file still exists in the profile folder.
- The Browser.close behaviour (host process survives, hold persists) is an observation for the orchestrator: the app does not exit on webview browser close.
- The brief's 22-byte expectation does not match the 18-byte observed content; content was read once (after exit) and is exactly `{"v":1,"roots":[]}`.
- No folder pick, no OS input, no external requests made by me; `.cookies` and `.folder-roots` untouched.
