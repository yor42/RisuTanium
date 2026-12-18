[REJECT]

# Gate 1 (opus-reviewer, fresh, independent): #2257 Hybrid v2 B1a/B1b plan

Reviewed: `Agents/stages/2257/PLAN.md` and `SIZING.md` (uncommitted, worktree `C:\Projects\RisuAI\.claude\worktrees\b1design`, HEAD bc637622b, status `?? Agents/mc/b1design.md`, `?? Agents/stages/2257/`). Authority read: `Agents/mc/b1design.md` (MC-13260..13266), `Agents/mc/charterrec2.md` (MC-13230..13235), `Agents/Maintainer-Context.md` MC-12550..12556, MC-12895..12899; `M1-RESIZE.md` B1 rules (grep). Source read at bc637622b, plus `git diff bc637622b origin/main` (origin/main = a75bfbc38, 2026-12-18 18:31 +0900). No tests or `pnpm check` run (plan review; nothing to execute). Every finding below is from source reading (REASONING unless marked COMMAND).

## Summary

The plan is close: storage route, lenient reader, refuse-not-evict, the backup contract, bound-only scoping, fail-closed consent, pull-based invalidation and the `lastPrompt`/compaction interplay are all sound against source. Five substantive defects block it:

1. **S1** The asking side has no workspace gate: a Hybrid chat bound to a memory-on assistant AND to a workspace would receive the assistant's personal cross-chat memory, against MC-12897 item 2 and MC-13231's "project boundary", in the one kind of run that has file-write, script and MCP-server channels out.
2. **S2** The delete-step registration site is stale and cyclic: origin/main (#2255, merged after the plan base) now has a leaf registry `assistantDeleteSteps.ts` and registers steps from `bootstrap.ts loadData`; the plan's `globalApi.svelte.ts` site closes a confirmed import cycle.
3. **S3** The UC `revalidate` call is not killed by any named test: T-B7's "delete during a delayed compaction" happens before recall runs, so recall's own re-classification catches it; MB15 (call removed) survives.
4. **S4** T-A9 is labelled a reproducer with a pre-fix failure that cannot happen (settings-only `.rtb` is an allowlist); MA9 is only killed by an `EXCLUDED_FIELDS` assertion the plan does not name.
5. **S5** The v1 container's member shapes are unspecified (`notes`/`suppressed` not an array, `recallCount` unreadable): a writer can then overwrite data this build cannot read (MC-350) and `.bin` export can drop it unnamed (MC-774).

All five are small plan edits; none needs a new maintainer decision.

## Findings

### S1 SUBSTANTIVE: no workspace condition on the asking side (blocks-merge class: security/scope; plan-level: yes, section 2 B1b item 5, section 4, section 6)

- Evidence: `memoryScope` is non-null when `mode === 'hybrid'`, `assistantId !== null`, `assistantAcceptsWork`, `memory === true` (PLAN section 2 B1b item 5). No `workspaceId === null` term. A Hybrid conversation can hold both: `setUtilityAssistant` (UC:402-414) checks only lock and mode; `setUtilityWorkspace` (UC:381-391) only lock. `prepareSend` reads both independently (UC:1118, 1147). With a workspace the run is offered workspace, folder read/write, script and workspace-server tools (`advertisedFor.ts` after the `workspace === null` branch: `tools = [...offered, ...folderTools, ...checklistTools, ...scripts, ...servers]`).
- Authority: MC-12897 item 2: workspace conversations use project-local recall by default, "with explicit user control over personal context entering a workspace and over anything leaving it"; that control is not designed (M1-W, out of scope per PLAN section 1). MC-13231: inclusion "remains subject to the normal assistant, project and source boundaries". The source side already excludes workspace chats (`memoryEligibility.ts:28-31`), but nothing stops personal context entering one.
- Failure scenario: assistant X has memory on; user opens a Hybrid chat bound to X with workspace W. Chat A's (workspace-free) personal text is put in W's request; the model can write it into W's real folder (folder write tools) or pass it to W's MCP server. Personal context entered and left a project with no user control.
- Smallest change: add `workspaceId === null` to `memoryScope` and to `memoryScopeFor` (which must take `workspaceId`); state in section 6 that M1-W replaces this term. Add to T-B4 (or T-B6) a canary: bound + workspace asking chat, memory on, source chat holds the canary, request has no block and is byte-identical to memory-off. Add mutant MB25 "workspace term removed", killed by that test.

### S2 SUBSTANTIVE: delete-step registration must follow the merged registry and bootstrap precedent (fix-in-this-PR; plan-level: yes, section 2 B1a item 4, T-A5, Risks last bullet, Premises 6 and 16)

- Evidence (COMMAND: `git diff bc637622b origin/main -- src/ts/process/utility/assistants src/ts/bootstrap.ts`, `git show origin/main:...`): PR #2255 (D1-2a, merged after bc637622b) moved `AssistantDeleteStep`, `registerAssistantDeleteStep`, `resetAssistantDeleteSteps` and new `assistantDeleteStepsInOrder` into the leaf `src/ts/process/utility/assistants/assistantDeleteSteps.ts` ("apart from `assistantLifecycle` so the app-init module can register a step without loading the lazily loaded Utility graph"). The grants step registers through an idempotent `registerFolderGrantsDeleteStep()` called at the top of `bootstrap.ts loadData` inside try/catch, tested by `src/ts/bootstrap.folderGrants.test.ts`.
- Cycle in the plan's site, confirmed at bc637622b: `globalApi.svelte.ts` would import `memoryLifecycle` → `assistantLifecycle.ts:5` imports `../utilityConversation.svelte` → UC:8 imports `../request/request` → `request.ts:4` imports `../../globalApi.svelte`. Importing the lifecycle from globalApi would also pull the whole Utility graph into globalApi's import phase.
- Failure scenario: boot-order TDZ error or a lazily-evaluated step missing deletes (the exact risk the `assistantLifecycle` header names); at best a large eager-load regression.
- Smallest change: `memoryLifecycle.ts` imports only `assistantDeleteSteps.ts`, `memoryStore`/`memoryModel` (and in B1b the recall index drop), never `assistantLifecycle` or UC; export an idempotent `registerAssistantMemoryDeleteStep()` (`{key:'memory', order:200}`) called from `bootstrap.ts loadData` beside `registerFolderGrantsDeleteStep()`. T-A5 mirrors `bootstrap.folderGrants.test.ts` (order list `grants:100, memory:200`). Rebase the plan's citations to origin/main a75bfbc38 (assistantLifecycle line numbers moved). Drop the "Gate 1 checks the cycle / fallback registry" risk line; it is settled.

### S3 SUBSTANTIVE: the revalidate window is not tested; MB15 survives (fix-in-this-PR; plan-level: yes, Required tests T-B7, Mutants MB15)

- Evidence: PLAN orders recall after the compaction block (UC:1710-1764) and before the request (UC:1771). A delete "during a delayed compaction" (T-B7) therefore lands before `recallMemory` runs; the per-call re-classification (`memorySources`, "no cache") already drops it. The only window `revalidate` closes is the await(s) inside recall and block sizing (`countTokens`/`estimatePrompt` are async, UC:1722-1724) up to `requestChatDataMain`. Removing the UC `revalidate` call leaves T-B7 green; T-B2 tests `revalidate` as a function, not its call site.
- Failure scenario: a conversation deleted, or a note disabled/deleted, while the block is being sized is still sent; the invariant "deleted text never reaches a request" has no executing guard.
- Smallest change: T-B7 injects the mutation inside the recall-to-request window (a `countTokens`/`estimatePrompt` mock that, on the block's estimate, calls `deleteConversation(sourceId)` and in a second case disables the recalled note) and asserts the canary is absent from `formated`. Split MB15 into MB15a "UC `revalidate` call removed" (killed by the new T-B7 case) and MB15b "`revalidate` body a no-op" (T-B2).

### S4 SUBSTANTIVE: T-A9 reproducer claim is false; MA9 is not killed by T-A9 as written (fix-in-this-PR; plan-level: yes, Required tests T-A9)

- Evidence: settings-only `.rtb` writes only `SETTINGS_FIELDS` (`settingsFields.ts:8-10`, "Only a name in `SETTINGS_FIELDS` is ever written to or read from such a file"; `rtbSettingsExport.ts:94`); `EXCLUDED_BY_NAME` is the documentation/test complement (`settingsFields.ts:184-188`). At bc637622b a settings-only file already lacks `utilityMemory`, so the stated pre-fix failure "settings-only file contains `utilityMemory`" cannot occur. The precedent `drive/tests/rtb/settingsExcludesAssistants.test.ts:31-41` splits this: allowlist guard (passes before and after), `EXCLUDED_FIELDS` contains the key (the reproducer), records-built guard, plus the plugin `allowedDbKeys` guard (`:58-117`).
- Smallest change: T-A9 = the four-part precedent: GUARD allowlist omits `utilityMemory`; REPRO `EXCLUDED_FIELDS` contains it (fails pre-fix; kills MA9); GUARD built records over a db with notes carry no key/marker and never read the key; GUARD real `allowedDbKeys` (`plugins.svelte.ts:424`, an allowlist) omits it. "Full keeps it" belongs to T-A8 (config-root round trip), not T-A9.

### S5 SUBSTANTIVE: v1 container member shapes undefined (fix-in-this-PR; plan-level: yes, section 3 Container row, T-A1, T-A2, T-A10)

- Evidence: PLAN section 3 makes the container readable when "plain object with `v === 1`" and types `notes?: NoteRecord[]`, `suppressed?: SuppressionRecord[]`, `recallCount?: number`, but says nothing of a v1 container whose `notes` or `suppressed` is present and not an array, or whose `recallCount` is not a number in bounds. Precedent: `assistantModel.ts:13-16` and `assistantStore.ts:22-29` define the non-array container explicitly (kept, never overwritten, writers refuse `container`); `assistantsLeftOut` counts it as one unreadable (`assistantModel.ts:129-131`).
- Failure scenario: `{v:1, notes:{...}}` (damage or a later build that changed a member without bumping `v`). A `createNote` that treats it as empty assigns `notes: [new]`, destroying data this build cannot read (MC-350, MC-13265); `memoryLeftOut` counts 0 readable/0 unreadable, so `.bin` export drops the key with no warning (MC-774, MC-13263).
- Smallest change: state that a v1 container with a present non-array `notes` or `suppressed` is inert like a newer-build container (kept untouched, writers and enabling refuse `container`, recall nothing, `memoryLeftOut` counts one unreadable); an unreadable `recallCount` reads as the default 8 and is never rewritten by B1 writers. Add both shapes to T-A1, T-A2 (byte-identical after a refused write) and T-A10 (named, unreadable 1).

### EDITORIAL items (non-blocking; known-limitation or wording unless noted)

- **E1** Section 2 B1a item 2 says each writer, `removeAssistantMemory` included, first checks `assistantAcceptsWork(assistantId)`. During the delete the id is in `deleting` (`assistantLifecycle.ts:151`), so the delete step's own `remove` would be refused `deleting` and the delete would always fail (or silently keep notes). Exempt `removeAssistantMemory` (delete-step only, like `removeAssistantRecord`, `assistantStore.ts:160-174`); `setLegacyChoice` has no assistant id either. T-A4 would catch it; fix the wording.
- **E2** Locale count: the precedent needs four en keys, not three: leave-out label (`settingsShellDataLeaveOutAssistants`, en.ts:415), kind label (`settingsShellDataKindAssistants`, en.ts:434, required by the exhaustive `leftOutKindLabels` switch, `dataLeaveOutSheet.ts:139-160`), export confirm (`backupAssistantsConfirm`, en.ts:4899) and the delete-step line. These B1a strings are user-facing copy: the ui-copy skill applies (MC-5574..5576). Update the `confirmForkOnlyLeaveOut` doc "sixteen per-kind prompts" (`backuplocal.ts:1367`).
- **E3** Packing: `ChatUnitIndex.rank` returns scored units first, then every unscored unit newest first (`chatIndex.ts:154-165`); the packer must take only the `scored` prefix, or "memory on with no hits" (AS-5) sends the newest 8 units. Name it and add a mutant "packer takes unscored units" (killed by T-B6). Note `rareTerms` falls back to the lowest-df level (`lexical.ts:139-154`), so a no-hit fixture needs vocabulary disjoint from the corpus.
- **E4** T-B11: `records.ts:1` (`import type ... from '../../index.svelte'`) and `dense.ts:4` (`import type ... from './vectorPersist'`) are type-only; the scan must treat `import type` as allowed, or the guard contradicts the allowed list.
- **E5** Pin `MARKER_ERA_KEY`'s name and known value set in the plan (for example the key and `1`); it is a persisted record-extra contract D2-1 will write on release data (MC-350), and `readMarkerEra`'s `known` must be exact.
- **E6** LegacyChoice "readable when `choice` known": also require `v === 1`, so a later shape reads `unreadable` (fail closed).
- **E7** `enableAssistantMemory`: after `await ask(...)`, re-read and re-check `assistantAcceptsWork`, container state and whether a choice now exists, then do both writes in one synchronous step; a concurrent enable must never overwrite a choice another answer stored. Add one T-A3 case (two enables, second answer does not overwrite).
- **E8** A `recallMemory` throw inside `runSend` reaches the catch at UC:1812 and fails the user's turn. State the behaviour; recommended: drop the block, `console.error`, send without memory (fail closed for privacy, send still works), with a test.
- **E9** `revalidate` should also re-check `assistantAcceptsWork(assistantId)` and the live `memory === true` (two reads; B1c's switch will rely on it). Delete is already covered by `stopAssistantRun` aborting the run (UC:420-424).
- **E10** `remove(id)` keeps unreadable notes carrying the deleted id; A1's `removeAssistantRecord` deliberately removes unreadable entries carrying the exact id (`assistantStore.ts:160-165`). Either follow that precedent for notes whose top-level `assistantId` equals the id, or record the orphan as a known limitation (they travel in full `.rtb`).
- **E11** Suppression records are dropped from `.bin` silently, but MC-13263 names only the choice and recall count as silent. Record the rationale (they point into conversations the `.bin` also leaves out, named under `utilityConversations`, and the page keeps its value on import), or confirm with the maintainer.
- **E12** Known limitation to state in Risks: an assistant reply that restates recalled text is itself a source in its chat, so deleting or suppressing the original does not remove the restatement.
- **E13** B1a LOC: the expected-file sums are 510-730 non-test (before locales) against the table's 420-620; reconcile.
- **E14** T-A11 should cover both the whole and the streamed import paths (`importTree.ts:483`, `importStream.ts:189`); name the Pick lists at `importTree.ts:289` and `:465` beside `:98-114`.
- **E15** Recommended GUARD in B1b: a workspace-free Hybrid run advertises no file or folder tool (premise 12, `advertisedFor.ts`), so a later D1 change that offers folder tools without a workspace breaks a test and forces the D2-1 marker dependency to be faced.
- **E16** Advisory: a per-send varying system block placed before the turns breaks provider prompt-prefix caching on every send of a long chat; consider placing it after the stable prefix (for example before the newest user message). Not a correctness issue.
- **E17** T-A4 as REPRO: with the S2 pattern the test reaches registration through the new `registerAssistantMemoryDeleteStep`, which does not exist at base (import failure proves nothing). Label it NEW-UNIT, or make the reproducer go through `bootstrap.ts loadData` as `bootstrap.folderGrants.test.ts` does.

## Rebuttals from a previous round

None (first round).

## Evidence: premises checked

| Plan premise | Result | Source (bc637622b unless noted) |
|---|---|---|
| 1 classifier API | CONFIRMED | `memoryEligibility.ts:1-69` |
| 3 `memory` flag: no writer/consumer; duplicate copies only it | CONFIRMED | `assistantModel.ts:11,28,74`; `assistantStore.ts:112-138`; grep |
| 4 no assistant management UI | CONFIRMED (COMMAND grep: create/duplicate/setDefault only defined, `deleteAssistant` only defined) | grep over `src` non-test |
| 5 unbound/unreadable open with `assistantId === null`; binding locked | CONFIRMED | UC:2182-2184, 402-414; CM:104-119 |
| 6 delete contract, no registrants | STALE on origin/main: registry moved to `assistantDeleteSteps.ts`, grants step registered from `bootstrap.ts` (#2255) | `git diff bc637622b origin/main` |
| 7 config root holds unlisted fields | CONFIRMED | `codec/bodies.ts:13-16` |
| 8 effect 6a deep-reads every top-level key, incl. new keys | CONFIRMED (`for...in` over the proxy) | `dbChangeEffects.svelte.ts:323-342` |
| 9/10 backup touch points | CONFIRMED; add `importTree.ts:289, :465` Picks and the kind-label switch | `backuplocal.ts:408-411, 1274-1296, 1396, 1401`; `binLeaveOut.ts:41,70,134-136`; `importTree.ts:98-114, 288-339`; `storeImport.ts:825-832, 917-918, 967, 1007`; `importStream.ts:67,189`; `dataLeaveOutSheet.ts:116-118, 158` |
| 11 prompt, compaction, `lastPrompt`, request | CONFIRMED | `utilityPrompt.ts:18-79`; UC:1591, 1635-1655, 1710-1790 |
| 12 workspace-free runs have no file tools | CONFIRMED | `advertisedFor.ts` (`workspace === null` branch) |
| 13 Continue re-id, synchronous deletes, readable list | CONFIRMED | CS:65-93, 432-495 |
| 14 ChroMemory pure API, `pack.ts` fixed header | CONFIRMED; type-only imports noted (E4) | `chatIndex.ts:1-4,154-188`; `records.ts:1,43-67`; `pack.ts:4`; `lexical.ts` no imports |
| 15 T3 key regex | CONFIRMED | `hybridSend.svelte.test.ts:237-247` |
| 16 init registration precedent | SUPERSEDED by `bootstrap.ts loadData` (S2) | origin/main |
| Settings-only `.rtb` is an allowlist | CONFIRMED (drives S4) | `settingsFields.ts:6-10, 184-188` |
| Plugin `allowedDbKeys` is an allowlist | CONFIRMED | `plugins.svelte.ts:424` |
| Numbered-backup restore keeps page fork-only fields | CONFIRMED (`commitStore2Import`, same as `.bin`) | `storeRestore.ts:460`, `storeImport.ts:898-1011` |

Mutant table check: MA1-MA8, MA10-MA21, MB1-MB14, MB16-MB24 are plausibly killed by their named tests as specified. Exceptions: MA9 (S4), MB15 (S3); missing mutants for the workspace term (S1) and unscored packing (E3).

Stage split, tiers, dependencies: two Tier 2 stages with `opus-reviewer` Gate 2 are right (format, backup, delete lifecycle; request path). No dependency on D2-1 or MC-12898(k) is sound given fail-closed legacy gating and the run-start snapshot. UC/`utilityPrompt.ts` serialization is right; at B1b staging, check open PRs touching UC (D2-1, D2-2, #2193) against origin/main. Senior-advisor not required: the field is additive and v1 stays narrow once S5 is fixed.

Decisions: no missing maintainer decision blocks. E11 (suppressions in `.bin`) is the only item MC-13263's wording does not cover; the rationale is recordable without a new ruling.

## Simpler path (advisory, MC-777)

Most of the complexity is structural and required (lenient reader, backup carriage, fail-closed consent). One possible simplification: the cached per-assistant `ChatUnitIndex` pays off little. D0 is notes first, then the turns of every bound conversation except the asking one, in list order. So any note edit, a new turn in any conversation but the last, or simply switching the asking conversation changes the D0 prefix, and `reconcile` takes the `mid-removal` path, which re-adds every unit to a fresh BM25 (`chatIndex.ts:101-123`). A build-per-send index with no module Map would drop the `invalidate` hook's B1b body and the stale-RAM risk, at nearly the same cost, until the F7 bench says otherwise. Not blocking.

## Artifacts

- This file only: `%TEMP%\b1design\GATE1.md`. No repository writes, no git or index operations, no tests or `pnpm check` run.
