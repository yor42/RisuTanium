STATUS: GATE 1 PASSED [EDITORIAL] (round 3, 2026-12-09). Q2 settled by MC-9969.22 (option (c)). The binding round 3 amendments A1-A6 at the end of this file override any contrary text above.

# #1661 built-in folders, organiser, assets and characters: sizing and product design (v4, Gate 1 round 2 revision)

Designer plan v4, 2026-12-09. Fresh designer instance. Seeded with: `Agents/stages/1661/PLAN.md` (v3, sha256 prefix 109837298B98BDBA, re-hashed this pass), the Gate 1 round 2 verdict `%TEMP%\risu-b715\1661\gate1-verdict-r2.md` (N1-N3, E1-E4, Simpler path), the round 1 verdict for context, and `Agents/mc/1661.md` (MC-9960..9969, items 1-21). Source: worktree `1661-builtin` at origin/main af5302748. Docs only; no application code; nothing written in any repository.

Labels:
- SOURCE v4 = re-read in the worktree this pass. SOURCE v3 / SOURCE = carried from v3 or earlier and not changed (re-verified by the Gate 1 reviewer where its contract checks name it).
- INFERENCE = reasoning. SCOUT = sizing scouts, not re-read. READING = how this plan reads a ruling's wording (section 7 residuals).

