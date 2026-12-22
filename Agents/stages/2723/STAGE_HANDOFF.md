# Stage handoff, #2723 (guard `pick --confirm folder` exit 4 on phone 2 "ALLOW ACCESS TO")

Branch `claude/pickconfirm` off `origin/main` 9b6f9cbea. Tier 1 (one needle in a test-covered dev tool, no product or storage contract; no lock or protected-node logic touched).

**Cause.** Phone 2 runs an English UI. Its uiautomator dump writes the save-bar button as `text='ALLOW ACCESS TO "NAME"'`: the value holds raw double quotes, so the attribute is delimited by single quotes. The #2683 needle (`tq`) assumed `text="ALLOW ACCESS TO &quot;NAME&quot;"` and was written from the screenshot, never matched a real dump. Phone 1 is Korean (`text="'NAME'에 ..."`), which the `tb` needle matches, hence exit 0 there. Measured through the guard on phone 2 (dump in `%TEMP%\risu-b715\pickconfirm\run2\picker-dump.xml`, 36 KB, at the storage root where the button names GALAXY NOTE9): container_save > LinearLayout idx 0 > Button idx 0 shape matches the needles apart from the quoting; `grep` of the `tq` pattern on that dump finds nothing. Phone 1 dump (Korean) in `run1`.

**Fix.** `adbg.mjs`: new key `tr` (single-quoted attribute form), added to `treeSpec`, the lenient list, the exactly-one check (now over tb/tq/tr, message shows all three statuses) and the bounds choice. No other needle, PICK-LOCK, overlap or `pick --id` logic changed.

**Tests.** `test/pick-saf-folder.test.ps1` AL8 to AL10 (synthetic dumps; AL8 red on the unfixed guard: exit 4 and no tap; AL9/AL10 guard against widening: another folder name and the save screen with a filename field stay refused). Command: `pwsh -NoProfile -File Agents/Tools/device-guard/test/pick-saf-folder.test.ps1 -GuardPath <adbg.mjs>`.

**Device.** See the PR body for the live row on phone 2.

**Next.** D-13 (second-phone `.rtb` restore, #2592) can be scripted on phone 2 once this merges.
