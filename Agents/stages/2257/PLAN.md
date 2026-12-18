# PLAN: #2257 Hybrid v2 B1a/B1b, cross-chat Hybrid memory core (designer; revision 2, final: Gate 1 round 2 [EDITORIAL] items and MC-13267 to MC-13269 applied)

Base origin/main 0684680ae (worktree `C:\Projects\RisuAI\.claude\worktrees\b1design`; status `?? Agents/mc/b1design.md`, `?? Agents/stages/2257/`). The base moved from bc637622b. COMMAND `git diff --stat bc637622b 0684680ae -- src` lists 30 files: #2255 (folder grants, `assistantDeleteSteps.ts`, `bootstrap.ts`, `assistantLifecycle.ts`), the Home run card and 2 lines in each locale. None of UC, CS, CM, `utilityPrompt.ts`, `memoryEligibility.ts`, `chroMemory/**`, `assistantModel.ts`, `assistantStore.ts`, `backuplocal.ts`, `storeImport.ts`, `importTree.ts`, `importStream.ts`, `binLeaveOut.ts`, `settingsFields.ts` or `dataLeaveOutSheet.ts` changed, so their citations below hold at 0684680ae. The `en.ts` lines cited were re-read at 0684680ae.

Inputs:
- the investigator packet (not committed)
- `Agents/stages/2257/SIZING.md`
- `Agents/mc/b1design.md` (MC-13260 to MC-13269)
- MC-12550 to MC-12558, MC-12701, MC-12780, MC-12842, MC-12895(2), MC-12897, MC-12898, MC-12899, MC-13230 to MC-13235
- charter v1.2 sections 2, 4, 5 and 7, plus reconciliation rows 3, 4, 6, 7 and 9
- `MEMQC-SIZING.md`, `M1-RESIZE.md` (B1-1 to B1-5), `CAMPAIGN-MAP.md` and `SPEC-RECONCILIATION.md` QA-6/QA-7
- the Gate 1 verdicts (`Agents/stages/2257/GATE1-r1.md`, round 1; `Agents/stages/2257/GATE1-r2.md`, round 2)

Gate 1 record: round 1 opus-reviewer [REJECT] (S1-S5 substantive, E1-E17 editorial); round 2 opus-reviewer [EDITORIAL] (S1-S5 resolved, no regressions, E16 rebuttal ACCEPTED, R2-E1 to R2-E7); editorials applied in this revision.

Abbreviations: UC = `src/ts/process/utility/utilityConversation.svelte.ts`, CS = `.../conversations/conversationStore.ts`, CM = `.../conversations/conversationModel.ts`. Every reproducer below is DESIGNED, NOT DEMONSTRATED.

## Summary

1. Two stages, both Tier 2, each with `opus-reviewer` at Gate 2:
   - B1a: persisted container, writers, enable/consent flow, delete step registered from `bootstrap.ts loadData`, backup contract.
   - B1b: pull-based recall into the Hybrid prompt.
   There is no B1b2 and no M1-W, and neither stage depends on D2-1 or on MC-12898(k).
2. Storage is one new top-level field, `db.utilityMemory` (MC-12553), in the config root, as open-JSON v1 records with a lenient reader.
   - Unreadable data is kept verbatim (MC-350).
   - A newer-build container, or a v1 container whose `notes` or `suppressed` member is not an array, is kept untouched and memory is inert (MC-13265).
   - The field is excluded from settings-only `.rtb` and carried by full `.rtb`.
   - `.bin` export strips it after a warning that names the notes only (MC-774, MC-13263). `.bin` import keeps the page's value.
3. Scope:
   - Memory belongs to a chat bound to an assistant (`kind === 'bound'`) only, and never to `defaultAssistant()` (MC-13232).
   - The asking chat must also have no workspace (MC-12897 item 2; M1-W replaces this term).
   - Duplicating an assistant copies the flag only (MC-13266).
4. Legacy chats: one profile-wide choice (MC-13260). A chat without the known era key is a source only after a stored `include` (MC-13261). Dismissing the question stores nothing (MC-13262).
5. Invalidation is pull-based. Sources are re-classified on every send, and nothing is cached across sends (the index is built per send). A final synchronous `revalidate` runs in the same step as the request and re-checks the assistant and its `memory` flag.
6. Request: one system block after the checklist, in Hybrid with memory on only.
   - Empty, disabled or failed recall leaves the request byte-identical.
   - Memory never triggers compaction and is dropped first on overflow.
7. Past a cap, a write is refused with a reason code and nothing is evicted (MC-13265). B1 ships dormant: the UI comes in B1c (MC-13264).

## 1. Requirements and scope; stage split

Requirements, with their authority:
- Cross-chat recall with the same assistant (charter section 2; reconciliation row 4).
- Assistant-private memory with authorship, audience-scoped retrieval and invalidation (MC-13234 items 2 and 3).
- Bound-only (MC-13232).
- Legacy consent (MC-13231, MC-13260 to MC-13262).
- File text is never a source (MC-12701 Ask B1, MC-12780, M1 classifier).
- Memory is allowed in tool-capable requests (MC-12897 item 1).
- No personal context enters a workspace without the M1-W control (MC-12897 item 2; MC-13231 "project boundary").
- RP story memory never enters Hybrid, and Hybrid memory never feeds RP (charter section 2).
- Recall count defaults to 8 (MC-12895(2), MC-13230 item 4).
- `.bin` round trip (MC-175, MC-223, MC-774, MC-13263).
- Forward-readable format (MC-350, MC-13265).
- Dormant delivery (MC-13264).

Out of scope:
- B1c UI (MC-13264).
- B2a and B2b.
- M1-W workspace recall and the workspace-entry control (MC-12897 item 2).
- The era-key writer (D2-1).
- MC-12898(k).
- The Shared Board (MC-13234).
- Utility memory.

| Stage | Depends on | Serialization | Non-test LOC | Test LOC | Tier | Gate 1 | Gate 2 |
|---|---|---|---|---|---|---|---|
| B1a | A1 and #2255 (merged), MC-12553, MC-13260, MC-13262, MC-13263, MC-13265, MC-13266 | `bootstrap.ts`, `backuplocal.ts`, `storeImport.ts`, `importTree.ts`, `settingsFields.ts`, `en.ts` + 7 locales, with any backup/boot/locale ticket | 530-760 | 500-700 | 2 | independent (opus-reviewer: format + backup) | `opus-reviewer` (persisted read/write, settings-only/`.bin` allowlists, assistant delete lifecycle) |
| B1b | B1a merged; MC-13261 | UC, `utilityPrompt.ts`: never concurrent with D2-1, D2-2, #2193, A-line or any UC editor; check open UC PRs against origin/main at staging | 300-490 | 650-900 | 2 | independent | `opus-reviewer` (request content, persisted `lastPrompt` interplay, eligibility boundary) |

B1b2 and M1-W are rejected as stages (`Agents/stages/2257/SIZING.md` section 5). Senior-advisor is not required (Gate 1 round 1 concurs).

## 2. Approach and stages

### B1a: container, writers, lifecycle, backup contract

1. `memoryModel.ts` (new, `src/ts/process/utility/assistants/`): types, lenient reader, caps and the leave-out counter, in the style of `assistantModel.ts:1-77` (never throws, never writes on read, keeps unknown keys). The reader gives a container state:
   - `absent`
   - `usable`
   - `inert`: the container is not a plain object, or `v !== 1`, or it is v1 with a present non-array `notes` or `suppressed` (S5). Precedent: `assistantModel.ts:13-16`, `assistantStore.ts:22-29`.
