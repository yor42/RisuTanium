### MC-11860 — Put-back taint (#2030): ship the follow-up fix; the re-entry whole pass is a new ticket, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the putbacktaint session). Date: 2026-12-14. Related: #2030, #2071, MC-11714; measurement `%TEMP%\risu-b715\putbacktaint\s2\result.md` (Stage 2 PC rows).

**Ruling.** #2030 ships the quiet put-back placement, which removes the whole encode of the selected character right after a put-back (PC, Wide Chats A/B at 1x: 12-36 ms against 1.1-1.7 s). Re-entering a put-back wide character is still encoded whole by a tick pass (1.1-1.4 s). That pass has no taint, no reset and the character in its basis, so it is a separate mechanism; it moves to #2071 with its own investigation. The rejected options investigated it inside #2030, or recorded it as a known limit with no ticket.

### MC-11861 — Put-back taint (#2030): a tainted pass that writes nothing gets its own ticket, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #2030, #2072, MC-9270.

**Ruling.** Any other evidence taint (unknown placement, list, root or fallback marks) followed by a pass that writes nothing resets every basis at plan and never rebuilds it, because the unchanged pass returns before acknowledge. That stays out of #2030's put-back scope and is filed as #2072. The rejected option recorded it in the PR body only.
