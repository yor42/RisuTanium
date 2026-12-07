### MC-9010 — #1503: the frame yield between lorebook scan passes stays out, 2026-12-07

- Tag: maintainer decision (AskUserQuestion in the #1503 ticket session). Date: 2026-12-07. Related: #1503, `Agents/Findings-2026-12-07-bottleneck-hunt.md` (F1), MC-7895.

**Ruling.** #1503 ships only the byte-identical scan speedup. The issue's "yield to a real frame boundary between passes" is left out, with no follow-up issue. Reasons given with the question: the speedup alone takes the 3,000-entry worst-case cascade from seconds to well under one; a yield would stall or throttle a send in a hidden tab or a backgrounded WebView, and it would let chat edits interleave with a scan that reads the live chat.