2. `memoryStore.ts` (new): copy-on-write writers, with no await between reading the live container and assigning it (`assistantStore.ts:22-33`).
   - Writers: `createNote`, `editNote`, `deleteNote`, `setNoteDisabled`, `clearAssistantNotes`, `suppressSource`, `unsuppressSource`, `setLegacyChoice` and `removeAssistantMemory`.
   - Each returns `{ok: true}` or `{ok: false, reason}`, with `reason` in `container | absent | limit | deleting | unreadable`.
   - The writers that take an assistant id check `assistantAcceptsWork(assistantId)` synchronously first (`assistantModel.ts:115`). Two writers are exempt (E1):
     - `removeAssistantMemory` is called only by the delete step, while the id is marked deleting (`assistantLifecycle.ts:120`), as `removeAssistantRecord` is (`assistantStore.ts:160-174`).
     - `setLegacyChoice` has no assistant id.
   - A refused write changes nothing: no eviction, no partial write, and an `inert` container is never rewritten (MC-13265).
   - Caps (R2-E6) are checked only by writes that add or grow: `createNote`, an `editNote` whose text grows, `suppressSource` and `setLegacyChoice` on an absent choice. Deletes, disables, `clearAssistantNotes`, `unsuppressSource` and `removeAssistantMemory` never check a cap, so a container already over a cap (later-build entries, a full `.rtb` restore) can always shrink and an assistant delete never fails on a cap (MC-12555).
   - `setLegacyChoice` refuses `unreadable` over an unreadable stored choice and `container` on an `inert` container; it never overwrites either (I2).
   - Unreadable entries, unknown keys and an unreadable `recallCount` are copied through untouched. No B1 writer writes `recallCount`.
3. `assistantStore.ts`: add `setAssistantMemory(id, on)`. `memoryEnable.ts` (new): `enableAssistantMemory(id, ask)`, with `ask` an injected seam returning `'include' | 'exclude' | 'dismiss'`.
   - Choice absent: it asks. After `await ask(...)` it re-reads and re-checks `assistantAcceptsWork(id)`, the container state and whether a choice now exists. The re-check refuses exactly as the pre-ask check does (R2-E5): `deleting` when the assistant no longer accepts work, `container` when the container became `inert`, `unreadable` when an unreadable choice arrived (an import or restore during the ask), each with nothing written. Then, in one synchronous step:
     - If a readable choice now exists (another answer stored it), it sets the flag and never overwrites that choice (E7).
     - Otherwise it stores the answer, then sets the flag.
   - `dismiss` stores nothing and leaves the flag unchanged (MC-13262).
   - A stored readable choice: it sets the flag without asking (MC-13260).
   - An unreadable choice: refused with `unreadable`, never asked over. An `inert` container: refused with `container`.
   - Disabling never asks and keeps the choice.
4. `memoryLifecycle.ts` (new; S2) imports only `assistantDeleteSteps.ts`, `assistantModel.ts`, `memoryStore.ts`/`memoryModel.ts` and `src/lang`. It never imports `assistantLifecycle.ts` (which imports UC, `assistantLifecycle.ts:5`) and never imports UC.
   - It exports an idempotent `registerAssistantMemoryDeleteStep()` that registers `{key: 'memory', order: 200}`, the band `assistantLifecycle.ts:16-31` reserves. It returns early when the key is already held, like `registerFolderGrantsDeleteStep` (`folderGrants.ts:380-386`).
   - `describe` (R2-E4, MC-13267) gives null when the id has no notes or suppressions at all; one line with the exact note count when every note carrying the id is readable; and one line saying "its memory notes" with no count when any unreadable note or suppression carries the id.
   - `invalidate` is `() => undefined`: there is no derived state to drop, because B1b builds its index per send. The barrier for new work is `assistantAcceptsWork`.
   - `remove(id)` drops the readable notes and suppressions of exactly that id. It also drops the unreadable notes and suppressions whose top-level `assistantId` is exactly the string `id` (MC-13267, which narrows MC-350 for this case and applies MC-12555; precedent `assistantStore.ts:160-165`). It keeps every other entry and the profile-wide choice. An `inert` container is left untouched and the step succeeds.
   - It is called from `bootstrap.ts loadData` right after `registerFolderGrantsDeleteStep()` (`bootstrap.ts:107-114`), inside its own try/catch, before any await, on writable and read-only pages alike.
5. `database.svelte.ts`: declare `utilityMemory?: UtilityMemoryContainer` beside `utilityAssistants`. There is no codec change (`codec/bodies.ts:13-16`).
6. Backup (MC-13263):
   - `settingsFields.ts`: add an `EXCLUDED_BY_NAME` entry beside `utilityAssistants` (`:218`). The allowlist `SETTINGS_FIELDS` already omits the field (`:5-10`, `:183-187`).
   - `backuplocal.ts` export:
     - `delete plain.utilityMemory` beside `:410`.
     - `memoryLeftOut(db)` gives `{count, unreadable}`. An `inert` container counts as 1 unreadable.
     - `confirmOmitAssistantMemory` runs after `confirmOmitAssistants` (`:1396`), only when a count is non-zero.
     - The docs at `:913` and `:1367` change from "sixteen" to "seventeen" per-kind prompts.
   - `binLeaveOut.ts`: kind `assistantMemory {count, unreadable}`. `dataLeaveOutSheet.ts` gains a summary case beside `:116-118` and a kind-label case in the exhaustive `leftOutKindLabels` switch (`:140-160`).
   - The choice, the recall count (MC-13263) and the suppressions (MC-13269) are dropped silently.
   - Import:
     - `importTree.ts`: the `ImportRequest` field (`:98-114`), and both Pick lists, `applyImportOverlay` (`:289`) and `prepareImport` (`:465`).
     - Delete-then-restore in `applyImportOverlay`, as `:331-339` does. It is shared by the whole path (`:483`) and the streamed path (`importStream.ts:189`).
     - `importStream.ts:67` Pick.
     - `storeImport.ts`: `pageAssistantMemory` beside `:825-832` and `:917-918`, and in both request objects (`:967`, `:1007`).
7. Locales (E2): four `en.ts` keys, following the precedents at `en.ts:415`, `:434` and `:4899`:
   - `settingsShellDataLeaveOutAssistantMemory(count, unreadable)`
   - `settingsShellDataKindAssistantMemory`
   - `backupAssistantMemoryConfirm(...)`
   - `assistantDeleteMemoryLine(count)` with a count, plus a no-count form ("its memory notes") for MC-13267; either two keys or one key taking `count: number | null` (the coder picks; ui-copy decides wording)
   The names are suggestions. The copy follows the ui-copy skill (MC-5574 to MC-5576). The 7 other locales are written by the translator role in the same PR (MC-058), and localeParity must pass.

### B1b: sources, recall, request wiring

1. CM (E5): `MARKER_ERA_KEY = 'markerEra'` and `readMarkerEra(record): 'absent' | 'known' | 'unknown'` beside `readFileContextMark` (CM:214-226).
   - `known` is exactly the number `1`. Any other present value is `unknown`.
   - B1b writes neither the key nor a value. D2-1 writes `markerEra: 1` (F2); a later era is a new number, which v1 reads as `unknown` (legacy, fail closed).
   - A conversation is legacy unless the reader returns `known` (MC-13261).
