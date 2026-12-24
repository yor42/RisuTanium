# #2840 character onboarding UI port rulings

Block MC-15980..15989. Raised in #2840 (UI half of upstream `450a598aa` and `978655854`). Asked through AskUserQuestion on 2026-12-24, after the maintainer brought the onboarding UI into the parity release (MC-15970, MC-15971).

### MC-15980 — HTML-mode onboarding writes chat variables live, and Skip restores them
Kind: product ruling
Recorded 2026-12-24. Upstream writes the bound chat variable on every click and input event in HTML mode, so Skip left partial answers in the chat; form mode writes only on Done. The maintainer chose "Write live, Skip reverts": HTML mode keeps upstream's live writes, so a card's live CBS preview keeps working, but the values of the variables the onboarding touches are snapshotted when it opens, and Skip or closing without Done restores them, so Skip leaves the chat unchanged. Done keeps the written values. Rejected: exact upstream behaviour (Skip keeps writes) and staging every write until Done.

### MC-15981 — The full custom onboarding layout always shows an app-owned exit chip, and Android Back closes it
Kind: product ruling
Recorded 2026-12-24. Upstream's full custom layout covers the viewport (z-50, no backdrop) and hides the app's Skip/Done bar whenever the card's HTML contains an action element, found by DOM presence even when invisible; only Escape (keyboard) always closes it. The maintainer chose "Always-on app chip + Back": a small app-owned chip, labelled as card onboarding and offering Skip/close, stays visible in a corner even when the card supplies its own action buttons, and Android Back closes the layer. The label also marks the layer as card content, which limits UI spoofing. Rejected: upstream's rule plus Back only, and a visibility heuristic on the card's action element.

### MC-15982 — The UI-S chat shell gets the onboarding banner, floating button and menu entry in #2840
Kind: product ruling
Recorded 2026-12-24. Upstream adds the onboarding banner, floating button and chat-menu entry only to the classic chat screen; the fork's UI-S chat shell (opt-in preview, off by default) has its own floating buttons and menus. The maintainer chose "Include in this PR": shell users get the same entries as classic users.

### MC-15983 — Studio gets an onboarding editor in #2840
Kind: product ruling
Recorded 2026-12-24. Upstream puts the onboarding editor in the classic character settings panel, after the trigger list; the fork's Studio character detail view has no onboarding editor. The maintainer chose "Include in this PR": the editor goes into the classic panel and Studio's character detail view.

### MC-15984 — Studio onboarding edits save directly and are not in Studio undo history in #2840
Kind: scope cut
Recorded 2026-12-24. Studio's history service holds only flat values (text, bool, number, list), and `character.onboarding` is a nested object with question arrays. The maintainer chose "Direct save, note, undo later": the Studio onboarding form writes straight to the live character, as the classic panel does, edits are not undoable in Studio, and a visible note says so. Deferred: Studio undo support for onboarding edits, tracked in #2850. Rejected for this ticket: an onboarding history kind now, and a read-only summary with a link to the classic editor.

### MC-15985 — Switching the selected chat while an onboarding is open closes it and restores its variables
Kind: product ruling
Recorded 2026-12-24. When the selected chat changes while an HTML onboarding is open (a hotkey or a plugin), the layer closes as a close without Done under MC-15980: the variables it wrote in the chat it opened for are restored, and the onboarding stays pending there. No toast; the banner reopens it. Rejected: upstream's behaviour of following the new chat, where later writes land in a chat the restore does not cover.

### MC-15986 — A process kill during an open HTML onboarding leaves its live writes in place
Kind: product ruling
Recorded 2026-12-24. If Android kills the app or it crashes while an HTML onboarding is open, the Skip/close restore of MC-15980 never runs, so the live writes stay in the chat and the onboarding stays pending. The maintainer accepted this as a known limitation named in the PR: no open-time snapshot is persisted. Rejected: persisting the snapshot in this PR, and a follow-up to build it.

### MC-15987 — The onboarding editor is hidden for private characters in both the classic panel and Studio
Kind: product ruling
Recorded 2026-12-24. Studio hides a private character's (license `private`) HTML form. The maintainer chose the same rule for the onboarding editor in both the classic character panel and Studio; the onboarding itself still runs for users of that character. Rejected: showing the editor in both, and showing it in classic only.

### MC-15988 — Top-layer card content may cover the onboarding exit chip; Back and Escape stay the guaranteed exits
Kind: product ruling
Recorded 2026-12-24. Gate 1 found that card HTML in the full custom layout can cover the MC-15981 chip through the HTML popover attributes (and a user-started fullscreen video), which the chat-message sanitizer already allows, as it does for chat bodies. The maintainer accepted this as a known limitation named in the PR: the onboarding sanitizer stays the chat config plus the four onboarding attributes, and Android Back and Escape remain the exits that always work. Rejected: re-raising the chip into the top layer after a card popover opens, and stripping the popover attributes from onboarding HTML.

### MC-15989 — Onboarding stays available on chats showing the legacy cold-load error
Kind: product ruling
Recorded 2026-12-24. Onboarding is gated off while a chat's first message is a cold-storage pointer (Gate 1 F1), but a chat showing the legacy cold-load error text keeps a stub `scriptstate` until Retry merges the stored blob in. If a plugin triggers Retry behind an open HTML onboarding, closing it can delete a key the retry restored. The maintainer chose "Offer it, name the residual": onboarding stays available on such chats, and the plugin-retry case is named as a known limitation in the PR. Rejected: hiding onboarding on error-state chats until a retry succeeds.

Addendum, same day (asked after Gate 1 round 2; the session's MC block was used up, so it is recorded here as the same kind of plugin-driven residual): if a plugin with database access replaces the selected chat or character object with a copy while an HTML onboarding is open, the restore runs on the captured, now detached object, so the copy keeps the onboarding's writes. The maintainer chose "Name as residual": it is listed as a known limitation in the PR, with no extra code. Rejected: finding the replacement by character and chat id and restoring there.
