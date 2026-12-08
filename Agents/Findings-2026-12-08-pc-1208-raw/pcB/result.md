STATUS: RAN (observations only; judgments left to the orchestrator). Rows 2 and 3, 1x x3 each, plus 4x once each (send 4x needed a retry).

# Summary
- Build served: origin/main a3ab3a1af (worktree HEAD `a3ab3a1afc183e3dff9561834e073ae990b6c0fa`), `dist-web` index-BKaTZxU0.js SHA-256 E2971B9F1B3C88A05F9B3AC28DC9ABE51463A1927439603A5CDB4150B676E542 (index-client-B9pKWgyI.js CD683A38...883BF).
- `structuredClone.toString()` in the page: `function structuredClone() { [native code] }` (native, no polyfill).
- Send 1x: r1 210 MB, r2 325 MB, r3 2780 MB (outlier), plus supplementary r4 2885 MB (outlier). Baseline F7 was 541 MB.
- Switch 1x (ten switches): 1196 / 1068 / 957 MB. Baseline 1138 MB.
- Heap profiles: sampling interval 16 KiB, with minor and major GC objects included.

# Rig and environment
- Rig: `C:\Users\yor42\AppData\Local\Temp\risu-b715\dev-pc-1208\pcB` (copy of the #1463 rig: profile-A, serve with a copy of `save` and a `dist` junction to dist-web, Bs, cdptool, server-netguard.cjs).
- Edits to copies: hardcoded `PC`, `OUT` (now `pcB\out`), `createRequire` roots (now C:/Projects/RisuAI/package.json) and `DIST` (dist-web/assets/) in Bs\cdp.mjs, lib-b.mjs, sample-attr.mjs, attr.mjs, callers.mjs.
- Ports 6641 (server), 6642 (CDP), 6643 (mock) were free before start. CDP identity Chrome/158 is checked by `connect()` on every connection.
- Server: `node -r pcB\server-netguard.cjs <worktree>\server\node\server.cjs`, cwd `pcB\serve`, PORT=6641 HOST=127.0.0.1. `/__ping` returned 404 (route absent in this build); the server log says "HTTP server is running" and the page loaded from it.
- Mock: `Bs\mock-1463.mjs --port 6643 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2`, same parameters as the old run.
- Chrome: `cdptool\launch-chrome.mjs --port 6642 --profile pcB\profile-A --out pcB\out\chrome`, with CHATSHELL_REPO_ROOT set to the worktree (read only), spawned through `Bs\spawn.mjs` (shell:false, about:blank). Read-back `out\chrome\launch-readback.json` shows `--proxy-server` and `--host-resolver-rules` present before navigation. Window resized to 1280x800 DPR 1 (`winsize.mjs`).
- The profile was accepted as is: no password prompt or migration notice. The page reached "Heavy Bench" and "Synthetic 1".
- Host: the tauri build had already logged `== tauri exit 0` before the runs started. Free RAM was 15.5 to 21.6 GB at run starts (per-run values in out\runall2.log). Heavy processes (cargo, rustc, tauri) running: 0 at every run start.
- PIDs are in pids.txt: server 15600, mock 29792, launcher 65164, Chrome 28224.

# Commands
- Per run: `node Bs\b2.mjs sample send|switch [--throttle 4] --label <label>`, then `node Bs\sample-attr.mjs out\b2\<label>.heapprofile > out\b2\<label>.attr.txt`.
- Driver scripts: `pcB\runall.ps1` (initial) and `pcB\runall2.ps1`. Logs: `pcB\out\runall2.log`.
- Direct retries: `n-send-4x-r2` and `n-send-1x-r4`, run by hand with the same b2.mjs command form.

# Row 2: send on "Synthetic 1" (#1509, PR #1540 merged)
Total MB is the sample-attr total. Raw files are in `pcB\out\b2\` (`<label>.heapprofile`, `.alloc.json`, `.json` result, `.attr.txt`).

| Run | Total MB | Send wall (ms) | Top self allocators | Notes |
|---|---|---|---|---|
| n-send-1x-r1 | 210.28 | 8225 | proxy.js get 61.94 (29.5%), replaceThoughtsBlocks 20.69 (9.8%), ownKeys 13.41, gOPD native 9.4, DOMPurify clone 7.21 (3.4%) | |
| n-send-1x-r2 | 325.2 | 8127 | proxy.js get 64.37 (19.8%), native join 41.58 (12.8%), canonicalJson writeValue 30.13 (9.3%), replaceThoughtsBlocks 18.59, DOMPurify clone 7.57 | encodeModuleSetYielding 65.42 MB and encodeScopedParts 39.68 MB (12.2%) in this window |
| n-send-1x-r3 | 2780.24 | 16197 | proxy.js get 2047.8 (73.7%), native next 355.92 (12.8%), join 41.01, writeValue 31.24 | outlier |
| n-send-1x-r4 (extra) | 2885.37 | 30911 | proxy.js get 2051.58 (71.1%), native next 357.94 (12.4%), join 64.7, #h batch.js 58.15, writeValue 40.8 | outlier, extra run |
| n-send-4x-r2 (4x throttle) | 194.81 | 8737 | proxy.js get 54.55 (28%), replaceThoughtsBlocks 19.26, ownKeys 14.97, gOPD native 10.84, keys native 10.13, DOMPurify clone 6.72 | n-send-4x-r1 failed first (see Incidents) |

Named lines on send:
- DOMPurify `clone` (purify.es.mjs:212): 7.21 / 7.57 / 7.08 (r4) MB at 1x r1 / r2 / r4, and 6.72 MB at 4x. In r3 it was not in the printed top list.
- getLabelledModuleTriggers (modules.ts:1106): 33.86 MB (16.1%) in r1 and 26.61 MB (13.7%) at 4x. It is not in the printed totals of r2, r3 or r4.
- runScriptPass (scripts.ts:437): 61.47 (r1), 55.47 (r2), 140.13 (r3), 47.31 (4x r2) MB as total (app) and about 2.3 to 2.65 MB self in r1 and r2.
- encodeScopedParts: 39.68 MB (r2), 42.83 (r3), 73.81 (r4).
- resetAssetsCache and getAssetSrc: not present in the printed lists of any send run.
- r3 and r4 total (app) shows loadLoreBookV3Prompt (lorebook.svelte.ts:182) 2376.45 MB (85.5%) and searchMatch (lorebook.svelte.ts:275) 2346.26 MB (84.4%) in r3, and the anon at lorebook.svelte.ts:298 197.99 MB. Not interpreted here.
- Between runs: each send adds messages to the same "Synthetic 1" chat. Four 1x sends and one 4x send had accumulated on it by r4. The order was r1, r2, r3, then the 4x failure, the 4x retry (4x-r2), then r4. r3 ran after the two earlier sends. Whether growth explains the outlier is not tested.

# Row 3: switch series "Synthetic 1" <-> "Heavy Bench" x5 (ten switches), #1506 stage A only (PR #1553); stage 2 is not merged
| Run | Total MB | encodeScopedParts (scoped.ts:378) | Top self allocators |
|---|---|---|---|
| n-switch-1x-r1 | 1195.85 | 416.53 (34.8%) | native join 287.11 (24%), writeValue 133.79 (11.2%), keys native 89.03, ownKeys 85.73, DOMPurify clone 34.06 (2.8%) |
| n-switch-1x-r2 | 1068.05 | 355.67 (33.3%) | join 233.54 (21.9%), writeValue 118.45, keys 77.97, ownKeys 74.24, DOMPurify clone 33.52 |
| n-switch-1x-r3 | 957.45 | 310.24 (32.4%) | join 207.13 (21.6%), writeValue 104.95, keys 71.71, ownKeys 67.95, DOMPurify clone 31.37 |
| n-switch-4x-r1 (4x throttle) | 984.48 | 313.99 (31.9%) in attr; the grep line shows 239.74 (28.9%) | join 209.08 (21.2%), writeValue 106.63, keys 71.14, ownKeys 67.27, DOMPurify clone 32.63 |

- The 4x scoped.ts line differs between two greps of the same file (313.99 vs 239.74). Those are two different frames in the totals list of that file; I did not resolve it. Read `n-switch-4x-r1.attr.txt` directly.
- resetAssetsCache and getAssetSrc did not appear in any printed top list (self top 20 and totals list) of the four switch runs. Full-profile absence is not proven, because sample-attr prints only the top entries.
- getLabelledModuleTriggers and runScriptPass did not appear in the switch lists.
- The stage A label applies: only the asset cache part of #1506 is merged.
- Baseline cited by the brief: 1138 MB for ten switches, resetAssetsCache about 152 MB, encodeScopedParts 273 MB.

# Not done or not collected
- The long-task trace (trace-b.mjs) was not run (optional).
- The 4x send has one valid repetition (4x-r2) and the 4x switch has one.

# Incidents and disclosures
- The first background `Bs\spawn.mjs` launch of `pwsh runall.ps1` produced an empty log and no process. I then ran `runall.ps1` in the foreground piped into `select -First 5`, which let n-send-1x-r1 and n-send-1x-r2 complete and then cut the pipe. The attr files of r1 and r2 were regenerated by `runall2.ps1` (same heapprofiles, nothing deleted). `runall2.ps1` ran n-send-1x-r3, the switch runs and the 4x runs.
- `n-send-4x-r1`: `b2.mjs` threw "send not hit-testable" in `lib-b.mjs` sendOnce. No heapprofile was written (only a stale empty `.attr.txt` that holds the ENOENT error text from sample-attr). It is superseded by `n-send-4x-r2`, which was run by hand with the same command.
- `n-send-1x-r4` is an extra run, not in the brief's three repetitions.
- No OS keyboard or mouse input. No forbidden host was requested by the page; the proxy refusal log is `out\chrome\proxy-refusals.jsonl` (Chrome background hosts). The network preflight with `netlog-A.mjs` was not repeated in this run.
- No repository writes, and the old #1463 rig was only read.

# Teardown
- Stopped by PID after verifying the process names: Chrome 28224, launcher 65164, server 15600, mock 29792.
- Ports 6641, 6642 and 6643 have no listeners afterwards; no chrome.exe with the dev-pc-1208 profile remains.
