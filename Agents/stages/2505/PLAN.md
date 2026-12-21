STATUS: PLAN READY

# PLAN rev 3: #2505 F3, page route of the native `.rtb` restore copy

Target `Agents/stages/2505/PLAN.md` in `.claude/worktrees/nativerestore3` (the Orchestrator copies this file). Base 1d237a8b2. Designer: source read only, nothing executed. Inputs: rev 2; Gate 1 r2 `[REJECT]` (S1, E1-E6, N1-N2; `%TEMP%\risu-b715\nr3\GATE1-r2.md`); MC-14520..14529. Rev 1's sizing inputs are INHERITED. Tier 2 critical contract (commit order, asset lifecycle, busy/claim kinds); Gate 2 is `opus-reviewer` at xhigh.

## Summary

- **Mechanism unchanged.** Under the second-rejection rule the mechanism was reconsidered. Gate 1 r2 found that the custody, handover and commit-order design holds against Rust. Its S1 is a gap in the fixtures and the file list, so the mechanism stays.
- **Seam.** Native replaces only the asset half (C1) of `copyRtbEntriesUnlogged`, after C0, under the same hold and `backupLoad`. `copyInlays` and install get the JS-shaped `CopyEnd`. The pipeline is created only after the native outcome (E4).
- **Custody.** After `open_uri` is sent, every exit ends in one of three ways: a `closed` close, proof that no job exists, or a handover. In a handover the follower takes the flag and its own `backupLoad` before the driver returns. A page-side throw during supervision also hands over (X17, E1). JS never falls back once `start` may have been accepted.
- **Handover shows nothing new (MC-14529, product ruling).** The follower runs with `card:'none'`. Only the boot reattach (a reload, MC-14522) shows the card. OQ-A is closed.
- **Rule 7 (MC-14526/14528).** Required deps with real defaults; a lenient read of the state field only; fail closed except on `unavailable`; `undefined` and primitive replies are refused (T19). S1 fix: the two shared Tauri fakes answer both status commands with exactly `{state:'none'}`, the Rust empty-slot shape. The neighbour tests are enumerated and must pass unchanged; one per-file edit is named.
- **Removed earlier (MC-14527, scope cut, #2546).** The send/utility/read-aloud refusal.

## Requirements and scope

| Id | Requirement | Source |
|---|---|---|
| Q1 | Android Settings-picker and opened-file `.rtb` restores use the native copy. JS is the fallback, and the only route everywhere else. | ticket; MC-14523 |
| Q2 | First-run and boot `.rtb` restores stay on JS. | MC-14520 (scope cut, #2545) |
| Q3 | Sealed, deflated or Node restores run wholly in JS and are never split. | rule 2, MC-14403 |
| Q4 | All planned keys are noted and deletion is settled before `start`. | rule 1, CHORE-830 |
| Q5 | I0..I4 run only after `done`, a `closed` close of this token, and C1d. | rule 5 |
| Q6 | Every `.rtb`/`.bin` start, boot included, reads both statuses leniently. It refuses on `copying` or on any error except `unavailable`. | rule 7; MC-14526; MC-14528 |
| Q7 | `backupLoad` is held without a gap: by the restore, then by the follower. | F2 rule |
| Q8 | The cause table maps onto `CopyEnd`, as amended under "Refusal classes". | 2503 PLAN 114-128; MC-14402 |
| Q9 | Reload mid-copy: the reattach card with no Stop, then `nativeImportReattachDone`. | MC-14522 |
| Q9b | A same-page handover shows nothing new. The restore ends with its existing stop text, and the follower holds busy quietly. | MC-14529 |
| Q10 | Hidden page: the copy continues, supervision resumes, no timeout. | MC-14293, MC-14441 |
| Q11 | No job is left open without an owner on any exit. | Gate 1 F1 |
| Out | Send/utility/read-aloud refusal (#2546); #2506; #2507; #2528; #2522; #2545; Rust, Kotlin, `en.ts`, locales | |

## Approach and stages

One app-code writer per checkout. Each stage gets a `sonnet-coder` with exact grants. S3 starts only after S2's tests pass.

**Coder rule for neighbours (S1).** If a neighbour test goes red after rule 7 lands, the fix is never to change rule 7's reading of replies or errors. The coder stops and reports the file. The Orchestrator then either grants a per-file edit (a mock answer, never a relaxed assertion) or routes the question.

| Step | Content | Owned files |
|---|---|---|
| S1 link | `PickedRtb.native?`; `pickedRtbOf(file, native?)`; `pickedRtbOfSource` keeps it; `verifyAndConfirm` sets `VerifiedRtb.native`/`RestorePlan.native` only if `kind==='contentUri' && opened.sealed === null`; router `loadRtb` forwards it unless `firstRun`; fix the `PickedRoute.native` doc | `drive/rtbRestorePlan.ts`, `rtbRestoreEntry.ts`, `backupRouter.ts`; new `tests/rtbNativeLink.svelte.test.ts` |
| S2 driver + custody | leaf `nativeRestoreFlag.ts`; `nativeRtbRestore.ts` (wrappers, strict status, lenient `assetCopyRunning`, pager, `runNativeRtbAssets`, handover, follower, AtBoot); fake; unit tests | all new: `drive/nativeRestoreFlag.ts`, `drive/nativeRtbRestore.ts`, `drive/tests/nativeRtbRestoreFake.ts`, `drive/tests/nativeRtbRestore.test.ts` |
| S3 copy wiring | `RtbCopyPlan` adds `'native'`. `RtbCopyDeps` gains REQUIRED `assetJobs()` and `nativeOffered()`, defaulted in `realCopyDeps`. Rule 7 at C0; the decision; the native branch with late pipeline creation; the mapping. **Shared fakes answer the status commands (S1a).** Run the neighbour list. | `drive/rtbRestoreCopy.ts`; `src/ts/storage/tests/tauriChunkFake.ts`; `src/ts/storage/tests/tauriFsFake.ts`; new `tests/rtbRestoreNative.svelte.test.ts`, `tests/rtbBootRestoreRule7.svelte.test.ts` |
| S4 lifecycle | Bootstrap call after `nativeImportAtBoot`; sweep term; `.bin` gate for rule 7. Run the neighbour list again. | `bootstrap.ts`, `storage/store2/maintenance.ts`, `drive/backuplocal.ts`; edits to `bootstrap.nativeReattachOrder.svelte.test.ts`, `sweepNativeJobStop.test.ts`, `nativeImportRoute.svelte.test.ts`, `backuplocalEncryptedRefusal.test.ts` |
| S5 checks | Mutants in a %TEMP% scratch copy (`node vitest.mjs`); neighbours; `pnpm check` (8 GB heap) | none |

### Shared-fake answer (S1a, S3)

- **`tauriChunkFake.ts`.** In `invoke`'s switch, before `default`, add `native_rtb_restore_status` and `native_import_status`. Each returns a fresh `{ state: 'none' }` per call. This is the Rust empty-slot reply for `status(None, _)`: native_rtb_restore.rs:579 and native_import.rs:539, both `json!({ "state": "none" })`. Every other unknown command still answers `undefined`. `tauriDesktopFake.ts` forwards unknown commands to it (`default:` → `chunk.invoke`), so it needs no edit.
- **`tauriFsFake.ts`, `createDurableInvoke`.** It answers every command except `write_durable` with `undefined` (tauriFsFake.ts:105-118). It gets the same two cases, and its return type widens accordingly.
- **Fixture rule (MC-329).** The reply is the real producer's shape, never `{}`, `null` or `undefined`.
- **Why the fixture and not rule 7.** Real Tauri never answers `undefined` for these commands. They return `Value`, and a unit reply arrives as `null`. A lenient reading of `undefined` would therefore be invisible on devices, and it is the fail-open the gate names. T19 and M42/M43 pin it.

### Interfaces (TS)

```ts
// nativeRestoreFlag.ts (no imports)
nativeRestoreJobActive(): boolean;  setNativeRestoreJob(on: boolean): void
// nativeRtbRestore.ts
rtbNativeStatus(job?, invalidFrom?): Promise<RtbNativeStatus>      // strict; fields as rev 1 (2503 PLAN 106-111)
assetCopyRunning(): Promise<boolean>                               // rule 7, lenient
nativeExpectOf(plan): { items: copy.length, bytes: assets.copyBytes }
nativePagesOf(plan, chunkMax, note: (key) => void): Iterable<RtbNativeItem[]>   // lazy, <=4096/page, notes each key before yielding its page
type NativeAssetsEnd = { kind:'fallback', reason } | { kind:'busy' }
  | { kind:'ended', state:'done'|'changed'|'sourceRead'|'corrupt', status, invalid }
interface NativeAssetsDeps { onBytes(n), noteWritten(key), deletionSettled(): Promise<void>, sleep?, pages? /* test seam */ }
runNativeRtbAssets(link, plan, expectedSize, chunkMax, deps): Promise<NativeAssetsEnd>   // throws only after custody settles
handOverNativeRtbRestore(): void            // always card 'none' (MC-14529)
followNativeRtbRestore(busy, { card: 'reattach' | 'none' }); nativeRtbRestoreAtBoot(deps?)   // AtBoot passes 'reattach'
```

- `expectedSize = plan.source.size` (Gate 1 CONFIRMED for both plain wrappers).
- `RtbCopyPlan = Pick<RestorePlan,'source'|'index'|'assets'|'inlays'|'native'>`, with `native?` optional.
- Rev 1's `nativeItemsOf` is split into `nativeExpectOf` + `nativePagesOf` (F8, C7a/b).

**Item fields** (as rev 1). With `i = copy[n]` and `e = index.entry(i)`:
- `entry = i`, ascending.
- `offset = e.offset`; `limit = index.nextOffset(i)`.
- `nameLength = nameBytes(i).length`; `nameCrc = crc32Final(crc32Update(CRC32_INIT, nameBytes(i)))`.
- `method`, `compressedSize`, `size` (`uncompressedSize`) and `crc` come from `e`.
- `key = assets/${unescAssetName(e.name.slice(2))}`; a null name throws.
- `mode = mode[n]===1 && size<=chunkMax ? 1 : 0`.
- `group` is dense by first `foldAssetKey(key)`.

`key` and `nameCrc` must come from the same entry `i`.

**Commands** (camelCase):
- `open_uri {uri, expectedSize}`
- `plan {job, entries}`
- `start {job, expect, workers:null}`
- `status {job, invalidFrom}`
- `close {job}`

There is no `abort` caller. Errors keep `refusalOf` semantics (nativeImport.ts:232-242). The coder either exports it or copies it, and says which.

**Close (F3, C7c).** The close mirrors `nativeClose` (nativeImport.ts:364-378):
- `ok` and `noJob` give `closed`;
- `busy` gives `busy`;
- anything else throws.

`noJob` counts as closed because an absent token cannot be copying, and `start` re-checks the token under the slot lock (rs:1171-1179).

**Refusal classes** (matched on the raw error text):
- Fallback class:
  - open: `refused-target…`, `open-failed`, `changed`, `unavailable`;
  - plan: `unsupported|badItem|badOrder|badKey|overBound`;
  - start: `badPlan`.
- Busy class: open `busy`, start `busy`.
- Everything else is unexpected and ends `failed`, never fallback. This covers:
  - transport or argument errors and `badReply`;
  - `noJob`/`badState` on plan or start;
  - `internal`;
  - builder throws, and note or settle rejects.

  A silent fallback would hide defects (advisor insight 4).

**Amendment of the 2503 F3 cause table (E3).**
- 2503 PLAN line 118 maps "start `badState`/`badPlan`/`noJob`" (with the open and plan refusals) to "JS fallback, no stop". This plan amends that row for this route:
  - start `badState` and `noJob`, and plan `badState` and `noJob`, are unexpected and end `failed` after custody (close, else handover);
  - start `badPlan` and the plan fallback class still fall back after a `closed` close;
  - the open fallback class is unchanged.
- Reason: on the page's own sequence these answers are out of contract. The sequence is one token, opened and planned on this page under its own `backupLoad`, then started. `startable` checks the token and the `planned` state under the slot lock, twice (rs:1138-1153, 1171-1179), and plan's `noJob`/`badState` leave the job unchanged (rs:499-537, INHERITED from gate r2). Such an answer therefore means the slot was replaced or the page has a defect, and a silent JS fallback would hide it.
- Both mappings keep N2, because `start` was not accepted and the close proves the job gone or hands over.
- MC-14523's "any refusal falls back" is evidently not literal, since `busy` already stops. No new ruling is needed, and no MC entry is proposed.

### Custody table (every exit of `runNativeRtbAssets`)

`setNativeRestoreJob(true)` is called immediately before `open_uri`. "Close" means the close above. "Handover" means `handOverNativeRtbRestore()`, which runs synchronously and before the driver returns or throws:
1. set the flag;
2. take `beginBusy('backupLoad')`;
3. start `followNativeRtbRestore(busy,{card:'none'})`.

The flag comes first (gate r2 N2, adopted): if `beginBusy` threw, the sweep would stay stopped, which is fail safe, rather than leaving a job with no flag.

| # | Exit | Custody | Flag | Result |
|---|---|---|---|---|
| X1 | open `busy` | refused before install | false | `busy` |
| X2 | open fallback class | no job (`changed` leaves none, rs:644-646) | false | `fallback` |
| X3 | open unexpected (answer lost) | `status(None)`: `none` gives an empty slot; a non-copying job is closed; `copying`, a close not `closed`, or a status error gives handover | false / follower | `failed` |
| X4 | plan fallback class | close, else handover | false / follower | `closed`: `fallback`; else `busy` |
| X5 | plan unexpected; pager or builder throw; note or settle reject | close, else handover | false / follower | `failed` |
| X6 | start `busy` | close, else handover | false / follower | `busy` |
| X7 | start `badPlan` | close, else handover | false / follower | `closed`: `fallback`; else `busy` |
| X8 | start `changed`/`sourceRead` (job terminal, nothing written) | close, else handover | false / follower | `ended changed/sourceRead` |
| X9 | start unexpected | `status(job)`: `copying` or terminal: supervise. `opened/planned/refused`: as X5. `none`: flag false. `noJob` or error: handover | as stated | `failed` unless supervised |
| X10 | poll reads `{state:'none'}`. **OUT OF CONTRACT**: supervision polls with the token, and `status(Some(token))` on an empty slot answers `noJob`, never `none` (rs:578-582). Kept as defence. | the slot is proven empty | false | `failed` (`vanished`) |
| X11 | poll `noJob` (the in-contract "vanished" case) | not proof; handover | follower | `failed` |
| X12 | poll error other than `noJob`/`badReply` | retried on the next poll; 4 in a row: handover; `badReply`: handover at once | follower | `failed` |
| X13 | poll `opened/planned/refused` after start was accepted | handover | follower | `failed` |
| X14 | invalid-list paging error | handover | follower | `failed` |
| X15 | terminal; close `busy` or throws | handover | follower | `failed` |
| X16 | terminal; close `closed` | done | false | `failed`/`aborted`: `failed`; `done` + C1d mismatch: `failed`; else `ended` |
| X17 | page-side throw after `start` may have been accepted (E1): `deps.onBytes` throws (the card's `progress.bytes`, rtbRestoreEntry.ts:84, is unguarded), `sleep` rejects, or a log/format/progress-mapping throw, anywhere from the `start` call to the terminal close | handover, then rethrow | follower | `failed` |

- X12's bounded retry is the advisor's optional item. It is INCLUDED because it is cheap: one counter, reset on success.
- **X17 shape.** Supervision runs inside one `try` that covers everything after `start` is sent and before custody settles. Its `catch` hands over, then rethrows, and the copy's existing catch maps the throw to `failed`.
- The import precedent `runNativeCopy` (nativeImport.ts:840-856) lets such a throw escape with the flag set and no follower. It must not be copied (M44).
- MC-14529 consistency: every lost-track exit of a started job (X9 handover, X11-X15, X17) ends `failed` with its existing message, and the follower shows nothing. X4/X7 are never started and end `busy`, which matches the work-in-progress text the follower's busy produces.

Paging: `nativePagesOf` notes each key synchronously while building its page, before that page's `plan` call. Then one `await deletionSettled()` runs before `start`. No full key list is held. `expect` is always `nativeExpectOf(plan)`. C1d compares `written+present+invalid` with `plan.assets.copy.length`.

### Follower and boot (S2)

- **Follower** (`followNativeRtbRestore(busy, {card})`) polls `rtbNativeStatus()` with no token:
  - `none` or a `noJob` refusal ends the follow.
  - A status error is logged, and polling continues with busy held (as `followNativeImport`, nativeImport.ts:900-933).
  - `copying` updates progress. With `card:'reattach'` it also updates the card. The follower never closes a `copying` job.
  - Any other state with a job (opened/planned/refused/terminal) is closed. `closed` ends the follow. After 20 failed closes it gives up: busy ends, any card leaves, and the flag is kept (import parity).
  - At the end: the flag is cleared and busy ends. With `card:'reattach'`, the card leaves and `nativeImportReattachDone` shows. With `card:'none'` (handover, MC-14529), nothing is shown at any point.
  - Closing an opened/planned/refused job is safe: the only route to such a job holds `backupLoad`, so no later restore on this page can own it.
- **AtBoot** reads `rtbNativeStatus()` once:
  - status error: return, with no flag and no busy (mirror of `nativeImportAtBoot`, 951-959; `status(None)` has no error path, rs:576-583);
  - `none`: return;
  - `opened|planned|refused`: quiet close;
  - otherwise: flag and busy before return, then `void follow(busy,{card:'reattach'})` (MC-14522).

### Rule 7 (`assetCopyRunning`)

- Off Tauri: false, with no invoke.
- On Tauri: a raw `invoke` of `native_rtb_restore_status` and of `native_import_status`, each with `{job:null, invalidFrom:null}`, bypassing the strict readers. Each reply is read as follows:
  - an object (not null, not an array) whose string `state === 'copying'`: true;
  - any other string state, known or not: false;
  - any other reply: true. This covers `undefined`, `null`, a string, a number or boolean, an array, and an object with no string `state`;
  - a rejection whose `refusalOf` reason is `unavailable`: the slot counts as `none`;
  - any other rejection: true (MC-14526, MC-14528).
- (a) C0, right after `refuseWhileBusy`, through the required `all.assetJobs()`. True gives `stop('nothing-replaced','busy', backupLoadWorkInProgress, null)`. This covers page, opened and boot `.rtb`.
- (b) `.bin`: after `refuseBackupLoadWhileBusy(busy)` (backuplocal.ts:3091), `alertError(backupLoadWorkInProgress)` then `return refused('busy')`. This also runs for boot `.bin` (MC-14528).
- The early pre-`prepare` check (Gate 1 non-blocking) is not added: C0 suffices.

### Decision (once, after C0 and `openWriter`)

All of these must hold, else the restore runs JS with no native call:
1. `plan.native?.kind==='contentUri'`
2. `plan.assets.limit===null`
3. `await all.nativeOffered()`, defaulting to `restoreAssetPipelineMode()!=='none'` (backuplocal.ts:713-728)
4. `copy.length>0`
5. every copy entry is stored with `compressedSize===uncompressedSize`

**Pipeline placement (E4).** Today `CopyState.pipeline` is filled at state build (rtbRestoreCopy.ts:607-614), and `writeSmall` reads it (312-316).
- JS route (decision false): unchanged; the pipeline is created at state build as today.
- Native branch (decision true): the state is built with `pipeline: null`. `all.createPipeline()` runs only after the native outcome:
  - for `fallback`, assign it, then JS `copyAssets` over the same state;
  - for `ended done`, assign it, then `copyInlays`, with the same flush handling as the JS route.
- Every other native outcome creates no pipeline. T11 ("no `createPipeline`") and T4 ("pipeline gets no `add`") pin this.

### CopyEnd mapping (as rev 1)

| Native result | Page | Text |
|---|---|---|
| rule 7 true, or `{busy}` | `stop('nothing-replaced','busy')` | `backupLoadWorkInProgress` |
| `fallback` | JS `copyAssets` over the same state | none |
| `ended changed/sourceRead` | `Halt {could-not-read, kept:false}` | `backupFileChangedWhileReading` |
| `ended corrupt` | `Halt {corrupt-entry, kept:true}` | `rtbRestoreDamaged` plus copied-kept |
| throw | existing catch: `stop('failed','write-failed')` | `restoreWriteFailed` (MC-14402) |
| `ended done` | `submitted=written`, `equal=present`; skipped += invalid rows named `unescAssetName(index.name(entry).slice(2))`, reason `invalidName`; then `copyInlays`; `flushFailed` gives `console.warn` | none |

Progress: `delta = min(bytes, copyBytes) - reported`, applied only when positive. Top up to `copyBytes` at `done`; inlays continue from there.

## Expected files

New (7): `nativeRestoreFlag.ts` (~15 lines), `nativeRtbRestore.ts` (~450-550 lines), the fake, and 4 test files (S1-S3).

Edited:
- `rtbRestoreCopy.ts` (~100-140 lines)
- `rtbRestorePlan.ts`, `rtbRestoreEntry.ts`, `backupRouter.ts`
- `bootstrap.ts` (1 call), `maintenance.ts` (1 term, dynamic import of the leaf), `backuplocal.ts` (the gate)
- shared test fakes (S3): `src/ts/storage/tests/tauriChunkFake.ts` and `src/ts/storage/tests/tauriFsFake.ts` (2 cases each)
- 4 existing tests: `bootstrap.nativeReattachOrder.svelte.test.ts`, `sweepNativeJobStop.test.ts`, `nativeImportRoute.svelte.test.ts`, `backuplocalEncryptedRefusal.test.ts`

Unchanged:
- install, finish, `rtbBootRestore.ts`
- `nativeImport.ts` (except an optional `refusalOf` export)
- `tauriDesktopFake.ts`, `sendAdmission.ts`
- Rust, Kotlin, `en.ts`, locales

## Invariants and compatibility

- **N1.** I0 or install runs only after this token's `done`, a `closed` close, and C1d.
- **N2.** JS writes assets only if `start` was never accepted and the job is proven gone (no job, or `closed`).
- **N3.** All keys are noted and one settle is done before `start`.
- **N4 (custody).** The flag is true from just before `open_uri` until one of these ends it:
  - a `closed` close;
  - `{state:'none'}`;
  - an open refused before install.

  Otherwise the follower owns the job, the flag and a `backupLoad` entry. `noJob` never clears the flag directly. A page-side throw after `start` may have been accepted also hands over (X17).
- **N5.** `backupLoad` is held without a gap: the follower takes its entry before the driver returns.
- **N6.** Sealed, deflated, Node, first-run and boot restores make no native call except the two rule-7 reads.
- **N7.** Facts equal JS facts. Skipped order is not part of parity (F9).
- **N8 (content identity).** Content identity does not depend on the link. Rust gives a final name only after these match values from the page's verified directory:
  - the header signature, name length and name CRC (rs:914-934);
  - the extent within `limit` (938-944);
  - then either the body CRC at the last piece (976-979), or the mode-1 target's size and CRC (951).

  `expectedSize` must equal the opened length (644-646). A wrong URI therefore gives `changed`, `corrupt` or a fallback, never foreign bytes.
- **N9.** Rule 7 cannot be skipped by omission. A reply that is not an object with a string `state` never proceeds.
- **N10 (MC-14529).** A same-page handover shows no card and no text. Only AtBoot (a reload) shows the reattach card.
- **Compatibility.**
  - No persisted format change.
  - MC-175/223/774 are untouched: the same keys go through `prepare_put`.
  - MC-350: in-memory slot only.
  - Desktop, Node and web get no link.
  - Tauri desktop adds 2 status invokes per restore start (D12).

## Acceptance scenarios

| Id | Scenario | Expected |
|---|---|---|
| A1/A2 | Settings pick or opened file, plain, Android | native assets, JS inlays, commit, JS-equal facts |
| A3-A6 | first-run, sealed, deflated, Node, or pipeline `none` | JS; only the rule-7 reads |
| A7 | fallback-class refusal, close `closed` | JS |
| A8 | fallback-class refusal, close `busy` or throws | `busy`, nothing replaced, the follower owns the job, no card |
| A9 | open/start `busy` | busy stop |
| A10/A11 | changed/sourceRead; corrupt | could-not-read; damaged + kept |
| A12 | failed, aborted, vanished, C1d mismatch | failed, no I0 |
| A13 | unexpected error at any native call or step, including a page-side callback throw during supervision | N1, N2, N4, N5 hold |
| A14 | either slot `copying` | every `.rtb` (page/opened/boot) and `.bin` start is refused busy |
| A15 | status read fails (not `unavailable`), or replies with anything other than an object with a string state | refused busy, boot included |
| A16 | `unavailable`, or `{state:'none'}` | proceeds |
| A17 | reload mid-copy | reattach card, then text; the rerun copies the rest |
| A17b | same-page handover | the restore ends with its existing text; no card or extra text while the follower runs or when it ends (MC-14529) |
| A18 | hidden past 70 s | completes on return |
| A19 | flag set | sweep stops |
| A20 | existing Tauri restore tests (neighbour list) | pass unchanged with the shared fakes answering `{state:'none'}`; one named per-file edit |

## Required tests

All are DESIGNED, NOT DEMONSTRATED.

**Pre-fix base (E6).** 1d237a8b2 plus the test file and the new fake `drive/tests/nativeRtbRestoreFake.ts`. A failed import is therefore never taken for an assertion failure (tests.md). Reproducers enter through pre-existing entry points, so they fail on assertions: `verifyAndConfirm`, `copyRtbEntries`, `runRtbRestore`, `runRtbBootRestore`, `loadLocalBackupWith`, and bootstrap. Tests that import a new export are DIAGNOSTIC pre-fix and guards after.

**Fixtures (MC-329).** `writeRtbFile` (the real `writeRtb`), `planOfBytes` and `MemoryByteStore`. Native calls go through `vi.mock('@tauri-apps/api/core')` into a fake mirroring 2503 PLAN 97-111. The fake provides:
- `ctl.fail(cmd, k, text)`;
- `ctl.reply(cmd, k, value)` for scripted raw replies (out-of-contract samples, `undefined`, primitives);
- `ctl.hold(cmd, k)`, which keeps a call pending until released;
- an empty slot that answers `status` with no token with exactly `{state:'none'}` (rs:579), and `status` with a token with a `noJob` rejection (rs:578-582), as Rust does;
- an import slot;
- a call log;
- header, name-CRC and body-CRC checks with the mode-1 compare.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | contentUri on a plain file reaches `verified.native` | reproducer | `native` undefined | writeRtbFile |
| T2 | sealed: no link; firstRun router: no link | guard (passes before and after) | passes | sealed fixture |
| T3 | `pickedRtbOfSource` keeps the link; the router forwards it | reproducer | link missing | synthetic File |
| T4 | `open_uri {uri, expectedSize}` is invoked; the pipeline gets no `add` | reproducer | open never invoked | 3 stored assets |
| T5 | Parity JS vs native: hash-present, mode-1 equal/different, fold pair, invalid key, inlay. Bytes and facts equal; skipped compared sorted | reproducer pre-fix, parity guard after | call log empty | writeRtbFile |
| T6 | Items: UTF-8 name (`한글`) and a producer-escaped name; `limit`; ascending; fold group; key | reproducer | as T4 | writeRtbFile |
| T7 | mode 1 above chunkMax is sent as 0 | reproducer | as T4 | chunkMax 4 |
| T8 | 4097 entries including 1 invalid key: pages 4096+1; `expect={4097, copyBytes}` accepted | reproducer | as T4 | writeRtbFile |
| T8b | the `pages` seam drops the last page: badPlan, close, JS completes, `copied` | reproducer | as T4 | as T8 |
| T9 | each page's keys are noted before its `plan`; one settle; then `start` | reproducer | as T4 | holdAssetDeletion |
| T10 | checks 2-5 each failing: no `open_uri`, JS writes. Check 3 runs once with the real default under a mocked `restoreAssetPipelineMode` (else DIAGNOSTIC, with the reason given) | guard (passes pre-fix) | passes | deflated via `ZipMethod` |
| T11 | X2/X4/X7 with close `closed`: JS runs only after the close. X4/X7 with close `busy` and with close rejecting `internal`: `busy`, nothing replaced, no `createPipeline`, no store write, flag true. **E5 assertion:** the follower's first status call is held (`ctl.hold`); when `copyRtbEntries` returns, `isBusy({ except: hold.busy })` is true (the follower's own entry), and only then is the hold released. No card or reattach text appears (MC-14529) | reproducer | as T4 | fake |
| T12 | open busy, start busy, start changed, runtime changed/sourceRead/corrupt/failed/aborted mapped per the table; start `noJob`/`badState` and plan `noJob`/`badState` end `failed` after a close, with no JS write (E3 amendment) | reproducer | `copied` | fake |
| T13 | **X10 (out of contract, E2):** scripted explicitly with `ctl.reply('status', k, {state:'none'})` on a token poll: failed, I0 not called, flag false, logged reason `vanished`. **X11 (in contract):** the fake's slot is emptied mid-copy, so a token poll gets `noJob` as from Rust: failed, I0 not called, the follower holds busy and the flag until its untokened poll reads `none`, with no card | reproducer | install proceeds | fake |
| T14 | X15: failed; at return the flag and the follower's own `backupLoad` (`isBusy({ except: hold.busy })`, first follower status held) are set; a later `closed` clears both; no reattach card and no `nativeImportReattachDone` at any point (MC-14529) | reproducer | as T13 | fake |
| T15 | C1d mismatch: failed | reproducer | as T13 | fake |
| T16 | `runRtbRestore`: `backupLoad` held at every poll and at close | reproducer | no poll | real copy, fake native |
| T17 | samples with a drop and an overshoot: progress never decreases, never exceeds `copyBytes` before inlays, and ends at the total | reproducer | as T4 | fake |
| T18 | flag outcome of every X1-X17 (parametrized) | DIAGNOSTIC pre-fix, guard after | n/a | fake |
| T19 | C0 rule 7. **Refused:** restore or import `copying`; restore reject `badReply`; transport text; import reject; reply `{}`; reply `null`; **reply `undefined` from each status command (2 rows)**; **non-object primitive replies: the string `'none'` from the restore status and `true` from the import status**. **Proceed:** `planned`; `{state:'none'}`; `{state:'done',counts:null}`; import `{state:'aborted'}`; `…status not found` (`unavailable`). Off Tauri: no invoke. A refusal means busy, the work-in-progress text, no write and no pipeline | reproducer (refused rows), guard (proceed rows) | `copied` | fake (`ctl.reply`) |
| T20 | `.bin` gate: `copying`, then a reject: `refused('busy')` before `openNativeImport`; `unavailable` proceeds | reproducer; guard (last row) | `.bin` open called | nativeImportRoute fixture |
| T21 | New file on the world kit of `rtbBootRestore.svelte.test.ts`, with `isTauri` a switchable getter. `runRtbBootRestore` with no `copy` option and no `assetJobs`: `copying` and a reject stop busy with no asset write; `{state:'none'}` commits; the invoke log holds only the two status commands. The coder confirms the boot path still reaches the copy under `isTauri:true` | reproducer (refused rows), guard (rest) | boot copy writes | real world, writeRtbFile |
| T22 | AtBoot and follower: `none`; `planned` closed; `copying` sets busy and flag before return, `card:'reattach'` with a null token, polls, closes, then the text; no close while copying; an AtBoot status error leaves no flag, busy or card; a follower status error keeps polling with busy held; `card:'none'` shows nothing at start, during or at end; 20 failed closes give up with the flag kept | DIAGNOSTIC pre-fix, guard after | n/a | fake |
| T23 | bootstrap awaits AtBoot after `nativeImportAtBoot`, before maintenance | reproducer | mock not called | existing edit |
| T24 | the sweep stops on the flag | reproducer with `vi.doMock`, else DIAGNOSTIC (the coder states which) | sweep runs | existing |
| T25 | `sleep` advances 10 min between polls; completes | guard | n/a | fake |
| T26 | X9 with `copying`: supervised to done | reproducer | as T4 | fake |
| T27 | Fault injection with N1, N2, N4 and N5 asserted each time: (i) the k-th invoke rejects `internal`, for every k; (ii) **`deps.onBytes` throws at poll k, for every poll k (E1/X17)**: handover, `failed`, flag true, the follower's own `backupLoad` held at return, no I0, and the follower later closes the terminal job; (iii) `sleep` rejects at poll k: as (ii) | reproducer (k=1 of (i)) | as T4 | 4 assets |
| T28 | `pages` throws on page 2 (X5): close, flag false, failed, no JS write | reproducer | as T4 | fake |
| T29 | X3 transport reject with the job installed: `opened` gives a close, failed, flag false; `none` gives failed, flag false; a status reject gives handover | reproducer | as T4 | fake |
| T30 | `deletionSettled` rejects: close, flag false, failed | reproducer | as T4 | fake |
| T31 | X12: 2 errors then success completes; 4 in a row hand over; `badReply` hands over at once | reproducer | as T4 | fake |
| T32 | X9 with `planned`: close, failed, no JS write | reproducer | as T4 | fake |

**Neighbour tests (S1b; compatibility guards that pass before and after).** These must pass unchanged in S3 and again in S4 once the shared fakes answer `{state:'none'}`. Each one mocks `src/ts/platform` with `isTauri` true in at least one case and runs a real `.bin` or opened-file restore that reaches the `.bin` gate or C0.

Through `tauriDesktopFake` → `tauriChunkFake`:
1. `drive/tests/backuplocalAssetBatch.test.ts`: isTauri :31/:652; invoke → desktop :214; restore :509
2. `drive/tests/backuplocalAssetBatchAndroid.test.ts`: :30/:581; :264
3. `drive/tests/backuplocalExportNative.test.ts`: :28/:467; `nativeExportFake` sends non-`native_export_` commands to the desktop fake (nativeExportFake.ts:603); restore :455
4. `drive/tests/backuplocalHeldAssetSkip.test.ts`: :26/:535; :136; restore :422
5. `drive/tests/backuplocalOpenedSource.test.ts`: :26/:503; :156-157
6. `drive/tests/backuplocalPackAssetSkip.test.ts`: Tauri case :303; :162; restore :338
7. `drive/tests/backuplocalReferencedAssets.test.ts`: :25/:388; :141; restore :351
8. `drive/tests/binRestoreCard.svelte.test.ts`: :28/:495; :209-210
9. `drive/tests/nativeExportVectors.test.ts`: :29/:437; through `nativeExportFake` as in 3; restore :423
10. `drive/tests/nativeImportPlan.test.ts`: :19/:342; :129; restore :411
11. `drive/tests/openedRestoreCard.svelte.test.ts`: :19/:407; :170-171
12. `drive/tests/restoreOpenedBackup.svelte.test.ts`: :20/:404; :169-170
13. `android/openedFilesRestoreWindow.svelte.test.ts`: :29/:452; :199-200
14. `android/openedFilesSettingsRestore.svelte.test.ts`: :27/:387; :182-183
15. `drive/tests/nativeImportRoute.svelte.test.ts`: already an owned S4 edit. `native_import_*` goes to `nativeImportFake`, whose untokened status answers `{state:'none'}` (nativeImportFake.ts:307-311); `native_rtb_restore_status` goes to the desktop fake.

Through `tauriFsFake.createDurableInvoke` directly:

16. `drive/tests/backuplocalAssetExtensions.test.ts`: Tauri cases from :662; invoke :200
17. `drive/tests/backuplocalOtherTabsGuard.svelte.test.ts`: Tauri case :561-565 expects a commit (:573); also :678, :721; invoke :141

Per-file edit required:

18. `drive/tests/backuplocalEncryptedRefusal.test.ts`. Its Tauri cases (:772-810) `doMock` the platform with `isTauri: true` but leave `@tauri-apps/api/core` unmocked. The real `invoke` (node_modules/@tauri-apps/api/core.js:327-328, `window.__TAURI_INTERNALS__.invoke`) rejects with a non-`unavailable` text. Rule 7 would then show `backupLoadWorkInProgress` instead of `encryptedBackupRefused` (:674, :802).
    - Edit, S4 grant: in those cases also `doMock('@tauri-apps/api/core')` so that both status commands answer `{state:'none'}` and every other command rejects as before.
    - Its assertions are unchanged.

Run unchanged as neighbours, but not affected:
- `drive/tests/backupLoadWhileBusy.svelte.test.ts` and `drive/tests/backuplocalBusyRefusal.svelte.test.ts`. Gate r2 said they switch `isTauri` per case. Grep shows `platformBox` written only as `isTauri = false` (:910, :897), so no case reaches rule 7. This part of the gate's list is REFUTED.

**Enumeration status: PARTIAL.**
- Method:
  - Grep of `src/**/*.test.ts` for direct restore entry calls (94 files) and for router/settings/opened-file wrapper calls (24 files).
  - Each candidate's platform mock was checked for an `isTauri` true value.
  - Each such file's `@tauri-apps/api/core` mock was traced to its unknown-command answer.
- Listed: the 18 affected files plus 2 unaffected.
- Not covered:
  - Svelte component tests that reach a restore only through a UI click without a direct call;
  - tests that assert exact invoke logs and would see the two extra status calls. The only exact `events` sequence found was nativeImportRoute :1013, which is owned. Other assertion shapes were not searched.
- The S3/S4 neighbour run is the complete check. A red file outside the list follows the coder rule above.

Also run rev 1's neighbour list minus the S5 tests, both `rtbBootRestore` test files and `pnpm check`. localeParity is not needed.

## Mutants to kill

| M | Mutation | Must fail |
|---|---|---|
| M1 / M24 | link forwarded for sealed / firstRun | T2 |
| M2 / M27 | deflated / `nativeOffered` check removed | T10 |
| M3 | mode 1 above chunkMax | T7 |
| M4 | `none` on a token poll treated as done | T13 X10 row (scripted out-of-contract sample). The outcome is equivalent, since C1d fails too, so it is killed by the logged reason |
| M5 | `copied` before close | T14, T16 |
| M6 | close `busy` treated as `closed` | T14 |
| M7 / M8 / M9 | notes after start / only mode-0 noted / settle skipped | T9 |
| M10a/b | rule 7 drops the restore / the import read | T19 |
| M10c | refuses on `planned` | T19 |
| M10d | fail-open on a status error | T19, T20, T21 |
| M10e | `assetJobs` default absent, called as `all.assetJobs?.()` | T21 |
| M10f | strict reader used for rule 7 | T19 (`counts:null`, `aborted`) |
| M10g | `unavailable` refuses | T19, T20 |
| M11 / M12 | start `changed` / open `busy` treated as fallback | T12 |
| M13 / M14 | corrupt `kept:false` / failed as nothing-replaced | T12 |
| M15 / M16 / M17 | raw-key group / `nameCrc` over the unescaped name or key / `limit` at data end | T6 |
| M18 | `expect.bytes` from `plannedBytes` (differs with an invalid key, rs:523 vs 532) | T8 |
| M19 | C1d removed | T15 |
| M20 | sweep without the flag | T24 |
| M21 | flag cleared before `closed` | T18, T14 |
| M22 / M23 | follower closes while copying / card with Cancel | T22 |
| M25 | fallback after a close not `closed` | T11 |
| M26 | invalid name keeps `assets/` | T5 |
| M28 | progress not clamped | T17 |
| M29 | `.bin` gate removed | T20 |
| M30 | AtBoot not awaited, or after maintenance | T23 |
| M31, M32 | removed with S5 (MC-14527) | |
| M33 | no close on a pre-start exception | T28, T30 |
| M34 | `expect` accumulated from emitted pages | T8b |
| M35 | poll `noJob` clears the flag with no handover | T13 X11 row |
| M36 | handover takes busy after the driver returns (or after the follower's first status await) | T11, T14 (E5 assertion with the held status call) |
| M37 | unbounded retry | T31 |
| M38 / M39 | AtBoot error sets the flag or busy / follower ends on an error | T22 |
| M40 / M41 | X9 `planned` / pre-start unexpected throw falls back | T32 / T28, T29 |
| M42 | `undefined` reply read as not copying (S1c) | T19 (`undefined` rows) |
| M43 | a string reply read as the state (`'none'` proceeds) | T19 (primitive rows) |
| M44 | a supervision callback throw escapes without handover (the `runNativeCopy` shape) | T27 (ii), (iii) |
| M45 | handover follows with `card:'reattach'` (MC-14529) | T14, T11 |
| M46 | start or plan `noJob`/`badState` treated as fallback (E3 amendment) | T12 |

The shared-fake edit is a fixture, not a rule, so it has no mutant. Its check is the neighbour run, which fails if the fake answers `{}`, `null` or `undefined`.

## Device and PC rows

Rows run on a Note 9 (lease, adbg guard, synthetic data, `.measure` release build). The Fold 7 is never touched.

**Fixture (C6).** A pilot first measures the copy rate on an app-exported plain `.rtb` of many small stored images, where per-file cost dominates. The fixture is then sized so the copy lasts at least 5 min within free storage (file plus copy, plus 20%). At ~42 MiB/s, 1 GB may finish in under 2 min, so expect several GB or many more files. If storage cannot give 5 min, D7/D9 state the measured window.

| Row | Claim | Observation | Blocking |
|---|---|---|---|
| D1-D5 | F2 O2-1..5 as rev 1 | logcat, dumpsys, llvm-nm | D1-D4 yes; D5 optional |
| D6a / D6b | native route taken, Settings picker / opened file: a driver line with counts and codes only; no `put_assets_batch_b64` during assets | CDP console, invoke log | yes, each |
| D7 / D8 | hidden ≥3 min (or the pilot window), screen on / off: percent and file count rise; commit on return | notification, `run-as` count, screenshot | yes |
| D9 | `Page.reload` mid-copy: reattach card, no Cancel or Stop, then the text; the rerun copies the rest | screenshots | yes |
| D11 | hidden within ~1 s of confirm | notification | diagnostic |
| D12 | Windows Tauri desktop, synthetic sandbox profile, CDP only: `.rtb` and `.bin` restores start and finish; both rule-7 reads answer; no work-in-progress text | CDP console, screenshot | yes |
| D13 | open-to-start time at the fixture size, extrapolated to 450k items | console timestamps | record; over ~10 s goes to #2507 |

- D10 was removed (MC-14527).
- Log status error codes during D7/D8 (advisor investigation 1).
- No device row covers a same-page handover. It needs a native fault mid-copy, so T11/T14/T27 cover it.

## Risks and trade-offs

- **R1 (replaced).** The sticky flag is withdrawn, and abnormal exits hand over. Residual: a follower that gives up keeps the flag, so the sweep stays stopped until restart (import parity). MC-14527 needs #2546 to allow sends again in that case.
- **R2.** A page hidden before `start` copies only on return (D11, D13).
- **R3.** Note-set growth matches JS; pages are 4096.
- **R4.** The fake is a model. Proof against Rust comes from the F1 tests and the device rows.
- **R6.** A rule-7 defect refuses all restores on Tauri, boot included (MC-14528 accepts real IPC faults). This is bounded by the lenient read, T19/T21 and D12.
- **R7.** A silent permanent fallback passes unit tests, so D6a/D6b are blocking.
- **R8.** Carried: a stalled provider read keeps `copying`, and rule 7 refuses until restart (MC-14405, #2522). No Stop (MC-14445, #2528).
- **R9 (gate r2 N1).** While a handover follower holds `backupLoad`, `restoreInProgress()` is true. Every action gated on it refuses for as long as the native copy runs, possibly hours: imports, theme-pack install, schedules, MCP sign-in, utility library import, opened files. No card explains this (MC-14529). The busy states are the same as during the restore itself and the `.bin` import follower. See Open items.
- **R10 (S1).** The shared-fake edit changes what dozens of storage tests see, but only for two commands that no existing test sends (grep: `native_import_status`/`native_rtb_restore_status` appear only in nativeImport.ts, nativeImport.test.ts and nativeImportFake.ts). Nothing else changes.

## Gate 2 attack list (advisor)

1. T27 fault injection, including page-side callback throws: N1, N2, N4, N5.
2. Builder or pager throw after open (T28).
3. Rule 7 cannot be skipped; `{state:'none'}` does not refuse; `undefined` and primitives refuse (T19, T21, M10e, M42, M43).
4. `expect` independence; C1d reads the plan (T8, T8b, T15).
5. No link on sealed, first-run or boot plans; only the rule-7 reads (T2, T21).
6. The follower never closes a copying job; give-up; handover shows nothing (T22, T14, M45).
7. `backupLoad` held without a gap, including at handover (T11, T14, T16, M36).
8. Removed (#2546).
9. The neighbour list passes unchanged except for the one named edit. Rule 7's reading is never relaxed to make a neighbour pass.

Plus N8: `key` and `nameCrc` come from the same entry.

## Finding dispositions

### Gate 1 r2

| Finding | Disposition |
|---|---|
| S1 | ADDRESSED. (a) S3 owns `tauriChunkFake.ts` and `tauriFsFake.ts`; both answer both status commands with exactly `{state:'none'}` (rs:579; native_import.rs:539), with the reason stated. The second fake is added because `createDurableInvoke` also answers `undefined` and two affected files use it directly. (b) The neighbour list is enumerated (PARTIAL, method stated): 17 files pass unchanged, and one per-file edit (`backuplocalEncryptedRefusal.test.ts`, S4 grant) is named with its cause. The gate's claim about `backupLoadWhileBusy`/`backuplocalBusyRefusal` is REFUTED by grep: they never set `isTauri` true. A coder rule forbids relaxing rule 7 to pass a neighbour. (c) T19 rows for `undefined` from each command and for primitive replies (`'none'`, `true`), all refused; M42 (`undefined` as not copying) and M43 killed by T19. |
| E1 | ADDRESSED: X17 (page-side throw after start may have been accepted: handover, `failed`) with its `try`/`catch` shape; T27 (ii) `onBytes` throw at poll k and (iii) `sleep` reject; M44. |
| E2 | ADDRESSED: X10 labelled OUT OF CONTRACT; the fake answers `noJob` for a token on an empty slot as Rust does; T13 scripts X10 explicitly with `ctl.reply`; X11 is the in-contract vanished case; M4 and M35 kill rows named. |
| E3 | ADDRESSED: "Amendment of the 2503 F3 cause table" states the changed row (start/plan `badState`/`noJob`: `failed`, not JS fallback), the unchanged parts and the reason (rs:1138-1153, 1171-1179; advisor insight 4; N2 kept); T12 rows; M46. |
| E4 | ADDRESSED (not named in the brief; answered so none is dropped): "Pipeline placement": the native branch builds the state with `pipeline: null` and creates it only for `fallback` or `ended done`. |
| E5 | ADDRESSED (as E4): T11/T14 assert `isBusy({ except: hold.busy })` while the follower's first status call is held (`ctl.hold`); M36 kill tied to it. `isBusy` takes `except` (busyActions.ts:161-163). |
| E6 | ADDRESSED (as E4): pre-fix base is "plus the test file and the fake". |
| N1 (to OQ-A) | OQ-A is now settled by MC-14529. The effect on `restoreInProgress()`-gated actions is carried as R9 and under Open items. |
| N2 | ADOPTED: handover sets the flag before `beginBusy`, with the reason stated. |
| Simpler path (advisory, MC-777) | Not taken, for the same reason as rev 2: a shared helper edits `nativeImport.ts`, outside this ticket's files. The gate calls the decline defensible and suggests #2523. X17 now states the one-owner "every exit hands over" rule that the helper would have centralised. |
| OQ-A | CLOSED by MC-14529 (Kind: product ruling): option (a), nothing new. Handover uses `card:'none'` only; the "implements and tests both" wording is removed. |

### Gate 1 r1 (carried from rev 2; gate r2 marks all RESOLVED or MOOT)

| Finding | Disposition |
|---|---|
| F1 | ADDRESSED: custody table with a flag outcome per exit (now X1-X17); `none` proves the slot empty and `noJob` does not; close `noJob` = `closed`; a pre-start unexpected throw ends `failed`; T18, T27-T32; M33, M35, M41 |
| F2 | ADDRESSED: required deps with defaults (N9); lenient read; T19 and T20 rows for errors, `unavailable` and Rust shapes; T21 through the real copy; M10d-g (now with M42/M43) |
| F3 | ADDRESSED: T11 close `busy`/`internal` rows after a plan refusal and after badPlan; close semantics stated |
| F4 | ADDRESSED by scope removal (MC-14527, Kind: scope cut, #2546) |
| F5 | ADDRESSED: M4 noted as equivalent and killed by the reason (now in the scripted X10 row); M18 invalid key; M28 out-of-contract samples; M16 escaped name |
| F6 | ADDRESSED: header, rule 7 and open items updated |
| F7 | ADDRESSED: follower and AtBoot error branches; X13 |
| F8 | ADDRESSED: `nativePagesOf` plus `nativeExpectOf` |
| F9 | ADDRESSED: skipped compared sorted (N7) |
| C1, C2, C4, C6, C7 | ADDRESSED as above |
| C3, C5 | Settled by MC-14527; the constraint is carried in R1 |
| Optional retry | INCLUDED (X12, T31, M37) |

No REBUTTED findings in this revision.

## Premises

**REOPENED (this session):**
- tauriChunkFake.ts:868-908 (`invoke`, `default: return undefined`)
- tauriDesktopFake.ts:225-255 (unknown commands forward to `chunk.invoke`)
- tauriFsFake.ts:101-119 (`createDurableInvoke` answers `undefined`)
- nativeExportFake.ts:565-613; nativeImportFake.ts:307-349
- @tauri-apps/api core.js:327-328 (the resolved `node_modules` copy)
- native_rtb_restore.rs:555-584, 1136-1185; native_import.rs:532-543
- rtbRestoreCopy.ts:300-319, 586-630
- busyActions.ts exports (`isBusy` with `except`, :161)
- backuplocal.ts:2765-2980 export list, 3060-3104, 3215-3239
- nativeImport.ts:225-250
- 2503 PLAN.md lines 106-126
- neighbour-test platform and invoke mocks, as cited per file under Required tests

**INHERITED FROM rev 2** (reopened in rev 2's session, not reread):
- rtbRestoreCopy.ts:81-115
- nativeImport.ts:355-391, 824-976
- native_rtb_restore.rs:461-537, 914-984, 1186-1234, 1302-1361
- export_append.rs:22-49; lib.rs:1086-1093
- rtbBootRestore.ts:148-156, 198-200; rtbBootRestore.svelte.test.ts:1-80
- maintenance.ts:85-99; assetName.ts:50-58

**INHERITED FROM GATE r2** (its reads, not reopened here):
- the rtbRestoreEntry.ts:84 unguarded `progress.bytes`
- `runNativeCopy` at nativeImport.ts:840-856
- restoreInProgress.ts:60-73 and the N1 caller list
- the Tauri 2.12.7 Android postMessage-only IPC

**INHERITED FROM SIZING / rev 1** (not reread):
- the status JSON; the cause table (as amended above); rules 1-8
- link carry; the sealed flag; the ascending copy list
- the note contract (globalApi.svelte.ts:194-214)
- boot order (bootstrap.ts:648-661)
- busy texts; fold; fixtures; card definitions
- size premise (Gate 1 CONFIRMED)

## Open items

- **R9 note for the Orchestrator (not a new product question).** MC-14529 settles what a handover shows. Gate r2 N1 asked that the question also state the effect on `restoreInProgress()`-gated actions (imports, theme-pack install, schedules, MCP sign-in, library import and limits, opened files) for the length of the copy.
  - If the MC-14529 question did not state that, the Orchestrator decides whether a confirmation is needed.
  - The designer recommends none: the effect is the same busy state the restore itself and the `.bin` import follower already hold.
  - This plan does not change it either way.
- **For #2546.** The flag stays set after a follower gives up (sweep). MC-14527 needs a give-up signal there.
- **OQ5 (records).** MC-14522 supersedes MC-14400's "Stop control".
- **Coder-verified.** T10's real-default row and T21's `isTauri` getter must fit the module graph; otherwise the row becomes DIAGNOSTIC with a reason. `createDurableInvoke`'s widened return type must pass `pnpm check` in its users.
- **Neighbour enumeration is PARTIAL** (method and gaps under Required tests). The S3/S4 run is the complete check, and any red file outside the list goes back to the Orchestrator for a grant.
- **Artifacts.** This file only, `C:\Users\yor42\AppData\Local\Temp\nr3-design\PLAN-r3.md`. No repository writes, no index operations, no processes started.
