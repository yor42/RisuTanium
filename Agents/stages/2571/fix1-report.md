DONE

## Change
- utilityConversation.svelte.ts conversationBusyHere now equals busyOn: utilityRunLive(id) || (open id && (preparing || runId !== null)). Doc comment unchanged and now true.
- peerConversationDrop.svelte.test.ts: H4b (send waiting on delete-oldest prompt, preparing true, no live run) and H4c (runId set, no live run).
- Take-attempt parking test not added (not needed by the harness at this level; conversationBusyHere is the unit the host maps to busy).

## Evidence
- Red before fix: 2 failed (H4b, H4c), 12 passed.
- After fix: peerConversationDrop, conversationHost, conversationFastForwardLoop, utilityBusyEntry, conversationPipeline, hybridSend, tokenCap, compaction, scheduleIntake, scheduledRun: 26 files, 524 tests pass.
- Mutant A (drop preparing): H4b fails. Mutant B (drop runId): H4c fails. Source restored.
- svelte-check: 0 errors, 9 warnings (as before).
- CRLF preserved (CRLF count == LF count in both files).
