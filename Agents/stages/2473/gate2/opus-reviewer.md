[REJECT]

# portC review (opus-reviewer): Google Custom Search address, https-only (MC-14340)

## Summary

The address check does what MC-14340 asks for every path through the app's own code. Typed, stored and restored addresses are all parsed by WHATWG `URL`. A request goes out only to the normalized `https:` href, with no userinfo, query or fragment. A stored non-https address throws in `checkHandshake`, and `createMCPClient` drops the half-set instance (mcp.ts `createMCPClient`/`ensureMCP`), so no tool call can reach it. Adding the field does not break the rtb side-store round trip, the `.bin` (the store is not in `.bin` on either side) or older readers. The tests fail with an identity validator, with upstream's validator and with the check removed at the typed or the load site. One survivor: the build-time check, which is redundant today.

One SUBSTANTIVE finding blocks: Cancel, Back or Escape on the new address prompt does not cancel. It completes setup, saves the key and engine ID with the Google address and sends the search (confirmed by running it, Evidence E4). The two earlier prompts in the same flow treat that same answer as abort. Fixing it in this PR is a small change.

Redirect following (https server -> http Location) is outside the address check. It is raised as a Maintainer question, not a finding (see below).

Scope reviewed: worktree `C:\Projects\RisuAI\.claude\worktrees\portC`, uncommitted diff against HEAD ef18e6644, limited to `src/ts/process/mcp/googlesearchclient.ts`, `src/ts/process/mcp/googlesearchclient.test.ts` (untracked), the `alerts.googleSearchEnterAddress` line in `src/lang/{en,ko,cn,de,es,ja,vi,zh-Hant}.ts`, and `Agents/mc/portC.md` (MC-14340). Other files in the worktree diff (BookmarkList, CharConfigPanel, nodeStorage, bergamotTranslator, sortBy* locale keys) are not reviewed here.

## Findings