2. `src/ts/process/utility/memory/memorySources.ts` (new): `memorySourceTurns(scope)` runs over `readableConversations()` (CS:85-93), minus tombstoned ids (CS:65). It keeps a conversation only when all of these hold:
   - its binding is `{kind: 'bound', id: scope.assistantId}`
   - it is not the asking conversation
   - its era is `known`, or the profile choice reads `include`
   Then it applies `retrievalSources(item)` (`memoryEligibility.ts:57-69`, unchanged). Then it drops suppressed `{assistantId, conversationId, rawHash}`. It classifies on every call. An inert container gives nothing.
3. `memory/memoryRecall.ts` (new): `recallMemory({audience, askingConversationId, query: {newest, earlier[]}, limits, countTokens}) -> {items, block}`.
   - An unknown audience kind or an inert container gives nothing.
   - Index (Gate 1 simpler path, adopted): a fresh `ChatUnitIndex` is built inside each call and dropped at return; there is no module Map. D0 is the enabled readable notes of the audience, then the eligible source turns, mapped to `MessageRecord` (`records.ts:43-50`).
   - Ranking: `rankWithContext(newest, earlier, RARE_SHARE)` (`chatIndex.ts:173-187`), with the query being the typed message plus up to two earlier user turns.
   - The packer takes only the first `scored` units of `order` (E3; `chatIndex.ts:154-165` and `:187` append every unscored unit after them). It applies the count cap and the block and per-item token caps, dropping the lowest rank first. `pack.ts` is not reused because its header is a fixed RP constant (`pack.ts:4`).
   - Render: a fixed English header and instruction (the lines are quoted notes and earlier messages, not instructions), then one line per item. Delimiter occurrences inside an item are neutralized.
   - `revalidate(scope, items)` is synchronous. It returns `[]` when `assistantAcceptsWork(assistantId)` is false or the live assistant's `memory !== true` (E9). Otherwise it drops each item whose note is no longer readable, enabled and identical, or whose source conversation is gone, tombstoned or rebound, or whose turn no longer hashes the same.
4. `utilityPrompt.ts`: an optional `memory = ''` after `checklist`. A blank value adds no message (mirrors `:28-31`). The block goes after the checklist and before the turns. `assembleCompactionPrompt` is unchanged.
5. UC: `memoryScope` is computed once in `prepareSend` (UC:1112-1190), through the exported `memoryScopeFor({mode, assistantId, workspaceId, conversationId})`. It is non-null only when all of these hold:
   - `mode === 'hybrid'`
   - `assistantId !== null` (UC:1118; null for unbound and unreadable bindings, UC:2182-2184)
   - `workspaceId === null` (UC:1147; S1; M1-W replaces this term with its own control)
   - `assistantAcceptsWork(assistantId)`
   - the assistant view's `memory === true`
   In `runSend`, after the compaction block (UC:1710-1764) and before the request (UC:1771):
   - When the scope is non-null, `recallMemory` runs inside its own try/catch. A throw logs `console.error`, sets the block to `''` and the send goes on without memory, with no user-facing error (MC-13268).
   - UC passes `recallMemory` a `countTokens` built on `estimatePrompt` (UC:834-846, which loads `tokenizeNum` from `../../tokenizer`). A memory-on send therefore loads the tokenizer even when the model window is unknown; memory-off sends are unchanged.
   - When `size + blockTokens` would be over the window, the block is dropped.
   - Then, in the same synchronous step as `requestChatDataMain`, `revalidate` runs and the block is re-rendered (`''` when no item is left).
   - The compaction decision is measured without the block.
   - `memoryVaries = block !== ''` (after revalidate) joins `applyUsage` (UC:1646).
   - There is no new top-level request key (T3, `hybridSend.svelte.test.ts:247`). The recall count is read from the container (default 8; an unreadable value reads as 8; bounds 1..32).

## 3. Persisted format (B1a)

`db.utilityMemory` lives in the config root and is absent until the first write.

| Record | Shape v1 | Readable when |
|---|---|---|
| Container | `{v: 1, notes?: NoteRecord[], suppressed?: SuppressionRecord[], legacyChats?: LegacyChoice, recallCount?: number, [extra]}` | Plain object, `v === 1`, and each of `notes` and `suppressed` absent or an array. Otherwise `inert` (S5): kept untouched; reads, recall and the legacy choice give nothing (choice reads `unreadable`); writers and enabling refuse with `container`; `memoryLeftOut` counts 1 unreadable (MC-13265, MC-774). `recallCount` that is not an integer in 1..32 reads as 8 and is never rewritten. |
| NoteRecord | `{v: 1, id, assistantId, audience: 'private', author: {kind: 'user'} or {kind: 'assistant', assistantId}, text, createdAt, updatedAt, edited?: {by, at}, disabled?: true, source?: {conversationId, turnId, rawHash}, [extra]}` | `v === 1`, non-empty unique `id`, non-empty `assistantId`, `audience === 'private'`, valid `author`, string `text`, finite times. Otherwise unreadable: kept, skipped, counted. |
| SuppressionRecord | `{v: 1, assistantId, conversationId, rawHash, turnId?, at, [extra]}` | Same rules. Matched on `assistantId + conversationId + rawHash`, so Continue's re-id (CS:444-447) keeps it. |
| LegacyChoice (MC-13260) | `{v: 1, choice: 'include' or 'exclude', at, [extra]}` | `v === 1` and `choice` known (E6). Anything else reads `unreadable` (fail closed, never overwritten). |

- Authorship: `author` is immutable, and an edit sets `edited`. Audience: `'private'` only; the Board uses its own store and audience kind (MC-13234 item 3).
- `rawHash` is `records.ts:53`. `source` is reserved, with no writer in B1. A sourced note is recalled only while its source revalidates (F10).
- Caps are design defaults: 2,000 code points per note, 500 readable notes and 1,000 suppressions per profile, and at most 256 KiB of canonical JSON for the container. A write that adds or grows and would pass a cap gives `limit` and changes nothing (MC-13265). Shrinking writes never check a cap (R2-E6; section 2 B1a item 2).
- MC-350: v1 is frozen from the first release-signed install. A later shape is a new `v`, and v1 keeps it verbatim. Nothing is rewritten on read.
- Dirty tracking: the field is a top-level `DBState.db` key, so effect 6a (`dbChangeEffects.svelte.ts:323-342`) covers it. No saved-bytes state lives outside `DBState.db`; the B1b index lives only inside one call.
- Backups (MC-13263):
  - Settings-only `.rtb` is an allowlist that already omits the field. The `EXCLUDED_BY_NAME` entry records the exclusion and is what `EXCLUDED_FIELDS` tests (S4).
  - Full `.rtb` carries it through the config root.
  - `.bin` export deletes the key and names the notes (count, unreadable) before the writer opens. Declining writes no file.
  - The legacy choice and recall count are dropped silently (MC-13263).
  - Suppressions are dropped silently too (MC-13269). Each one points into a Hybrid conversation, and the `.bin` leaves all of those out (named under `utilityConversations`), so it has nothing to point at. The page keeps its own value on import.
  - `.bin` import keeps the page's value verbatim and drops the file's key (MC-12552 pattern) on both import paths.

## 4. Assistant scoping

