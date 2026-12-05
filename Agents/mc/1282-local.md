### MC-7760 — Local-model harness is Tier 1 tooling; no app code and no allow-list change, 2026-12-05

- Tag: orchestrator sizing in the #1282 local-harness session (not a maintainer decision). Date: 2026-12-05. Exact time: UNKNOWN. Related: `Agents/Tools/local-model/README.md`, `Agents/stages/1282/STAGE_LOCAL_HARNESS_HANDOFF.md`.

**Decision.** The harness lives entirely under `Agents/Tools/local-model/` plus two doc rows. The decision-leg row runs the app's real `runEmotionDecision` and reaches the loopback server through the module's existing injected `fetch` seam, so the #976 key host allow-list was never consulted and nothing in `src/` changed; a widened allow-list stays a maintainer security choice.

### MC-7761 — A phone reaches the local model through a loopback relay on an own port, 2026-12-05

- Tag: orchestrator ruling in the #1282 local-harness session, derived from the device guard's source (not a maintainer decision). Date: 2026-12-05. Related: `MC-7760`.

**Decision.** `adbg` allows `reverse` only as `tcp:<own> tcp:<own>`, so the briefed `reverse tcp:9931 tcp:9931` is refused. The documented route is `relay.mjs --listen <own port>` (127.0.0.1 to 127.0.0.1:9931) plus `reverse tcp:<own> tcp:<own>` through the guard, from a held lease. No device row was run; WebView cleartext to a loopback provider URL is UNKNOWN.

### MC-7762 — Row assertions are loose, the reasoning field never counts as an answer, the compaction row is harness-composed, 2026-12-05

- Tag: orchestrator ruling in the #1282 local-harness session (not a maintainer decision). Date: 2026-12-05. Related: `MC-7760`.

**Decision.** Rows assert a status, a non-empty answer, a keyword or a label inside the offered set, never exact text. `reasoning_content` is measured (character count) and never substituted for `content`, so a reply truncated inside its reasoning reads as an empty answer. The app has no compaction request builder yet, so row C1 composes its own summary request and is labelled so; it is a model capability measurement, not an app-path result.

### MC-7763 — PC perf rows taken while the local model is loaded must say so, 2026-12-05

- Tag: orchestrator ruling in the #1282 local-harness session, from the maintainer's brief (RTX 3090 at about 23.9 of 24 GB with the model resident). Date: 2026-12-05. Related: `MC-7760`.

**Decision.** A PC perf row taken while the model is loaded states "local model loaded" and records `nvidia-smi` memory at its start; rows are not run during a runner execution; a baseline prefers a clean GPU. Recorded in `Agents/Tools/local-model/README.md` and `docs/workflow/live-checks.md`.
