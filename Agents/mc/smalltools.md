### MC-14500 — Ticket smalltools (refs #2150), 2026-12-21: `playback-cancel-lifecycle` is a critical contract, with no policy revision bump

- Tag: workflow governance. Kind: product ruling. Date: 2026-12-21. Sweep ref: none.
- Source: lane A's brief for this session (the maintainer asked lane A to stage the edit); the proposal and scope are in `Agents/stages/2514/PLAN.md` ("Proposed `criticalContracts` entry", merged in #2526).
- Alternatives rejected: bumping the policy `revision` (the live state in the main checkout would then refuse every hook and registration until `adopt-revision` runs, for a list-only change); a narrower entry per file group (the failure scenarios cross files).
- Related: `MC-912`, `MC-2748`.

**What was decided.** `.claude/workflow-policy.json` `criticalContracts` gains `playback-cancel-lifecycle` (start, stop, supersede, era, owner, token, watchdog, focus, duck, host stop and page end of speech playback; scope and failure scenarios as in the 2514 plan). A change to it takes `opus-reviewer` at Gate 2, and the controller, which treats every contract other than `security-boundary` as persistence, raises that Gate 2 review to `xhigh` effort. The `revision` stays `2026-12-11.1`, so no `adopt-revision` is needed.

### MC-14501 — Ticket smalltools, 2026-12-21: the flaky Studio lore test and the legacy-dispatch fixture are fixed in the tests

- Tag: test determinism. Kind: scope cut (bounds this batch: no product behavior is decided). Date: 2026-12-21. Sweep ref: none.
- Source: #2519, #2404.
- Related: `MC-14500`.

**What was decided.** #2519: `StudioDetail.moduleAdvanced.svelte.test.ts` T3-LORE waited on a lazily imported pane (`StudioLorePane.svelte`) with `vi.waitFor`'s default 1 s; a cold first transform of that chunk outlasted it, so the toggle was missing or the entry text absent. The describe now loads the chunk in `beforeAll`. #2404: the legacy fixture hard-coded policy revision `2026-11-03.1`, which `validateDispatch` correctly refuses once it is neither the current nor the previous revision; the fixture now reads `previousRevision` from the policy, so it stays a valid legacy receipt across revision bumps. The production validation is unchanged. #2404's third question (run `.claude/scripts/*.test.mjs` in CI) is left open: it changes `.github/workflows/ci.yml`, a protected path, and needs its own ask.
