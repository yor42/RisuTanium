STATUS: SIZING ACCEPTED-CANDIDATE (designer record, derived from the investigator packet (not committed); not a gate verdict; finalized with MC-13260 to MC-13269; revised after Gate 1 rounds 1 and 2)

# SIZING: #2257 Hybrid v2 B1a/B1b, cross-chat Hybrid memory core

Base: origin/main 0684680ae, worktree C:\Projects\RisuAI\.claude\worktrees\b1design. The base moved from bc637622b. COMMAND `git diff --stat bc637622b 0684680ae -- src` shows #2255 (folder grants, `assistantDeleteSteps.ts`, `bootstrap.ts`, `assistantLifecycle.ts`), the Home run card and 2 locale lines. None of the other files cited here changed.

References:
- Source: the investigator packet (not committed; "the packet" below), re-opened at the lines cited.
- Plan: `Agents/stages/2257/PLAN.md`.
- Maintainer answers: `Agents/mc/b1design.md` (MC-13260 to MC-13269).
- Gate 1 record: round 1 opus-reviewer [REJECT] (S1-S5); round 2 opus-reviewer [EDITORIAL] (S1-S5 resolved, no regressions); editorials applied in PLAN revision 2.
- Abbreviations: UC = `src/ts/process/utility/utilityConversation.svelte.ts`, CS = `.../conversations/conversationStore.ts`, CM = `.../conversations/conversationModel.ts`.
- Labels: REOPENED (the designer read the primary source) and INHERITED (packet or stage document, not re-read).

## 1. Mechanism

B1 adds an assistant-scoped Hybrid memory in two parts.

B1a is a fork-only persisted container, `db.utilityMemory`, in the store2 config root. It holds:
- assistant-private notes
- suppressed sources
- the profile-wide MC-13231 legacy-chat choice (MC-13260)
- an optional recall count

Around it B1a adds lenient reading, the writers, the assistant delete step (band 200, registered from `bootstrap.ts loadData`) and the backup contract.

B1b is a pull-based recall adapter. It runs once per Hybrid send, only for a chat that has no workspace and is bound to an assistant whose `memory` flag is on. It ranks that assistant's notes and the eligible turns of its other bound conversations with the shipped ChroMemory lexical parts (`lexical.ts`, `units.ts`, `chatIndex.ts`, `rawHash`), using an index built per send. It then places one delimited system block in the Hybrid prompt.

Nothing derived is persisted or cached across sends. Every send re-classifies its sources (M1 rule B1-1), and a synchronous revalidation runs in the request's own step. That is the invalidation for delete, Continue re-id, whole-list replace and any later edit UI.

## 2. Subsystems touched

| Subsystem | B1a | B1b |
|---|---|---|
| Assistant data (`assistants/`) | new model/store/enable/lifecycle, `setAssistantMemory` writer | read only |
| App init (`bootstrap.ts loadData`) | one registration call beside `registerFolderGrantsDeleteStep()` (REOPENED `bootstrap.ts:107-114`) | none |
| Database declaration, dirty tracking | field decl; generic effect 6a (REOPENED `dbChangeEffects.svelte.ts:323-342`) | none |
| store2 config root | none (REOPENED `codec/bodies.ts:13-16`) | none |
| Backups: settings-only `.rtb`, `.bin` export/import (whole and streamed), leave-out sheet | yes | none |
| Locales (en + 7, MC-058) | 4 keys | none |
| Conversation model/eligibility | none | era-key reader in CM; `memory/` sources wrapper over `memoryEligibility.ts` (unchanged) |
| Request path (UC `runSend`, `utilityPrompt.ts`) | none | yes (shared hot files) |
| RP engine (`process/memory/**`, `process/index.svelte.ts`) | none | none; pure modules imported read-only |

## 3. Refuted or corrected premises (from the packet, spot-checked)

1. Hybrid has no per-message edit or delete. The mutations are:
   - append/settle
   - `continueCapped` (REOPENED CS:432-459)
   - whole-conversation deletes (CS:461-495)
   - whole-list replacement on import (REOPENED `importTree.ts:301-306`)
2. The assistant `memory` flag has no writer and no consumer (REOPENED `assistantModel.ts:11,28,74`, `assistantStore.ts:133-135`).
3. `memoryEligibility.ts` has no production caller (INHERITED, packet Q1). Its API was re-read (REOPENED).
4. No file-context mark writer exists, so under MC-13231 every existing chat is legacy (INHERITED, packet premise 4).
5. MC-12898(k) is not built; gating is run-start only (REOPENED UC:1112-1190).
6. NEW: there is no assistant management UI on main, so B1a/B1b ship dormant and the UI comes in B1c (MC-13264) (REOPENED grep).
7. NEW: workspace-free runs are offered only the pure and checklist tools (REOPENED `advertisedFor.ts:34-45`), and the M1 classifier excludes workspace chats as sources (`memoryEligibility.ts:28-31`).
   - CORRECTED in Gate 1 round 1: a Hybrid chat can hold both an assistant and a workspace (UC:1118, 1147). The asking side therefore needs its own `workspaceId === null` term until M1-W (MC-12897 item 2).
