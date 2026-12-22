# #2463 design r2: `.rtb` restore resume after a process kill (option E)

Docs-only revision of r1 after Gate 1 r1 [REJECT] (`g1.md`) and the senior-advisor "proceed with named changes" (`adv1.md`). Base `8262c0059` (worktree `resume-design`). Labels: SOURCE-READ (file:line at this base), MEASURED, INFERRED, UNMEASURED, EXTERNAL. MC-14285 is `Kind: scope cut` (background only). Rulings MC-14750..14758 are decided (section 13). Sections 1-5 are r1, condensed, with the touched lines amended. Sections 6-8 are rewritten.

## Summary

1. A kill mid-copy already leaves a safe, resumable state. What is missing is a notice.
2. A cursor saves almost nothing and is unsafe if trusted. MC-14751 rules it out.
3. E1 is a presence-only marker at `derived/restore-interrupted/rtb.flag`; N1 found nothing that carries or deletes that key.
   - Set: once, at the `copyRtbEntries` choke point.
   - Cleared: only by the run that set it. On the committed path this happens before the first finish notice; at every other reached end, beside the busy-entry end.
   - Read: by an awaited boot check placed after `nativeRtbRestoreAtBoot` and before maintenance and the launch drains.
   - Scope: the Tauri app only (MC-14758). TypeScript only: no change to Rust, Kotlin, `en.ts` or the locales.
