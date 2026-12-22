### MC-14890 — Fourth local heavy-job slot D until 2027-01-03, 2026-12-22

Kind: scope cut

- Ruling: until 2027-01-03 inclusive, `docs/workflow/gates.md` allows a fourth local heavy-job run slot D (`%TEMP%\risu-b715\fullrun-slot-d`, same `mkdir` claim and `owner.txt` rules), claim order A, B, C, else D, so at most four heavy jobs at once; the 14 GB free-RAM floor stays per job and is the real limit on a 64 GB machine. Reason: account 1 is at 3% weekly quota after a reset, account 2 is exhausted but has a reset, and all resets expire 2026-12-25; wasting that quota is worse than the extra load. Deferred part: restoring two slots. Follow-up: the revert PR (recipe in MC-14892). Extends MC-14650.

### MC-14891 — maxImplementationTracks 14 until 2027-01-03, 2026-12-22

Kind: scope cut

- Ruling: until 2027-01-03 inclusive, `maxImplementationTracks` in `.claude/workflow-policy.json` is 14 instead of 10 (and 6 permanently), same reason as MC-14890. `maxDeviceTracks` stays 2. Policy `revision` is not bumped, as in MC-14652. Deferred part: restoring 6. Follow-up: the revert PR (MC-14892). Extends MC-14651.

### MC-14892 — Revert recipe now covers slot D, 2026-12-22

Kind: scope cut

- Lane A's scheduled task `trig_01KwxpKUpZrgcrDpfwyVzW9H` fires on or after 2027-01-04 and its revert recipe (MC-14654) must now ALSO delete the slot D wording: set `maxImplementationTracks` back to 6 (not 10), and delete every TEMPORARY sentence, "else slot C, else slot D" and "slots C and D" wording in `docs/workflow/gates.md`, `docs/workflow/live-checks.md`, `docs/workflow/routing.md` and `.claude/skills/ui-audit/SKILL.md` (search `TEMPORAR`, `slot C`, `slot D`, `MC-14650`, `MC-14890`). Lane A must update that scheduled task's prompt accordingly. Verify with `node --test .claude/scripts/workflow-parallel.test.mjs`. Remove a leftover `fullrun-slot-d` folder only if stale and unowned.