8. CORRECTED in Gate 1 round 1: the delete-step registry is the leaf `assistantDeleteSteps.ts` (#2255), and steps register from `bootstrap.ts loadData` (REOPENED `assistantDeleteSteps.ts:1-47`, `folderGrants.ts:380-407`). The earlier `globalApi.svelte.ts` site closed an import cycle through `assistantLifecycle.ts:5` and UC.

## 4. Blast radius (counts from the packet unless marked)

- The `utilityAssistants` precedent footprint is 32 non-test occurrences in 10 files (INHERITED). B1a mirrors it in 10-12 non-test files.
- Precedent tests (REOPENED by glob):
  - `storage/tests/store2/assistantsKind.test.ts`
  - `storage/tests/assistantsDirty.svelte.test.ts`
  - `drive/tests/rtb/settingsExcludesAssistants.test.ts`
  - `drive/tests/binImportAssistants.svelte.test.ts`
  - `drive/tests/binExportAssistants.svelte.test.ts`
  - `drive/tests/binLeaveOut.test.ts`
  - `setting/dataLeaveOutSheet.test.ts`
  - `process/utility/tests/assistantDelete.svelte.test.ts`
  - `assistants/tests/assistantStore.svelte.test.ts`
  - `src/ts/bootstrap.folderGrants.test.ts`
- `registerAssistantDeleteStep` has one non-test caller, the grants step (REOPENED `folderGrants.ts:384`), registered from `bootstrap.ts:111`.
- B1b hot files: UC and `utilityPrompt.ts`.

## 5. Stage split and dependencies

| Stage | Scope | Depends on | Non-test LOC | Test LOC | Tier | Gate 2 |
|---|---|---|---|---|---|---|
| B1a | `utilityMemory` container v1 (inert state for newer or malformed containers), lenient reader, writers, caps, legacy-choice storage, `setAssistantMemory` + enable flow (re-check after the ask), delete step 200 registered from `loadData`, settings-only `.rtb` exclusion, `.bin` strip + named leave-out + confirm, `.bin` import keeps the page value on both paths, 4 locale keys x 8 | A1 and #2255 (merged), MC-12553, MC-13260, MC-13262, MC-13263, MC-13265, MC-13266 | 530-760 | 500-700 | 2 (format, backup, delete lifecycle) | `opus-reviewer` |
| B1b | sources wrapper (bound-only, consent, era, suppression, not-self), per-send recall with audience-scoped API, block render/escape, `utilityPrompt.ts` param, UC wiring (run-start scope with workspace term, recall after compaction in try/catch, drop on overflow, final sync revalidation, `memoryVaries`), RP-isolation, boundary and tool guards | B1a merged; MC-13261; serialized with every UC-editing ticket | 300-490 | 650-900 | 2 (request path, eligibility, persisted `lastPrompt` interplay) | `opus-reviewer` |

LOC (E13): B1a sums to 541-761 non-test before locales (PLAN Expected files). B1b sums to 296-485 after adopting the per-send index.

The ticket is not split further. B1b2 is rejected: with no note UI, notes-only recall delivers nothing. M1-W is not needed: workspace chats are excluded on both sides until it lands. D2-1 is not a prerequisite, because the legacy gate fails closed. MC-12898(k) is not a prerequisite, because the block is a prompt input, not a grant.

Ordering: B1a -> B1b -> (B1c UI, B2a, B2b, Shared Board). Senior-advisor is not required (Gate 1 round 1 concurs).

## 6. Risks carried into the plan

- R1: silent unsaved memory if state leaves `DBState.db`.
- R2: an unbound or unreadable binding treated as any assistant or as the default.
- R3: an absent consent read as include.
- R4: Continue's re-id orphaning keys built on turn ids.
- R5: `.bin` silently dropping or carrying notes, or settings-only `.rtb` leaking them.
- R6: Utility requests changing.
- R7: `lastPrompt` persisted with a varying block, or memory triggering compaction.
- R8: the delete step registered late. It is registered from `loadData` at init.
- R9: RP data reaching Hybrid, or Hybrid state reaching RP stores.
- R10: per-send recall cost on Note 9 is unmeasured (soft target, MC-7895).
- R11: config-root growth. Bounded by a byte cap; past it, writes are refused with no eviction.
- R12: an inert container (newer `v` or malformed v1 member) must stay untouched.
- R13: personal context entering a workspace request. The workspace term blocks it until M1-W.
- R14: a deletion inside the recall-to-request window. Closed by the synchronous revalidate, and tested.

## 7. Decided product questions

All design questions are decided; see `Agents/stages/2257/PLAN.md` section 8:
- MC-13260: the legacy choice is profile-wide.
- MC-13261: legacy means any chat lacking the marker-era key (`markerEra: 1`), fail closed.
- MC-13262: dismissing cancels enabling and stores nothing.
- MC-13263: settings-only `.rtb` excludes notes; the `.bin` warning names notes only; the choice and recall count are dropped silently.
- MC-13264: B1a/B1b ship dormant; the UI comes in B1c.
- MC-13265: refuse past a cap with a reason code and no eviction; an inert container is kept untouched; the cap numbers are design defaults.
- MC-13266: duplicate copies the flag only, never notes.
- MC-13267: deleting an assistant also removes its unreadable memory notes; the confirm says "its memory notes" without a count when any are unreadable.
- MC-13268: a recall failure sends the Hybrid message without memory, logged, with no user-facing error.
- MC-13269: `.bin` export drops suppressions silently.

Still open outside B1a/B1b: QA-6b (B1c) and QA-6c (B2 timing). No product question remains open for B1a/B1b.

## Revision log (Gate 1 round 1)

| Finding | Change here |
|---|---|
| S1 | premise 7 corrected; R13; B1b scope names the workspace term |
| S2 | base 0684680ae; premise 8; app-init row in section 2; blast-radius registration line rebased; R8 |
| S3 | R14 |
| S4, S5, E1-E12, E14-E17 | plan-level only (see PLAN Revision log) |
| E13 | LOC reconciled: B1a 530-760, B1b 300-490 |
| Simpler path | per-send index in the mechanism and the B1b scope |
| Gate 1 round 2 (R2-E1 to R2-E7, MC-13267 to MC-13269) | section 7 rulings added; Gate 1 record line; plan-level changes in PLAN Revision log (Gate 1 round 2) |
