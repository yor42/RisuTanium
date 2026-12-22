# STAGE_HANDOFF: nrb batch (#2690 reattach before the first-run/recovery screen, #2523 MC-15045 one marker clear)

Base `origin/main` `969e2dac5`, branch `claude/nrb`. One Gate 1, one implementation, one Gate 2 (MC-14550). Tier 2 (boot order and the interrupted-restore marker lifecycle). Refs #2396, #2545, #2595, #2597. Start any later stage only after the maintainer is asked (MC-3621, MC-3622).

## Batch sizing

Of the five staged issues, only #2690 and the TypeScript part of #2523 (MC-15045) share files and mechanism: the two boot followers, `restoreMarker.ts` and `bootstrap.ts`. The rest were split out:
- #2566 (native inflate of method-8 asset entries) rewrites `process_entry`/`ingest_page` in `native_rtb_restore.rs`, the same loop a #2523 runner convergence would generalise, so it needs its own Tier 2 session. The deflate design the issue cites (2506 "stage S2", NR-DEF-*, MD1..MD8) is not in the repository; its designer writes it fresh. It adds `miniz_oxide =0.9.1` as a direct dependency (`Cargo.toml` plus the app's entry in `Cargo.lock`, which already holds 0.8.9 and 0.9.1).
- #2523 part A (Rust runner convergence of `native_import.rs` and `native_rtb_restore.rs`) stays open: after #2566, and the maintainer decides whether to converge at all.
- #2522 (bounded detach) is not triggered: F5 (#2507) is open and its device rows have not run.
- #2528 (stall line on the notification) needs the maintainer's strings; Kotlin plus 8 Android `values*` folders, a different mechanism from #2522.

## What this batch delivered

- `src/ts/bootstrap.ts`: on Tauri, `nativeImportAtBoot` and `nativeRtbRestoreAtBoot` run once, right after `sweepAllWriteTemps` and before `runStore2Boot`, inside `holdAdoptedClears()`. So a copy a reloaded page left running is adopted (job flag, `backupLoad` busy entry, reattach card) before the first-run/recovery screen, the install, maintenance and the drains. The late block keeps `restoreInterruptedAtBoot([binSlot, rtbSlot])` (store2 mode, after install) with the early decisions (default `'status-failed'`), then `nativeExportAtBoot`.
- `src/ts/drive/restoreMarker.ts`: adopter registry. `adoptRestoreMarker()` registers synchronously; `end('shown' | 'kept' | 'none')` removes it in one chain link; the key is deleted only when the last adopter ends, one showed the text, none ended without it and no owner is live. `holdAdoptedClears()` is the boot hold. `clearAdoptedRestoreMarker()` remains as a one-shot adopter with no production caller.
- `nativeImport.ts`, `nativeRtbRestore.ts`: followers adopt in their synchronous prologue (the `.rtb` follower only for the reattach card; a handover never adopts); the text path ends `'shown'` after `alertNormal`, give-up and catch end `'kept'`. The AtBoot functions take an optional `beforeFollow`, awaited (errors logged) on the adopt branch only.
- `src/ts/storage/store2/ui/bootText.ts`: `applyBootScreenLanguage`, used by the boot screen and as `beforeFollow`, so the early card and text use the boot screen's language (MC-15221).
- `rtbBootRestore.ts`: comment only. No `en.ts`, locale, Rust, Kotlin, format or key change.

## Decisions (`Agents/mc/nrb.md`)

