# Findings 2026-12-16: upstream's 7 new commits over origin/main (#2116)

Findings only. Nothing merged, no application code changed, no port ticket filed. Base: origin/main `185d76edb`; upstream/main `a82c63f72` (fetched 2026-12-16); merge-base `b50f29ab6` (the last merged upstream commit, `Agents/Upstream-Merges.md`, 2026-12-12 section). Evidence: `git rev-list --count origin/main..upstream/main` (7), `git log --first-parent b50f29ab6..upstream/main`, `git diff b50f29ab6 upstream/main` and `git apply --check` of each file's hunks against this worktree, plus source reads of both trees. Ticket: #2116. Refs only; no closing keyword.

**Rule (MC-2341, MC-2976, MC-4470):** new upstream commits are handled as a triage ticket, then port PRs, then a `git merge -s ours` PR merged with a merge commit and recorded in `Agents/Upstream-Merges.md`, so `git rev-list --count HEAD..upstream/main` stays 0.

## The real range

7 commits by `git log`, three merge units by `git log --first-parent b50f29ab6..upstream/main`. The list in the brief matches.

| Unit (first-parent) | Contains | Net effect |
|---|---|---|
| `a82c63f72` fix: restore mobile sidebar drag and drop (#1621) | `7b32f6ff5` (touches only `src/ts/polyfill.ts`), its revert `915a3a676`, and `9bc3fa0bf` | The pair nets zero: `git diff --stat b50f29ab6 upstream/main -- src/ts/polyfill.ts` is empty. The real change is `9bc3fa0bf`: new `src/ts/gui/sidebarTouchDrag.ts` (+ test), 3 lines in `Sidebar.svelte`, 15 in `SidebarAvatar.svelte`. |
| `baef675ec` feat: add Kimi K3 preserved thinking flag (#1561) | `6980c5f4d` (the PR branch commit of the same feature) | Not a second feature: applying both would register the flag twice. Use the merge unit only. |
| `cc6fde1b3` fix(save): stop rebuilding loadouts, plugins and plugin storage on every save | itself (authored 2026-11-08) | 3 lines in `src/ts/globalApi.svelte.ts` `saveDb`. A separate change that rides in between the two feature merges. |

Net diff `b50f29ab6..upstream/main`: 10 files, 476 insertions, 6 deletions (the other 5 files are the Kimi UI, types and request sites).

## Summary

| Commit | Subject | Classification | Evidence (fork) | Evidence (upstream) | Port ticket or reason | Risk (MC-2746) |
|---|---|---|---|---|---|---|
| `a82c63f72`, `9bc3fa0bf`, `7b32f6ff5` + `915a3a676` | Mobile sidebar touch drag; polyfill init change and its revert | **NOT APPLICABLE** | The fork replaced the draggable avatar list: `Sidebar.svelte` mounts `<SidebarRail>` (`Sidebar.svelte:424`) and has no `draggable`, `ondragstart` or `avatarDragStart`; the rail runs its own pointer machine `railDrag.ts` (long press `LONG_PRESS_MS`, `TOUCH_SLOP_PX`, mouse/touch/pen) with `touch-action: pan-y` (`SidebarRail.svelte:1055`). `RISU_SIDEBAR_DRAG_TYPE` (imported by upstream's `Sidebar.svelte`) does not exist anywhere in the fork's `src`; the fork's `dragTypes.ts` has no such constant. `SidebarAvatar.svelte:131` already has `draggable="false"` on its image. | `Sidebar.svelte:565,729` (`draggable="true"` + `use:sidebarTouchDrag` on avatar and folder rows); `sidebarTouchDrag.ts` synthesizes `DragEvent`s into those rows' HTML5 drag handlers and calls `stopPropagation` so the global polyfill does not start a second drag; `SidebarAvatar.svelte` adds a coarse-pointer style. `polyfill.ts` is not in the net diff. | Skip. The code it fixes does not exist in the fork. Nothing to adopt, so no ticket. | None. |
| `baef675ec`, `6980c5f4d` | Kimi K3 preserved thinking flag (`LLMFlags.kimiK3PreservedThinking = 28`) | **PORT** at fork number 1001 (maintainer ruling `MC-12260`, option B) | The flag number 28 is taken: `src/ts/model/types.ts:32` has `claudeThinkingAlwaysOn: 28` (added by `1b66e8290`, #2076, 2026-12-14), and `claudeMidSystem` sits at 1000 (`types.ts:33`, `customFlagBlocks.ts:42`). The two request sites are identical to upstream's old text: `openAI/requests.ts:166` (`deepSeekThinkingInput` and last message only) and `:1088-1089` (`shouldPassDeepSeekReasoning`). Flag buttons come from `CUSTOM_FLAG_ROWS` (`customFlagBlocks.ts`, rendered by `BotSettings.svelte:728` and `StudioPresetCustomFlags.svelte`) and the classic list in `CustomModelFields.svelte:95-119`. | `types.ts:32` `kimiK3PreservedThinking: 28`; `requests.ts` two sites become "preserve reasoning on every assistant turn when the flag is set, else last turn only for `deepSeekThinkingInput`"; one button in `BotSettings.svelte` and `CustomModelsSettings.svelte`; 110 test lines in `requests.responses.test.ts`. No catalog model entry is added: the flag is user-set on a custom model. | Port ticket #2118: **Port upstream Kimi K3 preserved-thinking flag at fork number 1001 (from #2116 triage)**. Touches `types.ts` (new `kimiK3PreservedThinking: 1001`; `claudeThinkingAlwaysOn` stays 28), `customFlagBlocks.ts` (a `CUSTOM_FLAG_ROWS` row `{ name, flag: 1001 }`; `customFlagBlocks.test.ts` needs `GOLDEN_ROWS` and `CLICK_GOLDEN` extended with the new row, while its no-button pin `[5, 11, 25, 26, 27, 28]` stays; `BotSettings.customFlags.svelte.test.ts` pins every row and its click goldens (`empty`, `dupes`, and the rest) and needs the new row too), `CustomModelFields.svelte`, `openAI/requests.ts` (2 hunks apply cleanly) and the responses test (applies cleanly). No locale key: flag button labels come from the flag name. | Tier 1 with an `opus-reviewer` Gate 2: the persisted flag number is a format contract (maintainer ruling `MC-12260`). |
| `cc6fde1b3` | Clear `loadouts`, `plugins`, `pluginCustomStorage` tracker flags after each save | **ALREADY COVERED** (and the upstream hunk does not apply) | The fork's `saveDb` is a dispatcher (`globalApi.svelte.ts:1640-1655`); the loop is `saveDbStore2` (`:1334`) with `runStore2SaveLoop`. `takeStore2Snapshot` copies all five flags into `toSave` (`saveLoop.ts:454-458`) and clears all five, `botPreset`, `modules`, `loadouts`, `plugins`, `pluginCustomStorage` (`saveLoop.ts:478-483`). A skipped or failed pass folds all five back with `||=` (`mergeUnsavedChanges`, `globalApi.svelte.ts:1136-1140`). The effects that set them are `dbChangeEffects.svelte.ts:308-321`; the initial tracker is `globalApi.svelte.ts:1360-1368`. The bug upstream fixed (stuck-true flags making every save rebuild those blocks) also cannot cost a write here: every pass encodes the fixed group (loadouts, presets, plugins, plugin storage, config, lists) and compares it by digest, so an unchanged block is not written (`saveEncoder.ts:25-31`). | `globalApi.svelte.ts:460-465` in upstream's block-profile `saveDb` (the fork no longer has that loop; `git apply --check` fails on that hunk). | No port. Optional guard: whether `saveLoop.test.ts` pins all five clears after a snapshot was not checked in this triage. | None (already correct). |

## cc6fde1b3 in detail (the save path)

Is the upstream change relevant? Only as a statement of an invariant the fork already keeps.

- **What upstream fixed.** Upstream's `saveDb` clears `changeTracker.botPreset` and `.modules` after copying the tracker but did not clear `loadouts`, `plugins` and `pluginCustomStorage`. Once set they stayed true, so each later save restringified, gzipped and rewrote those blocks (`risuSaveCache`).
- **What the fork has instead.** The block-profile save loop is gone; `saveDb` dispatches to the active store2 save (`globalApi.svelte.ts:1640-1655`) and the loop lives in `src/ts/storage/store2/saveLoop.ts`. The five flags are cleared together in `takeStore2Snapshot` before the first await (`saveLoop.ts:478-483`), and restored together by `mergeUnsavedChanges` (`globalApi.svelte.ts:1136-1140`) when a pass folds back. The fork's equivalent of upstream's `restoreDirty` already covers all five.
- **What corresponds to "loadouts, plugins and plugin storage".** The fork's tracker fields `loadouts`, `plugins`, `pluginCustomStorage` (the same names, `toSaveType`). They are advisory in the fork: `saveEncoder.ts:25-31` says every pass encodes the fixed group and compares by digest, so a mutation needs no mark and an unmarked unchanged block is not written. Only characters and modules are the carried part.
- **Plugin import markers and fork root fields.** `risutaniumCharMeta` (including `imports`, `characterMeta.ts:31,44`) is a fork root field. It is not one of the five flags. It is watched by the generic top-level effect (`dbChangeEffects.svelte.ts:323-338`, every top-level DB key except `characters`, `botPresets`, `modules`, `loadouts`, `plugins`, `pluginCustomStorage`) and written through the fixed group. The upstream change does not touch that path, and a port would not either.
- **Critical contract.** A "port" would be nothing, so it touches none of: format, durability or commit order, dirty-tracking dependencies. The only critical-contract observation is a positive one: the fork's dirty tracking already retains the three dependencies (the marks, the snapshot clear and the fold-back each name all five).
- **Not changed by this triage:** no reproducer was run; the claim rests on source reads (`saveLoop.ts`, `globalApi.svelte.ts`, `dbChangeEffects.svelte.ts`, `saveEncoder.ts`).

## Kimi flag number: the decision

`LLMFlags` values are persisted as numbers: `db.customFlags` (`database.svelte.ts:1277`) and each custom model's `flags` (`:1358`) are `LLMFlags[]` lists that travel in the `.bin` and in `.rtb`. Number meaning is therefore part of the upstream compatibility contract (MC-175, MC-223).

| | Upstream | Fork |
|---|---|---|
| 27 | `claudeThinkingOnByDefault` | `claudeThinkingOnByDefault` |
| **28** | **`kimiK3PreservedThinking`** | **`claudeThinkingAlwaysOn`** (since #2076, `1b66e8290`) |
| 1000 | none | `claudeMidSystem` (the fork's own range) |

Consequences today, before any port:

- An upstream `.bin` whose custom flags hold Kimi's 28 is read by the fork as `claudeThinkingAlwaysOn`. The fork has no button for it (`NO_CUSTOM_FLAG_BUTTONS`, `customFlagBlocks.ts:52`), so the entry is kept as an unknown entry and written back unchanged (lossless), but it means "thinking always on" in `request/anthropic.ts:406` for a custom Anthropic-format model.
- Nothing of the fork's own uses 28 in stored data: `claudeThinkingAlwaysOn` is set only through built-in provider flag lists (`providers/anthropic.ts:18,37,56,74`) and the runtime-built added models (`addedModelsData.ts:461`), and the UI has no button for it. No stored copy was found in the database types, but this was not checked against a real profile, and the `.rtb`/`.bin` flag mappers were grep-checked only.

Options:

- **A (recommended by this triage, not taken).** Port Kimi at upstream's number 28 and move the fork's `claudeThinkingAlwaysOn` to a fork-range number (for example 1001, next to `claudeMidSystem`'s 1000). Upstream numbers keep their upstream meaning in both directions, and the fork's own flag moves where no stored data points at it. Cost: Tier 2 (a persisted-number change), `opus-reviewer` Gate 2, a test that the old 28 now reads as Kimi. It also means the fork's 0.1.2 build, if it includes #2076, would ship 28 as `claudeThinkingAlwaysOn` first; renumbering after release is still safe only if the "no stored copy" claim holds, so verify it against a profile before the renumber.
- **B.** Port Kimi under a fork-range number (1001) and leave 28 alone. Cheaper (Tier 1), but an upstream `.bin` with Kimi's 28 stays misread as `claudeThinkingAlwaysOn`, and a fork-exported 1001 would be an unknown number upstream.
- **C.** Skip Kimi. The flag is opt-in per custom model and the fork does not catalog Kimi K3; users of that model lose preserved reasoning across turns.

**Ruling (2026-12-16, `MC-12260`): option B.** Kimi is ported at 1001, `claudeThinkingAlwaysOn` stays at 28, no renumber and no migration. Accepted consequence: an upstream `.bin` carrying Kimi's 28 on a custom model reads as `claudeThinkingAlwaysOn` on the fork; a fork export carries 1001 for Kimi, which upstream ignores. Options A and C are not taken.

## Version suffix

No. The upstream range does not touch `appSubVer` (`src/ts/storage/database.svelte.ts:60`, fork `'up2026.10.295'`), `version.json` (`0.1.2-up2026.10.295`), `package.json` or `src-tauri/**`: `git diff --stat b50f29ab6 upstream/main -- version.json package.json src-tauri src/ts/storage/database.svelte.ts src/ts/polyfill.ts` is empty. The previous merge's "Next merge" notes apply unchanged: leave the suffix alone, no `cargo update -w` (no `Cargo.toml` change), no `.gitignore` conflict, and run `node util/checkVersionAgreement.mjs` anyway as a sanity check.

## Proposed triage issue body and port tickets

Triage issue: filed as **#2116** (labels `post-0.1.1`, `area:tooling`). Its body is the summary above plus the rule.

Port tickets (not filed here):

1. **#2118 Port upstream Kimi K3 preserved-thinking flag at fork number 1001 (from #2116 triage)**: filed after the ruling. Scope: see the Kimi row. Tests needed: 28 and 1001 are distinct and pinned (`kimiK3PreservedThinking` 1001, `claudeThinkingAlwaysOn` 28); the export/import round trip keeps both numbers on a custom model; both request sites preserve reasoning with the flag.
2. No ticket for the sidebar commits (NOT APPLICABLE) or `cc6fde1b3` (ALREADY COVERED). Optional follow-up only if wanted: a guard test that `takeStore2Snapshot` clears all five flags (label `area:tests`, `size:tiny`).

## The `git merge -s ours` plan

Range recorded: `git log --first-parent b50f29ab6..a82c63f72`: `a82c63f72`, `baef675ec`, `cc6fde1b3`, 7 commits in all. Steps, **only after the Kimi port PR (#2118) has merged** (the merge records the port as done):

1. From a fresh worktree on a branch off `origin/main`: `git fetch upstream main`.
2. Check the range: `git log --first-parent b50f29ab6..upstream/main`. If anything newer than `a82c63f72` has appeared, it is untriaged: do not absorb it, triage it first (a new triage ticket). Merge the triaged sha, not the moving ref.
3. `git merge -s ours --no-ff a82c63f72 -m "Merge upstream a82c63f72 (triage #2116)"`. The tree is unchanged (`git diff --stat HEAD~1 HEAD` empty).
4. Docs commit: add the dated section to `Agents/Upstream-Merges.md` with the disposition table (`a82c63f72` group: NOT APPLICABLE; `baef675ec`/`6980c5f4d`: PORTED at 1001 with the port PR number (`MC-12260`); `cc6fde1b3`: ALREADY COVERED), a persistence line (Kimi is stored as 1001; an upstream 28 on a custom model reads as `claudeThinkingAlwaysOn`, `MC-12260`), follow-ups and the next-merge recipe `git log --first-parent a82c63f72..upstream/main`.
5. `node util/checkVersionAgreement.mjs` (expected to pass, suffix unchanged).
6. Open the PR and merge it with a **merge commit**, never squash, so `a82c63f72` stays a parent. Then `git rev-list --count HEAD..upstream/main` must print 0.

Timing: lane A holds all merges until the maintainer's 0.1.2 release dispatch has taken its commit. An `-s ours` merge changes no file, but main moves, so it waits with the rest; the port PR for Kimi is the part that can change the release tree and should be decided before the dispatch if the maintainer wants it in 0.1.2.

## Review

Triage by the orchestrator reading both trees directly (small range). One independent source check of every classification and of the flag-number clash: see the Gate 2 record in the PR.