4. The build starts once F5 P7 (#2507) shows that the rerun completes correctly (MC-14750).
5. Tests: 7 regression reproducers (DESIGNED, NOT DEMONSTRATED), guards for every clear site and boot branch, and 19 mutants.

## 1. What a kill mid-copy leaves today

- **Temp files.** At most one `risu-write-*.tmp` per worker. The next process's startup walk removes them in all 10 store directories (`app_fs.rs` 75-76, `lib.rs` 1017-1028). SOURCE-READ.
- **Renamed files.** Each file is synced before its rename, and directories are flushed when the job ends. A process kill keeps them; a power loss may drop recent renames. SOURCE-READ / INFERRED.
- **Orphan assets.** Above 50,000 assets they stay until a manual clean-up (`sweep/params.ts` 26, `run.ts` 344-348). Below that they stay at least 24 h (`ageRecord.ts`). The sweep never runs during a restore (`maintenance.ts` 96). Losing them costs progress, never data. SOURCE-READ.
- **Persisted state.** Nothing persists for the copy: `SLOT` is a process static (`native_rtb_restore.rs` 326). The only persisted restore state is the store2 bulk marker at I4. A kill in I1..I3 can leave grants cleared (sizing; out of scope). SOURCE-READ.
- **Next launch.** `nativeRtbRestoreAtBoot` finds `none` and returns with no notice (`nativeRtbRestore.ts` 564-593). SOURCE-READ.
- **Picked file.** The pick is GET_CONTENT, VIEW or SEND, and only SAF trees keep a grant (`SafTreeOps.kt` 27). Whether the others could be made persistable is EXTERNAL.
- **Kill routes.** Swipe (`stopWithTask="true"`), force-stop, update, low-memory kill, crash. A reload on the native route is not a kill: the page reattaches (MC-14400, MC-14522). A reload on the JS loop ends the copy.

## 2-4. Rerun cost, cursor, options

- **Rerun.** Re-pick, verify, listing, plan, then copy of the remainder. Hash-named assets of equal size are skipped (`rtbAssetPlan.ts` 148-153).
- **What a cursor could save.** At most part of the listing and plan, and the CRC re-read of literal names. It cannot skip the re-pick, verify, or the listing, which is the authority.
- **Measured anchor.** A Note 9 restore of 200k files took 297 s to copy and 5 min 45 s in total, so all non-copy phases took about 48 s (MEASURED, F3 D13). The rerun's pre-copy time at 450k is UNMEASURED; F5 P7 measures it.
- **Why a trusted cursor is unsafe.** A lost rename (power loss) or a removed file (sweep, manual clean-up) makes it skip a missing asset, and the commit then leaves a hole in the library.
- **F5 "2 h" row.** It is the busy-token backstop (`src/ts/process/memory/busyActions.ts` 70; restores use 24 h, 74). Neither limit kills a job.
- **Options.**
  - E1 interrupted notice: chosen (MC-14750).
  - E2 cursor: never (MC-14751).
  - E3a survive swipe-away: no (MC-14752).
  - E3b confirm line: scope cut (MC-14753).
- `saveLeftoverNotice` (`en.ts` 5649) has no application caller. Only `src/lang/productName.test.ts` 74 lists the key.

## 5. Recommendation

- No cursor.
- E1 as one Tier 2 ticket, once F5 P7 shows that a rerun after a real force-stop completes correctly (MC-14750). "Correctly" means: 0 temps after relaunch, the plan reports the copied assets as present, and the rerun commits with no missing asset.
- A correct but slow rerun still builds E1. P7's timing feeds a separate listing/verify follow-up.
- E1 waits for F4 (#2506) transitively. Re-base the plan on F4's merged `rtbRestoreCopy.ts` and `nativeRtbRestore.ts` before the build's Gate 1.

## 6. E1 build ticket

**Scope.**
- Platforms: the Tauri app on Android and desktop (MC-14758). The Node server does no marker I/O.
- Copy arms: native and the JS loop (desktop, the native fallback, and sealed `.rtb` before F4).
- Routes:
  - `runRtbRestore`: Settings, opened file, Welcome.
  - `runRtbBootRestore`: first-life offer, recovery screen.
  - #2545 inherits the set through `copyRtbEntries`.
- Out of scope: the `.bin` import (MC-14755).
- No string, locale, Rust, Kotlin or fixture-JSON change.

**Key: `derived/restore-interrupted/rtb.flag` (N1).** It sits beside `derived/plugin-boot/` (`pluginBootGuard.ts` 26). Nothing carries or deletes it:

- **Rust key gates.**
  - The first path segment `derived` is a store directory (`store_keys.rs` 10-22).
  - `ungated_remove_refusal` refuses only the commit and fence keys, `store2/` and `native-reply` (`store2_gate.rs` 137-179).
  - `remove_key` never recurses (`app_fs.rs` 39-52).
  - Non-test `remove_dir_all` exists only in `reply_store.rs` 661 and 881, under its own `native-reply` root (53, 256-260), and in a measurement scratch (`measure_bakeoff.rs` 620). The other hits of the 388 (33 files) are in `#[cfg(test)]` modules.
  - The startup walk removes only temps. `native_export.rs` clears only `derived/export-staging` (330-347).
  - `src-tauri/tests/fixtures/android-boundary.json` names `derived/` only as an allowlisted store directory and in vector/temp fixtures; nothing there carries or deletes keys, and a key under an existing directory needs no new entry. No Kotlin code names `derived/` (its `delete()`/`listFiles` sites are the update cache, the exit-record ring and the outbox).
- **Page listings.** I checked the non-test call lines of `.list`, `.listSized`, `.listRevisions` and `.countPrefix` under `src` (query `\.(list|listSized|listRevisions|countPrefix)\(` excluding `*.test.ts`: about 81 to 84 lines depending on helper-directory exclusion, Gate 1 r2 counted 81). Variable prefixes resolve to `assets/`, `inlays/`, `store2/`, the vector and lore prefixes, the folder-undo blob prefix or the separate native-reply store. Each one takes a named prefix, and none lists `derived/` or `''`.
  - The `.bin` export lists `assets/` (`backuplocal.ts` 532, 579).
  - The `.rtb` export lists the assets and `derived/chromemory-vectors/` (`rtbExportSources.ts` 135, `sideStores.ts` 219). The restore's side clear lists only that vectors prefix (346).
  - The sweeps list `assets/`, `inlays/`, and the two vector prefixes (`run.ts` 225, `inlayRun.ts` 151, `vectorPersist.ts` 320, `loreVectors.ts` 519).
- **First-life clear and seed.** `startupClear` is the store2 gate's `abandonClear` (`boot.ts` 194-210), and the gate removes only `store2/` keys and the fence (`store2_gate.rs` 191-197). `bootSeed.ts` lists only backups.

**Contract.** The header of the new `src/ts/drive/restoreMarker.ts` states it.
- From the E1 build on, the key's presence means one thing: an `.rtb` restore began copying in a process that reached no end of that run. The next writable app boot shows `nativeImportReattachDone` once, then deletes the key.
- The content is a fixed ASCII constant. No reader branches on it, and it holds no name, link, key, count, time or base.
- The header gives the policy difference from the plugin-boot sibling. That record has a payload a newer build needs, so it is kept (`pluginBootGuard.ts` 12-19). This key has none, so any bytes count as present, as in `restart_marker.rs` 7-11.
- Writes use the plain atomic `write(key, bytes, 'unconditional')`, never the durable class (`src/ts/storage/tauriDurableWrite.ts` 38-54).
- Set and delete run as links of one promise chain in the module; the owner is recorded inside the set's chain link, not after an `await` in the caller. The boot read is not a chain link: it runs outside the chain, bounded by the 3 s race, so a Settings restore's set never queues behind it. The boot delete is a chain link and re-checks the live owner when it executes. Every chained link is bounded (as `pluginBootGuard.ts` `WRITE_WAIT_MS` bounds its writer wait), so a stuck store cannot hang a restore before its first write.

**S1 module.**
- `markRestoreStarted(busy)`
  - Acts only when the app store kind is `tauri` (as `pluginBootAsk.ts` 28).
  - Awaits the write. On success it records `busy` as the live owner.
  - On failure it logs and the run stays a non-owner (MC-14757). It never rejects.
- `markRestoreEnded(busy)`: deletes only if the live owner is that same `busy` object, then clears the owner. A missing key counts as success; a failed delete is logged.
- `clearAdoptedRestoreMarker()`: the follower's delete, only when no live owner exists.
- `restoreInterruptedAtBoot(slot)`: the boot check (S4).
- The owner is the run's `BusyHandle`. `hold.busy` is the shell's handle (`rtbRestoreHold.ts` 85), so copy, finish and shell all name the same object.

**S2 set.**
- Where: in `copyRtbEntriesUnlogged`, after the C0 refusals (`refuseWhileBusy`, `assetJobs`), the `openWriter` check and the state, just before the first copy branch (`rtbRestoreCopy.ts` 686-713).
- Awaited, once per run, so it has returned before the native `start` or the first JS write.
- Nothing is written before the set. Every end after it is a reached end listed in S3.

**S3 clears (owner only).**

1. **Page commit.** In `finishRtbRestore`, after `restoreSides` settles (resolved or rejected) and before the first awaited notice or the `store2ImportDone` wait, so before `markReload` and `reload` (`rtbRestoreFinish.ts` 221-243). `markRestoreEnded` is awaited at both call sites and never rejects (it logs a failed delete).
   - In its catch: before the `restoreSavedReloadOrRestart` wait (246-255).
   - `RtbFinishHold` gains `busy`.
2. **Boot-shell commit.** In `runRtbBootRestore`, after `applySides` settles (resolved or rejected; the B11 `catch` also clears, so a throwing `landedFactsOf` or `applySides` cannot skip it) and before the first `deps.notice` (`rtbBootRestore.ts` 424-435). This comes before both the `exit` return and the first-life reload.
3. **Every other reached end.** In each shell's `finally`, beside the busy-entry end (`rtbRestoreEntry.ts` 175-181, `rtbBootRestore.ts` 537-541). All of these clear, because the shell or the screen after it has already told the person:
   - `stopped`;
   - `unknown` (`store2ImportUnconfirmed`, 144-152);
   - `unconfirmed` (158-161);
   - the finish catch (163-174; cleared before its text);
   - in the boot shell: `not-started`, `reclassify`, `blocked`, `exit`, the gate throw, and CANCELLED after the copy.

   Non-owners delete nothing: a run refused at C0, a settings-only run, an ended prepare, a failed set.
4. **Handover** (`nativeRtbRestore.ts` 489-493). The page shell has shown its failure and clears as owner in its `finally`. The follower without a card clears nothing.
5. **Reattach follower.** It calls `clearAdoptedRestoreMarker()` only after the alert that shows `nativeImportReattachDone` (553-556). On give-up (536-540) and in the catch (545-549) the marker stays, so the failure is safe: a missed clear costs at most one extra notice.

**S4 boot check.**
- `nativeRtbRestoreAtBoot` now returns its decision:
  - `none`;
  - `closed` (the job was opened, planned or refused);
  - `following`;
  - `status-failed` (a status error or the outer catch).
- `bootstrap.ts` awaits the check inside `if (isTauri)`, right after `await nativeRtbRestoreAtBoot()` (652-658). That is before `startStore2Maintenance` (664) and the drains (674-686). The check never throws.
- What it does:

| Case | Action |
|---|---|
| Page is not `store2` (read-only) | No read, no notice, no delete. `unset` cannot occur here: `assertPageMayGoLive` (265) throws first. |
| `following` | Nothing. The follower owns the end text and the clear. |
| `status-failed` | Nothing; the marker is kept. |
| `none` or `closed`, read fails or times out (3 s, as `READ_WAIT_MS`) | No notice, no delete. |
| `none` or `closed`, key present with any bytes (MC-14756), no live owner | `queueNotice(language.nativeImportReattachDone)`, then delete on the chain, unless a live owner exists by then. `queueNotice` (`alertPrompts.ts` 253-262) queues behind the boot notices, is never overwritten and is not awaited. |

- Why after `saveDb()` (570): the key is outside store2, and the check needs the slot decision.
- The UI is live from `loadedStore.set(true)` (539), so a restore started from Settings or a drain may set the marker during the check. The chain and the live-owner rule protect that marker.

**S5 start-up route.** After a kill there, the next launch shows the first-life or recovery screen again, unchanged.
- If the person restores there, the new run becomes owner (its set overwrites the old marker).
- If they start fresh, the page tail shows the notice once. That is true: they can restore the same file from Settings.
- No first-life UI change.

**Expected files.**
- New: `src/ts/drive/restoreMarker.ts`.
- Changed: `rtbRestoreCopy.ts`, `rtbRestoreFinish.ts`, `rtbRestoreEntry.ts`, `rtbBootRestore.ts`, `nativeRtbRestore.ts`, `src/ts/bootstrap.ts`.
- Tests: as listed in section 7.

**Invariants.**
- I1: the key never enters a `.bin`, a `.rtb` or the export staging (MC-175, MC-223, MC-774 unchanged).
- I2: no store2 unit, no commit key, no `dbWriteLock`.
- I3: no secret, link, name or count (MC-14292).
- I4: on the native route, a reload mid-copy shows the reattach card and one end text, never the boot notice (MC-14522). On the JS loop, the next boot shows the notice.
- I5: the forward contract is presence-only (MC-350 via MC-14756).
- I6: only the owner, or the follower for an adopted marker, deletes it. The boot check deletes only when no live owner exists.
- I7: no I/O on the Node server.

**Failure scenarios.**

| K | Event | Next launch |
|---|---|---|
| K1 | Kill before the set | No notice |
| K2/K3 | Kill in C1 (either arm) or C2 | Notice once |
| K4 | Kill in I1..I3 | Notice once |
| K5 | Kill in I4 before the flip | Notice once. The bulk marker belongs to this owner and is cleared at boot (row 9, `boot.ts` 200-209; INFERRED, D1), so the rerun is not refused (`store2RestoreBulkMarker`). |
| K6 | Kill after the flip, before the clear (side data, seconds) | Notice although the restore landed. Accepted residual of the design's own trade-off (section 10: clearing at the flip would make a kill during the side data silent); the window's length is UNMEASURED (`side.chromemory-vectors` scales with the library). The rerun is safe; its pre-copy cost is about 48 s at 200k on a Note 9 (MEASURED) and UNMEASURED at 450k. Carried as a one-line known limitation in the E1 PR body. |
| K6b | Kill during a finish notice | No notice |
| K7 | Native `done`, page frozen, kill before I0 | Notice once |
| K8 | Set fails | The restore proceeds; the failure is logged; the run is a non-owner; an older marker stays |
| K9 | Two launches | Notice once |
| K10 | Reload mid native copy | Reattach card, one end text, marker cleared |
| K11 | Kill during a reattach follow, or the follower gives up | Notice once |
| K12 | Status call fails | No notice, marker kept |
| K13 | Read fails / unreadable bytes | No notice, kept / notice once, deleted |
| K14 | Read-only page | Neither notice nor delete |
| K15 | Restore started during boot | Its marker survives |
| K16 | Node server | Nothing |
| P1 | Power loss in the writeback window after the set | No notice (as before); accepted |
| P2 | Power loss in the writeback window after a clear | One redundant notice; accepted |
| D | Desktop downgrade meets a newer marker | Generic notice once, then deleted (MC-14756) |

## 7. Required tests for E1

Conventions:
- **Boot.** `vi.resetModules()`, then `loadData()` in the harness of `bootstrap.nativeReattachOrder.svelte.test.ts`. It runs over the same `MemoryByteStore` (`src/ts/drive/tests/rtb/rtbInstallFixtures.ts`), injected with `injectAppStore(store, 'tauri')`. It uses the real `nativeRtbRestoreAtBoot`, with `rtbNative` status `{state:'none'}` unless a row says otherwise.
- **Notices.** Counted by the `queueNotice` and `alertNormal` spies together, for the text `language.nativeImportReattachDone`.
- **Phase 1.** Runs the real producer, `copyRtbEntries` on `planOfBytes(writeRtbFile(...))` (MC-329), through the real shell where a row names one.
- **Pre-fix base for the reproducers.** `8262c0059`, then the build's merge base. Every import used exists before the fix.

| id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| R1 | K2/K9, JS arm. The first asset write never settles; the run is abandoned. Boot twice. | Regression reproducer, DESIGNED, NOT DEMONSTRATED | `8262c0059`: "one notice on boot 1" fails with 0. No reattach card and no `rtbNativeClose` in either version. | Real copy, memory store |
| R2 | K7 (R2a: `rtbNativeFake` ends `done`) and K2 native (R2b: left `copying`), abandoned. Boot with status `none`. | Regression reproducer, DESIGNED, NOT DEMONSTRATED (native arm) | 0 notices; also asserts that no follower ran | `rtbNativeFake`, `nativeRtbRestoreFake` |
| R3 | Start-up route. Real `runRtbBootRestore` whose `reread` never settles. Boot with store2 boot `store2`. | Regression reproducer, DESIGNED, NOT DEMONSTRATED | 0 notices | `rtbBootRestore.test.ts` harness |
| R4 | Owner rule. Run A is copying (abandoned). Run B reaches the real copy, is refused at C0 and ends its shell. Boot. | Regression reproducer, DESIGNED, NOT DEMONSTRATED | 0 notices | `rtbRestoreEntry.svelte.test.ts` deps, install calling the real copy |
| R5 | K11. Boot with status `copying`; close fails `FOLLOW_CLOSE_ATTEMPTS` times. Next boot `none`. | Regression reproducer, DESIGNED, NOT DEMONSTRATED | Next boot: 0 notices | `nativeRtbRestoreFake` |
| R6 | K12. Boot A: status throws. Boot B: `none`. | Reproducer at boot B (DESIGNED, NOT DEMONSTRATED); guard at boot A (0 notices, passes before the fix) | Boot B: 0 notices | Status mock |
| B3 | K15. A boot whose key read is gated; a Settings restore sets the marker before the gate opens. Kill, then boot. | Reproducer at the last boot (DESIGNED, NOT DEMONSTRATED) | Last boot: 0 notices | Gated memory store |
| G1 | Success on the page shell. Real `finishRtbRestore`; the `notice` dep records `store.has(key)` at each call. Then boot: 0. | Compatibility guard (passes before the fix: no marker exists) | n/a | `rtbRestoreFinish.svelte.test.ts`; notices forced |
| G1b | Success on the page shell with no skipped or left-out lines and `flushed !== false` (no notices); `markReload` records `store.has(key)`: false. Kills the mutant "clear not awaited". | Compatibility guard | n/a | `rtbRestoreFinish.svelte.test.ts` |
| G2 | K6b. The first `notice` never settles; then boot. Page shell (G2a); boot shell, both first-life and `exit` (G2b). | Compatibility guard (passes before the fix) | n/a | As G1; `rtbBootRestore.test.ts` |
| G3 | Every reached end in S3 clears. Boot after each. | Compatibility guard (passes before the fix) | n/a | Shell harnesses |
| G4 | K10. Status `copying`, then `done`. The boot check queues nothing; exactly one end text, after the close; key absent; next boot 0. | Compatibility guard (before the fix: one follower text) | n/a | `nativeRtbRestoreFake` |
| G5 | K8. An old marker from phase 1; run 2 lands with its marker write failing; boot shows 1 notice. | Post-fix behaviour test (needs a failure aimed at the key) | n/a | Memory store with injected failure |
| G6 | Handover. The page shell fails while the native job copies; key absent; boot 0. | Compatibility guard | n/a | `rtbRestoreNative.svelte.test.ts` |
| B1 | K13. Read throws or times out: 0 notices, key kept. Garbage, empty or 1 MiB bytes: 1 notice, key deleted. | Post-fix behaviour test | n/a | Memory store |
| B2 | K14. Read-only page with a phase-1 marker: 0 notices, key kept. | Post-fix behaviour test | n/a | Bootstrap harness |
| B4 | Slot `opened`, `planned` or `refused`: the job is closed, then 1 notice. | Guard for the close (passes before the fix); the notice is post-fix | n/a | Status mock |
| F1 | `.rtb`, `.bin` and native export staging of a store that holds the key: nothing names it. | Compatibility guard | n/a | Real exporters (`exportBranches*`, `nativeExportFake`) |
| F2 | The asset, inlay, vector, lore and write-temp sweeps, and the side clear, all leave the key. | Compatibility guard | n/a | Real sweep env fakes |
| F3 | The setter's bytes equal the constant: ASCII, with no name, link, number or key. | Post-fix behaviour test | n/a | Setter output |
| N1 | K16. Store kind `node`: no `derived/` write, no boot read. | Post-fix behaviour test | n/a | Memory store, kind `node` |
| D1 | K5. A real install abandoned after `openHeldBulk`; a store2 boot with the same owner clears it; a second install opens. | Diagnostic, then guard (passes before and after if the premise holds; a failure becomes a product question) | n/a | `commitFixtures.ts`, replay corpus `surprise_s1_owner_startup_clear` |

## 8. Mutants to kill

| Mutant | Must fail |
|---|---|
| M1 remove the set | R1, R2, R3 |
| M2 page clear after the notices | G1, G2a |
| M2b boot-shell clear after the notices | G2b |
| M3 no committed-path or `finally` clear | G1, G3 |
| M4 boot check ignores `following` | G4 |
| M5 `finally` clear without the owner check | R4 |
| M6 key under `derived/chromemory-vectors/` | F1, F2 |
| M7 delete without queueing the notice | R1 |
| M8 `status-failed` treated as `none` | R6 boot A |
| M9 read failure treated as unreadable | B1 |
| M10 check runs on a read-only page | B2 |
| M11 Tauri-kind gate dropped | N1 |
| M12 boot delete ignores the live owner or the chain | B3 |
| M13 follower clears on give-up | R5 |
| M14 follower never clears | G4 |
| M15 setter writes a payload | F3 |
| M16 reader accepts only the exact constant | B1 |
| M17 set before the C0 refusals | R4 |
| M18 a failed set still owns | G5 |

**Device rows** (Note 9 only, through the lease and the adbg guard; synthetic `.rtb`; never the Fold 7; Tab S9 only if asked).
- **P7, F5:** a 200k native restore, `am force-stop` at about 40%, relaunch.
  - Count `risu-write-*.tmp` under `assets/` with `run-as` (expect 0).
  - Re-pick, then record `present`, the phase times, and a committed rerun with no missing asset.
  - Second arm: kill after `done` while the page is hidden.
- **E1:** a small restore, force-stop mid-copy, relaunch: notice once. Relaunch again: no notice. A completed restore: no notice.

## 9. Product questions

All answered (section 13).

## 10. Risks and trade-offs

- One permanent key (MC-350). It is payload-free, so it never needs migrating.
- K6 residual. Clearing at the flip instead would make a kill during the side data silent.
- The start-up route shows the notice only after the first-life or recovery screen (S5).
- The queued notice is deleted at once. A kill before the person reads it loses it, which is no worse than before E1.
- F4 edits the same files: re-base first. #2545 inherits the set. #2523 and #2521 are unaffected. A force-stop of a #2522 or #2528 stall lands in K2.

## 11. Premises

- **Reopened this round:**
  - N1;
  - the `derived/` plain write (`src/ts/storage/tauriDurableWrite.ts` 38-54);
  - `hold.busy` (`rtbRestoreHold.ts` 85);
  - finish and boot-shell order (`rtbRestoreFinish.ts` 218-257, `rtbBootRestore.ts` 420-541);
  - shell ends and texts (`rtbRestoreEntry.ts` 115-185, `en.ts` 887, 4893, 5808);
  - boot order (`bootstrap.ts` 265, 539, 570, 652-686);
  - `queueNotice` (`alertPrompts.ts` 253-283);
  - follower and boot branches (`nativeRtbRestore.ts` 489-593);
  - precedent (`pluginBootGuard.ts`, `pluginBootAsk.ts`).
- **INFERRED:** the bulk-marker clear at boot (`boot.ts` 194-210); D1 tests it.
- **Confirmed by Gate 1 r1:** temps, plan skip, sweep limits, slot, pick routes, `stopWithTask`.
- **Inherited from sizing:** the I1..I3 side effects.
- **MEASURED:** the Note 9 timings.

## 12. Open items

- None blocking. The start gate is F5 P7 (#2507). Re-base on F4 before the build's Gate 1.

Artifacts: this file only. No repository writes.

## 13. Maintainer rulings (2026-12-22, `Agents/mc/resume-design.md`)

| Question | Answer | MC |
|---|---|---|
| Q1 kill handling | Build E1 once F5 P7 shows that the rerun after a kill completes correctly (committed, no missing asset). A correct but slow rerun still builds E1. | MC-14750 (product ruling) |
| Q2 cursor + OPEN_DOCUMENT | Never | MC-14751 (product ruling) |
| Q3 swipe keeps copying | No | MC-14752 (product ruling) |
| E3b confirm line | Not in this ticket, build later | MC-14753 (scope cut) |
| Q5 wording | Reuse `nativeImportReattachDone` | MC-14754 (product ruling) |
| Q5 `.bin` import | Not in this ticket, build later | MC-14755 (scope cut) |
| Q4 unreadable marker | Generic notice once, then delete | MC-14756 (product ruling) |
| Q6 set failure | Proceed and log | MC-14757 (product ruling) |
| Platform | Tauri app only (Android, desktop) | MC-14758 (product ruling) |

**MC-14756 wording note** (applied in `Agents/mc/resume-design.md`). The entry now reads: "MC-350 still applies as a forward contract: from the E1 build on, the presence of the marker key means 'show the interrupted notice once, then delete the key', whatever its bytes; later builds keep that meaning and add no fields." Kind unchanged.

## Finding dispositions

| Item | Fixed where / rejected why |
|---|---|
| G1-1 success clear point, post-commit window, K6 wording, unstated ends | FIXED: S3 items 1-4; K6 restated, K6b added; G1, G2, G3; M2, M2b |
| G1-2a start-up route | FIXED: S5; R3. N1 shows that `startupClear` and the seed cannot reach the key |
| G1-2b ordering, platform, read-only | FIXED: S4 placement; chain plus live owner (B3, M12). `if (isTauri)` is now correct under MC-14758. Read-only branch (B2, M10) |
| G1-3 notice vs follower text | FIXED: status `none` at boot, no-follower assertions, arm named per row (R1 JS, R2 native); G4 exact count; M4 |
| G1-4 key location, Rust claim | FIXED: N1; no Rust or boundary-JSON change; placement justified in S4 |
| G1-5 editorials | FIXED: I4/K10; busyActions path and saveLeftoverNotice in sections 2-4 |
| G1 maintainer question, slow P7 | FIXED: MC-14750 rewording (sections 5, 13) |
| G1 non-blocking: Node, status error | FIXED: MC-14758, N1 test; `status-failed` branch, R6, M8 |
| G1 simpler path | FIXED: one module, one set, owner clears in two files plus the boot shell |
| Advisor C1, C2 | FIXED: key after N1; presence-only contract; F3, B1; M15, M16 |
| Advisor C3, C4 | FIXED: S2, S3; R4, R5, G5; M5, M13, M14, M17, M18 |
| Advisor C5 | FIXED: S4 table; B1-B4, R6 |
| Advisor C6, F1, F2 | FIXED by MC-14758 and MC-14750 |
| Advisor C7 | FIXED: plain awaited write; P1, P2 |
| Advisor C8 | FIXED: K5, D1 |
| Advisor C9 a-f | FIXED: R4, G2, R6, B1, B2, G5 |
| Advisor N1, N3, N4 | FIXED: section 6; S4 (`unset` unreachable; plugin ask at 444 runs earlier); section 5 and device rows. N2 not needed (app-only) |
| MC-14756 three conditions | FIXED: payload-free, read failure is not unreadable, read-only does not delete; wording note in section 13 |

## Gate 1 round 2 editorial dispositions

Gate 1 r2 (`opus-reviewer`): [EDITORIAL], 0 substantive. Applied by the orchestrator: E-1 chain wording in S1 (boot read off the chain, chained delete re-checks the owner, owner recorded in the set link, bounded links); E-2 "awaited; never rejects" and row G1b; E-3 B11 `catch` clear; E-4 K6 attribution and UNMEASURED; E-5 N1 wording, query and paths; E-6 wording note marked applied. Builder note from r2: the E1 boot rows need the real `nativeRtbRestoreAtBoot` (the existing reattach-order test mocks it), via a sibling file or a per-test unmock.
