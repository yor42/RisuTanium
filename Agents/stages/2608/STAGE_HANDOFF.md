# Stage handoff: #2608 Node always-on S3b-1b (assistant file grants on Node)

Date: 2026-12-23. Branch `claude/nodes3b1b`, base origin/main 70f0ba2b5. Refs #2454, #2457. Next stage: S3b-2 (#2609), which waits for this PR to merge.

## What shipped

- **Conditional grant writes (C6).** `applyDelta` in `src/ts/process/mcp/toolGrants.ts` writes `{ifVersion}` from its own read where the store has `capabilities.conditionalWrites` (Node). On a conflict it re-reads and re-applies, up to 5 times, then answers `false`. Other stores (Tauri, Android) still write unconditionally. `clearToolGrantsForRestore` stays unconditional.
- **Epoch rows (P7).** The `assistant:*` `internal:folder` `folder-write` row carries `epoch`: the 32-hex epoch the server minted at that assistant's workspace switch turn-on. `lookupFolderTierGrant` answers `active` only when the stored epoch equals the epoch the call verified; a missing or malformed epoch on either side is not active. Desktop rows are unchanged. An older build reads the new row as `stale` and keeps it, so no migration (MC-350).
- **Epoch read.** The page reads the epoch from `POST /api/workspace/fs/bound` (`epochs`): `readNodeWorkspaceEpoch` in `src/ts/process/utility/nodeWorkspace/nodeWorkspace.ts`. It makes one fresh call per tool call, and failed, off or malformed answers read `null`. The gate loads this module dynamically, so its imports stay free of `window`.
- **Row lookup and the "always" offer (`toolAuthorize.ts`).** These checks replace W2a's `nodeTierOpen`, which is removed.
  - Row lookup (K7): runs only with a verified epoch.
  - "Always" offer (K8): made only with a verified epoch.
  - The "always" row is stamped with the call's epoch and the epoch is read again after the save. A different or `null` epoch makes the answer a single approval.
  - The delete slot for `assistant:*` opens as on desktop, under the delete switch's own epoch.
  - Eligibility is unchanged.
- **Switch-off removal.** Turning the Node workspace switch off also removes `assistant:<id>` tier grants, best effort.
- **UI (MC-14697).**
  - "Make file changes without asking" switch in `ManagerAssistantNodeWorkspace.svelte` (one theme part added to `areaParts.ts`). Turning it on reads the epoch fresh, writes the row and reads the epoch again. It writes nothing when the epoch reads `null`, and turning it off is the revoke path.
  - The card label reads "Always for this assistant" (`ToolApprovalPrompt.svelte`).
  - In the grants list (`WorkspaceToolGrants.svelte`), a row whose epoch no longer matches says "No longer applies" and offers Revoke.
  - `fileOperationsAvailable()` is now async and wired to `nodeWorkspaceAvailable()` (`scheduleToolHost.ts`, `ScheduleRunCard.svelte`).
- **Copy.** 8 new `en.ts` keys, added to all 7 locales.

## Process and evidence

- **Plan:** `PLAN.md`, written by the designer. Gate 1 [EDITORIAL] by opus-reviewer (`g1-r1.md`).
- **Gate 2:** [EDITORIAL] by opus-reviewer (`g2-r1.md`). F1 (test-row tags) and F2 (import indentation) are fixed in this PR.
- **Mutants:** 56 of 63 killed in a scratch copy (`MUTANTS.md`). Of the 7 survivors:
  - M05, N1 and N6 later got tests that kill them.
  - M28, M29 and M36b are equivalent.
  - M35b's branch is needed and stays.
- **Base reproducers:** 30 test rows fail on the base files in scratch.
- **`pnpm check`:** 0 errors.
- **Full related suites:** green apart from load timeouts that passed on rerun. One exception: the `valueRules` VU2 timing bar missed once under load (area "chat", which this diff does not touch) and then passed 3 times alone.
- **Test fix:** the T3b-19 grants-list test failed whenever its whole folder ran. Its `open()` was accepting the empty notice shown before the list loads; it now waits for the row. The folder passed 3 runs in a row.

## Decisions

No new MC entry. No product question arose; the copy follows MC-14697.

## Unresolved and leftovers

- `Agents/mc/nodes3b4a-design.md` has a stale line, inherited from the stage plan's Open items. Owner: lane A.
- W2b's known limitations are unchanged (`Agents/stages/2618/STAGE_HANDOFF.md`).

## Instructions for S3b-2 (#2609)

- The S3b-2 runner reaches the same row-lookup check (K7) through `decideToolCall`. Pass the epoch from `readNodeWorkspaceEpoch`; never read it from a page cache.
- Unattended runs never delete (MC-14693) and never ask.
- Recheck the plan's S3b-2 interface requests against this merged code before Gate 1.
