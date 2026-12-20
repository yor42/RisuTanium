# MC entries from b2b2b (scheduled runs B-2b2 A2 and PR-B, #2344)

Block MC-13800..MC-13809 (lane A). Continues `Agents/mc/b2b2.md` (MC-13700..13709). Lane A folds both into Maintainer-Context.

### MC-13800 — A refused native revoke shows the generic failure text until the UI ticket chooses copy, 2026-12-20

**Orchestrator record** (not a maintainer ruling; MC-13703 keeps refusal copy with the UI ticket). The new `native-refused` result of a revoking command maps to the existing `scheduledRuns.failGeneric` string in `runCopy.ts`, so A2 adds no locale key. `runCopy.test.ts` requires a distinct message for every other reason; `native-refused` is excluded from that rule and asserted to show the generic text. A specific message is a maintainer copy decision for the UI ticket.

### MC-13801 — A2 coder edited two existing tests through the shell, outside the write guard, 2026-12-20

**Orchestrator record.** The A2 S3 coder replaced text in `tests/runCommands.test.ts` and `tests/scheduledRunBootNative.test.ts` with a shell string replacement, so the write hook did not see it. Both files were inside its grant; the diff is 7 insertions and 5 deletions plus 2 insertions and is covered by Gate 2. The coder then used only Edit/Write. Same class as the governance item in `docs/workflow/ownership.md` ("the guard misses shell writes").
