# #2471 / PR #2716 device rows, round 2: Note 9 row and streaming chat on the new head (2026-12-22)

Refs #2471, PR #2716 (branch `claude/svelte`), MC-15203, MC-15205. Findings only; docs only, no application code. Nothing on `claude/svelte` was edited. Round 1 is `Agents/Findings-2026-12-22-svelte-gate-rows.md` (head `504c80f98`).

## Verdict

- **Row 1 (MC-15203 Note 9 write-hook row): PASS**, with the limit below on the post-restart marker read.
- **Row 2 (streaming chat on the delta's `ChatBody` change): PASS for what was exercised; the stream-gate flip itself was NOT exercised on device (BLOCKED for that part).** Progressive streaming, a complete final reply, and a character switch mid-stream were observed. A gate flip needs a selected module stub that is still loading; the fixture has none, and creating one would mean editing app storage, which the rules forbid.
- A PC production row is not re-required: `patches/svelte-5.61.1` is byte-identical to `504c80f98` (`git diff 504c80f98 fbd9d6bbb -- patches/` is empty), and the delta's only app change is the one `ChatBody.svelte` read, which is not platform-specific.

## Build identity

| Item | Value |
|---|---|
| PR head | `fbd9d6bbb52b96c286bcd5c095e72df76a0ef793` (`refs/pull/2716/head`) |
| Earlier PASS head | `504c80f98d36d0c404119ef8a28753a5d81813ab` |
| Delta | `ChatBody.svelte` (tracked `gatePending` read in `sanitizeInput`), `loreSnapshot.svelte.ts`, `vitest.setup.ts`, tests, docs |
| APK | debug, `Agents/Tools/device/build-apk.ps1 -Kind debug`, SHA-256 `50C1868ED04EA2AE40AC8EB0DBD51E56BDF7F135156CAE816FBFA27DEA25289D` |
| Device read-back | `base.apk` SHA-256 equal to the pinned hash (`match=yes`) |
| Phone | Samsung Galaxy Note 9 SM-N960N, phone 1 (`29f3cde9193f7ece`), playground, lease `svr2-n9`; Wi-Fi off and not associated at start and end (`net-status`), `reverse --list` empty at both ends |
| Marker | `risu-proxy-patch svelte@5.61.1` (count 1 in `/assets/shared-Bz8V5Kv_.js`) |
| Worktree state | `git diff --ignore-cr-at-eol --stat` empty; `git status` only line-ending churn on `AndroidManifest.xml` and `gradlew`. The two gitignored generated items (`.../risutanium/generated/`, `proguard-tauri.pro`) were copied from the main checkout; no source was copied. |

Build note: the first build attempt failed (`risu-svelte-proxy-patch: installed svelte 5.57.3 ... the patch was made for 5.61.1`) because the worktree's `node_modules` junction pointed at the main checkout, which still has svelte 5.57.3. It was re-pointed at the `claude/svelte` worktree's install (5.61.1) and the second build passed. The failed attempt is kept in scratch as superseded.

## Row 1: write hook live and an edit survives restart (measured)

Same inference as round 1: `isDbWriteHookLive()` is not exposed to a production page, so the evidence is the marker in the loaded bundle, an empty `__risuTaniumErrors` (no `dbWriteHook*` site), and an edit that survives a force-stop and relaunch (a dead hook would mark nothing and the edit would be lost).

- Marker: the page scan (236 resource URLs) found `risu-proxy-patch svelte@5.61.1` once, in `/assets/shared-Bz8V5Kv_.js`. `__risuTaniumErrors` was `[]`.
- Steps: first-run skip, "Create character", name `SvelteRowR2Edit1`, description `r2-second-edit` (typed over CDP touch and `Input.insertText`); read back equal; waited 10 s; `__risuTaniumErrors` `[]`.
- Restart: `am force-stop`, `pidof` empty, `am start`, new pid (5643 to 6643). Observed: the chat header and Character tab read `SvelteRowR2Edit1` and exactly `r2-second-edit`; no first-run screen and no no-saved-data notice; `__risuTaniumErrors` `[]`.
- **Limit.** The post-restart marker scan returned no hit, because the chunk was not yet in the resource list when scanned; a direct fetch of the same file returned count 1. So this run does not show the marker read from the loaded page after the restart. The install is one pinned APK, and the edit persisting after the restart is itself the hook's observable effect, so this does not change the verdict, but it is a weaker read than round 1's.

## Row 2: streaming chat (measured)

Setup: synthetic fixture `c2471-scene.bin` (`Agents/Tools/save-gen/make-chat-scene-fixture.mjs --mock-port 6272 --plain-fetch off`, five characters, Custom API to the local mock, key `mock-key`) imported through the app's own "load local backup" UI (the system picker pressed only through the guard's `pick` and `tap` routes). Mock `Agents/Tools/device/mock-openai.mjs --port 6272 --chunk-delay-ms 120 --reply-bytes 2400 --chunk-bytes 40`, reached through `adb reverse` on the lease port. The mock log shows requests only to that endpoint; no other target.

