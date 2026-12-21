# File tools authority rulings (ticket session filetools, 2026-12-21)

Source: maintainer answers to the sizing questions of Agents/stages/2411/SIZING.md (AskUserQuestion, 2026-12-21), after the MC-778 grilling step. Tickets #2411, #2412, #2465. MC block 14390..14399 (14396..14399 unused).

### MC-14390 — #2411: the file-changes tier covers the workspace folder now, grants later, 2026-12-21

Kind: scope cut

- Ruling (maintainer): "this reply" and a saved "always" for file changes (create, modify, move: the MC-14241 file-operations tier) are built for the workspace-bound folder. The assistant folder-grant path (grants file v2, access manager, auto-create) is not part of this ticket.
- Deferred part: the grant-path tier. Follow-up issue to be filed by lane A (build with the access manager and auto-create stages).
- A saved "always" is workspace-scoped and the card and Settings row say so; a later schedule row can only narrow it (MC-14240).

### MC-14391 — #2411: a covered change shows no card; Undo and the log are the review, 2026-12-21

Kind: product ruling

- Ruling: once covered, a change runs without a card and appears in the step list with its Undo and in the audit log. A change with no Undo copy (file over 5 MiB, unusable journal), a runnable, an instruction-file write or a Once grant still shows the card. Overwriting an existing file or moving onto an existing target is covered only when Undo keeps the old content.
- One shared count per reply, default 20, adjustable 1 to 50 (MC-12923 values); it resets each reply, a revoke ends it, and the cards come back when it is spent.
- Not wanted for now: a new after-the-fact diff view.

### MC-14392 — #2465: the delete opt-in is one device-wide switch, off by default, 2026-12-21

Kind: product ruling

- Ruling: real-folder deletes may get "this reply" and a saved "always" only while a device-wide Settings switch is on. The switch is off by default, device-local (never in the database, .bin or .rtb), and a restore or import clears it like tool approvals (MC-3415). Turning it off applies on the next call and ends live delete allowances (MC-14243).
- A covered delete is a permanent delete that runs only when Undo keeps a copy of the file; otherwise the card shows. No Recycle Bin.
- The delete card offers both "this reply" and "always" while the switch is on.
- Per-assistant opt-in waits for assistant folder grants (not built); a schedule row can only narrow (MC-14240).

### MC-14393 — #2412: everything inside a bound sync folder is refused to the assistant folder tools, 2026-12-21

Kind: product ruling

- Ruling: assistant folder tools refuse reads, lists, walks and writes inside the bound sync folder on every call, natively; a folder pick inside it is refused; a parent folder stays allowed and skips that subtree. No override and no warn-only mode. An unreadable sync record counts as no sync folder (designer's choice).

### MC-14394 — #2412: extra credential classes in the global floor are deferred, 2026-12-21

Kind: scope cut

- Deferred part: browser profile trees, .kube, .azure, gcloud config, .password-store, .pgpass, .kdbx, .ppk added to the floor. Follow-up issue to be filed by lane A.

### MC-14395 — #2412: a sync record this build cannot read counts as no sync folder, 2026-12-21

Kind: product ruling

- Ruling (maintainer): a sync-folder record that is corrupt, unreadable, written by a newer version or of an unknown kind does not make the assistant folder tools refuse; it counts as no sync folder. The record is kept untouched. Only an Ok record that names a root is honoured (amends the MC-14393 unreadable-record default to cover Newer and UnknownKind).

### MC-14396 — #2411: the per-reply limit for covered file changes is a device-local setting, 2026-12-21

Kind: product ruling

- Ruling (maintainer): the per-reply limit (default 20, adjustable 1 to 50) is stored device-locally in `consent/folder-change-limit.json` beside the saved "always" rows it limits. It is never in the database, .bin or .rtb. A restore leaves it (it grants no authority); older builds ignore it.
