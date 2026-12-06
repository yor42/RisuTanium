# STAGE_HANDOFF fix-1371 (issue #1371)

Question: does .rtb restore refuse an `assets/**/database.risudat` key via creatableViolation?

Finding (origin/main 1eb44fbd0): it did not, and it was reachable.
- .rtb names an asset entry `a/` + esc(key), so the .rtb file itself cannot confuse it with the root `database.risudat`.
- The .bin writer (`globalApi.svelte.ts` writeBackup / writeBackupHeader) names every entry by `getBasename(name)`. A stored asset key `assets/database.risudat` or `assets/sub/database.risudat` therefore exports as a second root `database.risudat` entry, and current readers keep the last `database.risudat` (the real database, written last) and drop the stray one; older upstream readers take the first. A key ending `encryption.risudat` exports as the encryption marker and makes every fork reader refuse the whole backup (MC-081; Opus Gate 2 round 1 finding S1). Restoring such a key from a .rtb (or any writer of that key) would corrupt later .bin exports.
- The first draft of this stage claimed the opposite and was rejected by Gate 2 round 1 (adversarial-reviewer); the .bin basename step was missed.

Fix: `creatableViolation` in `src/ts/drive/rtb/rtbAssetPlan.ts` refuses a key whose last segment is `database.risudat` or `encryption.risudat` (all store kinds); the .rtb plan reports it in `uncreatable` and skips the entry.
Test: `rtbAssetPlan.test.ts` regression reproducer (red on origin/main, green with the fix).

Not covered (leftovers): other basenames the .bin readers treat specially (cold-storage unit names, inlay and pack/library asset names); keys already stored by an older build are not purged and the .bin export is not filtered. Left for a follow-up if the maintainer wants it.
Device rows owed: none. No MC entries.
