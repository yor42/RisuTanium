### MC-14515 — Bind-later records `boundLater` and nothing reads it yet, 2026-12-22

- Tag: decision (session, from the gated plan; no new maintainer question). Kind: scope cut. Date: 2026-12-22. Related: #2413, MC-14490, MC-14498 item 2; `Agents/stages/2406/PLAN.md` S2b.
- Deferred: any reader of `boundLater` (a provenance display, or unbind) and any unbind. Follow-up: none filed; a later ticket that adds unbind must delete both `assistantId` and `boundLater`, never set them to null.
- Decision: the bind writes `assistantId` and `boundLater { v: 1, at, afterTurn? }` in one record write and nothing interprets the key in this batch.

### MC-14516 — Replies the host produced before a bind and imported after it stay in the bound chat, 2026-12-22

- Tag: decision (session, from the gated plan). Kind: scope cut. Date: 2026-12-22. Related: #2413, MC-14498 item 10.
- Deferred: refusing the bind while a host reply is pending (needs a host outbox read). Follow-up: none filed.
- Decision: such a reply is accepted as history, like pre-bind turns; its user turn's time precedes `boundLater.at`, so provenance still tells them apart.

### MC-14517 — Binding grants no folder authority; recheck when `openFolderRun` gains a caller, 2026-12-22

- Tag: finding (verified in this session). Kind: scope cut. Date: 2026-12-22. Related: #2413, MC-14498 item 2.
- Deferred: a security review of bind against folder-run authority. Condition: `openFolderRun` has no production caller; the ticket that wires it must re-review binding as a security-enforcement change.
