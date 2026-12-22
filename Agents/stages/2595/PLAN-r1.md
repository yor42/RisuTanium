STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# nra batch plan r1: #2595 (E1), #2545 (boot and Welcome native copy), #2597 (.bin interrupted notice)

## Summary
- One Tier 2 batch: one marker module, one key, one boot check. E1 (#2595) is the accepted design in `Agents/stages/2463/DESIGN.md` sections 6-8 and 13 (cited below as "D6", "D7" and so on), re-based on `1d9429ed8`. The only changes are the key path and the module name; every anchor is re-read.
- #2595: the marker is set once in `copyRtbEntriesUnlogged`, after C0 and after F4's `nativeLinkOf`. Only the owner clears it, on every reached end. The boot check runs after `nativeRtbRestoreAtBoot` and now also waits for `nativeImportAtBoot`'s decision.
- #2545 + MC-15040: the boot picker (`loadBackupAtBoot`) arms the import-pick token on Tauri Android and passes the link through `routeBootPickedBackup` and `BootRouterDeps.loadRtb` to `runRtbBootRestore`. The two Welcome first-run strips are removed. No change to `rtbBootRestore.ts` is needed for the copy itself.
- #2597 + MC-15042: the same marker covers every `.bin` route. It is set at `writeMayHaveBegun = true` in `backuplocal.ts` and cleared by the owner before `announceStore2Import`, right after `commitBootImport`, and in `restoreFile`'s `finally`. `followNativeImport` clears an adopted marker only after `nativeImportReattachDone`.
- Key decision for the senior-advisor: one generic key, `derived/restore-interrupted/restore.flag`.
- No Rust, Kotlin, `en.ts` or locale change. Tauri app only. The marker carries no payload.
- One open product question (Q1, recommended: accept as part of the MC-15041 limitation).

## Requirements and scope
- **In scope.**
  - #2595 as D6 (MC-14750 start condition met: P7 census E, 0 missing of 97211, `R4-kill-rerun-P7-result.md`:49).
  - #2545 as MC-15040: the boot-screen picker (first life and recovery) and the Welcome first-run picker and opened-file routes keep the content link. Android only.
  - #2597 as MC-15042: native, in-page and boot `.bin` imports.
  - MC-14754: reuse `nativeImportReattachDone`. MC-14756: presence-only, any bytes. MC-14757: a failed set proceeds and logs. MC-14758: Tauri only.
  - MC-14751/14752: no cursor, no swipe change.
- **Out of scope.** #2566, #2523, #2522, #2528 and #2690 (the reattach check before the boot screen, deferred by MC-15041, a scope cut). E3b (#2596, MC-14753 scope cut). MC-14520 is background only; it is superseded by MC-15040.
- **User workflow and its boundaries.**
  - A person whose restore or import was killed (swipe, force-stop, crash, update, low-memory kill), or whose page reloaded during an in-page copy, sees "The backup restore was interrupted. Restore the same backup file again to finish." once at the next writable app boot. A second boot shows nothing.
  - A reload during a page-started native copy shows the reattach card and then the same text once (MC-14522), never twice.
  - On the boot screen (MC-15041): a reload mid native copy shows the screen again with no card. A second pick is refused with `backupLoadWorkInProgress` until Rust ends the copy. After that the pick is accepted: Rust's `install` closes the ended job, `native_rtb_restore.rs`:744-761. Once the page goes live, the reattach card shows and then the text once.
  - Nothing changes for a completed restore or import, a refusal, or a stop the person was already told about.

## Approach and stages (one sonnet-coder writer, in order)

**Changed contracts** (the critical ones go to opus-reviewer at Gate 2):
- C-A, new persisted key and presence contract (MC-350 via MC-14756). Persisted read/write/delete lifecycle.
- C-B, `nativeRtbRestoreAtBoot` and `nativeImportAtBoot` return a `SlotDecision`: `'none' | 'closed' | 'following' | 'status-failed'`.
- C-C, `BootRouterDeps.loadRtb(file, target, native?)` and `routeBootPickedBackup(file, target, deps = {}, native?)`. The parameter is appended, so existing positional calls and the test index asserts (`backupRouterBoot.svelte.test.ts`:129) are unchanged.
- C-D, `PickedRoute.native` doc: a first-run `.rtb` restore now reads the link.
- C-E, `RtbFinishHold` gains `busy` (D6 S3.1).

**S1: E1 module, `.rtb` set/clears, boot check** (D6 S1-S4, unchanged except the key and the decision input).
- New `src/ts/drive/interruptedRestoreMarker.ts`. It is named so as not to be confused with the store2 bulk "restore marker".
  - API as D6 S1: `markRestoreStarted(busy)`, `markRestoreEnded(busy)`, `clearAdoptedRestoreMarker()` and `restoreInterruptedAtBoot(slots: readonly SlotDecision[])`.
  - It exports `SlotDecision` and `RESTORE_INTERRUPTED_KEY`, and has one chain and a bounded wait (3 s, as `pluginBootGuard.ts` `WRITE_WAIT_MS` and `pluginBootAsk.ts` `READ_WAIT_MS`).
  - The kind gate copies `pluginBootAsk.ts`:28.
  - Writes use plain `write(key, CONSTANT, 'unconditional')`.
- Set: in `rtbRestoreCopy.ts` `copyRtbEntriesUnlogged`, `await markRestoreStarted(hold.busy)` after `const nativeLink = await nativeLinkOf(plan, all)` (:709) and before the `state` build (:710).
  - REOPENED: C0 is at :696-703, the writer check at :704-708, and `nativeLinkOf` (:553-559) only wipes the sealed key and writes nothing. So the set stays after every refusal, and the sealed-key wipe on a null link is unaffected.
  - `createPipeline` at :714 makes no asset write. The first write is in `copyAssets` or `copyAssetsNative` (:724-726).
- Page clears.
  - `rtbRestoreFinish.ts` `finishRtbRestore`: after `restoreSides` (:221) settles and `leaveCard` (:222), before the first `deps.notice` (:227). Also first in the catch (:244), before `deps.wait(restoreSavedReloadOrRestart)` (:252). For `restoreSides` rejecting, see D6 S3.1.
  - `rtbRestoreEntry.ts` `runRtbRestore`: in the inner `finally` beside `busy.end()` (:179-185). That covers every other end: :148-157, :158-161, :162-165, :167-177.
- Boot-shell clears.
  - `rtbBootRestore.ts`: in B11 after `applySides` (:424) and before the first `deps.notice` (:427), and in the B11 catch (:436).
  - In the outer `finally` beside `busy?.end()` (:537-541).
- Followers (`nativeRtbRestore.ts`).
  - `followNativeRtbRestore` calls `clearAdoptedRestoreMarker()` only inside `if (progress !== null)` after `alertNormal` (:591-594). Never at give-up (:574-578) or in the catch (:583-588).
  - A handover (`card:'none'`, :527-531) clears nothing (D6 S3.4).
- `nativeRtbRestoreAtBoot` (:602-631) returns:
  - `status-failed` at :607-609 and from the outer catch (:628);
  - `none` at :611;
  - `closed` at :614-622;
  - `following` at :625-627.
- `bootstrap.ts` inside `if (isTauri)` (:652-658):

  ```
  const binSlot = await nativeImportAtBoot()
  const rtbSlot = await nativeRtbRestoreAtBoot()
  await restoreInterruptedAtBoot([binSlot, rtbSlot])
  await nativeExportAtBoot()
  ```

  This is before `startStore2Maintenance` (:664) and the drains (:674-686). The read-only and `assertPageMayGoLive` (:265, :368) rules are as in the D6 S4 table.
- Files: `interruptedRestoreMarker.ts` (new), `rtbRestoreCopy.ts`, `rtbRestoreFinish.ts`, `rtbRestoreEntry.ts`, `rtbBootRestore.ts`, `nativeRtbRestore.ts`, `src/ts/bootstrap.ts`. Tests: S1 rows.

**S2: `.bin` (#2597)**
- `backuplocal.ts` `restoreFile(busy, run)`. `busy` is the closure parameter, :3045 (REOPENED).
  - Set: `await markRestoreStarted(busy)` immediately after `writeMayHaveBegun = true` (:3465). That is after the read-only refusal (:3088), the busy refusal (:3092), rule 7 `assetCopyRunning` (:3097-3100), the Cancel lock (:3455) and `assetDeletionSettled` (:3464).
  - It precedes the JS arm (`if (nativePlanned === null)` :3466) and the native `runNativeCopy` (:3818, which first calls `nativeCopy` at `nativeImport.ts`:832). The earlier native open, list and plan write no asset: `nativeImportAtBoot` closes `opened|listed|planned` as "nothing was written", :963-967.
  - Clear on page `landed`: `await markRestoreEnded(busy)` after `progress.leave()` (:4016) and before `announceStore2Import` (:4017). That call shows the notices and then reloads (`storeImport.ts`:1251-1265), so the `finally` is too late.
  - Clear on boot: right after `commitBootImport` returns (:3911-3917), before `settleDeviceConsent`/`showConsentNotices` (:3921-3926) and the skipped notices (:3930-3932).
  - Clear at every other reached end: in `restoreFile`'s `finally` (:4056), after the `nativeJob` close (:4059-4061). That covers refused, unconfirmed, declined, the throw/catch (:4021-4055) and a native copy that threw while Rust still runs (:3810-3813, no in-page follower; the person has seen `backupRestoreFailed`, as D6 S3.4). A second call after an owner clear is a non-owner no-op.
- `nativeImport.ts`.
  - `followNativeImport` calls `clearAdoptedRestoreMarker()` after `alertNormal(language.nativeImportReattachDone)` (:943). Never at give-up (:924-929) or in the catch (:934-938).
  - `nativeImportAtBoot` (:951-976) returns `SlotDecision` with the same mapping as the `.rtb` one: `status-failed` at :956-958 and :973-975, `none` at :960, `closed` at :963-967, `following` at :970-972.
- Files: `backuplocal.ts`, `nativeImport.ts`, `bootstrap.ts` (already passing `binSlot` from S1). Tests: S2 rows.

**S3: #2545 / MC-15040**
- New leaf `src/ts/drive/importPickLink.ts`.
  - It moves `armImportPickToken` there from `backupRouter.ts`:350-355, together with its Tauri Android guard (`backupRouter.ts`:451), and adds `takePickedLink(token): Promise<NativeSource | null>`, with the logic of :466-469.
  - Why a leaf: `backupRouter.ts` imports `backuplocal.ts` statically (:4), and `backuplocal.ts` reaches the router only by a dynamic import (:2788). The arm must run synchronously before `click()` in the same turn, so `backuplocal.ts` cannot use the router's copy without a static import cycle.
  - `storage/pickedNativeSource.ts` `armPickedSource` (:116-120) is a separate save-side copy and is left alone.
- `backupRouter.ts`.
  - `openDomPicker` uses the leaf.
  - `realBootRouterDeps.loadRtb(file, target, native)` calls `runRtbBootRestore(pickedRtbOf(file, native), target)` (:196-200).
  - `routeBootPickedBackup(..., native?)` forwards it to `loadRtb` only. `loadBin` is unchanged, because a boot `.bin` stays JS (`backuplocal.ts`:3238 `boot === undefined`).
  - Remove the strips at :103-104 (`route.firstRun === true ? undefined : route.native`) and :291 (`{ ...opened, native: undefined }`), and update the doc at :64-67.
  - REOPENED: `firstRun` changes only `newerBase` (`rtbRestorePlan.ts`:667), and the plan keeps only a contentUri (:472-473). On desktop, `routePickedSource` passes a `{kind:'path'}` link (:424). The `.rtb` copy ignores that link (`rtbRestoreCopy.ts`:563-565), so desktop stays on the in-page copy.
- `backuplocal.ts` `loadBackupAtBoot` (:2766-2808).
  - `const pickToken = armBootPick()`, using the leaf's guarded arm, before `input.click()` (:2801) and outside `onchange`.
  - In `onchange`, after the empty-pick check, `native = pickToken === null ? undefined : await takePickedLink(pickToken)`.
  - Then `routeBootPickedBackup(file, target, {}, native)`.
- No change to `rtbBootRestore.ts` for the copy. REOPENED: `realBootDeps.copy` already calls `copyRtbEntries` (:156), so `nativeLinkDecision` decides as on the page, and the boot shell inherits S1's set and clears.
- Files: `importPickLink.ts` (new), `backupRouter.ts`, `backuplocal.ts`. Tests: S3 rows, plus rewriting the two T2 first-run rows in `rtbNativeLink.svelte.test.ts`:222-234. They pass the link now, so they become R9 and R10.

## Expected files
- New: `src/ts/drive/interruptedRestoreMarker.ts`, `src/ts/drive/importPickLink.ts`.
- Changed: `src/ts/drive/{rtbRestoreCopy,rtbRestoreFinish,rtbRestoreEntry,rtbBootRestore,nativeRtbRestore,nativeImport,backuplocal,backupRouter}.ts`, `src/ts/bootstrap.ts`.
- Tests: `src/ts/drive/tests/interruptedRestoreMarker.svelte.test.ts` (new, the boot rows over the `bootstrap.nativeReattachOrder.svelte.test.ts` harness), and edits to `rtbNativeLink.svelte.test.ts`, `backupRouterBoot.svelte.test.ts`, `rtbRestoreFinish.svelte.test.ts`, `rtbRestoreEntry.svelte.test.ts`, `rtbBootRestore.svelte.test.ts`, `rtbRestoreNative.svelte.test.ts`, `nativeImportRoute.svelte.test.ts`, `storeImportBoot.svelte.test.ts` and `nativeImport.test.ts`. The coder may add files; it may not weaken an existing assertion except the two T2 rows named above.
- Not touched: Rust, Kotlin, `en.ts`, locales, fixtures JSON, `android-boundary.json` (D6 N1).

## Invariants and compatibility
- D6 I1-I7 hold unchanged. I1 extends to the `.bin` import: the key is under `derived/`, which no exporter or sweep lists. REOPENED by spot check: `derived` appears only as a store directory in `store_keys.rs`:11, `app_fs.rs`:76 and `tauriAtomicWrite.ts`:186; `native_export.rs`:331 handles only `derived/export-staging`. Otherwise INHERITED from D6 N1.
- I8: one key, `derived/restore-interrupted/restore.flag`, for both kinds. Presence-only, any bytes, permanent from this build (MC-350 via MC-14756).
- I9: every set comes after its route's refusals (`.rtb` C0 + `nativeLinkOf`; `.bin` read-only, busy, rule 7 and the Cancel lock) and before its first asset or inlay write. A refused run is a non-owner.
- I10: the boot check shows the notice only when every slot decision is `none` or `closed`. Any `following` or `status-failed` means no read, no notice and no delete. This settles "never while a native slot is live": a live job is either `following` (a follower owns the text and the clear) or unknown (`status-failed`, kept).
- I11: the boot picker arms only when `isTauri && transportKind() === 'android'`, synchronously before `click()`. A null capture or a desktop pick leaves `native` null or undefined, and the boot restore runs the in-page copy as today.
- I4 is amended for the boot route (MC-15041): on the boot screen, a reload mid native copy shows the screen again. After go-live the reattach card and one text show; the E1 notice never shows while the job is in the slot.
- Upstream compatibility (MC-175, MC-223, MC-774): no format change to `.bin` or `.rtb`. Upstream-to-fork `.bin` import keeps working. The set never refuses and a failed set never stops the import (MC-14757).

## Failure scenarios (extends the D6 K table; D6 K1-K16, P1, P2 and D are unchanged and now apply to the generic key)

| K | Event | Next launch / what the person sees |
|---|---|---|
| KB1 | Kill during a `.bin` JS copy (page) | Notice once |
| KB2 | Kill during a `.bin` native copy | Notice once (slot `none` after a process kill) |
| KB3 | Reload during a `.bin` JS copy | Notice once (no follower exists for JS) |
| KB4 | Reload during a `.bin` native copy | Reattach card, then `nativeImportReattachDone` once; the follower clears the adopted marker; the boot check sees `following` |
| KB5 | Kill during a boot `.bin` import copy | The boot screen again (unchanged). A new restore there overwrites and owns the marker; going live shows the notice once (as D6 S5) |
| KB6 | Kill between `.bin` commit `landed` and the awaited clear (one delete) | Notice although the import landed; covered by the K6 limitation wording |
| KB7 | Kill during the `.bin` landed or boot notices | No notice (as K6b) |
| KB8 | `.bin` follower gives up, or a kill during the follow | Notice once (marker kept) |
| KB9 | `nativeImportAtBoot` status fails | No notice, marker kept |
| KB10 | `.bin` refused at read-only, busy or rule 7 with an older marker present | Older marker kept; notice once at a later boot |
| KB11 | `.bin` native copy throws while Rust runs (no in-page follower) | The page shows `backupRestoreFailed`; the owner clears. A reload then shows the existing follower card and text; a kill shows nothing more (already told) |
| KN1 | MC-15041: reload mid boot-screen native `.rtb` copy | The boot screen again, no card. A re-pick is refused (`backupLoadWorkInProgress`, C0 `assetCopyRunning`, before the set, so the old marker is kept) until Rust ends the copy. After go-live: `following`, reattach card, one text, adopted clear. If the process was killed instead: K2 (notice once after go-live, or overwritten by a boot re-restore) |
| KN2 | Boot re-pick after that copy ended but before any follower closed it | Rust `install` closes the ended job (`native_rtb_restore.rs`:756-761). The new run owns the marker; the rerun skips copied files |
| KN3 | After KN1, the person waits for the copy to end, then imports a different `.bin` from the boot screen and goes live | The `.bin` owner clears the marker. At go-live the follower closes the stale `.rtb` job and shows "restore interrupted" once, although a `.bin` landed. See Q1 |
| KN4 | Android boot pick with no host capture (`bind()` absent or nothing captured) | `native` null, in-page copy as today |

## Acceptance scenarios
- A1: D6 K-rows hold for `.rtb` on the page and boot shells, both arms.
- A2: every `.bin` route sets before its first write and clears on every reached end (KB1-KB11).
- A3: Android boot picker restores (first life and recovery) and Welcome restores take the native copy when the plan qualifies. Desktop and null captures keep the in-page copy.
- A4: MC-15041 behaviour (KN1, KN2) with no wrong or duplicate E1 notice while a native job is in a slot.
- A5: no string, locale, Rust or Kotlin diff. Node server: no `derived/` I/O.

## Required tests

Rules:
- The pre-fix base for every reproducer is `1d9429ed8`.
- A reproducer never imports the new modules. It names the key as a string literal and observes through the real boot (`loadData()`, D7 conventions), notice spies and `store.has`. So no pre-fix failure comes from a missing export.
- Every reproducer is DESIGNED, NOT DEMONSTRATED.
- D7 R1-R6, B3, G1-G6, B1, B2, B4, F1-F3, N1 and D1 are kept by reference with the key literal changed. D7's `rtbBootRestore.test.ts` harness is now `rtbBootRestore.svelte.test.ts`.
- Fixtures:
  - `.rtb`: `planOfBytes(writeRtbFile(...))` (MC-329).
  - `.bin`: the binGoldens vectors and `nativeImportFake` used by `nativeImportRoute.svelte.test.ts` (real-producer vectors).
  - Boot `.bin`: the `storeImportBoot.svelte.test.ts` harness.

| id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RB1 | KB1/KB3: in-page `.bin` (JS), first asset write never settles, abandoned. Boot twice | Regression reproducer | Boot 1 expects 1 notice; gets 0 | Gated memory store, `LoadPickedLocalBackup` |
| RB2 | KB2: native `.bin` left `copying`, abandoned. Boot with `native_import_status` `none` | Regression reproducer | 0 notices; also asserts no follower ran | `nativeImportFake` |
| RB3 | KB5: boot `.bin` import abandoned in the copy; boot to store2 | Regression reproducer | 0 notices | `storeImportBoot` harness |
| RB4 | KB8: phase-1 native `.bin` abandoned; boot A status `copying` then close fails 20 times; boot B `none` | Regression reproducer at boot B | Boot B: 0 notices | `nativeImportFake` |
| RB5 | KB9: boot A import status throws (0 notices: a guard, passes before); boot B `none` | Reproducer at boot B | Boot B: 0 | Status mock |
| RB6 | KB10 owner rule: phase-1 `.rtb` JS abandoned (marker); a `.bin` run refused at rule 7 (`rtbNative` `copying`); then boot with both slots `none` | Regression reproducer | 0 notices | D7 R1 setup + `.bin` route |
| GB1 | `.bin` page `landed` with forced notices: the `alertNormalWait` spy records `store.has(KEY)` false at the first notice; then boot 0. Also without notices: the reload dep records false | Compatibility guard (passes before: no key) | n/a | `nativeImportRoute` harness, JS and native |
| GB2 | `.bin` boot installed with skipped notices: false at the first notice; boot 0 | Compatibility guard | n/a | `storeImportBoot` |
| GB3 | Every other `.bin` end after the set (file changed, unconfirmed, refused commit, throw, native `changed`, KB11): boot 0 | Compatibility guard | n/a | Route harnesses |
| GB4 | KB4: boot with import status `copying` then `done`. The check queues nothing; one follower text after the close; key absent; next boot 0 | Compatibility guard (before: one follower text) | n/a | `nativeImportFake` |
| RN-T | `routeBootPickedBackup(file, target, {}, LINK)` reaches `runRtbBootRestore` with `picked.native === LINK` | Regression reproducer | `native` undefined (extra argument ignored) | `rtbNativeLink` mocks |
| R7 | Real `loadBackupAtBoot` on Tauri Android: `importPickArm` called once before `click()`; the take answers a URI; the routed `.rtb` carries `{kind:'contentUri', uri}` | Regression reproducer | Arm never called; native undefined | `backupRouterBoot` harness + `hostBridge` mock + `rtbBootRestore` mock |
| R8 | Real boot shell with a contentUri plan: `rtbNativeFake` open/start called, and the profile lands | Regression reproducer | No native open (JS copy) | `rtbBootRestore.svelte` + `rtbNativeFake` |
| R9 / R10 | Welcome first-run picker (R9) and opened (R10) routes forward the link and keep `firstRun` (replaces T2 :222-234) | Regression reproducer | `native` null | `rtbNativeLink` |
| GN1 | Desktop boot picker: no arm, native undefined. Android with a null take: native null, JS copy. Existing T2 :236 boot row | Compatibility guard (passes before and after) | n/a | Same |
| GN2 | KN1: phase 1 boot shell native left `copying` (abandoned); a second boot-shell run refused at C0 leaves the key; boot with rtb status `copying` then `done`: check silent, one follower text, key absent, next boot 0 | Behaviour test (new behaviour; guard class) | n/a | `rtbBootRestore.svelte` + `nativeRtbRestoreFake` + boot harness |
| GK | The constant key equals `derived/restore-interrupted/restore.flag` and a `.bin` run and an `.rtb` run write the same key | Behaviour test | n/a | Setter output |

## Mutants to kill (D8 M1-M18 kept; M6 now names the new key)

| Mutant | Must fail |
|---|---|
| M19 `.bin` set removed | RB1, RB2, RB3 |
| M20 `.bin` set moved above the rule-7/busy refusals | RB6 |
| M21 `.bin` landed clear only in `finally` (after `announceStore2Import`) | GB1 |
| M22 boot `.bin` clear after the notices | GB2 |
| M23 `.bin` `finally` clear removed | GB3 |
| M24 `.bin` follower clears on give-up or in its catch | RB4 |
| M25 `.bin` follower never clears | GB4 |
| M26 boot check ignores `binSlot` (`following` or `status-failed`) | GB4, RB5 boot A |
| M27 boot picker not armed / armed inside `onchange` | R7 |
| M28 boot picker Android guard dropped | GN1 |
| M29 `routeBootPickedBackup` drops `native` | RN-T, R7 |
| M30 Welcome picker strip kept / opened strip kept | R9 / R10 |
| M31 `.bin` writes a second key | GK, RB1 (boot reads one key) |
| M32 `.rtb` set moved between C0 and `nativeLinkOf` | Equivalent mutant: `nativeLinkOf` refuses nothing and writes nothing, so no test can tell; not counted. Moving the set above C0 is D8 M17 (R4) |

## Device rows (Note 9 only, lease + adbg guard, synthetic files, never the Fold 7; Tab S9 only if asked)
- DV1 (E1): Settings `.rtb` small restore, force-stop mid-copy, relaunch: notice once. Relaunch again: none. A completed restore: none.
- DV2 (#2597): Settings-picked `.bin` with a captured link (native), force-stop mid-copy, relaunch: notice once. Reload via CDP `location.reload()` mid-copy: reattach card, one text, then none at relaunch.
- DV3 (#2545): `pm clear`, first-life boot screen, pick `.rtb`: confirm the native copy (copy card bytes plus KeepAliveService "Restore line shown") and the commit. This also settles the sizing UNCERTAIN on `bind()` at the boot screen. A Welcome first-run `.rtb` pick: native as well.
- DV4 (MC-15041): during DV3's copy, CDP reload. Expect the boot screen, no card; a re-pick refused while copying; skip setup or start fresh: reattach card, one text; relaunch: none.

## Risks and trade-offs
- The permanent key (MC-350) and the K6/KB6 residual are inherited from D10.
- KN3: a misleading follower text after a rare boot-screen sequence (Q1).
- #2545 widens the boot route to native while its reload has no card (MC-15041, accepted; #2690).
- `bind()` absence at first-life boot degrades to the in-page copy (no harm). DV3 settles it.
- Removing the strips changes the Welcome route: a reload mid Welcome copy now shows the reattach card instead of ending the copy (MC-14522 behaviour). That is intended by MC-15040.
- Overlap: #2523 will merge the two followers. It must keep the "clear after the text only" rule and the two decisions.

**Key decision for the senior-advisor (expensive to reverse):** one key, `derived/restore-interrupted/restore.flag`, replacing D6's unshipped `rtb.flag`. Reasons:
- Both kinds show the same text (MC-14754, MC-15042).
- Only one restore of either kind can run at a time. The `backupLoad` busy entry and the rule-7 refusals (`rtbRestoreCopy.ts`:696-703, `backuplocal.ts`:3092-3100) exclude a concurrent run, so a single owner is always well defined.
- The boot check needs one read.
- MC-14756 forbids fields, so no reader could branch on the kind anyway.
- Two keys would make two permanent contracts with the same meaning, two boot reads and two deletes for the followers.
- Reversal path: a later build that needs to tell kinds apart adds a new key. This key keeps its meaning forever, so reversal is additive and never a migration.
- Cost of the single key: an overwrite by a newer run of either kind replaces an older interrupted marker. The new run then owns the reminder, which D6 S5 already accepts for two `.rtb` runs.
- The generic directory and file names avoid a misleading `rtb` name on a key that `.bin` also uses.

**Product restriction proposed:** none.

## Premises
- REOPENED (read at `1d9429ed8`):
  - `rtbRestoreCopy.ts`:553-580, 684-748 and 112-126;
  - `rtbRestoreFinish.ts`:218-257;
  - `rtbRestoreEntry.ts`:35-50 and 104-190;
  - `rtbBootRestore.ts`:148-188, 198-309 and 405-543;
  - `nativeRtbRestore.ts`:208-231, 340-410 and 523-631;
  - `nativeImport.ts`:829-976;
  - `bootstrap.ts`:645-689;
  - `backupRouter.ts`:57-109, 187-234, 269-296 and 346-483;
  - `backuplocal.ts`:2766-2808, 3004-3110, 3452-3466, 3810-3861, 3884-4102;
  - `storeImport.ts`:1245-1266;
  - `rtbRestorePlan.ts`:472-489 and 667;
  - `rtbRestoreHold.ts`:28-29 and 85;
  - `native_rtb_restore.rs`:744-761 and 918-931;
  - `alertPrompts.ts` `queueNotice`:260;
  - `pluginBootAsk.ts`:19 and 28;
  - `pluginBootGuard.ts`:26 and 33;
  - the `rtbNativeLink.svelte.test.ts` T2 rows;
  - `backupRouterBoot.svelte.test.ts` T-RB1.
- INHERITED FROM SIZING: Kotlin `ImportPickCapture` is page-agnostic, so no Kotlin change is needed; the boot shell can host the native job (hold, busy and store, Q1c); the diff stat since `8262c0059`.
- INHERITED FROM D6/D7: N1 beyond the spot check, the K5 bulk-marker premise (D1), Note 9 timings.
- UNCERTAIN: `bind()` at first-life boot (DV3).

## Maintainer questions
- **Q1 (KN3).** After a reload mid boot-screen native `.rtb` copy, the person may wait for it to end and import a different `.bin` from the boot screen. At go-live the existing reattach follower then closes the stale job and says "The backup restore was interrupted..." once, although the `.bin` landed. Options:
  - (a) **Recommended.** Accept as part of the MC-15041 known limitation and add it to #2690, which runs the reattach before the boot screen and removes the case.
  - (b) Make the boot `.bin` refusal treat an ended-but-unclosed `.rtb` job as busy. This blocks the person until the app goes live: worse.
  - (c) Have the boot `.bin` route close an ended `.rtb` job silently. This adds a TypeScript close path inside #2523's area.

  Kind if recorded: scope cut (follow-up #2690).

## Known limitations (PR body)
- K6/KB6: a kill in the seconds between the commit and the clear shows the notice although the restore landed; the rerun is safe.
- MC-15041: a reload during a native copy started from the first-run or recovery screen shows that screen again with no reattach card. A second restore is refused as still running until the copy ends, and copied files are kept. Once past that screen, the reattach card and one interrupted text show. Follow-up #2690.

## Open items
- None blocking build after Q1. Gate 2 for C-A goes to opus-reviewer; the senior-advisor challenges the key choice.
- Artifacts: this file only. No repository writes.
