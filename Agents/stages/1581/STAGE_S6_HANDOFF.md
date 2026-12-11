# #1581 stage handoff: after S6 (Utility Home), 2026-12-11

## State
- Branch `claude/1581-s6` off origin/main 09c0e6e0f. S6 is the last stage (MC-10635); the PR body closes #1581.
- Tier 2, Opus session. Gates:
  - Sizing (investigator), designer plan.
  - Gate 1 round 1 [REJECT]: a holder released through `onDestroy` leaks, because `onDestroy` is a deferred user effect in Svelte 5.57.3.
  - Revision 2, then Gate 1 round 2 [ACCEPT].
  - Gate 2 opus-reviewer round 1 [REJECT]: no test showed the run card inside the Utility Home, and two labels were editorial.
  - Remediation, then Gate 2 round 2 [ACCEPT] with no findings.
- Both critical contracts were verified at Gate 2: `switchHomeMode` stays the only writer of `lastHomeMode`, and the Utility question-holder lifetime is correct.
- Rulings: MC-10630 to MC-10639 in `Agents/mc/1581-s6.md`, plus one unnumbered relayed lane A ruling on standing CDP use.

## Architecture decided in S6
- `BUILT_HOME_MODES = ['rp','hybrid','utility']`. HomeShell renders `HomeUtility` for 'utility'. The pill now switches Home for every mode, so the switcher's open-screen branch is unreachable but kept as the generic mechanism. The MainMenu Utility row is removed (MC-10637); the plus-sheet item stays.
- Utility Home (`HomeUtility.svelte`, a markup fork of HomeHybrid) has these parts:
  - heading and New Utility conversation;
  - the 5 newest Utility conversations, via `recentModeRows(…, 'utility')`;
  - workspace chips and task-preset chips (the first 4 presets, persona ones included);
  - an empty note with "Create a task preset" (`openTaskPresetEditor`, the 'newPreset' landing in Utility mode);
  - the activity grid, the Playground button on non-phone bands, and the run card.
- Seams: `startHomeConversation(mode, target)` and `homeStartTargetExists(mode, target)`, where a persona is required only for Hybrid. `startHybridConversation` and `startUtilityConversation` are thin wrappers. `openHomeConversation(id)` is mode-agnostic.
- Run card (`HomeRunCard.svelte`): loads the engine lazily through `import()`, so Home's static closure stays engine-free.
  - Shown only when the open conversation's mode is 'utility' and it has a run id, is preparing or is compacting.
  - Status: Compacting, Preparing or Working. It also shows the name of the latest tool step, as text.
  - Title: the saved record's title, or "Untitled".
  - Tapping it reopens the screen. Stop shows whenever `runId !== null` (compaction included) and calls `stopUtility`, the same call as the screen.
- Questions over Home (MC-10639) live in `src/ts/process/utility/utilityPromptHost.ts`, an engine-free registry where the newest holder wins.
  - The engine resolves its prompts at call time. A `setUtilityPrompts` override wins (test seam), then the newest holder, then the declining default.
  - `holdUtilityQuestions(confirm)` (`src/lib/Utility/utilityQuestions.svelte.ts`) holds inside an untracked `$effect.pre` and releases in its teardown. UtilityScreen and HomeShell both call it at creation.
  - Svelte creates the incoming `{#if}` branch before destroying the outgoing one, so the swap always has a holder. In chat and Playground nothing holds, so questions are still answered No.
- Theme: `home-run-card` and `home-run-status` were added to HOME_PART_NAMES and `home-utility-text` removed. The registries already listed the run parts. sharedTokenConsumers pins were updated.
- 6 new en.ts keys (`homeUtility*`) in all 7 locales.

