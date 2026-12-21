# MC entries from runnow (scheduled runs L7, #2346)

Block MC-14050..MC-14059 (lane A). Lane A folds this file into Maintainer-Context. Sizing: `Agents/stages/2346/SIZING.md`.

### MC-14050 — Run now is offered for missed and for skipped reasons an ordinary send can honour, 2026-12-20

**Maintainer ruling.** Asked which outcomes offer Run now, the maintainer chose "Missed + some skipped (Recommended)". Offered for `missed` and for `skipped` with reason paused, needs-confirmation, preset, cap-runs, cap-tokens or prompt-too-long. Not offered for skipped conversation gone, saving stopped, conversation full or conversation cap, nor for `failed` (its user turn already exists). Only the newest entry of a run is offered, never `prior`. Extends MC-13144 (missed only).

Kind: product ruling. Not offering Run now for failed runs was one of the offered answers, not a scope cut.

### MC-14051 — "Done (by you)" is recorded after the message is sent, 2026-12-20

**Maintainer ruling.** Asked when the ledger records it, the maintainer chose "After the message is sent (Recommended)". A refused send leaves Run now available. A crash between send and write may offer Run now once more (one possible duplicate send, nothing lost).

Kind: product ruling.

### MC-14052 — "Done (by you)" is stored as state `done` with reason `by-you`; no new state value, 2026-12-20

**Maintainer ruling.** Asked how it is stored, the maintainer chose "done + reason by-you (Recommended)". The run-state union and the state-file version are unchanged, so an older build reads it as an ordinary finished run (MC-350). A new state value would have frozen the schedule after a downgrade.

Kind: product ruling.

### MC-14053 — Android marks the host row through a new native op, 2026-12-20

**Maintainer ruling.** Asked how Android marks the missed host row, the maintainer chose "New Kotlin op (Recommended)". One authoritative row; no later stray missed notice. It needs a Kotlin and bridge change and one Note 9 device row after #2393 (likely a second stage).

Kind: product ruling.

### MC-14054 — Run now ignores the switch and the daily caps, leaves pause and arming alone, has no age limit, and is absent on Node and web, 2026-12-20

**Maintainer ruling** (four options accepted together). Run now works with the Scheduled runs switch off and still records; it does not count toward the daily run or token caps; a paused or needs-confirmation schedule stays so afterwards (only the slot resolves); a stale missed slot stays offerable until a newer slot writes an entry; Node and a plain browser have no Run now (MC-13676).

Kind: product ruling for the switch, caps, pause/arming and age-limit parts. Kind: scope cut for "Node and a plain browser have no Run now": decided only because they have no state file or runner yet (MC-13676); deferred to the Node state file follow-up, #2395 (Node always-on D0; named by lane A, 2026-12-20).

### MC-14055 — A stored message with a failed reply still counts as sent, 2026-12-20

**Maintainer ruling.** Asked whether a Run now whose message was stored but whose reply failed should still record "Done (by you)", the maintainer chose "Yes, message was sent (Recommended)". Once the user turn is stored the slot is done; retrying the reply is the ordinary Retry in the conversation. Refines MC-14051.

Kind: product ruling.

