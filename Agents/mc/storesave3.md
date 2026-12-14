### MC-11710 — Storesave PR 3 (#1958): wide-character verdicts are sliced, not kept by shadow upkeep, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the storesave3 session). Date: 2026-12-14. Related: #1958, MC-11489, MC-11481; measurement `%TEMP%\risu-b715\storesave3\n1\n1-report.md` (N1).

**Ruling.** The idle verdict for a character whose shadow the cap refuses checks the character core plus a rotating subset of its chats per slot, built on the PR 2 "core plus chat subset" read, so one slot costs a fraction of a whole pass. N1 measured that the 64 MiB per-character cap refuses every wide-character shadow at admission (Wide Chats A charged 74.9 MB, B 92.1 MB), so each verdict re-read the whole character (0.65-0.99 s at 1x, about 75 % of idle save main-thread time) and shadow upkeep had nothing to keep. The rejected options backed off the verdict cadence after a refusal, or raised or reshaped the shadow cap.

### MC-11711 — Storesave PR 3 (#1958): restore provenance ships in PR 3, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #1958, MC-11710.

**Ruling.** PR 3 gives a character restored in this page life a basis, so the first save pass after its first visit does not re-encode the unchanged character whole (0.85-0.94 s at 1x, 4.9-6.2 s at 4x on PC). The rejected option moved it to a separate follow-up.

### MC-11712 — Storesave PR 3 (#1958): lazy per-chat digest hydration ships in PR 3, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #1958, MC-11710, MC-11711.

**Ruling.** PR 3 also defers per-chat digest hydration on restore, worth at most 0.15-0.25 s at 1x (1.0-1.1 s at 4x) of a 2.0-2.2 s first visit on PC. The session recommended dropping it as a recorded leftover; the maintainer chose to include it. The rejected options dropped it or opened a separate ticket.

### MC-11713 — Storesave PR 3 (#1958): sliced verdicts keep the MC-11570 exposure, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #1958, MC-11710, MC-11570; plan `%TEMP%\risu-b715\storesave3\plan-pr3.md` OQ1 option (a).

**Ruling.** While a sliced character's sweep is open, slices run at the 2 s turn cadence on active and quiet pages, bypassing the quiet scan gate until the sweep completes, so a chat's revisit stays at about max(30 s backstop, sweep duration) plus rotation. Verdict CPU per window stays about today's; the gain is that no verdict task exceeds about one slice. The rejected options ran one slice per turn everywhere (about 1/K of the CPU, about K x 30 s exposure), or did that on quiet pages only.

### MC-11714 — Storesave PR 3 (#1958): the put-back whole pass is measured first and stays out of PR 3's code, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #1958, MC-11711; advisor `%TEMP%\risu-b715\storesave3\g1-adv.md` N-a, DO NOT 20.

**Ruling.** The put-back taint (a put-back whole-encodes the selected character and resets every basis) is re-measured at current main with three characters before PR 3's code. PR 3 does not change put-back placement; it adds guard tests that pin today's put-back behaviour. If the whole pass still appears, the session opens a follow-up ticket with the numbers. The rejected options fixed placement in PR 3, or recorded it as a leftover without measuring.

### MC-11715 — Storesave PR 3 (#1958): verdicts slice by chat; a one-long-chat character is a recorded limit, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #1958, MC-11710.

**Ruling.** The maintainer's heavy characters are a mix of many-chat characters and characters with one long chat. PR 3 slices verdicts by chat as planned. A character whose bulk is one chat keeps a near-whole verdict, recorded as a known limit; slicing within a chat (chunk level) is a possible later ticket.