MC-15220 (product ruling, both followers before the screen), MC-15221 (product ruling, boot-screen language), MC-15222 (product ruling, a follower ending on a stop/read-only page shows its text and deletes), MC-15223 (scope cut, a stalled copy blocks a boot-screen restore; follow-ups #2522, #2528). MC-15224..15229 unused. This batch builds the deferred parts of the scope cuts MC-15041, MC-15043 and MC-15045.

## Gates

- Sizing (investigator, `sizing.md`), plan (designer, `PLAN.md` r1), MC-778 grilling (`grill.md`, 2 questions asked: MC-15222, MC-15223).
- Gate 1 r1 `opus-reviewer`: [EDITORIAL], 0 substantive; E1-E9 carried as the MC-329 checklist (`CHECKLIST.md`). Senior-advisor not used: no stored-format change, cheap to reverse.
- Implementation: one `sonnet-coder` (exact instance grant, revoked after hand-back).
- Gate 2 r1 `opus-reviewer`: [EDITORIAL], 0 substantive; F1, F2, F4 comment fixes applied by the orchestrator and checked by a `doc-verifier` (`edv.md`); F3 is PR-body wording. Reject streak: 0.
- Reports (scratch): `%TEMP%\risu-b715\nrb\` `sizing.md`, `PLAN.md`, `grill.md`, `g1.md`, `CHECKLIST.md`, `impl-report.md`, `impl.diff`, `g2.md`, `edv.md`.

## Evidence

- Reproducers red on `969e2dac5` (pristine `git archive` copy), green after: T1, T2b, T5, T7 with E6 (a boot `.bin` lands after the early close: no second text, key absent), T8, T10, TB1, TB2, TB4. Guards T2, T3, T9, TB3, TB5, TB6 and the existing RM, RK, R1, T23, T11 (reworked per E1), G1 and M12 rows.
- Mutants: the plan's M1-M14 all killed (implementer). Gate 2's own G1-G14: 12 killed; G6 and G14 (catch path ends `'shown'`) survived, see limitations.
- Targeted runs: 19 files, 964 tests (implementer); orchestrator rerun of 7 core files, 234 passed, and of the 3 files touched by the editorial fixes, 42 passed. Gate 2: all 34 `src/ts/bootstrap.*.test.ts` files pass. `pnpm check` 0 errors (implementer, run slot). CI is the full run.

## Device rows OWED (not run)

Note 9 via lease and the adbg guard, synthetic files, never the Fold 7. Picker taps need the maintainer; reloads by CDP.
- DN1 (replaces nra DV4): `pm clear`, first-life screen, pick `.rtb` (tap), reload mid native copy: card over the boot screen in the system language; restore tap shows the busy error and opens no picker; end text on the screen; re-pick of the same file lands; relaunch shows no text.
- DN2 (MC-15043 removed): as DN1, then after the end text pick a different `.bin` (tap): it lands, no interrupted text follows, none at relaunch.
- DN3: live profile, Settings native `.rtb`, reload mid-copy: card before Home, end text once; record the card language with system language different from the saved one.
- DN4: Settings native `.bin` with a captured link (tap), reload mid-copy: as DN3.
- nra DV1-DV3 remain owed as recorded in `Agents/stages/2595/STAGE_HANDOFF.md`.

## Known limitations

- KL1 (MC-15221): a card adopted before install keeps the boot-screen language until it ends; the end text after install uses the saved language.
- KL2: a `'status-failed'` early read is not retried after install. The boot check then keeps the marker for that slot, unless the other slot's follower shows the text this launch (then the key is deleted; the person saw the one text).
- KL3: a follower that ends without text keeps the marker, so the next launch may show the notice again although another follower showed it.
- KL4: a reload during a native export that lands on a boot screen shows the export card only after install (unchanged).
- KL5: #2523 part A (Rust runner convergence) is not done.
- KL6 (MC-15223): a stalled copy blocks a boot-screen restore (busy message only) until the app process ends; #2522, #2528.
- KL7: the follower catch path (`'kept'` on a throw from the card update or poll sleep) has no dedicated row; Gate 2 mutants G6/G14 survived. Reachable only by a throw in those two calls; the code ends `'kept'` by inspection.
- KL8: plan test T6 (boot pick refused while busy) was not written; AS3 holds by the unchanged `refuseBackupLoadWhileBusy` call before any input is created, plus T5 (the busy entry exists at dispatch entry).
- The early end text can replace a boot alert on screen (a failed boot's `alertError`, the nightly warning); prompts and queued notices are not affected.

## Next

#2566 own session; #2523 part A after it, once the maintainer decides; #2522 after F5 (#2507); #2528 after the maintainer picks strings.
