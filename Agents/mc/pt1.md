### MC-12880 — PT-1 tools-off set: the Custom API endpoint whatever its format, user-added custom models and unresolved model ids (#2204)
2026-12-18, asked by the pt1 session (AskUserQuestion). Answer: the recommendation. `reverse_proxy` runs without built-in tools whatever `customAPIFormat` says, because local OpenAI-compatible servers cannot be told apart by format; `xcustom:::` models (user-defined URL) and model ids that do not resolve to the catalog are also tool-free; other models get the tools when their format is on the PT-1 allowlist. Refines MC-12840 Q-P4.

### MC-12881 — PT-1 switch placement: the Utility screen panel, next to Conversation limits (#2204)
2026-12-18, pt1 session. Answer: the recommendation. The device-local "Use built-in tools in chat" switch (MC-12840 Q-P3) sits in the Utility screen panel beside Conversation limits; one UI serves Utility and Hybrid. Not added to Settings.

### MC-12882 — PT-1 plugin interceptors: runs whose only tools are pure keep plugin body interceptors (#2204)
2026-12-18, pt1 session. Answer: the recommendation. `suppressesInterceptors` is unchanged: suppression stays for workspace runs (MC-3378, MC-7886); a workspace-free Utility run that offers only the pure built-in tools keeps plugin body interceptors, since pure tool arguments come from conversation text the plugin already sees.
