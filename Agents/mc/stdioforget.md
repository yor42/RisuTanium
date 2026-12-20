# MC entries from stdioforget (#2389 remembered stdio programs)

Block MC-13940..MC-13949 (named in lane A's staging brief, 2026-12-20). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-20, unless tagged otherwise.

### MC-13940 — Remembered workspace programs are named by hashing their secrets locally, 2026-12-20

**Maintainer ruling.** The approvals file keeps only an owner key and a hash, so the list names a row by re-hashing the current module and workspace server configs. A workspace server whose env slots hold secrets has those values in its spawn hash. For a workspace row that no secret-free server matched, the list reads the env-slot secrets, hashes them locally and shows the program; the values are never shown, logged or kept. A read that fails leaves the row unidentified.

### MC-13941 — Rows that match nothing stay listed with their own Revoke; no bulk action, 2026-12-20

**Maintainer ruling.** A row whose module or workspace is gone, or whose program no longer matches any current config, is listed under its module or workspace name (or an unknown-owner label) as a program that is no longer set up, with its own Revoke. There is no Revoke all.

### MC-13942 — "Remembered programs" sits in Advanced settings and says Revoke, 2026-12-20

**Maintainer ruling.** The list is a section in Advanced settings next to Workspace tool approvals, and its per-row button says "Revoke" to match its neighbours (the issue's "Forget").

### MC-13943 — Rows of an unloaded module are listed without loading it, 2026-12-20

**Maintainer ruling** (plan OQ-1, option a). A remembered row whose module is held as an unloaded stub is listed under the module name as a program not shown while the module isn't loaded, with its own Revoke. The list loads no module body.

### MC-13944 — Set-up means enabled in the workspace; the section follows its neighbour's visibility; an unreadable file lists nothing, 2026-12-20

**Session decision** (plan OQ-2, OQ-3; interpretations, not new product choices). A workspace row counts as set up only when a server enabled in that workspace matches it. The section uses the same visibility gate as Workspace tool approvals. When the approvals file cannot be read, the section shows only its notice; answers held in memory for that page are not listed and end at reload.
