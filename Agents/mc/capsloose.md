### MC-14650 — Third local heavy-job slot until 2027-01-03, 2026-12-22

Kind: scope cut

- Ruling: until 2027-01-03 inclusive, `docs/workflow/gates.md` allows a third local heavy-job run slot C (`%TEMP%\risu-b715\fullrun-slot-c`, same `mkdir` claim and `owner.txt` rules); the free-RAM floor stays 14 GB per job. Reason: a usage reset expires 2026-12-25 and quota is doubled until 2027-01-03; wasting it is worse than the extra load. Deferred part: restoring two slots. Follow-up: the revert PR (recipe in MC-14654).

### MC-14651 — maxImplementationTracks 10 until 2027-01-03, 2026-12-22

Kind: scope cut

- Ruling: until 2027-01-03 inclusive, `maxImplementationTracks` in `.claude/workflow-policy.json` is 10 instead of 6, same reason as MC-14650. Deferred part: restoring 6. Follow-up: the revert PR (MC-14654).

### MC-14652 — What the temporary loosening leaves unchanged, 2026-12-22

Kind: scope cut

- Unchanged: `maxDeviceTracks` 2 (two physical Note 9s), `maxRecordsTracks`, the 14 GB RAM floor, quota guards, gates and review requirements. The policy `revision` is not bumped: the cap is read from the policy file at each registration (`workflow-control.mjs`, the `Implementation track cap` check), and the revision is compared only against state and dispatch records, so a bump would need an adoption step and could freeze live state for no gain. Already-running sessions see the new cap only after their worktree merges main.

### MC-14653 — Marking the temporary text, 2026-12-22

Kind: scope cut

- Every changed line is marked TEMPORARY with the expiry date: gates.md (slot text), the ui-audit skill (slot text), routing.md (cap text). The JSON policy file has no comment syntax, so its marker is this entry.

### MC-14654 — Revert recipe, 2026-12-22

Kind: scope cut

- On or after 2027-01-04, one PR: set `maxImplementationTracks` back to 6 in `.claude/workflow-policy.json`; delete the TEMPORARY sentences and the "else slot C" and "all slots" wording in `docs/workflow/gates.md`, `.claude/skills/ui-audit/SKILL.md`, `docs/workflow/live-checks.md` and `docs/workflow/routing.md` and `docs/workflow/live-checks.md` (search `TEMPORAR`, `slot C`, `MC-14650`); no revision bump or state adoption is needed. Verify with `node --test .claude/scripts/workflow-parallel.test.mjs`. Remove any leftover `fullrun-slot-c` folder only if it is stale and unowned.
