STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# nra batch plan r2: #2595 (E1), #2545 (boot and Welcome native copy), #2597 (.bin interrupted notice)

## Summary
- Revision of r1 (`...\nra\PLAN.md`) after Gate 1 r1 `[REJECT]` (`...\nra\g1.md`) and the senior-advisor challenge (`...\nra\adv1.md`). Everything not named under "r2 changes" is r1 unchanged.
- One Tier 2 batch: one marker module, one key, one boot check. E1 (#2595) is D6-D8 of `Agents/stages/2463/DESIGN.md` re-based on `1d9429ed8`.
- New in r2 (g1 F1, MC-15044): the boot `.rtb` shell closes an earlier page's unclosed, non-copying native `.rtb` job after C0 and before the marker set, through `rtbNativeClose`. A failed or `busy` close never blocks the restore. The page shell does not need it.
- KN2 is corrected: Rust `install` closes the old job only when the rerun's native open reaches `install`.
- MC-15043 settles r1's Q1 (scope cut, #2690). MC-15045 records the two-followers loss (KN5, scope cut, #2523).
- One open question: Q-K. The exact key path is a persisted-format choice (MC-2744). Recommended: one key, `derived/restore-interrupted/restore.flag`. adv1 concurs.
- No Rust, Kotlin, `en.ts` or locale change. Tauri app only. The marker carries no payload.

## r2 changes (finding to place)
| Finding | Fixed in |
|---|---|
| g1 F1 (substantive) | S1 "Stale-job close (MC-15044)"; I12; KN2 rewritten, KN2b added; A4; RK1-RK4, GK2; M33-M36 (M37 equivalent); DV4; Risks; Premises |
| g1 F2 (R8 class) | Required tests R8 |
| g1 F3 (RB6 class) | Required tests RB6; D7 R4 note under Rules |
| g1 F4 (GB4 marker source) | GB4; D7 G4 note under Rules |
| g1 F5 (status, Q1) | Line 1; Maintainer questions (Q1 removed, MC-15043 cited); KN3 |
| g1 F6 (opened-route wording) | Scope; S3; A3; R9/R10 |
| g1 F7 (harness wording) | Rules under Required tests |
| g1 advisory: clear before `busy.end()` | S1 page and boot-shell `finally` clears |
| g1 advisory: fake timers | Coder notes (C1) |
| g1 advisory: DV4 KN2 row | Device rows DV4 |
| adv1 item 1: two followers, owner sentence | KN5; Known limitations; key decision text ("page owners") |
| adv1 item 2: three header sentences | S1 module "Header contract" |
| adv1 item 3: `rtb.flag` superseded | Q-K record text; Open items |
| adv1 item 4: older-build downgrade | Failure table row D' |
| adv1 Android system backup | Risks (pre-existing, advisory, out of scope) |

## Requirements and scope
- **In scope.**
  - #2595 as D6 (MC-14750 start condition met: P7 census E, 0 missing of 97211, `R4-kill-rerun-P7-result.md`:49).
  - #2545 as MC-15040. The boot-screen picker (first life and recovery) and the Welcome first-run picker keep the content link, Android only.
    - The Welcome opened-file strip (`backupRouter.ts`:291) is also removed. That route is the desktop dialog route, and its link is always `{kind:'path'}` (`backupRouter.ts`:257-261, 335-344, 424). The `.rtb` copy ignores such a link (`rtbRestoreCopy.ts`:563), so the removal changes no user-visible route. There is no Android Welcome opened-file native route.
  - #2597 as MC-15042: native, in-page and boot `.bin` imports.
  - MC-15044: the boot `.rtb` rerun closes an earlier page's unclosed native `.rtb` job.
  - MC-14754: reuse `nativeImportReattachDone`. MC-14756: presence-only, any bytes. MC-14757: a failed set proceeds and logs. MC-14758: Tauri only.
  - MC-14751/14752: no cursor, no swipe change.
- **Out of scope.**
  - #2566, #2523, #2522, #2528.
  - #2690: the reattach check before the boot screen. MC-15041 and MC-15043 are scope cuts deferring it.
  - The boot `.bin` route closing a stale `.rtb` job: MC-15043 (scope cut, #2690).
  - One clear for both followers: MC-15045 (scope cut, #2523).
  - E3b (#2596, MC-14753 scope cut). MC-14520 is background only; MC-15040 supersedes it.
- **User workflow and its boundaries.** As in r1, with these changes:
  - On the boot screen after a reload mid native copy (MC-15041), the person may wait for the copy to end and restore the same `.rtb` again. That restore lands, and the next launch shows no interrupted text (MC-15044).
  - If the person instead imports a different `.bin` there, the text shows once at go-live. MC-15043 accepts that.

## Approach and stages (one sonnet-coder writer, in order)

**Changed contracts.** C-A to C-E are as in r1. One contract is new in r2:
- C-F: `RtbCopyDeps` gains `closeEndedNative(): Promise<void>`. Its default in `realCopyDeps()` is a no-op. Only the boot shell passes the real closer, a new export `closeEndedNativeRtbJob()` in `nativeRtbRestore.ts`.

C-A goes to opus-reviewer at Gate 2. C-F touches the native job lifecycle; name it to the same reviewer.

**S1: E1 module, `.rtb` set/clears, boot check, stale-job close.** D6 S1-S4, with the key and the decision input changed as in r1, and these r2 additions:

- **Module** `src/ts/drive/interruptedRestoreMarker.ts`, API as r1. Its header states D6's contract. adv1 adds three sentences:
  1. The contract is on the exact key, not on its directory. Kind-specific or payload data goes in a new key; this key never gains bytes with meaning.
  2. Losing the key at any time is harmless: the next start shows no notice. `derived/` is described as rebuildable caches (`tauriAtomicWrite.ts`:179), so a later cache wipe that removes it is an accepted outcome.
  3. No exporter or sweep may list a prefix that covers the key (I1). D7 N1/F1/F2 are the guards and name this literal.
- **Set.** As r1: in `copyRtbEntriesUnlogged` after `nativeLinkOf` (:709) and before the `state` build (:710), with the closer placed immediately before it (below).
- **Stale-job close (MC-15044, g1 F1).**
  - *Where.* In `copyRtbEntriesUnlogged`, after every C0 check (`refuseWhileBusy` :696, rule 7 `assetJobs` :701, the writer check :704-708) and after `nativeLinkOf` (:709): `await all.closeEndedNative()`, then `await markRestoreStarted(hold.busy)`.
    - `realBootDeps.copy` (`rtbBootRestore.ts`:156) passes `closeEndedNative: closeEndedNativeRtbJob` beside the card wiring. The page shell keeps the no-op.
  - *What it closes.* `closeEndedNativeRtbJob()` reads `rtbNativeStatus()` with no token.
    - `none`, `copying` or a null job: it does nothing.
    - Any other state: it calls `rtbNativeClose(job)` (`nativeRtbRestore.ts`:187-201). Those states are the terminal ones plus `opened`, `planned` and `refused`.
    - This is exactly Rust `install`'s replace rule ("refused `busy` while a copy runs; any other job is closed first", `native_rtb_restore.rs`:744-761). Rust `close` refuses only a `Copying` job (`:849-862`).
    - It does not touch `setNativeRestoreJob`. The job was never this page's, and the boot-screen page has no flag set for it.
  - *Why unconditional on the link* (a superset of the brief's "when its run will not open a native job"). `install` is reached only when the open passes the target check, the busy check, the open, the size check and the sniff (`open_with`, `native_rtb_restore.rs`:928-943).
    - An open that falls back (`refused-target`, `open-failed`, `changed`, `unavailable`; `OPEN_FALLBACK`, `nativeRtbRestore.ts`:320) leaves the old job and then runs the in-page copy (`rtbRestoreCopy.ts`:727-729). That is the F1 symptom again.
    - Gating the closer on `nativeLinkOf === null` would miss that path. When the open does reach `install`, the earlier close changes nothing: `install` would have discarded the same job.
  - *Why before the set.* The close neither reads nor writes the marker, and the run is not yet an owner.
    - At the set, the slot can then hold no earlier page's job (I12). So during an owned boot-shell run, the only native job a later boot can `follow` is the run's own or a later one.
    - A kill between close and set leaves the reloaded page's marker with an empty slot. The next boot shows the notice once, which is true: that restore never committed.
    - With the order reversed, a kill between set and close yields `following`, one follower text and an adopted clear. That also tells once. So the order is chosen for I12, not for an observable difference (M37 below is equivalent).
    - After every C0 check, a refused run closes nothing (I9 extended).
  - *Failure.* The closer never throws and never refuses:
    - a `busy` answer logs a warning;
    - a throw (status or close) logs an error;
    - in both cases the copy proceeds and the restore lands as before.
    - Outcome (KN2b): the stale job stays. At go-live the follower closes it and shows the interrupted text once after a completed restore. The owner had already cleared the marker, so the follower's adopted clear is a no-op.
    - This needs a failed close of a non-copying job, which Rust answers only by IPC failure. Accepted residual, PR body line.
    - `busy` is reachable only through a race: rule 7 at :701 refused `copying` a moment earlier, and the busy entry excludes another page actor.
  - *Page route: not needed (confirmed).* Every page-shell run (Settings, opened file, Welcome) starts on a live page.
    - At go-live, `nativeRtbRestoreAtBoot` takes `beginBusy('backupLoad')` before the follower for any `copying` or terminal job (`nativeRtbRestore.ts`:625-627).
    - The follower ends that entry only after `closed` (:567-568, 589-590), after `FOLLOW_CLOSE_ATTEMPTS` failed closes (:574-578) or in its catch (:583-587). C0 `refuseWhileBusy` (`rtbRestoreCopy.ts`:696) refuses a page run until then.
    - The residual is a follower that gave up after repeated IPC failures. That is the K11 class: the marker is kept and the text showed once.
    - The go-live window between `loadedStore.set(true)` (`bootstrap.ts`:539) and the `if (isTauri)` block (:652-658) is pre-existing, unchanged and the D6 K15 class.
- **Page clears.** As r1. In `rtbRestoreEntry.ts` `runRtbRestore`'s inner `finally`, `await markRestoreEnded(busy)` comes before `busy.end()`, not beside it (g1 advisory).
- **Boot-shell clears.** As r1. In the outer `finally` (`rtbBootRestore.ts`:537-541), `await markRestoreEnded(busy)` comes before `busy?.end()`. The owner check already makes a late clear safe; this ordering removes the window in which a new run's set queues first. There is no mutant, because both orders are safe.
- Followers, slot decisions and `bootstrap.ts` are as r1.
- Files: as r1 plus the `closeEndedNativeRtbJob` export in `nativeRtbRestore.ts` and the `closeEndedNative` dep. The dep goes in `RtbCopyDeps` and `realCopyDeps`, in `rtbRestoreCopy.ts` or wherever `RtbCopyDeps` is declared.

**S2: `.bin` (#2597).** As r1, with one change: the `.bin` set/clear points, the follower clear and `nativeImportAtBoot`'s `SlotDecision` stay unchanged, and `restoreFile`'s `finally` clear is awaited before `busy.end()`. The coder verifies where `backupLoad`'s per-run entry ends (`backuplocal.ts`:4074-4101) and keeps the clear ahead of it.

**S3: #2545 / MC-15040.** As r1. Wording correction (F6): removing the `backupRouter.ts`:291 strip is a mechanism change only (desktop `{kind:'path'}` link). The user-visible change of S3 is the boot picker and the Welcome picker (:103-104) on Android.

**Coder notes.**
- C1 (g1 advisory). Some suites run the real copy or the real `restoreFile` with `isTauri` mocked true. For those, the rule is: inject the store with a kind (`injectAppStore(store, 'tauri')`) before the run.
  - Without a kind, `getAppStoreKind()` throws (`appStore.ts`:90-96). The set then logs and proceeds as a non-owner, with no hang.
  - Without any injection under fake timers, `getAppStore()` selects a real store (:126-135) behind a `setTimeout` race that never fires, and the run hangs.
  - The module keeps its 3 s bound and has no special case for injected stores. A suite that hangs at the set is fixed by injecting, not by mocking the marker module.
- C2. Boot-shell rows that assert an exact native-command list may extend it by the closer's `native_rtb_restore_status` read (and its `native_rtb_restore_close` where a job sits). That covers `rtbBootRestoreRule7.svelte.test.ts`'s empty-slot row (:253-262, now three commands) and any `rtbNativeLink`/`rtbRestoreNative` boot rows. Lists stay exact. No other existing assertion may be weakened except the two T2 rows named in r1.

## Expected files
- New: `src/ts/drive/interruptedRestoreMarker.ts`, `src/ts/drive/importPickLink.ts`.
- Changed: `src/ts/drive/{rtbRestoreCopy,rtbRestoreFinish,rtbRestoreEntry,rtbBootRestore,nativeRtbRestore,nativeImport,backuplocal,backupRouter}.ts`, `src/ts/bootstrap.ts`.
- Tests: as r1, plus `rtbBootRestoreRule7.svelte.test.ts` (GK2 and the C2 edit). RK1-RK4 go in a new `src/ts/drive/tests/rtbBootStaleJob.svelte.test.ts`, or in `interruptedRestoreMarker.svelte.test.ts`; the coder chooses.
- Not touched: Rust, Kotlin, `en.ts`, locales, fixtures JSON, `android-boundary.json`, `store_keys.rs`, `app_fs.rs`.

## Invariants and compatibility
- D6 I1-I7 and r1 I8-I11 hold.
- I4 is amended for the boot route as r1 (MC-15041).
- I8 adds the three header sentences above.
- I12 (new): when a boot-shell run's set executes, the `.rtb` slot holds no job from an earlier page, unless the closer's close failed (KN2b). A boot-shell rerun that lands is never followed by the interrupted text from an earlier page's `.rtb` job (MC-15044).
- I13 (clarifies r1): a single owner is well defined among page owners, the runs that hold a `BusyHandle`. Followers are adopters, not owners, and two can run at one launch (KN5, MC-15045).
- Upstream compatibility (MC-175, MC-223, MC-774): as r1. No format change; the closer is a native job command only.

## Failure scenarios (extends D6 K; r1 KB1-KB11, KN1, KN3, KN4 unchanged)
| K | Event | Next launch / what the person sees |
|---|---|---|
| KN2 (corrected) | Boot re-pick after the KN1 copy ended (slot terminal), before any follower closed it | Rust `install` closes the old job only when the rerun's native open reaches `install` (`open_with` :928-943). With nothing left to copy (hash-named assets skipped, `rtbAssetPlan.ts`:148-153), a null link (KN4) or an open fallback, it never does. In every case the boot shell's closer closes the job after C0 and before the set. The new run owns the marker and lands: no text at the next launch. |
| KN2b | As KN2, but the closer's close fails (IPC) | The restore lands. At go-live the follower closes the job and shows the interrupted text once. Accepted residual. |
| KN3 | As r1. Settled by MC-15043 (scope cut, #2690) | The text once after a `.bin` lands |
| KN5 (new, adv1) | An `.rtb` follower gives up and leaves its ended job; the person starts a native `.bin` import (sets the marker; Rust refuses an import open only while a restore copy holds the claim, `native_rtb_restore.rs`:990-996, 1663-1665); reload mid copy; both slots `following`; the `.rtb` follower closes, shows the text and deletes the marker while the `.bin` copy runs; a kill during the `.bin` follow | Nothing at the next launch: one notice lost, never a wrong write. MC-15045 (scope cut, #2523). |
| D (extended, adv1) | Desktop downgrade meets a newer marker | As D6 D. An older fork build from before E1 ignores the key entirely: no read, list, export or remove, and its startup sweep leaves it. If that build finishes the restore, the key stays, and the next E1 build shows one stale notice and deletes it. A rerun is safe. Android cannot downgrade in place, so this is desktop or debug installs only. |

## Acceptance scenarios
- A1, A2, A5: as r1.
- A3 (F6): the Android boot-picker restores (first life and recovery) and the Welcome first-run picker restore take the native copy when the plan qualifies. Desktop and null captures keep the in-page copy. The opened-route strip removal is mechanism-only (desktop path link).
- A4: MC-15041 behaviour (KN1). No wrong or duplicate E1 notice while a native job is in a slot. A boot-screen `.rtb` rerun after the copy ended lands and is followed by no interrupted text, whether the rerun copies natively, finds nothing to copy, has no link or falls back at the open (KN2). The only exception is a failed close (KN2b).

## Required tests
Rules:
- The pre-fix base for every reproducer is `1d9429ed8`. A reproducer never imports the new modules. It names the key as a string literal and observes through the real boot (`loadData()`, D7 conventions), notice spies, `store.has` and the native fake's slot state. Every reproducer is DESIGNED, NOT DEMONSTRATED.
- D7 R1-R6, B3, G1-G6, B1, B2, B4, F1-F3, N1 and D1 are kept by reference with the key literal changed.
  - D7 R4 is relabelled a post-fix behaviour test that kills M17/M5, for the same reason as RB6 (F3).
  - D7 G4's phase-1 marker comes from a real phase-1 native `.rtb` run left copying (as R2b), so "passes before" holds (F4).
- Harness (F7): both `rtbBootRestore.test.ts` and `rtbBootRestore.svelte.test.ts` exist at this base. The `.test.ts` one injects every stage, including `copy`, so it never reaches the set or the closer. Real-copy boot rows (D7 R3, G2b, GN2, R8, RK1-RK4) use `rtbBootRestore.svelte.test.ts` or the `rtbBootRestoreRule7.svelte.test.ts` world: real `runRtbBootRestore` with copy defaults and `isTauri` on around the run.
- Fixtures:
  - `.rtb`: `writeRtbFile(...)` from a real store2 page, planned by `planOfBytes` (MC-329).
  - `.bin`: the binGoldens vectors and `nativeImportFake`.
  - Boot `.bin`: `storeImportBoot.svelte.test.ts`.
  - Native `.rtb`: `createNativeRtbRestoreFake` (`nativeRtbRestoreFake.ts`). It mirrors `close` → `busy` while copying, and an open that answers `refused-target` or `changed` without replacing the job (:263-283).
- KN1 phase 1 (RK1-RK4, GN2): the real boot shell with `pickedRtbOf(file, {kind:'contentUri', uri})` over the fake.
  - The page's supervise is held at a status poll (`ctl.hold`) after the fake copy wrote the assets. The fake job then ends `done` and the run is abandoned.
  - The reload is `vi.resetModules()` over the same files map and fake instance.
  - The "next boot" leg is `loadData()` (D7 conventions) wired to the same fake. If the two harnesses cannot share a file, the real `nativeRtbRestoreAtBoot()` plus the notice spies and `store.has(KEY)` is acceptable, because the wrong text comes from the follower.

| id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| RB1-RB5 | As r1 | As r1 | As r1 | As r1 |
| RB6 | KB10 owner rule (r1 setup) | Post-fix behaviour test, kills M20 (F3). On the base it fails only because no set exists, as RB1 | n/a | D7 R1 setup + `.bin` route |
| GB1-GB3 | As r1 | Compatibility guard | n/a | As r1 |
| GB4 | KB4. The marker comes from a real phase-1 native `.bin` run left `copying` and abandoned, as RB2. Boot with status `copying` then `done`: the check queues nothing; one follower text after the close; key absent; next boot 0 | Compatibility guard (passes before: one follower text; no key exists) (F4) | n/a | `nativeImportRoute` harness + `nativeImportFake` |
| RN-T, R7 | As r1 | Regression reproducer | As r1 | As r1 |
| R8 | The real boot shell with a contentUri `PickedRtb`: the fake's open/start are called and the profile lands | Compatibility guard, a premise check (F2). Passes before and after: the boot shell already reaches `copyRtbEntries` and `nativeLinkDecision` (`rtbBootRestore.ts`:156, `rtbRestoreCopy.ts`:562) | n/a | `rtbBootRestore.svelte` + fake |
| R9 | Welcome first-run picker forwards the link and keeps `firstRun` (replaces T2 :222-234) | Regression reproducer | `native` null | `rtbNativeLink` |
| R10 | Welcome opened route forwards the link | Regression reproducer, mechanism only (F6): the link is `{kind:'path'}` on desktop, which the `.rtb` copy ignores; no user-visible change | `native` null | `rtbNativeLink` |
| GN1, GN2, GK | As r1 | As r1 | n/a | As r1 |
| RK1 | KN2, nothing left to copy. KN1 phase 1; slot `done`. Rerun on the real boot shell with the same file and link: every asset present, so `plan.assets.copy.length === 0` and the link decision is null. Asserts: the rerun ends `finished`; the fake slot answers `none` after the rerun; the next boot shows 0 `nativeImportReattachDone` (queueNotice + alertNormal spies); the key is absent; no follower ran | Regression reproducer, DESIGNED, NOT DEMONSTRATED | `1d9429ed8`: after the rerun the slot still answers `done` (expected `none`), and the next boot's follower closes it and shows 1 text (expected 0). The defect is the one F1 names; no new import is used | KN1 phase 1 + fake + boot leg |
| RK2 | KN2, null link (KN4). As RK1, but the rerun uses `pickedRtbOf(file)` with no link: in-page copy | Regression reproducer, DESIGNED, NOT DEMONSTRATED | As RK1 | As RK1 |
| RK3 | KN2b. As RK1, with `ctl.fail('native_rtb_restore_close', 1, ...)`. Asserts: the rerun ends `finished` and its profile lands; the slot still answers `done`; the next boot shows exactly 1 follower text | Compatibility guard (passes before: no close is attempted and the restore lands). Kills M35 | n/a | As RK1 |
| RK4 | KN2, open fallback. KN1 phase 1; one asset removed from the files map, so the rerun's copy has 1 entry and a link; `ctl.fail('native_rtb_restore_open_uri', 1, 'open-failed')`. Asserts: the rerun falls back to the in-page copy and ends `finished`; slot `none`; next boot 0 texts | Regression reproducer, DESIGNED, NOT DEMONSTRATED | `1d9429ed8`: slot `done` after the rerun; 1 follower text at the next boot | As RK1. The coder confirms the fake's `fail` on the open leaves the old job, as Rust's `open-failed` returns before `install` |
| GK2 | A refused boot run closes nothing. A new row in `rtbBootRestoreRule7.svelte.test.ts`: rtb status scripted as a full `done` status with a job string, import status `copying`. Rule 7 refuses; the row's existing assertion that every native command is a status command holds (no `native_rtb_restore_close`) | Compatibility guard (passes before: no closer exists). Kills M34 | n/a | Rule-7 world |

## Mutants to kill (D8 M1-M18 and r1 M19-M31 kept; M32 equivalent as r1)
| Mutant | Must fail |
|---|---|
| M33 the boot shell does not pass the closer (or `closeEndedNativeRtbJob` never calls `rtbNativeClose`) | RK1, RK2, RK4 |
| M34 the closer moved above the C0 checks | GK2 |
| M35 a `busy` or failed close stops the copy (returns `stop` or rethrows) | RK3 |
| M36 the closer runs only when `nativeLinkOf` returned null | RK4 |
| M37 the closer moved after the set | Equivalent: only a kill between the two calls tells them apart, and both orders tell the person once (see "Why before the set"). Not counted |
| M38 the closer skips terminal states and closes only `opened`/`planned`/`refused` | RK1, RK2 |

## Device rows (Note 9 only, lease + adbg guard, synthetic files, never the Fold 7; Tab S9 only if asked)
- DV1-DV3: as r1.
- DV4 (MC-15041, MC-15044): during DV3's copy, a CDP reload.
  - Expect the boot screen with no card, and a re-pick refused while copying.
  - (a) Skip setup or start fresh: the reattach card, one text; at relaunch, nothing.
  - (b) New, the KN2 rerun: from a fresh DV3 run and reload, wait until a re-pick is accepted (the copy ended). Re-pick the same `.rtb`: it lands with no new native open (logcat/KeepAliveService show no new restore line; every asset is present). Relaunch: no interrupted text and no reattach card.
  - KN2b is not device-tested (it needs an IPC failure).

## Risks and trade-offs
- As r1: the permanent key and the K6/KB6 residual; MC-15041 widening (#2690); `bind()` at first-life boot (DV3); the Welcome reload behaviour change (MC-15040).
- KN3 is now settled by MC-15043 rather than a risk.
- The closer adds one status read (and at most one close) to every boot-shell `.rtb` restore on Tauri. It is sub-millisecond IPC on the boot screen only. C2 edits the exact command lists.
- The closer also closes `opened`/`planned`/`refused` jobs. Go-live would have closed those silently anyway (`nativeRtbRestore.ts`:614-622), so no text changes.
- KN2b: one misleading text after a completed rerun if the close fails by IPC. PR body line.
- KN5 (MC-15045): a lost notice with two followers; #2523 must keep "clear after the text only" and add one clear for both.
- Overlap: #2523 will merge the two followers and must keep the two slot decisions. #2690 may later make the closer redundant (the reattach before the boot screen). The closer stays harmless then: a closed slot answers `none`.
- Android system backup (adv1, advisory only, not in scope): the source manifest sets no backup attribute. If the system copies the data folder, the marker travels with the store it describes, so the notice stays true. This is pre-existing and wider than this plan.

**Key decision for the senior-advisor** (done in adv1: proceed with named changes): as r1, with this correction. "A single owner is always well defined" applies to page owners only (I13). Followers adopt, and two can run at one launch (KN5). adv1's missed insight 1 is the strongest reason for one key: a landed restore of either kind silences the reminder for both.

**Product restriction proposed:** none.

## Rewrite alternative (MC-697/MC-777; g1 "Simpler path" names a structural cause)
- **Cause.** The boot screen runs before any reattach or close of a native slot, and #2545 lets a native job outlive a boot-screen page. That cause underlies F1, KN3 and part of KN5.
- **Bounded alternative B.** When the first-run or recovery screen opens on Tauri, close every non-copying job in both native slots (`.rtb` via `rtbNativeClose`; `.bin` via the import close used by `nativeImportAtBoot`), keep the marker, and let the E1 boot check tell once at go-live. This covers KN2 and KN3 alike, and the per-run closer goes away.
  - Files: `rtbBootRestore.ts` or the boot screen's entry in `backuplocal.ts` (`loadBackupAtBoot`'s caller, `main.ts`:49), plus `nativeImport.ts`. Tests: RK1-RK4 recast, plus a KN3 reproducer.
  - Cost: native commands run on every boot-screen showing before the person acts. It also overlaps #2690's deferred part.
- **Recommendation: the patch path.** MC-15044 (product ruling) names the per-rerun close, and MC-15043 (scope cut) defers KN3 to #2690. Alternative B is the natural shape for #2690 and is listed there as an option, not built here.

## Finding dispositions
- g1 F1: ADDRESSED (MC-15044). S1 "Stale-job close"; I12; KN2/KN2b; A4; RK1-RK4, GK2; M33-M38; DV4(b). KN2 is corrected to say when `install` closes the old job.
- g1 F2: ADDRESSED. R8 is a compatibility guard.
- g1 F3: ADDRESSED. RB6 (and D7 R4) are post-fix behaviour tests killing M20 (M17/M5).
- g1 F4: ADDRESSED. GB4 and D7 G4 take the marker from a real phase 1.
- g1 F5: ADDRESSED. Q1 removed and MC-15043 cited. The status line now reflects Q-K only, a new persisted-format ask, not Q1.
- g1 F6: ADDRESSED. Scope, S3, A3 and R10 say the opened-route strip is mechanism-only.
- g1 F7: ADDRESSED. Rules under Required tests.
- g1 advisories (clear before `busy.end()`, fake timers, DV4): ADDRESSED in S1/S2, C1 and DV4.
- g1 Q-A: answered by the maintainer as MC-15044 (option 1).
- adv1 items 1-4: ADDRESSED (KN5 + MC-15045 + I13; header sentences; Q-K record text; row D). Android backup: noted as pre-existing advisory.
- adv1 "next investigation" on KN5 reachability: REOPENED. `refuse_while_restoring` refuses only while `CLAIM_RESTORE` is held (`native_rtb_restore.rs`:990-996), so KN5 stands as written.

## Premises
- REOPENED in r2 (read at `1d9429ed8`):
  - `rtbRestoreCopy.ts`:553-580, 684-749;
  - `nativeRtbRestore.ts`:66-67, 153-231, 312-337, 339-441, 523-631;
  - `native_rtb_restore.rs`:744-776, 849-862, 918-944, 990-996, 1655-1670, 1679-1741;
  - `rtbBootRestore.ts`:148-188, 270-310;
  - `bootstrap.ts`:535-539, 648-658;
  - `appStore.ts`:90-96, 126-155;
  - `pluginBootAsk.ts`:18-45;
  - `nativeRtbRestoreFake.ts`:1-11, 120-160, 260-283;
  - `rtbBootRestoreRule7.svelte.test.ts`:1-70, 195-263;
  - `rtbBootRestore.svelte.test.ts` mocks (`isTauri: false`, :39-42).
- INHERITED FROM r1 (r1 reopened them; g1 confirmed them): every other anchor in r1's Premises list, including the `backuplocal.ts` `.bin` points, the `backupRouter.ts` strips and the `rtbBootRestore.ts` B11 and `finally` lines.
- INHERITED FROM SIZING: as r1 (Kotlin `ImportPickCapture` page-agnostic; the boot shell can host the native job).
- INHERITED FROM D6/D7: N1 beyond the spot checks, D1, Note 9 timings.
- INFERRED: the fake's `fail` on `native_rtb_restore_open_uri` leaves the old job (RK4 setup; the coder confirms). The `backuplocal.ts` per-run `backupLoad` end follows `restoreFile`'s `finally` (r1 :4074-4101; the coder confirms when ordering the clear).
- UNCERTAIN: `bind()` at first-life boot (DV3).

## Maintainer questions
- **Q-K (persisted-format choice, MC-2744 always-ask).** The permanent key path of the E1 marker for both kinds. No MC entry names a path: MC-14756 rules the meaning, and D6's `derived/restore-interrupted/rtb.flag` was a design proposal that never shipped.
  - (a) **Recommended**, and the senior-advisor concurs: one key, `derived/restore-interrupted/restore.flag`, for `.rtb` and `.bin`.
  - (b) Two keys, one per kind. This needs a merge rule and a cross-clear rule, and it brings back a false notice after a landed restore of the other kind.
  - Proposed record (Kind: product ruling), for the session's `Agents/mc/nra.md`: "The E1 marker is one key, `derived/restore-interrupted/restore.flag`, for every `.rtb` and `.bin` restore route; its presence keeps the MC-14756 meaning. D6's `derived/restore-interrupted/rtb.flag` never shipped and must never be written or read."
  - This blocks only the S1 constant. Everything else can be built behind it.
- r1's Q1 is settled by MC-15043 (scope cut, #2690) and is removed.

## Known limitations (PR body)
- K6/KB6: as r1.
- MC-15041: as r1.
- MC-15043: after a reload mid boot-screen native `.rtb` copy, importing a different `.bin` from the boot screen shows the interrupted text once at the next launch although the import landed. Follow-up #2690.
- MC-15045 (KN5): if a native `.rtb` follower and a native `.bin` follower run at the same launch, one interrupted notice may be lost (never a wrong write). Follow-up #2523.
- KN2b: if closing an earlier, finished boot-screen copy fails, a completed restore may be followed by the interrupted text once.

## Open items
- Q-K (above): the orchestrator asks it.
- The session records the D6 `rtb.flag` supersession in `Agents/mc/nra.md` (Q-K text) and in the stage handoff, so a later reader of D6 does not treat the old literal as live.
- Gate 2: C-A and C-F go to opus-reviewer.
- Artifacts: this file (copied into the repository as the accepted r2 plan; r1 is `PLAN-r1.md`). The designer made no repository writes.
