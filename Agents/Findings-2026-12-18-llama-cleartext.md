# Findings 2026-12-18: Android release reach to a cleartext LAN llama-server (#2168 owed row)

Refs #2168 (PR #2184). Session `llamarow`, MC block 12860-12869 (no MC entry needed: no decision recorded). Docs only.

## Question
Does an Android RELEASE build reach a plain-http LAN host for the add flow, a model-list request and a chat send?

## Answer
**Yes, cleartext is not blocked.** The release manifest sets `usesCleartextTraffic=false`, but the app sends http requests on Android through the native Tauri HTTP plugin, not the WebView. The model-list request and the chat send both reached a mock on a LAN IP over Wi-Fi. **The chat send nevertheless failed for an unrelated reason** (URL path), filed as #2201.

## Source expectation (read before the run)
- `src-tauri/gen/android/app/build.gradle.kts`: `usesCleartextTraffic` is `"false"` in `defaultConfig`, `"true"` only in the debug build type; no network security config in `res/xml`.
- `src/ts/network/androidHttp.ts` `decidePlainFetch`: on Android an `http:` request never takes the WebView fetch; `globalFetch` falls to `fetchWithTauri`.
- `src-tauri/capabilities/migrated.json` allows `http://*` for `http:default`. The native destination policy (`net_policy.rs`) applies to untrusted callers only.

## Run
Evidence: Note 9 phone 1 (`29f3cde9193f7ece`, lease `llamarow-p1`), published `RisuTanium_0.1.3_android-universal.apk` SHA-256 `8A72F208D022A3D7D6BCEFD5AE4F7131E62535F080BD58CE66809A86507693F0` (`base.apk` read-back `match=yes`; tag commit `e69ebe03e`, which has `androidHttp.ts` but not #2184's Fetch models or preset). Synthetic mock llama-server on `172.30.1.27:6290` (GET `/v1/models`, POST `/v1/chat/completions`), phone on Wi-Fi at `172.30.1.28`, enabled by the maintainer by hand for one window (the guard refuses every Wi-Fi enable); Wi-Fi read back off at start and end. CDP block on `*risuai.xyz*`, `*risuai.net*`, `*realm*` confirmed on page and workers before Wi-Fi came on; hosts seen: `tauri.localhost` and the blocked synthetic probe only. Runner result file: `%TEMP%\llamarow\dv1-result.md`; mock log `%TEMP%\llamarow\mock-requests.log`. Dispatch `llamarow-dv1` (device-tester), finished completed.

| Row | Observation | Verdict |
|---|---|---|
| Add flow | "Custom endpoint" with `http://172.30.1.27:6290/v1`, empty key, saved; no error or cleartext message. | PASS |
| Model list (Test button, same `<url>/models` fetch route as Fetch models) | "Working . 2 models found . 666 ms". Mock: `GET /v1/models` from 172.30.1.28, ua `tauri-plugin-http/2.8.1`, none in the WebView network log. | PASS |
| Chat send | `ping` sent; app dialog `Error: error in request:{}`; mock received `POST /v1` three times (initial plus 2 retries), ua `tauri-plugin-http/2.8.0`; request log: URL `http://172.30.1.27:6290/v1`, response `{}`, success false. No `POST /v1/chat/completions`. | Reached the host over cleartext; reply FAIL (#2201) |

## Not covered
- The Fetch models button itself (and the llama.cpp preset) is in main, not in v0.1.3: the Test button stood in, which reads the same URL through the same `globalFetch` route; the button's own code path was not run on a device. A build of current main was not made.
- The mock's HTTP status for `POST /v1` was not logged. Streaming and abort were not exercised (no successful chat).
- Release builds with a different Android version or a vendor WebView were not tried (Note 9, Android 10, WebView 156).
- The chat row used a character left unnamed; the rename step was skipped (no effect on the route).

## Follow-up
#2201: `custom` connection with a `/v1` base URL sends chat to `/v1`. Source: `requests.ts` uses `customURL` as the full URL and gates the `/chat/completions` autofill on `aiModel === 'reverse_proxy'` plus `db.autofillRequestUrl` (so a custom model row never gets it); SIZING.md for #2168 assumed "the base with autofill". This also affects the preset's prefilled `http://127.0.0.1:8080/v1`.

## Leftovers
- Windows firewall rule `llamarow-mock-6290` still exists (removal needs an elevated shell): `Remove-NetFirewallRule -DisplayName 'llamarow-mock-6290'`. The mock process is stopped. The Wi-Fi window and the tag commit `e69ebe03e` (read from the GitHub ref API) rest on the session log, not on a file in the run folder.

