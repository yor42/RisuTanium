# MC entries from runnowui (scheduled runs L7 UI, #2346)

Block MC-14220..MC-14229 (lane A). Lane A folds this file into Maintainer-Context. Engine rulings: `Agents/mc/runnow.md` (MC-14050..14055).

### MC-14220 — Run now asks before it sends, 2026-12-21

**Maintainer ruling.** Asked whether tapping Run now on a missed or skipped run should ask first, the maintainer chose "Confirm first (Recommended)". A short dialog names the conversation and says the message is sent now as an ordinary send with the usual tools; Cancel sends nothing.

Kind: product ruling.

### MC-14221 — Run now is offered on the run list only, 2026-12-21

**Maintainer ruling.** Asked where Run now is offered, the maintainer chose "Run list only (Recommended)" over adding it to the missed/skipped toast now or as a follow-up. Each eligible row in Settings > Scheduled runs gets the button; the toasts stay as they are.

Kind: product ruling.

### MC-14222 — Run now sends with the run's own preset, else the current one, 2026-12-21

**Maintainer ruling.** Asked which preset Run now sends with, the maintainer chose "Run's own, else current (Recommended)". The run's saved preset is used when it still exists; only when it is gone does the send fall back to the current Utility preset, and the confirm names the preset used. Refines the engine wiring list, which used the current Utility selection.

Kind: product ruling.

### MC-14223 — With no usable preset, Run now explains on tap, 2026-12-21

**Maintainer ruling.** Asked what happens when neither the run's own preset nor a current Utility preset exists, the maintainer chose "Explain on tap (Recommended)". The button stays; a tap shows that the run's preset no longer exists and asks the person to choose one in Utility. No confirm, nothing sent.

Kind: product ruling.

### MC-14224 — After the confirm, Settings stays in front, 2026-12-21

**Maintainer ruling.** Asked what the person sees after confirming Run now, the maintainer chose "Stay in Settings (Recommended)". Settings stays open, the reply runs in the Utility conversation in the background and the row shows the result. Accepted caveat: a token-cap or delete-oldest question during the reply may wait until Home or Utility is shown.

Kind: product ruling.
