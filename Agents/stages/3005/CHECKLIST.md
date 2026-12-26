# #3005 implementation checklist (Gate 1 round 1 and the orchestrator's rulings)

These items win over PLAN.md where they differ.

1. **One ending instead of a drain mode** (GATE1 "Simpler path"; replaces A2, A3 and test T4). Both transforms keep `terminate` as their only ending after a server error.
   - The replay ignores the rejection of its pipe that this ending causes; a real transform error still reaches its reader.
   - An owned first round (Android) pipes with `preventCancel: true`. After a server error the loop waits for the rest of the source, at most 2 s, counted only while the page is visible, then cancels it, and only then raises the failure. Stop ends the wait. The model is `awaitSourceEnd` for Claude (`claudeRounds.ts`, not to be edited). The received text is delivered before the wait.
   - Unowned rounds end their source at once.
   - The server error is raised, never an abort or transport error that the ending caused (A4).
2. **Responses loop:** a cancel between two calls of one round stops the second call and the follow-up. T8 is a reproducer in both halves, and its cancel row cancels during the first of two calls.
3. **T23 is dropped.** S7 is proven by T1, T5 and the existing row "a stream that breaks before any text is retried; one that breaks after text is not".
4. **Usage of an Android run that broke off:** nothing is added to the conversation. A failed run writes no turn, so a crash before the consume would count the tokens twice.
5. **Comments** that become false are corrected, also the header of `applyRecoveredStreamReply` in `process/index.svelte.ts` (comment only) and of `RecoveredStreamInput`.
6. **Claude replay:** `failed` comes from the answer of `feed`, not from `reader.error()`.
7. **Ledger function:** it does not look at the schedules switch (one row with the switch off). A stored entry with the same `slotAt` but another state or time: the report is delivered best effort, as for a newer slot, and the occurrence is not held.
8. **Two more mutants:** M24 `consume` instead of `discard` for a parked record without text (T15); M25 the old "Stopped" note for a partial record with an error (T16).
9. M7 to M10 apply to the wait of item 1.
