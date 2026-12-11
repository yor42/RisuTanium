# #1581 stage handoff: after S5 (Hybrid Home), 2026-12-11

## State
- Branch `claude/1581-s5`, PR body uses `Refs #1581` (S6, the Utility Home, follows; the issue stays open).
- Tier 2, Opus session. Gates: sizing (investigator), designer plan, Gate 1 opus-reviewer [REJECT] (test plan: a default-parameter change broke a suite outside every write set; no test pinned the route's creation-time read), revision 2, Gate 1 round 2 [EDITORIAL] (N1 to N4 applied), Gate 2 opus-reviewer (xhigh) [EDITORIAL] with E1 to E5 and E7 fixed in this PR, E6 a known limitation.
- Rulings: MC-10390 to MC-10399 in `Agents/mc/1581-s5.md`.

## Architecture decided in S5
- Built modes: `BUILT_HOME_MODES = ['rp','hybrid']`; the defaults of `resolveHomeMode` and `switcherEntries` stay Roleplay only (`ROLEPLAY_ONLY`). HomeShell and HomeModeSwitcher pass `availableHomeModes(BUILT_HOME_MODES, utilityVisible(page mode))`, so Hybrid is built only while Utility can run (MC-10397). A store2 boot sets the page mode before HomeShell mounts, so a remembered Hybrid paints Hybrid Home directly.
- HomeShell renders `HomeHybrid` for `mode === 'hybrid'` inside the same MainMenu frame (Realm, Community, announcement and the Utility row kept, MC-10393). The MainMenu Hybrid row is removed (MC-10394); the Utility row opens through `openUtilityScreen()`.
- Library route (MC-10391, MC-10399): a library request raised after this shell's creation (its counter read untracked at creation), or a Studio resume pending at creation, while the resolved mode is Hybrid and Roleplay is shown, sets `resumePending` and calls `switchHomeMode('rp')`; the new HomeRoleplay reveals the library through its resume effect. `switchHomeMode` stays the only writer of `lastHomeMode`; no boot, clamp, unavailable, hidden or init path writes it.
- Utility seams in `src/lib/Utility/hybridEntry.ts`: `startHybridConversation({workspaceId?, presetId?})` (always fresh, MC-10398: preparing refusal, target re-check through `hybridStartTargetExists`, `newUtilityConversation` with the existing discard confirm, `setUtilityMode('hybrid')`, chip applied, screen opened), `openHybridConversation(id)`, `openUtilityHistory()`, `openPersonaPresetEditor()`, `openUtilityScreen()`, one-shot `takeUtilityLanding()` read by UtilityScreen at creation. `WorkspacePicker.pick` delegates to `pickUtilityWorkspace` (src/lib/Utility/workspacePick.ts). Absent Utility lists read as empty.
- Hybrid Home (`HomeHybrid.svelte`, `homeHybrid.ts`): heading, New, 5 newest Hybrid conversations (read-only ones with the existing note), "All saved conversations", up to 4 workspace and 4 persona-preset chips, empty note with the create-persona-preset action, activity grid always shown (`HomeActivity.svelte`, shared with Roleplay), Playground button on non-phone bands. 8 new en.ts keys, all 7 locales.

## Next stage: S6 (Utility Home)
- Add 'utility' to `BUILT_HOME_MODES` and an `{:else if mode === 'utility'}` branch in HomeShell in the same change; `availableHomeModes` already filters by Utility availability. Ask the maintainer what the Utility Home shows (MC-10293).
- The library route currently routes from Hybrid only; S6 decides whether a request on the Utility Home routes the same way (MC-10391 says "another mode's Home", so the answer is likely yes).
- Siblings #1740/#1741 (Home mount): HomeShell changed only in the `built` derivation, the Hybrid branch and the library route. The activity grid now mounts from `HomeActivity.svelte` on both Homes, and on every Hybrid Home (empty profile included), so a per-cell first-render cost there is paid at first paint by Hybrid-remembered users.

## Known limitations (PR body)
- Theme packs can hide the recent rows and chips (`home-thread-*`, `home-quick-list`, `home-quick-start` are SAFE tier); `home-tasks-panel` is REACH.
- A pack setting `--home-mode-settle: 0ms`: DR-15 pins that a click after a drag-release switch is swallowed; the narrower mutant (re-arm at release only when nothing activated) is not observable because the drag-start arming already swallows that click.
- HomeGreeting's fixed title arms no timer, untested (harmless).
- PlusSheet's Utility item still sets `utilityOpen` directly; a stale landing cannot reach it while Hybrid Home exists only with Utility available.
- ko `utility.history.workspaceGone` still uses 작업 공간 (pre-existing).

## Device rows owed (Note 9, synthetic data only, device-runner subagent; Fold 7 never)
- MC-350: DV1 install the S5 build over a pre-S5 synthetic profile: Home is Roleplay, `lastHomeMode` absent after launch and after a library visit. DV2 tap Hybrid, force-stop, relaunch: Hybrid Home returns; counts of characters, conversations, workspaces and presets unchanged. DV3 drawer Characters on Hybrid: Roleplay with the library; relaunch: Roleplay. DV4 Back from a screen opened by New returns to Hybrid Home.
- Visual at phone width: V1 Hybrid Home layout (no horizontal scroll), V2 empty profile notes and the create action, V3 a read-only row, V4 pill switching and the drawer, V5 diagnostic cold start with Hybrid remembered (expect no Roleplay flash).

## Device results (run 1, 2026-12-11; folded in by S6)
Note 9 SM-N960N, lease s5-n9, device-tester subagent, synthetic profile (S5SynthA, S5SynthB, workspace S5WS, preset S5Preset), PRE build D9F72D79 then S5 build D220C6F6 (sourceRevision fb44228f2), both release-signed with the test key (debuggable=False). Evidence: `%TEMP%\risu-b715\1581-s5\device\run1\result.md` and its screenshots.
- DV1 PARTIAL: the S5 build installed over the PRE profile opens on Roleplay Home, and the library visit keeps Roleplay; counts unchanged (2 characters, 1 chat, 1 workspace, 1 preset). The persisted absence of `lastHomeMode` was NOT observed: the probe read the app data root, which the page's fs scope refuses (`src-tauri/capabilities/android.json` allows only named subfolders such as `$APPDATA/store2`). Owed to S6 through a store2 read.
- DV2 PASS on screen: tapping Hybrid shows Hybrid Home; force-stop and relaunch return to Hybrid Home; workspace count unchanged (persisted value not read, same probe failure).
- DV3 PASS on screen: drawer Character on Hybrid opens Roleplay with the library; relaunch opens Roleplay.
- DV4 PASS through the in-app Back button; hardware Back did not leave the Utility screen (filed as #1793, not S5's).
- V1 PASS: no horizontal scroll (scrollWidth 411 = clientWidth 411); aside stacks below the stage. Observation: S5Preset had no persona, so no persona chip appeared, as designed (MC-10396).
- V2 PASS: empty profile shows both empty notes and "Create a persona preset", which opens a new preset in the editor.
- V3 NOT RUN: no saved Hybrid conversation existed. Owed to S6 (needs a saved conversation with a mock model reply).
- V4 PASS: the pill offers Roleplay, Hybrid and Utility; drawer items Home, Character, Playground, Settings.
- V5 PASS (diagnostic): a cold start with Hybrid remembered showed a blank first frame, then Hybrid Home; Roleplay was never seen.
