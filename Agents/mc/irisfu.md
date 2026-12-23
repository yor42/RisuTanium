### MC-15710 — Iris v2 follow-ups (#2770), 2026-12-23: Iris cards in a read-only conversation disable Apply and Discard and say why

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Disable + one line", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: in a format-read-only conversation (the store's own refusal, `readOnlyReason`) Iris cards keep their buttons visible but disabled, with one line saying the conversation is read-only. Open and Load stay usable. Apply and Discard are also refused by the engine before any write. Workspace-gone and assistant-gone conversations are not restricted (Apply works there today).
- Related: `MC-15570`.

### MC-15711 — Iris v2 follow-ups (#2771), 2026-12-23: a decided lifecycle card whose character is gone reads name-free

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Name-free wording", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: a decided create or delete card whose character was later permanently deleted reads without a name (for example "Created a character that is no longer in the library"). The decided item does not store the name; the persisted card format is unchanged.
- Related: `MC-15573`.

### MC-15712 — Iris v2 follow-ups (#2789), 2026-12-23: the Quick Chat compact view gets the same toast fix as the side-chat layer

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Include in this PR", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the opaque full-screen layers of the side chat and of the Quick Chat compact view no longer pause the toast stack, so a toast (including an Undo) stays visible and pressable above them. Every other pattern layer still pauses toasts. Known limit: a compact view shown over an open pattern sheet still hides toasts.
- Related: `MC-15570`.

### MC-15713 — Iris v2 follow-ups (#2769), 2026-12-23: the resident delete card's asset count includes hash-named assets

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Include in this PR", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the delete card's asset count adds hash-named assets to the literal-named ones. A stub (not loaded) character's delete card shows its chat count only: no cheap stub asset count exists (the stub carries no asset list; it sits in a store unit behind an async read).
- Related: `MC-15450`.

### MC-15714 — Iris v2 follow-ups (#2755), 2026-12-23: an off-then-on of reading inside one sync pass is not covered; reads epoch built later

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Not in this ticket, build later", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: this ticket clears a page's conversation read grants when the store2 fast-forward brings an assistant that is absent or not reading. If a peer page turns reading off and on again before this page syncs, `utilityAssistants` shows no net change and the grants stay. Closing that needs a persisted reads epoch (a stored-format change). Deferred part: the reads epoch; follow-up issue #2796.
- Related: `MC-15460`.
