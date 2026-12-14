# Stage handoff: #1682 stage 2 (module presets with the phone/PC default)

#1682 is #1661 T8, module and plugin management, shipped in four staged PRs (MC-11893). This file records stage 2; stage 1's record stays in `STAGE_HANDOFF.md`. The issue stays open, and the stage 2 PR says `Refs #1682`.

## Completed

- Stage 2 PR from branch `claude/modpreset` (base origin/main 56a0452c3).
- Plan: designer r1 to r3. Gate 1 round 1 [REJECT] (desktop restore relaunch re-applied the default; plan not self-contained), round 2 [REJECT] (macOS relaunch does not inherit the environment marker; no `.bin` import test), round 3 [EDITORIAL] (R3-E1..E5, carried as checklist C1-C5). A senior-advisor challenge ran before round 2 (proceed with five changes, all adopted).
- Gate 2 [EDITORIAL], first round: no substantive findings; 24 of 24 reviewer mutants killed across TypeScript, Rust and Kotlin. F1 (no note after a confirmed overwrite that changed nothing), F2 (empty-name message spoke of length) and F3 (two test-file format slips) are fixed in the PR. F4-F6 are known limitations below.
- Scratch evidence (not in the repository; hashes are not recorded): `%TEMP%\risu-b715\1682\s2\` holds the plans (`plan-s2-r1c.md`, `plan-s2-r2.md`, `plan-s2.md` = r3), `g1-verdict.md`, `advisor.md`, `g1r2-verdict.md`, `g1r3-verdict.md`, `impl-checklist.md`, `implA-report.md`, `implB1-report.md`, `implB2-report.md`, `implC-report.md`, `tr-report.md` and `g2-verdict.md`.

## Architectural decisions

- Maintainer rulings MC-12060..12069 in `Agents/mc/modpreset.md`, with an orchestrator-readings section after MC-12069 (no MC id: the block is full).
- Format: fork root field `risutaniumModulePresets` = `{ v: 1, presets: [{ name, modules }], defaultMobile?, defaultDesktop? }`, frozen v1, strict like `risutaniumPluginMeta`. Defaults name a preset; delete clears a matching default and rename follows it. The name rule reuses stage 1's alias rule; case-insensitive uniqueness is a writer rule, the reader checks exact uniqueness. Carried in `.bin` and the full `.rtb`; left out of the settings-only `.rtb`.
- Apply replaces `enabledModules` with the preset refs that some module matches by id or non-empty namespace, keeps missing refs in the preset and reports their count. Manual apply posts an Undo that refuses when the set changed since.
- Boot apply runs once per real launch in `loadData` after the boot repairs, skipped on a read-only page, and marks the boot write so it saves. Launch signal: a sessionStorage marker for page reloads; on desktop a one-shot marker file `risu-restart-marker` in the app cache directory written by Rust before each restart (10-minute bound, plus the environment marker as a second source), read by the `launch_was_restart` command; on Android `realLaunch` from launch options (a restored saved instance and a renderer-loss relaunch are not launches). Unknown = no apply.

## Changed files

New: `src/ts/process/modulePresets.ts`, `modulePresetUndo.ts`, `modulePresetLaunch.ts`, `src/ts/desktopRestart.ts`, `src/lib/Setting/Pages/Module/ModulePresetPanel.svelte`, `src-tauri/src/restart_marker.rs`, Android `LaunchKind.kt`, and tests under `src/ts/process/tests`, `src/ts/drive/tests`, `src/ts/storage/tests/store2`, `src/ts/tests`, `src/ts` (bootstrap), `src/lib/Setting/Pages/Module` and the Android unit tests.
Edited: `bootstrap.ts`, `android/launchOptions.ts`, `database.svelte.ts` (type line), `drive/rtb/settingsFields.ts`, `plugins/pluginMeta.ts` (comment), `ModuleSettings.svelte` (mount), `src-tauri/src/lib.rs`, `MainActivity.kt`, `PackSafeLaunch.kt`, `en.ts` and 7 locales, plus existing tests `launchOptions.test.ts`, `bootstrap.packSafeOrder.svelte.test.ts`, `PackSafeLaunchTest.kt`, `pluginMetaAllowedKeys.test.ts`.

## Test results

The PR's CI run is the full run.
- svelte-check: 0 errors over 11458 files (9 warnings, all in files this PR does not touch).
- Targeted vitest (orchestrator rerun): 27 changed, new and guard files, 390 tests green; panel, boot and parity files rerun after the Gate 2 fixes.
- `cargo test --lib restart_marker`: 12 of 12 (orchestrator rerun). Kotlin `LaunchKindTest` 8 of 8 and `PackSafeLaunchTest` 12 of 12 on JDK 17 (implementer and Gate 2).
- Mutants: implementers killed 25 (track A), 12 Rust and 8 Kotlin (track B1), 13 (track B2) and 5 (track C); Gate 2 killed 24 of 24 of its own.
- Not run: an APK or desktop build, and device rows.

## Known limitations

- A module re-imported from a file gets a new id; without a namespace a preset does not recognise it (MC-12069).
- On a shared server profile the last device to start sets the shared module list (MC-12067).
- macOS: when the marker file cannot be written, or a window close races the restart, the PC default applies over a restored set. The runtime's own page reload after a WebContent process ends relies on sessionStorage surviving (not observed, no Mac).
- A valid marker whose removal fails can skip the default again within its 10-minute bound.
- On Linux and macOS the start that installs an update applies no default.
- Gate 2 F4: some test titles overstate (the "keeps a hand change" test proves the marker stops a re-apply; "byte-equal" guards use deep equality). F5: the panel sits under the page heading, not between the list and the button row as planned (collapsed by default). F6: in Kotlin, a read of the renderer-loss flag that throws counts as pending on every start; practically unreachable.
- Gate 1 round 1 F3 and MC-12069: on Android only a restored saved instance skips the default; reboot, force-stop and Back-quit then Recents are launches.

## Unresolved

- Device rows: Note 9, background kill then Recents (no apply) against force-stop then icon (apply), Back-quit then Recents and reboot; a desktop restore on Windows (no apply after relaunch). Need an APK or desktop build.
- Orphan workflow registrations never dispatched: `m1682-s2-advisor`, `m1682-s2-adv`.

## Next stage (stage 3: persona module sets)

Start only after the maintainer is asked (MC-3621, MC-3622), from fresh origin/main once this PR merges.
Authority: MC-11890 (persona sets fall back to the selected persona in unbound chats), MC-11893, sizing `%TEMP%\risu-b715\1682\sizing.md` sections Q1, Q2 and Q8(a).
Expected shape: a new fork field mapping persona to module ids, fed into `referencedModuleIds` (`src/ts/process/moduleRefs.ts`) and every caller of the module-ref rule, including residency and module put-back so a persona-set module is never unloaded while in use; persona editor UI; deleted-persona prune. Decide the frozen format the same way as stages 1 and 2, and settle whether a persona set adds to or replaces the global enabled set. Tier 2, critical (module selection and unload contract); designer, Gate 1 opus-reviewer, senior-advisor, Gate 2 opus-reviewer.