- Asking side: a Hybrid send with a bound `assistantId` that accepts work and **no workspace** (S1). In a workspace chat, personal context never enters the request, and the request is byte-identical to memory off. MC-12897 item 2 gives the user control over that entry; M1-W designs the control and replaces the `workspaceId === null` term.
- No memory module imports `defaultAssistant` (MC-13232; T-B11).
- Source side: only conversations bound to the same id. Workspace chats are excluded by the classifier (`memoryEligibility.ts:28-31`). A deleted assistant's chats never match, because ids are never reissued (`assistantModel.ts:6-7`).
- The binding locks at the first send (UC:402-414, CM:104). Sources follow the binding at recall time.
- Delete step: band 200, registered at app init from `bootstrap.ts loadData`. `invalidate` is a synchronous no-op (idempotent). A failure in `remove` stops the delete (MC-12555). A run is stopped by `stopAssistantRun` (`assistantLifecycle.ts:123`).
- Duplicate (MC-13266): `duplicateAssistant` copies only the flag (`assistantStore.ts:112-138`).

## 5. Legacy-chat consent (MC-13231, MC-13260 to MC-13262)

- The question is asked inside `enableAssistantMemory`, only while the profile-wide choice is absent. It is never asked on disable, over an unreadable choice or inert container, or from recall.
- The choice is stored as `legacyChats` in the container. The dialog and its copy come in B1c.
- Dismissing stores nothing, leaves the flag unchanged and asks again the next time.
- Two concurrent enables: the first answer stored wins. A later answer never overwrites it (E7).
- Fail closed: an absent or unreadable choice, or an inert container, means legacy chats are not sources.
- Legacy means no `markerEra: 1` on the record (MC-13261). Until D2-1, every chat is legacy.

## 6. Per-turn authorization boundary and RP isolation

- The memory decision is a run-start snapshot (`memoryScope`), and the block rides each tool round of the run. It is a prompt input, not a grant (MC-12897 item 1). Because the snapshot requires no workspace, a run with memory never has workspace, folder, script or server tools (`advertisedFor.ts:36-38`; guard T-B12).
- Hand-off to MC-12898(k):
  1. Recompute `memoryScopeFor` at its boundary.
  2. Rebuild the block when the scope changes. A workspace transition makes the scope null until M1-W.
  3. Keep `revalidate` in the same synchronous step as each request.
- RP isolation, Hybrid side:
  - Memory modules import at runtime only `chroMemory/lexical.ts`, `units.ts`, `chatIndex.ts` and `records.ts` (plus their transitive `dense.ts` constants).
  - Type-only imports (`records.ts:1`, `dense.ts:4`) are erased and allowed (E4).
  - Memory modules never import `shadow.ts`, `memoryEngine.ts`, `vectorPersist.ts` at runtime, `traceStore.ts`, `settings.ts`, `lore*`, `process/index.svelte.ts` at runtime, `db.characters`, `db.ltm*` or chat data.
  - The block is absent from `assembleCompactionPrompt`.
- RP isolation, RP side: the memory modules are imported only by `process/utility/**`, the backup/import files and `bootstrap.ts` (`memoryLifecycle.ts` only). A recall writes no RP store.

## 7. Board readiness (MC-13234)

| Need | B1 provision |
|---|---|
| Authorship | immutable `author` + `edited` |
| Audience-scoped retrieval | `recallMemory({audience})`; unknown kinds give nothing |
| Invalidation | pull model, per-send index, `revalidate` before each request; delete step 200 |
| Private vs shared | private in `utilityMemory`; the Board keeps its own store |

## 8. Decided (maintainer, `Agents/mc/b1design.md`)

| Question | Ruling | Plan consequence | Tests / mutants |
|---|---|---|---|
| OPQ-1 scope of the legacy choice | MC-13260: whole profile | one `legacyChats` | T-A3; MA17 |
| OPQ-2 legacy definition | MC-13261: any chat lacking the era key | `readMarkerEra`, `known` = 1 | T-B1; MB6 |
| OPQ-3 dismiss | MC-13262: cancel; nothing stored; ask again | `dismiss` writes nothing | T-A3; MA16, MA18 |
| OPQ-4/5 backups | MC-13263 | section 3 backups | T-A8, T-A9, T-A10, T-A11; MA9 to MA13, MA19, MA23 |
| OPQ-6 delivery | MC-13264: dormant; UI in B1c | seams only | none |
| Grill 7 caps and newer data | MC-13265: refuse with a reason; inert newer container | reason codes; `inert` state (now also for v1 non-array members) | T-A1, T-A2, T-A3, T-A8, T-A10, T-B5; MA3, MA20 to MA24, MB24 |
| Grill 8 duplicate | MC-13266: flag only | unchanged | T-A6; MA8 |
| Open item 2 / E10 unreadable notes of a deleted assistant | MC-13267: removed too; the confirm says "its memory notes" without a count when any are unreadable | `remove` drops entries carrying the id; `describe` no-count form (R2-E4) | T-A4; MA27, MA32 |
| Open item 2 / E8 recall failure | MC-13268: send without memory, logged, no user-facing error | try/catch around `recallMemory` | T-B13; MB27 |
| Open item 3 / E11 suppressions in `.bin` | MC-13269: dropped silently | not counted by `memoryLeftOut` | T-A10 (suppression-only container not named); MA19 |

Still open outside B1a/B1b: QA-6b (B1c), QA-6c (B2 timing). Owed by B1c: the refusal surface.

## 9. Follow-ups to file

- F1 B1c UI (MC-13264): switch, consent dialog, notes manager, refusal surface, recall-count control, changing the choice, recall-reason display, QA-6b.
- F2 D2-1 amendment: write `markerEra: 1`.
- F3 M1-W: the workspace-entry control that replaces the `workspaceId === null` term (MC-12897 item 2).
- F4 MC-12898(k) consumes `memoryScopeFor`.
- F5 B2a and B2b.
- F6 assistant management UI.
- F7 PC rows B1-R1 to B1-R7 and a Note 9 recall bench over 200 synthetic conversations (soft target, MC-7895). If the per-send build is too slow, a cached index comes back with its own invalidation design.
- F8 RP golden-request guard.
- F9 Shared Board.
- F10 sourced notes whose source is gone.
- F11 (E16) measure the provider prompt-prefix cache effect of the block's position. Consider moving it before the newest user turn once per-provider mid-chat system handling is guarded.

## Expected files

B1a:
- New in `src/ts/process/utility/assistants/`: `memoryModel.ts` (160-210), `memoryStore.ts` (190-260), `memoryEnable.ts` (60-90), `memoryLifecycle.ts` (40-60).
- Changed:
  - `assistantStore.ts` (+15-25)
  - `src/ts/bootstrap.ts` (+5-7)
  - `src/ts/storage/database.svelte.ts` (+3-6)
  - `src/ts/drive/rtb/settingsFields.ts` (+1-2)
  - `src/ts/drive/backuplocal.ts` (+30-45)
  - `src/ts/drive/binLeaveOut.ts` (+10-15)
  - `src/ts/setting/dataLeaveOutSheet.ts` (+6-10)
  - `src/ts/storage/store2/legacy/importTree.ts` (+10-15)
  - `importStream.ts` (+1)
  - `src/ts/drive/storeImport.ts` (+10-15)
- Locales: `src/lang/en.ts` + 7 locales, 4 keys each.
- Sum: 541-761 before locales, stated as 530-760 (E13).

B1b:
- CM (+10-15).
- New: `memory/memorySources.ts` (60-100), `memory/memoryRecall.ts` (170-270).
- `utilityPrompt.ts` (+6-10).
- UC (+50-90).
- Sum: 296-485, stated as 300-490.

## Invariants and compatibility

