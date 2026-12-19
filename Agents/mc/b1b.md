# MC entries from b1b (scheduled runs B-1b page runner, #2302)

Block MC-13590..MC-13599 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2302/SIZING.md`; plan: `Agents/stages/2302/PLAN.md`.

**Source.** The maintainer's answers through AskUserQuestion in the #2302 session on 2026-12-19. The chosen option label is quoted verbatim. Each entry is tagged **maintainer ruling**.

### MC-13590 — B-1b surfaces run outcomes as engine events only, 2026-12-19

**Maintainer ruling.** Asked how B-1b surfaces runner outcomes (skipped, missed, failed, interrupted, clock changed) under the 2026-12-19 rule that ticket lanes build engines and no screens, the maintainer chose "Engine event only (Recommended)". B-1b emits typed outcome events through the runner's injected notify seam, with no strings and no `en.ts` keys. The UI follow-up (MC-13521; #2318 or a later ticket) renders the toasts, the "Scheduled reply being written" strip with Stop, and the Settings rows, designed with the frontend-design skill.

### MC-13591 — B-1b ships dormant; device rows DV-1..DV-6 move to the UI follow-up, 2026-12-19

**Maintainer ruling.** Told that after B-1b no switch writer, arm writer or `run` creator exists (MC-13520..MC-13522), so the runner stays dormant and DV-1..DV-6 could only run by hand-seeding app state, the maintainer chose "Defer DV-1..6 (Recommended)". B-1b is accepted on hermetic Vitest coverage; DV-1..DV-6 are a leftover owned by the UI follow-up PR. No debug arming path is added.
