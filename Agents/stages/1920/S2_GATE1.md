[REJECT]

# #1920 S2 Gate 1, round 1 (opus-reviewer, [workflow-dispatch:saf2-g1-1])

Plan reviewed: `Agents/stages/1920/S2_PLAN.md` (designer r1, untracked in worktree `saf-sizing`, branch `claude/saf2`, HEAD 8262c0059; `git status` shows only `Agents/mc/saf2.md` and `S2_PLAN.md` untracked). Rulings read: `Agents/mc/saf2.md` (MC-14730..14734). Evidence is source reading at 8262c0059; no test, build or device run was executed (Gate 1). No repository file was written.

## Summary

The approach (an `FolderFs` adapter over `TreeIo` that reuses `walk.rs`, check-first Android read branches, read-only advertising keyed on the folder, widened gates) is sound, and most premises hold against source. Five substantive findings block:

- F1: the MC-14731 copy sends the user to "remove the folder from each workspace and try again", but no path in the plan or in source repairs an unreadable native store that way. The message would loop. This needs a Maintainer question.
- F2: "retain before each Android pick" has no `loaded` guard. A transient read failure of the page record would then empty the native store and release every grant, and the next load's reconcile would unbind every Android folder.
- F3: S2-I1 (no partial result after revoke or removal) rests on a sticky flag that the real `AndroidTreeIo` cannot trigger for removal. T-S2n's Missing leg feeds an input that production never produces, and the named fake cannot express "fail on the 3rd list".
- F4: device row D-10(a) cannot reach its pass observation as written: the same-process picker grant survives the measure release, and a 7-file walk cannot be interleaved on purpose.
- F5: the new pick-refusal mappings (`io`, `not-saved`) are not scoped to Android, so desktop copy changes. The Android `drive-root` mapping for the new key is missing.

Editorial items E1-E7 follow. The S2a/S2b split is acceptable (see "Split").

## Findings

