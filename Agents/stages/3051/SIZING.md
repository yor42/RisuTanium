SIZING #3051: CONFIRMED that opening changes the sync state; several premises are narrower than the brief says.

## Summary
- A character already formatted once differs after opening only in `entry.lastInteraction` (groups too); a chat switch only in `entry.chatPage`.
- A character never formatted also gets real content changes (core, lore, chat cores, group scripts), including a time value (`creation_date`). Skipping `lastInteraction`/`chatPage` alone does not meet MC-16960 for these.
- Only the character's shard entry changes. `manifest.fixed` (config, order, statics, `il`, `configAl`) and entry `al`/`il` did not change.
- Caveat: asset buckets, inlay buckets and sides were passed empty, and no chat screen was mounted. Render-time writes are not covered.
- Caveat: the in-tree scratch test was refused by the write hook (investigator has no repository grant). I ran it from the scratch folder with its own vitest config. Nothing was written in the worktree; `git status --short` is empty.

## Refuted or narrowed premises
1. "Opening changes `lastInteraction`" as the whole problem: REFUTED for never-formatted characters and for chat switches (RUN below).
2. "`characterFormatUpdate` then sets `lastInteraction`": only with `updateInteraction` (characters.ts:1183). `keepInteraction` openings (lastCharacterRestore.ts:413, homeStudio.svelte.ts:96, PlainChatView.svelte:116), studio visits (StudioGroupForm.svelte:199, homeStudio.svelte.ts:173,194) and group member restore (characters.ts:2096) still fill defaults without it. TRACED.
3. "Legacy cold file" as an archive kind in a synced tree: REFUTED. The encoder refuses a cold stub (RUN: `StubRefusedError ... is a cold-storage stub and cannot be encoded`), and conversion inlines legacy stubs or a placeholder (storage/store2/legacy/resolve.ts `resolveLegacyCharacter`, ~437-446; `assertResolved` ~515). Only the store2 stub exists.
4. Readers of `state`: the list in the brief misses the sharpest one, the no-question pull, which passes `expect: base.state` (syncRun.ts:676).

## Q1 experiment (RUN)
Command, from the worktree:
`node .../laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run --config .../scratch-size1/vitest.scratch.config.mjs --maxWorkers=2 --disableConsoleIntercept` -> exit 0, 1 test passed. Output in `scratch-size1\out.txt`.

Setup: `buildSmall` synthetic characters, real `changeChar`/`characterFormatUpdate`, real store2 encoder, committer and residency over a memory backend, real `buildPortable` with a null table. `state` is `localState` with empty assets, inlays and sides. Stores, globalApi, database accessors and `readColdStorageItem` (its store2 branch restated) are mocked. One save pass ran before each "before" snapshot.

| Case | State | Differences |
|---|---|---|
| (a) resident, opened before | differs | `lastInteraction` |
| (b) resident, never formatted | differs | see defaults list; `lastInteraction` |
| (c1) store2 stub, never formatted | differs | same as (b) |
| (c2) store2 stub, formatted before | differs | `lastInteraction` |
| (d) stub opened a second time | differs | `lastInteraction` |
| (e) switch chat (test writes `chatPage=1`, the write `changeChatTo` makes, globalApi.svelte.ts:4032; `changeChatTo` itself not run) | differs | `chatPage` |
| (f1) never-formatted group, archived members | differs | unformatted member: defaults, no `lastInteraction`; formatted member: nothing; group: chat core `fmIndex`, core `characterActive`, `characterTalks`, `emotionImages`, `viewScreen`, `scripts` null -> `{customscript:[]}`, `lastInteraction` |
| (f2) formatted group, archived formatted members | differs | group `lastInteraction` only |
| (g) control, no action | same | none |

Defaults list in (b)/(c1)/(f1):
- Pure defaults: core `additionalData`, `backgroundCSS`, `backgroundHTML`, `depth_prompt`, `hfTTS`, `newGenData`, `ttsMode`, `voicevoxConfig`; every chat core `fmIndex` -1; lore `globalLore[0].bookVersion` 2.
- Time values: core `creation_date`, `lastInteraction`.
- Random values: none seen (the fixture has `chaId` and chat ids).
- Re-encoding of equal content (different oid, equal JSON): none seen in any case.

Not in the fixture, TRACED only. These are more than default filling:
- `postHistoryInstructions` is appended to the current chat's `note` and then nulled (characters.ts:1134-1138).
- Lore migration rewrites `content` and moves `activationPercent` into it (process/loreEntryMigration.ts:13-19).
- Random: chat `id` when missing, `chaId` when missing, a new "Chat 1" when `chats` is empty (characters.ts:1086-1111, 1193).
- `chatPage` out of range resets to 0 (1095).
- Selecting sets `supaMemory = true` on the character when the HypaV3 preset has `alwaysToggleOn` (stores.svelte.ts:221-227). This is a core change outside `characterFormatUpdate`.

## Q2 outside the shard entry
- RUN: only `manifest.shards` differed in every case. `fixed` was identical; entry ids, `al` and `il` were identical.
- INFERRED: asset and inlay buckets follow the referenced sets, which follow `al`/`il`, so they do not move. Sides are the seven stores in syncSides.ts:19-27; no opening write to them was found, but they were not searched exhaustively.
- UNCERTAIN: writes made by the mounted chat screen (CBS variables, triggers, plugin hooks, message ids). Settle with a PC run: copy the state, open a character in the real app, save, compare the entry.

## Q3 writers
Command: `grep -rnE "chatPage\s*(=[^=]|\+\+|--|\+=|-=)|lastInteraction\s*(=[^=]|\?\?=)" --include=*.ts --include=*.svelte src` without tests. This finds direct assignments only; object-literal writes (encoder, stub, legacy) and plugin `setDatabase` are outside it.

