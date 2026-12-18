[EDITORIAL]

# Gate 1 round 2 (opus-reviewer, fresh): #2257 Hybrid v2 B1a/B1b plan, revision 1

Reviewed: `Agents/stages/2257/PLAN.md` (revision 1, 490 lines, ends with "Revision log (Gate 1 round 1)") and `SIZING.md`, both untracked in worktree `C:\Projects\RisuAI\.claude\worktrees\b1design`. HEAD = origin/main = 0684680ae (COMMAND `git rev-parse HEAD origin/main`), status `?? Agents/mc/b1design.md`, `?? Agents/stages/2257/`. Seed: round 1 verdict `GATE1-r1.md` ([REJECT], S1-S5, E1-E17). Authority re-read: `Agents/mc/b1design.md` (MC-13260..13266), `Agents/mc/charterrec2.md` MC-13231/13232/13234 (grep), `Maintainer-Context.md` MC-12553, MC-12555. No tests, mutants or `pnpm check` run (plan review; nothing implemented). Every finding is REASONING from source reading unless marked COMMAND.

Brief-to-token mapping: the brief's scale ([ACCEPT] / [ACCEPT WITH CHANGES] / [REJECT]) maps to this role's token as follows: no SUBSTANTIVE finding remains, so line 1 is [EDITORIAL], meaning ACCEPT WITH CHANGES where every change is editorial (wording/fixture precision). No change below is required before implementation starts; the designer may fold them in or the B1a/B1b coder briefs may carry them.

## Summary

- S1 to S5 are all RESOLVED, each checked against source at 0684680ae (table below).
- The revision broke no critical contract (save format, dirty tracking, delete lifecycle, `.rtb`/`.bin`, bound-only scope, consent fail-closed, RP isolation, byte-identical requests).
- Seven EDITORIAL items (R2-E1 to R2-E7): fixture and wording precision for T-B4, T-B7 and T-A5; one post-ask branch of the enable flow; the delete-confirm line vs E10's removal of unreadable notes; caps on shrinking writes; a transitive import scan. None blocks.
- The E16 rebuttal is ACCEPTED.

## Findings

### Resolution of round 1 SUBSTANTIVE findings

