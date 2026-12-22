# STAGE_HANDOFF: nra batch (#2595 E1 `.rtb` interrupted-restore notice, #2545 boot restores use the native copy, #2597 `.bin` interrupted-import notice)

Base `origin/main` `1d9429ed8`, branch `claude/nra`. One Gate 1, one implementation, one Gate 2 (MC-14550). Refs #2463, #2396, #2506, #2507, #2690, #2523. Start any later stage only after the maintainer is asked (MC-3621, MC-3622).

## What this batch delivered

- `src/ts/drive/restoreMarker.ts`: a presence-only marker at `derived/restore-interrupted/restore.flag` (MC-15046; supersedes the unshipped `rtb.flag` of the #2463 design). Set by the run's `BusyHandle` owner after every refusal and before the first asset or inlay write; cleared by that owner before the first finish notice and reload, and at every other reached end before the busy entry ends. A follower clears an adopted marker only after it shows `nativeImportReattachDone`. One promise chain, every link bounded (3 s). Tauri store kind only (MC-14758). Any bytes mean present (MC-14756); a failed set proceeds and logs (MC-14757).
- `.rtb` (#2595): set in `copyRtbEntries` (page and boot shell, JS and native arms); clears in `rtbRestoreFinish.ts`, `rtbRestoreEntry.ts`, `rtbBootRestore.ts`; `nativeRtbRestoreAtBoot` returns a `SlotDecision`; the boot check in `bootstrap.ts` runs after `nativeImportAtBoot` and `nativeRtbRestoreAtBoot`, before maintenance and the drains, and stays silent while a slot is followed or its status failed.
- MC-15044: the boot shell closes a finished, unclosed native `.rtb` job (`closeEndedNativeRtbJob`) before copying when its own run will not open one; never a copying job, never blocking, no-op off Tauri.
- `.bin` (#2597, MC-15042): set at the shared point before the first write in `backuplocal.ts` (native, in-page and boot imports); owner clears before the landed notices and in `restoreFile`'s `finally`; `nativeImportAtBoot` returns a `SlotDecision` and its follower clears after its text.
- #2545 (MC-15040): new leaf `src/ts/drive/importPickLink.ts`; `loadBackupAtBoot` arms the pick token before `click()` on Android Tauri and passes the captured link through `routeBootPickedBackup` to `runRtbBootRestore`; the Welcome first-run strip is removed (the opened-route strip removal is mechanism-only: that route's link is a desktop path). The boot `.bin` stays on the in-page copy. A null capture falls back to the in-page copy.
- No `en.ts`, locale, Rust, Kotlin or fixture change.

## Decisions (`Agents/mc/nra.md`)

MC-15040 (product ruling, Welcome included), MC-15041 (scope cut, boot-screen reload gap, #2690), MC-15042 (product ruling, every `.bin` route), MC-15043 (scope cut, stale `.rtb` job after a boot `.bin`, #2690), MC-15044 (product ruling, stale-job close), MC-15045 (scope cut, two followers, #2523), MC-15046 (product ruling, key). MC-15047..15049 unused.

## Gates

- Sizing (investigator), MC-778 grilling (0 new questions), plan by the designer (`PLAN-r1.md`, then `PLAN.md` r2), implementation checklist `CHECKLIST.md`.
- Gate 1 r1 `opus-reviewer`: [REJECT] 1 substantive (stale finished job after a boot rerun, fixed under MC-15044). Senior-advisor on the permanent key: proceed with named changes (applied). Gate 1 r2: [EDITORIAL], 0 substantive.
- Implementation: `sonnet-coder` S1 (E1 `.rtb`), S2 (`.bin`), S3 (#2545); the orchestrator added a test-only mock of the marker module in `nativeImport.test.ts`.
- Gate 2 r1 `opus-reviewer` xhigh: [REJECT] 4 substantive (a form feed in a comment; three verification gaps: boot-shell native set row, `.bin` reproducers red only by import failure, exporter/sweep guard). Remediated by a fresh `sonnet-coder`. Gate 2 r2: [EDITORIAL], 0 substantive; its two test-comment editorials applied by the orchestrator. Reject streak: 2 (Gate 1 r1, Gate 2 r1); no escalation needed.
- Reports (scratch): `%TEMP%\risu-b715\nra\` `sizing.md`, `grill.md`, `g1.md`, `adv1.md`, `g1r2.md`, `s1-report.md`, `s2-report.md`, `s3-report.md`, `g2.md`, `fix1-report.md`, `g2r2.md`.

## Evidence

- Reproducers red on `1d9429ed8` (pristine `git archive` copies), green after: boot check rows, end-to-end `.rtb` chain (real copy abandoned, real `loadData()` twice: 1 then 0 notices), `.bin` RB1/RB2, stale-job RK1/RK2/RK4, boot-native RK8, #2545 routing rows. Mutants: S1 all listed killed; S2 12/12; S3 8/8; Gate 2 r1/r2 reviewers' own mutants killed.
- Sweep `src/ts/drive src/ts/bootstrap src/ts/storage`: 1072 files passed; 4 files (5 tests) timed out under load and pass alone (145/145). Touched files after remediation: 24 files, 633 tests passed. `svelte-check` 0 errors (9 pre-existing warnings). CI is the full run.

## Device rows OWED (not run)

Note 9 via lease and the adbg guard, synthetic files, never the Fold 7. DV3/DV4 need the maintainer's own taps on the native picker.
- DV1 (E1): Settings `.rtb` small restore, force-stop mid-copy, relaunch: notice once; relaunch again: none; a completed restore: none.
- DV2 (#2597): native `.bin` with a captured link, force-stop mid-copy, relaunch: notice once; CDP reload mid-copy: reattach card, one text, then none.
- DV3 (#2545): `pm clear`, first-life boot screen, pick `.rtb`: native copy (copy card bytes, KeepAliveService "Restore line shown") and commit; settles whether the host bridge is bound at the boot screen. Welcome first-run `.rtb`: native too.
- DV4 (MC-15041, MC-15044): reload during DV3's copy: boot screen, no card, re-pick refused while copying; after the copy ends a re-pick of the same file lands with no new native open; relaunch: no interrupted text.

## Known limitations

K6/KB6 (a kill between the commit and the clear shows one redundant notice; the rerun is safe); MC-15041; MC-15043; MC-15045; KN2b (if closing the earlier finished boot-screen job fails, a completed restore may be followed by the text once).

## Left for the next batch

#2566 (native inflate: Rust plus `rtbRestoreCopy.ts`, own mutant set), #2523 (runner convergence, now also MC-15045), #2522 (only if a hang is seen), #2528 (needs a product decision on strings), #2690 (reattach before the boot screen).
