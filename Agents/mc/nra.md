# nra batch decisions (#2595, #2545, #2597)

MC block MC-15040..MC-15049. Asked 2026-12-22 by the nra ticket session; lane A folds these entries.

### MC-15040 — The Welcome first-run restore also uses the native copy, 2026-12-22

Kind: product ruling. #2545 covers every first-run and recovery `.rtb` restore: the boot-screen picker (first-life and recovery) and the Welcome first-run route in `backupRouter.ts` keep the file's content link, so they take the native copy on Android when the plan qualifies, like the Settings and opened-file restores. Desktop stays on the in-page copy (no content link). Completes the part MC-14520 deferred.

### MC-15041 — A reload mid boot-screen native copy shows the boot screen again, not the reattach card, 2026-12-22

Kind: scope cut. Decided only to bound the nra batch (#2545). If the page reloads while a native copy started from the first-run or recovery screen runs, the next page shows that screen again with no reattach card, and a second restore is refused as still running until the copy ends; copied files are kept. Accepted as a known limitation. Deferred part: running the reattach check before the first-run/recovery screen. Follow-up: #2690.

### MC-15042 — The interrupted-import notice covers every `.bin` import route, 2026-12-22

Kind: product ruling. #2597 extends the E1 marker and one-time notice to the native `.bin` copy, the in-page `.bin` copy and the boot `.bin` import, from the one point before the first write that all three share. The notice is the same `nativeImportReattachDone` text (MC-14754).

### MC-15043 — A stale boot-screen `.rtb` job may show the interrupted text once after a `.bin` lands, 2026-12-22

Kind: scope cut. Decided only to bound the nra batch. After a reload mid boot-screen native `.rtb` copy (MC-15041), if the person waits for the copy to end and then imports a different `.bin` from the boot screen, going live closes the stale `.rtb` job and shows "The backup restore was interrupted..." once although the `.bin` landed. Accepted as part of the MC-15041 limitation. Deferred part: removing the case by running the reattach check before the boot screen. Follow-up: #2690.

### MC-15044 — A boot-screen `.rtb` rerun closes a finished, unclosed native job, 2026-12-22

Kind: product ruling. When a first-run or recovery `.rtb` restore will not use the native copy (nothing left to copy natively, or no content link) while a finished native `.rtb` job from an earlier, reloaded page is still open, the restore closes that job before copying, so a completed restore is never followed by the "restore was interrupted" text at the next launch.

### MC-15045 — Two native followers at one launch may lose one interrupted notice, 2026-12-22

Kind: scope cut. Decided only to bound the nra batch. If a native `.rtb` follower and a native `.bin` follower run at the same launch, one can delete the shared marker before the other ends, so one interrupted notice may be lost (never a wrong write). Known limitation in the PR body. Deferred part: one clear for both followers. Follow-up: #2523.

### MC-15046 — The interrupted-restore marker key is `derived/restore-interrupted/restore.flag`, 2026-12-22

Kind: product ruling. One presence-only key, `derived/restore-interrupted/restore.flag`, serves both `.rtb` and `.bin` restores. It supersedes the unshipped `derived/restore-interrupted/rtb.flag` of the #2463 design. The contract is on the exact key: from this build on its presence means "show the interrupted notice once, then delete", whatever its bytes (MC-14756, MC-350); it never gains meaningful bytes, and a later need to tell kinds apart adds a new key. A landed restore of either kind clears it.
