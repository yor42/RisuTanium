# Stage handoff: #2372 HV-TTS-06 (speak completed foreground Hybrid answers)

PR: Closes #2372, Refs #2150. Branch `claude/hvspeak`. Plan: `PLAN.md` (r1, Gate 1 approved with editorial notes). Records: `Agents/mc/hvspeak.md` (MC-14180..14184). Gate 2: opus-reviewer, EDITORIAL.

## What exists
- `utilityConversation.svelte.ts`: `subscribeFinalReplies`, final/cancel events, epoch, `surface` option on `sendUtility`/`continueUtility`. The final event fires once after `persistSettled`, `keepAlive.settled` and `keepAlive.finish`, is never awaited and cannot throw out. U imports no speech module.
- `speech/autoRead.ts` (`prepareAutoReading`): opt-in gate on the raw binding, `resolveVoice` with trigger `auto`, per-sentence `SpeechRequest[]`, no whole-message request.
- `readAloudState.svelte.ts`: owns manual and auto slots; `attachAutoReading` (refcounted), `stopAuto`, notices through the existing per-reply row.
- `UtilityScreen.svelte` attaches and passes `{ surface: 'hybrid' }`; Quick Chat passes none and never speaks.
- Voice section: "After each reply" in Read replies (Quick Chat select unchanged); `utility.voice.levelAfterReply` in all 8 locales.

## Verification
Targeted suites (`src/ts/process/utility`, `src/lib/Utility`, `src/lib/Manager`, `src/lib/QuickChat`, `src/lang`): 331 files, 6722 tests pass. svelte-check 0 errors (Gate 2 run; session run recorded in the PR). Mutants are in the reports; M7 equivalent.

## Leftovers
1. Device rows owed (Note 9, not run): Web Speech and AudioContext after a send gesture; audio while the app is hidden; bar Stop during auto.
2. Slash-skill send `surface` wiring has no test (needs a workspace and skills mock).
3. T8 has no approval-state assertion (no accessor); no mid-run save-stop test.
4. The bar shows "reading" at once because the player reports running at start; a first-audible signal needs a player change.
5. Quick Chat auto speech and an app-wide listener: HV-TTS-08. Early speech: HV-TTS-07. Metered grouping, Pause/Retry/Skip UI for auto, moving manual Read aloud onto the player (MC-13911): later tickets under #2373.
6. `criticalContracts` in the workflow policy has no playback lifecycle entry.