## Known limitations (PR body)
- A theme pack can hide the run card's title and step lines (SAFE tier). The card and Stop are REACH.
- `homeLinkUtilityTitle` and `homeLinkUtilityDescription` are dead keys, reported and not deleted (#1048 policy).
- A saved record of an unknown mode appears in no Home list.
- S5 limitations carry over: PlusSheet sets `utilityOpen` directly; the `--home-mode-settle: 0ms` swallow.
- U11 finds the card anywhere in the shell root, not only inside the Utility Home container (Gate 2 r2 observation).
- `packBase.svelte.test.ts` fails locally because `@tailwindcss/oxide` is missing behind the junction; it fails the same way on base. CI covers it.

## Device rows (Note 9, synthetic data only, one device-tester per run, never the Fold 7)
- Owed from S5:
  - DV1: the persisted absence of `lastHomeMode`, read through CDP `plugin:fs` read_dir and read_file on `$APPDATA/store2` (baseDir 14), counting `lastHomeMode` only in config-unit frames (type byte 11, uncompressed JSON).
  - V3: a read-only Hybrid row; needs a saved Hybrid conversation with a mock model reply.
- S6 rows:
  - Utility Home layout at phone width.
  - Run card live with Stop (mock model, slow stream or tool call).
  - The cap question over Home.
  - Pill switching and the remembered Utility on a cold start.
  - The library route from Utility.
  - The Utility row gone.
- Results are recorded on the PR when run. A row that cannot run becomes a follow-up issue (MC-10635).

## Device results (2026-12-11 and 2026-12-12, after PR #1841 merged)
- Setup: Note 9 SM-N960N `29f3cde9193f7ece` under note9 leases `s6-n9` (run 1) and `s6-n9b` (run 2, controller lease log), one device-tester per run.
  - Builds: the release APK of 2118c4982 (unsigned SHA-256 3C66D463…C9411), installed over a pre-S5 profile (the S5 PRE APK of 217067de4, SHA-256 D9F72D79…A74A8), both re-signed with the test key.
  - Data: synthetic only. The mock model ran on the PC at 127.0.0.1:6250 through an adb reverse.
  - Reports: `%TEMP%\risu-b715\1581-s6\device\run1\result.md` and `run2\result.md` (local scratch). The reset helper ended both runs with the baseline equal and the lease released.
- Controller device claims:
  - S5 DV1 on screen and counts: **pass**. After the upgrade Home is Roleplay, and the characters and their chats are unchanged.
  - S5 DV1 persisted absence: **inconclusive**, follow-up #1859. On Android the page's fs gate (`src-tauri/src/fs_guard.rs`) refuses every store2 read by design: `read_file` is not an allowed command, and `open` accepts only another app's `content://` link. So no page-side probe can read the field.
  - S5 V3 read-only Hybrid row: **pass**. After its workspace was deleted, the row shows "Its workspace was deleted, so it can only be opened to read.", and opening it shows the read-only note. The composer itself was not disabled (Send was disabled only while it was empty; sending text was not tried). The Hybrid Home offered no "Create a persona preset" (its quick start listed the task preset under persona presets); the persona was set on that preset.
  - S6 U1 empty Utility Home: **pass**. It shows the heading, both empty notes and "Create a task preset", with no sideways scroll (411/411). The button opens the new task-preset editor. The chips list workspaces and task presets.
  - S6 U2 pill and the Utility row: **pass**. The pill offers Roleplay, Hybrid and Utility; the menu lists Home, Character, Playground and Settings, with no Utility row.
  - S6 U3 remembered Utility: **pass**. A cold start goes blank, then the splash, then Utility Home, with no Roleplay frame in run 1's five samples; run 2 showed Utility Home after the relaunch (one screenshot).
  - S6 U4 library route: **pass**. The menu's Character entry on Utility Home switches to Roleplay with the character list.
  - S6 U5 run card: **pass** (run 2; in run 1 the replies finished in seconds and no card was seen).
    - During a 30 s mock delay the card read "hello / Reply in progress / Stop". Open showed the waiting conversation, and the card was gone once the reply arrived.
    - Stop removed the card within 2 s, and the conversation shows "(stopped)". This is the UI stop: the mock still answered 30 s after the send, and it logs no connection close, so whether the HTTP request itself was cancelled was not observed.
    - The Preparing status was never seen: no card at 147 ms after Back, "Reply in progress" at 208 ms.
- Not run: the cap question over Home mid-run (MC-10639) needs a multi-round tool run past a cap. Follow-up #1860; unit tests cover the holder.
- Observed, not S6: the hardware Back key did nothing on the Utility screen in the S6 build, and in a chat on the pre-S5 build (#1793; its fix #1820 is not in this build). With Custom API the app sends `stream: false`, so a mock reply finishes in seconds unless the mock delays it.

## Next
- No further #1581 stage. Leftovers have their own issues: #1859, #1860.
