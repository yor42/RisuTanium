# MC entries for #2414 (session envsecret), block MC-14200..MC-14209

### MC-14200 — #2414: /api/env-secret stops returning keys; `${NAME}` references resolve server-side, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, recommended option selected). Kind: product ruling. Related: MC-13332, MC-191, MC-874 (hosted is private-only, barebones security by design), #2395 (Node always-on D0; not designed here).

**Ruling.** Question: what #2414 does to `/api/env-secret`, given that enrolled pages resolve `${NAME}` key references through it and the server cannot tell a page's enrolled key from a runner's. Selected: "Server-side substitution (Recommended)": `${NAME}` keeps working, the Node server substitutes the value into the outgoing proxied request, and no response carries a `RISU_*_KEY`, `*_TOKEN` or `RISU_ALLOWED_ENV` value; the route stops returning values.

**Open.** Runner credential placement stays with #2395 (D0 design merged: the unattended runner never calls /api/env-secret and refuses `${NAME}`; MC-14216). This ticket is correct for today's enrolled-page-only world. See MC-14209 for the seam where the paired-runner narrowing attaches.

### MC-14201 — #2414: server substitution is not bound to a destination host, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, option 1). Kind: product ruling. Related: MC-14200, MC-874, MC-191.

**Ruling.** Substitution of `${NAME}` on the Node proxy applies for any destination host, consistent with the private-only, barebones-security posture. The value stays out of page JS and responses; a hostile plugin or card script on an enrolled page can still make the server send it to a host of that script's choosing, and that is accepted.

### MC-14202 — #2414: bare-fetch sites and Vertex refuse `${NAME}` on a Node page, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, option 1). Kind: product ruling. Related: MC-14200.

**Ruling.** The call sites that use a bare browser fetch with a resolved key (nanogpt, openrouter, tts, stability, google tokenizer, PlaygroundSubtitle, DeepL plain fetch) and the page-side Vertex JWT mint answer `${NAME}` on a Node page with a clear "unsupported on the Node server for this feature" error (`SecretRefError` kind `unsupported`). Those features need a pasted key on Node. Moving them through the proxy is not decided here; the maintainer was not offered it as a separate follow-up beyond this ruling, so it is a new product question if wanted.

### MC-14203 — #2414: no response scrub of substituted keys, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, option 1). Kind: product ruling. Related: MC-14200.

**Ruling.** The server does not scrub a substituted value from upstream responses.

### MC-14204 — #2414: an old cached bundle gets the generic "unavailable" text, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, option 1). Kind: product ruling. Related: MC-14200.

**Ruling.** A page bundle that still calls `/api/env-secret` receives a uniform 404 and shows the existing "unavailable" text for the reference; no new string and no new locale keys.

### MC-14205 — #2414: a referenced key on a Node page routes chat, model-list and batch fetches through the proxy, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, recommended option). Kind: product ruling. Related: MC-14200, plan OQ-1.

**Ruling.** On a Node page, `fetchNative` (streaming chat, model lists, Anthropic batch) with a `${NAME}` key goes through `/proxy2` or stream jobs so server substitution applies. Pasted keys are unchanged.

### MC-14206 — #2414: Bedrock refuses `${NAME}` on a Node page, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, recommended option). Kind: product ruling. Related: MC-14202, plan OQ-2.

**Ruling.** Bedrock signs SigV4 in the page with the key, so on a Node page a `${NAME}` key answers `unsupported` like Vertex. A server-side signer is not built here; it was not offered as a separate follow-up beyond this ruling.

### MC-14207 — #2414: the existing `secretRefUnsupported` text is reworded platform-neutral, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, recommended option). Kind: product ruling. Related: MC-14202, plan OQ-3.

**Ruling.** The existing key's text no longer says the platform has no access to the server's environment; same key, new neutral wording through ui-copy, in en and the 7 other locales via the translator role. No new key.

### MC-14208 — #2414: localhost plain-fetch and userscript routes refuse `${NAME}` on a Node page, 2026-12-21

- Tag: maintainer ruling (AskUserQuestion, recommended option). Kind: product ruling. Related: MC-14202, plan OQ-7.

**Ruling.** A `${NAME}` key on the localhost plain-fetch and userscript routes answers `unsupported` on Node, so no page-side route carries a value.

### MC-14209 — #2414: ordering and seam against #2395 D0, 2026-12-21

- Tag: lane A interface message, not a maintainer ruling. Kind: scope cut (names the deferred part: narrowing substitution for a paired runner; follow-up belongs to #2395 stage S3a/S3b).

**Record.** D0 orders #2414 after S3a and before S3b/S4b, and says #2414 narrows /api/env-secret at runtime where a runner is paired (scheduleRunnerPaired() / caps.scheduleRunner). This ticket makes /api/env-secret return no value for every client, which is stricter than D0 needs, so no runner-specific branch is built here. The seam where a paired-runner refusal attaches is the single call to substituteReferences in server.cjs readProxyRequest, shared by /proxy2 and stream jobs; a paired runner session would be refused substitution there. S3a pieces are not built.
