# Autonomous execution rulings (lane A, 2026-12-21)

Source: maintainer direction Agents/Direction-Autonomous-Execution-2026-12-21.md; reconciliation Agents/Findings-2026-12-21-autonomy-reconciliation.md (AskUserQuestion answers 2026-12-21). MC block 14240..14249 (14245..14249 unused).

### MC-14240 — Delegated authority for scheduled and Node runs: assistant-scoped plus a schedule row that only narrows, 2026-12-21

Kind: product ruling

- Tag: decisions. Question: where does delegated authority for an unattended run live.
- Ruling (maintainer, "Both, schedule narrows"): assistant-scoped grants (D1 Remember grants and tool grants) apply to every schedule of that assistant; a device-local per-schedule authority row, set on the set-time card, can only narrow what the assistant holds. The schedule record carries at most a reference and the exception policy, never a grant, handle or approval (MC-13207 "Still stands" and D1 "never in .bin/.rtb" stand). Replaces the D0 section 5b premise that an unattended run gets authority only from a live person's answer; the asker stays an optional escalation channel ("request additional authorization"), not the only path.
- Applies at: S3b sizing of the Node always-on design (#2395 D0), Scheduled runs tool-bearing stages (#2322, #2323 when unparked), #2411 sizing.

### MC-14241 — Operation classes for unattended authority: one file-operations tier, other classes separate and off by default, 2026-12-21

Kind: product ruling

- Ruling: read, create, modify and move form one "file operations" tier, off by default and enabled per grant or schedule; delete, external transfer and execution each need their own separate opt-in, off by default. Amends MC-12922 (the moves sentence: moves, like modifications, may run without a per-operation card when the grant carries the right and, for a schedule, the user set that right on the schedule's authority at set time). MC-7191 (real-folder deletes get no "always") and the external-transfer sentences of MC-12898/MC-12920 stay in force until a delete or transfer class is separately ruled; nothing is inferred from autonomy (direction section 7). Standing authority for files that do not exist yet is a rights-and-folder scope, not an enumerated plan.

### MC-14242 — Exception policy for an operation outside delegated authority: deny, continue, report, 2026-12-21

Kind: product ruling

- Ruling: the default for an unattended operation outside its authority is deny that operation, finish the independent authorized work and report once. A schedule may choose among deny, skip-and-continue, pause and notify through an additive `onException` member (hash-compatible: runs without it keep their hashes). Pause waits for durable pause (#2323). Absence of an answer never expands authority. Replaces D0's "wait for a live page up to the minutes limit, then deny" as the default.

### MC-14243 — Revocation reaches a running task on its next call, 2026-12-21

Kind: product ruling

- Ruling: revoking authority takes effect on the next tool call of a running task: the in-flight call finishes, the next call is rechecked against current grants and denied, and live "this reply" allowances end (MC-7195). A restore clears tool grants (MC-3415); the set-time copy says so.

### MC-14244 — Open after the direction, 2026-12-21

Kind: scope cut

- Not decided yet: whether a "notify" exception outcome may post a system notification (amend MC-14040); whether unattended runs ever apply Iris app-data writes (MC-13890 Q17, MC-13892 Q5 stand); what a Node assistant's dedicated server-side workspace is (virtual store workspace, server-owned folder or granted folder), to be sized before S3b. Follow-up: an issue per item at S3b sizing.
