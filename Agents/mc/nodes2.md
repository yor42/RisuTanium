# MC entries from nodes2 (Node always-on S2, #2451)

Block MC-14540..MC-14549 (lane A). Lane A folds this file into Maintainer-Context. MC-14545..MC-14549 unused.

### MC-14540 — Node command writes stay closed in S2; S4b replaces the rule, 2026-12-21

Kind: scope cut

- Tag: decisions. Session decision accepted at Gate 1 (`Agents/stages/2451/g1-r1.md`); a prerequisite consequence of P5 and MC-14217 (the gate opens only after S3b), not a new product trade-off. `patchScheduleState`, `writeScheduleArm`, `readRunState` and `stopRun` on a Node page still answer `unsupported`, so Settings "Scheduled runs" stays read-only there: `nodeCommandsOpen()` in `scheduleStateNode.ts` is false in production and only a test seam opens it. Without it, S2 would let a Node page arm schedules that no runner fires.
- Deferred part: S4b replaces `nodeCommandsOpen()` with its own rule (caps report a paired runner, T4-4). The Stop mark (`markScheduleStop`), the notify seam (`createNodeNoticeNotifier`) and the Node claim port are exercised only by tests until S3a and S4b; follow-up is S3a/S4b.

### MC-14541 — Node page store contract: read-back, retry bounds and obligation 2, 2026-12-21

Kind: scope cut

- Tag: decisions. Session decisions accepted at Gate 1; none is a product choice. The page re-decides up to 5 times on 409; any 5xx other than `schedule-flush-failed` with `applied:true`, a network error or an abort on PUT is indeterminate and read back through `GET ?writeId` (3 tries at 0, 250 and 1000 ms): applied at any `rev` is done; not applied with `rev === ifRev+1` counts only when the stored doc equals what was sent (holder restarted); otherwise the page re-decides. Every request has a 15 s timeout; an aborted GET is `failed`. D0 obligation 2 ("`after` and `onEnd` exactly once, exhaustion included") is read as: `after` runs once and only on a confirmed or unneeded write and never on a refusal, since every `after` is a no-op on a failed result; `onEnd` runs once. A claim whose outcome stays unknown remains `claimed` by its owner and is handled as own-stranded by the next claim of that id (`lookSlot`); the same slot is never granted twice. On Windows a second process reading the file can make the holder's rename fail (transient 500 `schedule-write-failed`, nothing applied): the page re-decides, with no server change.
- Deferred part: a non-holder GET memo and a retry delay between re-decides stay follow-ups.

### MC-14542 — The restore clear keeps the byte-store path where the page cannot reach the schedule route, 2026-12-21

Kind: scope cut

- Tag: decisions. Session decision, found by a wider run (33 tests failed without it) and confirmed at Gate 2 (`Agents/stages/2451/g2-r1.md`). `clearScheduleArmsForRestore` takes the Node backend only when the page store is Node-kind and a request-auth producer exists (`nodeAuthAvailable()` in `appStore.ts`; the real Node selection always sets one). A store injected without a kind, or injected as Node-kind without an auth producer, keeps the pre-S2 byte-store clear; update steps, arm writes and patches on such a store answer `unsupported` as before. Only tests inject stores (`injectAppStore` has no production caller), so a real Node page always clears through the server and a restore never skips the server clear. `restoreGen` on a clear is `max(stored, last seen) + 1`, or 1 when none is held; replacing an unreadable doc follows the same rule.
- Deferred part: none beyond the S4b non-holder reason lines (MC-14540 follow-up).

### MC-14543 — Notices on Node: same-CAS merge, caps and viewer drain, 2026-12-21

Kind: scope cut

- Tag: decisions. Reports displaced by a claim or an outcome write join `notices` in the same write as the ledger change (result-based, not a ledger diff); caps 8 per id, 200 in total, past which `more` counts; a viewer shows each item once per page life, then removes exactly the shown keys and subtracts the shown `more` in one write. `more` is shown as "N more results of this scheduled run weren't kept" (`scheduledRuns.outcomesNotKept`, 7 locales). A Node page's run status stays `no-host` (no runner on Node until S3a). Viewer polling is every 5 s while the page is visible, with an immediate poll on becoming visible, also while the server has no doc.
- Viewer removal goes through the update step as kind `change`, not `notice` (the S1 server treats both alike; S3b role rules must give a viewer removal its own kind if they distinguish writers). Notice entries keep only `items` and `more`: an unknown entry-level member from a newer build is dropped on an older page (Node-server state, not Android data). The `outcomesNotKept` wording says "this scheduled run" where the count spans occurrences of one schedule; no S2 path shows it before S3a, so S3a finalises the copy with ui-copy.
- Deferred part: a slower poll while the server has no doc (S4b), orphan notice pruning (follow-up 14 of D0 section 9), the notice-kind removal path (S3b), the copy wording (S3a); no new issue numbers exist yet, lane A files them at fold.
