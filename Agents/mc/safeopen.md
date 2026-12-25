Block MC-16480..16489. Raised in #2904 (a safe way to open a chat whose text runs the page out of memory). Asked through AskUserQuestion on 2026-12-25.

### MC-16480 — The offer of a plain-text open comes when the chat is tapped again (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Ask when the chat is tapped again", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the restart after a page death stays silent (MC-1161). When the user next taps a chat that had not finished opening when the app ended, a question comes first, with "Open as plain text", "Open normally" and "Cancel". The app cannot always tell a crash from a force-stop, so the text says only that the chat didn't finish opening.
- Rejected: a notice on Home at the next start; opening as plain text without asking.
- Related: `MC-1161`, `MC-16261`, `MC-16262`.

### MC-16481 — The plain-text view allows reading, copying, editing and deleting, not sending (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Read, copy, edit and delete", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: messages show their raw text, with no card layout, scripts, background or translation. Sending is off, because building the prompt reads the same text again. The greeting belongs to the card and is edited in Studio. The view offers "Open normally".
- Rejected: reading and copying only; everything, sending included.
- Related: `MC-16111`, `MC-16480`.

### MC-16482 — The question returns until the chat has opened normally once (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Until it opens normally once", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: every tap on such a chat asks, until that chat has once finished opening the normal way. Opening it as plain text does not end the question.
- Rejected: asking only at the next tap.
- Related: `MC-16480`.

### MC-16483 — Any chat can be opened as plain text from its menu (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, in this ticket"; the recommended option was "Not in this ticket, build later"). Date: 2026-12-25. Sweep ref: none.
- Decided: a chat's menu gets an "Open as plain text" item, on both chat screens, without a failed opening first. It opens the same view as MC-16481.
- Rejected: building it in a later ticket; never.
- Related: `MC-16481`.

### MC-16484 — The launch goes to Home when the remembered character's current chat did not finish opening (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, go to Home at once", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: amends MC-16263 part (1). When the launch would reopen a character whose current chat had not finished opening when the app ended, it shows Home at once, without a question. MC-16263 part (2) is unchanged.
- Rejected: reopening the chat once more and then showing Home.
- Related: `MC-16263`, `MC-1310`, `MC-16480`.

### MC-16485 — Two parts of the plain-text open are bounded for this ticket (#2904)

Kind: scope cut

- Tag: decisions (two maintainer answers via AskUserQuestion, 2026-12-25: "To Home, chat list around it later" and "Here if #2192 has merged, else later", both recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: (1) Back from the plain-text view goes to Home, also when it was opened from the menu of a healthy chat. (2) A notification that names chat B, while the character's current chat A had not finished opening, asks about A first. This is fixed here if #2192 has merged when this is built; otherwise it is a known limit.
- Deferred part and follow-up: (1) the character's chat list beside the plain-text view; (2) the notification fix, if #2192 has not merged. Filed on 2026-12-26 as #2995 (1) and #2996 (2); #2192 had not merged.
- Related: `MC-16481`, `MC-16483`.

### MC-16486 — The plain-text open offers the character's other chats, a new chat and Stop (#2904)

Kind: product ruling

- Tag: decisions (two maintainer answers via AskUserQuestion, 2026-12-25: "Yes, in this ticket" twice; the recommended option was "Not in this ticket, build later" both times). Date: 2026-12-25. Sweep ref: none.
- Decided: (1) the question or the plain-text view offers the character's other chats and a new chat, so that a chat that cannot open never blocks the rest of the character. (2) While a reply is running in the chat shown as plain text, the view shows that and lets the user stop it. Editing and deleting are off until it ends.
- Decided on 2026-12-25 in a second round (AskUserQuestion: "As plain text first" and "Discard it", both recommended): (3) another chat or a new chat picked in the plain-text view is shown as plain text first, with "Open normally" there. (4) Stop on a reply that Android still receives after a restart discards the received text that is not in the chat yet; text already in the chat stays.
- Rejected: building either in a later ticket; never; opening the other chats normally at once; keeping the received text, now or later. Asked again after the senior advisor named the cost of (4), the maintainer kept both kinds of Stop ("Keep both", recommended).
- Related: `MC-16480`, `MC-16481`.

### MC-16487 — An archived chat opened as plain text is restored like a normal open (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Restore it, like a normal open", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the chat leaves the archive and its last date changes, as in a normal open. It is the one case where opening as plain text by itself changes saved data.
- Rejected: showing it without restoring; refusing with a notice.
- Related: `MC-16481`.

### MC-16488 — Which chat is open after a delete or an import (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Open the next chat that isn't affected", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: the app opens another chat of the same character that is not affected. If all remaining chats are affected, it goes to Home. No question appears.
- Decided on 2026-12-25 in a second round (AskUserQuestion: "The imported chat", recommended): after importing one of the app's own chat files, the imported chat is open, the first one if there are several, as with chats from other apps today.
- Rejected: always going to Home after a delete; staying on the chat that was open before an import; leaving the import to a later ticket.
- Related: `MC-16480`.

### MC-16489 — One wrong question after a kill right after leaving a chat is accepted (#2904)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, acceptable", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: if the app is killed within about 2 seconds after a chat opened or was left, the removal of its mark may not have reached the disk, and the next tap can ask once without cause. "Open normally" ends it.
- Decided on 2026-12-25 in a second round, after the senior advisor (AskUserQuestion: "Yes, note it in the parser", recommended): the mark is written inside the text parser, not by a list of callers. The same limit then also covers a return from Settings, Studio or the manager, and a chat that has not parsed anything yet: the next parse of any kind counts as an opening for about half a second, and a kill in about 2 seconds around it can lead to one question without cause.
- Rejected: a native store that saves at once; keeping the list of callers and adding only the missing one.
- Related: `MC-16480`, `MC-16482`.
