# MC entries from nodews-design (Node assistant workspace #2457 and Utility/Hybrid-on-Node readiness #2460)

Block MC-14760..MC-14769 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14760 — The Node assistant workspace lives under save/, its root overridable by the operator, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), refining MC-14283. Offered "Under save/, root overridable (Recommended)", "Separate folder outside save/" and "Operator must configure it", the maintainer chose the first: each assistant's folder defaults to `save/__workspaces/<assistant id>/`, so it is on the Docker save volume, invisible to the hex-key routes and absent from `.bin`/`.rtb`; an environment variable lets the operator move the root (for example to a bind mount they can drop files into).
- Supersedes MC-14694 (S3b/S4a design pass, same day: root outside `save/`, default `<cwd>/workspaces`). The two disagreed; asked again (AskUserQuestion, recommended option "MC-14760: under save/" against "MC-14694: outside save/"), the maintainer kept this ruling. MC-14694's other parts (one subfolder per assistant, unreachable through key routes, not in `.bin`/`.rtb`) agree and stand.

### MC-14761 — A Node assistant's workspace is off until the person turns it on for that assistant, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Off until turned on (Recommended)" and "Automatic for every assistant", the maintainer chose the first: a per-assistant switch on the Node server creates the folder, and the workspace file tools are advertised only while it is on. Turning it off revokes on the next tool call (MC-14243); the files stay. Tool authority inside the workspace still comes from assistant-scoped grants and the file-operations tier (MC-14240, MC-14241).

### MC-14762 — The Node workspace keeps Undo copies, so the file-operations tier covers it as on desktop, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Keep Undo copies on Node (Recommended)", "Tier without Undo on Node", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: the Undo journal works on the Node workspace, and unattended writes there are covered by the file-operations tier on the same condition as desktop (Undo copies kept).

### MC-14763 — Browser upload and download for the Node workspace: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Not in this ticket, build later (Recommended)", "Browser panel in this ticket" and "Never / not wanted", the maintainer chose the first: in #2457 files reach and leave a workspace only through the host filesystem (the operator copies files in, or mounts the root). Deferred part: a browser upload/download/list panel for a Node assistant's workspace. Follow-up: #2622.

### MC-14764 — Each Node workspace has a cap of 1 GiB and 10,000 files, settable by the operator, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "1 GiB / 10,000 files, settable (Recommended)" and "No cap", the maintainer chose the first: per-assistant default cap of 1 GiB and 10,000 files, changeable by environment variable. A write past the cap is refused with a clear reason and the run continues under its exception policy (MC-14242).

### MC-14765 — Deleting a Node assistant deletes its workspace after a confirmation that names it, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Delete it, confirm shows files (Recommended)" and "Keep the folder", the maintainer chose the first: the assistant delete confirmation names the workspace and its file count, and confirming removes the folder with the assistant.

### MC-14766 — A restore on a Node server leaves workspace files in place and clears their switches and grants, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Files stay, grants cleared (Recommended)" and "Restore empties workspaces", the maintainer chose the first: workspaces are server-local and a `.bin` or `.rtb` restore does not touch their files; it clears tool grants and the workspace switches (MC-3415), so each is turned on again. A folder whose assistant no longer exists is listed for the operator, never deleted automatically.
- Where the list shows (AskUserQuestion, recommended option; offered "Assistant manager, read-only (Recommended)", "Server log at start only" and "Both"): a read-only "workspaces without an assistant" list in the assistant manager on Node pages; removal stays by hand on the host.

### MC-14767 — stdio MCP servers on Node pages: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), for #2460. Offered "Not in this ticket, build later (Recommended)", "Never / not wanted" and "In this design's build tickets", the maintainer chose the first: Node pages hide stdio MCP servers; running them as server processes is its own later ticket with an execution opt-in (MC-14241: execution is a separate class, off by default). Deferred part: server-side stdio MCP. Follow-up: #2623.

- Correction: the question said HTTP MCP servers "still work" on Node pages; at HEAD they are app-only outside Tauri (`src/ts/process/utility/runServerTools.ts`). MC-14768 rules on them.

### MC-14768 — HTTP MCP servers on Node pages are built for #2460, through the server, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion). Offered "Not in #2460, build later (Recommended)", "Build it for #2460" and "Never / not wanted", the maintainer chose "Build it for #2460": Utility and Hybrid runs on Node pages (attended pages and the runner) reach HTTP MCP servers through the Node server, and #2460's build tickets include it. It follows MC-14204..14208 for `${NAME}` keys (server-side substitution; no value in a response) and the private-only posture; it is designed in `Agents/stages/2457/DESIGN.md` and does not reopen stdio MCP (MC-14767).

### MC-14769 — A per-assistant Undo history list for Node workspaces: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Not in this ticket, build later (Recommended)", "In this build" and "Never / not wanted", the maintainer chose the first: #2457 ships Undo per reply and per step in the conversation (MC-14762) and no per-assistant history view. Deferred part: a per-assistant Undo history list for a Node workspace. Follow-up: #2624.
The MC block is used up; the rulings below carry session-local IDs (as d0design-P1..P8 do). Lane A may renumber at fold.

### nodews-design-P1 — A run's virtual-workspace deny rules and hooks also judge its assistant's Node folder calls, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), raised by the senior-advisor challenge. Offered "Yes; none without a workspace (Recommended)" and "No, folder is separate", the maintainer chose the first: when a Utility/Hybrid run has a virtual workspace, that workspace's deny rules and hooks also judge file-tool calls into the assistant's Node folder; a run without a virtual workspace has no deny view for the folder (switch, grants and tier still apply).

### nodews-design-P2 — MCP key slots keep refusing `${NAME}`, also on Node pages, 2026-12-22

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), for the HTTP MCP part of #2460 (MC-14768). Offered "Keep the slot rule (Recommended)", "Allow ${NAME} on Node pages" and "Not in this ticket, build later", the maintainer chose the first: MCP keys are typed into the slot as today and the page never sends a reference; MC-14768's `${NAME}` sentence applies only to keys the existing provider paths already accept.

### nodews-design-P3 — MCP OAuth sign-in on Node pages: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Offered "Not in this ticket, build later (Recommended)", "Build it for #2460" and "Never / not wanted", the maintainer chose the first: on Node pages an OAuth-bound HTTP MCP server is skipped with a reason saying sign-in works only in the app. Deferred part: a server-hosted redirect page and token egress through the Node server. Follow-up: #2625 (F5).

### nodews-design-P4 — Per-workspace Undo journal caps on Node: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), on request R-3 of the S3b/S4a plan (PLAN-S3b-S4a.md, PR #2614). Offered "Not in this ticket, build later (Recommended)", "Per-workspace caps in #2457" and "Never / not wanted", the maintainer chose the first: #2457 keeps the Undo journal's global caps (50 entries, 50 MiB, 30 days); a scheduled run can evict Undo copies an attended page pinned, and the MC-14762 copy and acceptance say Undo may no longer be available. Deferred part: per-workspace (per-root) journal caps on Node. Follow-up: #2626.
