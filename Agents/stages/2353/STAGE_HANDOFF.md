# #2353 stage handoff

- Fix: `requestGoogleCloudVertex` (src/ts/process/request/google.ts) refuses when `arg.customURL === ''` (route chose its own destination, no connection) with `language.utility.customModelNoConnection`, `noRetry: true`, before any key read or fetch. `undefined` (ordinary Google models) is unchanged.
- Same class also closed: `reverse_proxy` in the Google format with no proxy connection.
- New key `utility.customModelNoConnection` in en + 7 locales.
- Tests: requestTarget.request.test.ts. Red on the base (global Google and Vertex credentials are real connections in the fixture): the GoogleCloud xcustom and reverse-proxy cases send to generativelanguage.googleapis.com with the global key; the Vertex xcustom and reverse-proxy cases mint a token from the global Vertex account and send to aiplatform.googleapis.com. The connection-present case is a compatibility guard (passes before and after).
- Not changed: Anthropic/OpenAI-style builders use `??`, so an empty url stays a relative path.
- Instructions for next stage: none; merge by lane A.

## Leftovers
- MQ1 (maintainer question, pre-existing and upstream-identical, outside MC-13750): a Vertex-format custom or proxy route WITH a connection still mints a token from the global Vertex account and sends it as `Authorization: Bearer` to the custom host. Product/security choice; not changed here.
- Copy nit (editorial): `customModelNoConnection` also shows for a connection whose url is empty; the refusal is right, the wording is slightly general.