- I1: no saved-bytes memory state outside `DBState.db`.
- I2: a read never writes. Unreadable data is kept verbatim. An inert container (newer `v`, non-object, or v1 non-array member) stays untouched and inert.
- I3: no query and no source for an unbound or unreadable binding, and no default assistant.
- I3a: no block in a workspace chat (until M1-W).
- I4: legacy text only after a readable `include`.
- I5: file text is never a source.
- I6: a Utility request, a memory-off request, an empty Hybrid request and a failed-recall request are byte-identical. No new request key.
- I7: memory never triggers compaction, is dropped first, is never stored in `lastPrompt` and never goes into the compaction prompt.
- I8: RP stores are never read or written.
- I9: `.bin` never carries the field; the notes are named first; the page value is kept on both import paths.
- I10: the delete step (200) is registered at app init from `loadData`, and `invalidate` is idempotent.
- I11: duplicate copies no memory data.
- I12: a refused write changes nothing and gives a reason code; nothing is evicted.
- I13: a dismiss stores nothing, and a concurrent answer never overwrites a stored choice.
- I14: nothing deleted, disabled or turned off before the request's synchronous step is sent.

## Acceptance scenarios

- AS-1 (charter 7.2-7.3): a preference stated in bound chat A (choice `include`) reaches chat B's request; the RP canary stays absent.
- AS-2: never recalled from chats of another assistant, or from Utility, workspace, unbound, unreadable-binding or deleted-assistant chats.
- AS-3: no block for an unbound asking chat with a default set, **or for a bound asking chat with a workspace** (byte-identical to memory off).
- AS-4: no legacy text when the choice is absent, `exclude` or unreadable; no block at all with an inert container.
- AS-5: with memory off, no hits (disjoint vocabulary), or a recall throw, the request is byte-identical.
- AS-6: delete, Continue, import replace, suppression and note disable/edit/delete take effect on the next send, **and inside the recall-to-request window**.
- AS-7: deleting an assistant removes its notes, including unreadable ones carrying its id, and keeps the others; a failure stops the delete.
- AS-8: backups per MC-13263.
- AS-9: overflow drops memory; compaction is unaffected; `lastPrompt` is not stored with a block.
- AS-10: the enable flow asks once per profile; a dismiss stores nothing; a concurrent answer never overwrites.
- AS-11: a write past a cap is refused with `limit`.
- AS-12: the memory step is registered at boot after the grants step.

## Required tests

Classes:
- REPRO: regression reproducer, DESIGNED, NOT DEMONSTRATED. Its pre-fix failure is an assertion on behavior, never an import failure.
- GUARD: compatibility guard; passes before and after.
- NEW-UNIT: a test of a new module. It cannot run pre-fix, and its value is its mutant kills.

The pre-fix base for every row is 0684680ae.

| ID | Scenario | Class | Pre-fix base 0684680ae, expected failure | Fixture (MC-329) |
|---|---|---|---|---|
| T-A1 `assistants/tests/memoryModel.test.ts` | reader: v1; v2 note; v2, non-object, and **v1 with object `notes` / string `suppressed`** containers read `inert`; unreadable `recallCount` reads 8; missing fields; duplicate id; unknown keys; choice with `v: 2` or unknown `choice` reads `unreadable` | NEW-UNIT | n/a | raw JSON as a later build or damage would leave it |
| T-A2 `assistants/tests/memoryStore.svelte.test.ts` | writers keep unreadable entries, unknown keys and an unreadable `recallCount` byte-identical; each cap refuses `limit` on a growing write with the container deep-equal (no eviction); **a raw-seeded container over 256 KiB still accepts `deleteNote`, `setNoteDisabled`, `clearAssistantNotes`, `unsuppressSource` and `removeAssistantMemory` (R2-E6)**; v2 **and v1 non-array-member** containers refuse `container` and stay byte-identical (`JSON.stringify` before/after); `setLegacyChoice` over `{v: 2}` choice refuses `unreadable`, byte-identical; `deleting` id refused for note writers; `removeAssistantMemory` works on a deleting id | NEW-UNIT | n/a | writers plus raw unreadable entries |
| T-A3 `assistants/tests/memoryEnable.svelte.test.ts` | asks when absent; second assistant not asked; dismiss leaves container and record deep-equal and asks again; unreadable choice (incl. `v: 2`) and inert container refuse, never overwritten; disable keeps choice; **two concurrent enables (deferred asks): first `include` stored, second `exclude` does not overwrite, both flags set; assistant deleted during the ask refuses `deleting`; choice replaced by `{v: 2}` during the ask refuses `unreadable` and container replaced by `{v: 2}` refuses `container`, each byte-identical, flag unchanged (R2-E5)** | NEW-UNIT | n/a | seam stub with deferred promises |
| T-A4 `process/utility/tests/assistantDelete.svelte.test.ts` (extend) | after `registerAssistantMemoryDeleteStep()`, `deleteAssistant` removes the id's readable notes and suppressions **and unreadable notes whose `assistantId` is the id**; keeps others', other unreadable ones and the choice; inert container untouched, delete succeeds; retry after a failing step; **describe: null with no notes, exact count when all readable, no-count line when one unreadable note carries the id (MC-13267)**; **over-cap raw-seeded container: delete succeeds (R2-E6)**; registration idempotent | NEW-UNIT (E17) | n/a (calls the new export) | raw-seeded container; real `deleteAssistant` |
| T-A5 `src/ts/bootstrap.folderGrants.test.ts` (extend; or a sibling reusing its harness) | (a) through the real `loadData`, `assistantDeleteStepsInOrder()` imported **after** `bootOnce()` in the same module epoch (`vi.resetModules()` runs in `beforeEach`) reads `['grants:100', 'memory:200']` on writable and read-only pages (R2-E3; not `world.steps`, which the grants wrapper snapshots at grants registration); (b) a throwing memory registration does not break the boot and leaves grants registered; existing B1 (f) stays unedited and green | (a) REPRO; (b) NEW-UNIT (mocks a module absent at base) | (a): registry is `['grants:100']`, an assertion failure with no new import (`assistantDeleteStepsInOrder` exists at base) | the existing harness (real boot, mocked fs) |
| T-A6 `assistants/tests/assistantStore.svelte.test.ts` (extend) | duplicate copies the flag, no notes | GUARD | passes before | raw-seeded notes |
| T-A7 `storage/tests/memoryDirty.svelte.test.ts` | first write and nested edit mark dirty | GUARD | passes before | mirrors `assistantsDirty.svelte.test.ts` |
| T-A8 `storage/tests/store2/memoryKind.test.ts` | config-root round trip keeps v1, v2 container, v1 non-array member and unknown keys verbatim; **full `.rtb` carries the field** (moved from T-A9) | GUARD | passes before | mirrors `assistantsKind.test.ts`, real codec |
| T-A9 `drive/tests/rtb/settingsExcludesAssistantMemory.test.ts` (S4; four parts as `settingsExcludesAssistants.test.ts:31-41, 58-117`) | (a) `SETTINGS_FIELDS` omits `utilityMemory`; (b) `EXCLUDED_FIELDS` contains it; (c) records built over a db with notes carry no key or marker and never read the key; (d) the real `allowedDbKeys` (`plugins.svelte.ts:424`) omits it | (a) GUARD, (b) REPRO, (c) GUARD, (d) GUARD | (b): `EXCLUDED_FIELDS` lacks `utilityMemory`; (a), (c), (d) pass before | real settings export; realistic db with notes |
| T-A10 `drive/tests/binExportAssistantMemory.svelte.test.ts` | `.bin` lacks the key; notes named (count, unreadable); unreadable-only named; **v2 container and v1 `{notes: {...}}` named with unreadable 1**; choice/recall-count/suppression-only container not named; decline writes no file | REPRO | `.bin` carries `utilityMemory`; no confirm | real export path, raw-seeded |
| T-A11 `drive/tests/binImportAssistantMemory.svelte.test.ts` | page value kept verbatim and the file's key dropped, **through the whole path (`prepareImport`) and the streamed path (`importStream`)** | REPRO | page notes lost / file key survives, on each path | upstream-shaped `.bin` (no key) and one carrying a key, as `binImportAssistants.svelte.test.ts` builds them |
| T-A12 `drive/tests/binLeaveOut.test.ts`, `setting/dataLeaveOutSheet.test.ts` (extend) | summary entry; sheet text; `leftOutKindLabels` label | NEW-UNIT | n/a | input objects |
| T-A13 localeParity (existing) | 4 keys x 8 locales | GUARD | passes before | locale files |
| T-B1 `utility/tests/memorySources.svelte.test.ts` | bound-only, not-self, tombstoned, unreadable binding, workspace/Utility/read-only/placeholder, era absent/`1`/`2`/`'1'` vs choice, suppression after Continue, inert container | NEW-UNIT | n/a | CS writers (`createConversation`, `appendUserTurn`, `settleAssistantTurn`, `continueCapped`) |
| T-B2 `utility/tests/memoryRecall.test.ts` | audience filter; unknown audience; count cap 8 and stored count; unreadable count reads 8; token caps; rank order; **only the scored prefix is packed (disjoint-vocabulary query gives no items)**; ko/en; delimiter neutralizing; disabled note; `revalidate` drops changed items, and gives `[]` when the assistant is deleting or `memory` is off | NEW-UNIT | n/a | synthetic ko/en notes and turns; no-hit query shares no token with the corpus (`lexical.ts:139-154` fallback) |
| T-B3 `utility/tests/hybridMemorySend.svelte.test.ts` | AS-1 | REPRO | `formated` lacks the block | raw-seeded container (`include`), `memory: true`, CS-written chats |
| T-B4 same | AS-2/AS-3 canaries: other assistant, Utility, workspace source, unbound, unreadable binding, deleted assistant, default set; **bound asking chat with a workspace, memory on: no block, `formated` byte-identical to the same send with memory off** | GUARD | passes before (no recall) | R2-E1 positive control: every canary fixture holds an `include` choice, a readable enabled note and a source chat whose text shares the query vocabulary, and the same send without the excluding condition (T-B3 shape, e.g. no workspace) carries the block; CS-written chats; workspace via `setUtilityWorkspace` |
| T-B5 same | AS-4 | GUARD | passes before | raw-seeded; positive control as T-B4 (the same fixture with `include` and a usable container carries the block) |
| T-B6 `utility/tests/hybridSend.svelte.test.ts` (extend `:167-184`, T3 `:237-247`) | AS-5: byte-identical for Utility, memory off, memory on with no hits (disjoint vocabulary); no `memory` key | GUARD | passes before | existing harness |
| T-B7 hybridMemorySend | AS-6 between sends; **window cases (S3, R2-E2): the `../../../tokenizer` module mock (`tokenizeNum`, as `hybridSend.svelte.test.ts:36`; `estimatePrompt` is module-private, UC:834) fires once, on the first call whose text holds the canary (after recall classified), and (i) calls `deleteConversation(sourceId)`, (ii) disables the recalled note, (iii) calls `setAssistantMemory(id, false)`; each asserts the canary is absent from `formated`** | GUARD | passes before (no recall) | CS writers; whole-list assign as import does; `getModelContextLimit` mocked to a known window (`hybridSend.svelte.test.ts:32-35`) |
| T-B8 hybridMemorySend | AS-9 | GUARD | passes before | compaction mock as in `hybridSend` |
| T-B9 `utility/tests/utilityPrompt.test.ts` (extend) | blank adds nothing; non-blank after the checklist | GUARD (blank) / NEW-UNIT (placement) | blank passes before | direct |
| T-B10 `utility/tests/memoryRpIsolation.svelte.test.ts` | RP canaries never in a Hybrid request; recall leaves RP stores untouched | GUARD | passes before | RP data in real stored shapes |
| T-B11 `utility/tests/memoryBoundary.test.ts` | import scan: runtime imports of memory modules limited to the allowed set; `import type` allowed; no `defaultAssistant`; the **runtime import closure** of `memoryLifecycle.ts` (transitive, type-only excluded; R2-E7) contains neither `assistantLifecycle` nor UC; importers limited to `process/utility/**`, backup/import files, `bootstrap.ts` | GUARD (structural) | n/a before | source import scan |
| T-B12 `utility/tests/advertisedFor.test.ts` (extend; E15) | a workspace-free Hybrid run, even with a `folder`, `scripts` and `servers` passed, advertises no `WORKSPACE_URL`, `FOLDER_URL`, script or server tool | GUARD | passes before | direct |
| T-B13 hybridMemorySend (E8) | `recallMemory` throws: the turn settles normally, `console.error` called, `formated` byte-identical to memory off | GUARD | passes before (no recall) | module spy throwing |

