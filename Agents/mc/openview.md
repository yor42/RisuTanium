# MC entries from openview (open conversation during a native scheduled run, #2553)

Block MC-14570..MC-14579 (lane A). Lane A folds this file into Maintainer-Context. Sizing: `Agents/stages/2553/SIZING.md`.

### MC-14570 — The open view shows the mirror line with Stop and the finished reply, not streamed text, 2026-12-21

**Maintainer ruling.** Asked whether the open conversation should also stream the reply text while a native scheduled run writes it, the maintainer chose "Line + Stop + finished reply (Recommended)". While the run is live the open view shows "Scheduled reply being written" with Stop; the user turn and the reply appear when the run lands. No native-to-page text channel.

Kind: product ruling.

### MC-14571 — Stop on the mirror line uses the Settings Stop path (cancel mark), 2026-12-21

**Maintainer ruling.** Asked who owns Stop for a native run, the maintainer chose "Cancel mark via page (Recommended)". The line's Stop calls the same `stopRun` as Settings: the host's cancel mark first, the run settles `failed: stopped`, no reply is written.

Kind: product ruling.

### MC-14572 — The page-run mirror line is included in this ticket, 2026-12-22

**Maintainer ruling.** Asked whether the "Scheduled reply being written" line with Stop should also show for a scheduled run the page itself runs (desktop, or Android with the app in front), the maintainer chose "Include it (Recommended)". Same line, same `stopRun` path.

Kind: product ruling.