### F1 SUBSTANTIVE: the MC-14731 recovery path does not exist
- Classification: defect (the ruling rests on a premise the source refutes). Follow-up: fix-in-this-PR (acceptance row A7's copy is false). Maintainer question below.
- Governing contract: MC-13158(2) as amended by MC-14731. The pick is refused while the native store is unreadable or newer, and the message names a path that clears that state.
- Reachable state: `.folder-roots.saf.json` is `Unparsable` or `Newer`.
- Source:
  - Pick: `precheck_store` answers `not-saved` (`saf_tree/plugin.rs:483-489`; `Authority::pick` → `read_rows`, `authority.rs:259-260`).
  - "Remove the folder from each workspace" runs `unbindFolder` → `narrowSet` → `forget`/`retain` (`folderConsent.ts:261-268`). On Android these are `Authority::forget`/`retain` → `rewrite` → `enter` → `read_rows`, which answer `NotSaved` on an unreadable store and write nothing (`authority.rs:108-110, 139-143, 164-171, 177-195`). `narrowNative` only logs the refusal (`folderConsent.ts:230-241`).
  - The only code that replaces an unreadable store is `forget_all` (`authority.rs:200-229`; `store.rs:16-17`). Its only page caller is the restore clear (`folderConsent.ts:569`; grep of `forgetAll` over `src`, 1 non-test caller).
  - The plan adds no other caller.
- Predicted outcome: the user removes every folder, taps Choose, and gets the same "can't be saved" message again. Recovery takes a `.rtb` restore or clearing app data. The folder feature stays locked on that device.
- Closure condition: the plan names a user path that actually ends in `forget_all` (or another sanctioned store replacement) and words the copy to match. A test covers it: an unreadable store, then the named user action, then a pick that opens the picker.

### F2 SUBSTANTIVE: retain-before-pick can empty the native store on a transient page-record read failure
- Classification: defect. Follow-up: fix-in-this-PR (binding lifecycle; the binding loss is silent).
- Governing contract: PLAN I-11 and MC-13159 (only `not-consented` unbinds; transient errors never drop a binding), and the existing page rule that a retain runs only for a `loaded` record (`folderConsent.ts:249-255` `reconcileAllowSet`; `:265` `narrowSet`).
- Reachable state: the first `store.read` of `consent/folder-bindings.json` throws once. `loadState` then enters `unwritable` with empty in-memory bindings (`folderConsent.ts:117-131, 105-112`).
- Plan text: item 9, "runs `retain(honoured saf canons)` immediately before an Android pick", states no `mode === 'loaded'` or `!sealed` condition. T-S2m and M-S2-10 test only that the retain happens.
- Predicted outcome:
  1. The user taps Choose. The retain sends `[]` (or only this session's in-memory binds).
  2. `Authority::retain` drops every honoured row and releases their grants (`authority.rs:189-195, 164-174`).
  3. On the next launch the record reads fine. The S2 reconcile's `checkRoot` answers `not-consented` for every other workspace's folder and unbinds them all.
  4. One transient read error has destroyed every Android binding. This is exactly the brief's "reconcile drops a binding on a transient io" scenario, reached through the pick path.
- Closure condition: the plan states that the pre-pick retain runs only when the record is `loaded` and not sealed (the `reconcileAllowSet` predicate), and is skipped otherwise. T-S2m gains an `unwritable` leg asserting no `folder_retain` before `folder_pick`, plus a mutant that drops the guard.

### F3 SUBSTANTIVE: S2-I1 is not delivered for removal, or for revocation the provider does not report; T-S2n tests an input production never produces
- Classification: verification-gap. Follow-up: fix-in-this-PR.
- Governing contract: S2-I1 ("a revoke or removal during the call never yields a partial listing/search/read presented as complete"), MC-8009(4), SZ §7 row 1.

What the source shows:
- (a) `TreeErr::Missing` comes only from the root query (`plugin.rs:143-156`, used by `AndroidTreeIo::root` `:322-330`).
  - `list`, `child_dir`, `row_of` and `open_read` map provider errors through `fail` → `err_for` → `map_kotlin_error`, which never yields `Missing`: FileNotFound and IllegalArgument become `NotFound` (`tree_io.rs:59-68`; `plugin.rs:283-285, 291-308, 341-371`).
  - So a root deleted mid-walk gives `NotFound` on the next listing. `walk_entry` drops that directory silently (`walk.rs:592-597`), and the call returns `truncated:false`.
  - The sticky flag, which fires on Revoked or Missing only, never sets. Desktop has the same silent partial result, but the plan claims otherwise.
- (b) A revocation is only `Revoked` when a provider call throws SecurityException and the persisted list no longer holds the tree (`plugin.rs:130-141`).
  - PLAN r4 (line 30, INF) records that the picker result's transient grant lives until MainActivity or the process ends.
  - Android's `releasePersistableUriPermission` reference (INF: recalled, not opened in this review) says non-persistent grants stay intact.
  - So in the process that picked the folder, a mid-call revoke may not make provider calls fail at all, and the walk returns a complete result after the revoke.
- (c) T-S2n as written cannot be built on the named fake:
  - `FakeTree::inject` fails the next call of a verb and every later one, with no Nth-call option, and takes a `KotlinKind`. `map_kotlin_error` never produces `Missing`, and `Security` with the grant held gives `Denied` (`saf_tree/fake.rs:92-109`).
  - The Missing leg (and M-S2-2) would need a fake that produces an error the real tree never produces, so it proves nothing about production.
  - `fake_provider.rs` always reports the grant held and has no `openRead` (`fake_provider.rs:446, 480`).

Smallest correction (recommended):
- After the `walk`/`list`/`read_many`/`hash` body, the Android branch calls `tree.root()` once more (one persisted read and one root query). If it fails with Revoked or Missing, the branch answers that whole-call code and drops the result. Keep the sticky flag for errors met during the call.
- The flag (or the recheck) takes precedence over the walk's own `Err` (for example `RootMissing` from `Session::root`).
- Reword S2-I1: a deleted subfolder inside a still-present root keeps desktop semantics (left out).
- Re-specify T-S2n: release the grant in the fake after N tree calls (a call-count hook on FakeTree, or a hook on FakeGrants), and remove the root after N calls. Assert a whole-call code with no entries.
- Add a mutant that drops the post-call recheck.

Closure condition: S2-I1 matches what the mechanism delivers, and every T-S2n leg drives an input the real `AndroidTreeIo` can produce.

### F4 SUBSTANTIVE: device row D-10(a) cannot reach its pass observation and has no inconclusive rule
- Classification: verification-gap. Follow-up: fix-in-this-PR (a failed acceptance row for A4 otherwise).
- Governing contract: acceptance A4. Device rows use real native behaviour (AGENTS.md "Mocked success does not prove native behavior").
- Row as written: D-9 binds through the picker, then D-10(a) calls `saf_measure_release` "during" a search on a 7-file fixture.
  - Same process: the picker's transient grant is still alive (F3(b)), so provider calls after the release may keep succeeding. The search completes, and the row reads FAIL, or worse, a misread PASS on timing.
  - Timing: a 7-file walk finishes in well under a second. A CDP invoke cannot be placed inside it deterministically.
  - The stop rules cover "partial result shown as complete" but not "complete result after release" or "release returned after the walk".
- Closure condition:
  - D-10 starts in a fresh process after D-9: force-stop, relaunch, and confirm the binding is still shown.
  - The interleave is made deterministic. One option is a measure-only arm that releases after N tree calls. Another is a large synthetic fixture with a recorded order of release-return versus walk-end.
  - Add an INCONCLUSIVE rule (the walk ended before the release, so re-run) and a recorded diagnostic of whether a provider call fails after the release.
  - If the F3 post-call recheck is adopted, (a) passes whenever the release returns before the recheck, which makes the row robust.

### F5 SUBSTANTIVE: new pick-refusal mappings change desktop copy; Android drive-root mapping missing
- Classification: defect. Follow-up: fix-in-this-PR (the brief's "desktop behaviour changing" scenario).
- Governing contract: A9, "Desktop behaviour unchanged".
- Source and plan:
  - `workspacePickRefusal` today maps every unknown code, including `io` and `not-saved`, to `folderRefusedUnusable` (`folderShare.ts:113-127`).
  - Desktop picks can answer `io`: a dialog channel error or a join error (`commands.rs:437-447, 458`), and `pickWorkspaceFolder`'s catch (`folderConsent.ts:468-471`).
  - Plan item 12 and T-S2l map `io` → `folderStoreReadRetry` ("Couldn't read saved folders") and `not-saved` → `folderStoreUnreadable` ("...on this phone...") with no platform split. Only "Android overlap" is scoped.
  - The plan adds `folderRefusedPhoneRoot`, but no mapping sends Android `drive-root` (`refuse.rs:51`) to it.
- Closure condition: the new mappings for `io`, `not-saved`, `drive-root` and `overlap` apply on Android only. T-S2l gains desktop CG legs (`io` and `not-saved` still give `folderRefusedUnusable`) and an Android `drive-root` leg.

### E1 EDITORIAL: fold the rulings into the plan
- MC-14730: add a T-S2a2 leg where `forget_all` answers `folder-unsupported`; the empty record is written and the result is ok. Add a mutant that treats it as failure.
- State that the Android restore clear is gated on `isAndroidTransport()`, not on `folderAvailable()`: the start-up restore runs before the mode is store2 (`folderConsent.ts:529-535`). Parameterize page modes like the existing T2a (`folderConsent.test.ts:691-698`).
- MC-14733: T-S2f stands.
- MC-14734: OQ-1..3 are closed; mark them so.

### E2 EDITORIAL: the pinned-test list is incomplete
Two more pinned tests flip when the gates widen:
- `folderConsent.test.ts` R4 `no_retain_off_store2_or_off_desktop` (~620-631, Android store2 expects zero calls);
- `folderUndoHooks.test.ts:86` "the default gate is the desktop transport: an android wire makes zero store calls" (this is the natural base for T-S2a4).

### E3 EDITORIAL: the missing view also shows the hex
The `missing` view uses `canonLeaf(canon)` (`WorkspaceManager.svelte:390`), which shows `saf:<hex>` on Android. Item 11 covers this in prose, but T-S2j and M-S2-14 test only the bound view. Add a missing-view leg; this is the state D-10(b) reaches.

### E4 EDITORIAL: precision for the measure hook
- Put `saf_measure_release` in a `cfg(feature = "measure")` module (as `selftest` is, `saf_tree/mod.rs:26-27`). Then M-S2-11 ("registered without the cfg") is a compile failure of a non-measure `cargo check`, which kills it, instead of an unnamed "grep test".
- Run the release as an authority method under its lock, and record it as a measure-only exception to I-12.
- Define D-11's probe semantics: with no row for the canon, it returns the count and releases nothing.

### E5 EDITORIAL: wording on the reconcile
- The reconcile runs inside `loadState`, before the memoized promise settles, not inside a chain step (`folderConsent.ts:114-138`). Ordering still holds because every chain step awaits that promise; correct the description.
- Specify that a failed record write keeps the binding.

### E6 EDITORIAL: routing and closing
- OI-5 names opus only for S2b. S2a carries the security-boundary contract (check-first, whole-call code, no URI to the page, measure-only hook), so its Gate 2 is opus too.
- If split, S2b's PR carries `Closes #1920` (MC-14734); S2a references it.

### E7 EDITORIAL: T-S2b's `%2F` coverage
T-S2b's "`%2F` handling" over FakeTree never builds a URI. The encoding path is `uri.rs`/`wire` through `AndroidTreeIo`. Either cite the S1a encoding tests as the cover, or run a leg over `fake_provider` (which would need `openRead`).

## Maintainer questions
- F1: MC-14731 rests on a refuted premise. Removing folders from workspaces cannot repair an unreadable or newer native store; only `forget_all` (today reachable only through a restore) does. Options:
  - (a) Pull in the #2593 "Forget all folders" control now (MC-14732 is a scope cut, so building it is allowed) and point the copy at it.
  - (b) When the page holds no `saf:` binding and a pick answers `not-saved`, offer a confirm that runs `forget_all`. Note that this overwrites a newer-version store, which MC-350 otherwise keeps.
  - (c) Copy without a recovery tail, with "update the app" for the newer case (needs a distinct code).
  - (d) Not in this ticket, build later.

## Non-blocking improvements
- The load reconcile runs `checkRoot` for each `saf:` binding in sequence inside `loadState`. Each call can wait up to `CALL_WAIT` (30 s, `plugin.rs:57`) for several native calls, and every consent read (run start, workspace view) waits behind it. Run the checks concurrently or bound them. Benefit: no stalled first folder view. Cost: small.
- Cost diagnostic: `open_file_at` lists the parent per file (`plugin.rs:291-300, 362-366`), so a `read_many` of 256 files in a 1000-entry folder makes 256 listings. D-9b's 7-file fixture measures nothing. Add a DX row with a synthetic 1000-file folder and record search time.
- With the pick not held busy, Remove and Delete stay enabled during a pending pick. A stale answer for a since-deleted workspace would bind an orphan, since `bindFolder` does not check the workspace itself. The picker covers the page, so this is unlikely; the "latest pick wins" token should also drop answers for a workspace that no longer exists.
- The Android branches pass `Fence::Open`. Record that #410's Android sync folder must revisit this (MC-14011 open question).

## Previous-round rebuttals
None (round 1).

## Premises table check (against 8262c0059)
| premise | result | evidence |
|---|---|---|
| Android list/walk/read_many/hash answer folder-unsupported | CONFIRMED | `commands.rs:437-447` (`run` → `platform_gate(cfg!(desktop))`), `:557-599` |
| `folderAvailable` desktop only | CONFIRMED | `folderConsent.ts:593-595` |
| restore clear native calls desktop only | CONFIRMED | `folderConsent.ts:564-573` |
| boot gate desktop only | CONFIRMED | `folderUndo.ts:1291-1295` |
| `RESOLVE_ABORT_CODES` lacks root-revoked | CONFIRMED | `folderUndo.ts:361`; blocked → `done` at `:443-444` (T-S2d is red at base by reasoning) |
| `folder_pick` Android passes `None` | CONFIRMED | `plugin.rs:565`; `Authority::pick(replacing)` exists `authority.rs:254-258` |
| TreeIo Dir = `Vec<String>` | CONFIRMED | `plugin.rs:318`, `fake.rs:127` |
| `Link` not reachable from `Built` | CONFIRMED | `plugin.rs:186-188, 459-462`. Note: `SafState.transport()` also yields the transport (`:520-533`) |
| root-revoked maps to no-folder in `folderApproval.ts` | CONFIRMED | `folderApproval.ts:324-325, 360-361`; `folderGate.ts:336` maps to folder-missing |
| `FOLDER_CODES` include the three codes | CONFIRMED | `folderBackend.ts:44-57` |
| `advertisedFor` gives read+write for any folder | CONFIRMED | `advertisedFor.ts:59-61` |
| `utilityAvailable` allows Android | CONFIRMED | `utilityConversation.svelte.ts:524-526` |
| no "Forget all folders" control | CONFIRMED; consequence F1 | grep `forgetAll` |
| walk caps, floor, `read_many` aborts only on RootMissing | CONFIRMED | `walk.rs:23-31, 675`; `floor.rs:94-95` always folds |
| no measure revoke hook | CONFIRMED | `lib.rs:1152-1174` |
| pinned tests to amend | PARTIAL; see E2 | |

## Required tests check
- RR claims red at 8262c0059, by reasoning, not executed:
  - T-S2a1 (`folderConsent.test.ts:541`), T-S2a2 (`:526-533` expects `[]`), T-S2a4 (`folderUndoHooks.test.ts:86`), T-S2d, T-S2f, T-S2g, T-S2h (base `pick()` sends no args) and T-S2i (`WorkspaceFolderSection.svelte.test.ts:165-179`) would each fail on the intended defect.
  - T-S2p is correctly flagged as not reproducible on the host.
- Mutants:
  - M-S2-2 is killable only by the unrealistic leg (F3).
  - M-S2-10 is missing its guard leg (F2).
  - M-S2-11's killer is unspecified (E4).
  - The others map to their named tests.
- Device rows:
  - Pool, synthetic fixture, `guard pick --confirm folder --folder RisuSafSelftest` (MC-14262, `live-checks.md:47`), no listing of user folders and Fold 7 excluded are all respected.
  - D-10(a) is defective (F4).
  - D-11's probe semantics are unspecified (E4).

## Split
Splitting into S2a (Rust) then S2b (page) is acceptable. Each half carries a distinct critical contract with its own opus Gate 2 (E6). S2a alone exposes nothing new: no folder is advertised while `folderAvailable` stays false, and the read commands remain check-first. One PR (~1,000-1,300 lines INF) is also defensible.

## Simpler path (advisory, MC-777)
A pre-call `authority.check` plus a post-call `tree.root()` recheck gives the whole-call guarantee for revocation and root removal with one extra call. It also covers revocations the provider never reports (the same-process transient grant). The sticky flag can stay for errors met during the call, but it is no longer the only mechanism. No simpler mechanism found for the rest.

## Evidence and artifacts
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/saf-sizing`, HEAD 8262c0059, untracked `Agents/mc/saf2.md` and `Agents/stages/1920/S2_PLAN.md` (`git status --short`).
- Read, with Read/Grep only:
  - `src-tauri/src/folder_fs/{commands,mod,walk,floor(grep),roots(grep),grants(grep)}.rs`
  - `src-tauri/src/saf_tree/{plugin,authority,tree_io,store(grep),refuse(grep),fake,fake_provider,mod}.rs`, `src-tauri/src/lib.rs:1100-1190`
  - `src/ts/process/mcp/folder/{folderConsent,folderApproval,folderUndo,folderBackend,folderShare(grep),folderGate(grep)}.ts`, `src/ts/process/utility/{advertisedFor,utilityConversation(parts)}.ts`, `workspaceModel.svelte.ts:165-191`, `src/lib/Utility/WorkspaceManager.svelte:336-575`
  - tests at `folderConsent.test.ts:520-645`, `folderUndoHooks.test.ts:75-104`, `WorkspaceFolderSection.svelte.test.ts:155-179`
  - PLAN.md r3/r4 sections, SIZING.md §6-8, MC-13150..13159, `Agents/mc/{saf1a,saf2,guardscroll}.md`
- Executed: none beyond file listing, `git log`/`git status` and reads. Every behavioural claim above is reasoning over source. The Android transient-grant behaviour (F3(b), F4) is INF, from PLAN r4's own INF note and the Android API reference as recalled. The observation that settles it: in a fresh process versus the picking process, does a `list` call fail after `releasePersistableUriPermission`?
- Artifacts: this file only.


---
# Round 2

[REJECT]

# #1920 S2 Gate 1, round 2 (opus-reviewer, fresh context, [workflow-dispatch:saf2-g1-2])

Plan reviewed: `Agents/stages/1920/S2_PLAN.md` (designer r2), in worktree `C:/Projects/RisuAI/.claude/worktrees/saf-sizing`, branch `claude/saf2`, HEAD 8262c0059. `git status --short` shows three untracked files: `Agents/mc/saf2.md`, `Agents/stages/1920/S2_GATE1.md` and `S2_PLAN.md`. Rulings read: MC-14730, MC-14733, MC-14734, MC-14735 (supersedes MC-14731/14732), MC-14010, MC-13157..13159. The round 1 verdict was `S2_GATE1.md`.

Evidence is source reading at 8262c0059. No test, build or device run was executed (Gate 1). No repository file was written.

## Summary

r2 closes round 1's F1, F3, F4, F5 and E1-E7 against source. The new "Forget all folders" control (MC-14735) is sound:
- it calls an existing native path (`folder_forget_all` → `Authority::forget_all`) that replaces an Unparsable or Newer store;
- it writes the page record only after a native success;
- it leaves the journal alone;
- it is covered end to end by T-S2u (jsdom) and T-S2v (plugin rig).

Two substantive findings block:

- **N1 (round 1's F2, still open in another form).** The pre-pick retain checks `state.mode === 'loaded'` before it calls `honouredInStep(state)`. When that read fails, `honouredInStep` turns the state `unwritable` and returns an empty map. The guarded retain then sends `[]`. This is the failure F2 named (every native row dropped, then every binding unbound on the next load), reached through a failure of the step's own read instead of the load's. T-S2m's `unwritable` leg fails only the first read, so it does not catch this.
- **N2.** Nothing in the plan says where the Android "Choose" gets `replacing`. The missing view keeps no canon. A re-pick of the same tree without `replacing` is refused `overlap` (`refuse.rs:112-125`), and the user then sees "Another workspace already uses this folder". That fails A4 ("Choose again re-binds with `replacing`"). The only host test, T-S2h, covers `folderBackend.pick` alone.

Both corrections are small. The rest of r2 is ready.

## Findings

### N1 SUBSTANTIVE: the pre-pick retain guard is evaluated before the read that can make the record `unwritable`
- Classification: defect. Follow-up: fix-in-this-PR (binding lifecycle; the loss is silent). Round 1 F2 is not closed.
- Governing contract:
  - PLAN I-11 and MC-13159: only `not-consented` unbinds.
  - S2-I6: a page retain is sent only for a `loaded`, unsealed record.
  - F2's closure condition.
- Plan text, item 9: "When `state.mode === 'loaded' && !sealed`, it runs `narrowNative('retain', b => b.retain(saf canons of honouredInStep(state)))`".
- Source:
  - `honouredInStep` calls `readFresh` (`folderConsent.ts:159-166`).
  - `readFresh` answers `null` when `store.read` throws or the bytes do not decode (`:144-156`).
  - `honouredInStep` then calls `enterUnwritable(state)`, which sets `state.bindings = emptyMap()` (`:105-107`), and returns that empty map (`:162-163`).
  - The existing narrowing paths check the mode only after the step's read. `dropBinding` reads at `:405` and `narrowSet` checks the mode at `:265`. `refuseBind` follows the same order. So no existing path has this ordering.
- Reachable state: the load read succeeds (`loaded`), and the pick step's own `store.read` of `consent/folder-bindings.json` throws once. This is the same transient read failure F2 assumed.
- Predicted outcome:
  1. Retain `[]` → `Authority::retain` keeps no honoured folder row (`authority.rs:189-195`) and releases every grant (`:164-174`).
  2. On the next launch the record reads fine. The S2 load reconcile's `check` answers `not-consented` for every `saf:` binding (`authority.rs:239`), and the reconcile unbinds them all.
- Test gap: T-S2m's `unwritable` leg is "first `store.read` throws", so the state is already `unwritable` before the guard runs. M-S2-18 (guard dropped) dies there. The ordering mutant (guard before the fresh read) survives every listed test.
- Closure condition:
  - Item 9 states that the retain runs only when, after the step's read, the read gave a record and the mode is still `loaded` (or it retains `canonsOf(state.bindings)` with no fresh read; see Simpler path).
  - T-S2m gains a leg: the load read succeeds, the second `store.read` of the key throws (`memoryByteStore.failRead` with a counter, `src/ts/process/files/tests/memoryByteStore.ts:39`), and no `folder_retain` precedes `folder_pick`.
  - A mutant evaluates the guard before the read, and that leg kills it.

### N2 SUBSTANTIVE: where the UI gets `replacing` is not specified, and no host test covers it
- Classification: verification-gap. Follow-up: fix-in-this-PR (A4 acceptance row).
- Governing contract: A4 ("The binding stays, and Choose again re-binds with `replacing`"); PLAN r3/r4 T-A6 (a re-pick of the same tree without `replacing` answers `overlap`).
- Source:
  - `check_pick` refuses a tree nested in or equal to any stored row unless that row's key is `replacing` (`saf_tree/refuse.rs:112-125`; PLAN.md:591 "pick `primary:Notes` without `replacing` -> `overlap`").
  - `WorkspaceManager.chooseFolder` calls `consent.pickWorkspaceFolder()` with no argument (`WorkspaceManager.svelte:494, 498`).
  - The missing view keeps only `leaf`, not the canon (`:337, :390`).
  - Plan items 9 and 14 add the parameter but never say which canon the section passes. The plan never mentions `replacing` in the UI.
- Reachable state: a folder whose grant was revoked (D-10 step 4, A4) shows the missing view. The user taps Choose and picks the same folder.
- Predicted outcome, if the implementation passes nothing, or passes only `folderView.canon` from the bound view:
  - the pick is refused `overlap`;
  - the user sees the new `folderOverlapWorkspace` text ("Another workspace already uses this folder…"), which is false;
  - the only way out is Remove, then Choose.

  T-S2h checks only that `folderBackend.pick('saf:…')` sends the argument, so M-S2-9 dies at the backend while a dropped argument at the call site survives. D-10(4) would catch it only on the device.
- Closure condition:
  - Item 14 says that on Android, Choose passes the workspace's honoured canon, read through `getFolderConsent(workspaceId)` (or stored in the missing view) and never derived from the label.
  - A jsdom leg (T-S2k or T-S2u) covers the missing view and the bound view, and asserts that the `folder_pick` args carry that canon.
  - A mutant drops the argument at the call site.

### E1 EDITORIAL: Rust wiring visibility and the `make` closure
- `SafState::transport()` is private (`plugin.rs:520`), and so is `plugin::blocking` (`:535`). The Android branches in `folder_fs/commands.rs` cannot call either as item 3 writes it.
- `make: impl FnOnce(&CheckedTree) -> T` uses `state.transport()?` inside a closure that does not return a `Result`.
- The expected files say "plugin.rs (pick replacing only)". In practice plugin.rs also gains a `pub(crate)` read entry, like `check` at `:582-584`, or a visibility change. Correct the description.

### E2 EDITORIAL: D-10 needs a near-tie rule
- The pass rule compares page-observed times: the release returns before the search ends.
- The recheck runs natively before the reply crosses IPC. A release that lands between the recheck and the page's receipt gives a complete answer, and the row would read FAIL although the behaviour is correct.
- Add a rule: an observed gap under a stated margin (for example 50 ms) is INCONCLUSIVE.
- With 2000 files and `row_of` listing per open, the search should run for seconds, so this is unlikely.

### E3 EDITORIAL: `forgetAllFolders` result handling
- The UI behaviour for `ok:true, persisted:false` is unspecified. One option is to raise `folderUnwritable`, as `chooseFolder` does at `WorkspaceManager.svelte:517-518`.
- Whether `dropped` lists workspaces on a failed write is also unspecified, and so is the in-memory binding state in that case. State that the in-memory bindings clear and that the labels of `dropped` clear. Otherwise the bound view shows an empty name until reload.
- `forgetAllFolders` is exported and its control is gated to Android. A one-line transport guard inside the function would stop a future desktop caller from skipping `revokeAllFolderGrants`.

### E4 EDITORIAL: the load reconcile must never reject the memoized load
- The reconcile runs outside the `try` in `loadState` (`folderConsent.ts:132-135`). If it rejected, `statePromise` would stay rejected for the page's lifetime.
- `checkRoot` never rejects: `call` catches (`folderBackend.ts:293-301`). The record write and `dropFolderTierRow` must be caught too.
- State "never throws" for the reconcile, as `narrowNative` documents for itself.

### E5 EDITORIAL: copy and mutant wording
- `folderForgetAllConfirm` promises Undo history "comes back if you choose the same folder again". In S2, Android has no folder writes and so no undo history (S3, #2591). The sentence is true only once S3 lands. Flag it for the ui-copy pass (OI-2).
- M-S2-27 reads "the body's `Ok` wins over its `Err`". It means the body's `Ok` wins over the recheck's `Err`.

## Round 1 findings: closure check
| finding | status | evidence |
|---|---|---|
| F1 | CLOSED | Item 15 reaches `folder_forget_all` (`commands.rs:533-536`) → `plugin::forget_all` (`plugin.rs:578-580`) → `Authority::forget_all`, which replaces Unparsable or Newer stores (`authority.rs:215-218`). The next pick's precheck then passes (`plugin.rs:483-489`). T-S2u (stateful fake wire: refused, then control, confirm and an opened pick) and T-S2v (`an_unusable_store_refuses_before_the_picker_opens` exists at `tests_plugin.rs:637`) cover it. Copy per MC-14735. |
| F2 | NOT CLOSED, see N1 | The predicate is stated, but it is evaluated before `honouredInStep` can flip the mode. |
| F3 | CLOSED | `Authority::check` reads the row, the persisted R+W list, then the root query (`authority.rs:234-250`). So a release reads `root-revoked`, a forget reads `not-consented`, and a removed root reads `root-missing` (`plugin.rs:144-151`; `tree_io.rs:71-74`), even while provider calls succeed on a transient grant. Existing tests already pin these codes (`tests_authority.rs:349-359, 333, 318`). The T-S2n legs use inputs real `AndroidTreeIo` produces: Revoked needs SecurityException and a grant no longer held (`plugin.rs:130-141`), and a deleted subtree lists NotFound. M-S2-1: leg (d) retakes the grant, so the recheck passes. The flag-less walk then drops directories (`walk.rs:594-596`), and `read_many` records per-file failures (`walk.rs:676`). Both answer something other than `root-revoked`, so leg (d) kills the mutant. |
| F4 | CLOSED (E2 tie rule advised) | Fresh process, a 2000-file fixture, recorded order, an INCONCLUSIVE rule with up to 3 re-runs, and a diagnostic. Search makes several native calls (walk, then `readMany` batches, `folderclient.ts:376-398`), and each is checked, so a release during any batch answers a code. |
| F5 | CLOSED | `androidPickRefusal` applies on the Android transport only. `workspacePickRefusal` is unchanged. `drive-root` maps to PhoneRoot. T-S2l has desktop CG legs and a jsdom desktop `io` leg (M-S2-29). |
| E1-E7 | CLOSED | E1: T-S2a2b, M-S2-19, transport gate, mode parametrization, M-S2-28. E2: R4 (`folderConsent.test.ts:620-631`) and `folderUndoHooks.test.ts:86`. E3: T-S2j missing leg. E4: cfg module, lock, probe semantics, T-S2w. E5: wording. E6: opus at both Gate 2s, closing keywords. E7: cites the `saf_uri_builder_encoding_and_bad_segments` test (`saf_tree/tests.rs:433`) plus D-9b. |

## Previous-round rebuttals
None: r2 disputes no finding, and every round 1 item is marked ADDRESSED. Their acceptance is the table above.

## New "Forget all folders" control: what was checked
- **Native semantics.** `forget_all` keeps rows of another `use` in a Loaded store and replaces Unparsable or Newer stores. It then releases every persisted tree grant that no remaining row names (`authority.rs:197-229`). No other tree-grant registry exists: no Android sync folder (zero `saf_tree` or `target_os = "android"` matches under `src-tauri/src/sync_folder`). The module comment says the store is the only registry (`authority.rs:15-16`). MC-14735 accepts replacing a Newer store.
- **Ordering.**
  - The record is written only after the native call succeeds (S2-I4; T-S2t2, M-S2-21).
  - The mode check follows the step's read (item 15.3-15.4), so the N1 ordering problem does not occur here.
  - The journal is untouched (M-S2-25).
  - A mid-call read during forget-all is answered `not-consented` by the recheck.
  - `resolveHeld` aborts on `not-consented` (`folderUndo.ts:361`), so a journal resolution that races the control leaves the entries pending.
- **Failure after the native call.** `persisted:false` leaves on-disk bindings that the next load's reconcile removes (T-S2t3), consistent with I-11. See E3 for the in-memory state.
- **UI.**
  - The control is rendered only on Android, independent of bindings.
  - Cancel sends nothing (M-S2-23).
  - Desktop has no control (M-S2-24).
  - A sealed record answers `folderBindRestoring`.
- **Plugin providers.** Not affected; `advertisedFor` is keyed on the folder canon.

## Required tests check (reasoning, not executed)
- **RR at 8262c0059.** Each RR would fail at base on its intended defect:
  - T-S2a1: C-AV `['android', false]`, `folderConsent.test.ts:541`.
  - T-S2a2: `:526-533` expects `fw.calls` `[]`; the restore clear sends no native call off desktop, `folderConsent.ts:564-573`.
  - T-S2a4: the boot gate uses `deps.desktop`, `folderUndo.ts:1291-1293`.
  - T-S2a5: R4 expects zero Android calls, `:620-631`.
  - T-S2d: `root-revoked` is absent from `RESOLVE_ABORT_CODES`, `folderUndo.ts:361`.
  - T-S2f, T-S2g (`advertisedFor.ts:59-61`), T-S2h (pick sends no args).
  - T-S2i: F19 at `WorkspaceFolderSection.svelte.test.ts:165`.
- **NC and fixtures.** NC labels are honest, and T-S2p correctly names D-9b as the pre-fix evidence.
- **Feasibility.** `failRead`/`failWrite` exist on the memory store (`memoryByteStore.ts:35-39`). FakeTree has a stateful persisted list and `root_present` (`fake.rs:17-26, 53-57, 80-82`), so the T-S2n hooks are small test-only additions.
- **Mutants.** Each named killer reaches its mutant, except:
  - the N1 ordering mutant (none listed);
  - the dropped `replacing` at the UI call site (N2).

## Device rows check
- Pool, synthetic fixture, `guard pick --confirm folder --folder RisuSafSelftest` (MC-14262), no listing of user folders, and Fold 7 excluded: all respected.
- Each row has a pass observation and a stop rule. D-10 has an INCONCLUSIVE rule (add E2's tie margin). D-11 is NOT RUN without a CDP route. D-12's unreadable-store leg is honestly NOT RUN by design (no hand edits) and is covered on the host.
- D-11 and D-12 probe semantics hold: with no row, `measure_release` releases nothing and returns the persisted tree-grant count. That count is 0 after `forget_all` released all grants.
- D-10 step 4 is the device check for N2.

## Maintainer questions
None.

## Non-blocking improvements
- **Host-test the Android read composition.** Put the Android read entry in `plugin.rs` beside `check` (`:582-584`) and test it on the `tests_plugin.rs` rig. That rig's provider keeps a stateful persisted list and a `root_gone` flag (`tests_plugin.rs:434-489, 751`), so release-then-recheck through the real `Authority::check` and `AndroidTreeIo` runs on the host, and D-10 stops being the only evidence for the wiring. Cost: a `list` verb on that rig provider.

## Simpler path (advisory, MC-777)
- N1 comes from mixing a fresh-read helper, which can change the mode as a side effect, with a mode guard.
- Simplest option: the pre-pick retain sends `canonsOf(state.bindings)` when `loaded` and unsealed, with no fresh read. Android runs one page, and every bind or unbind updates `state.bindings`. This matches `reconcileAllowSet` (`folderConsent.ts:249-255`).
- Alternative: drop the Android pre-pick retain. The load retain plus `narrowSet` already keep the native set narrow, and a stale row only causes a fail-closed `overlap`.
- Either option removes the failure class. Otherwise, none found.

## Evidence and artifacts
- **Snapshot.** `C:/Projects/RisuAI/.claude/worktrees/saf-sizing`, HEAD 8262c0059. `git log --oneline -3` and `git status --short` were run; there are three untracked docs and no tracked changes.
- **Read with Read/Grep:**
  - `S2_PLAN.md` (r2), `S2_GATE1.md`, `Agents/mc/saf2.md`, `Agents/mc/saf1a.md` (MC-14010), `Maintainer-Context.md` MC-13157..13159, PLAN.md `replacing` lines.
  - `src/ts/process/mcp/folder/folderConsent.ts` (whole), `folderBackend.ts:285-342`, `folderUndo.ts:352-451, 1284-1299`, `src/ts/process/mcp/folderclient.ts:340-428`, `src/ts/process/utility/advertisedFor.ts` (grep), `src/lib/Utility/WorkspaceManager.svelte:336-575, 770-830`.
  - `src-tauri/src/saf_tree/{authority.rs (whole), plugin.rs:100-399, 440-654, fake.rs:1-200, fake_provider.rs:400-493, mod.rs, refuse.rs (grep), tree_io.rs (grep), tests_authority.rs (grep), tests_plugin.rs (grep, 637-662)}`, `src-tauri/src/folder_fs/{commands.rs:425-684, walk.rs:555-682}`, `src-tauri/src/lib.rs:1140-1177`.
  - Tests: `folderConsent.test.ts:515-639`, `WorkspaceFolderSection.svelte.test.ts` (grep), `memoryByteStore.ts` (grep).
- **Executed.** Only `git log`, `git status`, `Get-ChildItem` and line counts. Every behavioural claim above is reasoning over source; no mutant or test was run.
- **Artifacts.** This file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\saf2\S2_GATE1_r2.md`).


---
# Round 3

[EDITORIAL]

# #1920 S2 Gate 1, round 3 (opus-reviewer, fresh context, [workflow-dispatch:saf2-g1-3])

Plan reviewed: `Agents/stages/1920/S2_PLAN.md` (designer r3) in worktree `C:/Projects/RisuAI/.claude/worktrees/saf-sizing`, branch `claude/saf2`, HEAD 8262c0059. `git status --short` shows only three untracked docs (`Agents/mc/saf2.md`, `Agents/stages/1920/S2_GATE1.md`, `S2_PLAN.md`); no tracked changes. Rulings read: MC-14730, MC-14733, MC-14734, MC-14735 (supersedes MC-14731/14732). Earlier verdicts: round 1 and round 2 in `S2_GATE1.md`.

Evidence is source reading at 8262c0059 plus resolved tauri 2.12.7 Android source. No test, build, mutant or device run was executed (Gate 1). No repository file was written.

## Summary

- r3 closes N1 and N2 by construction, and every round 1 and round 2 closure condition holds against source (tables below).
  - N1: `recordInStep` computes `kind` from `state.mode` after `honouredInStep` has awaited its read. A failed or undecodable step read therefore yields `memory`, and no retain is sent.
  - N2: `replacing` is now taken from the record the pick step itself read, by workspace id, so it no longer depends on which view is shown.
- The new mechanism adds no new defect I could construct. I traced the chain ordering, the synchronous seq test with `bindFolder`, the native `replacing` semantics, the discard path and `forgetAllFolders` in both record kinds.
- No SUBSTANTIVE finding. There are four EDITORIAL test-specification corrections. One (R3-E1) is a plan-internal contradiction the implementer must resolve one way or the other, but neither resolution is a wrong behaviour.
- The round count stays at two consecutive substantive rejects. This [EDITORIAL] neither counts toward nor breaks the streak.

## Findings

### R3-E1 EDITORIAL: T-S2y leg 3 contradicts item 5; the picker opens before `replacing` is validated
- Plan item 5 has `plugin::pick(app, replacing)` simply pass `replacing.as_deref()` to `authority.pick`.
- T-S2y leg 3 expects `Some("C:\\x")` → `invalid` "before the picker (zero `pick` calls on the provider)".
- Source:
  - `plugin::pick` calls `precheck_store` and then `transport.pick().await` (the picker), and only afterwards runs `authority.pick` inside `with_picked` (`plugin.rs:556-567`).
  - `Authority::pick` validates `replacing` first, but by then it is consuming the already-awaited answer (`authority.rs:254-258`; `plugin.rs:177-203`).
  - The rig logs every picker open as `"pick"` (`tests_plugin.rs:505-510`).
- So, as written, the leg is red against the plan's own item 5. There is no production consequence: the page sends `replacing` only for a `/^saf:[0-9a-f]{32}$/` canon, and an invalid one takes no grant.
- Correction, either one:
  - (preferred) item 5 has `plugin::pick` check `key_of_canon` on `replacing` before `precheck_store`, answering `invalid` with no picker;
  - or leg 3 expects one `pick` call, `invalid`, zero `takePersistable` and no row.

### R3-E2 EDITORIAL: T-S2k2 legs (b) and (c) need the fake to flip `checkRoot` on the pick
- Each leg asserts that after Choose the section shows the bound view with the label.
- After the bind, `folderRefresh++` reruns `loadFolder` → `resolveRunFolder` → `checkRoot` (`WorkspaceManager.svelte:375-411, 535`). With `native.checkRoot` still `RejectWith('root-revoked')` or `RejectWith('not-consented')`, the view returns to missing or held not-bound, and the assertion fails for a fixture reason.
- The fixture column says "stateful fake wire", so this is implied. State it: `native.pick` sets `native.checkRoot = { ok: true }` when it answers SAF_A.

### R3-E3 EDITORIAL: amended R4 (T-S2a5) needs a `saf:` binding to see `folder_check_root`
- Item 9 checks only `saf:` bindings.
- R4 binds `X = 'C:\\work\\x'` (`folderConsent.test.ts:34, 620-631`). Its amended Android store2 leg would therefore see `folder_retain` and no `folder_check_root`.
- Use a `saf:` + 32 hex canon in that leg, or expect only the retain.

### R3-E4 EDITORIAL: small test and wording precision
- T-S2m L5:
  - The sealing clear runs after `from` is captured, so the slice is `[['folder_forget_all'], ['folder_pick']]`, not only the pick.
  - L5 should also say whether `replacing` is expected. `recordInStep` reads the record under the seal, so `replacing: SAF_A` is sent. That is harmless: a same-tree answer reuses K, and `sealedRefusal` → `narrowSet` keeps K because the record still holds it (`folderConsent.ts:316-320, 261-268`).
- Item 11.4: "A throwing step yields `undefined`: no retain was sent" holds only for a throw before the retain. Say "the pick goes on without `replacing`".
- T-S2c E4 leg: assert that `getFolderConsent('w1')` resolves to the canon, not merely that it resolves. `getFolderConsent` swallows a rejected load as `null` (`folderConsent.ts:475-490`). M-S2-39 is still killed by the following `bindFolder` assertion (`inChain` turns the rejected load into `not-saved`, `:271-281`), but the first assertion should not be vacuous.

## Round 2 findings: closure check

| finding | status | evidence |
|---|---|---|
| N1 | CLOSED | Item 10: `recordInStep` awaits `honouredInStep` and then tests `state.mode`. `honouredInStep` → `readFresh` null → `enterUnwritable` sets `mode='unwritable'` and empties the bindings (`folderConsent.ts:105-112, 144-166`). So a failed or undecodable step read gives `memory`, and item 11.2 sends no retain. Nothing outside the chain flips the mode: the only `enterUnwritable` callers are `loadState` and `honouredInStep`, and every `honouredInStep` caller runs inside `inChain` (`:318, 329, 405`). The step is therefore not interleaved. The closure conditions are met: (1) the item text; (2) a leg in which the load succeeds and the second read throws (T-S2m L2, with `failRead` set after the load; a per-key hook, `memoryByteStore.ts:39, 58-62`), plus an undecodable leg (L3); (3) M-S2-32 (guard before read), which under L2 sends `['retain', []]` and is killed. |
| N2 | CLOSED | Item 11.3 takes `replacing` from `record.bindings[workspaceId]` in the step's own read; item 19 passes `selected.id` at both call sites (`WorkspaceManager.svelte:494, 498, 808`). The bound, missing (`root-revoked`, `folderGate.ts:336`) and held not-bound views all come from the same consent record, so the canon does not depend on the view. Natively, `check_pick` skips only the row whose key equals `replacing` (`refuse.rs:112-113`); a same-tree re-pick reuses key K and the row and skips the take when the grant is held (`authority.rs:271-283`). Closure conditions met: the jsdom legs over the bound and missing (and held) views assert the `folder_pick` args (T-S2k2), and the call-site mutant M-S2-33 is killed by legs (a)-(c). Added: a host RR T-S2h2(1) (red at base, since base sends `{}`: `folderBackend.ts:326` passes `undefined` and `@tauri-apps/api` `invoke(cmd, args = {})`, `node_modules/@tauri-apps/api/core.js:327`), rig T-S2y (see R3-E1) and device D-10(5). |
| E1 | CLOSED | Item 3: `plugin::read` sits beside `check` (`plugin.rs:582-584`), obtains `state_of(app)?.transport()?` inside `blocking`'s body before `checked_read`, and `make` is infallible. `AndroidTreeIo::new(link, &str, &str)` and `Link::new(Arc<dyn Transport>, Duration)` match (`plugin.rs:112, 260`). Expected files list `plugin.rs` with both changes. |
| E2 | CLOSED | D-10 has a 50 ms near-tie INCONCLUSIVE rule. |
| E3 | CLOSED | Item 14 guard (`unsupported`, no native call); `dropped` and in-memory state for the `loaded`/write-fail/`memory` cases; item 20 clears the dropped labels and shows no text on `persisted:false`, matching `removeFolder` (`WorkspaceManager.svelte:546-551`). M-S2-40. |
| E4 | CLOSED (see R3-E4 for an assertion detail) | Item 9 wraps the reconcile; T-S2c E4 leg; M-S2-39. |
| E5 | CLOSED | The undo sentence is dropped; M-S2-27 is reworded. |
| Non-blocking (host-test the read composition) | ADOPTED | T-S2x on the `tests_plugin.rs` rig. The rig keeps `persisted` and `root_gone` (`tests_plugin.rs:432-503`); a `list` verb is to be added. Leg (2) reaches `root-revoked` through the real `Authority::check` (`authority.rs:241-245`), and leg (3) reaches `root-missing` through `query_root` NotFound → Missing (`plugin.rs:144-151`). |

## Round 1 findings: closure check
F1, F3, F4 and F5 and E1-E7 stay CLOSED as accepted in round 2. r3 carries them unchanged. I spot-checked items 2, 14, 18 and 20 and D-10 against the same source lines; F2 is superseded by N1 (closed above).

## Previous-round rebuttals
None: r3 disputes no finding. On the round 2 Simpler path advisory, r3 rejected both of its options with reasons (memory over store; the orphan row from a pick that outlives its page, required by `PLAN.md:402`). That is an advisory disposition, not a rebuttal. The reasons hold: `authority.pick` writes the row before any page bind (`authority.rs:287-302`), and the plugin pick has no bound (`plugin.rs:553-567`; `SafTreePolicy.kt:258-260`).

## New-defect review of the r3 mechanism (reasoning over source, not executed)
- **Chain ordering and S2-I8.**
  - `bindFolder` calls `inChain` synchronously after its two synchronous checks (`folderConsent.ts:312-324`). So a fresh answer's bind step is queued in the same synchronous run as the seq test, ahead of any later pick step.
  - A later Choose increments `pickSeq` before its first `await`, so the earlier answer is already stale by the time the later retain runs.
- **Native `replacing` scope.**
  - `replacing` only removes K from the overlap scan.
  - A pick of a different tree derives a new key, and `previous` is looked up by the new key (`authority.rs:272-276, 285`), so K's row is never changed. The page's `bindFolder` then forgets K through `narrowSet`.
  - A stale answer equal to K (same-tree reuse) is not forgotten by `discardPickedFolder`, because `holdsCanon` keeps K (`folderConsent.ts:217-220, 261-264`).
- **`discardPickedFolder` with a `memory` record** sends nothing. This is correct: under `memory` it cannot tell whether the canon is a reused bound key. M-S2-37 is killed by the T-S2k memory leg.
- **Load reconcile.**
  - Every consent call awaits `loadState`, and every chain step awaits it first, so no bind, unbind or clear write interleaves with the reconcile's write.
  - The post-check `sealed` re-test covers a restore that sealed meanwhile.
  - `Authority::check` answers `not-consented` only for a malformed key or a missing honoured row (`authority.rs:235-239`). Store read failures answer `not-saved`/`io` (`:78-85`), so a transient store fault never unbinds.
- **`forgetAllFolders`.**
  - The native call comes first; the step read comes after it, through `recordInStep`.
  - A `memory` outcome leaves the stored bindings, which the next load's reconcile removes (`not-consented`), consistent with I-11.
  - `forget_all` replaces an Unparsable/Newer native store (`authority.rs:215-218`).
- **Retain set content.** `canonsOf(record.bindings)` can include a non-`saf:` canon; `Authority::retain` drops malformed keys (`authority.rs:190`), so it is harmless.
- **Desktop.**
  - No record read and no `replacing`; `pick()` args stay `{}` on the wire.
  - The UI passing `workspaceId` on desktop is ignored there, and no test asserts `pickWorkspaceFolder` call arguments (grep: zero matches).
- **Plugin providers.** `advertisedFor` is keyed on the folder canon, so no provider list is consulted.

## Required tests check (reasoning, not executed)
- **RR red at base:**
  - T-S2h2(1): `{}` ≠ `{replacing}`.
  - T-S2a1/a2/a4/a5, T-S2d, T-S2f, T-S2g, T-S2h and T-S2i, as accepted in round 2.
  - The amendment in R3-E3 is needed for T-S2a5's `check_root` half.
- **"Red against the r2 design" claims:**
  - T-S2m L2/L3 vs M-S2-32: retain `[]` is observed.
  - T-S2k2 (a)-(c) vs M-S2-33: args `{}`.

  Both are concrete enough for the implementer to demonstrate in a scratch mutant, as OI-4 requires. That is acceptable at Gate 1, provided Gate 2 sees the recorded failures.
- **Mutant killers:** each new killer reaches its mutant, apart from the M-S2-39 assertion detail (R3-E4) and the T-S2y fixture conflict (R3-E1). M-S2-36 is killed by T-S2y leg 2: with `None`, a same-tree re-pick answers `overlap`, per the existing test at `tests_plugin.rs:592-594`.

## Device rows check
- The pool, synthetic fixture, guard pick per MC-14262, no listing of user folders and Fold 7 exclusion are all unchanged and respected.
- D-10(5) is reachable after D-10(3): the release leaves the row (measure-hook semantics), so the missing view shows. Choose sends `replacing` = K; the native side reuses K and takes the grant again because it is no longer held (`authority.rs:277-283`). The pass, stop and inconclusive rules are stated, including the 50 ms tie rule.

## Maintainer questions
None.

## Non-blocking improvements
- **Android double tap before the picker appears.** Item 19 drops `folderBusy` across the Android pick, which is right: the pick has no bound.
  - Tauri 2.12.7 keeps a single `startActivityForResult` callback (`tauri-2.12.7/mobile/android/src/main/java/app/tauri/plugin/PluginManager.kt:51, 152-154`). Two quick taps therefore launch two pickers. The first invoke never resolves, and the second picker's answer is the one bound. There is no data effect: no row comes from the unanswered pick, and no lock is held.
  - Benefit of a short `pickStarting` flag (set at entry and cleared once the pick step has sent `folder_pick`): no second picker. Cost: a few lines and one jsdom leg.
  - Also: by the same single-callback fact, a superseded pick's refusal or cancel cannot arrive on the page. Specifying that every stale answer kind is ignored (not only a canon) would make the seq rule uniform at no cost.

## Simpler path (advisory, MC-777)
- The N1/N2 failures came from mixing a side-effecting fresh read with a guard evaluated earlier, and from a UI that held no canon.
- `recordInStep`, one tagged value per step from the step's own read, is already the simple mechanism that removes the class: nothing can test the mode before the read without changing the helper.
- None further found.

## Evidence and artifacts
- **Snapshot.** Worktree `C:/Projects/RisuAI/.claude/worktrees/saf-sizing`, HEAD 8262c0059. Ran `git log --oneline -3` and `git status --short`: three untracked docs, no tracked changes.
- **Read with Read/Grep:**
  - Plan and verdicts: `S2_PLAN.md` (whole), `S2_GATE1.md` (rounds 1 and 2), `Agents/mc/saf2.md`, `PLAN.md:396-407`.
  - Page source:
    - `folderConsent.ts` (whole);
    - `folderBackend.ts:285-344`;
    - `folderGate.ts:300-366`;
    - `WorkspaceManager.svelte:325-569`, plus a grep for `chooseFolder|folderBusy`;
    - `tauriByteTransport.ts:125-132`.
  - Tests:
    - `folderConsent.test.ts:20-79, 510-644`;
    - `WorkspaceFolderSection.svelte.test.ts:40-189`;
    - `folderWire.ts` (whole);
    - `memoryByteStore.ts:25-80`.
  - Rust and Kotlin:
    - `saf_tree/plugin.rs:100-161, 163-214, 245-359, 440-654`;
    - `authority.rs:60-322`;
    - `refuse.rs:80-136`;
    - `key.rs:60-86`;
    - `tests_plugin.rs:425-664`;
    - `folder_fs/commands.rs:425-640`;
    - `SafTreePolicy.kt:250-270`.
  - Dependencies:
    - `src-tauri/Cargo.lock` (tauri 2.12.7);
    - `tauri-2.12.7/mobile/android/.../PluginManager.kt` (grep);
    - `node_modules/@tauri-apps/api/core.js:327-329`.
- **Executed.** `git log`, `git status`, `Get-ChildItem`, line counts, a Cargo.lock grep and a registry directory listing. Every behavioural claim above is reasoning over source; no test, mutant or build was run.
- **Artifacts.** This file only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf2\S2_GATE1_r3.md`.
