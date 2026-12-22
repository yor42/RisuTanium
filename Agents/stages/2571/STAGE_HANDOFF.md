# Stage handoff: #2571 store2 conversation fast-forward merge (MC-14635, D0 follow-up 18)

Branch `claude/store2merge` off `origin/main` `16462eb4e` (rebased on the later main before the PR). Tier 2, critical (acknowledged encoding, dirty dependencies, persisted loss scenarios).

## Outcome
The store2 fast-forward takes a peer's change to saved Utility conversations (added, removed, turns or record changed) where this page did not change that conversation, instead of parking `conversations`. No storage format change, no migration, no new strings. Rulings: `Agents/mc/store2merge.md` (MC-14665..14674 plus the MC-14672 addendum; lane A numbers the addendum at fold).
- Read side: `fastForward/read.ts`, body helpers in `codec/conversations.ts`, `assembleConversationEntry` in `codec/assemble.ts`.
- Core: `fastForward/conversationMerge.ts` (per-id three-way decision, T-walk order fixpoint, held-item canonical rule, page-grouping drift park), `advancePrevious.ts` (registers ucp/uc/uct identities like `previousOfTree`), `prepare.ts` (host seam).
- Host and view: `conversationHost.ts`, `index.ts` host load, `utilityConversation.svelte.ts` (shared open-view derivation incl. `readOnly`, checklist, last prompt; busy query; tombstone on a taken deletion; delete-all/delete-oldest consent), `conversationStore.ts` (`tombstoneConversation`, `only` for delete-all).

## Gates
- Gate 1: r1..r5 [REJECT] (tombstone/resurrection; untested busy-on-removal; order livelock; stale checklist/last prompt; stale `readOnly`), advisor escalation after r3 (`adv2.md`), r6 [EDITORIAL]. Reports `g1-r1..r6.md`, `adv-r1.md`, `adv2.md`.
- Gate 2: r1 [REJECT] F1 (`conversationBusyHere` missed the preparing/runId half of MC-14671), fixed with tests H4b/H4c red-before-green; r2 [APPROVE] (`g2-r1.md`, `g2-r2.md`). Slice reports `s1-report.md`, `s2-report.md`, `s3-report.md`, `fix1-report.md`.

## Known limitations (also in the PR body)
- A conversation both pages changed, delete-versus-edit, an unreadable/duplicate-id conversation, and an id this page lists twice still park (MC-14666, MC-14667, MC-14670).
- Two pages importing the same scheduled reply on one revision: the second committer still parks (MC-14673).
- G rows are post-fix guards; on the base they fail at the `advancePrevious` throw, not as "pass before and after".
- Busy check on the add row is untested (a peer-added id has no saved copy here).

## Open
- DV-2571-1 live check (two PC pages on a scratch Node server, plan "Live check") was not run in this session.
- Follow-up issues for lane A at fold: conflict row for both-changed (MC-14666), delete-vs-edit rule (MC-14667), unreadable/duplicate handling (MC-14670), turn-id convergence for racing importers (MC-14673), wait-instead-of-park while busy (MC-14671).
- S4b #2455 may proceed once this PR is merged and DV-2571-1 is accepted or waived.
