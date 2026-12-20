### MC-13920 — Ticket 2371 (HV-TTS-05), 2026-12-20: speech player behaviour rulings (Pause, Skip, suspended audio, failed Skip, input form)

- Tag: decisions (maintainer answers via the ask tool). Date: 2026-12-20. Sweep ref: none.
- Source: ticket session for #2371, AskUserQuestion answers during Gate 1 sizing; plan `Agents/stages/2371/PLAN.md` (r4).
- Alternatives rejected: freezing cloud clips mid-word with `AudioContext.suspend` while device voices finish the sentence; aborting a still-loading item on Skip (a paid request may still bill); discarding the decoded clip when the audio context cannot wake (forces a new paid request on Retry); Skip on a failed item that immediately requests and plays the next sentence; an async live input feed in this ticket.
- Related: `MC-13850`..`MC-13854`, `MC-13880`..`MC-13884`, `MC-204`, `MC-175`; tracker #2373.

**What was decided (maintainer).**
1. Pause acts at the sentence boundary for every adapter: the current sentence finishes, nothing new is submitted, at most one prefetched clip is kept.
2. Skip while the current item is still loading (nothing audible) is refused; the request completes and the sentence plays.
3. A suspended AudioContext that a bounded `resume()` cannot wake fails as `unavailable` at that index and keeps the decoded clip, so an explicit Retry or Resume replays it with no new request.
4. Skip on a failed item moves to the next index in the paused state; the user presses Resume to continue.
5. The player takes an ordered list of requests only. Live feeding while playing is deferred to HV-TTS-07.

### MC-13921 — Ticket 2371 (HV-TTS-05), 2026-12-20: gate history and routing notes

- Tag: process. Date: 2026-12-20. Sweep ref: none.
- Source: this ticket session; reports under `%TEMP%` (`hvplayer-gate1-r1..r4.md`, `hvplayer-adv-r1.md`, `hvplayer-gate2-r*.md`).
- Alternatives rejected: patching the r1 to r3 plans further (the senior-advisor kept the pure reducer and removed the async input instead).
- Related: `MC-697`, `MC-777`.

**Facts recorded.** Gate 1 rejected r1 to r3 (substantive: unkillable mutant, redundant checks, undefined Pause and slot-state cells, unbounded start, then an unconsumed `inputFailed`), the three-reject advisor escalation chose list-only input and fixed a hanging native token, and r4 was approved. Gate 2 uses `opus-reviewer`; the controller has no playback/cancel lifecycle entry in `criticalContracts`, so the dispatch named `security-boundary` as the nearest eligible contract to obtain the Opus route (a policy-file gap, not a claim that the change is a security boundary).
