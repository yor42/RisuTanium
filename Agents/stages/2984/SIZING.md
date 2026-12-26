# #2984: speech servers and device voices on Node pages

Base: `origin/main` `70782a365`. Source reading only; nothing was run yet. Tier 2.

## Mechanism

**Part 1, speech servers.** `selectTransport` (`src/ts/process/utility/speech/transport.ts`) has two outcomes: the app's native fetch, or a plain browser `fetch`. A Node page gets the second. The browser refuses it when the speech server sends no CORS headers, or when the page is https and the server is http (loopback excepted).

The server side already exists. `/proxy-library` (`server/node/libraryProxy.cjs`, `requestChecked` in `server/node/server.cjs`, `server/node/proxyPolicy.cjs`):
- needs the page's sign-in;
- refuses a redirect to another origin before anything is sent there;
- classifies address literals, and every address a name resolves to at connect time, and connects only to the addresses it checked, so a DNS answer that changes later is checked again;
- allows public and loopback addresses always, private ones only with `RISU_PROXY_ALLOW_PRIVATE=1`;
- marks its own refusals with `risu-proxy-error`.

`nodeLibraryFetch` (`src/ts/network/untrustedFetch.ts`) turns two marks into typed refusals: `PROXY_DESTINATION_BLOCKED` to `blocked-private`, `PROXY_REDIRECT_CROSS_ORIGIN` to `redirect-refused`. Other marks become a plain error whose text names MCP.

So part 1 is a third transport in the page. **No server file and no network policy changes** unless the maintainer chooses a separate permission for speech servers.

**Loopback.** Through the server, `127.0.0.1` is the server's machine; from the browser, it is the device the browser runs on. Today it is always the second.

**Part 2, device voices.** The voice file `consent/voice-profiles.json` is on the server and shared by every browser. `nativeSpeech.ts` looks the saved voice id up in the browser's own list and answers `voice-unavailable` when it is absent. The notice offers "Voice settings" only, and a change there changes the voice for every browser.

## Saved data

`voiceDoc.ts` keeps unknown members at every level, and `mergeSettings` keeps unknown members of `settings` through an edit. A new member of a connection's `settings` is therefore ignored and preserved by 0.1.4 and 0.1.5. To be proved with a test against the released readers.

## Affected files

`speech/transport.ts`, `adapters/openaiClip.ts`, `voiceAdapters.ts`, `adapters/nativeSpeech.ts`, `types.ts`, `voiceView.ts`; `ManagerVoiceConnectionForm.svelte`, `ManagerVoiceProfileForm.svelte`, `readAloudState.svelte.ts` and its notice; `en.ts` and 7 locales; `server/node/readme.md`; tests. No file of another running ticket, apart from the shared locale files.

## Risks the plan must cover

- A server that fetches for a page can be misused to reach private addresses. Tests on the speech path: redirects, private and loopback addresses, a name whose DNS answer changes.
- Sending reply text twice, or from another machine than the user chose.
- A silent change of a saved connection's route or of the meaning of `127.0.0.1`.
- A silent replacement of a missing voice (`MC-13850` item 2).
- Lazy loading of the speech modules, and `utilityConversation.svelte.ts` loading in Node.

## Stages

One PR.