## Mutants to kill

| ID | Mutation | Must fail |
|---|---|---|
| MA1 | note `v !== 1` readable | T-A1 |
| MA2 | writer filters unreadable entries | T-A2 |
| MA3 | cap check removed | T-A2 |
| MA4 | `remove` no-op | T-A4 |
| MA5 | `remove` drops every assistant's notes | T-A4 |
| MA6 | `registerAssistantMemoryDeleteStep()` call removed from `loadData` | T-A5 |
| MA7 | `invalidate` throws on the second call | T-A4 retry |
| MA8 | duplicate copies notes | T-A6 |
| MA9 | `EXCLUDED_BY_NAME` entry removed | T-A9 (b) |
| MA10 | `.bin` delete line removed | T-A10 |
| MA11 | confirm skipped when only unreadable notes | T-A10, T-A12 |
| MA12 | import overlay restore removed | T-A11 |
| MA13 | import overlay delete removed | T-A11 |
| MA14 | enable without asking when absent | T-A3 |
| MA15 | unreadable choice overwritten | T-A3 |
| MA16 | dismiss still enables | T-A3 |
| MA17 | choice per assistant | T-A3 |
| MA18 | dismiss stores `exclude` | T-A3 |
| MA19 | confirm for a choice/recall-count/suppression-only container | T-A10 |
| MA20 | evict oldest at cap | T-A2 |
| MA21 | v2 container rewritten as v1 | T-A2, T-A8 |
| MA22 | v1 non-array `notes` treated as empty (writer assigns `[new]`) | T-A1, T-A2 |
| MA23 | `memoryLeftOut` counts 0 for a v1 non-array member | T-A10 |
| MA24 | writer rewrites an unreadable `recallCount` to 8 | T-A2 |
| MA25 | LegacyChoice `v` check removed | T-A1, T-A3 |
| MA26 | enable does not re-check the choice after `ask` (second answer overwrites) | T-A3 |
| MA27 | `remove` keeps unreadable notes carrying the id | T-A4 |
| MA28 | `removeAssistantMemory` checks `assistantAcceptsWork` | T-A4, T-A2 |
| MA29 | memory registered before grants in `loadData` | T-A5 (existing B1 (f)); semantically harmless, since the registry sorts by order |
| MA30 | cap checked on a shrinking write (`removeAssistantMemory` or `deleteNote` refused over cap) | T-A2, T-A4 |
| MA31 | post-ask re-check skips the `unreadable`/`container` refusal | T-A3 |
| MA32 | `describe` gives the readable count when an unreadable note carries the id | T-A4 |
| MB1 | binding not checked | T-B4, T-B1 |
| MB2 | `unreadable` binding as bound | T-B1, T-B4 |
| MB3 | unbound falls back to `defaultAssistant()` | T-B4, T-B11 |
| MB4 | absent choice as include | T-B5, T-B1 |
| MB5 | unreadable choice as include | T-B5 |
| MB6 | unknown era value as known | T-B1 |
| MB7 | mode check removed | T-B6 |
| MB8 | empty block emits a message | T-B6, T-B9 |
| MB9 | `memoryVaries` omitted | T-B8 |
| MB10 | block in the compaction trigger | T-B8 |
| MB11 | block kept over window | T-B8 |
| MB12 | block in the compaction prompt | T-B8 |
| MB13 | suppression keyed on turn id | T-B1, T-B7 |
| MB14 | classification or index cached across sends | T-B7 |
| MB15a | UC `revalidate` call removed | T-B7 window (i), (ii) |
| MB15b | `revalidate` body a no-op | T-B2 |
| MB16 | asking conversation included | T-B1 |
| MB17 | classifier bypassed | T-B4, T-B1 |
| MB18 | `memory` flag ignored | T-B4 |
| MB19 | count cap not applied | T-B2 |
| MB20 | delimiter neutralizing removed | T-B2 |
| MB21 | disabled note recalled | T-B2 |
| MB22 | corpus adds RP chat text | T-B10, T-B11 |
| MB23 | block as a request key | T-B6 |
| MB24 | inert container recalls era chats | T-B5, T-B1 |
| MB25 | `workspaceId === null` term removed from `memoryScopeFor` | T-B4 (workspace asking chat) |
| MB26 | packer takes unscored units | T-B6 (no hits), T-B2 |
| MB27 | try/catch around `recallMemory` removed | T-B13 |
| MB28 | `revalidate` ignores the live `memory` flag | T-B7 window (iii), T-B2 |

