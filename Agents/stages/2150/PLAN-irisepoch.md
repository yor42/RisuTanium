STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2796 reads epoch (irisepoch): plan

Base: worktree `claude/irisepoch` at origin/main db212c173 (clean). Follow-up of #2755 (PR #2818). MC-15714 is a `Kind: scope cut` and is background only; this plan builds the part it deferred.

## Summary
- Tier 2. Changed critical contracts: conversation read grants (security enforcement), a new persisted key (save format, forward compatibility), the persisted read/write path of `utilityAssistants`. Gate 1 and Gate 2 go to opus-reviewer.
- Each assistant record gains an optional string key `readsEpoch`. Absent reads as `''`. Every write of the app-data switch (off and on) stores a fresh random token. A built-in Iris seed also stores one.
- A conversation grant records the epoch it was made under and counts only under that epoch. A run captures the epoch at start, and `allowed()` fails once the epoch differs. The #2755 fast-forward hook keeps a grant only when the landed record is readable, reading and carries the grant's epoch.
- This closes misses A, B and C and the live-run case: an off-then-on always changes the record, so the pass that lands it shows the change.
- Random token, not a counter: two pages that turn the switch off at the same time would reach equal counters.
- On the record, not a separate store2 field: no new field, dirty mark, fast-forward step, `.rtb` list or `.bin` leave-out entry. Every existing writer spreads the record, which keeps the key.
- No `en.ts` keys. Three open questions (PQ-1 to PQ-3). PQ-3 asks for the persisted-format approval the approval matrix requires.

