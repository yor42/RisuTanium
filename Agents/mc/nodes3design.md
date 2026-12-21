# MC entries from nodes3design (design stage before Node always-on S3a, #2452)

Block MC-14630..MC-14639 (lane A). Lane A folds this file into Maintainer-Context. MC-14636..MC-14639 unused.

### MC-14630 — Node scheduled replies go through a server-only outbox that open pages import; the runner never writes the save, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Answers MC-14373. Offered "Outbox, pages import (Recommended)", "Teach fast-forward to merge" and "Schedule-owned conversation unit", the maintainer chose "Outbox, pages import": the headless runner writes each finished scheduled reply to a server-only outbox under `save/` (MC-14211 placement rules), and an open signed-in page of the server imports it into the target Utility or Hybrid conversation through the existing intake code (`scheduleIntake.ts`, the Android importer). The runner reads the save and never writes it, so a delivery never parks the page that imports it; every other open attended page of the server parks as for any conversation write (D0 L-l, corrected and ruled in MC-14635). Each attended import parks the runner, which reloads itself when idle (MC-14214 Q8). Why: S0 N5-b (i) (MC-14370) showed any runner write to Utility conversations parks every open page, and a schedule-owned unit needs a store2 format change while still parking the runner in the other direction.
- Applies at: D0 section 3 (r5, `Agents/stages/2395/D0-DESIGN.md`), S3a (#2452), S4a soak (#2453).

### MC-14631 — The runner importing replies itself when no page is open: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion). Offered "Not in this ticket, build later (Recommended)", "Never / not wanted" and "Build it in S3a", the maintainer chose "Not in this ticket, build later". In S3a only open pages import; replies wait in the outbox until a page of the server opens, and until then they are not in the save, a `.bin` or an export. Deferred part: runner self-import after a quiet period with no open page (it makes the runner a second save writer; its Gate 1 re-checks MC-13334). Follow-up: a new issue, filed by lane A at fold (proposed title in D0 section 9).

### MC-14632 — A Node restore discards undelivered outbox replies and leaves one notice per dropped reply, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Discard with a notice (Recommended)" and "Keep them, import if still valid", the maintainer chose "Discard with a notice": the Node restore clear deletes every outbox record not yet imported and leaves one outcome notice per dropped reply saying it was not delivered because the data was restored (wording finalised with ui-copy in S3a). Consistent with MC-14213 (Node schedule state is device-local and cleared on restore).

### MC-14633 — NQ6: an older build runs a schedule marked "may use tools" tool-free, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), answering D0 NQ6 (asked before S3a sizing, C11). Offered "Accept: run it tool-free (Recommended)" and "Older builds skip it", the maintainer chose "Accept": a build that does not know the per-run tools member keeps it and, once re-armed, runs the schedule without tools (MC-13207's default, no capability added). No skip rule ships in S3a.

### MC-14634 — S3b authority source, onException and the asker are settled at S3b sizing, not in the D0 section 3 revision, 2026-12-22

Kind: scope cut

- Tag: decisions. Session decision of the #2452 design stage, no product trade-off: the authority source consulted before the asker (MC-14240), the `onException` member and its outcomes (MC-14242, MC-14281), the asker as an optional escalation channel, revocation on the next call (MC-14243) and the server-owned workspace (MC-14283, #2457) are S3b work and are sized there. The r5 revision marks D0 section 5b's "authority only from a live answer" premise as superseded and keeps the outbox record format additive so S3b can carry exception and tool-run outcomes without a format break. Deferred part: all of the above; follow-up is S3b sizing (#2454).

### MC-14635 — With two or more open pages, each import parks the others; the conversation fast-forward merge must land before S4b, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), after Gate 1 r1 of the r5 revision (F1, `Agents/stages/2452/g1-r1.md`) found that the MC-14630 question had overstated the outbox: it removes the delivery park only while one attended page is open; with two or more, each import (a conversation write) parks every other open page, as a manual conversation write already does. Offered "Outbox; merge fix before S4b (Recommended)", "Outbox; merge fix later, no ordering" and "Switch to the merge fix instead", the maintainer chose the first: the outbox stays for S3a, and teaching store2 fast-forward to take a peer's change to a Utility conversation this page has not changed (D0 follow-up 18) becomes its own ticket that must merge before S4b (#2455) opens Utility and Hybrid on Node pages. Follow-up: a new issue, filed by lane A at fold; S4b depends on it.