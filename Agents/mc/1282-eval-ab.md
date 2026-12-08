### MC-9250 — #1282 A1: one-way rules P, V, S2' and detectors D2/D3 on the dev bank, 2026-12-08

- Tag: orchestrator finding (not a maintainer decision). Date: 2026-12-08. Related: `MC-8852`, `Agents/Findings-2026-12-08-1282-eval4-judge1.md`.

**Decision.** On the seen eval3 bank, A1+P+V+S2' false-approves 2 of 445 (both held-out) at 160/211 approve-gold; D2 and D3 add no reduction on top and cost 6 to 12 approve-gold. Development evidence only; S2' saw eval3 failures; the bar needs the A3 fresh bank. Not tuned after scoring; rule hashes were frozen in `eval4/FROZEN.json` before scoring.

### MC-9251 — #1282 A2: small judge models on J1, 2026-12-08

- Tag: orchestrator finding. Date: 2026-12-08. Related: `MC-8852`, `MC-8856`.

**Decision.** Qwen3-4B-Instruct-2507, Granite-4.0-micro and Phi-4-mini (SmolLM3-3B dropped: it reasons first, about 28 s per request) run on the J1 render over the eval3 dev bank: 132, 232 and 2 false approves of 445 alone (67, 129, 0 with the scan; Phi abstains on 75% of approve-gold). Every server accepted `response_format`, `temperature` and `max_tokens`. No small model is a certified judge; the one generic disclosure stays (MC-8851).

### MC-9252 — #1282 stage B is owed to lane A, 2026-12-08

- Tag: orchestrator note. Date: 2026-12-08. Related: `MC-8852`.

**Decision.** The Note 9 loopback-relay row (cleartext WebView, `response_format` through the app path, latency, RAM) was not run by this session; the row spec is in findings section 5 and goes through a leased `device-runner`.
