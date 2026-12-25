Block MC-16340..16349. Raised in #2699 (conflict row for a saved Utility or Hybrid conversation both pages changed). Asked through AskUserQuestion on 2026-12-25, each with a preview.

### MC-16340 — A conversation both pages changed is asked in the existing conflict dialog (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Existing conflict dialog", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: a saved Utility or Hybrid conversation that both pages changed becomes one more row (keep mine, keep theirs, keep both) in the dialog of MC-2028. One Apply settles every row and saving goes on. It replaces the park MC-14666 left.
- Rejected: a row inside the conversation on the Utility screen.
- Related: `MC-2028`, `MC-14666`, `MC-15262`.

### MC-16341 — The conversation row starts on keep both (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Keep both", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the row starts on keep both, as every row does (MC-2033). The dialog cannot be dismissed, only applied, and neither version is touched until Apply.
- Rejected: nothing selected, with Apply disabled until each conversation row is answered.
- Related: `MC-2033`.

### MC-16342 — Keep both on a conversation: this tab's version becomes "(Copy)" and the view stays on the original (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Mine becomes "(Copy)", view stays", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the original conversation holds the other tab's version. This tab's version becomes "<title> (Copy)", then "(Copy 2)" and so on. The view stays on the original. Same as chats (MC-2034).
- Rejected: the view follows the copy; the other tab's version becomes the copy.
- Related: `MC-2034`.

### MC-16343 — The other page takes the result of a conversation choice quietly (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Update quietly", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: a page with nothing unsaved takes the result at its next save check with no message, as for chats. After keep both it keeps its own version and gains the copy in History. After keep mine its open conversation changes to the chosen version.
- Rejected: a short notice when the open conversation is replaced, now or in a follow-up.
- Related: `MC-14665`.

### MC-16344 — A workspace change only the other tab made is taken instead of stopping the page (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Include in this PR (same area)"; "build later" was recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when only the other page changed the workspaces kept in the app, this page takes the change, so MC-16343 also holds for a Hybrid reply that wrote a file. It is part of #2699.
- Related: `MC-16343`, `MC-16345`.

### MC-16345 — Workspaces changed in both tabs still stop the page (#2699)

Kind: scope cut

- Tag: decisions (part of the option chosen for MC-16344, which said so). Date: 2026-12-25. Sweep ref: none.
- Decided: workspaces both pages changed park the page as today. Deferred part: a rule for workspaces both pages changed. Follow-up issue: #2939.
- Related: `MC-16344`.

### MC-16346 — A side chat's conflict row names its character (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Add the character for side chats", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the row reads "Conversation: <title>"; for a side chat or an imported Iris chat it reads "Side chat with <character>: <title>".
- Rejected: the title only; the title with the last-changed time.
- Related: `MC-16340`.

### MC-16347 — The copy gets the original's "forget" marks (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, copy the marks", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: a message memory was told to forget, or a chat left out of memory, stays so in the copy keep both makes. Part of #2699.
- Rejected: a follow-up; treating the copy as a new conversation.
- Related: `MC-16342`.

### MC-16348 — When a copy would not fit in the store, the page stops saving as today (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Stop saving, as today", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: if the copy would need a page past the store's limit of 4,096 conversation pages, the page parks with today's prompt and no row is shown, so no conversation is dropped silently.
- Rejected: a row that offers only keep mine and keep theirs.
- Related: `MC-16341`.

### MC-16349 — Another tab's workspace change is taken at once, also while a reply here uses that workspace (#2699)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Take it at once", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the take of MC-16344 does not wait for a running reply. A reply that read a file before the change and then rewrites the whole file replaces the other tab's text; that is accepted, as two replies in one tab can already do it.
- Rejected: waiting until the reply ends, as conversations do (MC-15122).
- Related: `MC-16344`, `MC-15122`.
