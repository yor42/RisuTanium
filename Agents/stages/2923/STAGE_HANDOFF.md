# Stage handoff: 2923 (HV-TTS-07, speak early while an answer streams)

- **Deliverable:** PR `claude/hvearly`, Tier 2, closes #2923 (tracker #2373). Plan: `PLAN.md` beside this file; its last section corrects three statements.
- **Decisions:** MC-16460 to MC-16467 in `Agents/mc/hvearly.md`. The part of MC-16460 about chats with tools, and MC-16461, are scope cuts and do not bind a later ticket.

## How it works

- The stream reader is untouched. `utilityConversation.svelte.ts` emits one `streaming` event that carries a `read()` function, then exactly one `final` or `ended`. The speech side polls `read()` every 250 ms.
- `typedThoughts.ts` names the provider routes whose thoughts are always marked. Every other route is read only after the reply finishes.
- `speech/earlyRead.ts` cuts the text into sentences and feeds an open player session (`openSpeechSession`: append, close, withdraw, begun).
- `readAloudState.svelte.ts` owns the reading. `endAuto(cause)` is the only way out, and `outcome` remembers a reply that must not be read again.
- The setting is the level `streaming`, which was already valid in `consent/voice-profiles.json`. There is no format change and no migration.
- Read aloud under a reply leaves thoughts out (MC-16467).

## Tests and gates

- Gate 1: two rejects, then [EDITORIAL]. Gate 2: round 1 [REJECT] (a tap on Stop moved focus into the composer), round 2 [EDITORIAL]; its two text corrections are applied.
- New suites: `earlyRead`, `player.open`, `playerModel.open` (in `speech/tests`), `typedThoughts`, `speechLazyGraph` and `UtilityScreen.earlyRead`. The reviewers and coders ran targeted suites and mutants.
- `pnpm check`, the full suite and the build ran only in the PR's CI: this PC did not have the 14 GB free that a local run needs while the job waited.

## Open

- Device rows, not run (Note 9 lease, synthetic local server): D1 a device voice speaks during a streamed reply, and one 250 ms pass stays under about 25 ms; D2 a server voice does the same; D3 hiding the app during early device speech stops it with no notice; D4 tapping Stop during streaming stops the reading and does not open the keyboard.
- Follow-ups: #2936 (DeepSeek), #2992 (streaming for chats that offer tools).
- Known limitations: listed in the PR body.

## For the next tickets

- **#2924:** ownership is `early` plus one live entry in `readAloudState`, and `outcome` answers "has this reply been dealt with". Moving to another surface needs its own cause in `endAuto`, and a shared speaker needs that same fact across surfaces. The events carry replies from the `hybrid` surface only: widen that check in `utilityConversation` and decide which surface answers `streaming`. Hand the reader over instead of starting a new one, or heard text is requested again.
- **#2925:** `running` also covers "waiting for more text", so it is no signal that sound is playing. `begun()` counts items handed to playback, not sound. Send a first-audible signal from the driver, next to the point where `playing` is sent, and add an idle state for an open session.
- **#2936 (DeepSeek):** add one allowed pair, a rule for its `endpoint`, and its name in the help text `levelStreamingHelp`.
