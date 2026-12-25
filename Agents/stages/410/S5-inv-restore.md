YES, restore throws. It happens only to manifests that carry a sync pull's shared keys. No public release can produce one through its own writers.

## Summary

- **Restore throws.** `Committer.restore` over a retained manifest that a sync pull committed throws `RangeError ... appears twice in one step` (executed). Nothing is written.
- **For whom.** Only a profile that has pulled. The sync folder is dev-build desktop only, so no release user is affected today. Once sync ships it affects essentially every pulled profile: identical empty shards, and empty plugin-storage buckets, collapse to one key.
- **Severity.** High for the sync feature, none for released users. The person would see "could not confirm whether the earlier version was restored", with the page's write lock kept closed until reload (read from source; the UI path was not executed). The data is intact.
- **Ordinary writers** (saves, `.bin` import, bulk writes) give each position its own key and cannot create this. An `.rtb` restore preserves sharing that its input already has (read, not executed).
- **Cause.** Key sharing is accepted by every reader except `checkTree`. In my judgement the fault is the missing dedupe in `checkTree`, not the pull (opinion, see Correction).

## Refuted or narrowed premises

- "The other backends likely reject it too (not verified)": confirmed from source for all three (point 3).
- "Every restore point made after a pull is broken" would be too wide. The first full ordinary save after a pull gives the duplicates fresh keys (executed), and that later manifest restores. The pulled manifest itself stays unrestorable while it is retained or pinned. The pre-pull manifest has no duplicates.
- "14 of 16 shards": reproduced as 14 references to ONE key (3 distinct keys among 16 shards). It is not shard-specific.

## Executed reproducer

Scratch copy of HEAD 7f21659c5, memory backend, `pullWorld` from the HEAD fake, one test file, 1 passed (the test asserts the throw). Log: `..\inv1\run.log`. Test: `..\inv1\repo\src\ts\drive\sync\tests\zzInvRestore.test.ts`.

```
B (pushing device) duplicates: []
A before pull duplicates: []
pull result: pulled
A pulled duplicates: [ '14x shards[]' ] shards distinct 3 of 16
readTree (boot/GC): ok
readTreeBytes (boot): ok
markLiveKeys (GC): marked
captureExport (.rtb closure): frames 88
buildPortable (push build): 88 sources
ordinary save after pull: committed ... new units 17 ... shard:1 ... shard:12 shard:14 shard:15 ...
after-save duplicates: []
pulled manifest retained: true
listRestorePoints: [ 'PULLED damaged=false', 'other damaged=false' ]
restorePoint(PULLED): THREW RangeError: store2/s-7egqagh570n3vkomdahgc79kgs appears twice in one step.
fixture plugin-storage keys: 24 ; with no plugin storage, identical shard/bucket frames: [ 16, 14 ]
restorePoint(saved after pull): restored
```

Limits: the "ordinary save" is a full `encodeDatabase` over `previousOfTree` of the pulled tree, committed through the real committer. It is not the page's save loop or a scoped save. The `[16, 14]` line shows identical frames in a fresh encode with no plugin storage (16 empty buckets, 14 empty shards); I did not pull that profile.

## 1. Who writes entries sharing a key

| Writer | Shares? | Evidence |
|---|---|---|
| Pull | **Yes** | `drive/sync/pullCommit.ts:374-381` visits each tail (oid) once; `:420-425` mints one key per oid and maps every reference to it. |
| Push (the source of equal oids) | n/a | `portable.ts:229` `oidOf(kId, KIND_PARENT, frame)`: equal content, equal oid. Leaves likewise (`:176`). |
| Ordinary save, bulk, `.bin` import, convert | No | `codec/reuse.ts:187,261,270,350` refuse a claimed key; `:211` content reuse refuses any key already handed out; the header at `:116-118` states equal units take distinct keys. Shards and plugin buckets go through this (`split.ts:1993-2000`, `:1148`). |
| `.rtb` restore | Preserves | `storage/store2/rtb/restoreBuild.ts:191-253`, the same by-tail shape as the pull. Read only. |
| Scoped save, module buckets | Preserves | `codec/scoped.ts:153` copies the previous manifest's bucket Refs verbatim. Needs duplicates already there AND two identical module buckets (very unlikely). Read only. |
| Compaction / GC | Writes no manifest | The mark is set-based (`gc/mark.ts:158`). |

Allowed by the format? I found no written rule forbidding it (grep over `docs/` and the store2 and sync sources; not a full read of the design documents). Readers treat it as legal: `tree.ts:136-138,166` keeps a list of expectations per key; `recoveryPick.ts:213-231` says "a unit named twice by one parent is walked once". "Each position gets its own key" is a property of the encoder, not of the format.

## 2. Readers of a manifest's keys

Enumerated by grep for `.readUnits(` and `checkUnitKeys(` over `src/ts` without tests. Every production hit is listed here; COMPLETE for that query.

