[APPROVE]

# Gate 2, `git diff b573dee77 c1ddd6db3` (#3110, MC-17593)

## Summary
No defect found. No blocking item. `pnpm check` only completed with a 12 GB heap (see Evidence).

## Findings
No SUBSTANTIVE or EDITORIAL findings.

1. Readers (read). Production readers of `resolveRunFolder` / `resolveRunScopeFolders`: `WorkspaceManager` (`loadFolder`), `UtilityScreen` (`workspaceFolder = kind !== 'not-bound'`), `utilityConversation.svelte.ts` (run: `folderState`, `folder`, `missing`), and `unattendedRun.ts` (passes `workspaceId: null`). A `sync-folder` root returned `missing` before and still returns `kind: 'missing'`. Only an optional flag is added, and only `WorkspaceManager` reads it. No `bound` folder is produced, so tools stay off, and the run toast and grant pause are unchanged. `resolveNodeRunFolder` is untouched.
2. No other case shows the sync sentence (read). The flag is set only when `folderRootCheck` returns `sync-folder`, which maps only from the native code `sync-folder`.
   - PC: `allowed()` runs the consent test and `check_root` before `fence_of`, so a gone folder answers its own code first. `fence_for` returns `SyncFolder` only for a root equal to or inside the sync folder, by path or by directory identity. An unreadable sync record counts as no sync folder.
   - Phone: `Authority::check` runs the permission test and `query_root` before `fence_of_tree`, so a gone or revoked tree does not show the sync sentence. `fence_of_tree` also refuses a tree id that does not split; its comment says no honoured row has one.
3. Staleness (read). The flag sits inside `folderView` and is fetched with the kind. The commit adds no reactive dependency and no new trigger (`selectedId`, `folderRefresh`). If the sync folder changes while the page stays mounted, the line is as stale as "can't be found" was before. Choose, Remove, Forget all and reselecting the workspace all reload it. I did not check on a device or in a mounted app whether Settings can change the sync folder without remounting this page.
4. Test (executed). The new test fails under both mutants that remove the behaviour, and F26/F27 fails under the mutant that always shows the sync sentence. It covers the UI mapping with a mocked `folder_check_root`, not the native code.
5. Comments and types (read and `svelte-check`). The `RunFolder` comment matches the code. `inSyncFolder?: true` on the `missing` arm and a required boolean in `FolderView` are sound.

## Non-blocking improvement (not a finding)
If the bound folder is already inside the sync folder and the person then picks another folder that is also refused for that reason, the red line and the notice below it show the same sentence twice (before: "can't be found" plus this sentence). This is from reading the template; I did not run it. The cost is cosmetic and both sentences are true. No change asked.

## Evidence
All from the worktree at `c1ddd6db3`, through `lightrun.mjs`.

Executed:
- `vitest run WorkspaceFolderSection.svelte.test.ts utilityFolderRun.svelte.test.ts --maxWorkers=2` with `NODE_OPTIONS=--no-experimental-webstorage`: 2 files, 108 tests passed.
- `vitest run runScope.test.ts folderShare.test.ts` (plus a `folderGate` filter): 2 files, 32 tests passed, so the `folderGate` filter matched no file.
- Mutants, applied in memory by a Vite transform from a scratch config, each confirmed by `MUTANT APPLIED`, each on `WorkspaceFolderSection.svelte.test.ts`:
  - `view` (line always `folderNotFound`): 1 failed, 79 passed; the new test.
  - `scope` (flag not set in `runScope.ts`): 1 failed, 79 passed; the new test.
  - `always` (line always the sync sentence): 1 failed, 79 passed; F26/F27.
- Type check: `pnpm check` and `svelte-check` with `--max-old-space-size=8192` both ran out of heap (exit 134). `node --max-old-space-size=12288 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`: exit 0, 0 errors, 9 warnings in 6 files. No changed file appears in the output.

Only read: the diff, `Agents/mc/syncover.md`, the readers above, `folderGate.ts`, `sync_fence.rs`, `commands.rs`, `authority.rs`. No Rust tests, device checks or full suite.

## Limitations and notes
- `Agents/stages/2588/STAGE_HANDOFF.md` became modified (mtime 10:52:18, about #3110 / PR #3139) while my type check was running. I did not write it, and my commands do not write there; it looks like another writer in this worktree. It is outside the reviewed range and I left it as is.
- Scratch, outside the repository: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncover/g2msg-scratch/` (logs and `mutant.config.mjs`).
