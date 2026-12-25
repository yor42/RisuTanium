Block MC-16260..16269. Raised in #2901 (restart loop after a chat that runs the page out of memory). Asked through AskUserQuestion on 2026-12-25.

### MC-16260 — A chat the launch reopened is remembered again only once the user uses it (#2901)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Home", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when the app reopened the last chat by itself, nobody used it, and the app died with it on screen, the next start shows Home. The chat counts as used after a touch, a key press or a scroll, or when the user leaves the app; it is then reopened at the next start as before. Narrows MC-1310 for this one case.
- Rejected: remembering it again after 60 seconds open; always reopening it once it opened.
- Related: `MC-1310`, `MC-1161`, `MC-1288`.

### MC-16261 — A chat that had not opened yet is not reopened at the next start (#2901)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Home", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: when the user taps a chat and the app is closed or dies before the messages appear, the next start shows Home. This includes a chat that is only slow, or still waiting for auto-translate.
- Rejected: opening the character that was open before the tap.
- Related: `MC-1310`, `MC-16260`.

### MC-16262 — A safe way to open a chat that runs the page out of memory is built later (#2901)

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Not in this ticket, build later", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: #2901 only stops the restart loop. Tapping such a chat still ends in a page death with no explanation.
- Deferred part and follow-up: a safe open, for example the raw text after a page death, is #2904.
- Related: `MC-16111`, `MC-1161`.

### MC-16263 — Two opens that keep the memory they had are accepted (#2901)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, acceptable", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: an exception to MC-16261, with no follow-up issue. (1) Switching to another chat of the same character keeps the character remembered, so if that chat ends the page, the app reopens it once more and then shows Home. (2) Tapping an archived character from inside another chat keeps the open chat remembered until the archive has loaded, so an app that ends meanwhile reopens the chat the user came from.
- Rejected: Home in both cases, now or in a later ticket.
- Related: `MC-16260`, `MC-16261`.

### MC-16264 — An archived character tapped on Home leaves the last character remembered while it loads (#2901)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, acceptable", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: an exception to MC-16261, with no follow-up issue. When the launch reopened nothing, the last character is still remembered on Home. If the user then taps an archived character and the app ends while it loads, the next start opens the last character, not Home.
- Rejected: clearing the memory at the tap, with a put-back when the archive cannot be loaded.
- Related: `MC-16261`, `MC-16263`.

### MC-16265 — Tapping the archived character the launch is already loading counts as the launch's open (#2901)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, acceptable", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: MC-16260 applies to that chat although the user tapped it. If the app dies with it on screen before any use, the next start shows Home. A touch, a key press, a scroll or leaving the app makes it remembered as usual.
- Rejected: tracking which of the two opened the chat.
- Related: `MC-16260`.

### MC-16266 — The installed 0.1.4 may be uninstalled from one Note 9 for the #2901 rows

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-25: "Yes, uninstall it", recommended). Date: 2026-12-25. Sweep ref: none.
- Decided: `io.github.yor42.risutanium` may be uninstalled on the Note 9 `29f3cde9193f7ece`, for this run only, because the installed 0.1.4 (versionCode 1004) refuses the 0.1.3 test apps as a downgrade. The app's data there is lost.
- Deferred part and follow-up: none. A standing rule for version downgrades was not asked; MC-3874 still covers a signer mismatch only.
- Related: `MC-3874`, `MC-1666`.
