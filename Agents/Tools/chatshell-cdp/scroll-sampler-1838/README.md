# Scroll sampler (#1838)

`sampler.js` is injected into the page over CDP and records, per animation frame, `scrollTop`, `scrollHeight`, the mounted container count, the summed container heights and the topmost visible row with its offset. It also logs every script write to the scroller (`scrollTop=`, `scrollTo`, `scrollBy`, `scrollIntoView`, with a short stack) and every `contentvisibilityautostatechange` on the rows. It changes nothing in the app apart from wrapping those setters until `restore`.

`cdp1838.mjs <devtools-port> <cmd>`: `info`, `inject`, `arm` (one-shot: injects and starts the moment a `chat-message-list` node appears, so a fresh chat open is sampled from its first frame), `start`, `stop`, `dump <prefix>`, `restore`, `settop <px>`, `scroll <up|down> <px/s> <seconds>` (CDP touch events), `eval <expr>`.

Needs the chat shell switched on (`localStorage` `risuChatShell.enabled` = `1`) and the default theme, or the page has no `chat-message-list`. The `cvSkipped` column of the frames is unreliable (`checkVisibility` reported 0 skipped while the state-change events show 27 skipped rows); the anchor index is the topmost visible row, not the oldest mounted one; use the events. Synthetic fixtures only; own DevTools port only.
