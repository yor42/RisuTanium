# MC entries from b2b2b (scheduled runs B-2b2 A2 and PR-B, #2344)

Block MC-13800..MC-13809 (lane A). Continues `Agents/mc/b2b2.md` (MC-13700..13709). Lane A folds both into Maintainer-Context.

### MC-13800 — A refused native revoke shows the generic failure text until the UI ticket chooses copy, 2026-12-20

**Orchestrator record** (not a maintainer ruling; MC-13703 keeps refusal copy with the UI ticket). The new `native-refused` result of a revoking command maps to the existing `scheduledRuns.failGeneric` string in `runCopy.ts`, so A2 adds no locale key. `runCopy.test.ts` requires a distinct message for every other reason; `native-refused` is excluded from that rule and asserted to show the generic text. A specific message is a maintainer copy decision for the UI ticket.

### MC-13801 — A2 coder edited two existing tests through the shell, outside the write guard, 2026-12-20

**Orchestrator record.** The A2 S3 coder replaced text in `tests/runCommands.test.ts` and `tests/scheduledRunBootNative.test.ts` with a shell string replacement, so the write hook did not see it. Both files were inside its grant; the diff is 7 insertions and 5 deletions plus 2 insertions and is covered by Gate 2. The coder then used only Edit/Write. Same class as the governance item in `docs/workflow/ownership.md` ("the guard misses shell writes").

### PR-B rulings (2026-12-20): MC-13802..13804 maintainer rulings via AskUserQuestion, MC-13805 an orchestrator decision

- **MC-13802: armed schedules Android refuses for good (pre-flip arms and later-refused ones).** Accepted as is: they stay armed, get no native entry and record `missed` (`late`) at each slot with the typed refusal event; user-facing copy comes with the UI ticket. No disarm sweep, no page-path fallback in PR-B.
- **MC-13803: R2 pick-to-claim window.** Accepted as named: a content change synced between native's pick and claim loses that one occurrence until the process restarts. No Kotlin change for it. A device row records the observed behaviour.
- **MC-13804: Wi-Fi window for PR-B device rows D1 and D3 (MC-3773).** Granted by the maintainer for those two rows only: Wi-Fi on against a `*.invalid` connection host with a throwaway key and synthetic data, read back off afterwards. Every native run job requires a network, so with Wi-Fi off the job never starts.
- **MC-13805: non-ASCII header narrowing dropped (orchestrator decision, MC-091).** PLANB2 improvement 2 would have refused header values >= 0x7f on both sides, on an unverified premise (the Android client rejecting them). Dropped: page rule stays C0/DEL, F3 refuses values only for control characters (C0 and DEL), plus non-token and reserved names; R-B3 stays an UNVERIFIED follow-up. Not a maintainer ruling.
