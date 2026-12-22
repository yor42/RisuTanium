# MC entries from nodes3b4a-design (design of Node always-on S3b #2454 and S4a #2453)

Block MC-14690..MC-14699 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14690 — QM-3: the Docker runner runs Chromium as a non-root user with its sandbox on, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), answering D0 QM-3 (a security choice, asked at S4a sizing). Offered "Non-root, sandbox on (Recommended)", "Sandbox off, documented", "Not in this ticket, build later" and "Never / no Docker runner", the maintainer chose "Non-root, sandbox on": the Docker form of the runner runs as a non-root user with Chromium's sandbox enabled; on a host where the sandbox cannot start, the runner refuses with a reason the operator docs explain. `--no-sandbox` is never shipped as a default.
- Applies at: S4a (#2453) Docker form.

### MC-14691 — The Node assistant workspace (#2457) is designed in the S3b/S4a design pass and built as its own ticket before S3b's file tools, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Design it here, own build ticket (Recommended)", "Inside S3b's build", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: this design pass sizes #2457 (MC-14283: a server-owned folder), and the build is its own ticket that merges before S3b's Node file tools. Deferred part: the workspace build; follow-up is #2457.
- Superseded in its design part the same day: the parallel session nodews-design (#2457/#2460, `Agents/stages/2457/DESIGN.md`, MC-14760..14769) designs the workspace; this pass dropped its W unit and builds S3b on that design. The maintainer then confirmed MC-14764's caps over this pass's QW-1 answer (fixed 1 MiB per file, 64 MiB, 2,000 files), which is withdrawn.

### MC-14692 — The remote asker for unattended runs is not in S3b; it becomes its own later ticket, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Not in this ticket, build later (Recommended)", "Build it in S3b" and "Never / not wanted", the maintainer chose "Not in this ticket, build later": S3b ships assistant-scoped authority, the per-schedule narrowing row and `onException` without the remote approval channel of MC-14218 (the "request additional authorization" outcome). MC-14218 and d0design-P1/P2 stay in force for that later ticket; nothing here refuses the asker. Until it ships, an operation outside a run's authority follows `onException` only (MC-14242). Deferred part: approvals store, routes, viewer dialog and the asker seam; follow-up: #2610, best paired with web push (#2459).

### MC-14693 — The per-schedule authority row is two switches: "May use tools" and "File operations", 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Two switches (Recommended)", "Two switches plus a per-tool list" and "Not in this ticket, build later", the maintainer chose "Two switches": the device-local authority row (MC-14240) set on the set-time card holds "May use tools" and "File operations" (read, create, modify, move in the assistant's workspace; MC-14241's tier), each off by default; the row only narrows what the assistant holds. Delete, external transfer and execution stay off for schedules (MC-14241 separate opt-ins, not offered on the card). Per-tool narrowing is not built; nothing here refuses it later.

### MC-14694 — The Node assistant workspace lives under an operator-set root outside save/, one subfolder per assistant, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), refining MC-14283 for #2457. Offered "Root outside save/, per assistant (Recommended)", "Inside save/ (hidden __ folder)" and "Operator picks each folder", the maintainer chose the first: an operator-set root (default `<cwd>/workspaces`) outside `save/`, one subfolder per assistant; not reachable through the key routes; not carried in `.bin`/`.rtb` (MC-14283).
- **Location part superseded by MC-14760** (maintainer re-ruling, same day): the root defaults to `save/__workspaces/<assistant id>/`, overridable by an environment variable. One subfolder per assistant, unreachable through the key routes and absent from `.bin`/`.rtb` stand.

### MC-14695 — Workspace files are reviewed through the assistant; #2457 ships no file browser, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Through the assistant only (Recommended)", "Read-only browser in #2457", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose "Through the assistant only": Scenario B's review happens in an attended chat where the assistant reads its workspace with its file tools; #2457 ships no browse or download view. Agrees with MC-14763 (browser upload/download deferred, scope cut).

### MC-14696 — On Node, the "notify" exception outcome is a notice shown once on the next open page, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), applying MC-14281 to Node in S3b. Offered "Notice on next open page (Recommended)" and "Not in this ticket, build later", the maintainer chose the first: a `notify` outcome waits as a notice; the next open signed-in page shows it once as a toast plus a browser notification when the page holds notification permission. Real push for Node is web push (#2459).

### MC-14697 — S3b: standing file authority comes from an assistant settings switch plus "Always for this assistant"; deny, skip and notify defined, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer rulings (AskUserQuestion, recommended option each time), plan questions QS-1 and QS-2 (`Agents/stages/2454/PLAN-S3b-S4a.md`). QS-1, offered "Settings switch + Always (Recommended)", "Settings switch only", "Not in this ticket, build later" and "Never / not wanted": a person gives a Node assistant standing file authority in its workspace through a switch in the assistant's settings and through "Always for this assistant" on the attended file approval card; a schedule's "File operations" switch (MC-14693) only narrows it. QS-2, offered "As stated (Recommended)", "Skip is also reported" and "Not in this ticket, build later": `deny` refuses the step, tells the model, finishes the rest and reports once; `skip` refuses, tells the model and finishes with no report of its own; `notify` is deny plus one browser notification (MC-14696).

### MC-14698 — Tool steps of a scheduled run in the imported turn: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QS-3. Offered "Not in this ticket, build later (Recommended)", "In S3b-2" and "Never / not wanted": S3b carries a summary of tool use and exceptions in the outbox record and the imported turn, not each tool step. Deferred part: carrying tool steps into the imported turn; follow-up: #2611.

### MC-14699 — S4a Docker runner: one runner image, a root supervisor dropping Chromium to a non-root user with its sandbox, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QD-1 (security, packaging), applying MC-14690. Offered "One runner image (Recommended)", "Two containers", "Not in this ticket, build later" and "Never / no Docker runner": a `runner` image in which a root supervisor starts the server and runs Chromium as a non-root user with its sandbox on; existing save volumes need no ownership change.
## Pending IDs (block MC-14690..14699 used up)

Lane A assigns IDs from a new block at fold; until then cite them as nodes3b4a-P1..P7.

### nodes3b4a-P1 — The runner key may write only Undo copies and the approval log; every other runner storage write stays refused, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QS-4 (security, persisted). Offered "Allow Undo + log only (Recommended)", "Not in this ticket, build later" and "Never / not wanted": the D-12 backstop (D0 §3) lets the paired runner key write and remove only `consent/folder-undo/*` and `consent/tool-audit.json`, so unattended file changes on Node keep Undo copies (MC-14762's condition) and are logged; every other storage write by the runner key stays refused.

### nodes3b4a-P2 — HTTP MCP tools for scheduled runs: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QS-5. Offered "Not in this ticket, build later (Recommended)", "Yes, under May use tools" and "Never / not wanted": scheduled runs neither see nor call HTTP MCP tools until an external-transfer opt-in is ruled (MC-14241, MC-14693); MC-14768's server path for the runner is built by #2460 but not advertised to scheduled runs. Deferred part: HTTP MCP for scheduled runs; follow-up: #2612.

### nodes3b4a-P3 — A scheduled reply that changed files offers "Undo this reply", 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question QS-6. Offered "Undo this reply (Recommended)", "Not in this ticket, build later" and "Never / not wanted": S3b-2 carries the reply's Undo reference in the outbox record, and the imported reply offers "Undo this reply" as an attended reply does; individual tool steps are still not carried (MC-14698).

### nodes3b4a-P4 — Unattended file changes keep the attended limits for now (20 changes per run, 5 MB, script names), stated on the card and in the report, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), advisor question QA-1 (`Agents/stages/2454/ADVISOR.md` C3). Offered "Keep for now, lift later (Recommended)", "Own limit on the card, in S3b", "No change-count limit" and "Never lift": a scheduled run that may change files keeps the attended limits (the per-reply change limit, default 20, at most 50; files over 5 MB, moves included; program or script names); each refusal is reported with a reason code, and the schedule card states the limits. Deferred part: an unattended change limit of its own and large moves; follow-up: #2613.

### nodes3b4a-P5 — A scheduled run that changed files and then failed or was stopped reports what it changed and offers Undo, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), advisor question QA-2 (C1). Offered "Report it with Undo (Recommended)", "Not in this ticket, build later" and "Never / not wanted": the next open page shows what a failed or stopped run changed and offers Undo; the run needs a carrier that does not depend on a reply.

### nodes3b4a-P6 — A tool-bearing scheduled run checks the daily token limit between tool steps and ends with what it has done, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), advisor question QA-4 (C2). Offered "Check between steps (Recommended)", "Not in this ticket, build later" and "Never": the daily token limit is checked between tool steps as well as before the run; when it is reached the run ends, keeping and reporting what it has done.

### nodes3b4a-P7 — Turning a Node assistant's workspace off and on ends its standing file-change grant, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), advisor question QA-6 (plan r3, S3b-1b). Offered "Yes, give it again (Recommended)" and "No, it stays": standing "Make file changes without asking" rows of a Node assistant are stamped with the server-minted epoch of the workspace switch's turn-on and end when the switch is turned off and on again, as the desktop delete switch does; the person gives the grant again.