Probe: a `MutationObserver` plus a 100 ms sampler on the chat transcript, installed over CDP before each send, on character "C664 N30" (not R1).

| | send 1 | send 2 |
|---|---|---|
| distinct growth lengths | 60 (40, 80, 121, 161 ... 2318, 2357, 2398) | 60 (same series) |
| non-monotonic steps during the stream | 0 | 0 |
| first text | 1122 ms | 912 ms |
| last growth | 8723 ms | 8510 ms |
| final length | 2398 | 2398 |
| plateau over 1 s before the final length | none | none |

- The final text of send 1 started `[mock-reply]` and was strictly equal to send 2's; after switching to C664 N300 and back (remount) both replies were still length 2398 and equal. So the streamed display ended on the same text as a fresh render: no frozen or stale last chunk.
- The final length is 2398 while the mock sends 2400 bytes; the 2-character difference is not explained by this run. It is identical across both sends and the remount, so it is not a lost chunk.
- Send 3, character switch about 2.5 s into the stream (to C664 N300, 11 s there, then back): N30 ended with 3 mock replies, all length 2398 and all equal to the send-1 text; no blank or partial message in the first six nodes; no placeholder text. The N30 text between the switch-away and the switch-back was not captured, so whether the stream kept going in the background or ended cannot be told. The mock log shows one request for send 3. This exercised the `$selectedCharID` dependency that `gatePending` tracks, not a `gatePending` flip.
- Not exercised: the stream-gate flip (`selectedModulesPending()` flipping true then false over a held chunk). The only coverage of that flip is the unit test `ChatBody.streamingSanitize.svelte.test.ts` G-B2 (it pushes a module stub into the database); on device it needs a loading module stub the fixture does not carry.

## Incidents and deviations

- The start helper needed three runs: run 1 stopped on `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (signatures differ from the earlier install, no signer detail printed); per MC-3874 the holder ran `uninstall io.github.yor42.risutanium` on this synthetic playground phone; run 2 stopped because the census after the resets differed from what they should leave (the package was present after the install, the pre-census had been taken after the uninstall); run 3 returned `status: ok`.
- The runner briefly wrote the lease token into a helper file in the run folder and deleted it within a minute; it was never printed. The lease is released, so the token is dead.
- The system picker screenshot `r2-picker3.png` shows pre-existing Downloads files on the playground phone; none was listed or recorded.
- The brief named a template copy that did not exist; the runner used `Agents/Tools/device/BRIEF-TEMPLATE.md` itself.
- End: end helper `ok`, census equal to the baseline, lease released clean, own forward and reverse removed, `net-status` Wi-Fi off, fixture removed from `/sdcard/Download` by exact name, mock stopped.

## Not covered

- A release-signed build (debug APK again; the web bundle is a production-mode build).
- A direct read of `hookLive`.
- The stream-gate flip on device (above).
- Larger libraries, many characters, or a chat longer than the fixture's 30-message window (the DOM held a constant 30 message nodes).

## Evidence kept (scratch, not in the repository)

`%TEMP%\risu-b715\svelterows2\`: `apk\result.json`, `apk\git-status.txt`, `apk\git-diff-stat.txt`, `pinned-debug.apk`, `apk-attempt1-superseded\`, `fx\c2471-scene-manifest.json`, `run\result.md`, `run\adb-commands.log`, `run\probe-raw.json`, `run\mock.jsonl`, `run\*.png`.