| Round 1 | Status | Evidence at 0684680ae |
|---|---|---|
| S1 asking-side workspace gate | RESOLVED | `memoryScopeFor({mode, assistantId, workspaceId, conversationId})` adds `workspaceId === null` (PLAN section 2 B1b item 5, sections 4 and 6, I3a, AS-3, T-B4, MB25, F3). Source: `prepareSend` reads `workspaceId = getUtilityWorkspace()` at UC:1147 after `assistantId` at UC:1118; the workspace cannot change during the send because `isUtilityWorkspaceLocked()` holds while `turns.length > 0`, `runId !== null` or `preparing` (UC:372-375) and `setUtilityWorkspace` refuses then (UC:381-391). So a run-start snapshot with the term is sound. Workspace-free runs advertise only pure and checklist tools (`advertisedFor.ts:36-38`; pure tools are `current_time`, `calculate`, `roll_dice`, `convert_units`, `pureclient.ts:14-40`), so a memory-carrying run has no file, folder, script or server channel. Source side already excludes workspace chats (`conversations/memoryEligibility.ts:29-31`). Fixture precision: R2-E1. |
| S2 registration site, cycle | RESOLVED | Registry is the leaf `assistantDeleteSteps.ts` (only a type import of `assistantModel`, line 1); it throws on a repeated key or order (`:22-28`), so the planned idempotent early return (as `folderGrants.ts:380-383`) is required and planned. `assistantModel.ts` imports only `stores.svelte` (`:21`) and holds `assistantAcceptsWork` (`:115-117`). ChroMemory `records.ts` has only a type import (`:1`). So `bootstrap.ts` -> `memoryLifecycle` -> {`assistantDeleteSteps`, `assistantModel`, `memoryStore`/`memoryModel`, `src/lang`} closes no cycle and pulls in no Utility graph; `bootstrap.ts:45` already imports `src/lang`. Site: `bootstrap.ts:107-114` (inside `if (!loaded)`, own try/catch, before any await, both page kinds). `assistantLifecycle.ts:5` imports UC, and the plan forbids importing it (B1a item 4, T-B11). Band 200 per MC-12553 and `assistantLifecycle.ts:21-22`. Delete order is `invalidate` for all in one stretch, then each `remove` awaited, record removed only after all succeed (`assistantLifecycle.ts:118-162`), matching MC-12555. Test precision: R2-E3. |
| S3 revalidate window, MB15 | RESOLVED | T-B7 window cases (i) delete source conversation, (ii) disable the recalled note, (iii) `setAssistantMemory(id,false)`, each fired from the token estimate after recall; MB15 split into MB15a (T-B7 (i),(ii)) and MB15b (T-B2); MB28 killed by (iii). Reachability: `estimatePrompt` (UC:834-846) awaits `import('../../tokenizer')` and `tokenizeNum` per message; the harness already mocks `../../../tokenizer` (`hybridSend.svelte.test.ts:36`). A mutation fired from that mock when it sees canary text happens after `memorySourceTurns` classified (recall classifies first, then packs with token counts), so with the UC `revalidate` call removed the canary reaches `formated` and the case fails: MB15a is killed (reasoning; to be shown by execution at Gate 2). Hook-point wording: R2-E2. |
| S4 T-A9 reclassification | RESOLVED | T-A9 is now the four-part precedent: (a) allowlist GUARD, (b) `EXCLUDED_FIELDS` REPRO, (c) built-records GUARD, (d) real `allowedDbKeys` GUARD, matching `settingsExcludesAssistants.test.ts:31-55, 58-117`. `EXCLUDED_FIELDS` is `CREDENTIAL_FIELDS` plus `EXCLUDED_BY_NAME` (`settingsFields.ts:234-237`); the latter is `satisfies readonly (keyof StoredDatabase)[]` (`:227`), so the B1a item 5 type declaration is a prerequisite and is planned. (b) fails at base at runtime (the key is absent), killing MA9. "Full `.rtb` carries it" moved to T-A8. |
| S5 v1 member shapes | RESOLVED | Section 3 Container row: readable only when a plain object, `v === 1`, and each of `notes`/`suppressed` absent or an array; otherwise `inert` (kept untouched, recall/choice give nothing, writers and enabling refuse `container`, `memoryLeftOut` counts 1 unreadable). Unreadable `recallCount` reads 8 and no B1 writer writes it. Mirrors `assistantStore.ts:22-29` (non-array container never overwritten) and `assistantModel.ts:129-131` (counted as one unreadable). Tests: T-A1, T-A2 (byte-identical after refusal), T-A8, T-A10 (named, unreadable 1); mutants MA22, MA23, MA24. Satisfies MC-350 (kept, never overwritten) and MC-774/MC-13263 (named before export). |

### Round 1 EDITORIAL items

E1-E15 and E17 are addressed as the revision log states (checked against PLAN sections cited there). E10 and E11 are routed to the Orchestrator as Open items 2 and 3, which is the right channel; see R2-E4 for one consequence of E10. E13 sums re-added: B1a 541-761 non-test (plan says 541-762, trivial), B1b 296-485.

### New EDITORIAL findings (round 2)

**R2-E1 EDITORIAL (fix-in-this-PR when T-B4 is written): the workspace canary needs a positive control.** T-B4 (PLAN Required tests) names "bound asking chat with a workspace, memory on: no block, byte-identical to memory off", fixture "CS-written chats; workspace via `setUtilityWorkspace`". With no `include` choice and no note, recall is empty anyway, so the case passes with MB25 applied and the mutant survives. Smallest change: the fixture holds a readable note and an `include` choice whose text shares the query vocabulary, and the same send without the workspace (T-B3 shape) carries the block. Same rule for every GUARD canary in T-B4/T-B5. Gate 2's mutant run would catch it; stating it saves a round.