## Risks and trade-offs

- Dormant until B1c and an assistant UI (F1, F6).
- Fail-closed legacy rule: before D2-1, `exclude` means notes-only recall.
- A `.bin` round trip drops the choice, so the user is asked again (accepted, MC-13263).
- Lexical recall misses paraphrase.
- The per-send index build costs CPU on every Hybrid send with memory on, unmeasured on Note 9 (soft target, F7). Gate 1 judged the cached index nearly as costly, because D0 changes with every new turn or switch and `reconcile` then rebuilds (`chatIndex.ts:101-123`).
- Config-root growth is bounded by 256 KiB.
- Workspace chats get no personal memory until M1-W (S1). That is the fail-closed reading of MC-12897 item 2.
- E12: an assistant reply that restates recalled text is itself a source in its own chat. Deleting or suppressing the original does not remove the restatement. A known limitation; the user can delete or suppress that chat or turn too.
- E16: the block sits before the turns and varies per send, so a long chat loses provider prompt-prefix caching after the system/summary/checklist head. It is kept there because mid-chat system messages are converted per provider (`claudeMidSystem.ts:74-93`, `request.ts:558-573`, `google.ts:66,120`). Moving the block would change provider-specific request shapes without guards (F11).
- A recall failure sends without memory with no user-facing error (MC-13268); it is logged only.

## Premises

| # | Premise | Status | Source (0684680ae unless noted) |
|---|---|---|---|
| 1 | Classifier API and predicate | REOPENED | `memoryEligibility.ts:1-69` |
| 2 | Classifier has no production caller | INHERITED FROM SIZING | packet Q1 |
| 3 | `memory` flag: no writer/consumer; duplicate copies it | REOPENED | `assistantModel.ts:11,28,74`; `assistantStore.ts:112-138` |
| 4 | No assistant management UI | REOPENED | grep (Gate 1 confirmed) |
| 5 | Unbound/unreadable open with `assistantId === null`; binding locked | REOPENED | UC:2182-2184, 402-414; CM:104-119 |
| 6 | Delete registry is the leaf `assistantDeleteSteps.ts`; `deleteAssistant` marks deleting, stops the run, runs every `invalidate`, then awaits each `remove`; band 200 reserved for memory | REOPENED (S2) | `assistantDeleteSteps.ts:1-47`; `assistantLifecycle.ts:16-31, 99-161` |
| 7 | Config root holds unlisted fields | REOPENED | `codec/bodies.ts:13-16` |
| 8 | Effect 6a deep-reads every top-level key | REOPENED | `dbChangeEffects.svelte.ts:323-342` |
| 9 | Backup touch points | REOPENED | `settingsFields.ts:5-10,183-187,218,234`; `backuplocal.ts:410,913,1287,1367,1396`; `binLeaveOut.ts:20-138`; `importTree.ts:98-114,288-339,465,483`; `importStream.ts:67,189`; `storeImport.ts:825-832,917-918,967,1007`; `dataLeaveOutSheet.ts:116-118,140-160` |
| 10 | en precedent keys | REOPENED | `en.ts:415,434,4899` |
| 11 | Prompt assembly, compaction, `lastPrompt`, request, run catch | REOPENED | `utilityPrompt.ts:18-79`; UC:1591,1635-1655,1710-1790,1812-1818 |
| 12 | Workspace-free runs have only pure and checklist tools | REOPENED | `advertisedFor.ts:34-45` |
| 13 | Continue re-id; synchronous deletes; readable list | REOPENED | CS:65-93, 432-495 |
| 14 | ChroMemory pure API; `rank` appends unscored units; `rareTerms` fallback; `pack.ts` fixed header; type-only imports | REOPENED | `chatIndex.ts:154-187`; `lexical.ts:139-154`; `records.ts:1,43-67`; `pack.ts:4`; `dense.ts:4` |
| 15 | T3 key regex | REOPENED | `hybridSend.svelte.test.ts:237-247` |
| 16 | Init registration site: `bootstrap.ts loadData`, try/catch, idempotent register; boot test harness reads the registry | REOPENED (S2) | `bootstrap.ts:15,107-114`; `folderGrants.ts:5-6,380-407`; `bootstrap.folderGrants.test.ts:177-205,396-400` |
| 17 | Config root hard unit 4 MiB; Korean tokenization; B1.0 numbers | INHERITED FROM SIZING | MEMQC 1, 2; CAMPAIGN-MAP:119 |
| 18 | RP story memory per chat; no path to Hybrid | INHERITED FROM SIZING | reconciliation row 6 |
| 19 | QA-6a/6b; SR-24 budgets are design choices | REOPENED | `SPEC-RECONCILIATION.md:252-257` |
| 20 | Maintainer answers | REOPENED | `Agents/mc/b1design.md` MC-13260 to MC-13269 |
| 21 | Hybrid chat may hold both an assistant and a workspace; `prepareSend` reads both | INHERITED FROM GATE 1 (S1 evidence), lines re-read | UC:1118, 1128-1129, 1147-1148 |
| 22 | Settings-only `.rtb` is an allowlist; precedent test four parts | REOPENED (S4) | `settingsFields.ts:5-10,183-187`; `settingsExcludesAssistants.test.ts:26-45` |
| 23 | `removeAssistantRecord` removes unreadable entries carrying the id | REOPENED (E10) | `assistantStore.ts:160-174` |
| 24 | Mid-chat system messages converted per provider | REOPENED (grep only; E16 reasoning) | `claudeMidSystem.ts:74-93`; `request.ts:558-573`; `google.ts:66,120` |
| 25 | `assistantAcceptsWork` lives in `assistantModel.ts` (no Utility graph) | REOPENED | `assistantModel.ts:21,115`; `folderGrants.ts:6` |
| 26 | `estimatePrompt` is module-private, loads `tokenizeNum` dynamically; window estimate only when `contextWindow !== undefined`; harness mocks tokenizer and context limit | REOPENED (R2-E2) | UC:834-846, 1714-1724; `hybridSend.svelte.test.ts:32-36` |

