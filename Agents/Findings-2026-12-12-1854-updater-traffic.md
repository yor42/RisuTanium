# Findings 2026-12-12 (#1854): the desktop updater's native-side traffic

Measurement only; no application code changed. Closes the gap named in `Agents/Findings-2026-12-11-desktop-smoke.md` (D1c INCONCLUSIVE: the #1833 containment covered the WebView only). Related: #1833, #1847, #515, #537, MC-10710, MC-10791.

## Verdict

| Row | Result |
|---|---|
| Endpoint the native updater requests at boot | **OBSERVED.** One request per launch: `CONNECT github.com:443` with `user-agent: tauri-plugin-updater/2.13.3`, about 2.2 s (run 1) and 0.8 s (run 2) after the spawn time logged in `pids.txt`. No other native-side request was seen. It matches `plugins.updater.endpoints` in `src-tauri/tauri.conf.json` (`https://github.com/yor42/RisuTanium/releases/latest/download/latest.json`). |
| Failure behaviour, endpoint unreachable (proxy answers 403 to the CONNECT) | **OBSERVED.** The app showed no alert or dialog and boot completed: the page text read over CDP after the connection-sampling window (about 80 s after spawn in run 1) was the normal Roleplay character list. Matches the documented design in `src/ts/update.ts` (`check()` rejects, nothing shown). |
| Failure behaviour, TLS endpoint whose certificate the client does not trust | **OBSERVED.** The CONNECT was tunnelled to a local TLS server presenting a self-signed `CN=github.com` certificate. The client aborted the handshake with alert 48 (`unknown ca`, Node `ERR_SSL_TLSV1_ALERT_UNKNOWN_CA`); no HTTP request was sent and boot completed with no dialog. The updater does not fall back to an untrusted certificate or to plain HTTP. |
| Native requests reach the network without the proxy | **Not seen, but weakly bounded.** Process-level `Get-NetTCPConnection` samples of the app process (every 2 s from the moment the CDP page target appeared, 15 samples) returned empty strings in both runs. An empty result cannot tell "no connections" from a failed query, and the first connection happened before sampling started, so this is not evidence that nothing went out directly. What is shown: the updater's request arrived at the proxy (which has no forwarding code, not independently reviewed), consistent with the environment proxy being honoured; direct traffic would not appear at the proxy at all. |
| Signature check with the fork's key (#537) end-to-end | **NOT RUN.** See below. |
| Update offer, signed download, install over an older version | **NOT RUN.** Needs a published release signed with the fork's key (#515). |

## Method

- Build under test: the unsigned CI test-build `RisuTanium_0.1.0_x64-setup.exe` (SHA-256 `305C2BE97D61AB4CAD878F21ACA8E087B5A304CBE99080022A2B1492D3FEFD42`, from `desktop-test-build.yml` run 47989209080, commit `0207d4150`), the same artifact as #1833. Its payload `RisuTanium.exe` was extracted with the NSIS archive (no install, no registry change) and run in place. Version 0.1.0, older than main (0.1.1): the embedded endpoint string and pubkey are identical to `src-tauri/tauri.conf.json` on main (the pubkey base64 occurs once in the exe; it decodes to minisign key id `159040A7D677A273`, the key rotated in MC-4950). Only `plugins.updater.endpoints` and `pubkey` were compared; the updater plugin version in the exe's UA (2.13.3) equals the tracked `src-tauri/Cargo.lock` entry.
- Native-side capture: the exe was spawned (`child_process.spawn`, `shell:false`, working directory in scratch) with `HTTPS_PROXY`, `HTTP_PROXY` (and lowercase forms) set to a Node capture proxy on `127.0.0.1:9851` that logs every `CONNECT` or HTTP request and forwards nothing. The updater's `reqwest` client has the `system-proxy` feature (`tauri-plugin-updater` default features; `no_proxy` is false by default), so it honours these variables; run 1 shows it did.
- WebView containment as in #1833: CDP on loopback, `--host-resolver-rules="MAP * ~NOTFOUND,EXCLUDE localhost,..."`, `--proxy-server=http://127.0.0.1:9`. The WebView sent nothing to the capture proxy, so the two channels are separate.
- Profile: the declared synthetic desktop sandbox profile (`%APPDATA%\io.github.yor42.risutanium`, content: synthetic characters only; the page text read in both runs was `Synthetic ...` entries). CDP only; no OS input on the desktop. No community service and no `github.com` host was contacted: the only listener the app reached was the loopback proxy.
- Scripts and raw logs are in scratch (`%TEMP%\risu-1854`: `scripts/proxy.mjs`, `scripts/run.mjs`, `out/r1-refuse-proxy.jsonl`, `out/r2-tls-proxy.jsonl`, `out/*-pagetext.json`, `out/*-netconn.json`).

Raw capture lines (timestamps UTC, 2026-12-12):

```
r1 refuse  01:05:02.979 CONNECT github.com:443  user-agent tauri-plugin-updater/2.13.3  (answered 403)
r2 tls     01:06:30.078 CONNECT github.com:443  user-agent tauri-plugin-updater/2.13.3  (tunnelled to local TLS server)
r2 tls     01:06:30.107 tlsClientError ERR_SSL_TLSV1_ALERT_UNKNOWN_CA (SSL alert 48)
```

## Not run, and why

- **Signature verification with a real signed `latest.json`.** The shipped config has no `dangerousInsecureTransportProtocol` and no `dangerousAcceptInvalidCerts`, so the native client demands HTTPS with a certificate the OS trusts; serving a mock `latest.json` would need a locally trusted certificate for `github.com` (a root-store change on the maintainer's PC) or a rebuilt exe with a different config, which is no longer the shipped binary. Neither was done. By source reading only (not an observation): `tauri-plugin-updater` 2.13.3 `Update::download` calls `verify_signature(&buffer, &self.signature, &pubkey, &self.version, require_signed_version)?` before returning the bytes, so a bad signature aborts the install. That is the path the first published release (#515) will exercise.
- The offer UI and `downloadAndInstall` over an older version: need the published release.
- Behaviour on a 404 or an HTTP-level error from the real host: the endpoint is never reached by design here; `src/ts/update.ts` documents the 404 case and it was not observed.

## Leftovers

None requiring an issue: no defect found. The signature and install legs stay with #515 (first signed release) and #1847 (zip advisories in the updater plugin).
