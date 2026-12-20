# MC entries from rtbguard (#2396 stage B+G)

Block MC-14020..MC-14029 (named in lane A's staging brief, 2026-12-20). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-20 unless tagged otherwise.

### MC-14020 — Restore keep-alive: notice wording, foreground service, no wake lock, guard only, 2026-12-20

**Maintainer ruling** (lane A staging brief). The foreground notification gets a restore-specific title through the ui-copy skill instead of "Working..."; a foreground service for restore is settled (MC-260 item 6); at the long-run limit the restore keeps going and the notice says the system limited background running; no partial wake lock for the restore now (only after probes P2/P4 show it helps); guard now, no resume cursor or native loop unless a process kill is shown.

### MC-14021 — A backup load registers its own in-flight kind with a 24 h ceiling, 2026-12-20

**Session decision under MC-14020.** `beginBusy('backupLoad')` begins an in-flight `restore` token (24 h backstop) instead of the 2 h `busy` token; every other busy kind is unchanged. The token is what gives the notice its restore title, and the longer ceiling closes the 2 h gap in which the notice and service would end while the copy went on. The platform's own foreground-service limit (API 35 dataSync) still applies and is reported through MC-14022.

### MC-14022 — The pause line and the limit line live on the notification, not the card, 2026-12-20

**Session decision under MC-14020.** The restore card is only on screen while the page is in front, so a "paused in the background" line there would be read only after the pause ended. The line goes to the foreground notification instead: sent on `visibilitychange` to hidden, before a frozen page can stop running, and removed on return. After the system ends the service on its time limit while a restore is in flight, the next time the page shows the notice is started again with the limit line (a service cannot be started from the background); the flag clears when no work is in flight. No debounce: a short blip only re-sends a notification text. The card and its existing "keep the screen on and this app in front" subtitle are unchanged.

### MC-14023 — Three new keys, all locales, 2026-12-20

`keepAliveRestoring` ("Restoring backup..."), `keepAliveRestoreHidden`, `keepAliveRestoreLimited` in en.ts and the seven locales (translator dispatch rtbguard-tr1; localeParity passes). Wording is session-drafted under the ui-copy skill; the maintainer may edit it.
