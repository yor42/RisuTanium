# Remediation brief for G2-r1 (orchestrator arbitration)

Adopt:
- F1 (SUBSTANTIVE): in ManagerAssistantFolders.svelte changeAuto, drop the `fresh.state !== 'ok'` clause so Lower and Turn off send narrowFolderGrant(id, heldRights(fresh), next) for any row still present with fresh.auto.create > next, whatever its state (native grant_narrow_with has no state check; the rights narrow in the same component already sends for any state). Gone / already off / already at or below still send nothing. Add a test in the E-T7d describe: Turn off AND Lower on an `unchecked` Remembered row each call the narrow once with the fresh rights and the right count; record it red on the current code, green after.
- F2: relabel the E-T6c "replace after an off shows no line" test as a guard for ME29 (class C), in its name/comment.
- Advisory pins (fold in, small): MY2 add an assertion in E-T5i that the audit-unwritable card has no autoReason; MY4 a client row where the fake answers `changed` (or another non-invalid code) to an auto write: content is the ordinary changed-code text (not the auto refused text) and the entry is not halted; MY5 a stop-during-auto-audit row (D pattern) asserting the stoppedBefore result and no write. Each must be killed by its mutant (MY2, MY4, MY5 as described in G2-r1); record the mutant runs and revert byte-exactly.
- F3 is the translator's: ko.ts autoRow.