| Reader | Dedupes? | Effect on a shared-key manifest |
|---|---|---|
| `commit.ts:375` `checkTree` (only caller: `restore`, `:1072`) | **No** | **Restore throws** (executed). |
| `tree.ts:245` `readTreeKeeping` (session open) | Yes (map keys) | ok (executed via `readTree`) |
| `treeBytes.ts:179` (boot and entity loads) | Yes (`new Set`) | ok (executed) |
| `gc/mark.ts:126,158` (GC, sweeps) | Yes | ok (executed). No reference count, so no wrong deletion; deletion is listed-minus-live. |
| `recoveryPick.ts:217-232,241,252` (recovery screen) | Yes | Read only. |
| `rtb/exportClosure.ts:339-365` (`.rtb` export) | Yes (`seen`) | ok (executed) |
| Push: `portable.ts` maps by tail; `syncPush.ts:507` single key | Yes | ok (executed `buildPortable`) |
| `restorePoints.ts:115` (list; manifest keys) | Yes (`:63-79`) | Row shows as NOT damaged, then the restore throws (executed). |
| `baseContent.ts:168-179` (import content index) | Yes (`seen`) | Read only. |
| `storeImport.ts:677` (workspaces), `:745` (conversation pages) | **No** | Latent. Workspace records and pages carry their own ids, so their content is not expected to repeat; reached only by an import with held or text-less entries. Read only. |
| Single-key reads: `commit.ts:354,1114`, `pullCommit.ts:351`, `storeImport.ts:671,739`, `importTree.ts:494`, `oldData/delete.ts:182`, `sweep/backendReader.ts:58` | n/a | No duplicate possible. |
| `bootDispatch.ts:217`, `flushTracker.ts:53`, `tauri`/`node`/`memory` | pass-through / the check itself | |

`.bin` export is built from the live database, not from manifest keys (interpretation; not traced).

What a person sees on restore (read, not executed at UI level): `storage/store2/restorePoints.ts:200-206` catches only `Store2BackendError`, so the `RangeError` propagates. `drive/storeRestore.ts:363` has already set `run.started = true`, so `:332-340` shows `store2RestoreUnconfirmed` ("could not confirm whether the earlier version was restored... Reload the page") as a blocking wait and keeps the write lock. Nothing was written (executed: commit bytes unchanged).

## 3. Backends

All three call `checkUnitKeys` first in `readUnits`: `backend/tauri.ts:311`, `backend/node.ts:189`, `backend/memory.ts:97`. The check is `backend/types.ts:229-238`. So it is page-side on every platform; the Node server and Rust reader are never asked. Only memory was executed. The conformance suite pins duplicate refusal for `commitOrdinary` (`backendConformance.ts:297-300`); I saw no equivalent case for `readUnits`.

## 4. main and the public releases

- **v0.1.1, v0.1.2, v0.1.3:** zero files under `src/ts/drive/sync` (`git ls-tree`). `checkTree` is the same undeduped read (`commit.ts:375`), but none of their writers produces shared keys. (The tags v0.1.0 and v0.1.4 are 2023 tags and were not treated as fork releases.)
- **origin/main (af4068244 per the brief; local ref at read time 5c5de29b9):** has the pull. HEAD differs from it in `pullCommit.ts` by 3 insertions and 2 deletions and not at all in `storage/store2`, so the behaviour is there without PR 2 (by source; the reproducer ran on HEAD).
- **Reachability:** nothing outside `drive/sync` imports it, on origin/main. `devSyncSandbox.ts` documents itself as dev build plus desktop only, loaded by a manual `import()` in a dev session. No user can reach it in a release.
- **One indirect route (read only):** an `.rtb` exported from a dev-pulled profile before any ordinary save, then restored on a release (v0.1.3 `restoreBuild.ts:191-253` has the same by-tail build). That release would then hold a shared-key manifest, unrestorable once retained. It needs a developer-made file.

So: I found no path by which a release user's own actions leave a restore point unrestorable through this mechanism. This does not cover other causes of restore failure.

## 5. Correction (proposal and opinion; not written, not decided)

- **Where:** `checkTree` in `src/ts/storage/store2/commit.ts`. Read the distinct descent keys (`new Set`), as `planTree` and `recoveryPick` already do. Each descent entry is still checked against its own size and checksum. A shared key that is missing or bad may then appear twice in `missing`, which feeds the count in `store2RestoreIncomplete`; dedupe that too.
- **Why not change the pull:** minting one key per position would not repair manifests already committed on dev machines, nor `.rtb` files, and every other reader accepts sharing.
- **Test:** a restore over a manifest with a repeated shard key and a repeated plugin-bucket key. It fails on the current code. Optionally the same dedupe at `storeImport.ts:677,745`.
- **Contract:** restore is a critical contract (persisted read lifecycle). It is outside drive/sync; whether it goes in PR 2 or its own ticket is the orchestrator's call. It should be fixed before sync is reachable by users.

## Uncertain

- UI message on restore: traced from source, not run. A UI test over `loadStoreRestorePoint` would settle it.
- Real device store (Tauri files) not executed; the refusal is in page code.
- `.rtb` restore preserving sharing: not executed. Export of a pulled tree then `buildRestore` then `restore` would settle it.
- Whether the maintainer's own dev profile has pulled and therefore holds such a manifest: unknown.

## Scratch and cleanup

Under `%TEMP%\risu-b715\sync5\inv1`: `repo\` (partial `git archive HEAD` copy plus my test file) and `run.log`. The `node_modules` junction was removed with a non-recursive `rmdir`; the target is intact. No repository file changed; no processes left running by me.
