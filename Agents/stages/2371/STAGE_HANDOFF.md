# Stage handoff: #2371 HV-TTS-05 (interruptible ordered speech player)

PR: Closes #2371, Refs #2373. Branch `claude/hvplayer`. Plan: `PLAN.md` (r4, Gate 1 approved). Records: `Agents/mc/hvplayer.md` (MC-13920, MC-13921).

## What exists
- `src/ts/process/ttsPlayback.ts` (additive): shared output registry (`beginSharedOutput`, `releaseSharedOutput`, `beginOutputClip`, `stopClip`), per-clip `onRelease`; `beginClip` callers unchanged.
- `speech/playerModel.ts`: pure reducer (state, controls, completions, effects).
- `speech/player.ts`: driver `startSpeechSession(adapter, items, opts)` with `stop/pause/resume/skip/retry/snapshot/idle`, `resetSpeechPlayerForTest()`. Takes one approved adapter and an ordered list of `SpeechRequest`; nothing wired to chat, nothing persisted, no `.svelte`, no `en.ts` keys.
- Tests: `speech/tests/player*.test.ts`, `playerModel.table.test.ts`, `ttsPlayback.shared.test.ts`, `speechNodeLoad.test.ts` extended.

## For the next stages
- #2372 (HV-TTS-06) maps `segmentSpeech` output to the `SpeechRequest[]` and imports the player lazily; a session must start from a user gesture or the AudioContext may be suspended (UNVERIFIED on the Android WebView).
- Pause is sentence-boundary; Skip on a loading item is refused; Skip on a failed item lands paused.

## Leftovers
1. Live (async) input for early speech: HV-TTS-07.
2. Suspended AudioContext wake and Android audio-focus `interrupted` behaviour: device-unverified.
3. `DefaultChatScreen.ttsStop` cannot load in this worktree (wasm "Denied ID"); CI runs it.
4. Mutant MD6 was first reported surviving; Gate 2 showed it is not equivalent and a lifecycle onChange-Stop test now kills it.
5. Suites ttsKeyDestination and sendChatTts named in the plan match no test files; the PR body says so. Adapter-internal waits before the transport (`openaiClip` key resolver) are covered only by the player's start timeout.
6. `criticalContracts` in `.claude/workflow-policy.json` has no playback/cancel lifecycle entry.
