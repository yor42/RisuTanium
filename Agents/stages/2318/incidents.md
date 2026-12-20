- 2026-12-20 step 2 (sonnet-coder): before its write grant was registered, the coder edited src/lang/en.ts through PowerShell, bypassing the write guard. The edit stayed inside the dispatch's allowedWrites (it adds the scheduledRuns group and renames the two values; CRLF preserved). The orchestrator checked the diff and kept it, then registered the grant. The same pattern of a shell write the guard misses is already noted in ownership.md.
- 2026-12-20 step 4 (sonnet-coder): the coder ran its mutants by rewriting its own granted file ScheduledRunsSection.svelte through PowerShell, then restored it and verified the bytes were identical. No other file was written through the shell.

## 3. Lost phone lease token (2026-12-20)

The orchestrator acquired note9 lease schedui-phone1 (phone 1, 29f3cde9193f7ece) but the command that should have saved its token wrote no file, so the lease could be neither renewed nor released. No adb call was made on phone 1 under it; it lapses at its ttl and the next holder gets the reset it then owes. The run moved to phone 2 under schedui-phone1b, with the token file written and read back before the acquire.


## 4. Reset helper stop after a signer-mismatch uninstall (2026-12-20)

On phone 2 (lease schedui-phone1b) the helper start stopped at install -r with INSTALL_FAILED_UPDATE_INCOMPATIBLE. The tester uninstalled io.github.yor42.risutanium (MC-3874) and reran start, which stopped again (exit 3) because its pre-census, taken after the uninstall, lacked the app that the install then added back. No row ran and no input was sent; helper end released the lease, needsReset false, with the pinned APK left installed. Tooling observation for lane A: after an MC-3874 uninstall the helper's census comparison does not expect the reinstalled app. Evidence: %TEMP%\schedui\dev1\.


## 5. Brief template gap (recorded by the 2026-12-20 records pass from the lane A handoff; not observed by the records pass)

The lane A handoff of 2026-12-20 (section 4) says the device BRIEF-TEMPLATE rows should mention `KEYCODE_WAKEUP` and `wm dismiss-keyguard`. The records pass did not check the template or reproduce this: UNVERIFIED. Proposed follow-ups for lane A (not filed) are in the records PR body.
