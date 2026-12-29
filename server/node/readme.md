# RisuTanium Node Server

This is the Node.js server for RisuTanium, for self-hosting purposes, who want to run RisuTanium on their own server remotely instead of using the hosted upstream RisuAI site, for privacy or other reasons.

## Environment variables

- `PORT`: the port the server listens on. Default `6001`.
- `HOST`: the address the server binds, for example `127.0.0.1` to accept only local connections. Unset or blank, the server listens on every interface.
- `TRUST_PROXY`: set this when the server runs behind a reverse proxy, so the rate limits see the client's address and not the proxy's. It is read as follows: `true` or `false` (any case) set the Express `trust proxy` setting to that boolean; a whole number is a hop count (`1` trusts one proxy in front of the server, `0` trusts none); any other value (an address, a subnet such as `10.0.0.0/8`, a comma-separated list, `loopback`) is passed to Express unchanged. Unset or blank leaves the setting off. Prefer a hop count or a subnet: `true` trusts every proxy, so a client can send its own `X-Forwarded-For` to get around the per-IP rate limits, and express-rate-limit logs `ERR_ERL_PERMISSIVE_TRUST_PROXY` for it. Without this setting, a request that carries `X-Forwarded-For` logs `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`.
- `RISU_ALLOWED_ENV`: a comma-separated list of extra environment variable names that the proxy (`/proxy`, `/proxy2`, `/proxy-library` and the stream jobs) may substitute for a `${NAME}` reference. Names of the form `RISU_<NAME>_KEY` and `RISU_<NAME>_TOKEN` are always allowed; any other name must be listed here. A whole header value or query value of the form `${NAME}` (after an optional `Bearer`, `DeepL-Auth-Key`, `Key` or `Token` prefix) is replaced by the environment value on the server, for any destination host, so the value never reaches the page. A name that is not allowed, not set, empty or multi-line answers 400 `SECRET_REF_UNAVAILABLE` before anything is sent. `/api/env-secret` no longer returns values and answers 404 to every call. Features that send from the browser without the proxy, or sign or mint in the page, refuse a `${NAME}` reference on a Node page (Vertex, Bedrock, Stable Horde, the NanoGPT balance, subscription and model lists, OpenRouter model lists, ElevenLabs and Hugging Face TTS, Stability, the Google Cloud tokenizer, the Playground subtitle, DeepLX, localhost plain-fetch and userscript requests); see the wiki page "API Keys from Environment Variables".
- `RISU_PROXY_ALLOW_PRIVATE`: set to `1` to let the server's proxy (`/proxy`, `/proxy2`, `/proxy-library` and the stream jobs) reach devices on the local network (`192.168.x`, `10.x`, `172.16-31.x`, link-local, `*.local` names and the `100.64.0.0/10` range VPN overlays such as Tailscale use). LAN model servers need it. Without it only loopback (`localhost`, `127.x`, `::1`) and, for `/proxy`, `/proxy2` and `/proxy-library`, public addresses are reachable; a private target answers 403 `PROXY_DESTINATION_BLOCKED`. The setting is checked on every redirect hop and on every address a name resolves to. While it is on, the Advanced settings page of the app shows a warning, because character cards, scripts and plugins can then send requests to those devices through the server.
- `RISU_REVISION_LOG_COMPACT_AT`: the number of records the revision log may hold before it is compacted. Default `20000`; a value that is not a positive integer is ignored.
- `RISU_SCHEDULE_LOCK_REFRESH_MS`, `RISU_SCHEDULE_LOCK_STALE_MS` and `RISU_SCHEDULE_LOCK_POLL_MS`: how often the server holding the schedule lock (`save/__schedule.lock`) refreshes it (default `60000`), how long another server process waits on an unchanged lock before it takes it over (default `180000`) and how often a waiting process checks (default `30000`). They exist for tests. A stale period under twice the refresh period is ignored and all three revert to their defaults. Shortening this server's stale period never shortens another process's wait, which uses the larger of its own value and the one the lock declares, capped at 30 minutes.

- `RISU_SCHEDULE_RUNNER_POLL_MS`: how often the server holding the schedule lock checks for a pairing request (`save/__schedule-runner-code.request`). Default `10000`; it exists for tests.
- `RISU_WORKSPACE_ROOT`: the folder that holds the assistant workspaces. Unset or blank, it is `save/__workspaces`. A relative path is resolved against the server's working directory. See "Assistant workspaces" for the places it may not be.
- `RISU_WORKSPACE_MAX_BYTES` and `RISU_WORKSPACE_MAX_FILES`: how many bytes (default 1 GiB) and files (default `10000`) one workspace may hold. A value that is not a positive integer is ignored.
- `RISU_WORKSPACE_UNDO_MAX_CHANGES`, `RISU_WORKSPACE_UNDO_MAX_BYTES` and `RISU_WORKSPACE_UNDO_MAX_DAYS`: how much Undo history each assistant workspace keeps. Changes: default `50`, from 1 to 500. Bytes of Undo copies: default `52428800` (50 MiB), at least `5242880` (5 MiB), with no upper limit. Days: default `30`, from 1 to 3650. Write digits only, without a unit. Unset or blank, the default applies. Any other value also gives the default, and a log line at start names the variable. Lowering a limit removes Undo history for good: read "Undo history" below first.
- `RISU_WORKSPACE_RATE_LIMIT_MAX`: how many workspace requests one client may send per minute. Default `6000`; it exists for tests.
- `RISU_MCP_PROGRAMS`: set to `1` to let signed-in pages start local MCP programs on this server, with the server's own rights. Off by default; see "MCP programs".
- `RISU_MCP_PROGRAMS_GONE_MS`: how long a program keeps running after the last page that uses it was heard from, in milliseconds. Default `120000`; it exists for tests.
- `UV_THREADPOOL_SIZE`: how many threads Node.js uses for file work, name lookups, compression and some cryptography. The server sets `8` when the variable is not set; Node.js's own default is 4. A value you set is kept. Calls to workspace folders may hold two of these threads when a folder stops answering, for example a network share that went away.