One open product question: **Q2** (modules cannot be unloaded today, so MC-9969.21's "let it unload" holds for characters only). It blocks only T5's write path into module stubs; every other ticket and the rest of T5 proceed. See Open items.

## Gate 1 round 2 response

| Finding | Disposition | Where |
|---|---|---|
| N1 T5 direct writes land on stubs (module stub fails the save, character stub drops the write, stub modules' AssetGod data missed by the dry run) | FIXED. One owner-access helper `fullOwnerForWrite(ref)` in new `src/ts/pluginImport/ownerAccess.ts`: characters through a new quiet export of the existing `restoreArchivedForWrite` core (same sole-holder re-check after the restore, same `coldstorage` refusal, same `applyCharacterDefaults`; SOURCE v4 `coldCharacterAccess.ts:80-123`), modules through `acquireModule` (SOURCE v4 `moduleAcquire.ts:55-83`). A synchronous `liveFullOwner(ref)` re-finds the sole holder and requires `!coldstorage && !isModuleStub` in the same synchronous stretch as every direct write, in the run and in its Undo; on failure one re-acquire, then skip and count. `extentions` created when absent (`applyCharacterDefaults` does not create it, SOURCE v4 `characterDefaults.ts:21-47`). Module dry run reads the stored body with `residency.readModule(handle)` (copy, nothing hydrated or installed, SOURCE v4 `residency.ts:50-51`), never the stub slot. MC-9969.21 loop: per owner, load, write, wait for the commit that covers the write, nominate a restored character for put-back, wait (bounded) for the swap, next; a restored-bytes budget bounds the peak (E1). Tests T5-N15, T5-N16, T5-N17, T5-N18, T5-N19, T5-N10b, T5-G2 | 3.3, T5, Risks 13, 16, 17, Q2 |
| N2 a meta conflict answer takes the whole side and drops bystander entries | FIXED. `classifyCharMeta` returns, on conflict, `preferMine` and `preferTheirs` (the per-entry merge with every conflicting field taken from that side). The `prepare.ts` answer path applies the chosen side's merged value through `takeField`: "theirs" takes `preferTheirs`; "mine" takes `preferMine` when it differs from mine; "both" does what "mine" does and sets the restore point. Row id, choices, preselect, fingerprint (whole values) and stored-answer format unchanged. T2-N9 rewritten, T2-N9b added; mutant "answer takes the whole side"; senior-advisor topic added | 2.8, T2 route, T2 acceptance 6, T2 tests |
| N3 Finish does not re-verify the target | FIXED. Finish refuses a target that is gone, not sole, or a stub (notice "Open <target> in Studio, then finish here"). Otherwise it requests a save and, in the callback of a commit that covers every mark taken so far, in one synchronous stretch with the source `assetDelete`: the target is found again full and sole, judged saved by the Studio save-ack rules (character not unsavable or frozen; module `moduleCommitVerdict === 'saved'`), no mark has arrived since that commit's snapshot (else wait for the next commit, bounded by the Studio ack ceiling), and each row is removed only when the source row is unchanged and the target still holds a row with the same stored path. Skipped rows counted ("no longer in <target>", "changed"). Tests T6d-N10..N13 | T6d, Risk 14 |
| E1 Risk 13 from source; peak memory unbounded | FIXED. Risk 13 rewritten from source (quiet install and put-back conditions); the run nominates and waits for the put-back, and stops at a restored-bytes budget with "run again to continue". The quiet restore still posts `announceDroppedAlt` (SOURCE v4 `coldCharacterRestore.ts:299-303`); stated in Risk 13 and T5-N11 | 3.3, T5, Risk 13 |
| E2 T6b-N5 fixture contradicts `scanForName` | FIXED. Fixture `{{image::old_{{getvar::x}}}}`; R2 and the preview state that a fully computed name cannot be counted (SOURCE v4 `src/ts/studio/assets/referenceScan.ts:247-251`) | T6b, R2 |
| E3 "one step from existing intents" is not what the intents do | FIXED. A composed service intent in `ownerHistory.svelte.ts` (insert plus folder placement in one `{ kind: 'asset', build }`, as `portraitAdd` does, SOURCE v4 `:1900-1911`), existing op kinds only. Created by T6c (ZIP import), reused by T6d Paste. T6c tier wording changed. The paste's committed mark is the mark of that one step | T6c, T6d, Order, tier table |
| E4 T3 event sites | FIXED. `addImportedCharacter` (SOURCE v4 `characterCards.ts:64-70`) replaces `importBatch.ts` as the import hook; `convertModuleRow` push (`process/moduleListOps.ts:155`) logs `new`; the card-update snapshot copy (`cardUpdate.ts:433-444`, a new chaId, trashed) is left out by name and gets no row | T3 |
| Simpler path | Taken for N1 (one helper used by run and Undo), N2 (two side-preferring merges, no new row kind) and N3 (re-verify at Finish, no step identity). The resident-only narrowing was excluded by MC-9969.21. No rewrite | see rows above |
| Senior-advisor before T2 | KEPT; N2 answer semantics added to the topics | T2 route |

No round 2 finding is REBUTTED.

### Mechanism reconsideration (second consecutive substantive reject)

Round 1 F2 and round 2 N1 have one cause: T5's library run writes owners that Studio does not hold, and v3 reached them by hand (a direct `restoreColdCharacter`, no module path, no re-check at the write) instead of through the app's own write-side acquisition contract. Source shows that contract already exists and is what every non-Studio writer uses: `restoreArchivedForWrite` (plugins `v3.svelte.ts:877`, `chatAltBridge.ts:125`, MCP `risuaccess/utils.ts:89`, `group.ts:33`, `playgroundChat.ts:27`, `StudioGroupForm.svelte:197`) and `acquireModule` (`moduleUse.ts:72`, `moduleEnsure.ts:52,188,338`, MCP `risuaccess/modules.ts:26`, `moduleStubCopy.svelte.ts:83`). The remaining failures are therefore edge handling of residency in this plan, not a structural defect of residency or of the T5 design, and no bounded rewrite is indicated (the reviewer agrees). v4 routes every T5 owner write, run and Undo, through one helper over those two functions, re-checks in the write's synchronous stretch, and lets the existing put-back verdict unload restored characters. Considered and rejected: (a) driving the run through Studio (select each owner and use `ownerHistory.assetFolder`): it changes the user's selection once per owner, loads each owner's history and remounts the chat; (b) a resident-only run: excluded by MC-9969.21; (c) a rewrite of residency write access: the helpers exist and are in use. The reconsideration found one real gap, not a design defect: modules have no unload (`acquireModule`'s `release` is a no-op "until a module can be swapped out again", SOURCE v4 `moduleAcquire.ts:60-61,85-86`; no module put-back exists, grep of `src/ts` for put-back near module: 0 production matches), so "let it unload" cannot hold for modules without new work; that is Q2. N2 and N3 are local rule gaps (the conflict answer path, the Finish re-check), unrelated to residency.

## Gate 1 round 1 response (v3, carried)

| Finding | Disposition | Where |
|---|---|---|
| F1 meta prune misses Empty Trash and boot purge; prune by chaId kills a twin's memo | FIXED. One twin-safe helper `pruneCharMeta(db, removedSlots)` called from all three permanent-removal sites (removeChar permanent/permanentForce, removeTrashedCharacters, `repairBootDatabase` purge on the raw db before install, with `markBootWrite`). It prunes a chaId only when no remaining slot (live, cold stub or trashed) carries it. Tests T2-R7a/b/c, T2-G8 (twin), T2-N3 | 2.4, 2.9, T2 files, T2 acceptance 3, T2 tests, T3 acceptance 7, Risk 4 |
| F2 cross-owner writes through `ownerHistory` refuse non-selected owners; cold write path unspecified | FIXED in v3 for T7a and T6d (clipboard model) and the T5 cold dry run. The T5 write path was completed in v4 (N1: `fullOwnerForWrite`) | 2.3, 3.3, T5, T6d, T7a, tier table |
| F3 private-licence characters not gated | FIXED. Skip and count with reason "restricted" (MC-9969.3) in T4 Export and Duplicate, the T7a source picker, T6d paste and T5 folder import; default keeps the existing enforcement. Tests T4-N12, T4-N13, T7a-N4, T6d-N6, T5-N13 | 2.10, T4, T5, T6d, T7a |
| F4 reference count covers 3 syntaxes | FIXED. T6b and T6d count with `scanForName` over `enumerateClassifiedTargets` (read-only; never `referenceRewrite`). T6b-N3 carries an `<img src>` hit and a `{{raw::}}` hit; mutant "macro-only scan" | T6b, T6d, R2, Risk 9 |
| F5 memo committed on blur only | FIXED. Blur, 1 s idle, and `registerLeaveFlush` with its own save request. Tests T2-N13, T2-N14 | 2.6, T2 |
| F6 collectors should read `thumb` whatever the shape | FIXED. `{v:99}` cases in T2-R2b and T2-G5 | 2.1, 2.4, T2 tests |
| F7 settings-only citation was the complement list | FIXED. `SETTINGS_FIELDS` (`settingsFields.ts:97`) is the allowlist. T2-G6 | 2.5, T2-G6 |
| F8 freeze-rule gaps | FIXED. Tests T2-N1 (extended), T2-N16, T2-N17 | 2.1, T2 |
| F9 T5 collides with chain 2 | FIXED. T5's mount joins the `StudioAssetList.svelte` serialisation | T5 files, Order |
| F10 T3 entry points incomplete | FIXED (extended in v4 by E4) | T3 |
| F11 T2-R3 mutant claim; T4-N8 wording; R labels | FIXED. T2-R3a/R3b; T4-N8 reworded; UI-affordance tests relabelled N | T2, T4, T1, T6a, T7c |
| F12 "group chats excluded" reading missing | FIXED as R7 | section 7 |
| Q-A whole-field merge conflict | ANSWERED by MC-9969.19 and FIXED: per-entry merge in T2 core. Answer path corrected in v4 (N2) | 2.8, T2 |

## Summary

- Eight implementation tickets plus the MC-9965 follow-up (T8). T2 changes critical contracts (new `risutaniumCharMeta` config-root field and its frozen v1 rules; asset keep-set; per-entry fast-forward merge with side-preferring conflict answers; meta prune at the three permanent-removal sites). T6d keeps a commit-order contract for Move, now re-verified at Finish. T3, T4 and T5 write the field through the T2 writer and are Tier 2.
- Cross-owner writes follow the Studio rule (Studio writes only the selected owner): T7a and T6d use a clipboard. T5's library run writes non-Studio owners through one owner-access helper over `restoreArchivedForWrite` (quiet) and `acquireModule`, one owner at a time (MC-9969.21), with a same-stretch residency re-check, a commit wait, a put-back nomination and a memory budget.
- Private-licence characters are skipped and counted "restricted" on every new bulk or cross-owner surface. Reference counts reuse `scanForName` over `enumerateClassifiedTargets`.
- One open product question, Q2 (module unload; blocks T5 module-stub writes only). Eight residual readings (R1-R8), none blocking.
- senior-advisor challenges T2 before implementation (topics now include N2's answer semantics).

## Section map (designer report headings)

- **Requirements and scope:** sections 1 (feature map with MC decision per row), 2 (data compatibility), 3 (plugin import), 4 (backup check).
- **Approach and stages:** section 5 (tickets T1-T8, Order, tier and route table).
- **Expected files:** per ticket in section 5; v4 changes consolidated in "Expected files (v4 changes)" below.
- **Invariants and compatibility:** section 7 Invariants; section 2.
- **Acceptance scenarios, Required tests, Mutants to kill, Risks and trade-offs, Finding dispositions, Premises, Open items:** headings after section 7.

## 1. Feature map (issue steps 1 and 2)

Unchanged from v3. Decision column: build, exists or left out, with the MC id.

### 1.1 Character folders (folder_master_v3)

| Plugin feature | App today | Decision |
|---|---|---|
| Folder create, rename, delete, image, reorder | Rail `SidebarRail.svelte`, `folderMenu.ts`; Grid `GridCatalog.svelte` (SCOUT; menu SOURCE `GridCatalog.svelte:703-759`) | exists (MC-9960) |
| Drag reorder, move in/out of folders | Grid edit mode `gridDrop.ts`, `charListEdit.ts` (SCOUT) | exists |
| Bulk select, then "move to folder X" | none: bulk menu offers Studio, Update, Group, Trash (SOURCE `GridCatalog.svelte:711-728`) | build; folder picks skipped (MC-9960, MC-9969.17) |
| Search that opens folders holding matches | none: a query flattens the list (SOURCE `charListOrder.ts:64-65,197`) | build, Grid edit mode only (MC-9969.13) |
| Duplicate check: same id twice, ghost ids, same-name pairs | partial: `checkCharOrder` drops ghosts and empty folders silently, no dedupe (SOURCE `globalApi.svelte.ts:2298-2376`) | build a manual check with report, repair and Undo (MC-9960, MC-9969.14) |
| View modes | Grid/List/Simple (SCOUT) | exists |
| Nested folders | none | left out (MC-9960) |

### 1.2 Organiser (godoforganization_v3)

| Plugin feature | App today | Decision |
|---|---|---|
| Chat folders, move chats, rename | `character.chatFolders`, `Chat.folderId` (SCOUT) | exists |
| Lore folders, fold, move | lorebook folder rows (#1253), `StudioLoreList.svelte` | exists |
| Lore copy/paste between characters and modules; import entries from another character | none found | build as a Studio lore clipboard (MC-9961; F2) |
| Lore regex search and replace with preview | none found | build (MC-9961) |
| Lore folder nesting | none | left out |
| Hypa list, search, star, edit, delete | `HypaV3Modal.svelte` and `HypaV3Modal/*` | exists |
| Hypa keep newest N, export, copy all | delete-after exists; no export, copy-all or undo (SOURCE grep) | build; keep-N keeps starred, confirm and Undo (MC-9969.16) |
| Hypa AI titles, lore key generation, translation | n/a | left out (MC-9961) |
| One persona to many chats | per-chat bind only (SOURCE `SideChatList.svelte:318-331,441-454`) | build; asks once (MC-9969.18) |

### 1.3 Assets (AssetGod v3)

| Plugin feature | App today | Decision |
|---|---|---|
| Asset folders per character and module | Studio folder doc `risutanium_asset_folders` (`ASSET_FOLDER_KEY`, SOURCE v4 `assetOwnerKeys.ts:10`: on `RisuModule` directly, on a character inside `extentions`), `additional` only (SOURCE v3 `folderCodec.ts:1-24`) | exists (MC-1176) |
| Duplicate finder, merge, bulk delete, search | Studio (SCOUT) | exists (MC-518) |
| ZIP export/import with skip/rename/replace | none | build (MC-9962, MC-9969.3, .16) |
| Bulk rename (normalise, pattern, strip extensions) | single rename (`ownerHistory` `assetRename`) | build; no reference rewrite; preview count (MC-9969.1) |
| Replace contents by matching names | none | build; same preview count |
| Copy `{{image::name}}` tag | none | build |
| Copy/move assets with folder between character and module | none | build as a Studio asset clipboard; Copy only out of a module (MC-9969.2); Move flow per MC-9969.20 |
| Per-character library thumbnail | none | build; library only (MC-9969.15) |
| Full-screen asset viewer | none (MC-9962) | build |
| Random-name convert, group view, recent-import select; image optimiser | — | left out |

### 1.4 Characters (CharacterManagerV5)

| Plugin feature | App today | Decision |
|---|---|---|
| Library, search, sort | Home library (SCOUT) | exists |
| Trash, restore, permanent delete | 30-day Trash, `trashOrigins`, undo | exists (MC-892) |
| Bulk export as one ZIP | per character only (`exportChar` `characterCards.ts:1453-1477`; `exportAllChats` `characters.ts:957`) | build; private picks skipped "restricted" (MC-9969.3, .6, .17; F3) |
| Private memo | none | build (MC-9969.4) |
| Custom list thumbnail | none | build |
| Duplicate a character | none | build per MC-9969.5; private picks skipped (F3) |
| Change log | none | build: 20 rows, event-driven (MC-9969.9, .10) |
| Incremental chat backup | none | left out (MC-9964; #410) |

### 1.5 Module and plugin management

Unchanged: module list and global enable exist; persona-bound module sets, named enable presets, plugin reorder and aliases, and module-manager data import go to T8 (MC-9965, MC-9969.12); editor, CBS dictionary, viewers, optimiser, update checks are left out.

## 2. Data compatibility (issue step 3)

### 2.1 The new field (MC-9967, MC-9968)

- **Name:** `risutaniumCharMeta` (MC-9968). Absent from source today (SOURCE v3 grep of `src`: 0 matches).
- **v1 shape (frozen when T2 merges):**

  ```
  { v: 1,
    entries: [{ chaId, memo?, thumb?, log? }],
    imports?: { <source>: { done?: number, dismissed?: number } } }
  ```

  - `chaId` a non-empty string, unique within `entries`. `thumb` an asset path (`assets/...`), never bytes. `memo` a string of at most 2,000 characters. `log` a list of `[time, kind, count?]` rows; kinds in #1661: `import`, `new`, `dup`, `update`, `avatar`, `trash`, `restore`.
  - `imports` keyed by source name (`cmv5`, `assetGod` in #1661; T8 may add its own). `done` = epoch ms when a library-wide run completed; `dismissed` = epoch ms of "Not now".
  - Entries are an array (a hostile `chaId` such as `__proto__` is inert); `imports` is read only through fixed source names with an own-property check.
- **Readability (F8).** A value is readable only when all of these hold; otherwise it is unreadable:
  - a plain object whose own keys are a subset of `v`, `entries`, `imports`, with `v === 1`;
  - `entries` an array of plain objects whose own keys are a subset of `chaId`, `memo`, `thumb`, `log`, each with the types above, and no `chaId` repeated;
  - `imports`, when present, a plain object whose values are plain objects; a known source's object has own keys within `done`, `dismissed`, each a finite number.
  - The two extension rules below are the only exceptions to "an unknown key makes the value unreadable" (precedent `folderCodec.ts:9-13`).
- **Standing rules** (copied from `folderCodec.ts:23-24`): v1 is frozen once merged; later builds read every earlier `v`, upgrading in memory with no eager rewrite.
- **Unreadable value.** Read as empty and never overwritten.
  - A user-initiated write (memo, thumbnail, "Not now", an import run) is refused with one notice.
  - An event-driven log append (T3) on an unreadable value is skipped with no notice.
  - The prune (2.9) changes nothing on an unreadable value.
  - The asset collectors still read `thumb` strings from it (2.4, F6).
- **Extension rules frozen in v1:**
  1. An unknown source name inside `imports` (any value) is kept byte-equal by every write; a writer edits only the sources it knows.
  2. An unknown log `kind` (a string) is shown as "other change" and kept.
- **Thumbnail write order (F8).** The thumbnail picker (T2) and the thumbnail import (T5) await `saveAsset` and set `thumb` only after it resolved; a failed `saveAsset` writes no path.

### 2.2 store2 placement (MC-9968: config root)

- SOURCE `codec/bodies.ts:13-16`: every field outside `CONFIG_PARTITIONED_FIELDS` lands in the type-11 config root; `split.ts:63-74` implements it; `trashOriginsCarry.test.ts:57-61` guards it.
- No `UNIT_TYPE` entry, no `KNOWN_REQ` token (MC-9968), no `legacy/resolve.ts` deletion line.
- No format bump and no `ASSET_REF_V` bump (`lists/derive.ts:23-28`; confirmed by the Gate 1 reviewer).
- An own unit type is reconsidered only if T2-D1 shows slow config saves (MC-9968).

### 2.3 Dirty tracking and the Studio write scope

- SOURCE `dbChangeEffects.svelte.ts:262-276`: effect 6a deep-snapshots every top-level key except `characters`, `botPresets`, `modules`, `loadouts`, `plugins`, `pluginCustomStorage`. A new root key is covered provided every write goes through the reactive `DBState.db`, never a snapshot copy.
- Module writes through `DBState.db.modules[i]` are covered by the modules partition effect (SOURCE v3 `dbChangeEffects.svelte.ts:153-233`).
- Character writes to non-selected characters are marked by the write hook (SOURCE v3 `dbWriteHook.ts:11-35`); `markCharacterForSave` (`characterSaveMarks.ts:156`) stays the belt-and-braces precedent. A store2 restore installs quietly (`withQuietCharacterInstall`), and a later field write of the installed character still marks (SOURCE v4 `coldCharacterRestore.ts:282-288`).
- **Studio write scope (F2).** `ownerHistory` intents serve only the selected Studio character (or its chat) and the open module (SOURCE v3 `studioSetters.ts:98-135`; `ownerHistory.svelte.ts:1357-1380`). Consequences:
  - T6d and T7a write only the owner opened in Studio (clipboard model).
  - T5's per-owner offer in the Studio asset list writes through `ownerHistory.assetFolder` (the owner is open); T5's library-wide run writes every other owner through `fullOwnerForWrite` and a same-stretch re-check (3.3).
  - A write made outside Studio is tolerated by Studio history: later steps refuse on a stale precondition, and restore points report "changed outside Studio's history" (SOURCE v3 `ownerHistory.svelte.ts:200`, `:1053-1058`).
- **Residency write rule (v4, N1).** Only a full slot can be written. A module stub that gains a field is refused by the encoder (`carryStubAt` throws `moduleStubRefusal(..., 'edited')`, SOURCE v4 `codec/split.ts:1130-1148`, routed at `:1273`; `isRecordedStub` is symmetric, `moduleStubMatch.ts:28-34`), and the loader then refuses that stub as `edited` (SOURCE v4 `moduleLoader.ts:107-111,159-163`). A field written onto a character stub is dropped (`overlayStub` carries five fields, `codec/scoped.ts:241-261`, per the verdict). Every new non-Studio writer therefore acquires a full owner and re-checks it in the write's synchronous stretch.
- The plugin import reads `pluginCustomStorage` and never writes it. A duplicate is a new element, which the identity tracker marks (SOURCE `dbChangeEffects.svelte.ts:657-719`).

### 2.4 Asset lifecycle of the thumbnail (critical contract)

- `collectConfigAssets` (`store2/lists/assetList.ts:7-13,182-228`) and `getUncleanablesSync` (`globalApi.svelte.ts:2155-2291`) must both read the field; `sweepParityFixture.ts` holds them in parity.
- **Read whatever the shape (F6).** Both collectors walk `value.entries` when it is an array and add every `thumb` that is a string, whatever `v`, other keys, or the entry's validity (SOURCE v3 `globalApi.svelte.ts:2285-2289`). Over-keeping is the safe direction.
- The sweep keep-set is the union of every current, retained and pinned manifest's lists, `configAl`, the legacy unit, `residentRefs` (= `getUncleanablesSync(live db)`, SOURCE v3 `store2/maintenance.ts:89`) and `writtenThisPage` (SOURCE v3 `sweep/keepSet.ts:14-21,241-267`). T2-R3a/b isolate each collector (F11).
- The `.rtb` closure uses `configAl` (`rtb/exportClosure.ts:152`); the legacy list calls `collectConfigAssets` (`legacyList.ts:75`).
- **Backends.** Tauri deletes after a 24 h age record; Node needs a third sighting (SOURCE v3 `sweep/run.ts:27-28,59`).
- **Shared paths (MC-9969.5).** A path named by two characters stays kept while either names it. `removeChar` permanent splices only (SOURCE v3 `characters.ts:1398`); inlay cleanup is reference-based (`inlayCleanup.ts:12-15`).
- `ASSET_REF_V` stays 1 (2.2).
- **Older builds (MC-9968, accepted).** A pre-#1661 build keeps the field (config root) but not the thumbnail; the library falls back to the avatar.
- Avatar thumb cache: `buildThumbKeepSet` (`avatarThumb.ts:1481-1499`) adds thumb paths (cosmetic).

### 2.5 Backups and exports

| Path | Behaviour | Evidence |
|---|---|---|
| Full `.bin` fork to upstream | Field rides as an extra key, no warning (MC-9967, MC-2096); thumbnail file goes with all assets | `exportCopyOf` deletes named keys only (`backuplocal.ts:275-349`); full export lists every store asset (`:1772-1774`) |
| Partial `.bin` | Add thumb paths to the profile-image map | `backuplocal.ts:2137-2192` |
| Upstream to fork `.bin` | Field absent: empty meta, nothing created until a write | `resolve.ts:492-504` |
| Fork to upstream to fork | Upstream keeps the unknown root key (INHERITED, MC-2096); its own cleanup may delete the thumbnail, which falls back to the avatar | INFERENCE |
| `.rtb` full | Config unit plus thumb asset through `configAl` | 2.4 |
| `.rtb` settings-only | Not carried (MC-9968). T2 must not add the field to `SETTINGS_FIELDS`, the allowlist (SOURCE v3 `drive/rtb/settingsFields.ts:97`; `:185-187`). `EXCLUDED_BY_NAME` (`:189`) optional documentation (F7) | T2-G6 |
| Card exports (single and bulk) | Memo, thumb and log never written (MC-9967) | T2-G4, T4-G1 |
| Restore points | Whole manifests keep the field and its asset | INHERITED |

### 2.6 Size bounds and the memo commit (MC-9969.9, F5)

| Item | Bound |
|---|---|
| Memo | 2,000 characters, enforced at write. The editor holds typed text locally and commits it to `DBState.db` on blur, after 1 s without typing, and through a leave flush registered with `registerLeaveFlush` (SOURCE v3 `process/saveOnHide.ts:56-68`). The leave flush requests the save itself, as `vaultLeaveFlush` does (SOURCE v3 `keyVaultStore.svelte.ts:429-435`); it writes and requests only when the held text differs from the stored memo. Unregistered on unmount. Not per keystroke, because 6a deep-snapshots the whole field on every top-level change |
| Change log | 20 rows per character (about 40 B each); the 21st drops the oldest |
| Thumbnail | 3:4 centre crop, at most 480x640 and 200 KB, JPEG from q0.82 down; `saveAsset` awaited before the path (2.1) |
| Ceiling (500+ characters) | About 1 MB memos plus 0.4 MB log; T2-D1 measures on the Note 9 |

### 2.7 MC-350 forward migration

None needed: an absent field means empty meta; the v1 rules make later builds read v1 in place; installed Android MVP data has no such field.

### 2.8 Multi-page merge (MC-9969.19, in T2 core)

- Today the fast-forward classifies config one whole field at a time (`classifyConfig`, SOURCE v4 `fastForward/delta.ts:46-66`, called with a record-field skip set at `prepare.ts:936-939`); a parked field becomes one `config:<name>` conflict row whose answers act on the whole values: "theirs" runs `takeField(name, theirsValue)`, "mine" keeps the live value, "both" keeps it and sets the restore point (SOURCE v4 `prepare.ts:956-981`).
- T2 adds `classifyCharMeta(base, mine, theirs)` in `delta.ts` and adds `risutaniumCharMeta` to the skip set in `prepare.ts`. Return type (v4, N2):

  ```
  | { kind: 'keep' }
  | { kind: 'take', value }
  | { kind: 'conflict', preferMine, preferTheirs }
  ```

- **Rule:**
  1. If any present side is unreadable (2.1), fall back to `threeWay` on the whole value; a conflict then carries `preferMine = mine` and `preferTheirs = theirs` (the existing whole-value answer).
  2. Entries are matched by `chaId`. Absent on a side = all its fields absent.
  3. `memo` and `thumb`: per entry, per field `threeWay`. Both sides changed one field differently → that field conflicts.
  4. `log`: union of mine's and theirs' rows, deduplicated by exact row equality, ordered by time then by first appearance, then capped to the newest 20.
  5. Entry removed on one side (prune) and unchanged on the other → removed. Removed on one side and changed on the other → that entry conflicts.
  6. `imports`: per source name, per known sub-key (`done`, `dismissed`) `threeWay`; an unknown source's value `threeWay` as a whole. Both changed differently → that item conflicts.
  7. Order of the merged `entries`: theirs' order, then entries only mine has, in mine's order.
  8. No conflict: result equal to mine → keep; otherwise take the merged value. Any conflict → `conflict` with `preferMine` (every conflicting field, entry or `imports` item resolved as mine has it, everything else merged by rules 2-7) and `preferTheirs` (the same with theirs).
- **Wiring in `prepare.ts` (v4, N2).** `keep` does nothing; `take` calls `takeField`. `conflict` builds the record exactly as the generic park loop builds it (id `config:risutaniumCharMeta`, label setting, choices mine/theirs/both, keepBoth restore-point, preselect both, fingerprint `valueFingerprint` of the whole mine and theirs values, legacy id); the T2 coder factors the record construction out of the generic loop so the two cannot drift. Then:
  - not collecting → park with the legacy id, as today;
  - unanswered → the row is asked, as today;
  - "theirs" → `takeField(name, preferTheirs)`;
  - "mine" → `takeField(name, preferMine)` when it differs from the live mine value, else nothing;
  - "both" → as "mine", and `restorePoint = true`.
  No new conflict-row kind, no change to stored answers, row ids or fingerprints. `takeField`'s guard entry stays `before: base` (SOURCE v4 `prepare.ts:956-959`), the precedent the reviewer confirmed for merged values.
- Upstream relevance: none; the field is fork-only and upstream never merges it.

### 2.9 Meta prune on permanent removal (F1)

- One helper, `pruneCharMeta(db, removed)` in `src/ts/characterMeta.ts`. It takes the database the caller is editing (raw tree or `DBState.db`) and the removed slots. For each removed slot's `chaId`, it removes that entry only when no slot left in `db.characters` (live, cold stub or trashed) carries the same `chaId`. On an unreadable value it changes nothing. It returns whether it changed the value. It never touches assets.
- Called from the permanent-removal sites the inlay cleanup lists (SOURCE v3 `inlayCleanup.ts:5-8`), in the same synchronous stretch:
  1. `removeChar` with `permanent` or `permanentForce`, after the splice (SOURCE v3 `characters.ts:1398-1408`).
  2. `removeTrashedCharacters`, after the filtered list is assigned (SOURCE v3 `characters.ts:1479-1486`).
  3. `repairBootDatabase`, right after the 30-day purge splice (SOURCE v3 `storage/bootRepair.ts:128-135`), on the `db` it repairs, with `markBootWrite()` when it changed the value (SOURCE v3 `bootWindow.ts:32-55`; reviewer confirmed the boot save chain).
- Trash never prunes. A new permanent-removal path must call both cleanups (invariant, stated in the helper's comment).
- Twins: the remaining-slot check keeps the twin's entry (T2-G8).

### 2.10 Private-licence characters (F3)

- Upstream hides configuration and Share/Export for `license === 'private'` (SOURCE v3 `CharConfigPanel.svelte:309,341,425`); Studio hides the asset list and refuses writes (`StudioAssetList.svelte:261`; `studioSetters.ts:124-126`; `ownerModel.ts:131`).
- Rule for every new surface: a private-licence pick, source or target is skipped and counted with the reason "restricted" in the one skip notice (MC-9969.3). Surfaces: T4 bulk Export and Duplicate, T7a import-from-character source picker and paste, T6d paste, T5 folder and thumbnail import from a private owner. Meta-only data (memo, library thumbnail set by the user) is not gated.
- Default keeps the existing enforcement; a different rule would be a maintainer product decision.

## 3. One-time plugin data import (MC-9966, MC-9969.7, .8, .11, .12, .21)

### 3.1 Where the data lives (SOURCE)

V3 `pluginStorage` is one global key map in `db.pluginCustomStorage._coldplugin[key]`. Read on a store2 page with `readPluginStorageValue(db, key, readPluginUnitFromDb(getDatabase))` (`pluginColdStorage.ts:97-114,205-218`), otherwise through `readColdStorageItem` (`v3.svelte.ts:1886-1903`). The importer only calls read functions.

### 3.2 Sources and conflict rules (MC-9969.11: the app's own value wins, with counts)

| Source | Location | Target | Rule |
|---|---|---|---|
| CMv5 memos | pluginStorage `cmv5_memos` `{chaId: text}` (SCOUT) | meta `memo` | app memo wins; unknown chaIds skipped and counted; text over 2,000 cut and counted |
| CMv5 thumbnails | pluginStorage `cmv5_thumbs` `{chaId: data URL}` (SCOUT) | decode, bound (2.6), awaited `saveAsset`, then meta `thumb` | app thumb wins; CMv5 before AssetGod |
| AssetGod character folders | `char.extensions.assetGod.folders` (SCOUT; spelling UNCERTAIN, T5-D1) | the owner's Studio folder doc `extentions[ASSET_FOLDER_KEY]` under the `folderCodec` rules (`createFolder`, `setFolderEntries`, `applyFolderOps`, SOURCE v4 `folderCodec.ts:299,387,508`) | Studio doc wins per asset; unreadable doc untouched; "No folder", fold clashes and non-`additional` names skipped and counted; private owner skipped "restricted"; group slots skipped "group" |
| AssetGod module folders | `module.extensions.assetGod.folders` (SCOUT) | module folder doc `module[ASSET_FOLDER_KEY]` (on `RisuModule` directly, SOURCE v4 `assetOwnerKeys.ts:6-10`) | same |
| AssetGod thumbnail | `char.extensions.assetGod.thumbnail` (SCOUT) | as CMv5 thumbs | after CMv5; private owner skipped "restricted" |
| module-manager data | `__mm_disabledModules__`, `__mmAssetFolders__` (SCOUT) | T8 | MC-9969.12 |
| folder_master_v3, godoforganization_v3 | app's own fields | none | no import |

### 3.3 Offer, decline, manual run, write paths and invariants

- **Offer (MC-9969.8).** For the opened character or module: the memo/thumbnail editor (CMv5), the Studio asset list (AssetGod). Shown only when the source is neither `done` nor `dismissed` and a read-only dry run finds at least one importable item for that owner. Imports that owner's items only (READING R1). The dry run never loads another owner.
  - Write path: meta writes through the T2 writer; the folder doc of the Studio-open owner through `ownerHistory.assetFolder` (one Studio step).
- **Not now (MC-9969.7).** Writes `imports.<source>.dismissed`. No later offer for that source. The manual entry stays.
- **Manual library-wide run (MC-9969.7, .8, .21).** Settings > Data "Import plugin data", progress and cancel, works whether or not dismissed. Two phases.
- **Phase 1, dry run (read only, one owner at a time).**
  - CMv5 memos and thumbnails need no owner read: the source map is keyed by chaId and the target is the root field. Thumbnails are decoded, bounded and saved (`saveAsset` awaited) one at a time and the meta path set after it resolved.
  - Live full character or module: read `extensions.assetGod` from the live slot, read only.
  - Archived character: `readColdCharacterCopy(stub)` (SOURCE v3 `coldCharacterRestore.ts:137-155`: installs nothing, marks nothing, shows nothing). Never `readArchivedCharacter` (alerts per character, `coldCharacterAccess.ts:41-58`). The AssetGod thumbnail found there is imported in this phase (meta root, no owner write); the copy is dropped before the next owner.
  - Module stub (v4, N1): `getResidency()`, then `residency.moduleEntryOf(`${id}#0`)` and `slotIsRecordedStub(stub, entry)`; then `residency.readModule(handle)`, which "reads and assembles the module of `handle` as a copy: nothing is hydrated and nothing is installed" (SOURCE v4 `residency.ts:50-51`). Read its `extensions.assetGod` and drop the body. No residency, no entry, an edited stub, a read error or two holders of the id: skipped and counted "could not be read" (a transient reason, below). Never the stub slot itself, and never the loader in this phase (the loader installs; SOURCE v4 `moduleLoader.ts:182-193`).
  - Result: the list of owners with importable folder items, in library order, each with its computed import (folder names and members), never yet a write.
- **Phase 2, folder writes, one owner at a time (MC-9969.21).** For each owner from phase 1, until cancel:
  1. **Budget.** If the restored bytes still held by characters this run restored and that are not yet put back (`restoredBytesOf(chaId)` summed, SOURCE v4 `process/memory/restoredBytes.ts:42-44`) exceed the run budget, stop: "N not reached: run again to continue" (no `done`). Default budget 64 MB, a soft bar the T5 session measures on the Note 9 (T5-D3).
  2. **Busy window.** `beginBusy('import')` (SOURCE v4 `process/memory/busyActions.ts:93,24-27`). While any busy entry is registered the put-back defers its fire (SOURCE v4 `characterPutBack.ts:211-215`), so the owner is not swapped back to its stub between its load and its write; the same-stretch re-check (step 4) remains the guarantee.
  3. **Acquire.** `fullOwnerForWrite(ref)` (new `src/ts/pluginImport/ownerAccess.ts`):
     - character `{ kind: 'character', chaId }` → `restoreArchivedForWriteQuiet(chaId)`, a new export of `coldCharacterAccess.ts` sharing the existing core of `restoreArchivedForWrite` (sole holder before; quiet `restoreColdCharacter(..., { byChaId: true, quiet: true })` when it is a stub; sole holder found again after; a holder still carrying `coldstorage` is `gone`; `applyCharacterDefaults` on the holder; SOURCE v4 `coldCharacterAccess.ts:80-123`). It returns `ready`, `gone` or `refused` with the `ColdRestoreFailure` reason instead of alerting. `restoreArchivedForWrite` keeps its signature and its alerts (T5-G2).
     - module `{ kind: 'module', id }` → `acquireModule(id)` (SOURCE v4 `moduleAcquire.ts:63-83`). Null → `gone`; `ModuleAmbiguousError`, `ModuleLoaderMissingError` or `ModuleLoadError` → refused with its reason. The production loader installs the body into the stub's slot (SOURCE v4 `moduleLoader.ts:175-193`) and may ask the person about a corrupted lorebook first (`:137-141`); the run waits for that answer as every module load does (Risk 17). Blocked by Q2 until answered.
     - A failure is one counted skip with its reason; no alert from the helper. (A store2 restore whose unit lost alternative replies still posts `announceDroppedAlt` whatever the caller asked, SOURCE v4 `coldCharacterRestore.ts:299-303`; accepted, Risk 13.)
  4. **Write, one synchronous stretch.** `liveFullOwner(ref)` re-finds the owner: exactly one holder of the chaId (`findChaIdHolders`) or module id in `DBState.db.modules`, and that holder `!holder.coldstorage` and `!isModuleStub(holder)` (SOURCE v4 `storage/moduleStub.ts:19`). If it fails, `fullOwnerForWrite` once more and `liveFullOwner` again; if it still fails, skip and count "could not be loaded" (transient). Then, with no await until the assignment: create `holder.extentions` when absent (characters; `applyCharacterDefaults` does not create it); read the current folder doc; unreadable → skip "folder data unreadable"; compute the ops against that doc with the pure `folderCodec` rules (Studio doc wins); apply with `applyFolderOps`; assign the result to `DBState.db.characters[i].extentions[ASSET_FOLDER_KEY]` or `DBState.db.modules[i][ASSET_FOLDER_KEY]`; for a character `markCharacterForSave(chaId)`. Record the applied ops for Undo. Two holders → skip "duplicate id".
  5. **Wait for the save.** `requestSaveNow()`, then `m = getSaveMarkCount()`; wait through `afterNextSaveCommit` until `getCommittedSaveMarkCount() >= m` (SOURCE v4 `globalApi.svelte.ts:964-986,1000-1002`). Then judge by the Studio save-ack rules (SOURCE v4 `studio/edit/saveAck.svelte.ts:1-5`): a character is saved when `!isCharacterUnsavable(chaId)` (`globalApi.svelte.ts:852`) and its chaId is not in `frozenSaveKeysStore`; a module when `moduleCommitVerdict(id) === 'saved'` (`:913-919`). A committed count alone is not enough: it "counts a commit in which the mark's character could not be saved as covering it" (`:898-904`). Saving stopped (`isSavingStopped`, `:951`), not saved, or no commit within the Studio ack ceiling (120 s, `saveAck.svelte.ts:32`): the run stops, "saving did not confirm; run again to continue"; what landed stays in memory for the save loop; no `done`.
  6. `end()` the busy entry.
  7. **Let it unload.** For a character this run restored (a stub when step 3 began): `nominateForPutBack(chaId)`, a new export of `process/memory/characterPutBack.ts` beside `collectStore2Candidates` (SOURCE v4 `:304-326`) that adds the chaId to `pending` and arms, only when `putBackMayRun()`, a residency is registered, the sole holder has a loaded record and it is outside the keep-set; every other check stays in `fire`, which judges by the residency verdict and swaps only on `clean` (SOURCE v4 `:204-301`). Then `requestSaveNow()` (it counts as a mark, so a commit follows, `globalApi.svelte.ts:856-868`) and wait until the sole holder is a stub again, for at most 3 commits; continue either way. The put-back swaps at most one character per fire (`:261-271`), defers characters over 1 MB to a quiet page (`:247-251`), and gives up after 3 dirty verdicts (`:70`); a character it leaves loaded counts toward the budget of step 1. Modules: no unload exists (Q2).
- **`done` (MC-9969.7).** Set only when the run completed with no transient skip ("could not be read", "could not be loaded", "not saved", budget stop, cancel). Permanent skips (restricted, duplicate id, group, unreadable app value, rule conflicts) are listed and do not withhold `done`.
- **Stop points.** Cancel or failure part-way keeps what landed, sets no `done`, reports imported, skipped with reason and not reached. Rerun is safe (skip-if-present).
- **Plugin data is never modified or deleted** (`pluginCustomStorage`, `_coldplugin`, `extensions.assetGod`, `__mm*`, plugin `realArg`).
- **Undo.** Per-owner offer folder import: one Studio step. Meta imports and the library run's folder writes: one undo toast (`UndoAction`, `toastHost.svelte.ts:67-82`). It reverts only values still holding what the import wrote (memo/thumb by equality; folder ops through `invertFolderOp` applied only where `folderOpAtTarget` holds, SOURCE v4 `folderCodec.ts:527,541`), and the `done` marker that run set. The folder reverts run the same per-owner loop as phase 2 (budget, busy window, `fullOwnerForWrite`, same-stretch `liveFullOwner`, commit wait, put-back nomination), because an owner may be a stub again by then (v4, N1). An owner that cannot be acquired is listed "not reverted".

### 3.4 Ticket ownership

CMv5 and AssetGod imports: T5. module-manager and plugin-manager data: T8.

## 4. Incremental backup check (issue step 4)

Unchanged: `.rtb` snapshot lineage and store2 restore points exist; folder-mode incremental snapshots remain #410 (MC-688, MC-2811); #1661 adds no backup mechanism (MC-9964). The field travels in the config unit and its thumbnail through `configAl`; the settings-only `.rtb` does not carry it.

## 5. Ticket split

Common to every ticket:

- **Pre-fix base:** origin/main af5302748.
- **Strings:** `src/lang/en.ts` plus the 7 locales by the translator role, `localeParity` (MC-058), ui-copy skill.
- **Test classes:**
  - R, regression reproducer: fails on the pre-fix base through an existing entry point with a behavioural assertion (not an import or missing-export failure). Every R is DESIGNED, NOT DEMONSTRATED until the ticket session shows the pre-fix failure. Where the producer is new (the T2 writer), an R test builds the stored value as a literal v1 object and does not import the new module; a companion N test asserts the writer emits that literal (MC-329).
  - G, compatibility guard: passes before and after; stated per row.
  - N, new-behaviour guard (including new UI affordances): evidence is the named mutant kill.
  - D, diagnostic.
- **Mutants:** each named mutant must make the named test fail; run in scratch by the ticket session.
- **Fixtures** built like the real producer (MC-329): store2 trees through `codecFixtures` `encodeWith`; folder entries through `charListEdit` group ops; pluginStorage through `writePluginStorageValue` + `writePluginUnitToDb`; cards through `exportCharacterCard`; ZIPs through `zip64Writer` or hand-built with the corruption named; Studio folder docs through `folderCodec` rules; character stubs through the real archive path (`GridCatalog.coldStub` style) or the put-back's own swap (`residency.stubFor`); module stubs as the boot installs them (`moduleStubOf(entry)` of the encoded tree's index entry) with the production `loadModule` registered through `registerModuleLoader`, as the existing stub-use tests do (`ModuleSettings.stubUse.svelte.test.ts`).
- **Skip-and-report (MC-9969.3, .17; F3):** one notice per bulk action listing skipped names with reasons, including "restricted".
- **GridCatalog.svelte** is shared by T1, T4, T2-UI, T3-UI: serialised in that order.
- **StudioAssetList.svelte** is shared by T6a..T6d and T5 (offer mount): serialised (Order).

### T1. Library: bulk "Move to folder", search into folders, order check (MC-9960, MC-9969.13, .14, .17)

Unchanged from v3.

- **Tier:** 1 (manual repair; upstream `characterOrder` shape; existing order undo `postOrderUndo`, `libraryUndo.ts:166,185`). Route: native Sonnet coder, Sonnet Gate 2.
- **Files:** `src/lib/Others/GridCatalog.svelte`; `charListEdit.ts`, `charListOrder.ts`; new `src/lib/Others/orderCheck.ts`; `src/ts/libraryUndo.ts`; lang files.
- **Acceptance:** (1) Move of 3 characters plus 1 folder into B leaves the 3 in B in pick order, skips and counts the folder, Undo restores the order; (2) edit-mode search opens folders with only matching members, flat outside edit mode; (3) Check order reports ghosts, duplicate ids with their folder or root, same-name pairs; (4) Repair keeps the first occurrence in stored `characterOrder` (folder `data` read at the folder's position), removes ghosts and empty folders by `checkCharOrder` rules, never changes same-name pairs, posts Undo; (5) nothing runs while saving holds (`globalApi.svelte.ts:2305,2343-2345`).

| id | scenario | class | pre-fix base and expected failure | fixture | mutant killed |
|---|---|---|---|---|---|
| T1-N6 | bulk menu offers Move to folder; acceptance 1 result | N | n/a (new affordance) | Grid edit mode, folders by group ops | move keeps the source occurrence |
| T1-N4 | folder pick skipped and counted; no folder nested in B | N | n/a | 2 characters + 1 folder | folder nested / skipped without count |
| T1-N7 | edit-mode query shows folders with matches | N | n/a | same | folder opened with all members |
| T1-G2 | outside edit mode the query stays flat | G, passes before and after | — | same | edit-mode check removed |
| T1-N1 | Undo restores the prior order | N | n/a | same | snapshot taken after the move |
| T1-N2 | repair survivor is first in stored order; folder `imgFile`, `color`, `id` kept | N | n/a | group ops + ghost id | display-order or last-occurrence survivor; folder fields dropped |
| T1-N5 | same-name pairs reported, unchanged | N | n/a | equal names, different chaIds | dedupe by name |
| T1-N3 | refuses while saving holds | N | n/a | held loop | hold check removed |
| T1-G1 | folder entries keep only upstream keys (`database.svelte.ts:1972`) | G, passes before and after | — | same | new key on a folder entry |

- **Device:** none. **Dependencies:** none; first on GridCatalog.

### T2. Character meta foundation: memo, library thumbnail, merge and prune (MC-9962, MC-9963, MC-9967, MC-9968, MC-9969.4, .9, .15, .19)

- **Tier:** 2, in two parts: core (no GridCatalog) first, then UI.
- **Route:** Opus coder; opus-reviewer for the changed contracts:
  - **Persisted format:** `risutaniumCharMeta` v1 with the readability rules, the two extension rules and the `imports` block (2.1), frozen at merge.
  - **Asset GC keep-set:** `collectConfigAssets` and `getUncleanablesSync`, reading `thumb` whatever the shape (2.4).
  - **Multi-page merge:** `classifyCharMeta`, its side-preferring conflict values and the `prepare.ts` wiring (2.8).
  - **Persisted lifecycle:** the prune at the three permanent-removal sites, including the raw-tree boot purge and its `markBootWrite` (2.9).
  - **Failure scenarios:** sweep deletes a thumbnail named only by the field; `.rtb`/partial `.bin` omit it; a writer rebuilds `imports` and drops another build's source; an unreadable value is overwritten; a deleted character's private memo travels forever after Empty Trash or the 30-day purge; a surviving twin loses its memo; two pages editing different characters raise a conflict row, or the merge silently drops one side's same-field edit or log rows; answering a meta conflict row drops the other side's edits to other characters (N2).
  - **senior-advisor challenge before implementation** (expensive to reverse on the Android MVP, MC-350). Topics: the per-entry merge (2.8); the freeze rules for unknown keys and repeated chaIds (2.1, F8); collectors reading any shape (2.4, F6); the twin-safe prune and the raw-tree boot site (2.9, F1); config root versus own unit given T2-D1; **N2: the answer semantics of a parked meta row** ("theirs" = merged preferring theirs, "mine" = merged preferring mine, "both" = merged preferring mine plus the restore point; whether "both" should instead keep mine untouched as today's whole-field "both" does).
- **Files (core):**
  - `src/ts/storage/database.svelte.ts` (type near `trashOrigins`; no load-time default)
  - new `src/ts/characterMeta.ts` (read and readability, write with refusal, caps, `pruneCharMeta`, `copyEntry` for T4, `setImportMarker` for T5, `appendLog` for T3)
  - `src/ts/storage/store2/lists/assetList.ts`, `src/ts/globalApi.svelte.ts` (`getUncleanablesSync`)
  - `src/ts/storage/store2/fastForward/delta.ts` (`classifyCharMeta`), `src/ts/storage/store2/fastForward/prepare.ts` (skip set, shared record construction, decision and answer wiring)
  - `src/ts/characters.ts` (prune in `removeChar` permanent/permanentForce and `removeTrashedCharacters`)
  - `src/ts/storage/bootRepair.ts` (prune after the purge, `markBootWrite`)
  - `src/ts/drive/backuplocal.ts` (partial asset map)
  - `src/ts/media/avatarThumb.ts` (`buildThumbKeepSet`)
  - `src/ts/storage/tests/store2/sweepParityFixture.ts`
- **Files (UI):** `src/lib/Others/CharListAvatar.svelte`, `GridCatalog.svelte`, `CharacterSimpleList.svelte` (library only, MC-9969.15); new memo editor component (help line, held text, blur/idle/leave-flush commit; read-only use of `saveOnHide.ts` `registerLeaveFlush`); thumbnail picker in the tile menu; lang files.
- **Acceptance:**
  1. **Memo.** Set, reloaded, exported in `.bin` and full `.rtb`: survives both. Absent from every card export and the settings-only `.rtb`.
  2. **Memo commit.** Text typed then the page hidden (or `pagehide`, or Back flush) with no blur is committed and a save requested; 1 s without typing commits; blur commits.
  3. **Thumbnail.** A 4000x3000 pick becomes an asset within the bound; shows in Grid, List, Simple; the rail, chat header and other surfaces keep the avatar. Kept by the sweep, `.rtb`, partial and full `.bin`.
  4. **Trash and permanent removal.** Trash keeps the entry; Restore shows it. `removeChar` permanent, Empty Trash and the 30-day boot purge each remove the entry of a chaId no remaining slot carries, and keep it when a twin remains.
  5. **Unreadable value.** Unknown `v`, unknown key at root or in an entry, repeated chaId, wrong types: shown as empty, never overwritten; a user-initiated write gives one notice; an event append is skipped silently; collectors still keep its thumbs.
  6. **Merge.** Two pages editing different characters' memos merge with no conflict row; the same character's memo changed differently on both raises the existing `config:risutaniumCharMeta` row; log rows from both sides are unioned once. **Answering the row with "theirs", "mine" or "both" changes only the conflicting character's field; every other character's edits from both sides, and both sides' log rows, are kept (v4, N2).**
  7. **Upstream import.** An upstream `.bin` without the field imports unchanged and creates no field.
  8. **Help line** (MC-9969.4) and **caps** (MC-9969.9).

| id | scenario | class | pre-fix base and expected failure | fixture | mutant killed |
|---|---|---|---|---|---|
| T2-R1 | `deriveConfigAssets` lists the thumb path | R | af5302748: list lacks the path | config with literal v1 field | thumb dropped from `collectConfigAssets` |
| T2-R2 | `getUncleanablesSync` lists the thumb basename | R | af5302748: absent | db with literal v1 field | thumb dropped from `getUncleanablesSync` |
| T2-R2b | both collectors keep a thumb named by `{v:99, entries:[{chaId, thumb, x:1}]}` | R | af5302748: absent | literal unreadable value | collectors gated on readability |
| T2-R3a | `runAssetSweep` (Tauri kind, 24 h age record) keeps a file named only by the thumb, `residentRefs` empty | R | af5302748: file deleted | encoded store2 tree, mock byte store, age record | thumb dropped from `collectConfigAssets` |
| T2-R3b | same sweep where the stored config asset list was derived without the field and `residentRefs` = `getUncleanablesSync(live db with the field)` | R | af5302748: file deleted | encoded tree whose `configAl` lacks the path, live db with the field | thumb dropped from `getUncleanablesSync` |
| T2-R4 | `.rtb` export closure includes the thumb | R | af5302748: absent | encoded tree | collector line removed |
| T2-R5 | partial `.bin` writes the thumb asset | R | af5302748: absent from the asset map | existing partial-backup harness | partial map line removed |
| T2-R6 | fast-forward with base, mine (memo on A) and theirs (memo on B), `collect: true`: no conflict row, both memos in the result | R | af5302748: one `config:risutaniumCharMeta` conflict row | encoded trees with literal v1 values; `prepare` as the fast-forward tests drive it | per-entry rule removed (field back in `classifyConfig`) |
| T2-R7a | `removeChar(..., 'permanent')` removes that chaId's entry | R | af5302748: entry remains | literal v1 value, confirms mocked | prune call removed from `removeChar` |
| T2-R7b | `removeTrashedCharacters` removes the entries of the emptied characters | R | af5302748: entries remain | two trashed characters with entries | prune call removed from Empty Trash |
| T2-R7c | `repairBootDatabase` purging a 31-day-old trashed character removes its entry from the raw db and `markBootWrite` is called | R | af5302748: entry remains | raw db with literal value, clock past 30 days | prune call removed from the boot purge / `markBootWrite` omitted |
| T2-G8 | twin: two slots share chaId X (one trashed); Empty Trash on the trashed one keeps X's entry | G, passes before (nothing pruned) and after | — | twin built as `characterTreeRepair` leaves it | prune by chaId without the remaining-slot check |
| T2-N3 | trash (`removeChar` normal, `trashCharacters`) keeps the entry | N | n/a | same | prune on trash |
| T2-G1 | encode/assemble carries the field byte-equal, incl. `{v:99}` and non-object values | G, passes before and after | — | `encodeWith` | codec drops unknown root keys |
| T2-G2 | full `.bin` export copy and import keep the field | G, passes before and after | — | real export copy + `resolve` | `delete plain.risutaniumCharMeta` |
| T2-G3 | upstream `.bin` without the field: no field after load and save | G, passes before and after | — | upstream-shaped `.bin` | load default creates the field |
| T2-G4 | PNG/JSON/CharX exports carry no memo text or thumb path | G, passes before and after | — | `exportCharacterCard` | memo mirrored into `extentions` |
| T2-G5 | sweep parity: both collectors agree, including the `{v:99}` value | G, passes after (extends the parity fixture) | — | `sweepParityFixture` | one collector line removed / one collector gated on readability |
| T2-G6 | a settings-only `.rtb` of a db with the field does not carry it; `SETTINGS_FIELDS` lacks it | G, passes before and after | — | real settings-only export | field added to `SETTINGS_FIELDS` |
| T2-N0 | the writer's output for memo "m" on chaId A equals the literal used by the R tests | N | n/a | writer | writer shape drifts from the literal |
| T2-N1 | unreadable values (`{v:99}`, a string, unknown root key, unknown entry key, repeated chaId): memo write and marker write refused with one notice, bytes unchanged | N | n/a | literal values | writer replaces with a fresh v1 / unknown key accepted |
| T2-N6 | a memo write keeps an unknown `imports` source and an unknown log kind byte-equal | N | n/a | readable v1 with both | `imports` rebuilt from known sources / unknown kinds dropped |
| T2-N2 | a memo write marks a top-level change and the next pass writes the config unit | N | n/a | registered effects (6a) | write into a `$state.snapshot` copy |
| T2-N4 | thumbnail bound and path form; never a `data:` string | N | n/a | synthetic large image via the canvas seam | inline data URL stored |
| T2-N5 | memo cap 2,000 at write | N | n/a | long string | cap removed |
| T2-N7 | rail and chat header keep the avatar; Grid/List/Simple show the thumb | N | n/a | avatar + thumb | thumb used in the rail |
| T2-N8 | help line rendered once | N | n/a | editor mount | help line removed |
| T2-N9 (v4) | merge conflict with bystanders. Base: X memo "x0", Y memo "y0". Mine: X "xm", Y "ym". Theirs: X "xt", and one log row added on Z. One `config:risutaniumCharMeta` row. Answer "theirs": X "xt", Y "ym", Z's row present. Answer "mine": X "xm", Y "ym", Z's row present. Answer "both": as "mine", plus a restore point holding theirs' tree | N | n/a | trees as T2-R6, answers supplied through `input.answers` | answer takes the whole side (`takeField(name, theirsValue)` / mine kept untouched) / same-field conflict resolved silently |
| T2-N9b (v4) | the meta conflict record equals the record the generic park loop builds for the same whole values (id, label, choices, keepBoth, preselect, fingerprint, legacy), and a stored answer from a previous `collect` round replays | N | n/a | same | fingerprint taken from the merged values / meta row given its own id or choices |
| T2-N10 | merge log union: base [r1], mine [r1,r2], theirs [r1,r3] gives [r1,r2,r3]; a row on both sides appears once; 25 union rows cap to the newest 20 | N | n/a | same | union without dedupe / cap before union / one side's rows dropped |
| T2-N11 | merge with an unreadable side falls back to the whole-field rule and never merges into it; answer "theirs" takes theirs whole | N | n/a | theirs `{v:99}` | per-entry merge over an unreadable value |
| T2-N12 | merge: an unknown `imports` source changed on one side is carried; prune on one side and an unchanged entry on the other removes it; prune versus change conflicts | N | n/a | same | unknown sources dropped / deletion lost / deletion beats a change silently |
| T2-N13 | typed memo text, then a hidden-visibility event (no blur): text committed and a save requested | N | n/a | editor mount, `saveOnHide` leave flush run | leave flush not registered / no save request |
| T2-N14 | typed text and 1 s idle commits; a repeat hide with nothing new writes nothing | N | n/a | fake timers | no debounce / flush writes when unchanged |
| T2-N16 | an event append (T3 `appendLog`) on an unreadable value writes nothing and posts no notice | N | n/a | `{v:99}` | append notice posted / value overwritten |
| T2-N17 | thumbnail pick with `saveAsset` rejecting: no `thumb` written | N | n/a | mocked `saveAsset` | path set before the await |
| T2-D1 | Note 9: config save time with 500 synthetic entries at the caps | D | n/a | synthetic profile | n/a |

- **Device (Note 9):** pick a thumbnail from the Android picker, check it after an app restart (20 MB source, 10 min). Memo: type, press Home within 1 s, swipe the app away, reopen: text kept (5 min). Plus T2-D1.
- **Dependencies:** core first, independent of GridCatalog; UI after T1 and T4 on GridCatalog.

### T3. Change log (MC-9963, MC-9969.9, .10)

- **Tier:** 2 (writes the field). Route: Sonnet coder; opus-reviewer not required if every write is `appendLog` from the T2 writer.
- **Files:** `src/ts/characterMeta.ts` (read-only use unless a kind constant is added); event sites (SOURCE v3 `characters.ts` unless named; v4 additions marked):
  - new: `createNewCharacter` (`:41`), `createNewGroup` (`:47`) (R8 for groups); **v4:** `convertModuleRow` after its push (`process/moduleListOps.ts:155`), kind `new`
  - import: **v4:** `addImportedCharacter` (`characterCards.ts:64-70`), the one funnel for every card import route (`:346,369,1036,1892`), replacing the v3 hook in `src/ts/importBatch.ts`; one row per imported character
  - card update: `src/ts/cardUpdateFlow.ts` (row `update` on the live character)
  - avatar: `selectCharImg` (`:210`), `changeCharImage` (`:293`), the Studio portrait intents
  - trash: `removeChar` normal (`:1329`), `trashCharacters` (`:1602`), `trashFolderMembers` (`:1538`), `trashImportedCharacters` (`:1678`, used by the import Undo, `importUndo.ts:82`)
  - restore: `restoreCharacterFromTrash` (`:1813`), `restoreGroupMembers` (`:1899`)
  - duplicate: T4's `duplicateCharacter`
  - **left out by name (v4):** the card-update snapshot copy (`cardUpdate.ts:433-444`): a trashed pre-update copy with a new chaId; it gets no meta entry and no row (the live character's `update` row records the event)
  - log view in the tile menu; lang files
- **Acceptance:** each MC-9969.10 event appends one row per affected character (bulk events one row each); cap 20 drops the oldest; no timer or polling; newest first, unknown kinds "other change"; a duplicate's log starts with exactly one `dup` row and the source log is unchanged; permanent removal prunes (2.9) and adds no row; an unreadable value skips appends silently; the card-update snapshot gets no row.

| id | scenario | class | pre-fix base | fixture | mutant killed |
|---|---|---|---|---|---|
| T3-N1 | each entry point above appends one row for the right chaId (one case per function, including `addImportedCharacter` reached from two import routes and `convertModuleRow`) | N | n/a | real flows, mocked IO | row to another character / one entry point not wired |
| T3-N4 | bulk import of 3 cards appends one row to each | N | n/a | `importFiles` with 3 synthetic cards (through `addImportedCharacter`) | one row for the batch |
| T3-N5 | duplicate: clone has `[dup]`, source log unchanged | N | n/a | T4 duplicate | source log copied |
| T3-N6 (v4) | card update: the live character gets one `update` row, the trashed snapshot gets no entry | N | n/a | `cardUpdateFlow` with mocked IO | row written to the snapshot's chaId |
| T3-N2 | cap 20 drops the oldest | N | n/a | 25 events | drops newest / off by one |
| T3-N3 | rows hold only `[t, kind, n?]` | N | n/a | card update | row includes card text |
| T3-G1 | no interval timer registered by the meta module | G, passes after | — | module import | `setInterval` added |

- **Dependencies:** T2 core and T4; T3-UI after T2-UI on GridCatalog.

### T4. Duplicate character and bulk export (MC-9963, MC-9969.3, .5, .6, .17)

Unchanged from v3.

- **Tier:** 2 (copies meta through `copyEntry`). Route: Sonnet coder, Sonnet Gate 1 and Gate 2; opus-reviewer if it touches collectors, prune or sweep.
- **Files:** `src/ts/characters.ts` (new `duplicateCharacter`); `src/ts/process/coldCharacter.ts` (load before clone); `GridCatalog.svelte` (bulk menu); `characterCards.ts` (reuse `exportCharacterCard` with a writer and shared progress, `:2211-2234`); `zip64Writer.ts`; chats payload factored from `exportAllChats` (`characters.ts:957`); lang files.
- **Duplicate acceptance (MC-9969.5, .17):** new chaId, placed after its source in the same folder; name plus localised "copy"; card fields and lore deep-copied; `trashTime`, `realmId`, `lastInteraction`, `risutanium_asset_retained` cleared; exactly one fresh first-message chat; memo copied; thumb path shared; log not copied (T3 adds `dup`); cold source loaded first; skipped and counted: folder picks, group picks (READING R7), private-licence picks ("restricted").
  - **Shared files.** Permanently deleting either copy prunes only its own entry and keeps every shared file while the keep-set names it. A new thumb on one copy writes a new asset and changes only that entry; the old file is swept only once no current, retained or pinned manifest and no live entry names it.
- **Bulk export acceptance (MC-9969.3, .6, .17):** formats CharX with assets, CharX without assets (detached clone, main image kept, confirm names what is left out), PNG, JSON (spec v3), chats JSON; folder picks expand, a character picked twice exported once; one streamed ZIP with unique names, each card byte-equal to the single export; private-licence picks skipped "restricted"; failures skipped and listed; cancel leaves no file; preflight per pick (`preflightCardExport`, `characterCards.ts:2179`).

| id | scenario | class | pre-fix base and expected failure | fixture | mutant killed |
|---|---|---|---|---|---|
| T4-N14 | bulk menu offers Duplicate; acceptance items 1-3 | N | n/a | Grid with folder | reused chaId; placed at end |
| T4-N6 | 2 characters + 1 folder + 1 group: 2 clones; notice counts 1 folder and 1 group | N | n/a | Grid edit picks | folder duplicated / group cloned |
| T4-N13 | Duplicate with one private-licence pick: no clone of it, notice counts 1 "restricted" | N | n/a | `license: 'private'` | licence check missing in Duplicate |
| T4-N1 | edit to the clone's lore leaves the source unchanged | N | n/a | same | shallow copy |
| T4-N7 | clone has one first-message chat, the source memo, the source thumb path | N | n/a | source with memo, thumb, 3 chats | chats copied / memo not copied / thumb re-encoded |
| T4-N2 | clone of a cold stub has full fields | N | n/a | cold stub | clone of the stub |
| T4-N3 | next store2 pass writes the clone's unit | N | n/a | registered effects | non-reactive insert |
| T4-N5 | duplicate, permanently delete the source, sweep past 24 h: thumb and card assets kept, clone entry intact | N | n/a | encoded tree, mock byte store, age records | prune removes entries by thumb path |
| T4-N8 | new thumb on the clone: source entry keeps the old path. Case a (single manifest): after the source is permanently deleted and saved, the old file is swept, the clone's kept. Case b: a retained manifest still names the old path: kept | N | n/a | encoded tree; case b with one retained manifest | setter matches entries by path / keep-set ignores retained manifests |
| T4-G3 | two characters naming one path: permanently deleting one keeps the file | G, passes before and after | — | encoded tree | keep-set from the deleted owner only |
| T4-N15 | bulk menu offers Export; N entries with unique names | N | n/a | two same-name characters | same-name overwrite |
| T4-N12 | Export with one private-licence pick among 3: ZIP holds 2, notice counts 1 "restricted" | N | n/a | same | licence check missing in Export |
| T4-N9 | folder pick expands; member picked twice appears once | N | n/a | folder of 2 + one direct | folder skipped / member twice |
| T4-N10 | forced failure on pick 2 of 3: ZIP has 1 and 3, notice names 2 | N | n/a | mocked asset read | abort / silent drop |
| T4-N11 | CharX without assets: main image only; source unchanged | N | n/a | 3 additional assets | stripped from the live character |
| T4-G1 | each card equals the single export, no memo or thumb | G, passes after | — | `exportCharacterCard` | spec v2 |
| T4-G2 | each chats entry equals the `exportAllChats` payload | G, passes after | — | same | folders omitted |

- **Device (Note 9):** bulk export of 20 synthetic characters (200 MB, 10 min). **Dependencies:** after T1 on GridCatalog and after the T2 core.

### T5. One-time plugin import (MC-9966, MC-9969.7, .8, .11, .21)

- **Tier:** 2. Route: Sonnet coder is no longer enough: **Opus coder** (v4) and opus-reviewer, because the ticket now edits the put-back (`characterPutBack.ts`, persisted lifecycle: verdict-and-swap) and the cold write access shared with plugins and MCP. Changed contracts to name: persisted writes into non-Studio owners (residency write rule, 2.3); the put-back nomination; the commit wait before `done`. Failure scenarios: a write onto a module stub fails every later save pass and makes the module unloadable; a write onto a character stub is dropped silently; `done` set while a stub module's data was never read; Undo writes onto a stub; memory grows with every restored owner.
- **Contract:** plugin data byte-equal; unreadable app values never overwritten; second run changes nothing; Not now writes only `dismissed`; `done` only on a completed library run with no transient skip; cancel/failure keeps what landed, no `done`; Undo reverts only still-unchanged values; every non-Studio owner write goes through `fullOwnerForWrite` and a same-stretch `liveFullOwner` re-check, is reactive and marked, and is never made into a copy or onto a stub; one owner at a time, with the commit confirmed before the next (MC-9969.21); a restored character is nominated for put-back; peak restored bytes bounded by the run budget; private owners skipped "restricted"; failures of the quiet helpers post no alert of their own.
- **Files:**
  - new `src/ts/pluginImport/` (`cmv5.ts`, `assetGod.ts`, `offer.ts`, `run.ts`, `ownerAccess.ts` with `fullOwnerForWrite` and `liveFullOwner`)
  - edit `src/ts/process/coldCharacterAccess.ts`: the body of `restoreArchivedForWrite` becomes a private core taking the failure reporter; `restoreArchivedForWrite(chaId)` keeps its signature, `ColdWriteTarget` type and alerts; new `restoreArchivedForWriteQuiet(chaId)` returns `{ status: 'ready', character, index } | { status: 'gone' } | { status: 'refused', reason: ColdRestoreFailure }`
  - edit `src/ts/process/memory/characterPutBack.ts`: new `nominateForPutBack(chaId)` (3.3 step 7); `fire`, the verdict and the swap unchanged
  - read-only use: `src/ts/plugins/apiV3/pluginColdStorage.ts`; `src/ts/studio/history/ownerHistory.svelte.ts` (`assetFolder` for the Studio-open owner); `src/ts/studio/assets/folderCodec.ts`; `src/ts/process/coldCharacterRestore.ts` (`readColdCharacterCopy`, `findChaIdHolders`); `src/ts/storage/store2/moduleAcquire.ts` (`acquireModule` and its errors); `src/ts/storage/store2/residencyActive.ts` and the `Residency` `moduleEntryOf`/`readModule`; `src/ts/storage/store2/moduleStubMatch.ts` (`slotIsRecordedStub`); `src/ts/storage/moduleStub.ts` (`isModuleStub`); `src/ts/storage/characterSaveMarks.ts`; `src/ts/globalApi.svelte.ts` (`requestSaveNow`, `getSaveMarkCount`, `getCommittedSaveMarkCount`, `afterNextSaveCommit`, `isCharacterUnsavable`, `moduleCommitVerdict`, `isSavingStopped`); `src/ts/stores.svelte.ts` (`frozenSaveKeysStore`); `src/ts/process/memory/busyActions.ts` (`beginBusy`); `src/ts/process/memory/restoredBytes.ts` (`restoredBytesOf`)
  - offer: memo/thumbnail editor (T2 UI) and a new `src/lib/Studio/assets/StudioPluginImportOffer.svelte` mounted from `StudioAssetList.svelte` (one mount line; serialised with chain 2, F9)
  - Settings: new row in `src/lib/SettingsShell/data/` hosted by `DataShellPage.svelte`
  - lang files

| id | scenario | class | pre-fix base | fixture | mutant killed |
|---|---|---|---|---|---|
| T5-N1 | CMv5 memos: app memo wins; unknown ids skipped; over-cap cut and counted | N | n/a | `writePluginStorageValue` + `writePluginUnitToDb` | plugin overwrites the app memo |
| T5-N9 | CMv5 thumb taken before AssetGod | N | n/a | both present | AssetGod first |
| T5-G1 | plugin data byte-equal after import, Not now, cancel | G, passes after (no write) | — | same | importer clears the key |
| T5-N2 | completed run: no offer, rerun changes nothing | N | n/a | same | `done` not written |
| T5-N5 | Not now writes `dismissed` for that source only; Settings run still works | N | n/a | two sources, two owners | written for every source / manual run refuses |
| T5-N6 | offer only with importable items; opening loads no other owner | N | n/a | 3 owners, one cold; spy on the cold loader | dry run scans the library |
| T5-N7 | cancel after 1 of 3: owner 1 imported, no `done`, 2 not reached; rerun completes | N | n/a | 3 owners incl. a cold one | `done` on cancel / rollback |
| T5-N8 | owner 2 with an unreadable Studio doc skipped with a reason; owner 3 done | N | n/a | `{v:99}` doc | abort / overwrite |
| T5-N10 | Undo reverts imported memos and folder writes except ones changed after the import | N | n/a | import, edit one memo and one folder, Undo | whole-field snapshot restore |
| T5-N10b (v4) | Undo after put-back: the run wrote archived character A, committed, and A was put back to its stub; Undo restores A again, reverts the folder ops, and after the save pass A's stored unit lacks the imported folder entries; at no point is a field written onto A's stub slot | N | n/a | archived A by the real archive path; residency, archiving on, `formatversion` 5; put-back driven by a selection change and a commit | Undo writes the holder found before the await / Undo without `fullOwnerForWrite` |
| T5-N3 | AssetGod folders: Studio doc wins; folder doc created; skips counted; unreadable doc untouched | N | n/a | both docs | AssetGod wins |
| T5-N4 | data-URL thumbs become bounded assets, `saveAsset` before the path | N | n/a | 3 MB data URL | inline storage |
| T5-N11 | library run over an archived character with AssetGod folders: after the run and a save pass, the stored character unit holds the folder doc; an archived owner with no importable folder items is not restored; a refused quiet restore is one counted skip and no `alertError` (the dropped-alt notice is out of this test's scope) | N | n/a | cold stub by the real archive path; mock store; spy on `alertError` | folder doc written into the `readColdCharacterCopy` result / every archived owner restored / `readArchivedCharacter` or the alerting `restoreArchivedForWrite` used |
| T5-N12 | library run over a live non-selected character and a resident module: next pass writes both units with the folder docs | N | n/a | registered effects, Studio open on a third owner | write into a `$state.snapshot` copy / write through `ownerHistory` (refused `not-selected`) |
| T5-N13 | a private-licence owner with AssetGod folders and thumbnail: nothing written for it, counted "restricted" | N | n/a | `license: 'private'` | licence check missing |
| T5-N14 | two holders of one chaId: folder write skipped "duplicate id" | N | n/a | twin | writes the first holder |
| T5-N15 (v4) | module stub M with AssetGod folders (blocked by Q2 for the load variant). Load variant: the dry run reports M's items from the stored body; after the run and a save pass, M's stored module unit holds the folder doc and the pass throws no `StubRefusedError`. Skip variant (loader throws): M counted "could not be loaded", `done` not set, M's slot still equals its recorded stub | N | n/a | encoded tree, M as the boot installs it (`moduleStubOf(entry)`), production `loadModule` registered; the skip variant registers a throwing loader | module dry run reads the stub slot / module written without `acquireModule` (onto the stub) / `done` set despite a transient skip |
| T5-N16 (v4) | live non-selected character C, loaded earlier, is put back to its stub between the dry run and the write: no field lands on C's stub slot; C is restored again and after the save pass its stored unit holds the folder doc. Variant with the restore refused: counted "could not be loaded", no `done` | N | n/a | residency, archiving on; phase 1 and phase 2 called through their own seams, with the put-back swap (`residency.stubFor`, as `fire` does) between them | direct write without the `liveFullOwner` stub check |
| T5-N17 (v4) | three archived characters with folders, put-back running: each restored character is nominated, and before the next owner is restored the previous one is a stub again; after the run all three are stubs and their stored units hold the docs | N | n/a | as T5-N16, three owners under 1 MB each | no put-back nomination / nomination before the commit wait |
| T5-N18 (v4) | budget: with the put-back unable to run (archiving off) and a budget below two owners' restored bytes, the run stops after the owner that crossed it, reports the rest "not reached", sets no `done` | N | n/a | injected budget; three archived owners | budget check removed |
| T5-N19 (v4) | a restored character whose unit has no `extentions`: the folder doc is written under a created `extentions` and saved | N | n/a | archived character without `extentions` | write without creating `extentions` (throws, owner skipped) |
| T5-G2 (v4) | `restoreArchivedForWrite(chaId)` still alerts once naming the character on a refused restore and on an ambiguous id, and returns `failed` with the message | G, passes before and after | — | existing cold-access fixtures (`coldRestoreReadKinds.test.ts` style) | quiet core used by the alerting export |
| T5-D1 | AssetGod key spelling through the fork's V3 `setDatabase`; unknown character keys survive | D | n/a | V3 API seam, synthetic call | n/a |
| T5-D2 | whether any persisted page reads pluginStorage through legacy cold units | D | n/a | `getResidency` paths | n/a |
| T5-D3 (v4) | Note 9: run over 50 synthetic archived characters and 20 module stubs with folders: peak JS heap, run time, how many stayed loaded | D | n/a | synthetic profile | n/a |

- **Device (Note 9):** T5-D3 (synthetic data, MC-1666).
- **Dependencies:** T2 core (meta), T2 UI (memo editor offer), the chain 2 slot for the `StudioAssetList` mount, and Q2 for the module-stub load.

### T6. Asset tools (MC-9962, MC-9969.1, .2, .3, .16, .20): serialised on `StudioAssetList.svelte`

**T6a. Full-screen viewer and copy tag.** Unchanged. Tier 1. Files: new `StudioAssetViewer.svelte`, `StudioAssetRow.svelte`, `StudioAssetList.svelte`, `assetPresentation.ts`, lang files. Acceptance: View opens full screen with next/previous in the filtered list; Back or Escape closes and restores focus; Copy tag writes `{{image::name}}`, `{{audio::}}` or `{{video::}}` by kind. Tests: T6a-N2 row menu offers View, mutant "focus not restored"; T6a-N1 tag by kind, mutant "always image". Device (Note 9): Back gesture closes the viewer, not Studio.

**T6b. Bulk rename and replace contents by matching name (MC-9969.1).**

- **Tier:** 1 if it reuses existing history op kinds (a new record kind makes it Tier 2, opus, because history bytes are golden-tested).
- **Files:** `src/ts/studio/history/ownerHistory.svelte.ts` (one-step many-rename intent beside `assetRename`); new `src/ts/studio/assets/bulkRename.ts` (planner and the read-only reference count); `StudioAssetBulkBar.svelte`; lang files.
- **Reference count (F4).** `countReferencingFields(owner, names)` in `bulkRename.ts`: `enumerateClassifiedTargets(owner)` (SOURCE v3 `referenceTargets.ts:318-356`), then `scanForName(targets, 'asset', name)` per affected name (SOURCE v4 `src/ts/studio/assets/referenceScan.ts:226`), which matches every engine syntax (`:48-51`). The count is the number of distinct target paths with at least one hit in `matches` or `flagged`; flagged hits and `{{ele::}}` name lists are listed apart. Run on the sliced runner. Never calls `referenceRewrite`.
- **Computed names (v4, E2).** A dynamic name or replacement pattern is a hit only when its literal text contains the name (`containsFolded(ref.name, name)`, SOURCE v4 `referenceScan.ts:247-251`). A fully computed name (`{{image::{{getvar::x}}}}`) cannot be counted; the preview says "names built at run time are not counted".
- **Acceptance:** preview lists old and new names and the count with flagged places apart; the fields scanned are exactly the registry's; chats are not scanned and the preview says so, and says that run-time-built names are not counted (R2); references never rewritten; clashes refused; one undo step; folder entries follow (`carryFolderOnRename`).

| id | scenario | class | mutant killed |
|---|---|---|---|
| T6b-N1 | apply is one step | N | N steps |
| T6b-N2 | a clash is refused | N | clash allowed |
| T6b-N3 | owner naming "old" as `{{image::old}}` in the description, `<img src="old">` in one lore content, `{{raw::old}}` in one regex `out`: count 3 | N | macro-only scan / counts occurrences not fields |
| T6b-N5 (v4) | a `{{image::old_{{getvar::x}}}}` place is listed as flagged apart and counted | N | flagged hits dropped |
| T6b-G3 (v4) | a `{{image::{{getvar::x}}}}` place alone gives count 0 (the scanner's own invariant; the preview's limit line is shown) | G, against the scanner rule, passes after | limit line removed |
| T6b-G2 | a lore entry whose keys contain "old" and content does not: count 0 | G, against the registry rule | lore keys scanned |
| T6b-N4 | after a rename the description still holds `{{image::old}}` | N | references rewritten |
| T6b-G1 | the folder entry follows the rename | G, against the single-rename rule | n/a |

**T6c. ZIP export and import (MC-9969.3, .16).**

- **Tier (v4, E3):** 1 when the import is applied through a composed intent of existing op kinds; a new record kind makes it Tier 2, opus.
- **Composed intent (v4, E3).** Each service intent is its own `applyStudioWrite` call and records its own step (SOURCE v4 `ownerHistory.svelte.ts:367-378,1893-1899`); the Studio list today places inserted rows with a second `assetFolder` call (`StudioAssetList.svelte:951`). T6c adds one service method in `ownerHistory.svelte.ts`, `assetInsertPlaced(owner, array, tuples, placements)`, which builds the insert ops and the folder ops in one `{ kind: 'asset', build }` as `portraitAdd` does (`:1900-1911`). Existing op kinds only; no new record kind. T6d reuses it.
- **Files:** new `assetZip.ts`, `studioImport.svelte.ts`; `ownerHistory.svelte.ts` (composed intent); lang files.
- **Acceptance:** unchanged from v2: directories become folders, deeper paths "Parent / Child" (R5); fold-alike names take the skip/rename/replace choice; `..` and absolute paths refused; corrupt or truncated entries listed, the rest applied as one undo step; confirm above 500 MB (R3).
- **Tests:** T6c-N1..N5 and T6c-G1 as in v2, plus T6c-N6 (v4): an import with two directories is one history step (one Undo restores the list and the folder doc), mutant "insert and folder placement as two intents".
- **Device:** 200 synthetic files from an Android-picked ZIP.

**T6d. Copy or move assets with their folder between a character and a module (MC-9969.2, .20).**

- **Tier:** 2, opus-reviewer, for the Move durability contract. Copy alone would be Tier 1; it ships in the same ticket.
- **Model (settled by MC-9969.20):** a Studio asset clipboard, page memory only.
  - **Copy** (any source) or **Cut** (character source only; a module source offers Copy only, MC-9969.2) in the Studio asset list of the open owner puts a detached snapshot of the picked rows (name, stored path, kind) and their folder names into the clipboard with the source owner key.
  - **Paste (v4, E3).** The user opens the target in Studio and chooses Paste: one `assetInsertPlaced` step (T6c's composed intent) on the selected target. Name clashes take the duplicate choice. A Copy shares the stored file (reference GC, 2.4). The paste's save mark is the mark of that one step.
  - **Finish offer.** After a Cut is pasted, "Finish move: remove N from <source>" is offered in the source once the save loop has committed the paste's mark (`getSaveMarkCount` / `getCommittedSaveMarkCount` / `afterNextSaveCommit`, SOURCE v4 `globalApi.svelte.ts:964-986,1000-1002`). Its preview shows the MC-9969.1 reference count for the source (T6b's `countReferencingFields`).
  - **Finish (v4, N3).** Re-verifies the target at Finish time:
    1. The target is found by its key: a character by `findChaIdHolders(chaId)`, a module by id in `DBState.db.modules`. None: notice "<target> no longer exists; nothing removed". More than one: notice, nothing removed. A stub (`coldstorage` or `isModuleStub`): notice "Open <target> in Studio, then finish here"; nothing removed (opening it restores it, and it stays loaded as the previous selection while the user returns to the source).
    2. `requestSaveNow()`, then `m = getSaveMarkCount()`; wait through `afterNextSaveCommit` until `getCommittedSaveMarkCount() >= m`, bounded by the Studio ack ceiling (120 s, `saveAck.svelte.ts:32`); past it, notice "not saved yet; try again", nothing removed.
    3. In that commit's callback, one synchronous stretch with no await until the delete: the target is found again, sole and full; it is saved by the Studio save-ack rules (character: `!isCharacterUnsavable(chaId)` and not in `frozenSaveKeysStore`; module: `moduleCommitVerdict(id) === 'saved'`; SOURCE v4 `saveAck.svelte.ts:1-5`, `globalApi.svelte.ts:852,913-919`); and `getSaveMarkCount() === getCommittedSaveMarkCount()` (no mark since that commit's snapshot, so the target state read now is the committed one; `committedMarkCount` is set before the callbacks run, `globalApi.svelte.ts:970-972`). If either fails, wait for the next commit (same ceiling).
    4. Per snapshot row: removed only when the source row still equals the snapshot (name and path) and the target holds a row with the same stored path; otherwise skipped and counted "changed in <source>" or "no longer in <target>".
    5. One `assetDelete` step on the source (the selected Studio owner; a source no longer selected is refused `not-selected` by `resolveLiveTarget` and nothing is removed).
  - Failure, decline, reload, crash, or a paste undone in the target leave the rows in at least one owner; Finish never removes a row the target does not provably hold in a committed save. Undo is per owner: the paste in the target's history, the removal in the source's history.
- **Files:** new `src/ts/studio/assets/assetClipboard.svelte.ts`; `StudioAssetList.svelte`, `StudioAssetBulkBar.svelte` (Copy/Cut/Paste/Finish); `ownerHistory.svelte.ts` (use of T6c's `assetInsertPlaced`; no new op or record kind); read-only use of `globalApi.svelte.ts` exports and `frozenSaveKeysStore`; `bulkRename.ts` (read-only use of the count); lang files.

| id | scenario | class | mutant killed |
|---|---|---|---|
| T6d-N1 | Cut, Paste, then a forced failure before Finish: rows exist in both owners | N | removal before the paste |
| T6d-N2 | Cut from character A, Paste into module M, Finish: the save passes write both owners' units, and the final store holds the rows in M and not in A | N | Finish applied before the paste's mark is committed / target not marked |
| T6d-N7 | Finish is not offered while the paste's mark is uncommitted (save loop held); offered after the commit | N | commit check removed |
| T6d-N3 | the folder is carried; a name clash is asked | N | folder dropped |
| T6d-N4 | module source offers Copy and no Cut; a character source offers both | N | Cut offered for a module |
| T6d-N5 | after Copy from a module, its rows and folder doc are byte-equal | N | copy implemented as move |
| T6d-N6 | Paste into a private-licence character is refused "restricted"; clipboard kept; no write | N | licence refusal bypassed |
| T6d-N8 | a source row renamed between Cut and Finish is not removed, counted as changed | N | finish removes by name only |
| T6d-N9 | the clipboard is a detached copy: editing the source after Copy does not change what is pasted | N | clipboard holds live references |
| T6d-N10 (v4) | Cut 5 rows from A, Paste into M, commit, Undo the paste in M, then Finish in A: nothing removed from A; notice counts 5 "no longer in M" | N | Finish checks only the paste-time mark |
| T6d-N11 (v4) | the target character was put back to its stub (or a module target is a stub): Finish refuses with the "Open <target>" notice and removes nothing | N | stub target read as holding or lacking rows instead of refused |
| T6d-N12 (v4) | after the paste commit, one row is deleted in M and the save loop is held: Finish waits; after the commit it removes 4 and counts 1 "no longer in M"; with a mark arriving after the commit's snapshot it waits for the next commit | N | Finish ignores marks after the commit's snapshot |
| T6d-N13 (v4) | module target whose latest commit verdict is `blocked` (module set carried whole for another cause): Finish does not remove until a commit with `saved` | N | module commit verdict ignored |
| T6d-N14 (v4) | Paste of rows from two folders is one step in M's history (one Undo removes rows and folder entries) | N | paste as insert plus folder placement in two steps |

### T7. Organiser (MC-9961, MC-9969.16, .18): three disjoint sessions

**T7a. Lorebook bulk tools in the Studio lore list.** Unchanged from v3.

- **Covers:** multi-select Copy and Paste between characters and modules through a Studio lore clipboard; import entries from another character; regex find and replace with preview.
- **Tier:** 1 (F2). Every write is an `ownerHistory.objEdit` on the owner open in Studio. Reading another owner (import source) is read-only: live characters by reference, archived ones through the quiet `readColdCharacterCopy`, dropped after the copy. A write to any other owner would make it Tier 2 with opus-reviewer.
- **Files:** `src/lib/Studio/StudioLoreList.svelte`, `StudioLorePane.svelte`, `src/ts/studio/edit/loreListOps.ts`, new `src/ts/studio/edit/loreClipboard.svelte.ts`, sliced regex runner (`slicedRunner.ts` pattern), lang files.
- **Acceptance:** pasted entries keep their fields except `folder` (cleared); the source picker for import lists characters except groups and private-licence ones, and a private one reached another way is skipped "restricted"; regex replace previews exactly what it applies, as one step; invalid regex refused; pathological patterns cancelled within budget.

| id | scenario | class | mutant killed |
|---|---|---|---|
| T7a-N1 | Copy in A, open B, Paste: entries in B without `folder`; B's next pass writes it | N | write not through `objEdit` on the selected owner / `folder` kept |
| T7a-N4 | import source picker omits a private-licence character; a clipboard taken from a character later made private pastes nothing and counts 1 "restricted" | N | licence check missing |
| T7a-N5 | import from an archived character reads through `readColdCharacterCopy`: nothing installed, no alert | N | `readArchivedCharacter` or a restore used |
| T7a-N2 | replace applies as one step; preview equals result | N | preview from stale text |
| T7a-N3 | invalid regex refused; pathological pattern cancelled within budget | N | no time slice |

**T7b. Hypa manager extensions in HypaV3Modal.** Unchanged (Tier 1; keep newest N plus starred, confirm with the count, Undo toast that refuses after a later change; tests T7b-N1..N3, T7b-G1).

**T7c. Bulk persona per chat (MC-9969.18).** Unchanged: T7c-N3 the chat list offers a select mode; T7c-N1 archived chat untouched; T7c-N2 one ask with N counting only other-persona bindings, Replace/Keep/dismiss per R4.

### T8. Proposed follow-up: module and plugin management (MC-9965, MC-9969.12)

Unchanged: persona-bound module sets, named enable presets with a mobile/desktop default, plugin reorder and aliases, and the module-manager/plugin-manager data import under the 3.3 rules (including `fullOwnerForWrite` for any module write). Tier 2; Opus coder; opus-reviewer for format and plugin load order; senior-advisor; own designer pass.

### Order

1. **GridCatalog chain:** T1, T2 core, T4, T2-UI, T3 (core then UI). GridCatalog is touched in the order T1, T4, T2-UI, T3-UI.
2. **Studio asset chain (`StudioAssetList.svelte`):** T6a, T6b, T6c, T6d in sequence; T6c creates `assetInsertPlaced` in `ownerHistory.svelte.ts`, which T6d reuses (v4); T5's one-line offer mount takes the next free slot after the T6 step in flight. T6d reuses T6b's `countReferencingFields`.
3. **T5** after the T2 core and T2-UI, plus its chain-2 slot. Its module-stub load waits for Q2; the rest does not. T5 edits `characterPutBack.ts` and `coldCharacterAccess.ts`, which no other #1661 ticket touches.
4. **T7a, T7b, T7c** disjoint; parallel with anything.
5. **T8** when the maintainer schedules it.

### Tier and route check

| Ticket | v3 | v4 | Why |
|---|---|---|---|
| T1 | 1 | 1 | unchanged |
| T2 | 2, opus, senior-advisor | same | side-preferring conflict answers added to the merge contract and the advisor topics |
| T3 | 2 | 2 | writes through `appendLog`; sites corrected |
| T4 | 2, Sonnet gates | same | unchanged |
| T5 | 2, Sonnet coder, opus-reviewer | 2, **Opus coder**, opus-reviewer | edits the put-back and the shared cold write access; residency write rule |
| T6a | 1 | 1 | unchanged |
| T6b | 1 (2 if new record kind) | same | count read-only |
| T6c | 1 (one step from existing intents) | 1 when a composed intent of existing op kinds; 2 if a new record kind | E3 wording |
| T6d | 2, opus | 2, opus | Finish re-verifies the target against a committed save |
| T7a | 1 | 1 | unchanged |
| T7b, T7c | 1 | 1 | unchanged |
| T8 | 2, opus, senior-advisor | same | unchanged |

## Expected files (v4 changes)

| File | Ticket | Change |
|---|---|---|
| `src/ts/storage/store2/fastForward/delta.ts` | T2 | `classifyCharMeta` returns `preferMine`/`preferTheirs` on conflict |
| `src/ts/storage/store2/fastForward/prepare.ts` | T2 | shared conflict-record construction; meta answer path through `takeField` |
| `src/ts/pluginImport/ownerAccess.ts` (new) | T5 | `fullOwnerForWrite`, `liveFullOwner` |
| `src/ts/pluginImport/run.ts` (new) | T5 | two phases, per-owner loop, budget, commit wait, Undo loop |
| `src/ts/process/coldCharacterAccess.ts` | T5 | shared core; new `restoreArchivedForWriteQuiet`; existing export unchanged |
| `src/ts/process/memory/characterPutBack.ts` | T5 | new `nominateForPutBack` |
| `src/ts/studio/history/ownerHistory.svelte.ts` | T6c (created), T6d (used) | composed `assetInsertPlaced` intent |
| `src/ts/studio/assets/assetClipboard.svelte.ts` (new) | T6d | Finish re-verification |
| `src/ts/characterCards.ts`, `src/ts/process/moduleListOps.ts`, `src/ts/cardUpdateFlow.ts` | T3 | event hooks (replacing the `importBatch.ts` hook) |
| `src/ts/studio/assets/bulkRename.ts` (new), lang files | T6b | limit line for run-time-built names |

## 6. UI notes per surface

As v3, with these changes: the Studio asset list row menu and bulk bar gain Copy, Cut (character source), Paste and Finish move (T6d), and Finish shows its "Open <target>", "not saved yet" and "no longer in <target>" notices; the Settings "Import plugin data" run shows per-owner progress (phase 1 reading, phase 2 importing N of M), cancel, and a final notice listing imported, skipped with reasons (transient ones marked "run again"), not reached, and modules left loaded (pending Q2); the memo editor states nothing new beyond the MC-9969.4 help line. Every surface gets a frontend-design pass on Opus before its Gate 2, theme tokens from `src/styles.css` only; copy per `docs/workflow/ui-copy.md`.

## 7. Risks, invariants and settled decisions

### Invariants

- Upstream data and `.bin` lossless in both directions (MC-175/223). The meta field rides the `.bin` as an extra key, never in a card, not in the settings-only `.rtb` (MC-9967, MC-9968).
- No upstream-owned shape changes: `folder` entries, `characterOrder`, `extentions` (except the existing Studio folder doc key), `Chat.bindedPersona`, `hypaV3Data`.
- Plugin data never modified (MC-9966). Unreadable stored values kept (MC-350). v1 frozen at T2's merge.
- Studio-history writes only on the selected owner or open module. Any other owner write goes through `fullOwnerForWrite` and, in the write's synchronous stretch, `liveFullOwner` (sole, `!coldstorage`, `!isModuleStub`); it is a direct reactive write with a save mark, never into a copy, never onto a stub (v4).
- A cross-owner Move never removes a source row unless the target provably holds it in a committed save (v4, MC-9969.20).
- A meta conflict answer changes only the conflicting fields; edits to other characters from both sides survive any answer (v4, MC-9969.19).
- Private-licence characters: no new surface exports, copies or writes their content.
- The meta prune runs at every permanent-removal site the inlay cleanup lists and keeps entries a remaining slot carries.
- No timers or per-send hooks; bulk work streamed or sliced (MC-019); every skip reported (MC-9969.3); references never rewritten (MC-9969.1).

### Risks

1. **Thumbnail GC.** Collector parity break deletes a thumbnail. T2-R1..R5, T2-R2b, T2-R3a/b, T2-G5; opus-reviewer.
2. **Config-root growth.** Caps, the bounded memo commit, T2-D1; own unit back to the maintainer if slow.
3. **Plugin still active** after import overwrites app edits on its next whole-array write (SCOUT). Notice suggests turning it off.
4. **Duplicate chaIds** share one meta entry (accepted). The prune keeps the entry while any twin remains (T2-G8); T1 reports twins; T5 skips direct folder writes to twins.
5. **AssetGod key spelling** unverified (T5-D1); importer reads both.
6. **File contention** on GridCatalog and StudioAssetList: serialised.
7. **ReDoS** in lore replace and the reference count: sliced runner with cancel.
8. **Merge conflicts** on the meta field arise only for same-character same-field edits, prune-versus-change, or an unreadable side (2.8); an answer never drops bystander edits (T2-N9).
9. **Dangling references** after rename or Move (MC-9969.1, accepted): the engine-accurate count is the protection; run-time-built names are not counted and the preview says so (E2); module sources are Copy only.
10. **Abandoning a ZIP entry mid-stream** (T4): INFERENCE; T4 confirms or buffers.
11. **Shared files after Duplicate** rest on reference GC; T4-G3 fails if a direct delete-on-removal appears.
12. **ZIP folder names with "/"** round-trip exactly only as " / ".
13. **Memory of the T5 library run (v4, E1, from source).** A quiet restore on a store2 page installs the character quietly and records it as loaded (`withQuietCharacterInstall`, `residency.hydrate`, `retainOnLoad`, SOURCE v4 `coldCharacterRestore.ts:282-297`). The put-back makes a loaded character a candidate only on a selection change (`onSelection` → `collectStore2Candidates`, SOURCE v4 `characterPutBack.ts:304-342`) and swaps it back after a commit when its verdict is clean, at most one per fire; a dirty verdict marks it and judges it again up to `MAX_DIRTY_VERDICTS = 3` (`:70`); characters over 1 MB wait for a quiet page (`:247-251`); it runs only with archiving on and `formatversion >= 5` (`putBackMayRun`, `:120-126`) and defers while any busy entry is registered (`:211-215`). Without v4's nomination, every restored owner would stay resident until the user's next selection change, so peak memory would grow with the number of archived owners with folders. v4 nominates each restored owner after its commit, waits up to 3 commits for the swap, releases its busy entry before that wait, and stops at the restored-bytes budget; characters the put-back leaves loaded count toward the budget. A quiet restore still posts `announceDroppedAlt` when a unit lost alternative replies (`:299-303`, "Whatever the caller asked (`quiet` included)"): such a run shows that notice once per affected character; accepted, because it reports real data loss and appears for any other load of that character.
14. **Move leaves duplicates** when the user never finishes it (MC-9969.20): visible as rows in both owners, removable by hand. Finish removes only rows the target provably holds in a committed save; a paste undone in the target makes Finish remove nothing (T6d-N10). Residual: a target change in the same task as the commit callback, before its effects mark, is not seen; the rows are then still in the target's memory and saved by the next pass (INFERENCE).
15. **Boot prune persistence.** Settled by the round 2 reviewer's trace (`markBootWrite` → boot window → `saveTimeoutExecute(true)`); T2-R7c asserts the call.
16. **Modules loaded by the T5 run stay loaded (v4).** No module unload exists (`acquireModule` `release` is a no-op, SOURCE v4 `moduleAcquire.ts:60-61,85-86`; `convertModuleRow`'s "release" is the same no-op). Every module stub with AssetGod folders that the run loads stays resident until the app restarts, as after any Studio open or chat use of a module. Not counted by `restoredBytes` (characters only). Q2.
17. **Lorebook question during the run (v4).** The module loader asks the person before installing a body with a corrupted lorebook (SOURCE v4 `moduleLoader.ts:137-141`); the run waits for the answer as every module load does. Cancel still works between owners.

### Settled decisions

The v2 table (former Q1-Q14 and grill G1-G10) stands. Added: Q-A settled by MC-9969.19 (2.8); Q1 settled by MC-9969.20 (T6d); the library run's coverage and one-at-a-time loop settled by MC-9969.21 (3.3).

### Residual readings (none blocks a ticket)

| id | Gap | Recommendation | Blocks |
|---|---|---|---|
| R1 | MC-9969.8 offer: import that owner's items or the whole source | that owner's items only; Settings run does the library | no (T5) |
| R2 | MC-9969.1 "fields that mention the old names" | the Studio reference registry's targets, all engine syntaxes, flagged places apart; chats not scanned, and run-time-built names not counted (v4, E2); the preview says both | no (T6b, T6d) |
| R3 | no numeric size bound for bulk export or ZIP import | no hard cap; confirm above 500 MB; soft bar | no (T4, T6c) |
| R4 | MC-9969.18 negative answer | Replace / Keep existing (bind unbound only) / dismiss | no (T7c) |
| R5 | MC-9969.16 deeper ZIP paths | "Parent / Child" | no (T6c) |
| R6 | MC-9969.17 Duplicate on several picks | allowed, each after its source | no (T4) |
| R7 | MC-9969.5 "group chats are excluded" | read as "group picks are not duplicated"; the other reading is satisfied anyway (no source chats are copied) | no (T4) |
| R8 | MC-9963 memo, thumbnail and log "per character": group slots | group slots get them too; `createNewGroup` logs `new` | no (T2, T3) |
| R9 (v4) | MC-9969.21 "wait for the save, let it unload" for a character the put-back cannot judge now (large, dirty three times, archiving off) | wait up to 3 commits, continue, count it toward the budget; stop at the budget with "run again to continue" | no (T5) |

## Acceptance scenarios

Per ticket in section 5 (T1 acceptance 1-5; T2 acceptance 1-8, with 6 extended by N2; T3; T4 Duplicate and Export; T5 contract and 3.3 phases; T6a-T6d, with T6d Finish steps 1-5; T7a-T7c). Each scenario's tests are in the ticket's table, with class, pre-fix base and fixture.

## Required tests

The per-ticket tables in section 5 are the required tests (id, scenario, class, pre-fix base and expected failure, fixture, mutant). Every R row's base is af5302748 and is DESIGNED, NOT DEMONSTRATED. R rows: T2-R1, T2-R2, T2-R2b, T2-R3a, T2-R3b, T2-R4, T2-R5, T2-R6, T2-R7a, T2-R7b, T2-R7c (all T2; each fails on the base through an existing entry point with a literal v1 value). v4 adds no R row: N1-N3 concern behaviour the plan introduces (the T5 run, the meta answer path, Finish), which does not exist on the base. G rows added in v4: T5-G2 (passes before and after: the alerting export is unchanged), T6b-G3 (passes after; documents the scanner's invariant). Every other new-behaviour test is N with a named mutant.

## Mutants to kill

New or changed in v4 (v3 rows below them; the per-ticket tables list the rest):

| Mutant (breaks one rule) | Test that must fail |
|---|---|
| meta conflict answer takes the whole side (`takeField(name, theirsValue)` for "theirs"; mine kept untouched for "mine") | T2-N9 |
| meta conflict record fingerprint taken from the merged values | T2-N9b |
| module dry run reads the stub slot | T5-N15 |
| module written without `acquireModule` (onto the stub) | T5-N15 |
| `done` set despite a transient skip | T5-N15 (skip variant) |
| direct write without the `liveFullOwner` stub check | T5-N16 |
| Undo writes without `fullOwnerForWrite` / with the holder found before the await | T5-N10b |
| no put-back nomination / nomination before the commit wait | T5-N17 |
| budget check removed | T5-N18 |
| `extentions` not created before the write | T5-N19 |
| alerting export made quiet (shared core used without the alert reporter) | T5-G2 |
| Finish checks only the paste-time mark | T6d-N10 |
| stub target read instead of refused | T6d-N11 |
| Finish ignores marks after the commit's snapshot | T6d-N12 |
| module commit verdict ignored at Finish | T6d-N13 |
| paste or ZIP import as two steps | T6d-N14, T6c-N6 |
| flagged dynamic-name hit dropped (fixture `old_{{getvar::x}}`) | T6b-N5 |
| T3 import hook on `importBatch` only (drop/hub routes miss) | T3-N1 |
| card-update row written to the snapshot | T3-N6 |
| prune call removed from `removeChar` permanent | T2-R7a |
| prune call removed from `removeTrashedCharacters` | T2-R7b |
| prune call removed from the boot purge / `markBootWrite` omitted | T2-R7c |
| prune by chaId without the remaining-slot check | T2-G8 |
| prune on trash | T2-N3 |
| collectors gated on readability | T2-R2b, T2-G5 |
| thumb dropped from `collectConfigAssets` | T2-R1, T2-R3a |
| thumb dropped from `getUncleanablesSync` | T2-R2, T2-R3b |
| field added to `SETTINGS_FIELDS` | T2-G6 |
| unknown root or entry key, or repeated chaId, accepted as readable | T2-N1 |
| event append posts a notice or overwrites an unreadable value | T2-N16 |
| `thumb` set before `saveAsset` resolves | T2-N17, T5-N4 |
| per-entry merge removed (field decided by `classifyConfig`) | T2-R6 |
| log union without dedupe / cap before union | T2-N10 |
| merge over an unreadable side | T2-N11 |
| unknown `imports` source dropped by the merge / deletion versus change resolved silently | T2-N12 |
| memo leave flush not registered / no save request | T2-N13 |
| no idle debounce / flush writes when unchanged | T2-N14 |
| licence check missing in Duplicate / Export | T4-N13 / T4-N12 |
| keep-set ignores retained manifests (T4 fixture case b) | T4-N8 |
| folder doc written into the cold copy / every archived owner restored / alerting reader used | T5-N11 |
| direct folder write into a snapshot copy / routed through `ownerHistory` for a non-selected owner | T5-N12 |
| licence check missing in the T5 folder or thumbnail import | T5-N13 |
| folder write to the first of two holders | T5-N14 |
| macro-only reference scan | T6b-N3 |
| lore keys scanned | T6b-G2 |
| Finish before the paste's mark is committed | T6d-N2, T6d-N7 |
| licence refusal bypassed on paste | T6d-N6 |
| Finish removes by name only | T6d-N8 |
| clipboard holds live references | T6d-N9, T7a-N1 (fixture edits the source after Copy) |
| lore paste written outside `objEdit` on the selected owner | T7a-N1 |
| licence check missing in the lore source picker or paste | T7a-N4 |
| archived lore source read with an alerting or restoring reader | T7a-N5 |

## Risks and trade-offs

See section 7 Risks. Trade-offs taken: the clipboard model costs one extra navigation for cross-owner transfers but removes every cross-owner Studio write; Finish may ask the user to open the target once more or to wait for a save, in exchange for never removing a row the target does not hold; the T5 library run loads archived owners one at a time and waits for each save (slower than a batch: one commit wait and up to three put-back commits per owner with folders) to keep full coverage (MC-9969.21) with bounded memory for characters; modules it loads stay loaded (Q2); the meta conflict answers reuse the existing row, so the user still answers per setting, not per character, but no bystander edit is lost.

## Rewrite alternative

Not required: the round 2 verdict's Simpler path finds no structural cause ("No bounded rewrite of a subsystem is indicated"), and the mechanism reconsideration above agrees from source.

## Finding dispositions

Round 2: N1, N2, N3 FIXED; E1, E2, E3, E4 FIXED (table "Gate 1 round 2 response"). Round 1: F1-F12 and Q-A FIXED (carried table). No finding REBUTTED. One OPEN PRODUCT QUESTION raised by this revision (Q2), from the N1 fix meeting MC-9969.21.

## Premises

| Premise | Status |
|---|---|
| `restoreArchivedForWrite`: sole holder before, quiet byChaId restore, sole holder after, `coldstorage` → `gone`, `applyCharacterDefaults`, alerts on ambiguous and refused (`coldCharacterAccess.ts:80-123`); callers `v3.svelte.ts:877`, `chatAltBridge.ts:125`, `mcp/risuaccess/utils.ts:89`, `group.ts:33`, `playgroundChat.ts:27`, `StudioGroupForm.svelte:197` | REOPENED v4, SOURCE |
| `applyCharacterDefaults` does not create `extentions` (`characterDefaults.ts:21-47`) | REOPENED v4, SOURCE |
| `restoreColdCharacter` options `byChaId`/`quiet` (`coldCharacterRestore.ts:79-99,330-355`); quiet install, hydrate, `retainOnLoad` (`:282-297`); `announceDroppedAlt` regardless of `quiet` (`:299-303`); `noteRestoredBytes` (`:309`); `readColdCharacterCopy` installs nothing (`:137-154`) | REOPENED v4, SOURCE |
| `acquireModule` (`moduleAcquire.ts:55-83`), `release` a no-op (`:60-61,85-86`); production loader registered (`bootDispatch.ts:402`) installs the body (`moduleLoader.ts:175-193`), may ask about a corrupted lorebook (`:137-141`), refuses an edited stub (`:107-111,159-163`); no module put-back (grep of `src/ts` non-test for put-back near module: 0 matches) | REOPENED v4, SOURCE |
| `Residency.readModule` reads a copy, nothing hydrated or installed (`residency.ts:50-51`); `moduleEntryOf` (`:49`); `moduleStubOf`, `isRecordedStub`, `slotIsRecordedStub` (`moduleStubMatch.ts:22-39`); `isModuleStub` (`moduleStub.ts:19`); `moduleStubCopy.svelte.ts` private-read pattern (`:90-120`) | REOPENED v4, SOURCE |
| Encoder refuses an edited module stub (`codec/split.ts:1130-1148`, routed at `:1273`) | REOPENED v4, SOURCE (orchestrator verified the verdict's claim; line numbers re-read) |
| Character stub overlay carries five fields (`codec/scoped.ts:241-296`) | INHERITED FROM the round 2 verdict (orchestrator verified) |
| Put-back: `putBackMayRun` (`characterPutBack.ts:120-126`), busy deferral (`:211-215`), large deferral (`:247-251`), one swap per fire (`:261-271`), `MAX_DIRTY_VERDICTS` (`:70`), candidates on selection (`:304-342`); keep-set (`keepSet.ts:21-31`) | REOPENED v4, SOURCE |
| `beginBusy`, `isBusy`, `BusyKind` includes `import` (`busyActions.ts:24-27,93-145`); `restoredBytesOf` (`restoredBytes.ts:42-44`) | REOPENED v4, SOURCE |
| Commit counters and callbacks (`globalApi.svelte.ts:964-986,1000-1019`); committed count covers an unsavable character's mark (`:898-904`); `isCharacterUnsavable` (`:852`); `requestSaveNow` counts as a mark (`:856-868`); `moduleCommitVerdict` (`:913-919`); `isSavingStopped` (`:951`); `frozenSaveKeysStore` (`stores.svelte.ts:37`) | REOPENED v4, SOURCE |
| Studio save-ack rules and ceiling (`studio/edit/saveAck.svelte.ts:1-5,30-32`) | REOPENED v4, SOURCE |
| `classifyConfig` (`delta.ts:46-66`); `threeWay` (`:26-38`); park loop, record shape, `takeField` and answers (`prepare.ts:936-981`) | REOPENED v4, SOURCE |
| Service intents each one `applyStudioWrite` (`ownerHistory.svelte.ts:367-378,1893-1899`); `portraitAdd` composed build (`:1900-1911`); Studio list's second `assetFolder` call (`StudioAssetList.svelte:951`) | REOPENED v4, SOURCE |
| `scanForName` dynamic-name rule (`src/ts/studio/assets/referenceScan.ts:226-251`) | REOPENED v4, SOURCE |
| T3 sites: `addImportedCharacter` (`characterCards.ts:64-70`, callers `:346,369,1036,1892`); `convertModuleRow` push (`moduleListOps.ts:139-161`); card-update snapshot new chaId and trash (`cardUpdate.ts:433-444`); `modules.ts:88` converts for export only (no insert) | REOPENED v4, SOURCE |
| `ASSET_FOLDER_KEY` on `RisuModule` directly, on a character in `extentions` (`assetOwnerKeys.ts:6-10`); `folderCodec` exports (`folderCodec.ts:299,387,508,527,541`) | REOPENED v4, SOURCE |
| Inlay cleanup list, `removeChar`, `removeTrashedCharacters`, boot purge, `markBootWrite`, twins, `resolveLiveTarget`, private-licence enforcement, reference registry, `registerLeaveFlush`, any-shape collectors, `SETTINGS_FIELDS`, keep-set union, write hook and effects | REOPENED v3, SOURCE (reviewer CONFIRMED in rounds 1-2) |
| Config-root carry, `.bin` export copy, `resolve.ts`, `derive.ts` no-bump rule, `.rtb` closure, partial `.bin` map | INHERITED FROM v2 and the Gate 1 contract checks |
| Plugin data shapes and keys (AssetGod, CMv5, module-manager) | INHERITED FROM SIZING (SCOUT) |
| Upstream keeps unknown root keys (MC-2096) | INHERITED FROM SIZING |
| No full-screen asset viewer (MC-9962) | INHERITED FROM SIZING |
| `zip64Writer` can abandon a started entry | INFERENCE, open to T4 |

## Open items

- **Q2, SETTLED by MC-9969.22 (2026-12-09): option (c), build module unload first as a separate prerequisite ticket (T5m, Tier 2, opus-reviewer for the persisted residency swap; its own sizing and Gate 1 in its session); T5's module-stub load and unload wait for T5m, everything else in T5 proceeds.** Was: open product question. MC-9969.21 says the library run loads each archived character or module with plugin data, writes, waits for the save and "lets it unload". Characters can be unloaded (the put-back, 3.3 step 7). Modules cannot: no module unload exists in the app (`acquireModule`'s `release` is a no-op "until a module can be swapped out again"), so a module stub the run loads stays in memory until the app restarts. Options:
  - **(a) Recommended:** load module stubs anyway for full coverage; they stay loaded until restart, as after any Studio open or chat use of a module; the final notice says how many modules stayed loaded. Peak memory then grows with the number of module stubs that hold AssetGod folders (T5-D3 measures it on the Note 9).
  - (b) Do not load module stubs: list them "open in Studio to import" (the per-owner offer imports them), and withhold `done` while any remain. No module memory growth; coverage of module stubs needs one Studio open each.
  - (c) Build a module unload first (a new put-back for modules: verdict against the acknowledged module entry and a swap back to `moduleStubOf(entry)`), as a separate prerequisite ticket with its own opus review. Full coverage and bounded memory; the most work.
- **MC-9969.19 premise note** (carried from v3): the ruling's parenthetical "(as `trashOrigins` does)" does not match source; the operative content is implemented as written in 2.8. Lane A may correct the parenthetical when folding `Agents/mc/1661.md`.
- **T5-D1** (AssetGod key spelling) settles the read path; synthetic diagnostics by default.
- **T2-D1, T5-D3** need Note 9 run slots (diagnostic, synthetic data).
- **senior-advisor** challenge before T2 implementation (topics in T2 route, N2 included).
- **Not opened:** plugin sources, `C:\Projects\Plugin Export`, the two protected community directories, `Agents/Maintainer-Context.md`, handoffs, the ledger.
- **Artifacts:** `C:\Users\yor42\AppData\Local\Temp\risu-b715\1661\PLAN-v4.md` (this file). Nothing written in any repository; no scratch files. No tests, mutants or `pnpm check` executed (plan stage); every v4 citation comes from reading source at af5302748 in the `1661-builtin` worktree.

## Gate 1 round 3 amendments (orchestrator-carried, binding)

Gate 1 history: round 1 [REJECT] (F1-F12), round 2 [REJECT] (N1-N3, E1-E4), round 3 [EDITORIAL] (D1-D4), all by fresh opus-reviewer instances. Under docs/workflow/gates.md, editorial findings on an accepted plan are carried as numbered checklist items, not a plan rewrite. Each implementation ticket's brief pastes the items that apply to it, and its hand-back answers each as met / not met / amendment requested.

- **A1 (D1, T5m).** Q2 is settled (MC-9969.22): module unload is built first as prerequisite ticket **T5m** (Tier 2; opus-reviewer for the persisted residency swap, contract "a clean loaded module is swapped back to its recorded stub, a dirty one stays loaded"; its own sizing and Gate 1 in its session). Order: T5m runs before T5's module-stub part, in parallel with any ticket that does not touch `storage/store2` residency files. Where the text above says "Q2", "blocked by Q2", "modules: no unload exists", "modules stay resident until restart" (Risk 16) or "modules left loaded (pending Q2)", read: T5m unloads them after it merges. The ticket count is nine implementation tickets plus the T8 follow-up.
- **A2 (D1 interim rule).** Until T5m merges, the library run treats every module stub as a transient skip ("could not be loaded yet"): it does not load it, lists it, and withholds `done`, so the run can be completed after T5m. No T5 test assumes module unload exists (verified in round 3).
- **A3 (D2).** `gone` from `fullOwnerForWrite` is permanent ("deleted") only when no holder of the key exists; `gone` while a holder still exists is transient ("could not be loaded"). An edited module stub (loader `edited`) is a permanent listed skip ("edited stub"), so it does not withhold `done` for good.
- **A4 (D3).** Every commit wait (T5 run step 5, T6d Finish) records the save mark count before the write or request; if it did not grow, or saving has stopped, it stops at once with the same notice instead of waiting out the ceiling. The Settings run refuses to start on a read-only page.
- **A5 (D4, for T5's own Gate 1).** T5's Gate 1 names when the mark count is taken for a module write (for example after `await tick()`, so the modules partition effect has flushed).
- **A6 (senior-advisor).** senior-advisor challenge is required before T2 implementation, topics: per-entry merge and its answer path (N2), v1 freeze rules, any-shape collectors, twin-safe prune and the raw-tree boot site, config root versus own unit given T2-D1.

Verdict files (scratch, hashes recorded at hand-back): round 1 `gate1-verdict.md` sha256 prefix 392efa4b3c70ec85; round 2 `gate1-verdict-r2.md` f2781fa20fa79b1f; round 3 `gate1-verdict-r3.md` 2d7aeb34dc22068c, all under `%TEMP%\risu-b715\1661\`.