### F1. SUBSTANTIVE: Cancel on the address prompt saves the credentials and searches Google
- Classification: defect. Follow-up: fix-in-this-PR. Plan-level: no (there was no separate plan; the ruling fixes the design, and this is the prompt's cancel handling).
- Governing contract: `src/ts/alertCancel.ts` `PromptCancel`/`ALERT_INPUT_CANCEL`. Cancel, Back and Escape write the caller's `cancel` answer (alertBack.ts `offeredCancel`, the `input: CANCEL_IF_OFFERED` row), and an aborted or withdrawn prompt resolves with the same answer (alertPrompts.ts). `ALERT_INPUT_CANCEL` exists for "a caller that guards on it before using the text", which is the case where blank is a meaningful answer. MC-14340 gives blank a meaning: blank means Google.
- Input / reachable state: first setup. The user enters the key and the engine ID, then presses Cancel, Back (Android) or Escape on the address prompt, or the prompt is withdrawn.
- Expected: setup is cancelled, as it is for the key and engine-ID prompts (`{ cancel: '' }` there leads to "... is required" and nothing is saved). Nothing is stored and no request is sent.
- Observed (executed, E4): the handshake succeeds, `google-search-creds` is stored as `{apiKey:'key', searchEngineId:'cx', baseUrl:'https://customsearch.googleapis.com/customsearch/v1'}`, and `fetchNative` is called against `https://customsearch.googleapis.com`. Cause: `googlesearchclient.ts` `initializeCredentials` passes `{ cancel: '' }` to the address `alertInput`, and `resolveGoogleSearchBaseUrl('')` returns the Google default.
- Affected scope: the first-setup flow of the internal Google search MCP. The key goes over https to Google, so this does not breach the http rule of MC-14340. The harm is that cancelling still persists a credential and sends it. That matters most to a user who meant to enter a custom server and whose "key" is that server's secret.
- Closure condition: Cancel, Back, Escape or withdrawal on the address prompt ends setup with nothing saved and no request. For example, pass `{ cancel: ALERT_INPUT_CANCEL }` and throw before `setItem` when the answer equals it; a cleared field still means Google. Add a test in which the third `alertInput` resolves to the offered cancel answer (read from the call's options, not hard-coded) and that asserts `store.has('google-search-creds') === false` and `fetchNative` not called. The test must fail against the current code.

### F2. EDITORIAL: the doc comment claims more than the check guarantees for an empty `?` or `#`
- `resolveGoogleSearchBaseUrl` refuses a query or fragment through `parsed.search || parsed.hash`. For `https://host/v1?` and `https://host/v1#`, both are `''` (WHATWG returns the empty string for an empty query or fragment), so the address is accepted and `href` keeps the trailing `?` or `#`. `buildSearchUrl` then produces `https://host/v1??key=K...` (the key arrives as a parameter named `?key`) or `https://host/v1#?key=K...` (the key sits in the fragment and is not sent). Executed in E3.
- Key safety holds: the key goes only to the same https host, or nowhere. The comment "never travels ... to an address the URL parser reads differently from the check" is still slightly inexact. Optional fix: refuse when `parsed.href` contains `?` or `#`, or build the request with `new URL(base)` plus `url.search = params`. Not blocking.

## Maintainer questions

- Q1 (policy-conflict, redirect following). `fetchNative` sends this client's requests with no `NativeInternal`, so on Tauri (desktop and Android) the plain reqwest 0.12.28 client follows up to 10 redirects, including https -> http. Pinned source `reqwest-0.12.28/src/redirect.rs` `TowerRedirectPolicy::redirect` only refuses non-http(s) schemes unless `https_only`, and Cargo.lock pins 0.12.28. On a Node-hosted page the browser's `fetch` also follows redirects.
  - A redirect does not carry the original query to the new hop: the new request is exactly the Location URL. On an https -> http hop, reqwest's `make_referer` sends no Referer. So the key reaches http only if the chosen https server writes it into Location, for example a reverse proxy with `return 301 http://$host$request_uri`.
  - On an https -> other https host hop, reqwest's default Referer (`referer: true`, async_impl/client.rs) does carry the full previous URL, `key=` included, to the new host.
  - Both cases need the chosen server's cooperation, and that server already holds the key. Google as the default carries the same property, unchanged from before.
  - The fork already has a same-origin-redirect mechanism for user-chosen endpoints that carry secrets: `network/untrustedFetch.ts` `libraryNativeFetch`, with `sameOriginRedirects: true`, effective on Tauri only.
  - Question: does MC-14340's "never sent over http" also cover server-issued redirects? If yes, route this client through `libraryNativeFetch` with `allowPrivate: true`, so a user's own LAN https server still works. That closes it on Tauri; the Node-hosted browser path would remain. If no, the comment wording "so the key never travels over http" is acceptable as a statement about the addresses the app sends to.

## Non-blocking improvements

- The build-time check in `buildSearchUrl` has no test of its own (mutant M4 survives). It is redundant today, because `BASE_URL` is private and only ever assigned the default or a `resolveGoogleSearchBaseUrl` result. It would only matter after a refactor. MC-14340 names it as one of three checks, so a test would need a seam (for example, export `buildSearchUrl` logic as a function). Benefit: low. Cost: a small seam.
- Returning `parsed.href` instead of the trimmed input is not tested (mutant M11 survives). Browsers, Node and the Rust `url` crate all follow WHATWG and normalize the same way, so the two choices behave alike today. No action needed.
- The new thrown messages ("Custom Search API address must start with https://", and the others) are English literals, like the existing "Google Custom Search API Key is required" in the same flow. They reach the user through the MCP creation error. Localizing them would mean new keys in all 8 locales; that is the translator's call and outside this port.
- A stored non-https address (possible only through a hand-edited backup or store, since the typed path refuses it) fails on every handshake, and there is no UI to re-enter the address. This is not a finding, per AGENTS.md: no recovery design for already-corrupted fork-local state.
- Downgrade reader: a fork build older than this change that restores an rtb holding a custom `baseUrl` ignores the field and sends the key to Google over https. MC-350 covers forward reads only. This is noted, not a finding.

## Answers to the brief's questions

1. **Can the key reach a non-https or unvalidated address?**
   - Through the app's own address handling: no. E2 and E3 show that every accepted input normalizes to an `https:` href, and the request host equals the parsed host. This covers the typed, stored and restored-rtb paths, uppercase schemes, backslashes, tabs, newlines, NUL and other C0 controls, `https:host`, IPv6, hex IPv4, percent-encoded hosts, ideographic full stops, `@`, `:@`, `/../`, `%3F` and non-string stored values (a number throws a TypeError, which is also a refusal; null means Google).
   - The `checkHandshake` ordering is safe. `API_KEY` and `SEARCH_ENGINE_ID` are set before the load check throws, but `initialized` stays false and `createMCPClient` never registers the instance. The next ensure builds a new client and re-reads the store, so a rejected address fails again: no prompt, no request.
   - Redirects: see Q1.
2. **Round trips.**
   - rtb: the side store is generic. `sideLines.ts` writes `{k, j: value}` JSON lines, the `forage` kind in `sideStores.ts` `readSideStore` applies no schema, and only `googlesearchclient.ts` reads `apiKey`/`searchEngineId`/`baseUrl`. An added string field round-trips unchanged (by reasoning from source; the existing sideStores round-trip test passes, E1, but its fixture has no `baseUrl`).
   - `.bin`: neither the fork nor upstream/main puts this store in `.bin` (E5: `git grep` on upstream/main finds `google-search-credentials` only in googlesearchclient). MC-175, MC-223 and MC-774 are unaffected.
   - Shape: upstream 4bed0d384 stores the same `baseUrl` field name in the same store, so the shapes match.
   - Old readers ignore the field (see the downgrade note).
3. **Are the tests meaningful?** Yes (E2).
   - The identity validator fails 11 of 17 tests, and upstream's `^https?://` validator fails 8.
   - Removing the load check fails 1, removing the typed check fails 1, and removing load plus build, or typed plus build, fails 1 each.
   - Removing the protocol, login or query/fragment checks fails 6, 1 and 2 respectively.
   - Survivors: build-only removal (M4) and href-vs-trimmed (M11), both discussed above.
   - Compared with the pre-port fork base, the new tests fail at import, since `resolveGoogleSearchBaseUrl` does not exist there; that proves nothing on its own. The meaningful reproducer is M2, upstream's validator, which is the deviation MC-14340 rules on.
4. **Wording.**
   - The English prompt "Enter the Custom Search address. It must start with https://. Keep the default to use Google:" is accurate for the shipped behavior. It does not mention that a blank address also means Google, but the prefilled default makes that moot.
   - The seven translations say the same thing: https:// is required, and keeping the default uses Google. Each was checked in the diff. The interpolation-free key sits in `alerts` in all 8 files, and localeParity passes (E6).
   - The error strings are accurate: "not a valid address", "must start with https://" and "cannot contain a login, query or fragment". The last one does not cover an empty `?` or `#` (F2).
   - F1 is a cancel-semantics defect, not a wording defect.

## Evidence

All runs used the uncommitted worktree snapshot at HEAD ef18e6644, Node v24.19.0, vitest 4.1.12 through the worktree's `node_modules` junction to `C:\Projects\RisuAI\node_modules`, on Windows 11.

- E1 (executed): `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/googlesearchclient.test.ts src/ts/drive/tests/rtb/sideStores.test.ts` in the worktree: 2 files, 65 tests passed.
- E2 (executed, mutants in scratch only): harness `C:\Users\yor42\AppData\Local\Temp\portC-rv\h`, with a copy of googlesearchclient.ts, the unchanged test file, stubbed alert, globalApi, internalmcp, mcplib and lang modules, and a node-env vitest config. Script `...\portC-rv\run-mutants.ps1`, output `...\portC-rv\mutants.out`.
  - M0 baseline: 17/17 pass.
  - M1 identity: 11 fail. M2 upstream regex: 8 fail.
  - M3 load removed: 1 fail. M4 build removed: 0 fail (survivor). M5 typed removed: 1 fail.
  - M6 load+build removed: 1 fail. M7 typed+build removed: 1 fail.
  - M8 query/fragment check removed: 2 fail. M9 login check removed: 1 fail. M10 protocol check removed: 6 fail.
  - M11 return trimmed instead of href: 0 fail (survivor).
- E3 (executed): `node ...\portC-rv\urlprobe.mjs` runs an exact copy of the validator logic over 29 inputs. Every accepted non-blank input yields an `https:` href. `?` and `#` lead to the key being misplaced (F2). `http://`, `blob:` and `user@` are refused, and the number 5 throws.
- E4 (executed, diagnostic): `...\portC-rv\h\src\ts\process\mcp\cancelprobe.test.ts`. The third `alertInput` returns its offered `options.cancel`. Output: handshake ok; saved `{"apiKey":"key","searchEngineId":"cx","baseUrl":"https://customsearch.googleapis.com/customsearch/v1"}`; fetched `["https://customsearch.googleapis.com"]`.
- E5 (executed): `git grep -n "google-search-credentials\|google-search-creds" upstream/main -- src` matches googlesearchclient.ts and its test only. `git show 4bed0d384` confirms upstream accepts `^https?://` and stores `baseUrl`.
- E6 (executed): `node node_modules/vitest/vitest.mjs run src/lang/localeParity.test.ts`: 7/7 pass.
- E7 (executed): `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree with an 8 GB heap: exit 0, `12098 FILES 0 ERRORS 9 WARNINGS`. No warning names googlesearchclient; the warnings are in unrelated files and tsconfig output paths.
- Source read (reasoning, not executed):
  - The `fetchNative` branches in `src/ts/globalApi.svelte.ts`: userScriptFetch, Tauri `streamed_fetch` with `policy: internal?.nativePolicy ?? null`, the web proxy, and the Node-hosted plain `fetch`.
  - `src-tauri/src/streamed_fetch.rs` `build_client`: without a policy it uses the plain reqwest client.
  - reqwest 0.12.28 `redirect.rs`, the `TowerRedirectPolicy` follow logic and `make_referer`, and `async_impl/client.rs` defaults `referer: true` and `https_only: false`.
  - `src/ts/process/mcp/mcp.ts` `createMCPClient`/`ensureMCP`, `src/ts/alertBack.ts`, `src/ts/alertCancel.ts`, `src/ts/drive/rtb/sideStores.ts` `readSideStore`, and `sideLines.ts`.

## Type check

svelte-check passes with 0 errors for the whole worktree snapshot, including the unrelated changes in it (E7).

## Artifacts (outside the repository; reviewer-created)

- `C:\Users\yor42\AppData\Local\Temp\portC-rv\urlprobe.mjs`
- `C:\Users\yor42\AppData\Local\Temp\portC-rv\run-mutants.ps1`, `...\mutants.out`
- `C:\Users\yor42\AppData\Local\Temp\portC-rv\h\` (scratch harness; `node_modules` inside it is a junction to `C:\Projects\RisuAI\node_modules`, so remove only the link and never recurse into it)
- `C:\Users\yor42\AppData\Local\Temp\portC-rv\check.out` (svelte-check output)
- No repository file was written. The final mutant step restored the scratch copy to the original text.