`lastInteraction` (live):
- Opening: characters.ts:1184 via `changeChar`; characters.ts:2271 (archived select); playgroundChat.ts:65.
- With a real message: process/index.svelte.ts:1379 (send); coldMemberRestore.ts:53 (member restored for a group turn).
- Neither: coldCharacter.ts:139 (restore keeps the newer of stub and unit); duplicate deletes it (characters.ts:98).

`chatPage`:
- Opening or switching: globalApi.svelte.ts:4032 (`changeChatTo`); chatShell/chatOpen.ts:70; characters.ts:1096; longText/previewSandbox.ts:132.
- With a list edit: `changeChatTo` callers in characters.ts:851-1029 and 1901-1912 (import, new, delete), cardUpdate.ts:435, duplicate characters.ts:92, legacy/faults.ts:250-259. The `chats` change is its own difference.

A send always also changes chat content, so ignoring the two entry fields does not hide a send.

## Q4 readers of state, under "view-only counts as unchanged while build.state differs"
| Reader | Effect |
|---|---|
| syncRun.ts:641 (`tableT` dirty) | Where the rule would go. A clean result makes `above`/`chose`/`unlinked` pull with no question (syncCases.ts:385-399). |
| syncRun.ts:676 pull `expect: base.state` | BREAKS: syncPull.ts:544 aborts "This PC changed since the pull was decided". It must pass the state actually built (`build.state`) once judged clean. |
| syncRun.ts:498, 757 (dirty in asks) | Must use the same judgement or the ask disagrees with the table. |
| syncPush.ts:509 (`unchanged`) | Would still publish if reached. |
| syncRun.ts:543, 784 `expect: build.state` | Self-consistent; no change. |
| syncPull.ts:602 `pre.state`; pullRecovery.ts:270 resumeStep | Self-consistent against a new build. An opening between them still drops the pending pull, which is then judged again. |
| pullRecovery.ts:245-253 | Compares manifest oids, not state. An opening after an interrupted commit can give the `neutral` question. Unchanged by this ticket unless it is widened. |
| fingerprint (syncCases.ts:525, `answerStands` ~553) | Keep the raw `build.state`. An opening between ask and Use answer re-asks (safe side). |
| pullCommit.ts:311-332 `baseStateAfter`; syncSupersede.ts:81; syncPush.ts:1422 `baseState` | Built from target or base values; unaffected. |
| repairOwnTip (syncPush.ts:1598-1624) | Does not read state; it re-seals base objects from this build. A view-only build no longer holds the base's shard and manifest, so if the folder lost them they count as `gone`. Today an "unchanged" PC can always re-seal them. |
| restoredSince (syncCases.ts:106; syncRun.ts:643) | Reads mark and table hits, not state. But `publishable` follows `dirty`, so a restore differing only in view data would raise no warning. |
| sweep | No state comparison found in `src-tauri/src/sync_folder` (grep `base_state|\.state\b`: only record storage and token checks). |

How to compare (INFERRED, not run): the record holds `base.manifestOid` (baseRecord.ts:105). `localState` of this build with `manifestOid` replaced by `base.manifestOid` equals `base.state` exactly when assets, inlays and sides are unchanged. The manifests can then be compared member by member; the base manifest and shards are folder objects read the way syncDiff.ts reads them. An unreadable or swept base object must count as changed.

## Q5 what a pull does with view data
- A pull takes the target's manifest whole: no `lastInteraction`/`chatPage` handling in pullTree.ts, pullWriteSet.ts or pullCommit.ts (grep, zero matches), and `baseStateAfter` is computed over the target manifest oid. So this PC's open chat and last-used times are replaced by the other PC's. With view-only treated as clean, that happens silently. INFERRED from those two facts; no pull was run.
- The only in-app list sorting by `lastInteraction` is the recent strip (chatShell/recentCharacters.ts:16, used at ShellSidebar.svelte:57), ties by list order. Plugins receive the value (plugins/lightCharacters.ts:92).
- Character order is `fixed.order` in the manifest; opening did not change it.
- After the pull's reload the last character is reopened with `keepInteraction` (lastCharacterRestore.ts:413), which still fills defaults, so a PC can turn dirty right after a pull if that character lacks them.

## Related existing rule
`ENTRY_NOT_COMPARED` (syncDiff.ts:27) already leaves `chatPage` and `lastInteraction` out of the shown differences. A pure view change therefore lists nothing in an ask; a default fill lists the character. It also excludes `al`, `il`, `chats`, `u`, `chaId`, so it is not usable as the equality rule.

## Load-bearing risks
- A rule that treats "defaults" as unchanged must match exactly what the format writes. `fmIndex` is also a person's choice (first-message swipe, DefaultChatScreen.svelte:1149), `creation_date` is a time, and two of the fills rewrite user text (note, lore content).
- Two PCs that each first-open the same unformatted character get different `creation_date` values.
- Consumers of the base closure (repair) assume a clean PC holds every base object.

## Decision needed from the plan (not decided here)
Whether #3051 covers default filling on first opening, or only `lastInteraction` and `chatPage`. MC-16960 says "Only opening a character no longer counts as a change", which the narrow form does not satisfy for never-formatted characters. UNCERTAIN how common those are in real data: `creation_date`, chat `fmIndex` and `newGenData` are filled by opening, but I did not check which import and creation paths already set them.

## Artifacts
`C:\Users\yoonc\AppData\Local\Temp\risu-b715\synccompare\scratch-size1\` (zz-size1.test.ts, vitest.scratch.config.mjs, out.txt, cache\).
