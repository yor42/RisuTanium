# #2424 claimed-run revoke: stage handoff

Ticket #2424 (`Closes #2424`, `Refs #2393, #2150`), branch `claude/claimedrevoke`, base origin/main `4a931b5f6`. Rulings MC-14160..14161 are in `Agents/mc/claimedrevoke.md`.

## Completed
- `scheduleReconcile.ts`: a content revocation (cause `refusal` or `invalid-entry`) of an id the host may hold first reads the merged ledger of exactly those ids (`claimedAmong`, a snapshot with items). An id whose newest entry is `claimed` is held in `heldNulls` (no null, round owed). A later round adds `heldNulls` to its revocation candidates and nulls the id once its read shows it not claimed; a failed read holds every candidate. A held id is released by its revocation, by an accepted patch that carries it, or when its token has vanished (a command or the sweep revoked it). The rejected entry is never re-sent (`invalidTokens` as before), so `prepare-refused` stays one event per token. The sweep and the commands are unchanged: a person's stop, delete, pause, or deleting or moving the conversation still settles `failed: stopped` with no toast (MC-14045, MC-14160).
- Tests (red on the base for the intended assertion, green after): unit rows in `scheduleReconcile.test.ts`, the real reconcile + claim port + fake host in `scheduleClaimedRevoke.test.ts` (the run is not aborted; explicit stop, delete and pause still abort as cancelled), and the real-preparer input pin in `schedulePrepareRefusals.test.ts`.

## Gates
Tier 2, critical contract. Gate 1: r1 [REJECT] (held invalid-entry null never released), r2 [REJECT] (re-reported refusal), r3 [EDITORIAL] with a `heldNulls` mechanism. Gate 2 (opus-reviewer): r1 [REJECT] (no test for the invalid-entry failed hold read), remediated; r2 see PR. Mutant evidence: `g2-r1.md` and the coder report (scratch, TEMP).

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules`: 71 files, 1580 passed. `pnpm check` with an 8 GB heap: 0 errors. CI is the full run.

## Leftovers
1. LO-1: the issue's integration clause with `installRunNotices` and a post spy (a failing request posts once) and the post-spy half of the stop guard need #2427 (`installRunNotices` is absent on main). Follow-up issue #2433.
2. Device row owed: the #2393 "outcome in front" (DV-1 shape) on a Note 9 after this merges (lane A runs it).
3. Accepted limits: a claim that never settles holds its null (including an abandoned claim whose outbox verdict stays unknown) and the host can fire one later slot meanwhile; a malformed id makes the hold read fail and holds every candidate; a vanished-token release may null and re-add once.
