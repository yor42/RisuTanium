# Findings 2026-12-12: audit of #1731 (the 360-390 ms "IDBRequest.onsuccess" task at about 1.5 s)

Docs only. Refs #1731; no application code changed, no measurement run, no maintainer decision, no MC entries (block 11260..11269 unused). Labels: MEASURED = read from a named file or command; INFERENCE = reasoned.

## 1. Result

#1731 was already answered before this session. No new device or PC run was needed, so none was made (the brief's "measure only if needed" is not met).

- MEASURED (`git log origin/main`, `gh issue view`): PR #1736 merged `Agents/Findings-2026-12-11-1731-idb-task.md`. It found, on a Note 9 with a CPU profile (3 starts), that the task is not an IndexedDB read: the localforage frames total 1.1 ms in the task window; the callback is the `keys()` cursor of the empty `risutanium-restored-keys` store (`vaultBoot.ts` `applyStaging` -> `applyRestoredKeys`), and the 430 ms is the synchronous Svelte flush of the first Home mount that runs in the same task after `loadedStore.set(true)`.
- MEASURED: the follow-ups it proposed are all filed or done on `origin/main`:

| Proposal | State |
|---|---|
| F3: yield once before `loadedStore.set` so the IDB callback task ends first | Done: #1742 closed, commit `8b12b2729`, `Agents/mc/1742.md` (MC-10470) |
| F1: split the Home first mount (rail viewport read) | #1740 open; `64bc387c8` (#1740/#1741) landed the rail viewport-read skip; #1804 (F1b, per-component profile of the remaining ~359 ms) open |
| F2: the `Oe` per-cell loop | Covered by #1804's per-component profile; no separate issue filed (deduplicated) |
| Related: tasks near 34 s | #1761, findings in `653e2e066` |

- MEASURED (`git log origin/main`, `src/ts/connections/vaultBoot.ts`): the read side is unchanged in kind. The only localforage read on the vault-wait path is the empty restored-keys listing; IDB/OPFS byte stores were removed (#509, #542) and play no part. #1743 (lazy chat renderer) and #1805-#1812 act on other tasks.
- INFERENCE: after #1742 the 1.5 s long task should be reported as the Home mount (render), no longer as `IDBRequest.onsuccess`. Not re-measured here; that re-measure belongs to #1804/#1740, which profile the same mount on a current build.

## 2. Recommendation

Close #1731 as answered (its diagnostic deliverable is PR #1736). Lane A asks the maintainer, since closing an issue by hand needs an ask. The remaining cost is tracked by #1740 and #1804. No follow-up issue is filed: every proposal already has an owner, and a new one would duplicate #1804.

## 3. Limits

No fresh build or device run; the claim that the task now reads as render work rests on the #1736 profile plus the #1742 diff, not on a post-#1742 trace.
