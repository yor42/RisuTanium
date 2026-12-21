### MC-14502 — Ticket 2407 (refs #2150), 2026-12-21: the "folder access may come back after a restart" notice on assistant delete

- Tag: assistant delete UI. Kind: product ruling. Date: 2026-12-21. Sweep ref: none.
- Source: `MC-13171` (the notice belongs to the delete UI; a scope cut per the Kind tags in `Agents/mc/kindtags.md`), #2407; copy per `docs/workflow/ui-copy.md`.
- Alternatives rejected: blocking the delete (`MC-13171` already chose to proceed); a notice on the confirm dialog (the outcome is unknown until the revoke ran); a notice inside the detail view (it closes with the delete).
- Related: `MC-13171`, `MC-13173`.

**What was decided.** When the grants step's native revoke is refused, not saved or throws, the delete still completes and the manager shows one dialog after it: "Assistant deleted. Its folder access wasn't saved as removed and may come back after the app restarts." (`utility.manager.deleteGrantsNotSaved`, all 7 locales). Mechanism: a step's `remove` may return a note (`AssistantDeleteNote`, now only `grants-not-saved`); `deleteAssistant` returns `{ ok: true, notes }` only when a note exists, so the plain `{ ok: true }` is unchanged. Not asked of the maintainer: the wording follows the MC-13171 premise and the ui-copy rules; the maintainer may reword. The boot reconcile (`folderGrantsAtBoot`) already revokes grants of assistants that no longer exist; the notice does not promise that.
