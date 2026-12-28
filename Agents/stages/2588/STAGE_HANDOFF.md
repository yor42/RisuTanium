# #2588 handoff after stage 2a (#3096), 2026-12-28

Next is **#3107** (stage 2b), then #3097. Read this, `SIZING.md`, `S2-inv-record.md` (source facts for #3107, base 287bf9dee), the last section of `PLAN-S1.md`, and the rulings MC-17280 to MC-17282 (`Agents/mc/syncandroid.md`), MC-17320, MC-17321 (`Agents/mc/syncsaf.md`), MC-17340 to MC-17343 (`Agents/mc/syncsaf2.md`). No earlier transcript is needed.

**Done:** sizing; stage 1, the folder access layer (PR #3103, #3095); stage 2a, what a phone's upload contains (PR #3108, #3096). Every sync folder command still refuses on Android. The folder format, the sync record and all Rust code are unchanged by stage 2a.

**Split (MC-17340, a scope cut):** #3096 kept saved keys and left-out items. The folder pick, record, opener, gates, lost access, Android backup, interrupted runs and device runs are #3107.

## What stage 2a built (TypeScript)

- `drive/sync/portable.ts`, `folderKeys.ts`: a phone's build unlocks the settings leaf before its id and checksum are made. `locked` stops the run with `keys-locked`; a key that can never be read again goes up empty and is listed in `lost`.
- `syncPush.ts`: `PushDeps.phone` (`PhoneUpload`) carries the unlock step and both questions. A PC passes none and uploads as before.
- `phoneUpload.ts`: which lost keys and which left-out items a question has to name. What is unknown always asks.
- `syncPull.ts`, `pullCommit.ts`: `PullLeaf.local` keeps the phone's own locked copy when the settings are the same.
- `pageDeps.ts`: `phoneUploadOf` builds the unlock step and the questions together, only where the platform has a key vault. It throws on a phone without the two handlers. `flow.svelte.ts` supplies them (`phoneQuestions`).
- Tests: `phoneKeys`, `phonePull`, `phoneQuestions`, `phoneLeftOut`, `folderKeys.svelte`, `pageDepsPhone`, `phoneTexts`, over `phoneWorld.ts` with made-up keys.

Design and limits: `PLAN-S2.md`, whose last section overrides the text above it.

**Gate 1:** round 1 `[REJECT]`, round 2 `[EDITORIAL]` (`S2-gate1-r1.md`, `S2-gate1-r2.md`). **Gate 2:** `[APPROVE]` for `272f63065`, no findings (`S2-gate2-r1.md`). Its optional improvement, four tests for rare cases, was added with two comment corrections in `7f7f1b909`; the re-check is `[APPROVE]` (`S2-gate2-r2.md`). Every check of GitHub's full run passed on `272f63065`; the PR shows the run on its final head.

**Not shown:** nothing of stage 2a ran on a phone. The key steps ran over a simulated Android key vault.

## Next: #3107

Designer plan, then Gate 1, before any code. No sync command may open on phones before #3108 is merged (MC-17281). It has to open or settle:

1. **The record.** A bound phone folder needs `kind: "saf"` with the tree. The record format is fixed from the next release on (MC-350). An older build shows such a record as "newer" and offers neither "choose another" nor "forget". `status` takes the label from the path, so it needs its own branch.
2. **The grant.** The workspace grant store calls itself the only registry of folder grants. A sync grant that none of its rows names is released at the next app start, and by "forget all". Settle a folder that is also a workspace folder, or its parent or child.
3. **The fence.** On Android the folder tools have no fence against a sync folder (`Fence::Open`, with the MC-14011 condition in its comment). Without a pick refusal or a fence, the tools could overwrite or delete sealed files.
4. **The opener.** `open_bound` gets a second branch: check the grant and the provider, then `SafSink::open`. The test `only_test_files_build_the_saf_variant_and_the_opener_builds_the_desktop_one` fails on purpose and changes with it.
5. **The gates.** Open only the commands that a phone needs, one by one; `S2-inv-record.md` has the table of all 54. The test `every_sync_folder_command_is_gated_before_it_reaches_the_record_or_the_sink` covers them. The page has its own gate (`isDesktopTransport()` in `DataSyncFolderRow.svelte`).
6. **Lost access.** `root-missing` becomes `io` before it reaches the page, so set-up says "Couldn't save the folder choice". The only way to grant again is "Forget", then choose; pending state survives that.
7. **Page reload.** The revoke of a sync session on reload is desktop code. On Android the run lock would stay until the app ends. Read in the source, not reproduced.
8. **Android backup.** The record, base files and stage lie in the backed-up part of the app data. The device tag must not travel: two phones with one tag would delete each other's temps. The report compares three ways. A rule must not turn off the backup or the transfer to a new phone that users have today.
9. **Interrupted runs.** Measure the flush after an interrupted pull on a phone: Android flushes one file after another. Check the keep-alive (its busy token ends after 2 hours, no wake lock) and what #2806 needs from the WebView.
10. **Texts.** The stop `phone` needs its text and its place in the TypeScript types of the sweep and the clean-up. A password change that says "not flushed" needs a wording for phones, because every publish there says so. Existing stop texts say "this PC".
11. **The key vault on a phone.** Stage 2a relies on two things that only a device can show: that `getAppStoreKind()` on Android gives the files store that the page wiring expects, and that the real key vault answers as the simulated one. Check both, and both questions, on a Note 9 with made-up keys.
12. **Android 11 and later.** Run the stage 1 self-test on an emulator or a newer phone. Stage 1 ran on Android 10 only.
13. **Three test cases from stage 1's Gate 2**, when `tests_sink_saf.rs` is next changed: a rival file of the same length after a lost move reply, removal of a half-written own file that already holds bytes, and the flush before a publish.

The claims about Android's backup quota and device transfer in `S2-inv-record.md` are marked UNVERIFIED there. Check them before a plan relies on them.

## Known limits of stage 1, still true

- A sub folder that Android cannot open looks empty, and a listing may be short or show size 0. Effects: repeated uploads, or a good sync recorded as failed. An item that the phone then cannot upload brings the question of MC-17342. A phone deletes no packs or syncs because of it.
- A stop between the two steps of a publish leaves `tmp/<final name>`. A PC's clean-up offers it.
- The provider checks a name and then renames, so another app could take the name in between.
- A call that timed out may still finish later, so a file can appear after a reported failure.
- A lost reply while the marker or a key file is created can leave an empty one. A leftover second marker after a lost set-up race stops PCs with `set-up-twice`.
- Stray empty folders such as `packs/ab (1)` are possible.
- No folder flush: a power cut can lose the newest files.
- Each publish lists `tmp/` and its shard. Many small assets in new shards took about 0.26 s each on the Note 9.

Stage 1's device run: Note 9 (Android 10), every row G1 to G10 passed (`S1-gate2-r1.md`). The table with times is in this file as PR #3103 merged it.
