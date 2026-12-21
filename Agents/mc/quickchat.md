### MC-14625 — Quick Chat keeps the default assistant's memory with casual memory on, and the casual help says so, 2026-12-22

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-22. Related: #2531, MC-13540, MC-13232 item 2, MC-14491, MC-14499 (its deferral closes here).
- Asked: Quick Chat starts bound to the default assistant, so with casual memory on it uses that assistant's memory, not the casual pool; what should it do? Options: keep the default assistant and say so (recommended); start unbound while casual is on; not in this ticket; never.
- Answer: **keep the default assistant and say so.** No behavior change. A Quick Chat that opens with no assistant (no default, or a default that cannot start Hybrid) is a chat without an assistant and joins the casual pool when it is on. The casual setting's help text says both.
