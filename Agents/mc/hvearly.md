### MC-16460 — Ticket 2923 (HV-TTS-07), 2026-12-25: early speech is built as filed, with its narrow reach

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling for building the mode with the existing streaming rule. Kind: scope cut for letting tool-using Hybrid answers stream: deferred, needs its own sizing; follow-up: #2992.
- Source: #2923 sizing. A Hybrid answer streams only when no tool is offered (`turnScope.ts`), the built-in tools are on by default, and the speech projection holds everything from the first thought marker until the final text.
- Alternatives rejected: not now; sizing streaming with tools first; never.
- Related: `MC-14180`, `MC-14182`, `MC-14431`.

**What was decided (maintainer).** Build the opt-in early mode as filed: a further choice under Read replies, with help text that says when it applies. Chats that offer tools, replies with thoughts and providers with uncertain thought boundaries keep speaking after the finished reply.

### MC-16461 — Ticket 2923 (HV-TTS-07), 2026-12-25: DeepSeek's own service waits for the finished reply

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: scope cut. Deferred: early speech for DeepSeek's own service, until a real captured reply shows where its reasoning arrives; follow-up: #2936.
- Source: plan r0 open item P1.
- Alternatives rejected: including it now; never.
- Related: `MC-16460`.

**What was decided (maintainer).** DeepSeek replies are read after they finish, until a real captured reply has been checked.

### MC-16462 — Ticket 2923 (HV-TTS-07), 2026-12-25: device voice goes on after the app was hidden while early speech was only waiting

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: plan r0 open item P2.
- Alternatives rejected: any hide ends the early reading of that reply.
- Related: `MC-14431`, `MC-14435`, `MC-14436`.

**What was decided (maintainer).** If the app is hidden and shown again while early speech is waiting for the next sentence and nothing is being spoken, the next sentence is spoken after the return. If it arrives while the app is hidden, reading stops for that reply. `MC-14431` stays for hiding the app during speech.

### MC-16463 — Ticket 2923 (HV-TTS-07), 2026-12-25: Stop during early speech counts for the whole reply

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: plan r0, proposed decisions.
- Alternatives rejected: reading the finished reply from the start.
- Related: `MC-14180`.

**What was decided (maintainer).** Stop on the reading bar while the reply is still being written also silences the automatic reading of the finished reply. The reply keeps being written and Read aloud still works.

### MC-16464 — Ticket 2923 (HV-TTS-07), 2026-12-25: the notice for a changed reply appears when the reply finishes

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: plan r0, proposed decisions.
- Alternatives rejected: a notice on the unfinished reply.
- Related: `MC-14181`, `MC-14182`.

**What was decided (maintainer).** When text that was already read aloud changes, reading stops at once. The notice with Try again appears under the finished reply, and Try again reads the final text from the start.

### MC-16465 — Ticket 2923 (HV-TTS-07), 2026-12-25: leaving the Hybrid screen after early speech was heard counts as a stop for that reply

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: Gate 1 round 1 finding F1.
- Alternatives rejected: reading the finished reply again from the start.
- Related: `MC-14182`, `MC-16463`.

**What was decided (maintainer).** If part of a reply was read aloud, the screen is left and opened again before the reply ends, the rest of that reply is not read automatically. Read aloud under the finished reply still works. If nothing had been read yet, the finished reply is read once as usual.

Confirmed again after Gate 1 round 2 (N1), when a simpler rule (silent once a sentence was sent to the voice) was offered: the finished reply is read once if no audio had begun.

### MC-16466 — Ticket 2923 (HV-TTS-07), 2026-12-25: a finished reply that could not be saved is still read

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: Gate 1 round 1, question Q1.
- Alternatives rejected: stopping early speech there; silence in both reading modes.
- Related: `MC-14180`.

**What was decided (maintainer).** A reply that is written completely but could not be saved counts as a finished reply and is read in both modes, as today. The issue's rule for save-failed turns covers replies the app aborts because it cannot save.

### MC-16467 — Ticket 2923 (HV-TTS-07), 2026-12-25: the Read aloud button leaves the reply's thoughts out, fixed in this PR

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-25. Sweep ref: none.
- Kind: product ruling.
- Source: found while reviewing the early speech work; the same defect is in releases 0.1.4 and 0.1.5.
- Alternatives rejected: a separate issue; keeping the thoughts in the spoken text.
- Related: `MC-14182`, `MC-16464`.

**What was decided (maintainer).** The Read aloud button under a Hybrid reply speaks only the answer, never the model's thoughts, as automatic reading already does. The fix is part of the early speech PR because Try again after a changed reply uses the same path.
