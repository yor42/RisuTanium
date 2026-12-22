STATUS: COMPLETE (read-only survey; no code run, no tests run)

# #2636 sizing survey: assistant access manager (D1-4), auto-create, #2510 grant-path file changes

Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/accessdesign, HEAD 691c97519 (origin/main). Paths are relative to it. All claims are from source read at that HEAD unless marked INFERRED.

## Summary (read first)

1. REFUTED PREMISE (cheap but important): turning on a grant needs more than "pass grants to buildTurnScope". `advertisedFor` offers folder tools only when `input.folder` is set and belongs to the run's workspace (`src/ts/process/utility/advertisedFor.ts:37,59`); its input type has no `grants`. `TurnScopeInput` does add `grants?` (`turnScope.ts:8-12`) and `applyTurnScope` copies it (`turnScope.ts:54-56`), but a grant-only run would be handed zero folder tools. So the wiring stage must change `advertisedFor` too (gate and tool schema side, D1-3 built them: `folderTargetOf`, `FOLDER_GRANT_ARG`).
2. `openFolderRun` has NO production caller (grep over src excluding tests: only the definition `folderGrants.ts:347`). Same for `pickFolderGrant`, `createFolderGrant`, `narrowFolderGrant`, `revokeFolderGrant`, `listFolderGrants` outside boot reconcile/undo, and `setFolderGrantRunProbe` (`folderGrants.ts:284`, no non-test caller). So no UI creates a grant today (CONFIRMED by grep of `src/lib`: no file imports folderGrants).
3. Merged on main: D1-1b-pre, D1-1a, D1-1b, W2-pre, D1-1c, D1-2 (a, b), D1-3 (a, b, c). NOT merged: BG-1 (no `src-tauri/src/folder_fs/plans.rs`), BG-2, BG-3, D1-4 (no `FolderAccessManager`), D1-5.
4. The grants file v1 already has the `auto:{"create":n}` field (stored, validated, never set, never honoured). A v2 is mechanically simple (see 2) but the v1 reader rejects ANY change, so every new field forces a version bump.
5. #2608 (Node S3b-1b) touches the TS workspace tool-grants store (`toolGrants.ts`, `consent/workspace-tool-grants.json`), not the native grants file. Overlap with desktop work is concept-level plus shared TS files (see 6).

## 1. Merged versus not merged

Evidence: `git log origin/main --merges` and file existence.

