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

## Next
- No further #1581 stage. Leftovers go to their own issues.