## Requirements and scope
- In scope (issue #2796 and its 2026-12-24 comment):
  - (A) Off then on inside one sync pass.
  - (B) Off then on plus another list edit in the same pass.
  - (C) The off reaches this page but parks, defers or waits for a conflict answer, and the on arrives before a pass lands.
  - The live run that started before such a pass lands.
- Out of scope: the window while a peer's off is parked (PQ-2). Mixed-build pages where an older build does both the off and the on (it has no epoch; see Risks). The `.bin` format (`utilityAssistants` stays left out).
- Constraints:
  - MC-175, MC-223 and MC-774: fork-only data stays in store2 and `.rtb`.
  - MC-350: old data without the key reads as the initial epoch, with no rewrite.
  - MC-14640: plugin providers are untouched.
  - Hosted Node is private-only, with an honest-agent guard and no extra hardening.

## Approach and stages
One coder. Stages S1 to S4, then tests. Each stage is a staged commit.

**S1 Format and producer** (`assistantRead.ts`, `assistantModel.ts`)
- `AssistantView.readsEpoch: string | null`:
  - `''` when the key is absent.
  - The stored string when it is a string.
  - `null` when it is any other value. The record stays readable, as with `persona`.
  - Unreadable views carry `null`.
- One node-safe producer mints the token: `uuid` v4, already used by `assistantStore` for ids. It lives in `assistantRead.ts` or a sibling leaf. It imports no page store, because `builtinIrisImport.ts` and `prepare.ts` load in node. Working names: `mintReadsEpoch()`, and `withReadsSwitch(raw, on)`, which returns `{...raw, readsAppData: on, readsEpoch: mintReadsEpoch()}`.
- `assistantModel.ts`: the format-v1 header documents `readsEpoch`, and `UtilityAssistantRecord` gains `readsEpoch?: string`. `v` stays 1. An older build reads the record as readable, ignores the key, and its spreads keep it.

**S2 Writers** (`assistantStore.ts`, `builtinIrisImport.ts`)
- `setAssistantReadsAppData(id, on)` writes through `withReadsSwitch` for both `on` values. The existing local clear on `!on` stays first.
  - A refused write (`container`, `absent`, `unreadable`, `deleting`) writes nothing and changes no epoch. It still clears this page's grants, as today.
  - This is consistent because the stored state still says what peers act on. Peers drop grants for absent, unreadable and non-array state through the hook. A `deleting` record ends as absent when `removeAssistantRecord` lands.
- `builtinReadsOffAfterImport`: the flip uses `withReadsSwitch(raw, false)`. When nothing flips, the same reference still comes back.
- `seedBuiltinIris` stores a fresh `readsEpoch` whatever `readsAppData` is. The built-in cannot be deleted through the UI (`assistantLifecycle.ts:deleteAssistant`), so this is defense in depth. A re-seed after an absence must not match grants made under a legacy `''` record.
- The Iris toggle off goes through `irisToggled` and then `setAssistantReadsAppData(BUILTIN_IRIS_ID, false)`. It needs no change of its own, and nothing turns Iris off separately: `readsAppDataFor` never reads `irisEnabled`.
- Unchanged:
  - `createAssistant`, `createAssistantRecord`, `duplicateAssistant`: new uuid ids hold no grants. A duplicate copies named keys only, so it gets no epoch.
  - `removeAssistantRecord`: an absent record drops every grant through the hook and the local clear.
  - Every other editor already spreads the record (`renameAssistant`, `setAssistantPreset`, `setAssistantPersona`, `planIcon`, `planStateImage`, `setAssistantMemory`), so the key survives.
- Survey: `src` has no other writer of `readsAppData`. Grep with `**/*.test.ts` excluded found writes only at `assistantStore.ts:354,521` and `builtinIrisImport.ts:21`. The other callers go through the setter: `ManagerAssistantDetail.svelte:111` and `builtinIrisReconcile.ts:115`. COMPLETE for the pattern `readsAppData(:| =)`.

**S3 Grants and run** (`appDataSessionGrants.ts`, `appDataRun.ts`, `utilityConversation.svelte.ts`)
- Leaf (still imports nothing). Each entry holds `readsEpoch: string`.
  - `recordConversationGrant(conversationId, assistantId, chaId, readsEpoch)`: merges only into an entry with the same assistant and epoch. Any other entry is replaced.
  - `conversationGrantsOf(conversationId, assistantId, readsEpoch)`: empty unless both match.
  - `retainConversationGrants(keep: (assistantId, readsEpoch) => boolean)`.
  - The two clear functions are unchanged.
- `appDataRun.ts`: `grantKey` gains `readsEpoch`. `scopeOf` and `grantForConversation` pass it. The latch is unchanged: a revocation still clears every grant of the assistant, in every epoch, which errs toward re-asking.
- `utilityConversation.svelte.ts`, at the synchronous step that builds `appDataInput`:
  - Capture `epochAtStart = findAssistant(assistantId)?.readsEpoch`.
  - The run is an app-data run only when `readsAppDataFor(assistantId)` holds and `epochAtStart` is a string (PQ-1 option A).
  - `allowed` and `stillWanted` become `readsAppDataFor(id) && findAssistant(id)?.readsEpoch === epochAtStart`.
  - `grantKey` carries `readsEpoch: epochAtStart`.
  - `registerAppDataRun` has one production caller (grep: `utilityConversation.svelte.ts:2188`). `tests/clientFixtures.ts:startRun` passes `grantKey` and needs the new member.

**S4 Fast-forward hook** (`prepare.ts`, `takeField` for `utilityAssistants`)
- Build a map from id to epoch for views that are readable, reading and carry a string epoch. Then call `retainConversationGrants((id, epoch) => map.get(id) === epoch)`.
- The catch still clears every grant. The hook still runs only through `after` on a landed pass.

**Changed contract and failure scenarios.**
- F-A, F-B and F-C (fixed): B turns X off then on. A lands a pass showing X reading. A's grant was made under the old epoch, the landed record carries the new one, so the hook drops the grant.
- F-RUN (fixed): A's run started under epoch e0. The pass lands e1, so the next `allowed()` returns false, the latch fires and X's grants clear.
- F-LOCAL (fixed as a side effect): a local off then on with no tool call between them. Today the run's `allowed()` sees "on" and keeps its run-only grants. With the epoch it sees e0 ≠ e1.
- F-MINE (accepted, unchanged from #2755 C2): a conflict answered `mine` keeps A's own list and A's epoch. The grants follow the state A kept and will save.

## Expected files
- Source:
  - `src/ts/process/utility/assistants/{assistantRead.ts,assistantModel.ts,assistantStore.ts,builtinIrisImport.ts}`
  - `src/ts/process/mcp/appdata/{appDataSessionGrants.ts,appDataRun.ts}`
  - `src/ts/process/utility/utilityConversation.svelte.ts`
  - `src/ts/storage/store2/fastForward/prepare.ts`
- Tests:
  - New or extended: `src/ts/process/mcp/appdata/tests/{appDataSessionGrants.test.ts,clientFixtures.ts}`, `src/ts/storage/tests/store2/ffAssistantGrants.test.ts`, `src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts`, `src/ts/process/utility/assistants/tests/{assistantStore.svelte.test.ts,builtinIris.svelte.test.ts}`, `src/ts/storage/tests/store2/importTree.test.ts`, `src/ts/drive/tests/binImportAssistants.svelte.test.ts`, plus a new `.rtb` row beside `src/ts/drive/tests/rtb/rtbBuiltinIrisRestore.test.ts` that uses its fixtures.
  - Exact-shape assertions that must accept the new key (enumeration PARTIAL; the grep covered `readsAppData: false`, `seedBuiltinIris` and `irisToggled(false)` in tests): `rtbBuiltinIrisRestore.test.ts:120`, `accessibilitySettingsData.irisEnabled.test.ts:73`, `importTree.test.ts:1138,1156`, `binImportAssistants.svelte.test.ts:423`, `folderGrants.test.ts:413` (an `AssistantView` literal), and every 2- or 3-argument grant call in tests.
  - The coder runs the rerun list below and fixes any other exact-shape row.
- Session: `Agents/mc/irisepoch.md`.
- Not touched: `src/lang/**`, `backuplocal.ts`, `settingsFields.ts`, `binLeaveOut.ts`, `database.svelte.ts`. The type comes from `assistantModel.ts`.

## Invariants and compatibility
- I1: a grant counts only while the assistant's current epoch equals the grant's epoch, and the assistant is readable and reading.
- I2: every write of the switch through the setter or the import flip, and every built-in seed, stores a fresh random token. No other writer changes `readsEpoch`, and every editor keeps it.
- I3: the hook and the leaf only delete. Nothing widens a grant (#2755 I2 holds).
- I4, old data: an absent key reads `''`. Grants made under `''` keep working until the next switch write. There is no migration and no rewrite at boot (MC-350).
- I5, unreadable value: a non-string value reads `null`, which matches no grant and starts no app-data run (PQ-1). It is replaced only by an explicit switch write.
- I6, `.bin`: the export still deletes `utilityAssistants` (`backuplocal.ts:433`), and the existing warning names the assistants (`assistantsLeftOut`, MC-774). A `.bin` import keeps the page's own list by value (`storeImport.ts:pageAssistants`, `importTree.ts:applyImportOverlay`). Epochs are kept, except that the built-in Iris flip mints a fresh one. Nothing is lost or invented.
- I7, `.rtb`: a full `.rtb` carries the store2 tree, so the key travels inside the record. A settings-only `.rtb` excludes `utilityAssistants` as today (`settingsFields.ts:207-238`).
- I8, restore and import:
  - The importing or restoring page reloads, which empties the grant memory (`restoreReload.ts`, `storeImport.ts` reload).
  - Peers park as `tree-replaced` and never fast-forward a replaced tree (`saveLoop.ts:1028-1033`).
  - So an older epoch brought back by a backup cannot re-match a live grant through the hook, whichever token kind is used.
- I9: the token is a uuid. It never matches `CHAR_META_ASSET_PATH`, so asset GC (`collectCharMetaAssetRefs`, which scans every string) is unaffected.
- I10: no new store2 field and no new dirty dependency. The key is written inside the existing whole-list `assign`.
- I11: plugin providers (MC-14640) and theme packs (MC-3638) are not involved. No `en.ts` keys.

## Acceptance scenarios
- AC-A: B's off then on lands on A in one pass, so A's grant for X is gone. Y's grant stays.
- AC-B: the same with a rename of Y in the same commit.
- AC-C: B's off parks on A (an oracle trip), then B's on lands, so A's grant is gone.
- AC-RUN: a run on A started before AC-A lands. Its next app-data call after landing is refused, X's conversation grants are empty, and the next reply asks again.
- AC-RUN0: the same landing happens after the run started but before its first call, so it is refused (the epoch is captured at start).
- AC-LOCAL: a local off then on mid-run with no call between them refuses the next call.
- AC-ASK: a question pending when the pass lands records no conversation grant when answered "for this conversation".
- AC-COMPAT: a legacy record with no key keeps grants across a rename or unrelated pass. Unknown keys and `readsEpoch` survive every editor. The full `.rtb` keeps the key. `.bin` import keeps page epochs and mints a fresh one only for the Iris flip.

## Required tests
Base for every reproducer: db212c173. Every reproducer is DESIGNED, NOT DEMONSTRATED.
- Reproducers pass the epoch as an extra trailing argument, so on the base they load and run: the extra argument is ignored and vitest does not typecheck. The failure is then the intended defect, not an import failure.
- The shared-memory trap: the peer page and page B share one grants module in-process. The real setter's local clear would clear B's grant and fake a pass.
  - So produce the peer's list with the real setter against a scratch `DBState.db` before B's grant is recorded.
  - Alternatively, record B's grant again after the peer's edit, under the epoch B saw.
  - Then commit the produced list as the peer's (MC-329).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| R1 | AC-A | regression reproducer | base: the real setter's off then on leaves the record identical, so no step runs. The grant stays: `expected Set{'cha-1'}` to have size 0. Replaces D1, which becomes this row. | `ffAssistantGrants` `mergeWorld` + `peerCommits`; peer list from `setAssistantReadsAppData('X',false)` then `(…,true)` on a scratch DB; B's grant recorded under `''` |
| R2 | AC-B | regression reproducer | base: the hook runs and X reads as reading, so the grant is kept | R1 plus Y renamed in the same commit |
| R3 | AC-C | regression reproducer | base: pass 2 shows X reading as base, so the grant is kept | `createFastForward().run` as C3: pass 1 has X off and a character edit, and `freshEntry` gives `'unknown'`, so it parks at the oracle. Pass 2 has X on with a normal `freshEntry`, so it applies, and `runAfter` runs because there is no apply override |
| R4 | AC-RUN | regression reproducer | base: the second `readBob` returns BOB-DESC instead of `UNAVAILABLE`, and the grant stays | `hybridAppDataRun` E9 harness. Before the run, snapshot the list, call the real setter off then on, keep the produced list, and restore the snapshot. Mid-run, assign the produced list whole, as `fieldStep` does |
| R5 | AC-RUN0 | regression reproducer | base: the first read in reply 2 uses the conversation grant and returns BOB-DESC | reply 1 grants Bob. Reply 2 assigns the produced list before its first call |
| R6 | AC-LOCAL | regression reproducer | base: the call after off then on reads Alice (`ALICE-DESC`) | T-REV1 variant with no call between the off and the on |
| R7 | AC-ASK | regression reproducer | base: the answer records the grant, because `stillAllowed` is true | E9-T9 shape; the produced list is assigned while the question is pending |
| R8 | leaf | regression reproducer | base: `conversationGrantsOf('c1','a1','e2')` ignores the third argument and returns `bob` | `appDataSessionGrants.test.ts`: record under `e1`, read under `e2`, which must be empty; record under `e2` replaces the entry (no merge); `retain` receives the epoch |
| R9 | setter | regression reproducer | base: `readsEpoch` is undefined after the off | `assistantStore.svelte.test.ts`: off then on each store a distinct string, and `futureKey` is kept. Two scratch copies of the same list turned off separately get different tokens (kills a counter) |
| R10 | Iris off | regression reproducer | base: the epoch is unchanged after `irisToggled(false)` | `builtinIris.svelte.test.ts` |
| R11 | import flip | regression reproducer | base: the flipped record has no `readsEpoch` | `importTree.test.ts` near 1108: the flipped built-in has a string epoch different from before. The no-flip row still returns the same reference |
| R12 | seed | regression reproducer | base: the seeded record has no `readsEpoch` | `assistantStore` or `builtinIris` test: both `seedBuiltinIris` options |
| R13 | mint on ON | regression reproducer | base: the grant is kept | ff: the peer list has X with `readsAppData:false` and an epoch kept by spread (older-build shape: `{...raw, readsAppData:false}`), then the real setter turns it on, all in one pass. Expect the grant gone |
| R14 | unreadable epoch | regression reproducer | base: `readsEpoch: 5` is an unknown key, so the grant is kept | ff: the landed X has `readsEpoch: 5`, and the grant recorded under `''` is dropped |
| G1 | AC-COMPAT legacy | compatibility guard (passes before and after) | n/a | C1 updated: grant under `''`, rename-only pass and unrelated setting, grant kept |
| G2 | editors keep the key | compatibility guard (before and after) | n/a | a record with a uuid `readsEpoch`: rename, preset, persona, icon, state image and memory edits keep it byte-equal |
| G3 | view | new-behaviour unit | n/a (new field) | `readAssistants`: absent gives `''`, a string gives itself, `5`/`{}` give `null`, and `readable` stays true |
| G4 | `.rtb` | compatibility guard (before and after) | n/a | `rtbFixtures` round trip (`writeRtb`, `planRestore`, `commitRestore`) of a DB whose record carries `readsEpoch` and `futureKey`: deep-equal after |
| G5 | `.bin` | compatibility guard (before and after) for non-Iris rows; R11 covers Iris | n/a | `binImportAssistants` T8: page records with `readsEpoch` kept by value. E2-T22: Iris flipped with a fresh string |
| G6 | duplicate | compatibility guard (before and after) | n/a | the copy has no `readsEpoch` |
| G7 | refused off | compatibility guard (before and after) | n/a | the off is refused as absent, unreadable or container: no write, and the local grant is cleared |
| G8 | existing | compatibility guards | n/a | C2 (`mine`) and C3 (oracle undo keeps the grant), E9-T1, E9-T3, T-REV1 and T11, updated to pass the epoch |

Rerun list: `src/ts/storage/tests/store2/ff*`, `importTree.test.ts`, `src/ts/process/mcp/appdata/tests`, `src/ts/process/utility/tests/{hybridAppDataRun,hybridSend,sideChatTarget}*`, `src/ts/process/utility/assistants/tests`, `src/ts/manager/assistantManage*`, `src/lib/Manager/*Assistant*`, `src/lib/SideChat/tests`, `src/ts/drive/tests/binImportAssistants*`, `src/ts/drive/tests/rtb/*`, `accessibilitySettingsData.irisEnabled.test.ts`, `bootstrap.builtinIris.test.ts`, `folderGrants.test.ts`, then `pnpm check`.

## Mutants to kill
Scratch copies only (gates.md, MC-2750). Each breaks one new rule.

| Mutant | Rule broken | Killed by |
|---|---|---|
| M1 | the setter's off does not mint | R1, R9 |
| M2 | the setter's on does not mint | R13, R9 |
| M3 | the hook ignores the epoch | R1, R2, R3 |
| M4 | `conversationGrantsOf` ignores the epoch | R8 |
| M5 | `recordConversationGrant` merges across epochs | R8 |
| M6 | `allowed` ignores the epoch | R4, R6 |
| M7 | the epoch is captured at the first `allowed()` call, not at start | R5 |
| M8 | the import flip does not mint | R11 |
| M9 | the seed does not mint | R12 |
| M10 | the mint is a counter (previous + 1) | R9 (two copies) |
| M11 | a non-string epoch reads as `''` | R14 |
| M12 | an absent epoch reads as `null` | G1 |
| M13 | `stillWanted` ignores the epoch | R7 |
| M14 | `scopeOf` reads grants under the live epoch instead of `grantKey.readsEpoch` | R4 |

- M13 may be equivalent, because `grantForConversation` re-checks `stillAllowed`. If it survives, the coder records it as equivalent, with that reason.
- M14 may be equivalent once the latch fires. The coder records the outcome.

## Risks and trade-offs
- Mixed builds on hosted Node: a stale tab running a pre-epoch bundle that does both the off and the on leaves the epoch unchanged. That is the old miss. Minting on "on" as well narrows it: a new-build on after an old-build off still mints (R13).
- Over-clearing:
  - Any switch write mints, so peers drop grants even after an on-only write, where no grants should exist anyway.
  - The latch clears every epoch's grants for the assistant.
  - Both err toward re-asking.
- A sync change per switch write: one record changes, the same as today's flag write.
- Mint failure: uuid v4 needs `crypto.getRandomValues`, which is available in insecure contexts too. Ids already depend on it, so there is no new dependency. If it throws, the setter's local clear has already run, but the off is not stored. The coder orders the mint before `assign` and adds no fallback (premise P8).
- The parked window (PQ-2) stays open: while A cannot land B's off, A's grants still count.
- Rejected alternative: a separate store2 field (an id-to-epoch map). It needs a database type, a config fast-forward step kept in sync with the list (two fields can land in different passes), a `.bin` delete and leave-out entry, an `.rtb` settings decision and dirty tracking, for no gain.
- Rejected alternative: a counter. Concurrent offs on two pages give equal values, which is exactly the AC-B or conflict-`theirs` re-match.

## Premises
- P1 REOPENED: the grant leaf API and its only callers: `appDataRun.ts`, `assistantStore.ts:344,415`, `conversationStore.ts`, `prepare.ts:1015-1017`.
- P2 REOPENED: the hook site (`prepare.ts:1002-1023`). INHERITED from #2755 Gate 2 and the #2818 independent review (MX2 executed): `after` runs only on a landed pass (`index.ts:339-428`, `apply.ts:43-51`).
- P3 REOPENED: the setter clears before writing, and its refusal reasons. `replaceAt` callers spread. `duplicateAssistant` copies named keys. `seedBuiltinIris` and `buildRecord` write named fields (`assistantStore.ts`).
- P4 REOPENED: `readsAppDataFor` reads the local list (`utilityConversation.svelte.ts:1801`). `allowed`, `stillWanted` and `grantKey` are at 2165-2172.
- P5 REOPENED: `.bin` export deletes the list (`backuplocal.ts:433`). Import keeps the page's list (`storeImport.ts:847,966`; `importTree.ts:378-388`).
- P6 REOPENED: import and restore reload (`storeImport.ts:1252-1276`, `restoreReload.ts`), and peers park as `tree-replaced` (`saveLoop.ts:1028-1033`).
- P6 NOT VERIFIED: whether a tree-replaced peer can still send with its pre-park grants. Those grants are under that peer's own list, so this is unchanged behaviour.
- P7 REOPENED: `fieldStep` replaces the field whole (`prepare.ts:176-197`).
- P8 REOPENED: resolved `uuid` 11.1.1 `v4` falls back to `getRandomValues` when `randomUUID` is absent (`node_modules/uuid/dist/esm-browser/{v4,native,rng}.js`).
- P9 REOPENED: the built-in Iris is never deleted (`assistantLifecycle.ts:deleteAssistant`). The Iris toggle off calls the setter (`builtinIrisReconcile.ts:113-116`).
- P10 REOPENED: `collectCharMetaAssetRefs` scans every string (`characterMetaRefs.ts:21-44`).
- P11 INHERITED (assistantManage `futureKey` JSON round trip; #2755 review): the store2 config keeps unknown record keys.
- P12 INHERITED (#2755 review): `stillAllowed` is consulted at every app-data call before scope is read.
- P13 INHERITED (reasoned from current source only): older fork builds spread records on edit. Not checked against a released APK.
- No sizing packet was named. The brief and issue #2796 stood in for it.

## Open items
- PQ-1 (error behaviour, `Kind: product ruling` when answered): a stored `readsEpoch` that is not a string.
  - A (recommended): the assistant reads no app data, and its grants never count, until the switch is written again. That write replaces the value. The switch still shows the stored flag.
  - B: runs may read, but no conversation-long grant is made or read under it.
  - C: treat it as `''`. This fails open.
  - Only corruption or a later build produces such a value (MC-011).
- PQ-2 (scope, `Kind: scope cut` if deferred): while a peer's off is parked on this page, this page's grants still count until a pass lands. Closing that needs a look at the parked peer state before landing, which is a new mechanism.
  - Not in this ticket, build later (recommended, with a follow-up issue).
  - Include in this ticket.
  - Never / not wanted.
- PQ-3 (persisted format, approval matrix "always ask"): confirm the format. Option A (recommended): the optional `readsEpoch` string on each v1 record, absent read as `''`, a uuid token minted on every switch write and every built-in seed, `v` unchanged. Option B: a separate store2 field, rejected under Risks.
- The session records PQ-1 to PQ-3 in `Agents/mc/irisepoch.md` with their Kind.
- Write incident: the Write to `C:\Projects\RisuAI\.claude\worktrees\irisepoch\Agents\stages\2150\PLAN-irisepoch.md` was refused by the write guard (designer, no grant, `worktree=none`). This scratch copy is the plan. The Orchestrator copies it in.
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\irisepoch\PLAN-irisepoch.md` only. Nothing was written to the repository.

## Gate 1 r1 corrections (binding; verdict [EDITORIAL], `gate/g1-irisepoch-r1.md`) and maintainer answers

Maintainer answers (2026-12-24): PQ-3 key on record (MC-15870), PQ-1 option A (MC-15871), PQ-2 build later (MC-15872, #2832). Gate 1 follow-ups: boot seed stores no epoch, only the toggle seed (reading on) mints (MC-15870 amended); pre-epoch stale page off-then-on is a known limitation (MC-15873).

- Seed (replaces S2 seed bullet, R12, M9): `seedBuiltinIris` mints `readsEpoch` only when `options.readsAppData` is true; with reading off it writes no `readsEpoch` key. R12 asserts both: toggle seed has a string epoch, boot seed has no key. M9 = "the toggle seed does not mint", killed by R12. Add M15 "the boot seed mints", killed by R12.
- E1: Risks also names: two pages making the same switch write at once now raise a `config:utilityAssistants` conflict question (the tokens differ), and a peer off-then-on plus this page's own unsaved list edit raises one too. Carry into the PR body as known effects.
- E2: `src/ts/storage/store2/legacy/importStream.ts` doc-only edit: add the Iris flip's fresh token to the module header's list of per-pass random values. Reason: the root config unit carries a fresh uuid in both passes and is never in the content index, so P2's `count`/`reused` comparisons stay equal.
- E3: expected test edits also include the grant-key literals in `src/ts/process/mcp/tests/irisClient.test.ts`, `src/ts/process/mcp/appdata/tests/appDataRun.test.ts`, `src/ts/process/mcp/appdata/tests/appDataClientAsk.test.ts`; add `src/ts/process/mcp/tests/irisClient.test.ts` to the rerun list.
- E4: R7 does not kill M13 (`stillWanted` is read only when a queued prompt reaches its turn). Add R7b: the app-data question is queued behind another prompt when the produced list lands; assert it is never shown and no grant is recorded. If R7b proves infeasible, record M13 as unkilled with this reason.
- E5: the producer lives in a new sibling leaf `src/ts/process/utility/assistants/readsEpoch.ts` that imports only `uuid` (`mintReadsEpoch()`, `withReadsSwitch(raw, on)`); `builtinIrisImport.ts` and `assistantStore.ts` import it. `assistantRead.ts` stays non-writing.
- E6: in `utilityConversation.svelte.ts` name the captured value `readsEpochAtStart`, distinct from the existing `readingEpoch`/`readingEpochAtStart` screen-binding latch; the comment keeps the two concepts apart.
- R5: assign the produced list after the synchronous capture step and before the run's first tool call (the E9 scripted model allows it).