| Stage | Status | PR / commit |
|---|---|---|
| D1-1b-pre (held_file.rs extract) | MERGED | #2189 (`9f205b1bf`, `b982b112d`) |
| D1-1a native memory authority | MERGED | #2209 (`e4a538afa`, `d9d81c2dd`) |
| D1-1b persistence + identity | MERGED | #2224 (`8f255fc28`, `bc43fe24b`); fix #2227 |
| W2-pre | MERGED (docs) | #2226 |
| D1-1c network lift | MERGED | #2236 (`2b8e130c3`, `b12d48034`) |
| D1-2 TS store, consent lifecycle | MERGED | d12 #2255 (`2ffcc6c16`), d12b #2281 (`82b6ea08b`) |
| D1-3 gate, tools, undo, audit | MERGED | d13a `55fc1a960` (#2284), d13 #2299, d13b #2312 (`1609eb79c`, #2292), d13c #2320 (undo journal v2, grant undo runs) |
| BG-1 native plan ledger + allowance | NOT merged | `plans.rs` absent; BATCH-GRANT design only (#2221 `0ac1d2d38`, docs) |
| BG-2 plan tool, BG-3 opt-in and skip | NOT merged | no code |
| D1-4 access manager | NOT merged | no `FolderAccessManager`, nothing in `src/lib` imports `folderGrants` |
| D1-5 PC rows | NOT done | needs D1-4, D1-1c, D2-1 |
| Assistants view (#2289 M3, #2290 M4) | MERGED | m3 `e111a99b7`; M4 #2329. Components `src/lib/Manager/ManagerAssistants.svelte`, `ManagerAssistantList.svelte`, `ManagerAssistantDetail.svelte` (260 lines, imports at lines 2-20) |

Stale-citation note: D1-DESIGN section 13 says D1-4 lives at `src/lib/Hybrid/FolderAccessManager.svelte`; `src/lib/Hybrid` does not exist. Assistants UI is `src/lib/Manager/ManagerAssistant*.svelte` (M3/M4), so the access manager is a new component mounted in `ManagerAssistantDetail.svelte` (sibling pattern: `ManagerAssistantVoice`, `ManagerStartupResume`, `AssistantMemoryControls`).

## 2. The grants file today

- Path: `<app_local_data_dir>/.folder-roots.grants.json` (`src-tauri/src/folder_fs/grants_file.rs:1,40`; path fn `commands.rs:427`). Held open on Windows from plugin setup to exit (`grants_file.rs:24-27`, `lib.rs:1005`, exit hook `lib.rs:1202-1204`).
- Version: `{"v":1,"grants":[...]}`; `EMPTY_V1` (`grants_file.rs:45`). Only Remembered grants of an assistant subject are written (`encode`, `grants_file.rs:196-217`).
- Row fields: `id` (32 hex), `subject{kind:"assistant",id}`, `canon`, `ident{vol,file}|null`, `rights[]`, `at` (unix ms), optional `auto{create:1..=50}` (`RowIn`/`RowOut`, `grants_file.rs:75-126`). `AUTO_CREATE_MAX = 50` frozen (`:50`). `auto` requires the Create right else unreadable (`:172`).
- Strictness: `deny_unknown_fields` at every level (`:68,76,90,97,105`); `v` must be exactly 1 (`decode`, `:144`).
- Unknown/newer version: `decode` returns `None`; `install` calls `file.mark_unreadable()`, loads zero grants (`:316-321`), store label `unreadable`, log "remembered grants are not honoured this session" (`:377-378`). File kept byte for byte; only `grants_revoke_all` / its exit retry replaces it (`grants.rs:856-865`, `grants_file.rs:288-296`). `persist` refuses writes while unreadable (`writable`, `:255`), so a v2 file read by a v1 build blocks all remembered grants until revoke-all. Rollback is therefore lossy-by-refusal, not corrupting.
- TS reader: `parseList` fails the whole reply on a malformed entry or an unknown store word (`folderGrants.ts:126-`); `FolderGrantView` has no `auto` field (`folderGrants.ts:29-38`), so TS cannot see or set `auto` today.
- Writers: `persist` after create/narrow/revoke/revoke-subject (`grants.rs:820,830,847`). Commands registered `lib.rs:1140-1149` (pick, create, narrow, revoke, revoke_subject, revoke_all, list, run_open, run_close, page_reset).
- `auto` today: stored, written back, dropped on narrow without Create (`grants.rs:814-816`), never set by `folder_grant_create` (`CreateArgs` has no auto; `grants.rs:779-800`), grep of `commands.rs`/`write.rs` for auto: no matches. Rights set: Discover, Read, Create, Modify, Move, Delete (`grants.rs:83-92`).

What v2 must add (INFERRED from MC-14600 and #2510):
- A saved "always" tier for file changes per grant (create/modify/move; delete is separate switch per MC-14398): one new row key (for example a tier object holding the grant `rev` or an epoch it was given under, because narrow bumps `rev`, `grants.rs:817`, and a saved cover must not survive a rights change). Delete tier slot only if the grant path takes a delete "always" (MC-14398 keeps real-folder delete behind its own switch).
- `auto.create` set path: create/re-pick must carry `auto` (BG-3), plus TS view field.
- Migration: `decode` accepts v1 and v2; v1 rows load with the new keys absent (all new keys optional, `#[serde(default)]`); `encode` writes `"v":2` (or keeps v1 until a row uses a v2 key, so an unused build stays v1-compatible). Mechanically simple: one version gate, one optional field, no row rewrite, no ordering. Required test class: v1 round trip, v2 with new key, v3 stays unreadable and kept, mixed. Cost of the bump: older builds treat the file as unreadable (see above); the fork has never shipped and desktop folder grants have no live users (MC-011/MC-350 boundary: Android only), so no field data exists to migrate.
- Critical contract: persisted read/write format and consent lifecycle (opus-reviewer class).

## 3. Seams: what exists, what is missing

Native (all registered, all exercised by tests only):
- pick: `folder_grant_pick` (claim, canon, label) `commands.rs:~760`; create: `grants.rs:779`; narrow `:806`; revoke `:826`; revoke subject `:838`; revoke all `:856`; list `:869`; run open `:874` (max `OPEN_GRANTS_MAX`, undo single-grant rule `:876`).
- Native durations: Once (needs `run`), Session, Remembered (assistant only) `grants.rs:786-790`.

TS wrappers `src/ts/process/mcp/folder/folderGrants.ts` (503 lines): `pickFolderGrant` (:361), `createFolderGrant` (:375, input claim/subject/rights/duration/run), `narrowFolderGrant` (:391), `revokeFolderGrant` (:399), `revokeFolderGrantsOfSubject` (:327), `revokeAllFolderGrants` (:335; used only by `folderConsent.ts:565` at restore), `listFolderGrants` (:320), `openFolderRun` (:347), `openUndoRun` (:356), `closeFolderRun` (:407), `folderGrantsAtBoot` (:490; `bootstrap.ts:604`), `registerFolderGrantsDeleteStep` (:517; `bootstrap.ts:126`). Gating through `gatedCall`: sealed, assistant no longer accepts work, page reset (:15-19).

Run side (D1-3):
- Types `ToolLoopGrantEntry {alias, grant, handle, rights, rootKey, sub, duration}` and `ToolLoopGrants {run, entries}` `toolLoop.ts:134-150`; set only via `applyTurnScope` (`turnScope.ts:54`). Target resolver `folderTargetOf` (`folderApproval.ts:~130-150`: run holds a workspace folder or grants, never both; alias exact match). Gate right check `folderGate.ts:217-219`; subject-holds check `folderGate.ts:34-44,315-318`; authorize rights check `toolAuthorize.ts:466-473`. Undo: `folderUndoRun.svelte.ts` (uses `folderGrantSubjectRunning`).
- Caller gap (exact): `utilityConversation.svelte.ts:2030-2031` builds the scope with `folder: runFolder` only (no `grants`); `schedulePrepare.ts:323`, `scheduledRun.ts:439`, `subRun.ts:56` build read-only/pure scopes with no grants. A producer would live where `runFolder` is resolved (`utilityConversation.svelte.ts:1992-2000`), must: list assistant grants, `openFolderRun(subject, ids)`, build entries (alias unique per grant, rootKey = folderRootKey of canon, handle, rights, duration), pass `grants` into `buildTurnScope` AND make `advertisedFor` offer folder tools for it, and `closeFolderRun` in `finally` (docs at `folderGrants.ts:343-345`: close even when all refused). Also `setFolderGrantRunProbe` must be set so `folderGrantSubjectRunning` is true during a run (no production caller today), else assistant delete / seal logic and undo-run barrier see no run.
- MC-14517 obliges a security re-review of binding (bind must grant no folder authority) in the ticket that wires `openFolderRun`.
- Mutual exclusion: `folderTargetOf` returns null when the run holds both a workspace folder and grants (`folderApproval.ts`), so the producer must choose per run (workspace folder wins today by being the only one set); the product rule for an assistant bound to a workspace that also has grants is OPEN (UNCERTAIN, maintainer/designer to decide).
- Is there UI that creates a grant today: NO.
- Manager location: new component in `src/lib/Manager/` mounted from `ManagerAssistantDetail.svelte`; needs: pick (native dialog via `pickFolderGrant`), rights checkboxes (D-07: write rights need Read, `grants.rs:120-139`), durations (once is run-scoped so manager offers Session/Remembered only; Once is for a run-time prompt), narrow, re-pick to widen, revoke, revoke all (the revoke-all control: `revokeAllFolderGrants`), indicator, strings in `src/lang/*` x8 with localeParity, ui-copy + translator.

## 4. Auto-create: built versus missing

Built (v1 only): per-grant `auto.create` field persisted and validated (`grants_file.rs:104-108,169-177`); constant `AUTO_CREATE_MAX=50`; native `Grant.auto` field (`grants.rs:284`, default None `:451`); narrow-without-Create clears it (`grants.rs:814-816`); design tests in `grants_file_tests.rs:420-520,942-969`.
Missing: any command or arg that sets it (create/re-pick), view field in `grants_list` and TS `FolderGrantView`, native ledger and allowance (BG-1: `plans.rs`, 4 codes, arming/`OnceArm` extension, runnable twin `folderRunnable` exists in TS only as `folderTier.ts:60` for the workspace tier), per-run count "run-open count" and cap, gate skip for create-when-not-found (BG-3), audit `dec:"auto-create"`, runnable exclusion on the grant path (TS `folderRunnable` is reusable; BG-1 designs a native twin), journal per create, UI opt-in control with the 3.9 statement. Note BG-3 depends on BG-1, D1-3, D1-4; BG-1 is a large native stage (design size INFERRED 650-900 Rust lines plus tests, Tier 2 critical). Question for the decision: whether auto-create needs BG-1's ledger or only a smaller native counter (UNCERTAIN: BATCH-GRANT-DESIGN 3.9 ties the allowance to run-open arming; read section 2.2/3.9 before cutting).

## 5. Workspace file-changes tier (#2411): location and reuse

Location: `src/ts/process/mcp/folder/folderTier.ts` (leaf: key `folder-write`, URL `internal:folder`, `RUNNABLE_EXTENSIONS` and `folderRunnable` :39-77, `ceilingAllows` :83, `folderTierEligible` :99, per-reply `reserveFolderCover` WeakMap by `ToolLoopState` :112-125, limit constants default 20, min 1, max 50 :26-31); delete switch `folderDeleteSwitch.ts`; saved rows `toolGrants.ts` (`addFolderTierGrant` :439, `lookupFolderTierGrant` :307, `FORMAT_VERSION=2` :28, workspace-keyed, epoch for deletes); decision flow `toolAuthorize.ts:606-690,770-790,857-880` (this reply allowance via `folderTierAllowanceKey`, saved always via `addFolderTierGrant`, switch/epoch race checks); UI `AdvancedSettings.svelte` list of rows (tests `WorkspaceToolGrantsFolderTier.svelte.test.ts`).
Why it does not cover grants: `folderTierEligible` requires `target.kind === 'root'` (`folderTier.ts:100`); rows key on workspace id and root key, not grant id.
Reusable as is: runnable test, per-reply counter (keyed by loop state, so a grant run counts the same), limit reader, `ceilingAllows` (comment says no run sets `authorityCeiling` yet, `toolLoop.ts:109-113`), the card/this-reply flow shape, journal "keep" requirement (`binding.undo==='keep'`; Once grants never journal, `folderGate.ts:292,308`, so Once grants stay card-per-change).
Needs new: eligibility for `kind==='grant'` (rights must include the change right), a saved row bound to grant id plus `rev`/epoch (v2 file row key, section 2), this-reply allowance keyed by grant id (the current key is per workspace), lookup/add/remove with revoke/narrow invalidation, settings or manager listing of "always" rows, copy for the card's offer on a grant. Changed contract: consent/authority enforcement and persisted format (opus-reviewer; name the failure scenario: a stale saved always covering a rights-changed, re-picked or revoked grant).

## 6. #2608 (Node S3b-1b) overlap

`gh issue view 2608`: OPEN, Tier 2, opus-reviewer; content: conditional grant writes on Node (C6), `assistant:*` tier rows stamped with the workspace switch epoch (P7), K7/K8 readers, delete slot as on desktop, switch-off removal, settings switch and "Always for this assistant" (MC-14697), grants list status, en + 7 locales. Depends on #2457 tickets W1b, W2a, W2b. Plan: `Agents/stages/2454/PLAN-S3b-S4a.md`.
Overlap (INFERRED from the issue text and source): (a) `toolGrants.ts` (assistant-keyed tier rows, epoch) and `toolAuthorize.ts` tier flow are shared files: serialize or order against any grant-path tier PR; (b) the same concepts: "Always for this assistant", delete slot, epoch-stamped rows, settings listing, same locale files (`en.ts` + 7: one-PR-at-a-time rule for `src/lang/*`, D1-DESIGN section 13); (c) different storage: Node uses the TS toolGrants file with conditional writes; desktop grant path would use the native grants file (v2). No code of #2608 is on main (only `assistant:`-keyed rows: none, grep of `toolGrants.ts` found no `assistant:` string). Risk: two parallel "assistant file authority" models (TS rows keyed by assistant, native row keyed by grant). Needs a decision before the tier stage: one authority model or two (approach opinion, labelled: keep native rows for desktop grants, since the Node server has no native grants file and #2608 owns the Node store).

## 7. Proposed smallest stage split (INFERRED sizes; opinion labelled)

Order reasoning (OPINION): wire the producer first, inert with no grants and no creating UI, then ship the manager that creates grants, then the tier/auto-create layers.

| # | Stage | Content | Files | Review class | Size (INFERRED) | Device/PC |
|---|---|---|---|---|---|---|
| A | Run producer (grants into a run) | `advertisedFor` accepts grants; producer in `utilityConversation.svelte.ts` (open run, entries, close in finally, run probe); product rule for workspace-folder plus grants; MC-14517 binding re-review; keep scheduled/sub runs grant-free | `advertisedFor.ts`, `turnScope.ts`, `utilityConversation.svelte.ts`, `folderGrants.ts` (probe wiring), tests | critical (security enforcement: first caller of `openFolderRun`): opus-reviewer | 250-400 TS lines + tests | PC row: run reads a granted folder end to end |
| B | Access manager (D1-4) | `FolderAccessManager.svelte` in `src/lib/Manager/`, mounted in `ManagerAssistantDetail.svelte`; pick, rights, Session/Remembered, narrow, re-pick, revoke, revoke all, indicator, `store` word status (unreadable/not-held), delete cascade note; strings | new component + small store module, `ManagerAssistantDetail.svelte`, `src/lang/*` x8, localeParity | Tier 1-2; not a critical contract if A is merged (it only calls existing gated wrappers); ui-copy, translator, frontend-design | 400-700 TS/Svelte + 8 locales | PC rows P1-P17 subset (pick dialog on desktop only), Windows 11 |
| C | Grants file v2 + TS view | v2 decode (v1 and v2), new optional row keys (saved file-changes tier; `auto` carried by create), `grants_list` view fields, TS `FolderGrantView`, migration tests | `grants_file.rs`, `grants.rs`, `commands.rs`, `grants_file_tests.rs`, `grant_tests.rs`, `folderGrants.ts` | critical (persisted format, lifecycle): opus; Windows evidence at Gate 2 | 250-400 Rust + tests | WE only (Windows cargo run) |
| D | Grant-path file-changes tier (#2510) | eligibility for grants, this-reply allowance by grant id, saved always row on v2, invalidation on narrow/revoke/rev change, card offer, manager listing, per-reply limit shared, delete stays separate | `folderTier.ts`, `toolAuthorize.ts`, `folderGate.ts`, `folderApproval.ts`, `toolAudit.ts`, manager component, `src/lang/*` | critical (consent/authority): opus; ui-copy, translator | 400-600 TS + 8 locales | PC rows: this-reply cover, saved always, narrow-then-card |
| E | BG-1 native ledger | as BATCH-GRANT-DESIGN 4.1 (large) | `plans.rs`+, `grants.rs`, `arming.rs`, `commands.rs`, `write.rs`, `lib.rs`, fixtures | critical, WE | 650-900 Rust | WE |
| F | BG-3 auto-create opt-in and skip | create/re-pick carry `auto`; gate skip for create-when-not-found; audit `auto-create`; manager control | `folderGate.ts`, `folderApproval.ts`, `toolAudit.ts`, manager component, `src/lang/*` | critical (consent): opus | small to medium | PC rows |
| G | D1-5 PC rows | P1-P17 plus tier and auto rows | `Agents/Findings-*` | device-runner, docs PR | docs | PC |

Dependencies: A before B (or both reviewed together if the maintainer wants the manager visible only after the producer); C before D and F; B before D and F (manager carries the controls); E before F; D depends on C, A, B. Parallelizable: C with A (disjoint files: Rust grants_file versus TS run wiring); locale PRs serialize (`src/lang/*`, localeParity) per section 13 rule. Tier-2 stages A, C, D, E, F each need Gate 1 plan review; B is Tier 1-2.
Possible merge (OPINION): C and D could be one PR if a v2 row is only added by D; but format change plus consent logic in one critical PR raises review load; keep split.

## Open questions for the decision (not settled by source)
1. Run composition: an assistant with a workspace folder AND grants: `folderTargetOf` refuses both together; which wins (UNCERTAIN, product).
2. Does auto-create require BG-1's full ledger, or may a small native counter ship first (read BATCH-GRANT-DESIGN 3.9 against `OnceArm` semantics).
3. One authority model or two across #2608 (TS rows) and desktop grants (native rows).
4. Whether v2 is written only when a v2 key is present (lets unused builds stay readable by v1).

## Scratch artifacts
None created besides this file. No repository writes.
