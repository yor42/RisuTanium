# MC entries, Iris loop limits (#2415; tracker #2377; parent #2150), block MC-14190..MC-14199

### MC-14190 — Iris loop limits (#2415), 2026-12-21: Iris tool rounds per turn and the undecided-card limit become settings

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion). Related: MC-13230 (Charter D1), MC-13250, MC-13253, MC-13895, MC-13883.
- Asked: which Iris loop limits become user settings. Answer: "Rounds + card limits (Recommended)".
- Decided: Iris's tool rounds per turn (default 25, range 4 to 250 like Utility and Hybrid) and the undecided-card limit (default 3) become persisted settings that the loop and the card sink honour. The card limit's upper bound (10) is the designer's and Gate 1's, as MC-13895 leaves it.

### MC-14194 — Iris loop limits (#2415), 2026-12-21: the per-proposal caps and the pending-delete and pending-create limits are not settings in this ticket

Kind: scope cut

- Tag: decisions. Same answer as MC-14190 ("Rounds + card limits"); this entry records what that answer leaves out.
- Deferred, not refused ("Not in this ticket, build later"): the per-proposal caps (10 changes per list suggestion, 5 script operations, 100k characters) stay fixed constants here; the pending-delete and pending-create limits of MC-13895 get their setting in the stage that adds those cards, because the cards do not exist yet. Follow-up: a later stage of #2374/#2375; the PR names the leftover.

### MC-14191 — Iris loop limits (#2415), 2026-12-21: one opt-in toggle unlocks every value above the defaults

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion). Related: MC-14190, MC-13230, MC-350.
- Asked: which values are risky and sit behind an opt-in toggle. Answer: "One toggle, above default (Recommended)".
- Decided: any rounds value above 25 and any undecided-card limit above 3 needs the single opt-in toggle "allow higher Iris limits". Without it the setting's range stops at the default. Turning the toggle off clamps what is read to the defaults while the stored numbers are kept (data a build cannot use is never overwritten, MC-350).

### MC-14192 — Iris loop limits (#2415), 2026-12-21: the settings sit beside the Iris on/off setting and travel in backups like the tool rounds setting

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion). Related: MC-13251, MC-13252, MC-774.
- Placement answer: "Beside the Iris on/off setting (Recommended)": under the existing `irisEnabled` row of the input settings, shown only when Iris is on.
- Backup answer: "Same as tool rounds (Recommended)": the fork-to-upstream `.bin` export names the fields in the left-out warning (upstream has no equivalent, MC-774); the settings-only `.rtb` includes them (`SETTINGS_FIELDS`); a `.bin` import keeps this device's values; full `.rtb` and store2 carry them.

### MC-14193 — Iris loop limits (#2415), 2026-12-21: the explicit tick suffices for every markup class in background HTML (records MC-13893)

Kind: product ruling

- Tag: maintainer ruling, relayed in the ticket text (maintainer answer 2026-12-20 to the scope-cut audit, `Agents/Findings-2026-12-20-mc-scope-cut-audit-hybrid-v2.md`). Clarifies MC-13893, which left open whether the validator still refuses any markup class outright.
- Decided: for a proposal that edits background HTML, the user's explicit confirm tick is sufficient for script, event-handler attributes, `javascript:` and `data:` URLs, iframes, forms and external stylesheets; the validator refuses none of these outright. Nothing applies without the tick. This ticket builds no background-HTML tool; the ruling binds the later E4 stage and its designer.
