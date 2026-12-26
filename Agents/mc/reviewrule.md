### MC-16770 — Governance, 2026-12-26: rare, recoverable cases no longer block a review

- Tag: decision (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: the maintainer in the lane A chat: "I think adversarial review could be backfiring in some cases - I've seen many reviewer finding very rare or unlikely race or edge cases and demands follow up for a fix." The question offered "Yes, start now (Recommended)", "Yes, but only for new tickets", "Only stop the follow-up issues" and "Keep the review rules as they are". The answer, typed: "yes. start.", followed by the text quoted in MC-16771.
- Related: `MC-2745`, `MC-2469`, `MC-12896`, `MC-12901`, `MC-16771`.

**What was decided (maintainer).** Each finding says how a user runs into it and how likely that is. Lost saved data, security holes and an app that gets stuck always block, unless they need two unrelated failures at once. Anything else blocks only if it can happen in normal use; a rare case gets one line in the pull request, with no fix, no issue and no extra round. From the third round on, only the serious kinds and bugs caused by the latest fix block. Running tickets use it from their next review.

- Lane A's wording, not the maintainer's: saved data counts as lost even when a backup could bring it back; "occasional use" counts as normal use; "cannot start" counts as stuck; a missing test for a rare case outside these three does not block.
- The rule text is `docs/workflow/gates.md`, "What may block a change".

### MC-16771 — Governance, 2026-12-26: only genuinely dangerous security issues block or get fixed

- Tag: decision (maintainer, typed into the answer to the question of MC-16770). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source, verbatim: "and I think should also mention that upstream is very loose in terms of security. and left some of the major holes open. and I think it is natural that it causes lot of friction/contradition between that and our 'security first' instruction. I think that rule deserves a revision - such as only fixing genuine potentially dangerous issues."
- Related: `MC-175`, `MC-191`, `MC-8040`, `MC-14640`, `MC-16710`. Read by lane A as narrowing `MC-12900` ("prior approval never suppresses a security finding"): it now applies to a genuine danger as defined in gates.md.

**What was decided (maintainer).** Upstream is loose on security, which conflicts with a "security first" rule here. The rule is revised: only genuine, potentially dangerous issues are fixed.

- Lane A's wording, not the maintainer's: that this narrows MC-12900; the three-part test (realistic source, working path, real harm), the list of harms, and the rule that a hole upstream has too, and that a change neither adds nor widens, does not block that change but is named to the maintainer when it is a genuine danger. Removing a protection the app has today stays a maintainer decision.

### MC-16772 — Governance, 2026-12-26: follow-up issues only for real bugs and for parts the maintainer wants built

- Tag: decision (maintainer in the lane A chat: "yes, use that rule and send me the list."). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: lane A proposed: "File fewer follow-ups. Small polish gets fixed in the same pull request or dropped. Only real bugs and parts you want built get an issue." The count on that day: 64 open issues, 119 opened and 138 closed since 2026-12-23, and by lane A's own sorting about 40 of the 64 left over from other tickets.
- Related: amends `MC-2745`; `MC-14060`.

**What was decided (maintainer).** Small polish is fixed in the same pull request or dropped. An issue is filed only for a real bug or for a part the maintainer wants built.

- Lane A's notes, not the maintainer's: the limit of two issues per pull request (`MC-2745`) is unchanged; "when the file is next touched" is no reason to file.

### MC-16773 — Backlog, 2026-12-26: five postponed issues closed, two merged

- Tag: decision (maintainer answers via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Related: `MC-16772`, `MC-13152`, `MC-15162`, `MC-15732`, `MC-14826`, `MC-16461`, `MC-15872`.

**What was decided (maintainer).** Closed as not planned: #2698 (macOS launch at login after moving the app), #2705 (other Android folder providers), #2456 (Raspberry Pi 4 measurement), #2798 (sync: fetch a missing staged file again), #2613 (own file limits for scheduled runs). Merged with their text: #2936 into #3001, #2832 into #2650. Offered for closing and kept open: #2523, #2682, #2603, #2570, #2611, #2623, #2715.

- Lane A's note: the question said "not planned", not "never". A closed issue can be reopened and built when someone needs it.
