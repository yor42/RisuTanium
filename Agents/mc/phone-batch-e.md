# MC entries, session phone-batch-e (batch E device rows), block 7550..7559

### MC-7550 — Batch E: S12 measured FAIL on a NORMAL build; S3a-D1 and S1-D1 recorded, 2026-12-04

- Tag: device evidence (no maintainer decision). Date: 2026-12-04. Exact times: UNKNOWN. Related: `MC-7120`, `MC-7122`, `MC-7123`, `MC-7491`, `MC-1666`.

**What was done.** Two Sonnet runner dispatches on phone 2 against signed NORMAL release builds of c02f5c74e (BASE) and f8c5e39b2 (MAIN). #1234 S12 on the 112-card template missed the bar in all three runs (largest gap 189.5, 307.8, 216.5 ms; second gap 188.0 ms in run 2); the 411 and 360 px "Expand all" label is one line. #1267 S3a-D1 is PARTIAL (workspaces, preset, character and setting intact, but the workspaces held no files and the skill library was not exercised). #1266 S1-D1 PASS (hint wraps to three lines at 411 and 360 px, not clipped). Details: `Agents/Findings-2026-12-04-phone-batch-e.md`.

**Consequence.** No code was changed; the S12 miss path (lever 1, Stage 2 body split, field-sizing, revised bar options) is lane A's and the maintainer's.

### MC-7551 — Device runner route: Sonnet via `sonnet-coder`, 2026-12-04

- Tag: process. The policy route for `device-runner` is Haiku; MC-7491 asks for Sonnet on UI-heavy rows, so the dispatches registered the `sonnet-coder` role (a device role in `scheduling.deviceRoles`). A first registration under `device-runner` was finished `failed` unused.
