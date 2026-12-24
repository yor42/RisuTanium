# undocaps (#2626) decisions

Block MC-16150..16159, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16150 — Each Node assistant workspace keeps its own Undo copies: 50 changes, 50 MiB, 30 days; amends MC-14833, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2626. Offered "50 changes, 50 MiB (Recommended)", "50 changes, 20 MiB" and "100 changes, 100 MiB", the maintainer chose the first: on a self-hosted server every assistant workspace gets the limits the whole server shared before, so the update itself drops nothing the old rule kept. This is the per-workspace part MC-14833 deferred. The desktop and Android folder Undo keeps its shared limits (not asked; the ticket is Node only).

### MC-16151 — No server-wide limit on the Undo copies of all assistants together, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2626. Offered "No total limit (Recommended)", "Yes, largest one gives way", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: one assistant never removes another's Undo copies. The question stated the bound: at most 100 assistants, about 4.9 GiB when all are full, plus copies left by deleted assistants, which go by the 30-day limit when a page next loads.

### MC-16152 — Operator-settable Undo limits: not in this ticket, build later, 2026-12-24
Kind: scope cut
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2626. Offered "Not in this ticket, build later (Recommended)", "Yes, in this ticket" and "Never / not wanted", the maintainer chose the first. Deferred part: environment variables for the Undo limits of a Node workspace, handed by the server to pages and scheduled runs. Follow-up: #2879.

### MC-16153 — A tab still on the old version may trim Undo history to the old shared limit; the release note says to reload, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2626. Offered "Accept, add release note (Recommended)" and "Block old tabs", the maintainer chose the first: after an update, a tab still running the old build applies the shared 50-change limit when it changes a workspace file, which can remove older Undo copies of every assistant until it is reloaded. Workspace files are not affected. The journal's index version is not raised for this. The release note tells people to reload open tabs after updating.
