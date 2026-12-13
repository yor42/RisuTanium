# MC entries, chat open ticket session (#1979, #1980, #1961), 2026-12-13 (block 11490..11499)

Source: the chatopen ticket session's AskUserQuestion answers of 2026-12-13, asked on the measurements in `Agents/Findings-2026-12-13-1979-1980-1961-chat-open-and-classic-list.md`. Both answers were options the session offered; the first was the recommended one.

### MC-11490 — #1979 and #1980 close with findings and no code, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: MC-11361, MC-7895, #1790.

**Ruling.** Neither lever ships. On the Note 9 with the chat shell on (9 interleaved warm opens per variant), deferring the character drawer's return focus (`Sidebar.svelte` overlay teardown) past the first frame or adding `preventScroll` does not make the warm open shorter, and the deferred focus still costs about 0.3 s in a later task; skipping the `cardAnimationHold` mount scan cuts style work by about 0.26 s, but text and paint are not earlier. By the #1790 rule (a change must shorten the open, not move the work) both tickets close with the findings. Confidence: high (maintainer answer on measured numbers).

### MC-11491 — #1961 stays open for a Note 9 row before any windowing design, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1463 item 6, MC-7895.

**Ruling.** The PC measurement (classic list keeps every row mounted while scrolled back and trims to its 100-row cap at the bottom, no leak, 57-60 fps at 4x, `SideChatList` 91 ms at 1x and 582 ms at 4x for 207 chats) does not decide #1961 by itself. The issue stays open; a later session adds a Note 9 row (classic screen: scroll back through a long chat and open the sidebar chat list of a 200-chat character) before choosing between closing it and a Tier 2 windowing design. Chosen over closing on the PC numbers (recommended) and over designing Tier 2 windowing now. Confidence: high (maintainer answer).
