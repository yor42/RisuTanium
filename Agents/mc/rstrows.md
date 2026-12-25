### MC-16430 — The Android restore tone plays only while files are copied inside the page, 2026-12-25

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, 2026-12-25; offered "Keep for fallback only (Recommended)", "Retire it completely", "Keep it as it is", "Not in this ticket, build later"): keep the tone for the fallback only. A normal Android restore, whose files the native job copies, no longer plays the keep-alive tone and so no longer takes the phone's audio focus. The tone still plays when the app has to copy the files inside the page. This amends MC-14140 (tone for the whole length of every restore) and MC-14141 (tone tied to the busy kind). It settles the "D stays until F ships" condition of MC-14290.

Stated to the maintainer with the question: with the screen off a normal restore still copies its files, but the final save may wait until the app is opened again; the effect on another app's music was not tested with a real player.

### MC-16431 — Four device checks of #2507 are accepted as not run, 2026-12-25

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, 2026-12-25; offered "Accept all four (Recommended)", "Accept, but track Android 15", "Keep #2507 open"): accept all four, so that #2507 can close.

- A real restore longer than 2 hours: it needs about 47 GB of small files; a run with shortened time limits passed.
- The 6-hour limit on background work of Android 15: both Note 9 phones run Android 10.
- The log line when the native side refuses a sealed backup's key: only code tests can trigger it.
- The command counts of one cold desktop `.rtb` restore: the restore itself worked.

### MC-16432 — Which restores hold the tone after MC-16430, 2026-12-25

Kind: product ruling

**Session decision under MC-16430.** The tone starts where an in-page file copy starts (an `.rtb` with assets to copy and no usable native link or a refused native job; a `.bin` on the page route) and is held through the restore's `backupLoad` entry, so it stops at every end of that restore. It does not start for: a native copy, a native job followed after a reload, a restore from an earlier saved version (it copies no files), and an `.rtb` whose assets are all on the phone already, even when inline images are still written in the page. The maintainer may redirect the last case.

### MC-16433 — A normal Android restore may wait for the app to be opened again before its last step, 2026-12-25

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, 2026-12-25; offered "Accept the wait (Recommended)", "Tone for last step only", "Accept now, build later", "Tone for whole restore"): accept the wait. Shown with the question: on a Note 9 with the screen off, the native job copied all files, and the last step (final save, reload) began only after the screen came on, in 4 of 4 runs; Home came about 9 to 15 seconds after that. The build before MC-16430, which plays the tone, finished by itself in 2 of 2 runs. If Android closed the app during the wait, the same file would have to be restored again; this did not happen in waits of about 4 minutes. This settles the "may wait" stated with MC-16430.