## Assistant workspaces

An assistant workspace is one folder, `<root>/<uuid>/`, that the page may read and write while its switch is on. The server checks every path against that folder and follows no link. In the root, `.trash-*` folders are deletions that were interrupted; the server finishes them at its next start. Any other entry that is not a workspace folder is listed as `unknown` and is yours to delete by hand. A `.rt-probe-<hex>` file left at the root by a crash during the start-up probe is listed as `unknown` and can be deleted by hand.

The switches live in `save/__workspace-state.json`, which the key routes do not list. A file that cannot be read, or that has a newer version, is kept as it is: every workspace reads as off, turning one on or off and clearing answer 409 `state-unreadable`, and deleting a workspace still removes its folder. A switch file larger than 4 MiB is treated as unreadable. Fix or remove the file and restart to use it again.

The root is checked on resolved real paths, so a link or a different spelling of the same place does not get around the rules. The root may not be the save folder or lie inside it (only `save/__workspaces` itself is allowed), may not be or contain or lie inside the served `dist` folder, and may not be or contain or lie inside the server's own code folder. A root that breaks a rule, cannot be created or cannot be written to is refused at start: one log line names the rule and the cause, and the server runs without the workspace (no `workspace` in `/api/caps`). Fix `RISU_WORKSPACE_ROOT` and restart. The switches still answer while the root is refused, so a workspace can be turned off or deleted.

Docker keeps the server root (MC-14699). Bind-mount ownership shows up two ways. A root the server cannot write at all is refused at start: one log line names the cause, and the server runs without the workspace. A folder under a working root that the server cannot write answers `read-only`. Do not mount or name any part of `save` as the root by another route (`-v ./save/__exports:/ws`, or a case variant on a case-insensitive Linux mount): the server cannot see that two spellings are one place.

A `<uuid>` folder whose assistant no longer exists is listed in the assistant manager and is never deleted by the server; stop the server, then delete the folder by hand. Running a second server process on one `save` folder is unsupported.

### Undo history

Before an assistant changes a file, the page saves a copy of the old content in the `save` folder, so the change can be undone. A file larger than 5 MiB gets no copy, so that change cannot be undone. When a workspace goes over a limit, its oldest changes leave the Undo history first. The workspace files themselves are not touched. The limits count for each assistant; there is no limit for all assistants together. An undone change and its Undo count as one change, so a workspace can keep about twice as many entries and up to twice the bytes.

At every start the server logs the limits in use, for example `[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days`. After you change a limit, check this line before you open a page. If it does not show your numbers, stop the server and fix the variable first. One difference is normal: a byte limit above `9007199254740991` is shown and used as that number. A misspelled variable name gives no other message. Docker passes a variable on only when you give it to the container, in your compose file or with `docker run -e`.

- Lowering a limit, or removing a variable that raised it, cannot be reversed. The next time someone opens the app, the page removes what is over the new limits, for every assistant. The next file change does the same for changes and bytes, also when a scheduled run makes it. A typo in a raised limit has the same effect, because the default then applies.
- The limit in days is applied only when someone opens or reloads the app in a browser. A page that stays open keeps older changes until it is reloaded. The schedule runner's own page never applies this limit, not even after a restart. If nobody opens the app, older changes stay until the limits for changes or bytes remove them.
- A page keeps the limits it loaded with, and so does the schedule runner. Before you raise a limit, close every open page of this server and stop a schedule runner you started yourself. Start them again after the server has restarted. Otherwise they can still remove changes by the old limits, for every assistant. The Docker runner restarts with its container.
- When one reply makes more changes than the limits keep, its first changes can no longer be undone. "Undo this reply" then says so and asks before it restores the changes that are still kept. It can't say so for replies made before this version, or for changes made by a page still running an older version. Check the files after you undo a long reply.
- High limits use more disk space and make file changes and the Undo list slower. The list is slowest the first time a page shows it.

## Notifications

