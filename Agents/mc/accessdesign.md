# MC entries from accessdesign (#2636 sizing: access manager D1-4 and auto-create)

Block MC-14940..MC-14949 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14940 — A chat with a workspace folder uses only that folder; the assistant's grants apply in chats without one, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2636, #2510, MC-13378.
- Asked: an assistant can hold folder grants and a chat can also have a workspace folder; a run holds one or the other. Offered "Workspace wins (Recommended)", "Both in one run", "Grants win", "Not in this ticket, build later". Answer: **Workspace wins.** A run in a chat with a workspace folder gets only that folder; the assistant's grants enter runs of chats with no workspace folder. The chat shows that the grants are paused in that chat. A run holding both is not built (no follow-up filed; it can be asked again if wanted).

### MC-14941 — Auto-create ships on a small native per-run create counter; the plan ledger stays with D3, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2636, MC-12923, MC-12926, MC-12927, MC-12940, MC-12941, BATCH-GRANT-DESIGN.
- Offered "Small counter now (Recommended)", "Full plan ledger first", "Not in this ticket, build later", "Never / not wanted". Answer: **Small counter now.** Auto-create (MC-12923: saved with Remember, cap 1..50, runnables always carded, never on Once) is honoured through a small native per-run create counter bound to the grant. The BG-1 plan ledger (batch approval, cross-root transfers) is not a prerequisite; it stays with D3 as its own later stage. MC-12927's layering (auto-create on BG-1) is amended in that part.

### MC-14942 — A saved "always" for file changes on a grant lives in the grant's own row of the native grants file, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option; persisted format). Related: #2510, #2608, MC-14390, MC-14600.
- Offered "In the grant row (Recommended)" and "In the tool-grants list". Answer: **In the grant row.** On desktop, the saved "always" for file changes (create, modify, move; the MC-14241 file-operations tier) on an assistant folder grant is one field of the remembered grant's row in the native grants file (v2). Narrowing, re-picking or revoking the grant ends it in the same write. Node (#2608) keeps its own store; the two models are not merged.

### MC-14943 — The grants file moves to v2 and every save writes v2, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option; persisted format). Related: MC-350, MC-12940.
- Offered "Always v2 (Recommended)" and "v1 until needed". Answer: **Always v2.** The new build reads v1 and v2 (forward migration: v1 rows load with the new fields absent) and writes v2 on every save. An older build that reads a v2 file keeps it byte for byte and honours no remembered grants until "revoke all", as today for an unreadable file.

### MC-14944 — Assistant folder grants get the delete "this reply" and saved delete "always" now, under the delete switch, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option; persisted format). Related: MC-14392, MC-14398, MC-14942, MC-14943.
- Offered "Yes, build now (Recommended)", "Not in this ticket, build later", "Never / not wanted". Answer: **build now.** Grant deletes get "this reply" and a saved delete "always" in the grant row (v2), only while the device-wide delete switch is on; turning the switch off clears them. A covered delete still runs only when Undo keeps a copy (MC-14392).

### MC-14945 — Session "always", two counts and turning auto-create down, 2026-12-22

Kind: product ruling

- Tag: maintainer answers (AskUserQuestion, three questions, each the recommended option). Related: MC-12923, MC-14391, MC-14941, MC-14942.
- A Session grant may carry a saved "always" for file changes; it is held in memory and ends with the Session grant (restart or reload). Offered alternative: Remembered grants only.
- On a grant with auto-create and a file-changes "always", an uncarded new file spends the grant's auto-create count first and never the shared per-reply count; once that is spent, the file-changes cover may cover it under its own count. Offered alternative: the shared count always.
- Turning auto-create off or lowering it applies at the run's next create; the run keeps its access and a saved "always" stays (no file right was removed). Offered alternative: treat it as a narrow.

### MC-14946 — Which chats get the grants, and what the chat and bind confirm say, 2026-12-22

Kind: product ruling

- Tag: maintainer answers (AskUserQuestion, three questions, each the recommended option). Related: MC-14940, MC-14517, MC-14498, plugin-provider ruling of 2026-12-22.
- A chat whose workspace folder is consented on this device counts as a workspace chat even while that folder is missing (the usual missing-folder notice; grants stay paused). A workspace with no folder on this device gets the grants. Offered alternative: grants take over while the folder is missing.
- The bind confirm adds one line when the assistant holds folder access: this chat can use the assistant's folders unless it has a workspace folder. Offered alternative: no change.
- A chat on a plugin-provided model: the plugin interface gives no tools (a technical limit, not a security refusal), so the chat's folder line says the model can't use tools and folder access is paused there; the reply runs as usual. Offered alternative: silence. Gate 1 of the run-producer stage confirms the no-tool-channel premise; if plugins can take tools, nothing refuses them for security reasons.

### MC-14947 — The access manager: folder name the assistant sees, confirms, and where app-wide revoke-all lives, 2026-12-22

Kind: product ruling

- Tag: maintainer answers (AskUserQuestion, three questions, each the recommended option). Related: MC-12540, MC-12541, D1-DESIGN section 10.
- The name sent to the model (never the path) is shown as "Name the assistant sees", defaults to the folder's own name and is editable when adding. Offered alternatives: the folder name fixed; neutral names.
- Remove and Narrow act at once with no dialog, with one line beforehand when they end a saved "always" or the Undo of past changes; only "Remove all" asks for confirmation. Offered alternative: confirm every removal.
- Each assistant's manager has its own "Remove all"; the app-wide revoke-all appears only in the "saved folder access can't be read" notice, behind a confirm. Offered alternative: also a permanent Settings control.

### MC-14948 — Access ended mid-reply refuses the next file call and the reply continues, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: MC-12541, MC-12544.
- When folder access is narrowed or removed while a reply runs, the next file call is not run; its step says folder access changed, the model receives that refusal and finishes its reply. Offered alternative: stop the reply.

### MC-14949 — Folder grants in scheduled runs and sub-tasks: not in this ticket, build later, 2026-12-22

Kind: scope cut

- Tag: maintainer answer (AskUserQuestion, recommended option "Later, say so now"; also offered "Later, no line" and "Never / not wanted").
- Decided only to bound #2636: scheduled runs and sub-tasks stay grant-free in its stages, and the manager says folder access works in chats only. Deferred part: grants in scheduled runs and sub-tasks. Follow-up: #2679.
