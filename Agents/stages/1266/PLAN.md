
# #1266 (T3) plan v4: Utility/Hybrid conversation persistence, history, limits, compaction, token cap, usage display

Designer revision 4, 2026-12-04. Base: worktree `1266-plan` at 215978d8f (origin/main, includes #1264). Worktree status: only the untracked plan and MC files. `git diff --stat f53034f77 215978d8f -- src/ts src/lib src/lang/en.ts` (executed) lists 9 files: `utilityConversation.svelte.ts`, `UtilityScreen.svelte`, `toolLoop.ts`, `en.ts`, `ToolApprovalPrompt.svelte` and four tests. No storage, drive or format file changed, so every storage line number below holds at both commits. Inputs: v3 (`Agents/stages/1266/PLAN.md`), Gate 1 round 2 (`%TEMP%/risu-b715/reports/1266-gate1-opus-r2.md`: [REJECT], R2-1 to R2-3 SUBSTANTIVE, R2-E1 to R2-E9 EDITORIAL), and the binding rulings `Agents/mc/1266-plan.md` (MC-7200..7208). v4 is self-contained. Paths are under `src/ts/` unless noted. Nothing was executed except read-only git. Every reproducer is DESIGNED, NOT DEMONSTRATED.

## Summary
- Route unchanged: a store2 kind, `req` token `utility-conversations`. Manifest `fixed.utilityConversations[]` -> type 31 page -> type 32 record leaf + type 33 turn-chunk leaves. The limits live in one config-root field.
- R2-1 (#1264 drift): Continue on a capped turn becomes writer mutation 14. It checks the resend first, then removes the capped pair and appends the resent user turn in one assignment. Removing a tail moves no earlier chunk boundary. `capped` is an open string on Turn.
- R2-2: unknown fields travel on the record (nested values included), on each turn and on each step. Top-level fields of the page body, page entry and chunk body are writer-owned and derived-only, as in the chat precedent. A boot -> pass -> pass -> `.bin` import test pins this.
- R2-3 / MC-7208: conversation leaves get a new `kept` boot role. A damaged record or chunk asks no boot question: it becomes a placeholder and the History footer names it. A full `.rtb` export leaves an unreadable conversation out, and a confirm naming it appears before the export starts. The restore drops that conversation's whole entry. GC and `.bin` import keep the key. No "empty" wording.
- Carried from v3: F1-F5 mechanisms (traced RESOLVED by round 2), the backstop and per-unit bounds, the tiers, the limits model and the behaviours.
- Open: Q7 only (wording, S2 strings). Reconciliations R1-R5, R7-R10 go to the Orchestrator. MC-7208 supersedes R6.
- Tier 2. Critical contracts: format, GC reachability, boot roles, dirty tracking, backup omission (`.bin` and `.rtb`). S1 and the S2 writer go to opus-reviewer. The format freezes at the first install of an S2-writer build on a live-data device.
- Reject streak: 2. A third substantive [REJECT] triggers advisor escalation before a fourth revision.

## Requirements and scope
Requirements: MC-7200..7208; MC-350, MC-774, MC-223, MC-175, MC-3336, MC-3374, MC-3377, MC-3378, MC-685, MC-3076 (late-omission precedent); MC-934 Q6/Q7/Q10. MC-7200 supersedes MC-933 decision 3 for Utility.
Non-goals:
- Iris storage (MC-6896).
- The Hybrid engine: T3 stores `mode` and carries record, turn and step extras.
- Compaction inside a run.
- #1265 grants and audit.
- #1267 workspace config and library.
- Rename, search, trash (MC-3377).
- A Node UI (MC-3370). The kind is still carried on Node.
- Opening an unreadable conversation, and any "Remove unreadable" action (MC-7208).
Token cap: per conversation only (MC-7206). An absent `cap.tokens` reads as 500000. It is editable, and 0 turns it off.

## Approach and stages
### Persistence route (INHERITED FROM SIZING, unchanged since v3)
Store2 gives:
- the GC and `.rtb` closure from one table (`format/refsOf.ts:36-77`);
- the too-new rule (`format/versions.ts:4-12,26-43`);
- "newer" for an older `.rtb` reader (`drive/rtb/refsFingerprint.ts:19-27`);
- boot roles (`treeBytes.ts:111-124`);
- the fast-forward park (`fastForward/prepare.ts:1071-1075`).
The Iris side store has none of these.

### Structure (REOPENED v3, unchanged)
- Pages exist because:
  - the manifest forbids an unbounded per-item list (`codec/manifest.ts:5-10`);
  - the count limit can be off (MC-7204);
  - a per-conversation parent would be read by every tree read (`tree.ts:14-31`).
  - The page follows the shard pattern (`refsOf.ts:58-65`).
- Types (versions.ts): 31 `utilityConversationPage`, 32 `utilityConversationRecord`, 33 `utilityTurnChunk`. `REQ_CONVERSATIONS = 'utility-conversations'` goes into KNOWN_REQ. The writer adds the token whenever the manifest names a page and never lowers it (`versions.ts:32-35`).
- Manifest `fixed.utilityConversations?: Ref[]`: written only when non-empty, read as none when absent. It is added to `KNOWN_FIELDS.manifestFixed` (`format/schema.ts:86`), so `carryManifest` cannot bring a deleted list back (R2-E2; `schema.ts:171-180`, `codec/manifest.ts:52-53`, INHERITED from the gate).
- REFS rows: `{type: 2, path: 'fixed.utilityConversations[]'}`, `{type: 31, path: 'conversations[].record'}`, `{type: 31, path: 'conversations[].chunks[]'}`. Each `chunks[]` element is a ChunkRef 4-tuple, as in `entries[].chats[].chunks[]` (`refsOf.ts:64,95-123`). No existing path starts `conversations[]`, so paths stay unique (`recoveryPick.ts:45-49`).
- Boot roles (`treeBytes.ts`, REOPENED v4):
  - Page: `fixed`, like a shard. A damaged page gives `structure` (recovery route), and GC refuses with `closure-not-ok` (`gc/mark.ts:26-30`).
  - Record and chunk: the new `kept` role (see "Keeping unreadable conversations").
  - Chunk: `count: 33` in `Wanted`, so the ChunkRef count is checked against `turns.length`.
- Chunk split (writer parameter): `sealChunks(turns, CONVERSATION_CHUNK_CAP_BYTES = 128 KiB)` (`codec/chat.ts:89-106`).
  - A chunk is sealed before the turn that would take its canonical list over the cap. A larger turn gets a chunk of its own.
  - Boundaries depend only on earlier turns. An append rewrites the last chunk (or adds one).
  - Removing a tail (Continue, mutation 14) rewrites only the chunk or chunks that held the removed turns: each becomes its own prefix or disappears. No earlier boundary moves.
- Page split (writer parameter): pages are in creation order. A page closes at PAGE_ENTRIES = 64 or before an entry that would take it past PAGE_CAP_BYTES = 256 KiB. A larger entry gets a page of its own. Membership is greedy, not sticky: an entry whose growth crosses PAGE_CAP_BYTES re-flows the later pages. This costs rewrites, not correctness (R2-E4). Deleting conversation k rewrites the pages from k's page on.
- Pages are emitted with `putParent`, so the scoped plan rewrites them over the final child Refs (`scoped.ts:598-640`, INHERITED from the gate; R2-E7).
- Identities are in-memory reuse handles, never persisted: page `ucp:<index>`, record `uc:<id>`, chunk family `uct:<id>:` with index k through `putReusing` (`codec/split.ts:468-474`, `codec/reuse.ts:225-229`).
- Reader order: pages in manifest order, entries in page order, chunks in list order. It assumes no split rule, cap, page size or unit size. It accepts an empty page. A repeated id makes the second and later entries placeholders with `cause: 'duplicate'`.

### Carry levels (R2-2, option (b))
- Carried: unknown fields on the record, including the nested values of `compaction`, `cap` and `usage` entries; on each turn; on each step. They live on the in-memory record, turn and step objects, so every path keeps them, including the `.bin` import that copies the page's conversations by value.
- Writer-owned and derived-only: the top-level fields of the page body, the page entry and the chunk body.
  - The reader accepts and ignores unknown fields there and never rejects a unit for them.
  - A writer writes only `v`, `conversations`, `id`, `record`, `chunks` and `turns`, and drops anything else when it rewrites the unit. This matches chat chunks: their extras are parsed (`schema.ts:520-533`) but never carried (`codec/chat.ts`). INHERITED from the gate.
  - A later build may put only data derivable from the record and turns there. Example: entry `title`, `updatedAt` or `mode` for a lazy History, which a later reader treats as absent when missing.
  - This rule goes into the `types.ts` doc comment of `ConversationPage`, `ConversationEntry` and `ConversationChunk`.
- A placeholder's `storedEntry` is copied verbatim, so its entry fields survive as they are.

### Reading tiers
- Runnable: the build knows the `mode` (`'utility'` only). Every turn has a string `id`, a `role` in {user, assistant} and a string `content`. `state` is absent or one of done/stopped/failed. The record's `req` is absent or holds only known tokens (none in this build).
- Read-only ("needs a newer version", MC-7206), any one of:
  - an unknown `mode` (including `'hybrid'`);
  - an unknown role or state;
  - non-string content (shown as "(this turn cannot be shown)");
  - an unknown `req` token;
  - a turn without a string `id` (a foreign or edited body; R2-E6).
  - Read-only conversations are listed, counted, left byte-identical, and removed by Delete one or Delete all.
- Unreadable (structural only): a record or chunk that fails its frame, CRC or Ref, or its schema (`turns` not a list of objects, record not an object with `v` 1), or a ChunkRef count mismatch. Such a conversation becomes a placeholder (MC-7208). A body `v` above 1 is too-new for the whole store (`versions.ts:4-7`), never a tier.
- `capped` (R2-1): an open string. `'rounds'` and `'errors'` offer Continue on a failed last assistant turn. Any other value shows the turn as failed with no Continue. The conversation stays runnable.
- S3/S4 fields (`compaction`, `lastPrompt`, `usage`, `cap`) are parsed leniently. An uninterpretable value reads as absent and is carried unchanged.
- A `compaction.through` that names no stored turn reads as no compaction (R2-E6).
- Nothing is materialised: absent means default (advisor DO NOT).

### Keeping unreadable conversations (F1 + MC-7208)
1. Boot role `kept` (`treeBytes.ts`, beside `leaf` and `dropped` at `:111-117,546-577`).
   - `Role` gains `{kind: 'kept', flag: (key, why) => KeptUnit}`, with `KeptUnit = {kind: 'utility-conversation', id, part: 'record'|'chunk', key, why}`.
   - A missing or damaged unit of that role goes into `findings.kept`, and its bytes leave the source, as for `leaf`. The read stays `ok` and returns `kept?: readonly KeptUnit[]`.
   - `kept` joins the recheck condition at `:402`, so a moved `current` is `moved`, never damage.
   - No `FlaggedLeaf` kind is added. `flagged` stays empty for conversation units, so `bootDispatch` never calls `confirmFlaggedOpen` for them (`:330-341`). The flagged-open text ("parts listed below are empty", `en.ts:5663-5667`) never mentions a conversation.
2. Placeholder (`bootDispatch.ts:313-322`). `assembleDatabase` gets `placeholderConversations: ReadonlySet<id>`, built from `read.kept`. No leaf fallback is created for them.
   - `assembleUtilityConversations` gives such a conversation as `{id, storedEntry, title?, cause: 'damaged'}`. `storedEntry` is a verbatim copy of its page entry. `title` is set when the record reads (a damaged chunk only).
   - A repeated id gives `cause: 'duplicate'`.
   - Placeholders are named in the History footer, excluded from the count and totals, left by Delete all, never sent and never mutated by the writer.
   - The page's `fixed` role and the `archiveCharacters` first-boot path (`:348`) are unaffected.
3. Registration (`previousOfTree.ts:189-213`). Pages register through `registerBody`. Units of readable entries register under `uc:<id>` and `uct:<id>:<k>`, first occurrence of an id only (R2-E1). Placeholder units are not registered. v3's `objects.conversationEntries` is dropped, because entry extras are writer-owned.
4. Encoder carry (`emitUtilityConversations`, pattern `split.ts:852-917`).
   - A placeholder emits its `storedEntry` verbatim. Every unit it names goes into `encoder.carried`, always taken from the `storedEntry` Refs (the `storedWorkspaceFileOf` pattern), never from `previous.units` by identity (R2-E1).
   - Its Refs are never replaced, and no load-error turn is written.
   - Normal placeholders never push `skippedItems`, so `frontVerdictOf` stays clean (`saveEncoder.ts:766-777`; R2-E8). Only a `storedEntry` whose Refs are not well-formed unit keys (an in-memory fault) is left out and reported there with `saved: false`.
5. GC: leaves are live by their page's Ref, without being read (`gc/mark.ts:188-194`). The carried page keeps naming the kept key, so it survives every pass.
6. `.bin` import (no previous). `withStoredConversationRefs` (pattern `storeImport.ts:650-699`) replaces each placeholder's `storedEntry` with the entry for the same id in the base manifest. The encoder refuses a placeholder the base no longer names. A read problem returns the list unchanged.
7. Full `.rtb` export (MC-7208; REOPENED `rtb/exportClosure.ts`, `rows.ts`, `unitCheck.ts`, `restoreBuild.ts`, `closureVerify.ts`, `drive/rtbExport.ts`, `drive/exportKeys.ts`):
   - Rows. `rows.ts` gains `CONVERSATION_ROWS = ['31:conversations[].record', '31:conversations[].chunks[]']` and `OMITTABLE_ROWS = [...O3_ROWS, ...CONVERSATION_ROWS]`. `O3_ROWS` keeps its meaning (boot drop positions) and its value, so `rtbExportClosure.test.ts:102` still holds.
   - Export walk (`exportClosure.ts`):
     - The `o3` set at `:163` becomes `OMITTABLE_ROWS`. A damaged or missing record or chunk at those rows is left out and named in `omitted` (`{kind: 'unit', reason: 'damaged', row}`) instead of failing at `:270-276`.
     - `countsOf` (`:120-132`) adds the page's ChunkRef counts, so a count mismatch is damage.
     - Too-new still fails, and the commit-key recheck before returning omissions (`:371-373`) is unchanged.
     - Readable units of the same conversation travel in the file. The restore drops them with the entry.
     - The file format is unchanged: `omitted` entries keep the existing shape and reason.
   - Restore (`restoreBuild.ts`):
     - The `allO3` checks (`:189`) use `OMITTABLE_ROWS`.
     - `withoutOmitted` (`:156-168`) gets a type-31 rule: drop every entry whose `record[0]` or any `chunks[i][0]` is omitted. `dropOmitted` would throw on the single `record` Ref (`:129-131`), and dropping one chunk Ref would silently shorten a conversation.
     - Readable siblings of a dropped entry are written unreferenced and later collected by GC. A page this empties stays as an empty page, which the reader accepts and the next pass removes.
   - Closure check: `closureVerify.ts:56` uses `OMITTABLE_ROWS`. Type 33 becomes counted (`isCounted`, the page's count edges), and `unitCheck.classifyRtbUnitAlone` (`:120-122`) reports `items = turns.length` for 33.
   - Warning before the export starts (`drive/rtbExport.ts:222-227`):
     - `RtbExportDeps` gains a required `conversations: RtbExportConversations | null`, required for the same reason as `keys` (`:109-114`).
     - New `drive/exportConversations.ts` holds `unreadable(): string[]`, the placeholders with `cause: 'damaged'` (title, or "Untitled conversation"). It also holds `confirm(session, names)`, which uses `confirmDuringExport` + `alertConfirm` as `confirmExportKeys` does (`exportKeys.ts:79-82`).
     - It is asked right after the key confirm and before the seal derivation and the writer. Decline returns `{status: 'declined', cause: 'incomplete-data-declined'}`, so nothing is written. With nothing to name, nothing is asked.
     - `liveRtbExportDeps` (`:440-486`) wires the live version. `rtbFixtures.ts` and `rtbExportKeys.test.ts` pass `null`.
   - A conversation that is damaged only after boot is not in the confirm. It is left out by the same walk rule and named in the saved report's existing omitted-units notice (`operationEnd.ts:157-163`: `permitted-partial`). Precedent: `keysLeftOutLate` (MC-3076). See R9.
   - Duplicate-id placeholders have readable units and travel in the file, so the confirm does not name them.
   - Settings-only export is unchanged (both fields excluded).
8. The page may stay `fixed`. It holds entries of about 150 B plus about 55 B per chunk. Its damage is shard-class and takes the recovery route, where the earlier candidate holds the earlier page.

### F2: the backstop bounds every unit (unchanged since v3)
The constants live in `conversationModel.ts` and are writer parameters. No reader, schema check or import rejects a unit for its size (MC-350).
- HARD_UNIT_BYTES = 4 MiB; HARD_TURN_BYTES = HARD_UNIT_BYTES - 64 KiB; HARD_SUMMARY_BYTES = HARD_TURN_BYTES.
- Grounds: a store2 unit is one conditional body on Node (`store/nodeHttpStore.ts:1328-1330,1359`), up to 100 MiB (`server/node/bodyLimit.cjs:5`). E2 (the Tauri single-write ceiling) gates only the constant.
- The backstop cannot be turned off: a 413 is `Store2PayloadTooLargeError` (`backend/node.ts:59-63`), which stops the save loop (`saveLoop.ts:742-743`).

Turn rule: `bytes(turn) = utf8Length(canonicalJson(turn))` (`chat.ts:74-81`). Budget = `min(turnBytes if on, HARD_TURN_BYTES)`.
- User turn over budget: refused before any request, input kept, no record. With the limit on this is MC-7207a. Over the hard ceiling with the limit off: "This message is too long to save; shorten it" (R2).
- Assistant turn, built in this order:
  1. Steps: at most STEPS_MAX = 100, the rest counted in `stepsOmitted`. `name` <= 128 cp, `summary` <= 123 cp (X7), `outcome` <= 32 cp, `via` <= 16 cp. So one step is at most about 1.8 KiB.
  2. Error: scrubbed, then cut to ERROR_MAX_BYTES = 2 KiB encoded. This is a constant.
  3. Content last: the longest code-point prefix within budget.
  4. Still over budget: drop steps from the end, then shorten the error. A turn with no content, steps or error is under 1 KiB, and the smallest turn limit is 16 KiB, so this ends.
  - Any cut sets `truncated: true` ("saved copy shortened").
- Summary over `summaryBytes` or HARD_SUMMARY_BYTES is a compaction failure, never a cut.

Per-unit bounds (A16):
| unit | bound | how |
|---|---|---|
| chunk (33) | <= HARD_TURN_BYTES + about 20 B | a chunk over the 128 KiB cap holds exactly one turn |
| record (32) | <= HARD_SUMMARY_BYTES + about 40 KiB | own fields are cut (title 80 cp, preset name 128 cp, modelKey 256 cp, usage 16+1 entries). Extras from a newer writer are bounded by that writer |
| page (31) | <= max(PAGE_CAP_BYTES, ENTRY_MAX_BYTES) + about 1 KiB, about 1 MiB | page split plus the entry guard below |
| manifest share | <= MAX_PAGES x about 50 B, about 200 KiB | MAX_PAGES = 4096. A new conversation that would need page 4097 runs unsaved with the not-saved note (R5) |

- Entry guard: before a send, the writer refuses an append whose entry would exceed ENTRY_MAX_BYTES = 1 MiB. Text: "This conversation has reached the largest size this app can save; start New" (R5).
- Reaching the guard takes about 19000 ChunkRefs. Small chunks occur only when a small turn is sealed alone before an oversize one (`chat.ts:96-99`), so at least about half of those chunks hold a turn over 128 KiB. That is at least about 9500 such turns, about 1.2 GiB, in one conversation (R2-E3).
- With every limit off, the remaining bound is residency in `DBState` (MC-7204). T22 measures it.

### Limits model (S1, `process/utility/conversations/conversationLimits.ts`; unchanged)
- Stored shape: `utilityHistoryLimits?: {count?, turnBytes?, summaryBytes?, conversationBytes?, totalBytes?, ...unknown}`. Integers, no `v` (X1).
- `readUtilityLimits(db)` is the only reader. Absent: the default (200; 262144; 65536; 4194304; 104857600). 0 = off. A negative, non-integer, non-finite or non-number value reads as the default. A positive value is clamped to [MIN, MAX]:
  - MIN: count 1, turn 16 KiB, summary 1 KiB, conversation 64 KiB, total 1 MiB.
  - MAX: count 100000, turn HARD_TURN_BYTES, summary HARD_SUMMARY_BYTES, the totals MAX_SAFE_INTEGER.
  - A non-object reads as all defaults. A read never writes.
- `writeUtilityLimit(key, value)` spreads the stored object and replaces one key. It refuses a value outside [MIN, MAX] other than 0 with `limit-out-of-range`, assigns a new `DBState.db` value, then calls `requestSaveNow()`.
- Lowering or turning on a limit deletes and rewrites nothing.

### Stages
S1 -> S2 -> S3 -> S4 (S3 and S4 both edit `sendUtility`).
- S1: format, codec, the `kept` role, placeholders, import, `.bin` and `.rtb` backup (including the export confirm and the restore rule), limits model, tiers. No UI except the `.rtb` help string, the export-confirm string and the `.bin` leave-out line. Critical: opus-reviewer.
- S2: keyed conversations, the writer (critical, dirty tracking: opus-reviewer), history UI and footer, limits UI, persisted Continue.
- S3: token cap, accumulator, display.
- S4: compaction.

## Expected files
S1:
- format: `versions.ts`, `refsOf.ts` (3 rows), `types.ts` (manifest field; `ConversationPage`, `ConversationEntry`, `ConversationChunk` with the writer-owned doc), `schema.ts` (KNOWN_FIELDS.manifestFixed; page, entry and ChunkRef parse ignoring unknown fields; frame-level checks for 32 and 33; dispatch).
- codec: new `conversations.ts` (normalize, seal, emit with `putParent`, assemble, placeholders, writer parameters), `split.ts`, `assemble.ts` (`placeholderConversations`), `bodies.ts` (CONFIG_PARTITIONED_FIELDS), `manifest.ts`, `types.ts`, the type-33 count check beside `bodyCountMismatch`, `scoped.ts` wiring (INHERITED lead).
- store2: `commit.ts` DESCENT, `recoveryPick.ts` PATH_TYPES, `tree.ts` TREE_READ_TYPES, `treeBytes.ts` (`kept` role, KeptUnit, recheck), `bootDispatch.ts` (placeholder set from `read.kept`), `previousOfTree.ts`, `tooLargeLabel.ts`, `saveEncoder.ts`, `fastForward/read.ts`, `fastForward/prepare.ts` (park), `fastForward/advancePrevious.ts` (refuse).
- rtb: `rows.ts` (CONVERSATION_ROWS, OMITTABLE_ROWS), `exportClosure.ts`, `unitCheck.ts`, `restoreBuild.ts`, `closureVerify.ts`.
- elsewhere:
  - `storage/database.svelte.ts` (both fields, with doc comments);
  - new `process/utility/conversations/conversationLimits.ts` and `conversationModel.ts`;
  - `drive/backuplocal.ts`, `drive/binLeaveOut.ts`, `setting/dataLeaveOutSheet.ts`;
  - `drive/rtb/settingsFields.ts` EXCLUDED_BY_NAME;
  - `drive/storeImport.ts`;
  - `drive/rtbExport.ts` and new `drive/exportConversations.ts`;
  - `storage/store2/legacy/importTree.ts`, `legacy/resolve.ts`;
  - the full `.rtb` help string (location E15);
  - `src/lang/*.ts` x8 (translator, MC-058).
  - `leafFallback.ts` is no longer touched.
- tests:
  - new `storage/tests/store2/conversationKind.test.ts` (template `workspaceKind.test.ts`), `conversationBoot.test.ts` (template `workspaceBoot.test.ts`), `conversationImport.test.ts`, `conversationRtb.test.ts`, `conversationLimits.test.ts`, `conversationModel.test.ts`;
  - additions to `goldenVectors`, `gcMark.test.ts`, `rtbClosureVerify.test.ts`, `rtbExportClosure.test.ts`, `rtbRestorePlan.svelte.test.ts`, `drive/tests/rtb/rtbExport.test.ts`, and the `binLeaveOut`, `dataLeaveOutSheet` and `settingsFields` tests;
  - `rtbFixtures.ts` and `rtbExportKeys.test.ts` (deps field).

S2: `utilityConversation.svelte.ts` (including `continueUtility`), `utilityRuns.svelte.ts`, new `conversations/conversationStore.ts` (writer, tombstones), `lib/Utility/UtilityScreen.svelte`, new `ConversationHistory.svelte`, new `ConversationLimits.svelte`, `process/request/toolLoop.ts` (X6), lang x8. Tests: `UtilityScreen.svelte.test.ts`, `UtilityScreen.live.svelte.test.ts` (Continue rows), `utilityHardening.svelte.test.ts` (kept green), and a new save-on-hide test (template `saveOnHide.chatDrafts.store2.svelte.test.ts`).
S3: `usage/usageCapture.ts`, `toolLoop.ts` (`budgetGate`), `process/mcp/mcp.ts` (X9), new `conversations/conversationUsage.ts`, UtilityScreen, lang x8.
S4: new `conversations/compaction.ts`, `utilityPrompt.ts`, `utilityConversation.svelte.ts`, UtilityScreen, lang x8, a golden-prompt test.

## Record shapes (S1 defines all)
In memory: `db.utilityConversations?: (Conversation | Placeholder)[]` in creation order. The view sorts by last update, newest first.
- `Conversation = {id, record, turns}`. `Placeholder = {id, storedEntry, title?, cause: 'damaged'|'duplicate'}`. They are told apart by `turns`. Neither shape is persisted as such.
- Type 31 page `{v:1, conversations: Entry[]}`. `Entry = {id, record: Ref, chunks: ChunkRef[]}`, and `id` is a randomUUID. Top-level unknown fields are writer-owned.
- Type 32 record `{v:1, mode, workspaceId, preset, title, createdAt, updatedAt, compaction?, lastPrompt?, usage?, cap?, req?, ...extras}`.
  - `preset: {id, name}|null`, the preset of the last send. MC-7200 forbids instruction text.
  - `title`: the first line of the first user turn, at most 80 cp, bidi-escaped.
  - `compaction: {summary, through: <turn id>, createdAt, modelKey, ...}`.
  - `lastPrompt: {tokens, source}`.
  - `usage: {byModel: [{modelKey, i, o, cr, cw, ei, eo}]}`, at most 16 entries plus one `'*'`.
  - `cap: {tokens?, allowance?}`.
  - `req?: string[]`; this build writes none. The id lives in the page entry only.
- Type 33 chunk `{v:1, turns: Turn[]}`. Top-level unknown fields are writer-owned.
  - `Turn = {id, role, content, at, state?, error?, capped?, steps?, stepsOmitted?, truncated?, ...extras}`.
  - `id` is a randomUUID, unique in its conversation and never reused, even after Continue removes it.
  - `capped` appears only on a failed assistant turn (#1264); this build writes `'rounds'` or `'errors'`.
  - `Step = {name, summary, outcome, via?, ...extras}`.
  - `'streaming'` is never written.
- Byte accounting: conversation bytes = encoded record + the sum of encoded turns. The total is the sum over readable conversations, memoised by conversation object identity, never persisted. That memo is why copy-on-write is a correctness rule (see Dirty tracking).

## Invariants and compatibility
- MC-350:
  - Additive. Both fields are absent until first use.
  - An older build goes read-only on the token and deletes nothing.
  - Unreadable units are kept and carried.
  - The freeze is the first install of an S2-writer build on a live-data device, after S1 and S2 pass opus-reviewer. Until then golden vectors may be regenerated.
- No body `v` bump; the bodies evolve by fields. Types 31/32/33 never change once installed.
- Carry: record (with nested values), turn and step extras survive every path. Page-body, entry and chunk-body top-level fields are writer-owned and derived-only.
- `.rtb`:
  - The full export carries pages, records and chunks, with verified chunk counts, and carries `utilityHistoryLimits` in the config root (MC-7207b).
  - An unreadable conversation is left out and named in a confirm before the export starts. The restore drops its whole entry (MC-7208).
  - `OMITTABLE_ROWS` is part of the `.rtb` contract: any later build must keep honouring omissions at `CONVERSATION_ROWS`.
  - Settings-only excludes both fields.
- `.bin` (MC-774/MC-223/MC-7207b): delete both fields. The leave-out entry appears when the limits field is present or any conversation exists, unreadable ones included (F5).
- Upstream -> fork: an upstream tree has neither field. A `.bin` import keeps the page's conversations and limits, and deletes the file's own keys first (`legacy/resolve.ts:495-501`).
- `utilityHistoryLimits` needs no token and no migration. Config-root fields travel verbatim (`codec/bodies.ts:13-16`); E14 checks this on an older fork build.
- Dirty tracking:
  - A top-level key without a settings flag lives in the root block, which every pass encodes (`characterSaveMarks.ts:47-55`).
  - Whole assignment emits a `setting` mark (`dbWriteHook.ts:257`). The encode memo is content-keyed (`reuse.ts:233-241`).
  - Each writer mutation reads `db.utilityConversations` and assigns it synchronously, with no `await` between.
- GC: leaves are reachable only through their page. A deleted conversation's units stay live only while a retained manifest names them.
- Peer tab: a changed page Ref list parks the fast-forward, and `advancePrevious` refuses the same change.
- MC-3377: no trash. MC-3378: summary requests suppress interceptors whenever the conversation has a workspace.

## Dirty tracking: every persisted mutation goes through the writer
- Every mutation is copy-on-write: it builds a new conversation object (a new `turns` array when turns change, a new `record` when the record changes) and assigns a new list. It never pushes, splices or sets fields on a stored conversation in place. The encode memo would still save in-place writes, but the identity-memoised byte totals would go stale and under-count both limits (R2-E5).
- Each mutation is a no-op when its id is absent, tombstoned (F4) or names a placeholder.
1. Create (first saved send).
2. Append the user turn.
3. Settle the assistant turn.
4. The usage sink, including the late estimate after settle (`usageCapture.ts:114-116`).
5. `lastPrompt`.
6. Compaction stored.
7. Cap edit and Continue allowance.
8. Preset and `updatedAt` at each send.
9. Delete one.
10. Delete all (readable only).
11. Delete-oldest at the count or total limit.
12. Save an unsaved conversation whole, at an accepted delete-oldest (R3).
13. The limits edit (`writeUtilityLimit`, its own field).
14. Continue on a capped turn (R2-1): `continueCapped(id, userTurnId, assistantTurnId, newUserTurn)`.
    - It applies only when the stored last two turns are exactly those ids, the last one a failed assistant turn with a known `capped`. Otherwise it is a no-op.
    - In one assignment it removes the pair and appends the new user turn, which has a new id and the same text.
    - It runs after send steps 1-6 pass, so a refused resend leaves the pair stored (R10).
    - `compaction.through` can never name a removed turn. Compaction never covers the newest user message, and the pair's user turn is the newest. So `through` always names a turn before the pair.

`requestSaveNow()` runs after 3, 6, 9, 10, 11, 12, 13 and 14. Live streaming text and the "interrupted" marker stay in non-persisted `$state`.

## Behaviour (settled; MC-7205..7208 unless marked)
Send order. Each step stops with no record and no turn if it fails:
1. Non-empty input whose encoded user turn fits the budget (F2).
2. The workspace still exists.
3. The preset still exists.
4. The conversation is not full, and the entry guard is not tripped.
5. Pre-send cap gate.
6. Count or total prompt (only when saving), or the MAX_PAGES guard.
7. Create.
8. Append the user turn (for Continue: mutation 14).
9. Request.

A refusal at steps 1-5 keeps the typed text and sends nothing.
- Continue on a capped turn (#1264): offered only for a known `capped` on the last turn, with no live run. On a saved conversation the resend runs the send order with the pair's user text, and step 8 is mutation 14. On an unsaved one it stays in memory only.
  - This Continue is distinct from the cost cap's Continue (X10): it starts a new run, and the pre-send cap gate applies to it.
- Count limit (on), at a send that would save a new conversation: "Delete the oldest saved conversation, <title>, <date>?". Oldest = least recently updated (R4). It never offers the open conversation, and names how many would go when the limit was lowered.
  - Yes deletes, saves the whole conversation and proceeds (R3).
  - No runs the chat unsaved with the note and asks again at the next send.
  - Off: no prompt.
- Total limit (on): the same prompt. If the open conversation is the only candidate: "Storage for saved conversations is full; delete one in History or raise the limit". Off: no prompt.
- Per-conversation limit (on), full: "This conversation is full; start New, or raise or turn off the limit". Off: never refused. A conversation can overshoot by at most one exchange.
- Turn: as F2.
- Stored error: scrubbed with `fetchLogRedactor()('response', text)`, plus the decision-leg Bearer rule (`Bearer\s+\S+` replaced by `Bearer [redacted]`), then cut.
- Steps persist the redacted summary only (MC-7200, X7).
- New or open-other asks first (one confirm) when a run is live or the open conversation is unsaved and non-empty (F3).
  - Yes during a run aborts it. The partial turn is stored if the conversation is saved, and discarded with an unsaved one.
  - No keeps everything.
- Delete one or Delete all while the target's run is live (F4): the confirm adds "This stops the reply in progress." Yes runs, synchronously: abort, tombstone, assign without the id, `requestSaveNow()`. Late settle, estimate or compaction writes then do nothing. Tombstones are in memory only.
- Delete one: "Delete "<title>"? It is removed from this device's history; older backup files keep a copy." Delete all names the count and repeats the backup sentence. It leaves unreadable conversations, and its confirm says so.
- Interrupted: no live run and a stored last turn from the user shows an "interrupted" marker, never assigned to `db`.
- Cap dialog: it never auto-continues, and it is shown again on return.
- Cap rules: Continue sets allowance = used + cap. An edit sets allowance = used + new cap, and 0 = off. Pre-send Stop keeps the input. In-run Stop marks the turn stopped. All reported token kinds count. In-run Continue keeps the run, and pre-send Continue starts a new one.
- Deleted workspace: read-only with a banner. Copy and Save as Markdown work. Send, Resume and capped Continue are disabled (MC-3374).
- Read-only tier: badge (an unknown mode shows "other"), Resume disabled with "needs a newer version", counted.
- Unreadable (MC-7208): no boot question. The History footer says "N saved conversations could not be read and are kept" and lists titles or "Untitled conversation". They are not openable (R7).
- Full `.rtb` export with unreadable conversations (MC-7208): before the export starts, a confirm says "This backup leaves out N saved Utility conversations that could not be read: <names>. They stay on this device." Cancel writes nothing.
- Full `.rtb` help: "A full backup includes your saved Utility conversations, including any file text quoted in them."
- Stale strings: `newConversationConfirm` gets the F3 wording, and `notSavedNote` stays for the unsaved case only. `deviceOnlyNote` and `workspaces.intro` wait for Q7.
- Compaction:
  - W = `getModelContextLimit(getModelInfo(preset.model), db)`. P = the reported `lastPrompt` plus an estimate of later turns, or a full estimate (marked).
  - Auto when P >= 0.8W, before a send and after the cap gate. With an unknown W there is no auto, and a note says so.
  - Compact now: 4 or more uncovered turns and no live run. It is disabled without a preset.
  - Never dropped: system text, the newest user message, turns after `through`, the saved transcript. Stopped and failed turns enter labelled. A previous summary is folded in.
  - Request: `requestChatDataMain({formated, staticModel: preset.model, tools: [], noMultiGen: true, useStreaming: false, blockPlugins: true, usagePurpose: 'utility', usageSink, maxTokens}, 'model', run.signal)`, plus `suppressInterceptorsFor(run.signal)` when `workspaceId != null`.
  - `maxTokens = min(preset.maxTokens ?? 8192, 8192, floor(effectiveSummaryBytes/4))`.
  - Sent: `[system(preset+workspace), system(summary), turns after through, user]`, with a note at the boundary.
  - Failure (including a summary over its limit): an inline note, the send goes uncompacted, no retry. An abort stores nothing.
  - Still over the window: a "too long for this model" note, and the prompt is sent.
- Usage display: "used / cap tokens" ("~" when estimated). Each byModel entry is priced with `costOf`: "$x", "at least $x" or "price unknown", never $0.

## CROSS-TICKET
Convention for "limit off": per-key integer, absent = default, 0 = off, unknown keys carried, no `v`, a read never writes, a bad value reads as the default, the reader clamps, the setter refuses out of range (MC-7204 rules each limit separately).
- X1 encoding: #1267 `{v:1, enforce?, ...}` vs #1266 per-key. Recommended: the per-key convention for both. Decide before either S1 merges.
- X2: #1266 names its limits in the `.bin` warning (MC-7207b, binding). Lane A asks whether #1267 should too.
- X3: #1267 confirms "off or above default"; #1266 has no notice (MC-7204). Recommended: keep it per ticket.
- X4 range handling: aligned.
- X5: types 31/32/33 and the token are #1266's. #1267 adds no unit type. The shared format and backup files serialize by merge, and the second merger regenerates its golden vectors. `rtb/rows.ts`, `exportClosure.ts` and `restoreBuild.ts` join the shared list.
- X6: `toolLoop.conversation = {key: '<mode>:<id>', mode}`.
- X7: persisted steps use `redactedStepSummary` (#1265 S4). Before it lands: the path only for `internal:workspace` file tools, empty otherwise. Lane A orders the two.
- X8: `outcome` and `via` are open strings, and the UI shows unknown values as "other".
- X9: the S3 budget gate goes before `authorizeToolCall` in `mcp.ts`.
- X10: there are two Continue actions.
  - The cost cap's (#1265 R7 consistent): in-run it keeps the run and allowance, pre-send it starts a new run, and it never touches grants.
  - The capped turn's (#1264, mutation 14): it always starts a new run with a fresh tool-loop budget.
  - They have distinct strings, and neither implies the other.
- X11: #1267's "a T3 cost cap" config field is stale; no action.
- X12: #1267 workspace ids are UUIDs, never reused, without ":". T3 needs nothing more.

## Acceptance scenarios
- A1 A conversation survives reload and restart with turns, ids, states, errors, `capped` and steps.
- A2 An older build opens read-only and deletes nothing. An older `.rtb` reader reports "newer".
- A3 The full `.rtb` round-trips conversations and limits. Settings-only carries neither.
- A4 A `.bin` export strips both fields and names them per F5. Decline writes nothing.
- A5 GC keeps every live leaf and collects a deleted conversation once no retained manifest names it.
- A6 A peer change parks the fast-forward.
- A7 A damaged record or chunk: the profile opens with no boot question, the footer names it, and its key survives a save, GC and a `.bin` import.
- A8 History list, badge, filter; resume, New, delete one, delete all.
- A9 The count limit asks and never deletes silently.
- A10 The cap pauses before a send and between tool calls. Stop keeps partial text.
- A11 Usage display: priced, partial, unpriced.
- A12 Auto compaction at 80% with a note; Compact now; the transcript is unchanged.
- A13 The summary request uses the chat's model, blockPlugins and suppression.
- A14 The limits read model and the setter behave as specified.
- A15 With a limit off, its prompt or refusal never occurs.
- A16 With every limit off, units stay within the table's bounds, and the save loop never stops on a conversation unit.
- A17 A refused first send leaves no record and asks nothing. The input is kept.
- A18 Delete-oldest never offers the open conversation. Decline runs unsaved and asks again.
- A19 Cost-cap Continue sets used + cap, and an edit recomputes it.
- A20 After a reload mid-run the marker shows and is not written. A pending dialog never auto-continues.
- A21 New or open-other asks during a run or on an unsaved, non-empty conversation.
- A22 Read-only tiers: deleted workspace; unknown mode, role or state; a turn without an id.
- A23 Unreadable conversations are excluded from the count and totals and left by Delete all.
- A24 A stored error holds no configured key or bearer token.
- A25 Strings are present in 8 locales.
- A26 A delete during a live run asks and aborts, and no late write revives it.
- A27 The reader assembles any split and partition and reads an oversize unit.
- A28 Steps persist without tool arguments, and `via` travels.
- A29 Continue on a capped turn of a saved conversation persists: after a reload the pair is gone and the resend appears once. A refused resend keeps the pair (R2-1).
- A30 Record, turn and step extras survive boot, passes and a `.bin` import. Page, entry and chunk top-level extras are accepted and dropped (R2-2).
- A31 A full `.rtb` export with an unreadable conversation names it before the export starts, writes nothing on Cancel, and otherwise succeeds without it. The restore lacks that conversation and keeps every other one (MC-7208).

## Required tests
Pre-fix base 215978d8f. A new-rule test cannot run before the fix (the API is missing), so it is a compatibility guard (CG) whose strength comes from the mutants; CGs may pass before and after only where they import existing modules. RR rows import only modules that exist at the base, and fail on an assertion about missing behaviour, not on import, setup or a missing export. All RR rows are DESIGNED, NOT DEMONSTRATED. Format, boot and backup fixtures use the real encoder, writer or export path (MC-329). Damage is made by flipping bytes of real-encoder output, or by re-framing an edited real body.

| id | scenario | class | pre-fix base / expected failure | fixture |
|---|---|---|---|---|
| T1 | A1: two sends through `sendUtility` (mocked request), flush, reassemble with `k.saved()`; catches a page put without `putParent` | RR | the assembled db has no `utilityConversations`; the turn-count assertion fails | store2 kit, real encoder |
| T2 | A1/A30: codec round trip; sealChunks at a fixed cap; an oversized turn alone; record (with nested compaction, cap, usage entry), turn and step extras carried; page, entry and chunk top-level extras accepted by the reader and absent after a rewrite; no field for an empty list | CG (new rule) | n/a | real encoder, explicit parameters |
| T3 | Unchanged re-encode reuses every unit. An append rewrites only the last chunk, the record, that page (plus later pages only when the entry crosses PAGE_CAP_BYTES, asserted) and the manifest. Deleting k rewrites pages from k's page on. The DESCENT tree-check case | CG | n/a | real encoder |
| T4 | A2: token read by a reader without it is too-new/read-only, bytes kept | CG | n/a | kit |
| T5 | A2: `checkRefs` with older rows returns `newer` | CG | n/a | rtb writer output |
| T6 | Golden vectors for 31, 32, 33 and the manifest; body `v` 2 is too-new | CG | n/a | committed real-encoder bytes |
| T7 | A3: closure carries pages, records and chunks; closureVerify flags a type-33 count mismatch; settings-only excludes both fields | CG | n/a | rtbWriter, real export |
| T8a | A4: the `.bin` JSON lacks both fields | RR | base copies unknown top-level keys; `not.toHaveProperty` fails | real backuplocal path |
| T8b | A4/F5: entry for limits only (count 0), unreadable only, conversations only; none for neither; text per variant; decline writes nothing | CG (new rule) | n/a | `binLeaveOutSummary` + backuplocal |
| T9 | A5: mark keeps leaves reached only through a page; a deleted conversation is collected after the window; deleting the last conversation leaves a manifest without `fixed.utilityConversations` (R2-E2) | CG | n/a | kit (`gcMark.test.ts`) |
| T10 | A6: a changed page list parks; advancePrevious refuses | CG | n/a | two kits |
| T11 | A22/A27: unknown mode, role, state, outcome, `req` token and a turn without `id` read as read-only, counted, re-encode byte-identical; an unknown `capped` stays runnable with no Continue; uninterpretable S3/S4 fields carried and treated as absent; `through` naming an absent id reads as no compaction | CG | n/a | real encoder, re-framed bodies |
| T12a | MC-7205a/7207b: a `.bin` import keeps the page's conversations and limits | RR | base import replaces the db from the file; the assertion fails | real import path |
| T12b | Page without limits, file with limits -> result absent | CG | n/a | same |
| T13 | Writer mutations 1-14 land in the saved store after a hide-flush; an in-place nested write is saved too | CG | n/a | saveOnHide template |
| T14 | A8: a persisted conversation does not render `utility-not-saved` | RR | the testid is always present; the assertion fails | jsdom screen, db seeded as JSON |
| T15 | A8/A9: list, filter, resume restores lock and preset, delete-all confirm, count prompt | CG | n/a | screen test |
| T16 | A10: first send reports 600000 tokens; the second asks before any request | RR | the second request is issued (call count 2); the assertion fails | mocked request with meter |
| T17 | A10: in-run gate before authorize; Stop marks stopped and keeps text | CG | n/a | toolLoop + mcp mocks |
| T18 | Sink gets the reported value or the estimate after settle; a throwing sink changes nothing; cache kinds counted | CG | n/a | usageCapture unit |
| T19 | A11: priced, partial, unpriced | CG | n/a | costOf |
| T20 | A12: W=1000, P=900: `formated` holds the summary and the turns after `through` only | RR | `formated` holds all turns; the assertion fails | mocked limit and request |
| T21 | A12/A13: golden prompts; blockPlugins; suppression iff workspace; unknown W, no preset, no retry, over-limit summary = failure | CG | n/a | golden-prompt test |
| T22 | Note 9: memory and save-pass time at defaults, 2x and 5000 conversations; per-pass and park-judgement (`frontVerdictOf`) cost at the default 100 MiB total (R2-E9); manifest bytes per commit; units per tree read; `.bin` import peak memory | diagnostic | n/a | synthetic profile |
| T23 | A14: `readUtilityLimits` and the setter | CG (new rule) | n/a | unit |
| T24 | A15: count off, 201st saved with confirm called 0 times; total and per-conversation off; turn off stores a 1 MiB reply whole | CG | n/a | sendUtility, kit |
| T25 | A16/F2 (a)-(e) as v3: escaped-content cut, failed turn with 300 steps and a 10 KiB error, over-ceiling user message refused, every unit <= HARD_UNIT_BYTES, simulated 413 does not stop the loop | CG (new rule) | n/a | real encoder + saveLoop port |
| T26 | A17: send order; refused first send leaves no record; over-limit user message refused; per-conversation full refused (also after appends, catching a stale identity memo); lowering a limit leaves bytes identical | CG | n/a | screen test + kit |
| T27 | A19: used 1.2M, cap 500k, Continue, next pause at 1.7M; edit recomputes; pre-send Stop: 0 turns, 0 requests | CG | n/a | mocked request with meter |
| T28 | A20: marker shown and not written; next `formated` has no empty assistant entry; `visibilitychange` re-shows the dialog without continuing | CG | n/a | jsdom screen + kit |
| T29 | A21/F3: asks and does not ask as specified; No keeps everything; accepted delete-oldest saves every earlier turn | CG | n/a | screen test |
| T30 | A22: deleted workspace banner with Send, Resume and capped Continue disabled; `hybrid` and `x` modes Resume disabled with the reason | CG | n/a | screen test |
| T31 | A7/A23/MC-7208: (a) CRC-damaged record, (b) damaged chunk, (c) schema-invalid record, (d) a `.bin` import over (a), (e) ChunkRef count mismatch, (f) `current` moved before the finding gives `moved`, (g) duplicate id carried from its own `storedEntry`. Each of (a)-(e): boot `ok` with `kept` and empty `flagged`; the stub `confirmFlaggedOpen` called 0 times; the profile opens; footer count; excluded from count and totals; Delete all leaves it; `skippedItems` empty after a pass; after passes and GC every kept key is present and named by the current page; after (d) the imported page names it | CG | n/a | kit + boot dispatch with stub UI |
| T32 | A24: configured key and `Bearer abc...` absent from the stored error, including across the cut | CG (new rule) | n/a | writer unit |
| T33 | A18: open conversation never offered; only-candidate text; decline runs unsaved and asks again; oldest = least recently updated | CG | n/a | screen test |
| T34 | A25: en strings (confirms with the backup sentence, `.rtb` help, export confirm, footer, leave-out variants); none of the conversation strings says "empty"; localeParity | CG | n/a | locale tests |
| T35 | A26/F4: delete during a run asks and aborts; the store lacks the id after delayed settle, estimate and compaction; No keeps the run | CG | n/a | writer + delayed mocks |
| T36 | A27: one conversation in one-turn chunks, one chunk, pages of 1 and 3 assemble equal; an oversize chunk written with a raised constant reads | CG | n/a | injected writer parameters |
| T37 | A16 guards: page closes at PAGE_ENTRIES and PAGE_CAP_BYTES; entry guard refuses; MAX_PAGES runs unsaved | CG | n/a | injected parameters |
| T38 | Turn ids stored, unique, stable under re-encode; `through` names a stored id; removed ids never reappear | CG | n/a | writer + real encoder |
| T39 | A28: no argument text; file tool path only; name cut; `via` travels; STEPS_MAX | CG | n/a | writer unit with a canary |
| T40 | A30 (R2-2): a real-encoder store whose record, one turn and one step carry synthetic extras, and whose page body, an entry and a chunk body carry re-framed extras. Boot (runnable, nothing kept), save pass, save pass, `.bin` import of an unrelated file. Record, turn and step extras are deep-equal; page, entry and chunk top-level extras are absent | CG (new rule) | n/a | kit + real import path |
| T41 | A29 (R2-1): saved conversation, first send capped by rounds (the `failsOnRounds` pattern of `utilityHardening.svelte.test.ts`), Continue succeeds. Flush and reassemble: turns = one user + one done assistant, the capped ids absent, earlier chunk Refs unchanged when earlier turns exist, `requestSaveNow` called. Variants: the preset is gone, so the resend is refused and the stored pair is intact with 1 request; stale ids make it a no-op; an unknown `capped` offers no Continue | CG (new rule) | n/a | kit + mocked request; screen test for the button |
| T42 | A31 (MC-7208): conversations A (chunk CRC-damaged, kept at boot) and B. (a) `exportClosure` succeeds, and `omitted` names A's chunk tail at `31:conversations[].chunks[]`. (b) `verifyClosure` accepts it; `planRestore` builds a manifest whose pages name B and not A, with B's turns intact; a damaged record variant also restores. (c) `runRtbExportGuarded` with a stub confirm: the confirm is called before `openWriter` with A's name; Cancel gives `declined`/`incomplete-data-declined` and `openWriter` is never called. (d) With no placeholder, no confirm. (e) Damage made after boot: the export is saved, `report.omitted` names the tail, and the outcome is `permitted-partial`. (f) A too-new type-33 frame still fails the export | CG (new rule) | n/a | kit, real export walk, `rtbFixtures` deps |

## Mutants to kill
Each mutant breaks one rule. The named test must fail.
- S1 format and codec:
  - Drop REFS row `2:fixed.utilityConversations[]` -> T9, T7.
  - Drop REFS row `31:conversations[].record` -> T9.
  - Drop REFS row `31:conversations[].chunks[]` -> T9, T7.
  - Drop a PATH_TYPES row -> `unmappedRefPaths` guard, T7.
  - Drop the TREE_READ_TYPES row -> T9.
  - Drop the DESCENT row -> T3.
  - Omit the token in the manifest, or from KNOWN_REQ -> T4.
  - Field missing from `KNOWN_FIELDS.manifestFixed` -> T9 (R2-E2).
  - Omit from CONFIG_PARTITIONED_FIELDS -> T2.
  - Record, turn or step extras dropped (in the writer or on import) -> T2, T40.
  - Reader rejects a unit with an unknown page, entry or chunk top-level field -> T2, T40.
  - Reader assumes the cap split, or rejects an oversize unit -> T36.
  - Page put with `put` instead of `putParent` -> T1.
  - Cap seal removed -> T25d, T3.
  - Page split by entry count only -> T37.
  - Entry guard or MAX_PAGES guard removed -> T37.
  - Turn id missing or reused -> T38.
- S1 tiers and limits:
  - Unknown mode, role or state mapped to unreadable -> T11.
  - Unknown mode mapped to runnable -> T11, T30.
  - Turn without id runnable -> T11.
  - Unknown `capped` offers Continue -> T11, T41.
  - An uninterpretable S3/S4 field makes the conversation unreadable -> T11.
  - A default changed, or an absent total read as off -> T23.
  - 0 read as a limit -> T23, T24.
  - Clamp removed; read writes back; setter drops unknown keys -> T23.
  - Cut measured on content length -> T25a.
  - Steps uncapped; error not cut or a settings value used -> T25b.
  - Backstop skipped for a user message with the limit off -> T25c.
- S1 keep and backup:
  - Conversation leaf role `leaf` (boot asks) -> T31 (confirm called).
  - Role `fixed` (profile refused) -> T31a.
  - Role `dropped` (key gone after GC) -> T31a, T31b.
  - `kept` omitted from the recheck -> T31f.
  - Damaged chunk replaced by a load-error turn -> T31b.
  - Placeholder emitted without carry -> T31.
  - Placeholder carried from `previous.units` by identity -> T31g.
  - Placeholder pushes `skippedItems` -> T31.
  - Import placeholder not named again from base -> T31d.
  - Count check missing for 33 -> T31e, T7.
  - Export uses O3_ROWS only (conversation damage fails the export) -> T42a.
  - Restore `allO3` uses O3_ROWS only -> T42b (`omitted-outside-o3`).
  - Restore drops only the damaged Ref, not the entry -> T42b.
  - `verifyClosure` not given CONVERSATION_ROWS -> T42b.
  - Export confirm skipped, or asked after `openWriter` -> T42c.
  - Decline still writes -> T42c.
  - Too-new conversation unit omitted instead of failing -> T42f.
  - `utilityHistoryLimits` added to SETTINGS_FIELDS -> T7.
  - `.bin` delete of either field removed -> T8a.
  - Leave-out entry gated on the readable count only -> T8b.
  - Import carry of conversations or limits dropped, or the file's limits survive -> T12a, T12b.
- S2:
  - Count-off still prompts -> T24.
  - Record created before validation; input cleared on refusal; lowering a limit deletes -> T26.
  - In-place turn append (identity memo stale) -> T26.
  - Marker assigned to `db`; auto-continue on return -> T28.
  - New during a run, or on an unsaved non-empty conversation, skips the ask -> T29.
  - Accepted delete-oldest saves only later turns -> T29.
  - Deleted-workspace send enabled; hybrid resumable -> T30.
  - Unreadable counted; Delete all removes unreadable -> T31.
  - Scrub skipped; cut before scrub -> T32.
  - Open conversation offered; oldest by `createdAt` -> T33.
  - Backup sentence dropped; "empty" in a conversation string -> T34.
  - Delete during a run skips the ask or the abort -> T35.
  - Settle or late estimate after a delete recreates the id -> T35.
  - `requestSaveNow` skipped; `'streaming'` persisted -> T13.
  - Continue removal not persisted -> T41, T13.
  - Continue removes before validation -> T41.
  - Continue ignores the id check -> T41.
  - Resume does not restore `workspaceId` -> T15.
  - Raw `summarizeToolArgs` persisted; `via` dropped -> T39.
- S3:
  - `>` instead of `>=`; 0 treated as a cap -> T16.
  - Sink skipped on the estimate path; cache excluded -> T18.
  - Gate after authorize -> T17.
  - Unpriced shown as $0 -> T19.
  - `allowance += cap`; edit not recomputed; pre-send Stop appends -> T27.
- S4:
  - 0.8 x `db.maxContext` instead of W; summary replaces saved turns -> T20.
  - `blockPlugins` or suppression missing -> T21.
  - Newest user message dropped; partial summary stored on abort -> T21.
  - `through` off by one -> T21, T38.
  - Auto with unknown W; Compact now without a preset; retry after failure; over-limit summary cut -> T21 variants.
- Dropped as equivalent: "writer mutates in place without assignment -> T13" (the hook marks nested writes and the memo is content-keyed). The new in-place-append mutant targets the byte-total memo instead (T26).

## Risks and trade-offs
- Every pass and every park judgement rebuilds the front. `putReusing` still builds the canonical payload, and `sealChunks` stringifies each turn (`reuse.ts:238-240`, `chat.ts:94`). The cost grows with total bytes even at the default 100 MiB. T22 measures it. The identity-memo mitigation (replace-on-change, which copy-on-write already gives) is the likely S2 need, and is a dirty-tracking change for opus-reviewer.
- A restore of a file that left out a conversation writes that conversation's readable sibling units unreferenced. GC collects them. Only the restored device loses the conversation; the source keeps it.
- A conversation damaged after boot is named only after the export (R9), as late connection keys are.
- A recovery candidate that names a damaged conversation leaf is still refused, as for every leaf (`recoveryPick.ts:18-25`). Recovery runs only on structural damage.
- A damaged page takes the recovery route (shard class).
- Parking on every peer page-list change is blunt for multi-window desktop. The take-when-unchanged rule is a follow-up option.
- A `.bin` import copies conversations by value, which can double resident memory (T22).
- With limits off, residency is bounded only by the user's data (MC-7204).
- The backstop value rests on E2; the format does not.
- A key shorter than REVEAL_MIN_LENGTH is not scrubbed by value, as in the request log.
- The in-run gate sits in a shared security file (X9).
- Greedy page membership re-flows later pages when an entry crosses PAGE_CAP_BYTES. This is a cost only; sticky membership is a follow-up option.

## Device rows owed (the PR session writes them from the actual diff, MC-2713)
- D1 Note 9: persists across app kill and resume; kill mid-run shows the marker.
- D2 Note 9: hide during a run (save-on-hide).
- D3 Note 9: history at phone width, delete-all confirm, footer.
- D4 Note 9: cap dialog shown again after background.
- D5 Note 9: compaction note and Compact now.
- D6 Note 9: `.rtb` round trip with synthetic conversations.
- D7 Note 9: the T22 measurement.
- D8 Note 9: Limits section, Off toggles, usage text.
- D9 Note 9: read-only banners.
- D10 Note 9: capped-turn Continue on a saved conversation, then kill and reopen: the pair is gone.
- Damage cases are unit-tested only. Device app state is never hand-edited. The Tab S9 is asked first; the Fold 7 is never touched.

## Rewrite alternative
Not required. Round 2 found no structural cause ("I found no structural cause that a bounded rewrite would remove"), and the brief does not ask for one. Mechanism reconsideration at the second reject (MC-777):
- The F1-F5 mechanisms were traced RESOLVED.
- R2-1 was base drift, R2-2 a contract sentence, and R2-3 a product question now ruled by MC-7208.
- v4 takes both simpler paths the gate named: a quiet kept role, and writer-owned page, entry and chunk extras.

## Finding dispositions
Gate 1 round 2 (opus-reviewer, on v3):
- R2-1 ADDRESSED:
  - Base restated at 215978d8f; the #1264 diff was re-read (`utilityConversation.svelte.ts` whole, `utilityHardening.svelte.test.ts` whole, `toolLoop.ts` diff, UtilityScreen grep).
  - Writer mutation 14: id-keyed and validated first; removes the pair and appends the resend in one assignment; then `requestSaveNow`.
  - Chunk-split tail rule. `capped` on Turn with its tier. The `through` argument. X10 lists both Continues.
  - T41, T13, T11, T30; mutants for Continue not persisted, removal before validation, the id check and unknown `capped`.
- R2-2 ADDRESSED (option (b), brief): page-body, entry and chunk-body top-level fields are writer-owned and derived-only. Summary, the "Carry levels" section, Record shapes, T2 and Invariants now name the levels actually carried (record with nested values, turn, step). T40 runs boot -> pass -> pass -> `.bin` import. Mutants were updated; `objects.conversationEntries` is dropped.
- R2-3 ADDRESSED by MC-7208 (the maintainer answered):
  - The `kept` role adds no FlaggedLeaf kind and raises no `confirmFlaggedOpen`, so there is no "empty" text.
  - The full `.rtb` export leaves the conversation out through OMITTABLE_ROWS, the restore drops its whole entry, and a confirm before the export starts names it.
  - GC and import keep the key. R6 is withdrawn; R7 stands.
  - T31 (confirm called 0 times), T34 (no "empty"), T42; mutants listed.
- R2-E1 ADDRESSED: placeholders carry from `storedEntry` only, and registration takes the first occurrence. T31g plus a mutant.
- R2-E2 ADDRESSED: KNOWN_FIELDS row, T9 case, mutant.
- R2-E3 ADDRESSED: ENTRY_MAX reasoning restated.
- R2-E4 ADDRESSED: T3 restated; greedy re-flow recorded as a cost.
- R2-E5 ADDRESSED: copy-on-write stated as a correctness rule; in-place append mutant killed by T26.
- R2-E6 ADDRESSED: a turn without an id is read-only; an absent `through` reads as no compaction (T11).
- R2-E7 ADDRESSED: `putParent` stated; T1 and a mutant.
- R2-E8 ADDRESSED: the invariant is stated and asserted in T31.
- R2-E9 ADDRESSED: T22 reports per-pass and park-judgement cost at the default total; the mitigation is noted in Risks.
- Round 2 found the advisor CHANGE ADDRESSED except carry at every level. That point is narrowed by R2-2 option (b), the gate's own "Simpler path".

Gate 1 round 1 (on v2): F1-F5 and E1-E13 remain ADDRESSED (round 2 traced them RESOLVED). F1's boot-question and export-block consequences are superseded by MC-7208. v3's E16 is answered: `checkFramedUnit` runs the schema parse (gate, `unitCheck.ts:26-46`, re-read). E17 is withdrawn because there is no flagged-open label for conversations.
Rebuttals: none.

## Premises
- REOPENED v4 (read at 215978d8f):
  - `process/utility/utilityConversation.svelte.ts` (whole) and `tests/utilityHardening.svelte.test.ts` (whole).
  - `lib/Utility/UtilityScreen.svelte` (grep: Continue at `:95,203-210`) and `UtilityScreen.live.svelte.test.ts` (grep: the Continue describe at `:279-342`).
  - The `toolLoop.ts` diff from f53034f77.
  - `store2/rtb/exportClosure.ts` (whole), `rtb/rows.ts` (whole), `rtb/unitCheck.ts` (whole), `rtb/restoreBuild.ts:1-255`, `rtb/closureVerify.ts:1-130`.
  - `drive/rtbExport.ts:1-491`, `drive/exportKeys.ts` (whole), `drive/operationEnd.ts:140-182`.
  - `store2/treeBytes.ts:14-133,386-403,540-584` and the role grep; `store2/bootDispatch.ts:280-349`; `recoveryPick.ts:1-50`.
  - Callers of `readTreeBytes`: one, `bootDispatch.ts:269`. Callers of `exportClosure` outside tests: one, `rtbExport.ts:273`. RtbExportDeps builders: `rtbExport.ts`, `rtbFixtures.ts`, `rtbExportKeys.test.ts` (grep `keys:`).
- REOPENED v3 (at f53034f77; the storage files are unchanged at 215978d8f per the executed diff): `format/refsOf.ts`, `versions.ts`, `types.ts`; `codec/assemble.ts`, `split.ts`, `chat.ts`, `reuse.ts`, `bodies.ts`; `previousOfTree.ts`; `drive/storeImport.ts:640-829`; `tree.ts`; `commit.ts:320-327`; `gc/mark.ts`; `fastForward/prepare.ts:1060-1084`; `drive/binLeaveOut.ts`; `server/node/bodyLimit.cjs`; `store/nodeHttpStore.ts:1322-1364`; `format/schema.ts` (grep).
- INHERITED from gate round 2 (CONFIRMED there, not reopened): `schema.ts:171-180,520-533`, `codec/manifest.ts:52-53`, `scoped.ts:598-640`, `saveEncoder.ts:766-777`, `saveLoop.ts:1016-1054`, `split.ts:852-917,1867-1890`, `en.ts:5663-5667`, `ui/bootText.ts:364-380`.
- INHERITED from gate round 1: `dbWriteHook.ts:180-183,256-257`, `characterSaveMarks.ts:47-55`, `backend/node.ts:41-63`, `saveLoop.ts:742-746`, `backuplocal.ts:292-330`, `settingsFields.ts`, `refsFingerprint.ts`, `database.svelte.ts:928-960`, `usageCapture.ts`, `mcp.ts:453-471`, `requestLogRedact.ts:17-32`, `globalApi.svelte.ts:160-178`, `legacy/importTree.ts:292-306`, `legacy/resolve.ts:495-501`, `fastForward/prepare.ts:1125-1155`.
- INHERITED from the advisor: `codec/manifest.ts:5-10`, `format/keys.ts`, `chunkParams.ts`, `store/guards.ts`.
- INHERITED FROM SIZING: Iris side-store details, `costOf`, `getModelContextLimit`, the tokenizer, the stale `en.ts` strings, workspace ids as randomUUID, TaskPreset `maxTokens`.

## Open items
OPEN QUESTIONS (maintainer, AskUserQuestion):
- Q7 [S2 strings only; not a Gate 1 blocker]: new wording for `deviceOnlyNote` and `workspaces.intro` (MC-934 Q10). The session proposes, and the maintainer words it (MC-7206).

Reconciliations (Orchestrator):
- R1: the token cap is per conversation only (MC-7206).
- R2: a user message over the hard ceiling with the limit off is refused like an over-limit one (MC-7207a analog).
- R3: Yes at a later delete-oldest saves the whole unsaved conversation.
- R4: oldest = least recently updated.
- R5: the entry guard refuses like a full conversation; MAX_PAGES runs unsaved like a declined delete-oldest.
- R6: withdrawn (MC-7208: no boot question).
- R7: a conversation with any damaged unit is unreadable and not openable.
- R8: the `.rtb` pre-export warning is a two-choice confirm (Continue / Cancel), and Cancel writes nothing. Precedent: the key confirm (MC-3076) and the `.bin` leave-out sheet (MC-223/MC-774). It is asked after the key confirm, before the writer opens.
- R9: a conversation found unreadable only during the export walk (damage after boot) is left out by the same rule and named in the saved report's omitted-units notice, as late connection keys are (MC-3076). The alternative, failing the export, contradicts MC-7208 "does not fail on it".
- R10: Continue on a capped turn of a saved conversation checks the resend (send steps 1-6) before removing the stored pair, so a refused resend keeps the pair. #1264 splices first in memory, and S2 keeps the stored pair until the resend is accepted.

Cross-ticket for lane A: X1, X2, X3, X5 ordering (now including the rtb files), X7 ordering, X9.

TODO(evidence), before the code:
- E2: the Tauri single-write ceiling (gates HARD_UNIT_BYTES only). Also, whether the guarded write route uses the 100 MiB parser.
- E3: the older-build `.rtb` restore UI on "newer".
- E4: what a park shows the user.
- E5: Note 9 cost (T22).
- E6: per-call tokenizer override.
- E7: the price-source helper.
- E8: the two-choice confirm API. Partly answered: `confirmDuringExport` + `alertConfirm` for the export; the History confirms still to check.
- E9: MC-6899(5) wording.
- E10: current `UtilityScreen.svelte.test.ts` assertions.
- E12: whether `redactLogField` already removes Bearer tokens.
- E13: whether providers accept two user roles in a row (an interrupted turn).
- E14: an older fork build keeps a config-root `utilityHistoryLimits`.
- E15: the location of the full `.rtb` help string. A location survey for the Orchestrator if S1 does not find it.
- E16: answered (yes, schema damage fails `checkFramedUnit`).
- E17: withdrawn.

Artifacts: this file only (`C:/Users/yor42/AppData/Local/Temp/risu-b715/reports/1266-plan-v4.md`). No repository file was written. The only commands were read-only: `git status`, `git log`, `git diff --stat`, `git diff` (one file), `git ls-files`, `Get-Item`, `Get-ChildItem`. No LSP, tests or execution.

## Reject-round ledger
- Gate 1 round 1 (opus-reviewer, on v2): [REJECT]. SUBSTANTIVE x5 (F1-F5), EDITORIAL x13. Streak 1.
- Senior-advisor (on v2): CHANGE, adopted in v3.
- Gate 1 round 2 (opus-reviewer, on v3): [REJECT]. SUBSTANTIVE x3 (R2-1 to R2-3), EDITORIAL x9 (R2-E1 to R2-E9). Streak 2. The mechanism was reconsidered (see Rewrite alternative), and the gate's simpler paths were adopted.
- Next: Gate 1 round 3 on v4. A third substantive [REJECT] requires senior-advisor escalation before a fourth revision. After it, v5 is revised under the advisor's direction.
- Gate 1 round 3 (opus-reviewer, on v4): [EDITORIAL]. R2-1, R2-2 and R2-3 resolved; 0 SUBSTANTIVE, 6 EDITORIAL (R3-E1 to R3-E6). Streak stays 2. Verdict: Gate 1 accepted for staged implementation; the editorial items are carried below, not a new numbered round.

## Gate 1 disposition: editorial items carried into the implementation stages (report `1266-gate1-opus-r3.md`)
- R3-E1 (S1 checklist): the existing omitted-unit strings say "task preset or alternative reply", so a left-out conversation would be described as the wrong kind of data. S1 adds conversation-specific wording for the export notice and the pre-export warning in all 8 locales (translator, MC-058; Korean proposed, never applied).
- R3-E2 (PR-body known limitation): a kept unreadable conversation unit invalidates every later in-app recovery candidate permanently; Risks must say so.
- R3-E3 (S1 checklist): `closureVerify.edgesOfBody` gets an explicit type-31 counted branch.
- R3-E4 (PR-body known limitation): "only the restored device loses the conversation; the source keeps it" is false for a restore onto the source device; correct the Risks line.
- R3-E5 (S2 checklist): Continue's "conversation is not full" check counts the capped pair's bytes; state the rule and test it.
- R3-E6 (S1 checklist): cause precedence for an entry that is both a repeated id and damaged.
- Maintainer rulings: MC-7200 to MC-7208 in `Agents/mc/1266-plan.md`. Open maintainer question: Q7 only (device-only note wording, blocks only the S2 string change).
- Evidence still owed before S1 code: E2 (Tauri single-write ceiling, sets HARD_UNIT_BYTES), E3, E4, E12 to E15; the implementation stage makes these observations first.