Pages of this server can show system notifications. This needs an open page, in a browser on a computer, over `https` or on `localhost`. With [push notifications](#push-notifications) on, reminders, waiting questions and blocked steps also reach a device while no page is open.

Allow notifications for this address in the browser's site settings. While the browser has not decided yet, Settings > Reminders also offers to allow them.

What notifies:

- a reminder that falls due;
- a scheduled run whose tools were blocked, when its schedule is set to notify;
- a scheduled run that waits for your permission;
- a chat that waits for your answer (this one never asks for permission by itself);
- a finished reply, when the "Notification" setting is on.

A click opens the conversation, or the question that is waiting. A click on a finished-reply notification only brings the page forward. Without push notifications on any device, a reminder that falls due while no page is open shows as missed. With push on, see [reminders by push](#reminders-by-push).

## Push notifications

Push sends a notification to a device even when no page is open, for three things: a reminder that falls due, a scheduled run that waits for your permission, and a blocked step in a run whose schedule is set to notify. Turn it on in Settings > Reminders and scheduled runs, with "Notify this device", once in each browser. An open page on a computer still shows its own notification, also when a push can't be delivered. When both arrive, the later one replaces the earlier one.

What it needs:

- `https` with a certificate the device trusts, or `localhost`. A self-made certificate works only after you install it on the device. Plain `http` in your home network does not work.
- On iPhone and iPad, iOS 16.4 or newer and the app added to the Home Screen. Open it from there and sign in; it has its own sign-in.
- A server that can reach the internet and has the correct time. A proxy set with `HTTPS_PROXY` is not used.

Your browser's notification service (Google, Apple, Mozilla or Microsoft) delivers each push. It sees when it was sent, how large it is, how long it stays valid, how urgent it is and which device it goes to. It can't read the text.

The notification shows the reminder's text or the first line of the schedule's message, and can appear on the lock screen. The reasons for a blocked step are shown in the app. After you change the language or update the server, open the app once on each device, so that new notifications use the new texts.

Chrome on Android sometimes covers a notification with its own warning that it may be spam. Expand the warning and choose to show the notification, then choose to always allow this site. Chrome decides this on the device, and the server can't prevent it.

If you lose a phone, choose "Remove" next to it in the list. This ends its push notifications but does not sign it out. To sign it out, stop the server and remove its key from `save/__known_public_key_hashes.json`. The file does not say which key belongs to which device, so the sure way is to remove every key except the schedule runner's (the `keyHash` in `save/__schedule-runner.json`) and sign in again on every device you keep. Without its key in the list, the runner stops and no scheduled run starts.

A device that was removed, or whose address the notification service no longer knows, says so the next time the app is opened there. Choose "Notify this device" to turn it on again.

### Reminders by push

- A reminder you confirm on any page of this server is sent to every device with push on, also when you confirm it on a page served over plain `http`. The devices that receive it still need the requirements above.
- "Reminder notifications on this device" in Settings turns reminders off for that device only. The others still get them. If every device with push has it off when a reminder falls due, the server sends none and the reminder shows as missed.
- A reminder can arrive up to 24 hours late: after the server was stopped or had no internet, and when no device had push on. After 24 hours it shows as missed. If the server sends it more than 5 minutes late, it says when it was due.
- An open page still shows its own notification. With push on in that browser, the push replaces it. If an open page showed a reminder while no device had push on, a device that turns push on within 24 hours gets it again.
- The page that saves or opens a reminder works out the due time from its own clock and time zone. The server sends it when its own clock reaches that time.
- After you update the server, open the app once on each device. Until then, that device gets reminders in English. Reminders you confirmed before the update are sent once you open the browser that confirmed them with push on there. For a browser without push, choose "Send to all devices" in Settings > Reminders and scheduled runs.
- After the server was killed or lost power, it starts sending reminders again 3 to 3.5 minutes after you start it.
- The server keeps the reminders it sends in `save/__push-reminders.json`, including the text of those that are still waiting, in plain text. Backups made in the app do not include it. Restoring a backup empties it: reminders must then be turned on again.
- If the server can't read that file, it keeps it, sends no reminders and says so in Settings. If a newer version of the server wrote it, update the server. Otherwise repair it, or delete it and check your reminders in Settings, because some must then be turned on again. A restore moves an unreadable file aside, to a file whose name ends in `.kept-` and random characters.

The server keeps its push key and the device list in `save/__push.json`. Backups made in the app do not include it. If the server can't read the file, it keeps it and sends no push. A copy of the `save` folder that runs as a second server notifies the same devices.

## Schedule runner pairing

One browser key can be bound as the schedule runner. These files in `save/` belong to it, and all of them are invisible to the key routes:

- `__schedule-runner-code.request`: created by the supervisor to ask for a pairing code. The server holding the schedule lock removes it, writes a fresh code to `__schedule-runner-code` and keeps only the code's hash, in memory, for ten minutes. A code does not survive a restart: the server removes a leftover code file at its first pairing check after it takes the lock, and a code from before a restart is refused either way.
- `__schedule-runner.json`: the binding, `{"v":1,"keyHash":"...","pairedAt":...}`. A file that cannot be parsed, or that has a newer version, is kept, read as "not paired" and logged. A new pairing replaces it. A binding the server cannot open (for example a permission error, or a directory in its place) is not read as "not paired": every runner and viewer route answers 500 `schedule-runner-io` until it is fixed. Reading the outbox and the waiting calls (the `GET` routes) takes any signed-in key without asking the binding, so it still answers.
- `__known_public_key_hashes.json`: the keys allowed to authenticate. Login, pairing and unpairing share one writer that writes a temp file and renames it; a failed write leaves the list as it was.
- `__schedule-outbox/`: the runner's finished replies, the summaries it made of long conversations, the checklists it changed and the changes to characters and settings its runs suggested, one file per record, at most 256 records and 64 MiB. They stay out of backups. The runner's key can list and read these records but cannot remove them. Before a page makes a run's suggested changes it takes that record on the server, and another page waits while the take lasts. A take ends by itself 60 seconds after its page last renewed it, and a restart of the server forgets it. A server older than this version keeps a summary or a checklist it cannot read, and refuses suggested changes; see `unreadable` below. The suggestions of a run that asked and then gave no reply are only stored in the chat; a page older than this version keeps such a record unread.

A logged-in key other than the runner's can unpair with `DELETE /api/schedule/runner`, which removes the binding and its key. To unpair by hand, stop the server, delete `save/__schedule-runner.json` and also remove every occurrence of the bound key's hash from `save/__known_public_key_hashes.json`. A key whose hash stays in that file keeps its viewer rights (the storage routes, the outbox and `DELETE /api/schedule/runner`): neither a later pairing nor a route unpair removes it once the binding no longer names it. A route unpair removes the key only while the binding still names it. A running supervisor then stops (status 4); see item 5 under "Schedule runner supervisor".

What a paired runner changes on this server's pages:

- Schedules can be created and switched on from pages loaded while a runner is paired. Utility and Hybrid themselves need no runner. A page checks for a runner once, when it loads: a pairing or unpairing shows at the next page load. A page that stays open after an unpairing refuses to create, edit, resume or switch on a scheduled run, and says to reload; deleting, pausing, switching off, Stop, the limits and Run now keep working.
- A scheduled run is skipped when its connection uses a `${NAME}` key from the server's environment, because the runner has no access to it. Give that connection a key of its own. Unpairing ends this narrowing. Settings > Scheduled runs on a page of this server says so.
- A scheduled run can use HTTP MCP servers only when its schedule has External services on and the server is ticked there. Everything the run sends to them goes through `/proxy-library` (see "MCP server route"). The run goes on without a server whose key is a `${NAME}` reference, that needs a sign-in nobody has completed or one that has ended, or that is at a private address while `RISU_PROXY_ALLOW_PRIVATE` is not set to `1`; the reply names each one and the reason.
- Outbox records the server cannot read (`unreadable`) keep their place among the 256 until an upgrade can read them. To free the place by hand, stop the server, then move or delete the named files under `save/__schedule-outbox/`.
- The time zone Settings shows follows the runner's browser: `RISU_RUNNER_TZ`, else the system's `TZ`. Until the runner's first check-in after a server start, the server does not know it, and pages use their own device's zone and say so.
- On pages of this server, the schedule card's checks (a time already past, too soon) and the next-run lines use the zone the runner reports.
- Settings > Scheduled runs on a page of this server offers Unpair runner. After a confirm it sends the same `DELETE /api/schedule/runner` described above, with that page's own key.

### Plugins on the runner

A schedule whose preset uses a plugin model runs on the server only after you allow that plugin. Press "Allow on the server" on the schedule's card, or in Settings > Scheduled runs under "Plugins on the server", on a page of this server. The warning names the permissions the plugin has in that browser now. The server runner gives the plugin exactly those, without asking again, and runs it unattended for all schedules. A plugin model gets no tools, and database changes a plugin makes on the runner are not saved.

- Allowing covers the plugin's exact script. When the plugin is updated, it is no longer allowed until you allow it again. A restore also ends every allowance. "Remove" ends one; a reply that is being written on the server is finished first. A permission you give the plugin later in your browser reaches the server only after you remove the plugin there and allow it again.
- A plugin that keeps its key or login in browser storage does not work, because the runner has its own browser storage. Neither does a key written as `${NAME}` from the server's environment. A plugin that renews its login may ask you to log in again.
- The request goes from the runner's browser, so the provider must allow requests from a browser (CORS), as on your own page.
- The list is the file `save/636f6e73656e742f72756e6e65722d706c7567696e732e6a736f6e` (its name is the key `consent/runner-plugins.json` in hex). If it cannot be read, no plugin is allowed, and the schedule's card and Settings say so. Stop the server, delete the file and allow the plugins again.

## Schedule runner supervisor

`scheduleRunner.cjs` runs headless Chrome or Chromium at `<URL>/#risu-runner`, pairs that browser as the schedule runner and starts it again when it exits or stops responding. You start it yourself; the server never starts it.

1. Start it from the server's folder, as the user that runs the server, on the same host: `node server/node/scheduleRunner.cjs`. It reads the pairing code file, which only that user can read on Linux and macOS, and the server accepts pairing only from the same computer. It will not run as root (`root-without-user`), because the browser keeps its sandbox on. The Docker runner image is the one place it starts as root: it then runs the browser as another user (see "Docker runner").
2. Settings, all environment variables. A setting it refuses prints one line with the reason and ends with status 2.
   - `RISU_RUNNER_URL`: the server's address. Default `http://127.0.0.1:<PORT or 6001>`, or `https` when `server/node/ssl/certificate/server.crt` and `server.key` exist in the working folder, because the server then serves https only. `http` is accepted only for `127.0.0.1`, `[::1]` and `localhost` (`url-not-secure` otherwise): the browser treats other http pages as not secure. A value that is not an http or https address gives `url-invalid`.
   - `RISU_RUNNER_BROWSER`: the browser file. Default: the first Chrome or Chromium found in the usual places for this system. A missing file gives `browser-missing`.
   - `RISU_RUNNER_PROFILE`: the browser's profile folder. Default `runner-profile` in the working folder. A profile the supervisor cannot create or use gives `profile-unusable`.
   - `RISU_RUNNER_SAVE`: the server's `save` folder, where the pairing request and code files are. Default `save` in the working folder.
   - `RISU_RUNNER_TZ`: the time zone the browser uses, for example `Europe/Berlin`. Without it the browser uses the system's `TZ`. A name this system does not know gives `tz-invalid`.
   - `RISU_RUNNER_CERT`: the server's certificate file, used with https to trust only that server's key. Default `server/node/ssl/certificate/server.crt`. Without that file and without this variable, the browser checks the server's certificate as usual, so a self-signed certificate kept elsewhere needs this variable. A file that is not a certificate gives `cert-unreadable`.
   - `RISU_RUNNER_CHROMIUM_UID` and `RISU_RUNNER_CHROMIUM_GID`: the user and group the browser runs as. They are for the Docker runner image, which sets both to `10001`. Both must be whole numbers from 1 to 2147483647, and they are used only when the supervisor runs as root (euid 0) on Linux or macOS. Anything else gives `drop-user-invalid`. As root with neither set, the supervisor still gives `root-without-user`.
3. The profile folder holds the runner's key, so keep it private. On Linux and macOS a folder that other users can read is refused (`profile-mode`); on Windows put it where only your account can read it. It may not be the `save` folder or inside it, also through a link or a different spelling of the same place (`profile-in-save`). The default folder is ignored by git and Docker. A second supervisor on the same profile is refused (`already-running`). The supervisor keeps `.supervisor.pid` in the profile folder while it runs. It holds the supervisor's PID and the process start time (field 22 of `/proc/<pid>/stat`), as `<pid> <start>`. A live PID counts as a running supervisor only when its start time matches the file, so a file left by a hard stop (out of memory, power loss, a Docker daemon restart, or `docker kill`, after which the container needs a manual `docker start`) is replaced, even when another process now has that PID. Where the start time cannot be read (Windows, or no `/proc`) the file holds only the PID and a live PID still refuses. A file with a PID and no start time, such as one an older version wrote, also still refuses while that PID is alive.
4. The supervisor drives the browser through a pipe, never a network port, and the browser keeps its sandbox. With https, the browser skips certificate errors only for the server's own key, which it recognises by a hash of that key.
5. Pairing. On a new profile the supervisor asks the server for a pairing code, hands it to the page and, once the server accepts, remembers that in the profile (`.paired`). Before the first pairing it prints: "Pairing this browser as the schedule runner. Scheduled runs skip any connection that uses a `${NAME}` key from the server's environment: give those connections a key of their own. To unpair this runner, send `DELETE /api/schedule/runner` from a logged-in browser; a running supervisor then stops."
   - Unpairing from the app, or pairing another runner, stops this supervisor. Start it again to pair this runner again.
   - If it stops because the server knows this profile's key but has not paired it, start it with a new, empty profile folder.
6. Restarts. The browser is started again after 1, 5, 30 and then 300 seconds when it exits, crashes, stops responding for 3 checks in a row, or its page makes no progress for 3 minutes. The 11th restart without 10 minutes of normal running in between ends the supervisor with status 1, so a crash loop does not run forever. Ten minutes of normal running start the count and the waits over.
7. Exit status: 1 gave up after 11 failures without 10 minutes of normal running; 2 a setting was refused (`url-invalid`, `url-not-secure`, `tz-invalid`, `browser-missing`, `cert-unreadable`, `profile-mode`, `profile-in-save`, `profile-unusable`, `root-without-user`, `already-running`, `drop-user-invalid`, `caps-missing`); 3 the browser could not confirm its sandbox (the Docker runner; see "Docker runner"); 4 the runner was unpaired or replaced; 129, 130 and 143 are SIGHUP, SIGINT and SIGTERM, which also stop the browser. Under systemd use `Restart=on-failure`, `RestartPreventExitStatus=1 2 4` and `SuccessExitStatus=143 130 129`. Status 1 is also what Node reports when the supervisor itself crashes, so with this setting such a crash also stays stopped until you start it again; check the log first.
8. On Windows, Ctrl+C or closing the supervisor's console window stops the browser too.
9. The supervisor and the served app come from the same checkout. After pulling, rebuild the app (`pnpm build`) as well as restarting the server; against an older build the supervisor logs "The served app is older than this supervisor: rebuild it (pnpm build)." and does not pair.
## Docker runner

The `runner` image target runs the server and the schedule runner supervisor in one container. The browser runs as its own user with its sandbox on. The default image and `docker-compose.yml` are unchanged.

### Start it

`docker compose -f docker-compose.runner.yml up -d --build`

Use this file instead of `docker-compose.yml`, not together with it: both use the project, service and container name `risutanium`. The image is about 2.2 GB on disk. The save folder and the browser's profile are two named volumes, `risutanium-save` and `risutanium-runner-profile`; a third, `risutanium-npm-cache`, is npm's cache (see "MCP programs"). The profile holds the runner's key and its pairing (`.paired`), so a recreated container pairs again only if that volume was removed. Set `RISU_RUNNER_TZ` in your shell or an untracked `.env` to choose the browser's time zone. The image has no certificate, so the supervisor talks to the server over http on 127.0.0.1 inside the container.

### What runs

tini is PID 1. It starts `server/node/runnerContainer.cjs` as root, and that entry starts the server and the supervisor as two sibling processes. The supervisor runs as root only to hand the profile to the browser's user, then starts the browser as user and group `10001` (`RISU_RUNNER_CHROMIUM_UID` and `RISU_RUNNER_CHROMIUM_GID`, set by the image). TERM, INT and HUP go to both processes. A process still running 8 seconds after the signal is killed. The entry then exits with 128 plus the signal number, so `docker compose stop` gives 143.

The supervisor needs five Linux capabilities: CHOWN, DAC_OVERRIDE, KILL, SETGID and SETUID. Docker's default set has all five. If one is missing, the supervisor stops with status 2 (`caps-missing`) and names it. Do not use `cap_drop` or `--cap-drop` on these.

### Why there is a seccomp profile

Docker's default seccomp profile blocks `clone` with namespace flags and `unshare` unless the container has CAP_SYS_ADMIN; it allows `chroot` only with CAP_SYS_CHROOT, which Docker's default capability set includes. The added rule allows all three without any extra capability. Chromium needs them to build its own sandbox. `runner-seccomp.json` is Docker's default profile with one added rule that allows exactly `clone`, `unshare` and `chroot`. The container gets no extra capability, `no-new-privileges` is on, and the browser keeps both of its sandbox layers. The image and this guide have no setting that turns the browser's sandbox off, and none is ever the fix for a failed check.

The profile is a copy of a moving upstream file, pinned to the moby/profiles repository, file `seccomp/default.json`, at commit `9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae`. The upstream file has sha256 `3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406`. The last rule names the commit and the hash.

To refresh it:

1. Download `default.json` from the moby/profiles commit you chose, and verify its sha256 (`sha256sum default.json`) against the commit's file.
2. Append the rule and write the file with one-space indentation and a final newline (LF line endings):
   `node -e "const fs=require('fs');const d=JSON.parse(fs.readFileSync('default.json','utf8'));d.syscalls.push({names:['clone','unshare','chroot'],action:'SCMP_ACT_ALLOW',comment:'MC-15640: <new commit and new sha256>'});fs.writeFileSync('runner-seccomp.json',JSON.stringify(d,null,1)+'\n')"`
3. Update the commit and the hash in the rule's comment, and the two constants `PINNED_COMMIT` and `PINNED_SHA256` in `src/ts/storage/tests/runnerDockerFiles.test.ts`. The test's hash is that of the base file without the added rule, read as JSON and written back with tab indentation and no final newline.
4. Run that test and the Docker check workflow.

### When the browser cannot confirm its sandbox

Before the runner starts counting restarts, the supervisor opens `chrome://sandbox` and requires the namespace sandbox layer, the seccomp-BPF layer and the page's own "You are adequately sandboxed." line. If that does not hold, it logs "The browser could not confirm its sandbox, so the supervisor stopped." with `Cause:` and one of these, and stops with status 3:

- `exited with code N`: the browser stopped before it answered. Code 21 means Chromium found its profile folder in use, for example by another container on the same profile volume.
- `stopped by signal S`: the browser was killed.
- `the check answered no`: the page reported a weaker sandbox than both layers.
- `no answer in 60 s`: the check was tried twice, 5 seconds apart.
- `the browser could not be started`.
- `the browser did not answer`: the browser stayed up but its pipe gave no answer to opening the page (a 30 s limit) or reset. This is not tried again; the supervisor stops with status 3, after the 30 s limit or at once after a reset.

The usual cause is a container started without `runner-seccomp.json` (for example a plain `docker run`), or a host that blocks user namespaces. Fix that and restart the container. Hosts such as Ubuntu 24.04 and later can restrict unprivileged user namespaces through AppArmor (`/proc/sys/kernel/apparmor_restrict_unprivileged_userns`). The CI run records that value, `docker info --format '{{.SecurityOptions}}'` and `/proc/1/attr/current` in its summary, whether the sandbox check passes or fails; if the check fails on your host, look at the same three values there.

When the supervisor stops for good (status 1, 2, 3 or 4), the entry logs one line with the status and the reason. It does not start the supervisor again, and the server keeps running. Restart the container to start the runner again.

### The save folder is private

At every start, before it starts anything, the entry makes `/app/save` owner-only (mode 0700). The owner stays the same, so the browser's user cannot read `__password` or any other file there. If the folder cannot be made private (for example a mount that ignores permission changes), the entry logs "The save folder could not be made private to the server (<code or mode>); the schedule runner was not started." and runs only the server. Use a named volume, as the compose file does, and restart.

The browser's user still holds the runner's key and can do what that key's API allows. A `RISU_WORKSPACE_ROOT` outside `save/` is not covered by this: its own permissions apply.

### Limits

- One container per profile volume. Before each browser start the supervisor removes the browser's own lock files (`SingletonLock`, `SingletonSocket`, `SingletonCookie`), because a recreated container has a new hostname and the browser would refuse its old lock. Two containers (or a bare-host supervisor with the same drop user) sharing one profile volume are not stopped by that lock any more. The worst outcome is a shared profile that has to be paired again.
- With this profile every process in the container can create user namespaces, which Docker's default allows only with CAP_SYS_ADMIN. That is a wider kernel surface than the default image has.
- The container has no memory limit. `/tmp` is a 256 MB tmpfs, and the browser's shared memory counts against it. These values are soft.
- No CJK fonts are installed.
- Raspberry Pi: use a 64-bit operating system (the image has no 32-bit build). A Pi 3 is memory-marginal and not a supported floor. A Pi 4 or 5 is untested. The sandbox check has been run on amd64 only.

## Stopping the server

The server ends on SIGTERM, SIGINT and SIGHUP with exit status 143, 130 and 129, after it removes its own schedule lock. SIGHUP is sent when the terminal that started the server closes. On Windows, closing the server's console window ends the server the same way. Under systemd, set `SuccessExitStatus=143 130 129` in the unit, or a stop is reported as failed.

## Node version

Run a Node.js version that has the fix for CVE-2026-111497, a High-severity out-of-bounds write in the Brotli decoder behind `node:zlib`. The server fetches the URLs clients give it, and a hostile remote server can answer with `Content-Encoding: br`. The minimum fixed versions are 22.23.4, 24.22.1 and 26.12.1; any newer release of those lines, or a later major, is also fixed. Other lines (20, 23, 25 and older) have no fix. The server prints a warning at startup on an affected version and still starts.

## HTTPS certificate

`ssl/Generate Certificate.sh` writes the keys readable by their owner only (mode 600), so a server that runs as a different user than the one who generated them cannot read them; generate them as the user that runs the server. Keys generated by an earlier version of the script keep their old mode.

## Realm proxy

`/hub-proxy/*` forwards Realm requests to the hub. Only the `accept`, `accept-language`, `content-type`, `user-agent` and `x-risuai-info` request headers are sent on, so `risu-auth`, cookies, `authorization`, `x-forwarded-for` and `referer` never reach the hub. The request body is sent as the client wrote it. A hub `Set-Cookie` header is not passed back to the client.

## MCP programs

With `RISU_MCP_PROGRAMS=1` set when the server starts, signed-in pages of this server can start local MCP servers (programs that speak over standard input and output) on the machine the server runs on. It is off by default, and a change needs a restart. At start the server logs one line when it is on, or that it stays off when the variable holds anything but `1`.

A started program has the server's own rights. It can read and change what the server can, including the `save` folder with your chats and saved keys. It is not sandboxed, and it is not limited to the folders you've granted access to. Turn this on only for programs you trust.

- **What can use it.** Programs named by modules work on every page, without a paired runner. Servers in the Utility server library work in Utility and Hybrid, also without a paired runner. A scheduled run, which needs the paired runner, starts the library's programs ticked on that schedule, and no module or workspace program. The runner's own page starts nothing else.
- **What can be started.** `node`, `npm`, `npx`, `uvx` and `docker`, written exactly like that, and the programs added in Advanced Settings, "Own programs" (see below). `node` is always the Node that runs the server. `npm` and `npx` are looked for next to it and then on the server's `PATH`, `uvx` and `docker` on the `PATH`; they must be installed on the server. Arguments are passed as a list, without a shell. A program starts in the server user's home folder (the temporary folder when there is none), so a relative path in an argument is read from there. What it writes to standard error is not logged.
- **Own programs.** A signed-in page can add a program there, after a warning; the list is kept in `save/__mcp-own-programs.json`, counts on every device, and the key routes and backups leave it out. An entry is one program: a bare name, searched only on the server's `PATH` (`name` or `name.exe` on Windows), or a full path to one file (ending in `.exe` on Windows). It holds no arguments, no script such as `.cmd` or `.bat`, and at most 100 entries fit. A program starts only when the command is written exactly as listed. Removing an entry stops it from starting again; a program that is already running is not ended. Restoring a backup does not change the list. A file that cannot be read admits nothing and is kept as it is.
- **The question.** Before a program first starts, the page shows the exact command, every argument and each environment entry (secret values are not shown), with the answers Once, This session, Remember and Decline. For a scheduled run nothing is asked at run time: ticking the program on the schedule and saving it is the yes. The server checks that a signed-in page reported a yes for exactly this command, these arguments, this environment and this workspace, module or schedule. The runner's key cannot give or take one. The server cannot check that a person pressed the button: the variable is what stops a page that misbehaves. A changed command, argument or variable asks again; for a schedule, the run goes on without the program until you tick it again and save the schedule.
- **Where the answers are kept.** Remember, and the yes of a saved schedule, are saved in `save/__mcp-programs.json` (which workspace, module or schedule, a digest of the program and the time; no command and no value), and they count on every device. The key routes do not serve the file and backups leave it out. Settings, Advanced, "Remembered programs" lists and revokes them. Restoring a backup clears all of them, those of modules too, and ends the programs. This session ends with a page reload or a server restart. A file that cannot be read, or has another version, admits nothing and is kept; the next Remember, save of a schedule with a ticked program, or restore renames it to `__mcp-programs.json.unreadable`. A copy of the `save` folder carries the remembered answers, and the variable on the new machine still decides.
- **How long a program runs.** A scheduled run's program ends when the run does. Any program also ends 2 minutes after the last page that uses it is gone, or after 30 minutes without use while a page is open. It also ends 11 minutes after its start if it never answered the first request. The next use starts it again. A server ending on a signal ends its programs. At most 16 run at once: a 17th ends the one unused longest, but never a scheduled run's program, and is refused when none can be ended. A scheduled run that finds 16 running ends none and goes on without its program. A program that writes a line longer than 16 MiB is stopped.
- **Sharing.** One program is shared by all pages and devices that use it: a workspace's server by that workspace, and a module's program by every module that names the same command, arguments and environment. They share its state, for example one browser session. A scheduled run's program is never shared: every run gets its own process.
- **A slow first start.** Until a program has started once since the page was opened, the page waits 2 minutes, for example while `npx` downloads a package. After that it waits 20 seconds. In Utility, "Wait for a server to start" changes this to up to 10 minutes; a first start always gets at least 2 minutes. A server from the library that takes longer is left out of that reply; a module's program that takes longer ends the send with an error, as on the desktop. The program keeps running for up to 2 minutes after the page stopped waiting, so the next message joins it. A download that takes longer starts again.

### Environment

A program gets only these variables of the server, plus the ones in its server entry or module, which win:

- On every system: `PATH` (with the folder of the server's Node added), `LANG`, `LANGUAGE`, `LC_*`, `TZ`, `TERM`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, `NODE_EXTRA_CA_CERTS`, `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG`, `DOCKER_CERT_PATH`, `DOCKER_TLS_VERIFY`, `npm_config_cache`, `NPM_CONFIG_CACHE` and `UV_CACHE_DIR`.
- On Linux and macOS: `HOME`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR` and the `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME` and `XDG_RUNTIME_DIR` folders.
- On Windows: the variables Windows programs expect, such as `SystemRoot`, `ComSpec`, `PATHEXT`, `TEMP`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA` and the program folders. Windows itself may add a few.

`RISU_*` names, `NODE_OPTIONS`, proxy variables, other `npm_config_*` names and tokens are not passed on. What may break compared with the desktop app: a download behind a proxy set only by `HTTPS_PROXY`, a private registry set only by `npm_config_*`, a program that reads a key such as `GITHUB_TOKEN` from the environment, and a program that opens a window and needs `DISPLAY` or `WAYLAND_DISPLAY`. Add the variable to the server entry, or to the `env` of the module's `stdio:` address (import the MCP module again with it). The settings files of npm and uv in the home folder still apply.

### Docker

- The image has only `node`, `npm` and `npx`. Programs run as the server's user, which is root in the container.
- Both compose files pass `RISU_MCP_PROGRAMS` from your shell or an untracked `.env` to the container.
- In the runner container the file system is read-only apart from the `save` folder, the runner profile, npm's cache, `/tmp` and shared memory. The cache is the `risutanium-npm-cache` volume, so downloads stay when the container is recreated. A program can read and change the `save` folder and the runner profile; one that writes elsewhere in its home folder fails.
- With `docker-compose.yml` npm's cache is not kept when the container is recreated. There the server is the container's first process, so processes left by an ended program can stay as defunct entries. `init: true` in the compose file (or `docker run --init`) prevents this. The runner image already has an init process.
- A container that gets the Docker socket gives programs control of the host.

### Known limits

A server that is killed hard (on Linux `kill -9`, on Windows ending the process) ends nothing itself: a program ends when it notices that its input closed, and one that ignores this stays. On Linux a child that starts its own session is not ended. On Windows the children of a program that exited by itself are not ended.

## Speech servers

On a page served here, each speech server connection in Voices on this device has "Connect through". With "RisuTanium server", the reply text goes through `/proxy-library` and the server sends it to the speech server; with "This browser", the browser sends it itself and this server takes no part.

Through the server, `127.0.0.1` and `localhost` mean the machine the server runs on, and a private address on your home or work network is refused unless the server has `RISU_PROXY_ALLOW_PRIVATE=1`. That setting is not limited to speech: it also lets cards, scripts and plugins reach the home network through the server. The connection's own "Allow this server on my local network" must be on too.

## MCP server route

`/proxy-library` (GET and POST) carries the app's HTTP MCP requests. It applies the same destination rules and `${NAME}` substitution as `/proxy2`, but a redirect is followed only within the first URL's origin; one to another origin is refused with 502 `PROXY_REDIRECT_CROSS_ORIGIN` before anything is sent there. Its own refusals carry a `risu-proxy-error` header with the code (an authorization, rate-limit or body-size refusal comes before the route and is unmarked); an answer from the MCP server itself passes unmarked.

MCP sign-in (OAuth) uses this route from a page served here: the page opens the provider's sign-in page, you paste the failed `127.0.0.1` address back, and every request of the sign-in to the MCP server and its authorization server goes through the route. The refresh token and any client secret are saved in the MCP server's record in the server's saved data, plain because a page served here has no Keystore, and every page of this server uses that one sign-in. A private-address MCP server or authorization server needs `RISU_PROXY_ALLOW_PRIVATE=1`.

The server also renews a sign-in itself, one renewal at a time for each MCP server, so that two pages or a scheduled run do not spend the same rotating refresh token. It keeps the newest refresh token of each sign-in in `save/__mcp-tokens.json`, a second plain-text copy that the key routes do not serve and backups do not include; client secrets and access tokens are not written there. A renewal goes only to the sign-in's own token address, under the same destination and redirect rules as `/proxy-library` and without `${NAME}` substitution. The routes are `POST /api/mcp-oauth/token` (any signed-in page and the schedule runner; the runner's answer holds no refresh token), and `/api/mcp-oauth/sync` and `/api/mcp-oauth/forget` (pages only). A file that cannot be read, or that has a newer version, is kept as it is and every renewal answers 409 `mcp-oauth-unreadable`; signing in again renames it to `__mcp-tokens.json.unreadable` and starts a new one.
