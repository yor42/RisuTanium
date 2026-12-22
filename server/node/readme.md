# RisuTanium Node Server

This is the Node.js server for RisuTanium, for self-hosting purposes, who want to run RisuTanium on their own server remotely instead of using the hosted upstream RisuAI site, for privacy or other reasons.

## Environment variables

- `PORT`: the port the server listens on. Default `6001`.
- `HOST`: the address the server binds, for example `127.0.0.1` to accept only local connections. Unset or blank, the server listens on every interface.
- `TRUST_PROXY`: set this when the server runs behind a reverse proxy, so the rate limits see the client's address and not the proxy's. It is read as follows: `true` or `false` (any case) set the Express `trust proxy` setting to that boolean; a whole number is a hop count (`1` trusts one proxy in front of the server, `0` trusts none); any other value (an address, a subnet such as `10.0.0.0/8`, a comma-separated list, `loopback`) is passed to Express unchanged. Unset or blank leaves the setting off. Prefer a hop count or a subnet: `true` trusts every proxy, so a client can send its own `X-Forwarded-For` to get around the per-IP rate limits, and express-rate-limit logs `ERR_ERL_PERMISSIVE_TRUST_PROXY` for it. Without this setting, a request that carries `X-Forwarded-For` logs `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`.
- `RISU_ALLOWED_ENV`: a comma-separated list of extra environment variable names that the proxy (`/proxy`, `/proxy2` and the stream jobs) may substitute for a `${NAME}` reference. Names of the form `RISU_<NAME>_KEY` and `RISU_<NAME>_TOKEN` are always allowed; any other name must be listed here. A whole header value or query value of the form `${NAME}` (after an optional `Bearer`, `DeepL-Auth-Key`, `Key` or `Token` prefix) is replaced by the environment value on the server, for any destination host, so the value never reaches the page. A name that is not allowed, not set, empty or multi-line answers 400 `SECRET_REF_UNAVAILABLE` before anything is sent. `/api/env-secret` no longer returns values and answers 404 to every call. Features that send from the browser without the proxy, or sign or mint in the page, refuse a `${NAME}` reference on a Node page (Vertex, Bedrock, Stable Horde, the NanoGPT balance, subscription and model lists, OpenRouter model lists, ElevenLabs and Hugging Face TTS, Stability, the Google Cloud tokenizer, the Playground subtitle, DeepLX, localhost plain-fetch and userscript requests); see the wiki page "API Keys from Environment Variables".
- `RISU_PROXY_ALLOW_PRIVATE`: set to `1` to let the server's proxy (`/proxy`, `/proxy2` and the stream jobs) reach devices on the local network (`192.168.x`, `10.x`, `172.16-31.x`, link-local, `*.local` names and the `100.64.0.0/10` range VPN overlays such as Tailscale use). LAN model servers need it. Without it only loopback (`localhost`, `127.x`, `::1`) and, for `/proxy` and `/proxy2`, public addresses are reachable; a private target answers 403 `PROXY_DESTINATION_BLOCKED`. The setting is checked on every redirect hop and on every address a name resolves to. While it is on, the Advanced settings page of the app shows a warning, because character cards, scripts and plugins can then send requests to those devices through the server.
- `RISU_REVISION_LOG_COMPACT_AT`: the number of records the revision log may hold before it is compacted. Default `20000`; a value that is not a positive integer is ignored.
- `RISU_SCHEDULE_LOCK_REFRESH_MS`, `RISU_SCHEDULE_LOCK_STALE_MS` and `RISU_SCHEDULE_LOCK_POLL_MS`: how often the server holding the schedule lock (`save/__schedule.lock`) refreshes it (default `60000`), how long another server process waits on an unchanged lock before it takes it over (default `180000`) and how often a waiting process checks (default `30000`). They exist for tests. A stale period under twice the refresh period is ignored and all three revert to their defaults. Shortening this server's stale period never shortens another process's wait, which uses the larger of its own value and the one the lock declares, capped at 30 minutes.

- `RISU_SCHEDULE_RUNNER_POLL_MS`: how often the server holding the schedule lock checks for a pairing request (`save/__schedule-runner-code.request`). Default `10000`; it exists for tests.

## Schedule runner pairing

One browser key can be bound as the schedule runner. These files in `save/` belong to it, and all of them are invisible to the key routes:

- `__schedule-runner-code.request`: created by the supervisor to ask for a pairing code. The server holding the schedule lock removes it, writes a fresh code to `__schedule-runner-code` and keeps only the code's hash, in memory, for ten minutes. A code does not survive a restart: the server removes a leftover code file at its first pairing check after it takes the lock, and a code from before a restart is refused either way.
- `__schedule-runner.json`: the binding, `{"v":1,"keyHash":"...","pairedAt":...}`. A file that cannot be parsed, or that has a newer version, is kept, read as "not paired" and logged. A new pairing replaces it. A binding the server cannot open (for example a permission error, or a directory in its place) is not read as "not paired": every runner and viewer route answers 500 `schedule-runner-io` until it is fixed.
- `__known_public_key_hashes.json`: the keys allowed to authenticate. Login, pairing and unpairing share one writer that writes a temp file and renames it; a failed write leaves the list as it was.
- `__schedule-outbox/`: the runner's finished replies, one file per record, at most 256 records and 64 MiB. They stay out of backups.

A logged-in key other than the runner's can unpair with `DELETE /api/schedule/runner`, which removes the binding and its key. To unpair by hand, stop the server, delete `save/__schedule-runner.json` and also remove every occurrence of the bound key's hash from `save/__known_public_key_hashes.json`. A key whose hash stays in that file keeps its viewer rights (the storage routes, the outbox and `DELETE /api/schedule/runner`): neither a later pairing nor a route unpair removes it once the binding no longer names it. A route unpair removes the key only while the binding still names it.

## Stopping the server

The server ends on SIGTERM and SIGINT with exit status 143 and 130, after it removes its own schedule lock. Under systemd, set `SuccessExitStatus=143 130` in the unit, or a stop is reported as failed.

## Node version

Run a Node.js version that has the fix for CVE-2026-111497, a High-severity out-of-bounds write in the Brotli decoder behind `node:zlib`. The server fetches the URLs clients give it, and a hostile remote server can answer with `Content-Encoding: br`. The minimum fixed versions are 22.23.4, 24.22.1 and 26.12.1; any newer release of those lines, or a later major, is also fixed. Other lines (20, 23, 25 and older) have no fix. The server prints a warning at startup on an affected version and still starts.

## HTTPS certificate

`ssl/Generate Certificate.sh` writes the keys readable by their owner only (mode 600), so a server that runs as a different user than the one who generated them cannot read them; generate them as the user that runs the server. Keys generated by an earlier version of the script keep their old mode.

## Realm proxy

`/hub-proxy/*` forwards Realm requests to the hub. Only the `accept`, `accept-language`, `content-type`, `user-agent` and `x-risuai-info` request headers are sent on, so `risu-auth`, cookies, `authorization`, `x-forwarded-for` and `referer` never reach the hub. The request body is sent as the client wrote it. A hub `Set-Cookie` header is not passed back to the client.