**R2-E2 EDITORIAL: T-B7 hook point.** "a `countTokens`/`estimatePrompt` mock": `estimatePrompt` is module-private in UC (UC:834) and cannot be mocked; the only hook is the `tokenizer` module mock (`tokenizeNum`), which `estimatePrompt` loads dynamically (UC:837). Name it, and require that UC's `countTokens` passed to `recallMemory` and the block's size both go through `estimatePrompt`/`tokenizeNum` (an await exists in the window), firing the mutation on the first call whose text holds the canary. The window then needs a known context window (`getModelContextLimit` mocked, as the hybridSend harness does at `:32`) if the block estimate lives inside the `contextWindow !== undefined` branch (UC:1715).

**R2-E3 EDITORIAL: T-A5 reads the registry after boot, not `world.steps`.** In `bootstrap.folderGrants.test.ts:182-188` `world.steps` is a snapshot taken inside the grants wrapper at grants registration, so with memory registered after grants B1 (f) (`:396-400`) still reads `['grants:100']` (the plan's "existing B1 (f) stays green" and MA29 kill are correct for this reason). T-A5's `['grants:100','memory:200']` must come from `assistantDeleteStepsInOrder()` imported after `bootOnce()` in the same module epoch (`vi.resetModules()` runs in `beforeEach`, `:330`), else an implementer may edit B1 (f) and "fix" it by registering memory first. Also label the sub-cases: the registry assertion is the REPRO; the "throwing memory registration" case mocks a module absent at base, so it is NEW-UNIT. MA29 is semantically harmless (the registry sorts by order, `assistantDeleteSteps.ts:30`); keeping it is fine.

**R2-E4 EDITORIAL: delete confirm line vs E10 removal.** `describe` names "the readable note count, or null when there are none" (B1a item 4), but `remove` also drops unreadable notes and suppressions carrying the id. A user then confirms "N notes" while more are deleted, or sees no memory line at all when only unreadable notes exist. Smallest change: `describe` counts readable plus unreadable-carrying-id notes (or says "its memory notes" without a count when any are unreadable); `assistantDeleteMemoryLine` takes both counts. This also belongs with Open item 2 (E10 is an error-behaviour choice the Orchestrator may put to the maintainer, MC-350 vs MC-12555).

**R2-E5 EDITORIAL: post-ask branch of `enableAssistantMemory`.** B1a item 3 after the ask: "If a readable choice now exists ... sets the flag ... Otherwise it stores the answer". An unreadable choice or an inert container that arrived during the ask (an import or restore replacing `DBState.db` while the dialog is open) falls into "otherwise". State that the post-ask re-check refuses `unreadable` / `container` exactly as the pre-ask check does, and that `setLegacyChoice` itself refuses over an unreadable choice (I2, "never overwritten"). Add the case to T-A3 (choice replaced by `{v: 2}` during the deferred ask: refused, container byte-identical).

**R2-E6 EDITORIAL: caps never apply to shrinking writes.** Section 3: "Passing a cap gives `limit` and changes nothing"; T-A2 "each cap refuses `limit`". A container already over 256 KiB (unknown keys or unreadable entries from a later build, or a full `.rtb` restore) would, under a uniform cap check, refuse `deleteNote`, `setNoteDisabled`, `clearAssistantNotes` and `removeAssistantMemory`; the last makes every assistant delete fail (MC-12555), a permanent block. State that caps are checked only by writes that add or grow (`createNote`, a growing `editNote`, `suppressSource`) and never by deletes, disables, clears or `removeAssistantMemory`; add a T-A2/T-A4 case with an over-cap raw-seeded container.

**R2-E7 EDITORIAL: T-B11 scan should be transitive for `memoryLifecycle.ts`.** "`memoryLifecycle.ts` imports neither `assistantLifecycle` nor UC" checked on direct imports only would miss `memoryStore.ts` later importing `assistantLifecycle` (which imports UC, `assistantLifecycle.ts:5`). Scan the runtime import closure of `memoryLifecycle.ts` (type-only imports excluded, as E4).

Minor citation: `memoryEligibility.ts` lives at `src/ts/process/utility/conversations/memoryEligibility.ts`; the plan cites the file name only, which is unambiguous.

## Contract regression check (revision vs critical contracts)

| Contract | Result | Basis |
|---|---|---|
| Save format | holds | one top-level config-root field, open-JSON v1, inert state widened (S5); cited storage/drive files unchanged since bc637622b except two drive tests (COMMAND `git diff --stat bc637622b 0684680ae -- <cited files>`: only `restoreClearsFolderConsent.test.ts`, `restoreScriptClearOrder.test.ts`) |
| Dirty tracking | holds | top-level `DBState.db` key; per-send index removes the only RAM-side state (simpler path adopted); no saved-bytes state outside `DBState.db` (I1) |
| Delete lifecycle | holds | leaf registry, boot registration, `invalidate` no-op (idempotent), writers barrier on `assistantAcceptsWork` except `removeAssistantMemory` (delete-only, E1); see R2-E4, R2-E6 |
| Backups `.rtb`/`.bin` | holds | settings-only allowlist + `EXCLUDED_BY_NAME`; full `.rtb` via config root; `.bin` strip with named confirm; both import paths keep the page value |
| Bound-only scope | holds | `assistantId !== null` (null for unbound/unreadable, UC:1118) plus `kind === 'bound'` on sources; no `defaultAssistant` (T-B11) |
| Consent fail-closed | holds | absent/unreadable choice and inert container mean no legacy sources; concurrent-answer rule (E7); see R2-E5 |
| RP isolation | holds | allowed ChroMemory runtime imports are leaves (`chatIndex.ts:1-4`, `lexical.ts` none, `records.ts:1` type-only) |
| Byte-identical requests | holds | empty/off/no-hit/throw/workspace sends add no message and no key (I6, T-B6, T-B13, T-B4); `memoryVaries` clears `lastPrompt` through the existing `hookVaries`-style branch (UC:1646-1653) |

## Rebuttals from the previous round

- E16 (block placement; advisory): ACCEPTED. Mid-chat system messages are reshaped per provider: first-system merge and `system:` role replacement for non-placeable groups (`request.ts:555-575`), Claude group placement (`claudeMidSystem.ts:72-95`). Moving the block would change provider-specific request shapes; Risks and F11 record the cache cost.

## Simpler path (advisory, MC-777)

None found. The round 1 suggestion (per-send index, no module Map) was adopted and removed the stale-RAM risk and the `invalidate` body. Remaining complexity (lenient reader, inert state, backup carriage, fail-closed consent, the final synchronous revalidate) is required by MC-350, MC-774/MC-13263, MC-13231..13262 and the deletion invariant.

## Evidence

Commands (read-only, all in the worktree): `git rev-parse HEAD origin/main` (both 0684680ae); `git status --short` (two untracked paths); `git diff --stat bc637622b 0684680ae -- src` (30 files) and the path-scoped variant over the plan's cited files (2 drive test files only). Files read at 0684680ae: `assistantDeleteSteps.ts` (whole), `assistantLifecycle.ts` (whole), `assistantStore.ts` (whole), `assistantModel.ts:1-40,105-140`, `bootstrap.ts:1-30,45,95-130`, `folderGrants.ts:1-20,370-412`, UC:370-430, 826-846, 1-62 (imports), 1108-1200, 1580-1600, 1630-1660, 1700-1830; `advertisedFor.ts` (whole), `pureclient.ts` tool names; `conversations/memoryEligibility.ts` (whole); `chroMemory/records.ts:1,40-70`, import lines of `chatIndex.ts`, `lexical.ts`, `units.ts`, `dense.ts`; `settingsFields.ts:180-250`; `settingsExcludesAssistants.test.ts` (whole); `bootstrap.folderGrants.test.ts:1-24,175-206,280-401`; `hybridSend.svelte.test.ts` mock lines; `backuplocal.ts` grep (`:410,913,1287,1367,1396`); `request.ts:555-575`; `claudeMidSystem.ts:70-95`; SIZING.md grep. Execution: none (no test, mutant or type check); all kill claims above are reasoning, to be shown by execution at Gate 2.

## Open items

- Open items 2 (E8, E10) and 3 (E11) remain the Orchestrator's to decide or ask; R2-E4 adds the confirm-line consequence of E10.
- Open item 1 (issue #2257 body not read by the designer) stands; not checked here.

## Artifacts

- This file only: `%TEMP%\b1design\GATE1-r2.md`. No repository writes, no git index or state-changing commands, no tests run.
