STATUS: COMPLETE (read-only; one scratch file besides this report: %TEMP%\r1a1\pr2278.patch, the PR #2278 diff)

# R-1a1 (#2280) inv1: shared dormant surface for #2192 / #2194

Base: worktree C:\Projects\RisuAI\.claude\worktrees\r1a1 at origin/main b832fc921, clean. No execution beyond grep/read/`gh pr list|diff`. Labels: V = VERIFIED (file:line or command), I = INFERRED.

## SUMMARY (refuted or changed premises first)

1. REFUTED premise: "the four hooks copy an existing clear". Only TWO have precedent. rtbRestoreInstall and rtbBootRestore already run four clears in sequence (grants, stdio approvals, folder links, script approvals). `commitStore2Import` and `commitBootImport` have NO consent clear of any kind today: grep of `clear(ToolGrants|StdioApprovals|FolderConsent|ScriptApprovals)` finds callers only in rtbRestoreInstall.ts and rtbBootRestore.ts (V). A `.bin` import or numbered-backup restore today leaves every `consent/*` file untouched. So the two `.bin` hooks are the FIRST consent-clearing hooks on those paths, with new failure plumbing (below). This is the largest-risk part of the cut.
2. REFUTED premise: "copying folderConsent's clear is dormant". All existing clears write unconditionally, even when the file is absent: `clearFolderConsentForRestore` writes empty v1 (folderConsent.ts:539), `clearToolGrantsForRestore` writes at toolGrants.ts:437, scriptApprovals similar (V). Copied verbatim, `clearScheduleArmsForRestore` would CREATE `consent/schedule-state.json` on every restore, on every platform that reaches the clear, with an absent list. Dormancy needs an explicit rule: absent file -> read, no write, `ok:true` (design decision for the plan; DESIGN B3.3 does not say it).
3. Doc says the leave-out needs "an en key". Actual precedent is THREE keys per kind (`settingsShellDataLeaveOutX(count, unreadable)`, `settingsShellDataKindX`, `backupXConfirm(what, names, more)`), each in en + 7 locales (V, grep of Assistants keys: cn, de, es, ja, ko, vi, zh-Hant, en). Plus a hook-failure message key (the existing `restoreFolderClearFailed`, `restoreScriptsClearFailed` pattern) in 8 files.
4. Anchor drift is widespread but small (table in section 1). Nothing cited is gone; all are +1..+17 lines.
5. #2278 (SR-1) collides with this cut on 11 of the same files, several on the SAME physical lines (section 7).

## 1. Anchor check (current source)

| Doc anchor | Current | Verdict |
|---|---|---|
| folderConsent.ts:22 key | :29 `FOLDER_CONSENT_KEY` | drift +7 (V) |
| folderConsent.ts:45-49 chain/seal | :52-56 (`chain` :54, `sealed` :56) | drift +7 (V) |
| folderConsent.ts:298-303, :454-482, :449-453 (clear) | clear is :510-554; bind seal checks :321-326, getters :457-490 | drift +60; clear is :518-554 (V) |
| tauriDurableWrite.ts:48-52 `isDurableKey` | :48-52 | holds (V) |
| durable_write.rs:503-509 | `write_key_durable_with` :503-509 | holds (V) |
| store_keys.rs:10-11 consent set | :10-11, `consent` in STORE_DIRECTORIES | holds (V) |
| canonicalJson (location unstated) | `src/ts/storage/store2/format/canonicalJson.ts:31`, returns string, THROWS `CanonicalJsonError` on undefined, NaN, cycles, non-plain objects. A different `canonicalJson` returning `string \| null` exists in `studio/history/objectListOps.ts:232` (do not confuse) | V |
| restoreInProgress.ts:71 | :71 | holds (V) |
| rtbRestoreInstall.ts deps `clearFolderConsent` :348-353 | :348-353 holds; but scripts clear follows at :357-362 and seals released :407-413 (grants, stdio, folder, script). The schedule clear slots after :362 or :353; new stop cause joins the union at :61-64 | holds + context (V) |
| rtbBootRestore.ts deps :152-154 | :152-155 deps; gate sequence :338-366; seals released :475-480 | holds (V) |
| storeImport.ts `commitStore2Import` :898 | :907 | drift +9 (V) |
| storeImport.ts `commitBootImport` :1099 | :1110 | drift +11 (V) |
| backuplocal.ts caller :3836 / :3797 | :3853 / :3814 | drift +17 (V) |
| backuplocal.ts reload :3862 | `announceStore2Import(... reloadOntoRestoredState)` :3879 | drift (V) |
| storeRestore.ts:460 | :460 | holds (V) |
| request.ts:715-729 | `slotConnection` proxyKey :718, customModels :725, `usageModelKey` :729 | holds (V) |
| backuplocal.ts `delete plain.*` :410-411 | `delete plain.utilityAssistants` :411; `utilityMemory` :415 (list goes after :415) | drift +4 (V) |
| backuplocal.ts leave-out fn/confirm :1274-1290 | `assistantsLeftOut` :1283, `confirmOmitAssistants` :1291, chain `confirmForkOnlyLeaveOut` :1387, per-kind list :1397-1413, summary input :1418 | drift (V) |
| binLeaveOut.ts :41, :70, :134-135 | union :41-43, input :71-74, summary push :138-143 | drift (V) |
| dataLeaveOutSheet.ts :116, :158 | :116-122 (appItems/named), :161-162 (`leftOutKindLabels`) | drift (V) |
| rtb/settingsFields.ts EXCLUDED_BY_NAME "from :189" | `EXCLUDED_BY_NAME` :189, memory entry :219-220 | holds (V) |
| importTree.ts :112, :289, :465, :288-339 | ImportRequest field `utilityMemory?` :116; overlay Pick :291; overlay body :314-345; prepare Pick :472 | drift +3..+7 (V) |
| importStream.ts:67 | :67 (the `Pick<ImportRequest, ...>` line) | holds (V) |
| storeImport.ts :830-831, :918, :967, :1007 | `pageAssistants` :830, `pageAssistantMemory` :840, calls :927-929, request passthrough :978 and :1018 | drift +9..+11 (V) |
| database.svelte.ts near :1002 | `utilityMemory?` :1012; `utilityAssistants?` :1003 | drift +10 (V) |
| bodies.ts:14, split.ts:63-74/:104-125 | `CONFIG_PARTITIONED_FIELDS` bodies.ts:14; split.ts :63-67 and :106 | holds (V) |
| dbChangeEffects 6a :323-342 | :323-341 | holds (V) |

Template to copy for the registrations is the most recent precedent `utilityMemory` (28 non-test occurrences in 10 files; 82 in 10 test files) (V, count command). Footprint of a config-root list kind: database.svelte.ts, backuplocal.ts (delete + LeftOut + confirm + chain + summary input), binLeaveOut.ts, dataLeaveOutSheet.ts (two switches, both exhaustive with no `default`, so a missed case is a compile error), rtb/settingsFields.ts, importTree.ts (3 spots), importStream.ts, storeImport.ts (page-carry helper, 3 call spots), locales.

Note: `utilityMcpServers` also has a store2 feature token `mcp-servers` (versions.ts:41, manifest.ts:43, split.ts:2042). DESIGN B3.2 row 2 says "store2: none". `utilityAssistants`/`utilityMemory` have no token. I could not tell from source whether a token is needed for older-build protection (MC-350); the design should state it explicitly (UNCERTAIN, I).

## 2. Precedent and per-platform behaviour

- folderConsent.ts: lazy `getAppStore()` import (:33-36), module `statePromise`, one `chain` (:54), `sealed` (:56), `inChain` (:270-281), `clearFolderConsentForRestore` (:518-554): sets `sealed=true` synchronously, runs a chain step, `ok:true` returns `{ok:true, release}` and keeps the seal, `ok:false` releases itself. Unreadable state sets `mode:'unwritable'` and the bytes are kept except at the clear (V).
- `ToolGrantsClear` type: toolGrants.ts:419 (V). Return shape to copy.
- isDurableKey (tauriDurableWrite.ts:48-52): key is durable iff blocks/, coldstorage/, numbered backup, pre-blocks, store2/, store2-commit/fence, or `consent/folder-undo/`. Test list at tauriDurableWrite.test.ts:120-131 asserts DURABLE vs PLAIN, and lists `consent/folder-bindings.json` as PLAIN; adding `consent/schedule-state.json` means adding it to DURABLE there (V). Rust side needs no change: `write_key_durable_with` only checks `store_keys` (V, store_keys.rs:19-31).
- `getAppStore` (appStore.ts:101-110, :62-80): Tauri -> `createTauriFilesStore` (durable route via isDurableKey for the key); Node server -> `createNodeHttpStore` (no durable concept; `consent/*` keys already written there by toolGrants/stdio approvals, no server special-casing found: `consent` has zero hits in server/node/server.cjs, so keys are generic) (V for the Node code, I that the server accepts the key); plain web page -> throws `AppStoreUnavailableError` (:67-69) (V). A schedule reader must treat a throw as unreadable, not as absent.
- Dormant hook platform behaviour with skip-on-absent: Tauri, Node: read returns `bytes:null`, no write. Plain web: restores cannot run (no store), unreachable (I).
- `getAppStoreKind()` (appStore.ts:87) exists; the runner gate is later work, not in R-1a1.

## 3. Hook behaviour when the state file is ABSENT; new failure paths

With the folderConsent-style clear (write empty), a hook would create the file (not dormant) and add one new restore-stopping cause when that write fails. With read-then-skip-when-absent:
- `store.read` throwing (store error) is the only new restore-stopping path per hook. It would be a rarer failure than the clears that already ran, because the grants, stdio, folder and script clears write the same store directory first in the `.rtb` paths (I).
- Paths a user could newly hit, counted by changed outcome type:
  1. rtbRestoreInstall: new `keptStop('nothing-replaced', 'schedule-arms-unwritable', msg)` plus a union member (V pattern :61-64, :351). Seal release must be added to the finally at :407-413 (V).
  2. rtbBootRestore: new `grantsText = ...; return false` branch (pattern :353-366) plus seal release near :475-480 (V).
  3. commitStore2Import: new `refused('schedule-arms-unwritable', msg)`; adds a member to `Store2ImportRefusal` (storeImport.ts:93-111), which flows through `OperationCause = Store2ImportRefusal | BlockedReason` (operationEnd.ts:41); consumers `backuplocal.ts:3860-3862`, `storeRestore.ts:466-468` pass the cause through (V). Hook also needs a seal-release on every non-landed end (refused, declined, unconfirmed?) and must NOT release on `landed` (page reloads). Three callers: backuplocal import, storeRestore numbered-backup restore, plus tests.
  4. commitBootImport: `BootImportEnd` has only `cancelled | finished` (backuplocal.ts:2961 default `{kind:'cancelled'}`; no `refused`). The failure must be `cancelled` with an alert, or a new end kind. DESIGN B3.3 says "boot .bin: entry of commitBootImport" without naming the end kind (UNCERTAIN, needs a plan decision).
  So: 4 new stop paths, 0 reachable when the file is absent and the store is readable. A write failure of an EXISTING file is the only real user-visible new stop.
- A live concern even when dormant: the seal. `sealed=true` is set before the chain step; every non-landed exit must call `release()`, or the module stays sealed for the page life. With no armed state this has no consumer (no runner in R-1a1), so a missed release is invisible until B-1b/R-1a (I). Tests must assert release on every stop path.
- MC-13206 (no new Node-dependent storage writers): the skip-on-absent rule means R-1a1 writes nothing on Node, since arms are never created there (I). Without the rule a Node restore would write `consent/schedule-state.json` (V from precedent).

## 4. `.bin` leave-out warning and locale shape

- Warning appears only when data is present: `present = names.length > 0` then `confirmDuringExport(session, present, ...)` (backuplocal.ts:1234-1243 for MCP, :1291-1300 for assistants); the summary path skips an entry unless names > 0 (binLeaveOut.ts:132-143), and `summary.length === 0` returns true (backuplocal.ts:1419-1421) (V). So absent or empty list stays silent. Edge: a non-array stored container yields `['#1']` and asks (same as MCP precedent, :1226); fine.
- Silent else: `delete plain.utilitySchedules` at backuplocal.ts:411-415 region leaves the page's value (V comment pattern).
- The `.bin` import side keeps the page's own list: `pageX()` carry in storeImport.ts (:830-840 pattern) + overlay `delete database.X; if (request.X !== undefined) database.X = structuredClone(...)` (importTree.ts:314-345) (V). Upstream import therefore keeps the list; the arms hook then disarms (AS-B4).
- Keys: `settingsShellDataLeaveOutAssistants`, `settingsShellDataKindAssistants`, `backupAssistantsConfirm` in en.ts:415, :435, :4906 and each of cn, de, es, ja, ko, vi, zh-Hant (V). New kind needs 3 keys + a hook-failure key, x 8 files = 32 lines (I count). Locale parity test applies; translator writes non-English (AGENTS.md MC-058).

## 5. Shared vs specific

Shared by R-1a and B-1a (candidate R-1a1; I = both plans state it: PLAN 3.1, DESIGN B3.1-B3.3, SIZING "If B-1a lands first, R-1a shrinks"):
- list container, envelope-v1 reader (typed view + raw), unreadable vs inert, scheduleStore.ts, 96 KiB / 4,000 code point bounds, raw-object rewrite.
- state file reader/writer, key, durable key, one chain, seal, `clearScheduleArmsForRestore`, `release()`, unreadable/newer kept, four hooks, B3.2 registrations.
- Arm shape `{hv:1, hash, at}` and a hash helper `SHA-256(canonicalJson({hv:1, item minus {paused, updatedAt}, [model]}))`.

Specific, keep OUT of R-1a1:
- B-1a/#2194: `requestTargetIdentity` (touches request.ts:715-729, DESIGN L-B6), `run` members, model in hash, ledger semantics for runs (`slotAt`, `owner`, `attempts`, `prior`), `day`, `caps`, in-flight set and `release()`'s interrupted conversion (B3.3: release turns claimed entries into `failed: interrupted`; that is runner logic), runner abort cause `restore`, Settings UI.
- R-1a/#2192: `remind` members and inertness rules, `remind` hash without `model` (F10, OI1 (b)), `rev` and `matchedEntry`, the `remind:{notify}` state member, Node localStorage arm store, `canNotify()`, timer, OI1 amendments (a) replace-unreadable-with-empty-v1-plus-readable-`remind` (this belongs to the CLEAR so it is shared in effect; decide whether R-1a1 implements the clear as PLAN 3.1 states it).
- Hash helper design point: make the `model` input optional (caller supplies) and branch on `action`; the request-target helper is B-1a's. `release()` in R-1a1 can only lift the seal; the claimed-entry conversion depends on the runner (I).
- Clear semantic in R-1a1: write `arms:{}` only and keep `ledger`, `day`, `caps`, `remind`, unknown members; unreadable/newer -> empty v1 (PLAN OI1 (a) also keeps a readable `remind`; include it, it is small). Absent -> no write (section 3).

## 6. Size estimate (I; no execution)

Reference sizes (V, line counts): folderConsent.ts 524 / test 633; scriptApprovals.ts 321 / tests 280+148; toolGrants.ts 425 / tests 286+312; mcpServerModel.svelte.ts 612 / test 561; memoryStore.ts 276; canonicalJson.ts 105; binExportAssistantMemory test 442; binImportAssistantMemory test 378; settingsExcludesAssistantMemory test 106; rtbRestoreInstall.svelte.test.ts 1048; rtbBootRestore tests 480+597.
- (a) scheduleList.ts + scheduleStore.ts: 250-330 prod, 350-450 test.
- (b) scheduleState.ts: 220-300 prod, 300-400 test.
- (c) four hooks incl. refusal union/messages and release: 60-100 prod, 120-250 test extending existing rtb/store tests.
- (d) arm hash helper: 30-50 prod, 60-100 test.
- (e) registrations (11 files) plus locales: 80-120 prod (about 32 locale lines of that), 150-250 test.
- Total: about 650-900 prod, 1,000-1,400 test. DESIGN B9 gave 650-850 prod / ~900 test for all of B-1a including UI; this cut omits UI and the runner but adds the registrations and tests, so it is consistent only if tests are kept lean. Tier 2 critical, opus-reviewer at Gate 2 (formats, durability, restore hooks).

## 7. Overlap with open PRs

Command: `gh pr list --repo yor42/RisuTanium --state open --json number,... --limit 50`; `--jq 'length'` returned 1 (V). Only open PR: #2278 `sr1` [claude/sr1] (56 files).

Overlap by file, from `gh pr diff 2278 --patch` hunk headers (V):
- src/ts/storage/database.svelte.ts: hunk @@ -975 (adds `utilityToolRounds?` before; our field goes ~:1012-1017); adjacent, textual conflict unlikely, semantic none.
- src/ts/drive/backuplocal.ts: hunks -394 (a `delete plain.utilityToolRounds`), -1171 (new LeftOut/confirm functions), -1364, -1390 (chain), -1398 (summary input). Same append points we use: CONFLICT likely (same adjacent lines in the chain list and summary-input line :1418).
- src/ts/drive/binLeaveOut.ts: hunks -31, -60, -121: same union/input/push anchors: conflict likely.
- src/ts/setting/dataLeaveOutSheet.ts: hunks -99, -152: same two switches: conflict likely.
- src/ts/drive/rtb/settingsFields.ts: hunks -90, -101, -179: SR-1 adds an allowed field (`utilityToolRounds: num` in SETTINGS_FIELDS) and a rule; ours is an EXCLUDED_BY_NAME entry; hunk -179 is near the rules table, ours is near :219; likely clean.
- src/ts/drive/storeImport.ts: hunks -795, -908, -964 (the :978 `request` line), -1004 (the :1018 line). Same physical long lines we must edit: CERTAIN textual conflict on both request lines.
- src/ts/storage/store2/legacy/importStream.ts: hunk -64 edits the SAME `Pick<ImportRequest ...>` line :67: CERTAIN conflict.
- src/ts/storage/store2/legacy/importTree.ts: hunks -96, -286, -307, -462: the same `Pick` lines (:291, :472) and the overlay block: CERTAIN conflict on the two Pick lines.
- src/lang/en.ts (+ 7 locales): hunks near :407, :428, :4895, :6146; our keys near the Assistants keys (:415, :435, :4906): adjacent, conflict likely.
- No overlap found with rtbRestoreInstall.ts, rtbBootRestore.ts, tauriDurableWrite.ts, folderConsent.ts (not in PR file list) (V).
Consequence: R-1a1 and SR-1 should be serialized (ownership rules, shared files). The later one rebases all long `Pick<...>` lines by hand. SR-1's hunks are also a fresh, mergeable demonstration of the registration pattern (it adds `utilityToolRounds` to the same lists); if SR-1 merges first, R-1a1's registration is a straight copy of the post-merge state. (Ordering is the orchestrator's call.)

## 8. Load-bearing risks

1. `.bin` hooks are new behaviour on a path that today never touches consent; a mistake affects every `.bin` import and numbered-backup restore (4 callers: backuplocal ×2, storeRestore ×1, tests). Seal release on every non-landed end.
2. Clear-writes-when-absent vs dormancy (section 3).
3. Anchor drift of the backup registrations; exhaustive switches in binLeaveOut/dataLeaveOutSheet make misses compile errors (good), but `Pick<ImportRequest>` lists are four long lines edited in four files; a missed one is a type error only if the field is used.
4. `canonicalJson` throws on non-JSON values (proxy cycles, undefined members): the 96 KiB bound check on a live `$state` list must run on a plain-JSON copy (precedent `toPlainJson` in storeImport.ts:804); otherwise the writer throws instead of refusing (I).
5. Store2 feature token question (section 1).

## UNCERTAIN / observations needed

- Does `commitBootImport` need a new end kind? Settle by reading `BootImportEnd` consumers (backuplocal.ts:2961, :3829, :3899).
- Does older-build protection require a manifest feature token like `mcp-servers` (versions.ts:41)? Settle by reading what `assistants`/`memory` did and the MC-350 rule; not done.
- Whether the Node server accepts `consent/schedule-state.json` as a key: no execution; precedent says yes.

## Scratch artifacts
%TEMP%\r1a1\pr2278.patch (PR #2278 diff, outside repo). Nothing written in the repository.
