### MC-15870 — Iris v2 reads epoch (#2796), 2026-12-24: the reads epoch is an optional string key on each assistant record

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Key on record", recommended; persisted-format approval). Date: 2026-12-24. Sweep ref: none.
- Decided: each `utilityAssistants` v1 record may carry `readsEpoch`, a random token (uuid) stored fresh on every write of the app-data reading switch (off and on) and on a built-in Iris seed made with reading on (the toggle seed). A boot seed (reading off) stores no epoch, so two pages that boot-seed at once still merge silently (amended by the maintainer, AskUserQuestion 2026-12-24, "Only toggle seed mints", after Gate 1 r1 E1). The record version stays 1. A record without the key reads as the initial epoch `''` and is not rewritten (MC-350). A conversation grant and a run count only under the epoch they were made under. The key travels inside the record in a full `.rtb`; a `.bin` still leaves the assistants out with the existing warning (MC-774). No separate store2 field.
- Related: `MC-15714`, `MC-15460`.

### MC-15871 — Iris v2 reads epoch (#2796), 2026-12-24: a stored epoch that is not a string reads no app data until the switch is written again

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "No app data until reset", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: an assistant whose stored `readsEpoch` is present but not a string starts no app-data run and no conversation grant counts for it, until the reading switch is written again (that write replaces the value). The switch still shows the stored on or off.
- Related: `MC-15870`.

### MC-15872 — Iris v2 reads epoch (#2796), 2026-12-24: a peer's reading-off parked on this page counts only once a pass lands; closing that window is built later

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Not in this ticket, build later", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: this ticket ends the grants and the live run when the sync pass carrying a peer's off (or off-then-on) lands. While the peer's off is parked on this page (a conflict question pending, an oracle park, a wait on a busy conversation), this page's grants still count. Deferred part: a check of the parked peer state before landing; follow-up issue #2832.
- Related: `MC-15714`.

### MC-15873 — Iris v2 reads epoch (#2796), 2026-12-24: a pre-epoch page that turns reading off and on again is a known limitation

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Known limitation", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: a page still running a bundle without the reads epoch (for example a stale hosted-Node tab) that turns an assistant's reading off and then on again stores no new epoch, so another page's conversation grants stay. Accepted and named in the PR body; it ends once every page runs a build with the epoch. A new-build write on either side still changes the epoch. No follow-up.
- Related: `MC-15870`.
