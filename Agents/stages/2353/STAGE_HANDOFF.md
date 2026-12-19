# #2353 stage handoff

- Fix: `requestGoogleCloudVertex` (src/ts/process/request/google.ts) refuses when `arg.customURL === ''` (route chose its own destination, no connection) with `language.utility.customModelNoConnection`, `noRetry: true`, before any key read or fetch. `undefined` (ordinary Google models) is unchanged.
- Same class also closed: `reverse_proxy` in the Google format with no proxy connection.
- New key `utility.customModelNoConnection` in en + 7 locales.
- Tests: requestTarget.request.test.ts. Red on the base: GoogleCloud, Vertex and reverse-proxy cases (they sent to Google's host with the global key). The connection-present case is a compatibility guard (passes before and after).
- Not changed: Anthropic/OpenAI-style builders use `??`, so an empty url stays a relative path.
- Instructions for next stage: none; merge by lane A.