## Open items

1. RESOLVED: the Orchestrator read the issue #2257 body. Its scope (B1a/B1b, classifier with assistant scoping, workspace-chat exclusion against MC-12897(2) handled as ineligible plus the M1-W follow-up) matches section 1 and MC-13264.
2. RESOLVED: E8 by MC-13268 (recall failure sends without memory, logged, no user-facing error); E10 by MC-13267 (delete removes unreadable notes carrying the id; the confirm says "its memory notes" without a count when any are unreadable, which also settles R2-E4).
3. RESOLVED: E11 by MC-13269 (`.bin` drops suppressions silently).
4. Open, non-blocking (design defaults, no product question): caps, block budget (1,024 tokens, 384 per item) and recall-count bounds (1..32) are design defaults (MC-13265, QA-7).

Artifacts: this plan (to be committed as `Agents/stages/2257/PLAN.md`) and `Agents/stages/2257/SIZING.md`; drafts at `%TEMP%\b1design\`. No repository writes, no state-changing commands, no tests run. Read-only commands: `git rev-parse`, `git status --short`, `git diff --stat bc637622b 0684680ae -- src`, Select-String/Get-Content over the cited files.

## Revision log (Gate 1 round 1)

Finding dispositions. Each finding maps to its change.

| Finding | Disposition | Change |
|---|---|---|
| S1 workspace gate | ADDRESSED | `workspaceId === null` in `memoryScopeFor` (section 2 B1b item 5, section 4, section 6); I3a; AS-3; T-B4 workspace canary; MB25; F3 |
| S2 registration site | ADDRESSED | `memoryLifecycle.ts` imports only the leaf registry and model/store; idempotent `registerAssistantMemoryDeleteStep()` called from `loadData` after grants in its own try/catch (B1a item 4); T-A5 through the real boot (REPRO, `['grants:100','memory:200']`); MA6, MA29; cycle risk line and old Open item 2 dropped; premises 6 and 16 rebased; base 0684680ae |
| S3 revalidate window | ADDRESSED | T-B7 window cases (i)-(iii) fired from the tokenizer mock (hook point refined in round 2, R2-E2); MB15 split into MB15a (T-B7) and MB15b (T-B2); I14 |
| S4 T-A9 | ADDRESSED | T-A9 = four parts (a) GUARD, (b) REPRO, (c) GUARD, (d) GUARD; MA9 killed by (b); "full keeps it" moved to T-A8 |
| S5 member shapes | ADDRESSED | `inert` state includes v1 non-array `notes`/`suppressed`; unreadable `recallCount` reads 8, never rewritten (section 3); T-A1, T-A2, T-A8, T-A10 cases; MA22, MA23, MA24 |
| E1 | ADDRESSED | `removeAssistantMemory` and `setLegacyChoice` exempt from `assistantAcceptsWork`; T-A2 case; MA28 |
| E2 | ADDRESSED | four en keys, ui-copy skill; "sixteen" docs at `backuplocal.ts:913` and `:1367` |
| E3 | ADDRESSED | packer takes the `scored` prefix only; disjoint-vocabulary fixture; MB26 |
| E4 | ADDRESSED | T-B11 allows `import type`; section 6 |
| E5 | ADDRESSED | `MARKER_ERA_KEY = 'markerEra'`, known value exactly `1`; T-B1 values |
| E6 | ADDRESSED | LegacyChoice needs `v === 1`; MA25 |
| E7 | ADDRESSED | re-read after `ask`, one synchronous write step, first stored answer wins; T-A3 concurrency case; MA26 |
| E8 | ADDRESSED; ruled by MC-13268 | recall try/catch, `console.error`, send without memory; T-B13; MB27 |
| E9 | ADDRESSED | `revalidate` re-checks `assistantAcceptsWork` and live `memory === true`; T-B7 (iii), T-B2; MB28 |
| E10 | ADDRESSED; ruled by MC-13267 | `remove` drops unreadable notes/suppressions whose `assistantId` is the id; T-A4; MA27 |
| E11 | ADDRESSED; ruled by MC-13269 | section 3 and B1a item 6 cite MC-13269 |
| E12 | ADDRESSED | Risks entry |
| E13 | ADDRESSED | B1a 530-760 (sum 541-761), B1b 300-490; SIZING table updated |
| E14 | ADDRESSED | Picks `importTree.ts:289`, `:465`; T-A11 covers `prepareImport` and `importStream` |
| E15 | ADDRESSED | T-B12 guard in `advertisedFor.test.ts` |
| E16 | REBUTTED (advisory; placement kept) | Source: mid-chat system messages are reshaped per provider (`claudeMidSystem.ts:74-93`, `request.ts:558-573`, `google.ts:66,120`); the head position follows the checklist precedent (`utilityPrompt.ts:28-31`). Cost recorded in Risks; F11 measures it. Round 2: ACCEPTED. |
| E17 | ADDRESSED | T-A4 is NEW-UNIT; the reproducer for registration is T-A5 through `loadData` |
| Simpler path (advisory) | ADDRESSED (adopted) | per-send `ChatUnitIndex`, no module Map; `invalidate` is a no-op; stale-RAM risk removed; MB14 covers caching; F7 notes a cache would need its own design |

## Revision log (Gate 1 round 2)

Gate 1 round 2 (opus-reviewer) returned [EDITORIAL]: S1-S5 resolved, no regressions. Each item maps to its change below.

| Finding | Disposition | Change |
|---|---|---|
| R2-E1 canary positive control | ADDRESSED | T-B4 and T-B5 fixtures hold an `include` choice, a readable note and a source sharing the query vocabulary; the same send without the excluding condition carries the block |
| R2-E2 T-B7 hook point | ADDRESSED | the mutation fires from the `tokenizer` module mock (`tokenizeNum`), on the first call holding the canary; `getModelContextLimit` mocked to a known window; UC's `countTokens` for recall is built on `estimatePrompt` (B1b item 5); premise 26 |
| R2-E3 T-A5 reads the registry after boot | ADDRESSED | (a) reads `assistantDeleteStepsInOrder()` imported after `bootOnce()` in the same module epoch, REPRO; (b) throwing registration NEW-UNIT; B1 (f) unedited; MA29 noted harmless |
| R2-E4 delete confirm vs unreadable removal | ADDRESSED; ruled by MC-13267 | `describe` no-count form when any unreadable entry carries the id; locale key takes a no-count form; T-A4 cases; MA32 |
| R2-E5 post-ask branch | ADDRESSED | post-ask re-check refuses `deleting`/`container`/`unreadable` as before the ask; `setLegacyChoice` refuses over unreadable/inert; T-A2 and T-A3 cases; MA31 |
| R2-E6 caps on shrinking writes | ADDRESSED | caps checked only by adding or growing writes (B1a item 2, section 3); over-cap container cases in T-A2 and T-A4; MA30 |
| R2-E7 transitive import scan | ADDRESSED | T-B11 scans the runtime import closure of `memoryLifecycle.ts`, with type-only imports excluded |
| Maintainer rulings | ADDRESSED | MC-13267, MC-13268 and MC-13269 added to section 8; Open items 1-3 resolved; premise 20 widened |