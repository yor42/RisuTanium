# Decisions of #2995 (the chat list beside the plain-text chat view)

Block MC-16870..16879. Asked through AskUserQuestion on 2026-12-26, after sizing.

### MC-16870 — The sidebar shows a simple chat list beside the plain-text view (#2995)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Simple list", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: while a chat is shown as plain text, the sidebar (docked on wide screens, drawer on narrow ones) shows the character's name, New Chat and all chats grouped by folder, the same on both chat screens. Choosing a chat shows it as plain text first (MC-16486). The list has no row menus.
- Reason given in the question: rename, move, copy, import, export and folding act on the selected character, and nothing is selected while the view is open.
- Rejected: each chat screen's own list, opening chats only; the full list with all actions.
- Related: `MC-16481`, `MC-16486`. Replaces part (1) of the scope cut `MC-16485`.

### MC-16871 — Back from the plain-text view returns to where the user came from (#2995)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Where you came from", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: Back and the Close button open the chat that was open normally before the view. They go to Home when the user came from Home, or when that chat did not finish opening. Choosing other chats in the view does not change this.
- Rejected: always Home.
- Related: `MC-505`, `MC-16482`. Replaces part (1) of the scope cut `MC-16485`.

### MC-16872 — The view's "Chat List" button opens the sidebar (#2995)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "It opens the sidebar", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: there is one list. On a narrow screen the button opens the drawer with the chats. On a wide screen it is hidden while the sidebar is open.
- Rejected: removing the button; keeping the view's own list beside the sidebar's.
- Related: `MC-16870`.
