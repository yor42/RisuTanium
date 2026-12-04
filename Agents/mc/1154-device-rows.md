# MC block 7420-7429 (#1154 device rows R1, R4, R2a, R3, R5 on the measure build, 2026-12-04)

Related: #1154, MC-350, MC-1666, MC-7300, MC-7303, MC-7304.

### MC-7420 — 2026-12-04, maintainer (AskUserQuestion); picker screencaps allowed, crops only
Question as asked: the device-run brief said "no full screenshots", and the runner's guard screencap of the native file picker was denied; may the runner take the picker screencap? Chosen option: "Allow picker screencaps, crops only": the runner may save the picker screencap into its run folder, never opens the full image, and views only crops of the title bar, search field and fixture row. Applies to the #1154 rows runs on the leased Note 9.

### MC-7421 — 2026-12-04, session; store rebuilt instead of restored
Phone 1 held 18,000 assets and 485 characters, not the ~221,756-entry store the rows were specified for. After `pm clear` the session rebuilt E = 221,756 by two default-knob imports (150,026 then 71,730 fixture assets; seeds 1337 and 1338). Judged within "restore that state or restate E" (MC-7303). The rebuilt store was fast; this is the main caveat of the findings.

### MC-7422 — 2026-12-04, session; first-run wizard skipped after pm clear
After `pm clear` the app opens its first-run wizard. The runner taps the app's own OK and then "설정 건너뛰기" once; nothing else is entered. Synthetic data only (MC-1666).

### MC-7423 — 2026-12-04, session; Korean IME recipe on phone 1
Phone 1's Korean keyboard mangles `input text` in the picker search field. One `input keyevent 204` (language switch), clearing the field and one retype fixes it. Baked into the later run briefs.

### MC-7424 — 2026-12-04, session; Sonnet runner for device runs
`device-runner` (Haiku) could not be registered for these dispatches; each run used one `sonnet-coder` subagent registered with workflow-control. The rows need a judgement at each picker and wizard step.

### MC-7425 — 2026-12-04, session; slow state did not reproduce, so no layout or durability proposal
On phone 1 the copy cost stayed flat from 0 to 241,860 entries in `assets/` (create 0.23 to 0.33 ms, rename 0.17 to 0.26 ms per window). Sharding (R3) and a temp subdirectory (R5) changed nothing; skipping per-file fsync (R4) made the copy about 15 times faster. Recorded as the conclusion that entries in one flat directory are not sufficient to cause the D4/G slowdown (READ, n = 1 per arm, one phone). No layout or durability change is proposed (maintainer ruling 2026-12-04: measure first). The cheapest next discriminator is R1a on phone 2.

### MC-7426 — 2026-12-04, session; lease end left phone 1 needsReset
`workflow-device-reset.mjs end` stopped with "no start baseline" because the grant owed no reset and `start` was never run; the lease was released without `--clean`. Phone 1 carries the R5 store (150,026 flat files, 20 characters) and is marked needsReset for the next holder.
