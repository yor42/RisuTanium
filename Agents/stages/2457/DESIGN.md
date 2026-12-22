# #2457 Node assistant workspace and #2460 Utility/Hybrid on Node: design (r7)

Designer, r7 after Gate 1 r4 [EDITORIAL] (`Agents/stages/2457/g1-r4.md`); r6 answered Gate 1 r3 [EDITORIAL] (`Agents/stages/2457/g1-r3.md`) and the requests R-1..R-8 of the S3b/S4a plan of record r4 (`Agents/stages/2454/PLAN-S3b-S4a.md`, merged in PR #2614 at `ff732c2ff`, "S3b plan"); r5 answered Gate 1 r2 (`g1-r2.md`); r4 answered Gate 1 r1 (`g1-r1.md`); r3 answered the advisor (`ADVISOR.md`) and rulings nodews-design-P1..P3 (`Agents/mc/nodews-design.md`). Base `origin/main` 8262c0059 (`src`, `server` clean); reads only. Paths: `F/` = `src/ts/process/mcp/folder/`, `M/` = `src/ts/process/mcp/`, `U/` = `src/ts/process/utility/`, `L/` = `src/lib/Utility/`, `S/` = `server/node/`. Labels: REOPENED (source read in r1-r7), INHERITED FROM SIZING (`Agents/stages/2457/SIZING.md`), INFERRED. Rulings: MC-14760..14769, nodews-design-P1..P4; MC-14695 with MC-14763; MC-14200..14209, MC-14216; MC-14240..14243, MC-14217, MC-14690..14699; nodes3b4a-P2 (scope cut) and nodes3b4a-P7 (`Agents/mc/nodes3b4a-design.md` at `ff732c2ff`). MC-14540 is a scope cut, context only (MC-14060). In this document "S3b-1" is the S3b plan r4's S3b-1b (assistant file authority on Node).

## Summary

- **Address:** an implicit per-assistant *root* folder for the seven root tools (`canon = node-workspace:<uuid>`, scope `assistant:<uuid>`), resolved in two places only: the consent module (from the server's switch) and the policy-view choice (P1: the run's virtual workspace, or none).
- **Server:** W1a engine module (injected fs, no `server.cjs` edit); W1b state file with a server-minted switch epoch (R-1), `/api/workspace/*` routes, root rules, caps, limiter, sweep, docs. Root `save/__workspaces`, env-overridable (MC-14760); root rules compare real paths and allow only `<save>/__workspaces` inside save; a resolution error refuses the root and never stops the server; switch routes answer at any root state. The switch is checked when an op leaves the per-workspace queue.
- **Undo (MC-14762):** the byte-store journal with conditional index writes, a server-clock grace, ids and sweep against cross-page resolution, eviction and trim, and runner writes limited to `consent/folder-undo/*` and the audit (QS-4 (a)); the global journal caps stay (nodews-design-P4, F6). Three regression reproducers, DESIGNED, NOT DEMONSTRATED.
- **Tier:** W2a keeps desktop eligibility, so a Node folder's card offers once and this-reply; it neither reads nor offers an `assistant:*` row; S3b-1 adds the row in final shape stamped with the switch epoch (MC-14697, X-4; R-1). W2a moves run-scope assembly into an async folder resolution and a synchronous scope builder the runner can call (R-2); W2b's switch off takes back the tier rows (R-8).
- **HTTP MCP on Node (MC-14768):** M1 a dedicated `/proxy-library` route; M2 a Node branch in the library transport. Slots keep refusing `${NAME}` (P2); OAuth-bound servers skipped (P3, F5); stdio hidden (MC-14767); scheduled runs not advertised (R-4).
- Dark until S4b (MC-14217). Build W1a, W1b, W2a, W2b, M1, M2: about 1,360-2,080 prod / 2,510-3,550 test. No open product questions.

## Gate 1 r1 dispositions

All ADDRESSED in r4 and CLOSED by Gate 1 r2: F1 (eligibility unchanged; K7 skips the row lookup `M/toolAuthorize.ts:639`, K8 clears `offerAlways` `:775`, card line `:776` ACCEPTED; unoffered "always" denied `:838`; W2-T5); F2 (`restore-clear` `{off}` ORed into `removed`; W2-T13; WF10; `.rtb` contract kept); F3 (step active only with `nodeWorkspaceAvailable()`, 404 = nothing left, order 50; I14; W2-T12; WF9); E1-E7 (section 2 "Resolution"; I4; header and readiness row; A12, K5; tier paragraph; interface list; journal item 4, W2-T21); S3b-1 coordination (Open items). Non-blocking (proxy 401/429 mark, `nodeCaps` retry, `sameOriginOnly` after substitution): not applied; 401/429 now stated as unmarked (r2 E2).

## Gate 1 r2 dispositions

| Finding | Disposition |
|---|---|
| N1 root rules on literal paths | ADDRESSED, mechanism changed: every compared path real-resolved, case folded on win32/darwin, allow-only inside save, equal/inside/ancestor refused elsewhere, checked before `mkdir` and again after (section 2 W1b "Root"; I15; W1-T8 symlinked-save rows, W1-T15 injected `win32` seam; their mutants, the r4 rule among them) |
| N2 restore-clear with a refused root | ADDRESSED: switch routes answer from the state file at any root state; only `fs/*`, switch-on and folder removal need a passed root, so a 404 means a server without W1b; every other non-answer is `failed(...)`, never `off` 0 (section 2 "Root availability", section 3 "Restore"; I5; WF11; W1-T16, W2-T13; their mutants) |
| E1 sweep scope | ADDRESSED: section 2 "Start sweep"; W1-T9 rows and mutant |
| E2 unmarked answers outside the handler | ADDRESSED: M1's handler answers a connection failure itself, marked 502 `PROXY_UPSTREAM_UNREACHABLE` (M2 `network`); claim narrowed for 401, 429, 413 (section 4 M1; M1-T4, M2-T1, mutant) |
| E3 containment formula | ADDRESSED: section 2 "Resolution" |
| Non-blocking 1 (`restore-clear` after the consent write) | ADDRESSED within N2's failure rule (section 3 "Restore"; W2-T13) |
| Non-blocking 2 (Undo at the cap), 3 (notice copy on Node) | Not applied (bounded to the findings); item 3 belongs to W2b's ui-copy check |

## Gate 1 r3 dispositions

| Finding | Disposition |
|---|---|
| E1 realpath or resolution error | ADDRESSED: any resolution error other than a missing component, and a dangling link component, refuses the root; `checkWorkspaceRoot` returns a refusal and never throws; one log line, nothing created, the server starts without `workspace`; an error in the check after `mkdir` refuses too (section 2 W1b "Root"; I15; A9; WF13; W1-T15 rows `EACCES`, `EISDIR`, dangling link; their mutants) |
| E2 limits of path comparison | ADDRESSED: items 1 (bind mounts) and 2 (case-insensitive Linux mounts) recorded as accepted limits (two risk rows; operator docs line in W1b); item 3: trailing-separator rule (section 2 W1b "Root"), W1-T15 rows `D:\` and `/`, plus a sibling row `save2` that kills "containment without a separator boundary"; mutant "separator appended to an `R` already ending in one". The optional `(dev, ino)` backstop is not taken: by the reviewer's own limits it misses a subdirectory bind mount and `ino` can be synthetic on FAT/SMB |
| E3 "folding only refuses" | ADDRESSED: sentence (section 2 W1b "Root") and risk row rewritten: folding refuses extra paths under the deny rules and may accept a case variant of `__workspaces` on a case-sensitive directory, harmless because nothing else uses that name |
| E4 downgrade and the 404 claim | ADDRESSED: "a server without W1b, which reads no state file" (section 2 "Root availability", section 3 "Restore", Gate 1 r2 N2 row); the downgrade-restore-upgrade case added to the newer-state risk row as accepted |
| E5 DELETE 409 on an unreadable state | ADDRESSED with the reviewer's first option: DELETE writes the state only when it holds an on row for the id; an unreadable or newer file reads all off and holds none, so DELETE writes nothing, removes the folder (passed root) and answers 2xx (section 2 "State"; I14; A6; WF14; W1-T6 row; mutant); the leftover row of a newer file is an accepted risk |
| Non-blocking (`workspaceState:1` cap; restart note in the refused-root log line; NFC compare before `not-exact`) | Not applied (r6 is bounded to the findings and the S3b requests); open to the W1a/W1b Gate 1 |

## Gate 1 r4 dispositions

All four EDITORIAL findings are ADDRESSED in r7; nothing else changed. E1, with the reviewer's first option: run-scope assembly is split into the async `resolveRunScopeFolders` and the synchronous `assembleRunScope`; the owner checks `run.signal.aborted` and toasts after the first, then reads the five booleans and calls `assembleRunScope`, `buildTurnScope` and `applyTurnScope` in one synchronous step as today, and the folder resolution skips the assistant folder once the signal is aborted (section 1 "Run-scope assembly"; R-2 row; N-4; W2-T26 pins the read point and the abort check; its mutants; risk row). E2: the build table splits S3b-1a (#2607, any time), S3b-1b (#2608, after W1b, W2a and W2b) and S3b-2 (#2609, per the S3b plan). E3: journal item 5 cites S3b-2 item 6 and nodes3b4a-P1, and the header alias reads `L/` = `src/lib/Utility/`. E4: the state file is loaded once, at server start, so "the next load" is the next start; with the optional fix, an on-to-on mints an epoch when the row holds no valid one, and the W1-T17 mutant is restricted to rows already holding a valid epoch (section 2 "State", route table, R-1 row, I16, W1-T17, mutants, risk row). The non-blocking items (R-8 on an ambiguous off failure; failed-off copy) are not applied: they are open to W2b's Gate 1 and its ui-copy check.

## Requests from S3b/S4a (PR #2614)

The S3b plan r4 ("Requests to other sessions") addresses R-1..R-8 to this design. All are adopted; none is disputed.

| Request | Disposition | Where |
|---|---|---|
| R-1 switch-state row `{at, epoch}`; `fs/bound` adds `epochs` | ADOPTED in W1b (#2608 depends on it): `epoch` = 32 lowercase hex from `crypto.randomBytes(16)`, minted at each off-to-on, kept on on-to-on (minted there when the row holds no valid epoch, Gate 1 r4 E4), dropped with the row on off, DELETE and `restore-clear`; `fs/bound` answers `epochs:{<uuid>:hex}` beside `on`; a readable row without a valid epoch gets one minted and written when the state file is loaded at server start; an epoch is answered only after its state write is saved | section 2 "State", route table; I16; A15; WF15; W1-T17; mutants; N-12; build table |
| R-2 one run-scope assembly | ADOPTED in W2a: the async `resolveRunScopeFolders` and the synchronous `assembleRunScope` in new `U/runScope.ts` take the scope decisions out of the attended run owner (`U/utilityConversation.svelte.ts:1909-2014`), which keeps its abort check, toast and boolean read point (Gate 1 r4 E1); the runner calls both with flags | section 1 "Run-scope assembly"; W2-T26; mutants; risk row; build table (W2a size) |
| R-3 global journal caps | ADOPTED as answered by the maintainer (nodews-design-P4, Kind: scope cut): global caps (50 entries, 50 MiB, 30 days) stay; the switch description and acceptance say Undo may no longer be available; per-workspace caps are follow-up F6 | section 3 "Switch UI"; A12; W2-T25; risk row; F6 |
| R-4 scheduled runs never advertise HTTP MCP | ADOPTED: this design adds no scheduled-run advertisement of server tools; nodes3b4a-P2 is a scope cut, read here as the current bound, not a spec (MC-14060); M2-T10 stays a sender row | section 4 "Runner page"; readiness matrix; N-14 |
| R-5 `assistantFolder` without a virtual workspace keeps pure and delegate | ADOPTED: in the `workspace === null` branch the folder tools follow the pure tools and precede checklist, remind, delegate and app-data; none of those is dropped | section 1 "Advertisement"; W2-T3; mutant; N-3 |
| R-6 epoch status at `WorkspaceToolGrants.svelte:69` | ADOPTED: site C7 is S3b-1b's; W2a changes nothing there | table C7 |
| R-7 W2a may absorb S3b-1b (i) | ADOPTED as an option: W2a's Gate 1 may move conditional grant writes (`applyDelta`, S3b plan (i)) into W2a beside the journal's conditional writes, with its reproducer; by default it stays in S3b-1b | build table |
| R-8 off-time row take-back; one replaceable K7/K8 predicate | ADOPTED in the "accepts S3b-1b's call" form: W2b's `setSwitch(id, false)` itself calls the existing `removeFolderTierGrant(nodeWorkspaceScopeKey(id))` after the off is saved (both slots and their reply permissions, as desktop unbind does), so S3b-1b need not edit it; `nodeTierOpen(ws)` stays one exported function, read at K7 and K8 only | section 3 "Switch UI"; section 1 "Tier sequencing"; A16; WF16; W2-T5, W2-T27; mutants |

Notes (no change to this design's rules): MC-14694's location part is superseded by MC-14760, which this design follows (`Agents/mc/nodews-design.md` MC-14760; `Agents/mc/nodes3b4a-design.md:37` at `ff732c2ff`). The sibling's QW-1 caps answer (1 MiB per file, 64 MiB, 2,000 files) is withdrawn in favour of MC-14764 (`Agents/mc/nodes3b4a-design.md:17` at `ff732c2ff`; lane A confirms at fold).

## Requirements and scope

In (#2457): per-assistant folder `<root>/<uuid>/`, root default `save/__workspaces`, env-overridable (MC-14760); per-assistant switch, off by default, creating the folder (MC-14761), with a server-minted epoch per turn-on (R-1); the seven folder tools against it; Undo copies and tier cover as on desktop (MC-14762), under the global journal caps (P4); cap 1 GiB / 10,000 files, env-settable, clear refusal (MC-14764); assistant delete removes the folder after a confirmation naming it and its file count (MC-14765); `.bin`/`.rtb` restore leaves files, clears switches and grants, orphan folders listed read-only in the assistant manager (MC-14766 amended); the run's virtual-workspace deny rules and hooks judge assistant-folder calls (P1); one run-scope assembly (R-2); caps flag; operator docs.
In (#2460, from this design): Utility/Hybrid runs on Node pages reach HTTP MCP servers through the server (MC-14768); stdio hidden (MC-14767); slots refuse `${NAME}` (P2); OAuth-bound servers skipped (P3).
Out: upload/download panel (MC-14763; MC-14695); server-side stdio (MC-14767); Undo history list (MC-14769); per-workspace journal caps (P4; F6); MCP OAuth on Node (P3); grant-alias folders; S3b's parts (epoch-stamped rows and their readers, `onException`, arm `auth`, settings switch, unattended path, D-12 widening, runner boot skip); HTTP MCP for scheduled runs (nodes3b4a-P2); the S4b gate; Android.

## Approach and stages

### 1. Address model and scope resolution (W2a)

- **(A, chosen) Implicit assistant root.** On a Node page with `workspace:1` and X's switch on, a run bound to assistant X gets `toolLoop.folder = {workspaceId:'assistant:'+X, canon:'node-workspace:'+X, policyWorkspaceId}` via `applyTurnScope` (`U/turnScope.ts:46-57`); `folderTargetOf` returns `{kind:'root'}` (`F/folderApproval.ts:133-154`); write path, card and journal key off `workspaceId`/`canon` (`M/folderclient.ts:470-526`, `F/folderUndo.ts:495-501`). REOPENED.
- **(B, rejected) Grant-alias model:** needs a Node grants file, handle minting, identity checks (`F/folderGrants.ts:347-357`); no production run advertises `FOLDER_GRANT_TOOLS` (`M/folderclient.ts:123` is its only definition). Advisor and S3b plan agree. REOPENED.

Rules:
- `U/nodeWorkspace/nodeWorkspaceAddress.ts` alone produces and parses scope key and canon (`nodeWorkspaceScopeKey`, `parseNodeWorkspaceScope`, `nodeWorkspaceCanon`; lowercase UUID).
- **Run folder (N-4).** `resolveNodeRunFolder(assistantId, policyWorkspaceId)` in `U/nodeWorkspace/nodeWorkspace.ts` (importable by the runner's loop factory without the attended conversation module) answers `unavailable | off | missing | bound` from `nodeWorkspaceAvailable()`, `getFolderConsent` and `folderRootCheck` (desktop twin `U/utilityConversation.svelte.ts:99-115`). The run-scope assembly (below) calls it after the virtual-workspace folder when `assistantId !== null` and `files` is set, passing the run's virtual workspace id or null; `missing` gives the attended toast. Desktop `resolveRunFolder` stays behind `folderAvailable` (`F/folderConsent.ts:593-595`): the consent folder never binds on Node.
- **Run-scope assembly (R-2; Gate 1 r4 E1).** W2a moves the scope decisions out of the attended run owner (`U/utilityConversation.svelte.ts:1909-2014`, REOPENED r6 and r7) into new `U/runScope.ts`, importable without the attended conversation module (as N-4). It is split in two, so the owner keeps today's abort check after the folder await and today's read point for the gate booleans, after that await (`:1965` vs `:1980-1999`):
  - `resolveRunScopeFolders({workspaceId, assistantId, files, signal})`, async (attended passes `files` true), resolves the workspace folder through `resolveRunFolder` (its body moves here; `utilityConversation.svelte.ts` re-exports it, so `L/WorkspaceManager.svelte:378` and `utilityFolderRun.svelte.test.ts:62` are unchanged) and then, when `assistantId !== null`, `files` is set and `signal` is not aborted, the assistant folder through `resolveNodeRunFolder`. It returns `{folder, folderState}` and reads none of the gate booleans.
  - `assembleRunScope(input)`, synchronous, takes `{mode, workspaceId, folder, pureAllowed, checklistAllowed, subTasks, canRemind, appData, skills, scripts, servers}` and returns the `buildTurnScope` input. It owns the rules that are inline today: `pure` only without a workspace, `delegate` and `remind` only with `pure` (`:1980-1987`). Skills, scripts and servers are passed in, because listing them registers clients on the run's loop and posts notices (`:1945-1959`).
  - The owner awaits `resolveRunScopeFolders`, checks `run.signal.aborted` and returns as today (`:1966-1969`), and gives the toast when `folderState` is `missing` (`:1972-1976`). Then, in one synchronous step as today (`:1980-2001`), it reads the five booleans from its own context (attended: `pureToolsAllowed(preset.model, builtinToolsEnabled())` (`:1980`, `:1983`), the checklist read, `subTasksEnabled()`, `canNotify().ok`, the app-data switch (`:1992`); runner: the arm's `auth`, `workspaceId` null, `files` true) and calls `assembleRunScope`, `buildTurnScope` and `applyTurnScope`. The runner maps `folderState` `missing` to `folder:'missing'`. Sinks, the app-data asker, interceptor suppression, listing, the abort checks and the toast stay in the owner. Attended runs keep their tool sets (W2-T26 and the existing suites).
- **Advertisement.** `advertisedFor` (`U/advertisedFor.ts:37-64`) gains `assistantFolder?: ToolLoopFolder`: folder read and write tools for that folder with or without a virtual workspace (today only when `folder.workspaceId === workspace.id`, `:59`); read-only requests get none (`:40-43`). Without a virtual workspace (`:50-56`) the folder tools follow the pure tools and precede checklist, remind, delegate and app-data tools; none of those is dropped or reordered (R-5, REOPENED r6).
- **`folderRootKey`** (`F/folderUndo.ts:330-333`) calls Tauri-only `folderRootFold` (`F/folderConsent.ts:190-192`); Node canons branch first to `sha256(JSON(['node-workspace', uuid]))` (N-2).

**Consent seam (advisor B1, insight 1).** `getFolderConsent`, `listFolderBindings`, `hasFolderConsent` (`F/folderConsent.ts:475-516`; all async, every caller awaits, REOPENED) gain a Node branch where `nodeWorkspaceAvailable()` holds: `getFolderConsent(ws)` answers `nodeWorkspaceCanon(id)` for a parsable assistant scope whose id is switched on, else null; `listFolderBindings()` appends `{workspaceId: scope, canon}` per switched-on id. The set comes from new `POST /api/workspace/fs/bound` (`{on:[uuid], epochs}`; the seam reads `on` only and does not judge `epochs`, which S3b-1's `readNodeWorkspaceEpoch` reads), fresh per call, open to the runner key. The existing `sealed` flag answers first, so a restore's seal covers Node; any failure (network, 404, 5xx, malformed `on`) answers null / no Node entry. Stored desktop bindings are answered as today.

**Policy-view choice (advisor B1; P1).** `ToolLoopFolder` (`src/ts/process/request/toolLoop.ts:127-131`) gains optional `policyWorkspaceId?: string | null`; absent means the folder's own `workspaceId` (desktop unchanged). Helper `folderPolicyWorkspaceIdOf(folder)` answers `undefined` for null. `resolveNodeRunFolder` sets the run's virtual workspace id or null. `hookWorkspaceIdOf` (`U/workspace/hookEngine.ts:17-19`) uses the helper for `internal:folder`; `folderDenyViewOf` (`M/folderclient.ts:274-276`) returns null for null. So with a workspace, its deny tools, deny paths and hooks judge folder calls and hide listed names; without one, no view (switch, grants, floor and tier still apply). `getWorkspacePolicyView('assistant:..')` is never read (at HEAD it denies everything, `U/workspace/workspacePolicy.ts:193-201`). REOPENED.

**Every scope-key consumer.** Grep of `getFolderConsent|hasFolderConsent|listFolderBindings`, `hookWorkspaceIdOf|getWorkspacePolicyView` and `folder.workspaceId` under `src` (non-test): 21 sites (r3) plus the tier's `ws` (`M/toolAuthorize.ts:604`) and its readers (Gate 1 F1), K6-K8; `M/folderclient.ts:499`, `:524` are the journal `ws` (write path above). The advisor's 14 omit `hookEngine.ts:200`, `folderUndoRun.svelte.ts:48-54` and the desktop-only C8-C11.

| # | Site | Reached through | W2a change | Test |
|---|---|---|---|---|
| C1 | gate hold `M/toolAuthorize.ts:468` via `F/folderGate.ts:28-31` | seam | none | W2-T17 |
| C2 | Undo authority `boundTo` `F/folderUndo.ts:645-648` | seam | none | W2-T17 |
| C3 | `resolveHeld` `F/folderUndo.ts:415-420` | seam | grace (section 3) | W2-T8 |
| C4 | boot loop `F/folderUndo.ts:1333-1339` | seam | boot gate | W2-T24 |
| C5 | reply Undo `L/ToolStepList.svelte:66` (X-7) | seam | none | W2-T17 |
| C6 | Undo start `L/folderUndoRun.svelte.ts:128` (X-7) | seam | none | W2-T17 |
| C7 | grant list `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte:69` | seam | none in W2a; S3b-1 adds the rows and their epoch status (R-6) | W2-T17 |
| C8 | `dropOrphanShareBindings` `F/folderConsent.ts:435` | seam | none: a Node canon is no counted share | W2-T17 (CG) |
| C9 | `resolveRunFolder` `U/utilityConversation.svelte.ts:105` | `folderAvailable` false on Node | body moved to `U/runScope.ts`, re-exported (R-2); behaviour none | W2-T4, W2-T26 |
| C10, C11 | `L/WorkspaceManager.svelte:380`, `:476` | desktop folder UI (INFERRED) | none | W2-T17 (CG) |
| P1-P3 | `M/toolAuthorize.ts:483-491`, `:496-507`, `:543-544` | `hookWorkspaceIdOf` | helper | W2-T18 |
| P4 | after-tool context `U/workspace/hookEngine.ts:200-206` | `hookWorkspaceIdOf` | helper | W2-T18 |
| P5 | list/search filter `M/folderclient.ts:274-276` (`:288`, `:382`) | `folderDenyViewOf` | helper | W2-T18 |
| K1 | `U/advertisedFor.ts:59` | input | `assistantFolder` (R-5) | W2-T3 |
| K2, K3 | ceilings `F/folderTier.ts:105`, `F/folderDeleteSwitch.ts:206` | `ws` = scope key | none: eligibility as on desktop | W2-T5, W2-T20 |
| K4 | audit `ws` `M/toolAudit.ts:292` | scope key, never a path | none | W2-T20 |
| K5 | `folderUndoBlocked` `L/folderUndoRun.svelte.ts:48-54` | `conversation.workspaceId` | also true when `nodeWorkspaceScopeKey(conversation.assistantId) === ws` during a run on this page | W2-T19 |
| K6 | tier `ws` `M/toolAuthorize.ts:604` (allowance keys `:609`, `:611`) | `folder.workspaceId` = scope key | none | W2-T5 |
| K7 | tier row lookup `M/toolAuthorize.ts:639` | `tier.ws` | skipped when `!nodeTierOpen(ws)`; reads `'none'` | W2-T5 |
| K8 | `offerAlways` `M/toolAuthorize.ts:775` | `tier` | `&& nodeTierOpen(tier.ws)` | W2-T5 |

**Tier sequencing (advisor (a); X-4; MC-14697; Gate 1 F1).** Eligibility (`F/folderTier.ts:99-106`, `F/folderDeleteSwitch.ts:200-207`) stays as on desktop, so `tier` is set (`M/toolAuthorize.ts:601-613`) and the card offers once and this-reply (`offerRun`, `:770-779`; honoured by `hasAllowance(tier.loop, tier.key)`, `:648`), a delete only with the delete switch on (`:627-636`). `nodeTierOpen(ws)`, false for `assistant:*` in W2a, applies at two sites only: K7 skips the row lookup (reads `'none'`, no stale audit), so a row written by a later build, or planted by a test, is never honoured; K8 makes `offerAlways` false. An unoffered "always" answer is a denial (`:838`), so no row is written. `nodeTierOpen` is one exported function that both sites call, never an inlined copy, so S3b-1 swaps it in one place (R-8). S3b-1 replaces the predicate with the row in final shape (switch epoch read fresh per call, R-1; conditional writes, settings switch, "Always for this assistant"); W2a writes no row, so X-4's interim case does not arise. REOPENED r4.

**Codes.** `folder-unsupported` (`F/folderApproval.ts:321`, `:357`) and `unsupported-fs` (`:284`, `:392-393`) are distinct; `read-only` exists (`F/folderBackend.ts:25`, `:52`).

| Situation | Code | Model text / tag (existing unless new) |
|---|---|---|
| No `workspace` cap, 404 (also `fs/*` while the root is refused), a handle address | `folder-unsupported` | refused, no-folder |
| Switch off at dequeue, assistant deleted, restore cleared | `not-consented` | refused, no-folder (`F/folderGate.ts:331-341`) |
| Switch on, folder gone | `root-missing` | folder missing |
| `EXDEV`/`ENOTSUP` on rename | `unsupported-fs` | cannot replace files safely |
| `EACCES`/`EROFS` (bind mount) | `read-only` | read-only |
| Cap reached (MC-14764) | **new `workspace-full`** | "The workspace is full (its size or file cap); nothing was written."; `{outcome:'refused'}` (N-8) |
| Symlink, junction, regular file with `nlink>1`, reparse mismatch | `link` | deny-listed |
| Case or form differs (Windows) | `not-exact` | no exact file |
| `EPERM`/`EBUSY` | `in-use` | in use |

`folderBackend.test.ts:400-407` pins `FOLDER_CODES` to the Rust arms: W2a splits pinned `NATIVE_FOLDER_CODES` from `NODE_FOLDER_CODES = ['workspace-full']` and concatenates; `folderApproval.test.ts:96,145` adds a new-code row.

### 2. Workspace server (W1a engine, W1b routes)

**W1a `S/workspaceFs.cjs`:** factory `createWorkspaceEngine({fs, realRoot, caps, isOn})`, fs injected, `isOn(id)` from W1b.
- **Id:** lowercase UUID, else 400 with no fs call (v4, never reissued, `U/assistants/assistantModel.ts:6-7`, INHERITED).
- **Grammar** (mirrors `src-tauri/src/folder_fs/grammar.rs:11-90`, REOPENED): NFC; relative; no leading/trailing `/`; no empty, `.`, `..` segment; segment <= 255 bytes, path <= 1024, depth <= 32; no C0/DEL, `\ < > : " | ? *`, trailing dot/space, reserved stems (`con prn aux nul conin$ conout$ com1-9 lpt1-9`, superscripts too), NUL; same on every host. Temps `^\.rt-[0-9a-f]{16}\.tmp$` (`F/folderBackend.ts:134-137`). Tokens checked for shape only: the page mints one per call (`F/folderUndo.ts:477`, `:593-594`, `:1156`, REOPENED) and resolves unknown outcomes by hash, so no replay map (simplify 2).
- **Resolution:** `lstat` walk from the real root; a link (junctions included), a non-file non-directory, or a regular file with `nlink > 1` is `link` (directories are not judged by `nlink`). For an existing target `realpathSync.native(full)` must equal `realRoot + sep + uuid + sep + segments.join(sep)`, the workspace id always the first component (case-fold-equal mismatch `not-exact`, else `link`); for a create the check runs on the deepest existing parent. Open with `O_NOFOLLOW` where present; `fstat(fd)` must match the walked `(dev, ino)` as bigint stats (NTFS ids exceed 2^53, INFERRED), else `changed`. Listings mark `link:true`, unaddressable names, `large`; walks skip links and unaddressable names.
- **Queue:** one serial async queue per workspace, reads included. An op checks `isOn(id)` and re-validates when it *leaves* the queue (`not-consented` if off); a running op completes (MC-14243, fix 1). `read-many` buffers inside the queue and sends after leaving it (fix 3).
- **Ops:** *create* (`'absent'`): walk parents, `mkdir` + `lstat` each missing one, cap check, temp + fsync, `lstat(target)` must be `ENOENT` else `changed`, `rename`, dir fsync; no hard link, so no `nlink 2` window and no need for link support on mounts (simplify 1). *replace*: re-hash = `expectPreHash` else `changed`; cap check on the delta; temp + fsync + `rename` (the commit; reply after); dir fsync. *move*: source hash matches, destination `ENOENT`, else `changed`; `rename`. *delete*: hash matches; `unlink`. *remove-temp*: temp grammar only. *remove workspace* (DELETE, queued): drop the switch row, rename to `.trash-<uuid>-<16hex>`, answer, remove the trash. Errors: `EPERM`/`EBUSY` `in-use`; `EACCES`/`EROFS` `read-only`; `ENOSPC`/`EDQUOT` `io`, temp removed.
- **Caps:** tally `{files, bytes}` from one walk on first use per process, updated in the queue; one re-walk before answering `workspace-full` (also counts host-added files). Only a growing op past a cap is refused; temps not counted (simplify 4).
- **Start sweep** `sweepAtStart()` (W1b calls it before listen, passed root only; no age gate, no link followed; simplify 3, Gate 1 r2 E1): at the root's top level only directories of the full shape `^\.trash-<uuid>-[0-9a-f]{16}$` go; inside each top-level `<uuid>/` directory (not a link) only files of the full temp shape go, at any depth. Top-level `unknown` entries are never entered.
- Accepted: a host process racing `lstat` and `open`/`rename` (private server; threat is a buggy model, MC-874); a second server process on one save is unsupported (documented).

**W1b `S/workspaceState.cjs` + `S/server.cjs`:**
- **Root (Gate 1 r2 N1; Gate 1 r3 E1-E3).** `RISU_WORKSPACE_ROOT` (absolute or cwd-relative), default `save/__workspaces`. A pure `checkWorkspaceRoot({root, savePath, distPath, codeDir, platform, path, realpath, lstat})` in `S/workspaceState.cjs` decides; `codeDir` is the directory of `server.cjs`, `distPath` `<cwd>/dist` (`S/server.cjs:56`, `:105`, literal at HEAD, REOPENED). `real(p)` = `realpathSync.native` of p's deepest existing ancestor joined with the missing tail; every compared path, root included, is compared as `real(p)` (cwd case variant, symlinked or junctioned `save`, unbuilt `dist`). **Resolution errors (E1):** only `ENOENT` on a component counts as missing; any other error from `realpath` or the ancestor walk (`EACCES`, `ELOOP`, `ENOTDIR`, `EISDIR`, `EPERM`, ...), and a dangling link component (`lstat` finds an entry, `realpath` answers `ENOENT`), refuses the root. `checkWorkspaceRoot` returns that refusal and never throws: one log line naming the cause, nothing created, the server starts without `workspace`. An error in the second check (after `mkdir`) refuses the same way, leaving only the directories the `mkdir` made. `same`/`inside` compare `path.normalize`d strings, `toLowerCase()`-folded on `win32` and `darwin`. **Boundary (E2 item 3):** trailing separators are trimmed except where the path is a filesystem root (`path.parse(p).root === p`, such as `D:\` or `/`), and `inside(a, b)` tests that `a` differs from `b` and starts with `b` when `b` already ends in a separator, else with `b + sep`; so a root at a filesystem root is an ancestor of every path on it. **Folding (E3):** under the deny rules folding can only refuse extra paths; under the allow rule it may also accept a case variant of `__workspaces` on a case-sensitive directory (case-sensitive APFS, a per-directory case-sensitive NTFS directory, a character such as KELVIN SIGN that `toLowerCase()` folds), which is harmless because nothing else in the server uses that name (the start sweep matches two file shapes, `:319-329`; key routes list even-length hex only). With `R = real(root)`, `S = real(savePath)`: inside `S`, only `same(R, S + sep + '__workspaces')` passes (an allow rule: `__exports`, `__x`, `__workspaces/sub` are refused); elsewhere `R` equal to, inside, or an ancestor of `S`, `real(distPath)` or `real(codeDir)` is refused. Order: check before any `mkdir`; after a pass, `mkdirSync({recursive:true})`, the check again on `realpathSync.native(root)`, then the `.rt-probe-<hex>` create/remove (fix 2); the result is the engine's `realRoot`. A refusal logs one line naming the rule and, before `mkdir`, creates nothing. `RISU_WORKSPACE_MAX_BYTES` (1073741824), `RISU_WORKSPACE_MAX_FILES` (10000) via `positiveIntegerFromEnv` (`:660-666`).
- **Root availability (Gate 1 r2 N2; Gate 1 r3 E4).** Every `/api/workspace/*` route is mounted whenever W1b is built. The switch routes (GET `/api/workspace`, PUT `{on:false}`, DELETE's switch-row drop, `restore-clear`) touch only the state file and answer at any root state. A passed root is needed only by `fs/*` (404 while refused, which the page maps to `folder-unsupported`), PUT `{on:true}` (409 `root-refused`), DELETE's folder removal and the sweep. So a restore always reaches the state file; only a server without W1b, which reads no state file, answers 404.
- **State** `save/__workspace-state.json` (`{v:1, on:{<uuid>:{at, epoch}}}`, unknown members kept); unreadable or newer is never overwritten and reads all off (MC-350), and a switch write or `restore-clear` to it answers 409 `state-unreadable`; temp + fsync + rename as `S/scheduleState.cjs`; loaded once, at server start, and then held in memory, which changes only after its write succeeds (Gate 1 r4 E4). **DELETE (E5):** writes the state only when it holds an on row for the id; an unreadable or newer file reads all off and holds none, so DELETE writes nothing, removes the folder with a passed root (`{folder:'removed'}`) or answers `{folder:'kept'}`, and the delete goes on. **Epoch (R-1):** `epoch` is 32 lowercase hex from `crypto.randomBytes(16)` (injected for tests, as `S/scheduleState.cjs:153`), minted at each off-to-on and written in that turn-on's state write, before the 2xx; on-to-on keeps a valid epoch and writes nothing, and on a row with no valid epoch mints one and writes it the same way (Gate 1 r4 E4); off, DELETE and `restore-clear` drop it with the row. At state load (server start), each readable `v:1` row whose `epoch` is absent or not 32 lowercase hex gets one minted, all in one state write; if that write fails, nothing is minted (the ids stay on with no epoch, so S3b-1 honours no row for them) until an on-to-on for the id mints one or the next server start, which is the next load, tries again. A newer or unreadable file is never written, so it gets no epoch. An epoch is answered only after the write that holds it is saved.
- **Layout** `<root>/<uuid>/`, `<root>/.trash-<uuid>-<16hex>`; anything else listed `unknown`, never touched. Existing sweeps ignore the names; key routes list even-length hex only (`:319-329`, `:2341-2349`, `:2404-2405`, REOPENED).

| Route (POST unless noted) | Body | Callers | Notes |
|---|---|---|---|
| `/api/workspace/fs/check` | `{root}` | page, runner | switch on and folder present |
| `/api/workspace/fs/bound` | `{}` | page, runner | `{on:[uuid], epochs:{<uuid>:hex}}` from state (consent seam; epochs for S3b-1, R-1); `epochs` holds only on ids with a saved epoch |
| `/fs/list`, `/fs/walk`, `/fs/hash` | JSON | page, runner | clamps `cap`, `maxFiles <= 10000`, `ms <= 5000`; `mode` POSIX bits or `null` |
| `/fs/read-many` | JSON | page, runner | `[u32 LE len][JSON v:1][bytes]`; `total` <= 16 MiB |
| `/fs/write` | raw + `x-risu-folder-args` (`F/folderBackend.ts:73`) | page, runner | `size` = body length; `express.raw` at `NODE_BODY_LIMIT_BYTES`; auth before body (`:86-96`) |
| `/fs/move`, `/fs/delete`, `/fs/remove-temp` | JSON | page, runner | token shape only |
| GET `/api/workspace` | | page | `{root:true, maxBytes, maxFiles, folders:[{id, on, files, bytes}], unknown:[name]}`; refused root: `{root:false, folders:[{id, on}]}`, root not read |
| PUT `/api/workspace/:id/switch` | `{on}` | page | on creates the folder (passed root) and, from off or on a row with no valid epoch, mints the epoch; off keeps files and drops the epoch |
| DELETE `/api/workspace/:id` | | page | drops the switch row (no state write when there is none); passed root: *remove workspace*, `{folder:'removed'}`, else `{folder:'kept'}`; no folder answers 2xx |
| POST `/api/workspace/restore-clear` | | page | all switches off and epochs dropped, one state write; answers `{off}`, the number it turned off |

Runner key: 403 on the four page routes (S3a-1 predicate). Caps `workspace: 1` only with a passed root (`:2305`); exact-equality caps tests change (`nodeGuardedRoutes.test.ts:152`, `nodeListPrefix.test.ts:139`). Limiter `workspaceRouteLimiter` 6000/min (`:671-752` pattern). Docker: MC-14699 keeps the server root (X-3), so the default root is writable with no migration; docs cover bind-mount ownership (`read-only` is the symptom), the root rules, and that the rules compare resolved paths, so no part of save may be mounted or named as the root by another route (a bind mount of `save/__exports`, a case variant on a case-insensitive Linux mount) (Gate 1 r3 E2).

### 3. Page side (W2a core, W2b lifecycle)

- **Factory:** `createFolderBackend()` (`F/folderBackend.ts:292`) returns `createNodeFolderBackend()` (new `F/folderBackendNode.ts`) on a Node page that is not Tauri (`src/ts/platform.ts:19-20`); 13 call sites unchanged (INHERITED). `pick/retain/forget/forgetAll` and handles answer `folder-unsupported`, non-Node canons `invalid`. Auth `nodeServerAuthHeader()` (`src/ts/storage/nodeStorage.ts:452-455`); failures map as `failure()`/`writeCall` (`:145-148`, `:303-317`).
- **Caps reader (shared with M2):** probes fetch `/api/caps` per call today (`nodeStorage.ts:439-450`, `:471-488`, REOPENED). `nodeCaps()`: one fetch per page life (failure = empty caps), also keeping `serverClockOffset` from `caps.now` (`S/server.cjs:2305`, REOPENED). `nodeWorkspaceAvailable()` = Node page, store2, `workspace === 1`.
- **Journal (MC-14762).** Copies stay in `consent/folder-undo/` (`F/folderUndoPlan.ts:15-17`), server `save/` keys, not in `.bin`/`.rtb`, not counted to the cap (INHERITED).
  1. *Boot gate:* `folderJournalAtBoot` (`F/folderUndo.ts:1291-1343`) also runs on a Node page with `workspace:1` unless `deps.runnerPage` (default false; S3b-2 sets it, X-6). Node roots reach the loop and `resolveHeld` through the seam (C3, C4).
  2. *Conditional index writes:* `putKey` writes `'unconditional'` (`:188-193`) and links serialise per page only, so two pages lose each other's entries. With `capabilities.conditionalWrites` (`src/ts/storage/store/contract.ts:42-45`; Node `if-match-revision`, `nodeHttpStore.ts:751-753`) each index write carries `{ifVersion}` from the link's read; a conflict re-runs the whole link, blob included, up to 5 times, then a write failure. Others keep `'unconditional'` (`tauriFilesStore.ts:182` is false).
  3. *Foreign-entry grace:* on Node a pending entry outside this page's `inFlight` younger than 10 minutes is another page's live entry: `resolveHeld` (`:424-428`) skips it and leaves the root unresolved; `selectCaps` eviction (`F/folderUndoPlan.ts:532-555`; `F/folderUndo.ts:221-229`, `:315`) and the boot trim never select it (insight 2).
  4. *Server clock (insight 3; E7):* on Node every journal time uses `Date.now() + serverClockOffset`: `at` stamps, grace comparisons, entry ids and so blob keys (`mintEntryId`, `F/folderUndo.ts:212-214`), and the boot trim's and orphan-blob sweep's `now` (`F/folderUndoPlan.ts:581-590`, `F/folderUndo.ts:1319-1325`), so skewed pages never sweep each other's fresh blobs.
  5. *Runner:* writes only `consent/folder-undo/*` (index, `p-` blobs) and `consent/tool-audit.json`, admitted by S3b-2's widened D-12 predicate (QS-4 (a); S3b plan S3b-2 item 6; nodes3b4a-P1). This design relies on exactly those families. Such writes do not bump the store2 feed, which bumps on the commit key only (`S/server.cjs:2594-2597`, REOPENED; advisor investigation 1: no).
  6. *Caps (P4):* the journal keeps its global caps (50 entries, 50 MiB, 30 days, `F/folderUndoPlan.ts:14`) across all assistants and scheduled runs on the server; per-workspace caps are F6.
- **Revocation (MC-14243):** after switch off, delete or restore clear, the next op leaving the queue is refused; no page cache decides authority.
- **Switch UI (W2b):** page API `U/nodeWorkspace/nodeWorkspace.ts` (`readWorkspaces`, `setSwitch`, `deleteWorkspace`); a per-assistant switch in `src/lib/Manager/ManagerAssistantDetail.svelte` beside the app-data switch (INFERRED placement), only when `nodeWorkspaceAvailable()`; turning it on over existing files says how many. Its description also says that Undo copies are shared by every assistant and scheduled run on this server and older ones are removed first, so Undo may no longer be available for older changes (P4; draft, final wording at W2b's ui-copy check). **Off (R-8):** after `PUT {on:false}` answers 2xx, `setSwitch(id, false)` awaits `removeFolderTierGrant(nodeWorkspaceScopeKey(id))` (`M/toolGrants.ts:456-477`, REOPENED r6), which takes back both `assistant:*` tier rows (file changes and deletes) and ends the reply permissions beside them, the counterpart of desktop unbind (`dropFolderTierRow`, `F/folderConsent.ts:372-380`, `:422`). Best effort as there: a `false` or a throw is logged and the switch stays off. A failed off removes nothing. Before S3b-1 only planted rows exist; S3b-1 needs no edit here. S3b-1's switch sits beside it. Copy per ui-copy, en + 7 (MC-058).
- **Delete (W2b, MC-14765; F3):** a Node step (`U/assistants/assistantDeleteSteps.ts:11-40`) at order 50, before grants (100, `F/folderGrants.ts:521-523`) and memory (200, `U/assistants/memoryLifecycle.ts:48-50`), so a server failure stops the delete before they remove anything. `describe(view)` is synchronous and the confirm precedes any wait (`assistantLifecycle.ts:64-73`, `:101`), so steps gain optional `prepare(id)`, awaited before `infoOf` (5 s, failure tolerated); it marks the step *active* only when `nodeWorkspaceAvailable()` holds. Active: `invalidate(id)` makes the backend refuse the id; `remove(id)` sends `DELETE /api/workspace/:id`; 2xx (`removed` or `kept`) or 404 (older server) let the delete go on; another status or a network failure throws and keeps the assistant (`:149-153`). Inactive (no `workspace` cap, or this page's `nodeCaps()` failed): no line, no request, no throw. Either way `remove` then calls `removeWorkspaceToolGrants` (`M/toolGrants.ts:546`) and `removeWorkspaceFolderUndo` (`F/folderUndo.ts:1253`) for the scope key. Accepted consequence: a folder the page could not see, or kept because the root was refused after this page read its caps, stays on disk and shows in the orphan list. Lines: "Its workspace folder on this server and its N files will be deleted."; unknown count "...and every file in it..."; no folder, `root:false` or inactive, none.
- **Restore (W2b, MC-14766; advisor B2; F2; Gate 1 r2 N2):** no sixth `DEFAULT_IMPORT_CLEARS` entry: that list serves only `.bin` (`backuplocal.ts:3909`, `:3970`); `.rtb` install and boot have their own (`rtbRestoreInstall.ts:126`, `:375`; `rtbBootRestore.ts:162`, `:373`), REOPENED; all four call `clearFolderConsentForRestore` (`F/folderConsent.ts:541-590`). Beside its desktop branch (`:564-573`) it gains `if (isNodeServer && !isTauri)` calling `POST /api/workspace/restore-clear` *after* the empty consent file is written (`:574-577`), so a failure leaves either nothing changed on the server or a complete clear; keyed on platform, since the start-up restore runs before store2 (`:529-533`). The server answers at any root state (section 2), so the reply reads:
  - 2xx with an integer `off`: under keep-sealed `off > 0` is ORed into `removed` (`:555-563`), so a refused page import or cancelled boot install lists the existing `folderLinks` label in its cleared-not-imported notice (`deviceConsentClear.ts:130-166`) exactly when a switch was on (or a desktop binding existed).
  - 404: a server without W1b, which reads no state file and has no switch; `off` 0.
  - Anything else (5xx, 409 `state-unreadable`, 401, network failure, a 2xx without an integer `off`): `failed(...)`, never `off` 0: keep-sealed for `.bin` (the seal holds the seam null on this page; the existing failure notices apply), `ok:false` for `.rtb`.
  `.rtb` results carry no `removed`, and a stop after its folder clear names only the failing step for every store, desktop links included (`rtbRestoreInstall.ts:346-399`; boot INFERRED), so Node follows that contract. No new store or copy. `clearToolGrantsForRestore` already clears `assistant:*` rows; files and journal stay. Boot-restore auth INFERRED (that restore writes server keys); W2-T13 checks it.
- **Orphans (W2b, MC-14766 amended):** new `src/lib/Manager/ManagerAssistantOrphanWorkspaces.svelte` below the list in `ManagerAssistants.svelte` (INFERRED placement), shown when `nodeWorkspaceAvailable()` and non-empty: `GET /api/workspace` ids not in `DBState.db.utilityAssistants`, with id, file count and size, plus `unknown` entries; no delete or open control; one line says removal is by hand on the server (docs say how).

**Interfaces for the S3b plan:** N-1..N-14 stand, changed as follows: N-3 is `assistantFolder?: ToolLoopFolder`, adding its tools without a virtual workspace while keeping pure, checklist, remind and delegate (R-5); N-4 lives in `U/nodeWorkspace/nodeWorkspace.ts` (the runner passes `policyWorkspaceId` null, D-6) and is reached through `resolveRunScopeFolders` in `U/runScope.ts` (R-2); N-6 switch checked at dequeue; N-7 S3b-1 replaces `nodeTierOpen(ws)` at K7 and K8 (row key unchanged; one function, R-8); N-9 server-clock grace, ids and sweep, QS-4 (a) families, `deps.runnerPage`, global caps (P4); N-11 restore via `clearFolderConsentForRestore`; N-12 adds `fs/bound` with `epochs` (R-1); N-14 section 4, not advertised to scheduled runs (R-4). X-7 is served by the seam (C5, C6). W2b's switch off takes back both `assistant:*` tier rows (R-8).

### 4. HTTP MCP servers on Node pages (M1, M2; MC-14768)

**At HEAD (REOPENED).** Off Tauri every HTTP server gets one `appOnly` notice (`U/runServerTools.ts:345-372`) and the transport refuses (`M/libraryTransport.ts:6-8`, `:138-140`); Tauri sends via `libraryNativeFetch` with `sameOriginRedirects: true` (`src/ts/network/untrustedFetch.ts:85-122`). `MCPClient` sends `Mcp-Session-Id` (`M/mcplib.ts:374-384`, `:528-529`); a 404 handshake opens a long-lived legacy SSE GET (`:614-639`). OAuth is Tauri-only (`M/libraryTransport.ts:373-375`, `M/library/mcpOAuthSignIn.ts:320-321`). Slots refuse `${NAME}` (`M/library/mcpServerModel.svelte.ts:236-237`).

**Route choice.** `/proxy2` follows cross-origin redirects (5 hops) dropping only named credential and substituted headers (`S/server.cjs:1114-1122`, `:965`), so a custom slot header would reach another origin; its POST body is `JSON.stringify(req.body)` (`:1577`, `:68-72`); #2368 avoided it (`Agents/stages/2368/STAGE_HANDOFF.md:19`); a mode header fails open on an older server (`S/proxyPolicy.cjs:290`). **Chosen: dedicated `/proxy-library`** (GET, POST); an older server answers 404 (fails closed).

**M1** (new `S/libraryProxy.cjs`, factory over `requestChecked`, `readProxyRequest`, `applySecretRefs`, `checkAuth`):
- `app.get('/proxy-library', authenticatedRouteLimiter, ...)`; `app.post(..., authenticatedRouteLimiter, authBeforeBody(checkAuth), express.raw({type: () => true, limit: NODE_BODY_LIMIT_BYTES}), ...)`; body forwarded byte for byte.
- `readProxyRequest` (`:1480-1522`) then `applySecretRefs` (`:1536-1557`), the seam `/proxy2` and stream jobs share (MC-14200/14201/14203; MC-14209 attaches there).
- Destination `PROXY_ROUTE_POLICY` (`:929-931`): loopback always, private only with `RISU_PROXY_ALLOW_PRIVATE=1`, every hop and resolved address checked.
- `requestChecked` gains `sameOriginOnly` (default false; `/proxy2` unchanged): a redirect to an origin other than the **first** URL's destroys the body and throws `ProxyPolicyError('PROXY_REDIRECT_CROSS_ORIGIN', 502)` before any request to it; same-origin redirects followed (max 5).
- `idleTimeoutMs: 600000` (`src/ts/globalApi.svelte.ts:3158`, `:3352`); no total deadline unless `risu-timeout-ms`; a departed client aborts upstream (`createProxyAbort`, `:1130-1148`).
- `proxyResponseHeaders` (`:1164-1178`) passes `Mcp-Session-Id`, `content-type`, streamed body (no compression). Every answer the route handler makes carries `risu-proxy-error: <code>`: policy errors, 400 risu-url/risu-header, 504 abort, 502 redirect, and a connection failure before headers, answered as 502 `PROXY_UPSTREAM_UNREACHABLE` instead of `/proxy2`'s `next(err)` (`:1216`); after headers the response is destroyed (`:1200-1203`). Upstream's copy of the header is stripped; upstream 401/403/404/5xx pass unmarked. Answers made before the handler stay unmarked and carry no secret: 401 (`checkAuth`), 429 (limiter), 413 (`express.raw`, global handler `:3379-3384`). REOPENED r5.
- Page and runner keys; no new refusal; caps `libraryProxy: 1`.

**M2:**
- **Sender** `nodeLibraryFetch(url, arg, policy)` in `src/ts/network/untrustedFetch.ts`, called by `libraryNativeFetch` on a non-Tauri Node page: `assertNoSecretRef(arg.headers, url)` first (`src/ts/globalApi.svelte.ts:3166`), then `fetch('/proxy-library', {method, body, signal, redirect:'error', headers:{'risu-url', 'risu-header', 'risu-auth': getNodeServerProxyAuth(), 'content-type':'application/octet-stream'}})`. Marked: `PROXY_DESTINATION_BLOCKED` -> `NativeDestinationError('blocked-private')`, `PROXY_REDIRECT_CROSS_ORIGIN` -> `'redirect-refused'`, others (`PROXY_UPSTREAM_UNREACHABLE` included) -> `Error` (`network`); unmarked returned as is. Fetch-log parity with `fetchNative` (`:1776`, `redactHeaders`) unless `policy.log === false`.
- **Legacy SSE bound:** at most 2 open GET streams per page (6 per-origin connections shared with storage); a third answers `network`; POSTs not counted.
- **Availability** `nodeLibraryAvailable()` = non-Tauri Node page with `nodeCaps().libraryProxy === 1`; the transport gate (`M/libraryTransport.ts:138`) becomes `tauri || nodeLibraryAvailable()`; `createOAuthEgress` stays Tauri-only.
- **Listing** (`U/runServerTools.ts:307-372`): `route = tauri ? 'native' : nodeLibraryAvailable() ? 'node' : null` (`null` keeps `appOnly`). On `'node'`: stdio references skipped silently (MC-14767); `prepareHttpRef` uses `lan = nodeCaps().privateProxy === true`, `needs-lan` gives `needsServerLan(server)`; a record whose `bearerFor` source is non-null (`M/library/mcpOAuthStore.ts:98-110`) is skipped before any send with `signInAppOnly(server)` (P3); `failureNotice` maps `blocked-private` to `needsServerLan`.
- **Library UI on Node** (survey confirms files): stdio records, starters, kind choice and LAN consent control hidden in `L/McpServerLibrary.svelte`, `McpServerSheet.svelte`, `WorkspaceServers.svelte`, `McpServerEditor.svelte` (records untouched); `rowRunState` (`L/mcpServerRows.ts:117-134`) takes `lanAllowed = privateProxy`, shows `needsSignIn` for OAuth-bound records; sign-in answers `signIn.appOnly`.
- **`${NAME}` (P2):** slots keep refusing references; the sender's tripwire refuses a whole reference in a header or query value before sending (`inRequest`); the server substitutes only via the shared seam; the runner sends none and never calls `/api/env-secret` (MC-14216).
- **Runner page:** same sender with the runner's `risu-auth`, no prompt, console notices. Scheduled runs advertise no HTTP MCP tools in this design (R-4; nodes3b4a-P2, a scope cut whose deferred part is a later ticket's), so M2-T10 stays a sender row and no scheduled-run listing is built here.
- **No new approval or grant** (path keyed by `buildWorkspaceServerUrl`); unattended authority is S3b's (MC-14242); no plugin-provider refusal.
- **Copy (en + 7):** `servers.needsServerLan(server)` ("{server} is on a local network. The server reaches it only when its operator sets RISU_PROXY_ALLOW_PRIVATE=1."); `servers.signInAppOnly(server)` ("{server} needs a sign-in, which works only in the app. Its tools are unavailable in this reply.").

Dark until S4b: the listing runs only in Utility/Hybrid runs (MC-14217); the library UI sits behind the same gate (INFERRED; survey).

## Failure scenarios

| # | Scenario | Behaviour | Test |
|---|---|---|---|
| WF1 | Switch off with ops queued behind a slow walk | running op completes; queued ops `not-consented` | W1-T6 |
| WF2 | DELETE with a write queued | write runs first; trash rename sees no engine fd | W1-T7 |
| WF3 | Crash between temp and rename | old file intact; temp swept at start | W1-T4, W1-T9 |
| WF4 | Gate call, server unreachable | `fs/bound` fails, consent null, `no-folder` | W2-T16 |
| WF5 | Restore, `restore-clear` 500 | `.bin` seal kept; `.rtb` `ok:false` | W2-T13 |
| WF6 | B appends at caps while A's entry is pending | A's entry kept | W2-T22 |
| WF7 | Writer clock 15 min fast | grace on server clock; entry skipped | W2-T21 |
| WF8 | Virtual workspace denies `secret/*` | Node folder read refused; listing hides it | W2-T18 |
| WF9 | Delete on an older server (404) or with the caps fetch failed | assistant deleted; no workspace line; folder later an orphan | W2-T12 |
| WF10 | `.bin` import refused after `restore-clear` turned 2 switches off | notice names folder links | W2-T13 |
| WF11 | X, Y on; restart with a refused root; restore; root fixed, restart | `{off:2}`; both off after the fix; files intact | W1-T16, W2-T13 |
| WF12 | Root `save/__exports` via a symlinked save or a cwd case variant | refused; no `workspace` cap; nothing created | W1-T8, W1-T15 |
| WF13 | Root resolution hits `EACCES`, `EISDIR` or a dangling link at start | refused, one log line, server up without `workspace` | W1-T15 |
| WF14 | Assistant delete while the state file is unreadable | folder removed, state file byte-equal, assistant deleted | W1-T6 |
| WF15 | Switch off and on; restore; restart | new epoch at the turn-on; none after off or restore; same epoch after a restart | W1-T17 |
| WF16 | Switch off with `assistant:X` tier rows | both rows and their reply permissions taken back after the off saves; a failed off keeps them | W2-T27 |
| MF1 | Cross-origin redirect | marked 502; nothing sent; `redirectRefused` | M1-T1, M2-T1 |
| MF2 | Private address, env unset | marked 403 -> `needsServerLan`; private literal sends nothing | M1-T3, M2-T5 |
| MF3 | Upstream 403/404/502, or sets the mark; upstream unreachable | unmarked; mark stripped; 404 starts legacy fallback; unreachable marked 502 | M1-T4 |
| MF5 | Stop, budget spent, upstream silent 600 s | fetch aborted, upstream closed; idle limit | M1-T7 |
| MF7 | Three legacy SSE servers | third `unreachable` | M2-T7 |
| MF8 | OAuth-bound server | no send; `signInAppOnly` | M2-T4 |
| MF9 | Server without the route | `appOnly`; direct call 404 | M2-T2 |
| MF10 | Reference planted in a slot | `inRequest` before any fetch | M2-T6 |

## Readiness matrix (#2460)

Attended browser page, server with a paired runner, after S4b. INFERRED = no platform gate found by grep; re-check at #2460 sizing.

| Feature | State | Gate change / note |
|---|---|---|
| Utility/Hybrid conversations | works | one predicate replaces `utilityAvailable()` and `utilityVisible()` (MC-14217, S4b T4-4); multi-page park needs #2571 (MC-14635) |
| Virtual workspace tools, skills, checklist, sub-tasks | works (INFERRED) | none |
| Desktop consent folder | hidden | `folderAvailable()` desktop-only |
| Node assistant workspace, Undo | works once switched on; tier from S3b-1 | W1a-W2b; S3b-1 |
| Folder delete tool | with the delete switch on | none (MC-14241) |
| Folder grant runs | n/a | no producer at HEAD |
| Workspace scripts, app-data reads, assistant memory | works (INFERRED) | verify at sizing |
| HTTP MCP servers | works after M1 + M2; private per env; OAuth-bound skipped (P3) | today `appOnly` (`U/runServerTools.ts:359-371`) |
| stdio MCP servers | hidden (MC-14767) | M2; F2 |
| TTS | degraded: Web Speech | none |
| Reminders, notices | degraded: in-app and browser; waiting notice desktop-only | web push #2459 |
| Scheduled runs settings | after S4b | `nodeCommandsOpen()` replaced (MC-14217) |
| Unattended tool runs (folder only; HTTP MCP not advertised, nodes3b4a-P2, R-4) | after S3b | #2454 |

## Expected files

- W1a: `S/workspaceFs.cjs` (new); `src/ts/storage/tests/nodeWorkspaceEngine.test.ts` (new).
- W1b: `S/workspaceState.cjs` (new, with `checkWorkspaceRoot` and the switch epochs), `S/server.cjs`, `S/readme.md`, `src/ts/storage/tests/nodeWorkspaceRoutes.test.ts` and `nodeWorkspaceRoot.test.ts` (new), the two caps tests.
- W2a: `F/` `folderBackend.ts`, `folderBackendNode.ts` (new), `folderConsent.ts`, `folderApproval.ts`, `folderUndo.ts`, `folderUndoPlan.ts`; `M/folderclient.ts`, `M/toolAuthorize.ts` (K7, K8); `src/ts/process/request/toolLoop.ts`; `U/` `workspace/hookEngine.ts`, `nodeWorkspace/nodeWorkspaceAddress.ts` and `nodeWorkspace.ts` (new), `runScope.ts` (new, R-2), `advertisedFor.ts`, `utilityConversation.svelte.ts`; `src/ts/storage/nodeStorage.ts`; `L/folderUndoRun.svelte.ts`; tests. `folderTier.ts` and `folderDeleteSwitch.ts` are unchanged (F1).
- W2b: `src/lib/Manager/ManagerAssistantDetail.svelte`, `ManagerAssistantOrphanWorkspaces.svelte` (new), `ManagerAssistants.svelte`, `U/nodeWorkspace/nodeWorkspace.ts` (page API, switch-off take-back, R-8), `U/assistants/assistantDeleteSteps.ts`, `assistantLifecycle.ts`, the step registration, `F/folderConsent.ts` (restore branch), `src/lang/en.ts` + 7, tests.
- M1: `S/libraryProxy.cjs` (new), `S/server.cjs`, `S/readme.md`, `src/ts/storage/tests/nodeLibraryProxy.test.ts` (new), the two caps tests.
- M2: `src/ts/network/untrustedFetch.ts`, `M/libraryTransport.ts`, `U/runServerTools.ts`, `L/mcpServerRows.ts`, `L/McpServerLibrary.svelte`, `L/McpServerSheet.svelte`, `L/WorkspaceServers.svelte`, `L/McpServerEditor.svelte`, `nodeStorage.ts` (if W2a has not added `nodeCaps`), `src/lang/en.ts` + 7, tests.

## Invariants and compatibility

- I1 No workspace path reaches the fs outside `<realRoot>/<uuid>/`; links and hard links are never followed or written through.
- I2 The server's switch is the only authority for a Node folder op, checked when the op leaves the queue; once off, no unstarted op runs.
- I3 A write commits with one `rename` after its check in the queue; no reply before the commit; a crash leaves the old or new file plus at most a temp the next start removes.
- I4 A growing op never leaves a workspace above its cap as tallied by this process; host-added files are counted at the next re-walk (before a refusal). Shrinking ops pass. The cap is a runaway guard (MC-14764; advisor simplify 4).
- I5 Workspace files and the switch file are never in `.bin`/`.rtb`, never listed by key routes, never touched by a restore; every restore entry (`.bin` page and boot, `.rtb` install and boot) turns every switch off at any root state or reports a failure, never a silent `off` 0; a `.bin` import that then does not land names folder links when a switch was on.
- I6 The scope key is resolved only by the consent seam and `folderPolicyWorkspaceIdOf`; only `folderUndoBlocked` and W2a's `nodeTierOpen` (K7, K8) branch on it.
- I7 P1: a Node folder call is judged by the run's virtual-workspace view when there is one, else by none; a desktop folder by its own workspace's view as today.
- I8 Desktop and Android unchanged (Tauri backend, native codes, consent bindings, unconditional journal and local clock, `libraryNativeFetch`, Tauri listing).
- I9 No database or `.bin` shape change (MC-175, MC-223); hidden stdio records byte-equal; nothing overwrites a file this build cannot read (MC-350).
- I10 No guard refuses a plugin-added provider: workspace guards act on paths, the library route on destinations.
- I11 `/proxy-library` never sends to another origin than the first URL's, nor to a private address without `RISU_PROXY_ALLOW_PRIVATE=1`; `/proxy2` unchanged; a page treats an answer as a proxy refusal only with `risu-proxy-error`.
- I12 No response carries an env value (MC-14200); MCP OAuth never runs on a Node page (P3).
- I13 The runner writes no byte-store key outside `consent/folder-undo/*` and `consent/tool-audit.json` (QS-4 (a)).
- I14 The workspace feature never makes an assistant undeletable: the Node step's server call fails the delete only when the feature is available and the server answers neither 2xx nor 404 (its byte-store removals fail like any step's); an unreadable or newer state file does not fail a DELETE, which then writes no state (Gate 1 r3 E5).
- I15 Compared on real paths, a passed root is exactly `<save>/__workspaces` when inside save, and otherwise neither equals, lies inside, nor is an ancestor of save, `dist` or the server code directory (a filesystem root included); a resolution error refuses the root and never stops the server; nothing is created before the check; the sweep removes only engine-shaped names where the engine makes them.
- I16 A switch's epoch is minted by the server from `crypto.randomBytes(16)` at each off-to-on, unchanged while the switch stays on once the row holds a valid one (an on-to-on mints one only for a row without, Gate 1 r4 E4), and removed with the row on off, DELETE and `restore-clear`; an epoch is answered only once the state write that holds it is saved; a file this build cannot read gets none (R-1).

## Acceptance scenarios

- A1 A switched-on assistant's run uses all seven tools in its folder (delete with the delete switch) with desktop cards, once and this-reply offered; "always" from S3b-1.
- A2 Traversal, absolute, NUL, reserved, non-NFC and over-long paths refused with no fs effect.
- A3 A planted symlink, junction or hard link, also as an intermediate parent of a create, refused; a Windows case variant `not-exact`.
- A4 A write past either cap answers `workspace-full`; shrinking ops pass; concurrent creates never exceed the cap.
- A5 Switch off mid-run: queued and later calls refused; a running op completes.
- A6 Assistant delete: confirm names folder and file count; confirming removes it; a server failure keeps the assistant and its other data; a 404, an unavailable feature or an unreadable state file never blocks the delete.
- A7 `.bin` and `.rtb` restore, page and boot: files stay, switches off (also with the root refused at the time), rows gone; orphans listed read-only; a refused or cancelled `.bin` import names folder links when a switch was on; a failed switch clear is reported, never read as nothing to clear.
- A8 Two pages journal two workspaces at once; both entries survive; no page resolves, evicts, trims or sweeps another's live entry or blob, whatever the device clock skew.
- A9 Caps report `workspace:1` only with a usable root (never for a misconfigured one reached through a symlinked save, a case variant or a filesystem root; a root whose resolution fails is refused and the server still starts), and `libraryProxy:1`; desktop suites unchanged.
- A10 Runner key: `fs/*` with `fs/bound` allowed, page routes 403, `/proxy-library` allowed; after S3b-2 its journal and audit writes succeed and no other key does.
- A11 With a virtual workspace its deny rules and hooks judge the Node folder's calls and listings; without one none apply (P1).
- A12 Reply and step Undo work for a Node folder and wait while that assistant's run is live on this page (a run elsewhere is caught by Undo's hash precheck and the engine's `changed`). An entry evicted by the global journal caps (another assistant's or a scheduled run's appends) leaves no Undo for it and changes no file, and the switch description says Undo may no longer be available (P4).
- A13 On a Node page (gate opened in the harness) an HTTP MCP server is listed and called through `/proxy-library` (JSON, SSE, `Mcp-Session-Id`).
- A14 Cross-origin redirects refused with nothing sent; private destinations follow the env; stdio hidden; OAuth-bound servers `signInAppOnly` with no send.
- A15 Each off-to-on of a switch gets a fresh server epoch, kept while on and across restarts, gone after off, delete or restore; `fs/bound` reports it to page and runner keys (R-1).
- A16 Turning a switch off takes back that assistant's two tier rows and their reply permissions after the off is saved; a failed off takes back nothing (R-8). A run scheduled without a workspace and with files on is offered the folder tools beside its pure and sub-task tools (R-2, R-5).

## Required tests

Classes: RR regression reproducer; CG compatibility guard (passes before and after); NR new rule, proven by its mutants (no Node folder or library route exists at 8262c0059); DG diagnostic. Every RR is **DESIGNED, NOT DEMONSTRATED**. Fixtures follow the real producer (MC-329): `nodeServerFixture` (`src/ts/storage/tests/nodeServerFixture.ts:191`, real `server.cjs`, temp cwd, or a prepared `workDir` whose `save` is a directory symlink, a junction on Windows); entries via `journaledWrite`; rows as `addFolderTierGrant` writes them; state files as W1b's own writer writes them; links via `fs.symlinkSync`/`fs.linkSync`; MCP upstreams are `http.createServer` fakes; records via `writeServerRecord` except M2-T6 (raw, as a `.bin` import delivers it); restore entries through their real functions.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| W1-T1 | Grammar table (`..`, `/abs`, `a//b`, `C:x`, NUL, `con.txt`, `com¹`, trailing dot, non-NFC, 1025 bytes, depth 33), bad token: `invalid`, zero fs calls | NR | - | recording fs |
| W1-T2 | Symlink file/dir, junction (Windows), regular file with `nlink 2`, swap after walk: `link`/`changed`; nested directories walk (`nlink >= 2`); listing marks; walk skips | NR | - | temp-dir fs |
| W1-T3 | Windows case variant `not-exact`; Linux keeps `A.txt` and `a.txt` | NR | - | temp-dir fs |
| W1-T4 | Create order (parents walked, `ENOENT`, temp fsync, `rename`, dir fsync, reply after); `changed` on mismatch and create-over-existing; crash after temp keeps old file | NR | - | recording fs |
| W1-T5 | File cap refuses create only; byte cap refuses growth only; 20 concurrent creates at cap-1: one success; re-walk counts host files; env overrides | NR | - | engine + routes, low caps |
| W1-T6 | Three ops queued behind a gated walk, switch off: walk completes, three `not-consented`; on creates, off keeps files; unreadable or `v:2` state kept, its switch writes and `restore-clear` 409 `state-unreadable`; DELETE with that state removes the folder, answers `removed`, the state file byte-equal | NR | - | gated fs + routes |
| W1-T7 | DELETE queued behind a write: write first, then trash and removal; crash after rename swept; restore-clear keeps files byte-equal and answers `off` = switches that were on | NR | - | routes, restart |
| W1-T8 | Roots `save`, its ancestor, `save/__exports`, `save/__x`, `save/__workspaces/sub`, `dist/x`, server dir and its ancestor, unwritable: no `workspace`, nothing created; default has it. `save` a symlink to another temp dir, roots `<target>/__exports` and `save/__exports`: no `workspace`; default root through the link has it | NR | - | routes, env, prepared `workDir` |
| W1-T9 | Sweep removes top-level `.trash-<uuid>-<16hex>` and `.rt-<16hex>.tmp` inside `<uuid>/` trees, any age; keeps top-level `.trash-x`, a temp-shaped file at the top level or inside an `unknown` directory, every other file; links not followed | NR | - | temp-dir fs |
| W1-T10 | Runner key: `fs/*` and `fs/bound` 200, page routes 403; page key 200 | NR (security) | - | routes, two keys (after S3a-1) |
| W1-T11 | Key routes never list `__workspaces` or the state file; `.bin` export holds no workspace bytes; sweeps leave them | CG | passes before and after | routes |
| W1-T12 | Caps equality tests with `workspace:1` | CG (changed expectation) | - | existing tests |
| W1-T13 | Link as intermediate parent of a create: `link`; realpath on the deepest existing parent; `read-many` to a stalled client does not hold a following write | NR | - | temp-dir fs |
| W1-T14 | `EACCES`/`EROFS` -> `read-only`; `ENOSPC` -> `io`, temp removed | NR | - | injected fs |
| W1-T15 | `checkWorkspaceRoot`, `platform:'win32'`, `path.win32`, injected `realpath` returning on-disk case (`c:\risu\save` -> `C:\Risu\save`): `c:\RISU\save\__exports`, `C:\risu\SAVE`, `c:\risu`, `C:\Risu\DIST\x` refused, `c:\risu\save\__workspaces` and the sibling `c:\risu\save2\ws` pass; `D:\` with save under `D:` refused; `linux` with `path.posix` compares exactly, `/` refused; a missing `dist` resolves through its parent; injected `realpath` throwing `EACCES`, then `EISDIR`, and a dangling link (injected `lstat` finds a link, `realpath` `ENOENT`): refused with one log line, never thrown; any host | NR | - | pure unit, injected seams |
| W1-T16 | X, Y on; restart with a refused root: GET `{root:false}`, PUT off 200, PUT on 409, `fs/*` 404, DELETE drops the row `{folder:'kept'}`, `restore-clear` `{off:n}`; restart with the root fixed: all off, files byte-equal | NR | - | routes, restart with env change |
| W1-T17 | Epochs (R-1): off-to-on mints 32 lowercase hex (injected `randomBytes` in the state unit; shape and distinctness over routes); on-to-on keeps a valid epoch, no write; off, DELETE, `restore-clear` drop it; off and on again mints a different one; `fs/bound` lists `epochs` for on ids only, to page and runner keys; a row the W1b writer wrote, with `epoch` removed, gets one at the next load, written, the same after a second restart; that load-time write failing leaves the id on with no epoch, and a later on-to-on for it mints one, written and listed by `fs/bound`, as does the next start (E4); an unreadable or `v:2` file is not written; a turn-on whose write fails answers 5xx, stays off, has no epoch | NR (security) | - | state unit with injected fs and `randomBytes`; routes over `nodeServerFixture`, restarts |
| W2-T1 | Factory per platform; pick/retain/forget/handles `folder-unsupported`; codes map; dropped write `unknown` | NR | - | fetch seam |
| W2-T2 | Node backend round trip with the shared parsers | NR | - | `nodeServerFixture` |
| W2-T3 | `advertisedFor` (K1): seven tools with and without a workspace; without one, pure, checklist, remind, delegate and app-data tools kept beside them in order (R-5); never read-only; never another assistant's folder | NR | - | unit |
| W2-T4 | Run owner: `bound` tools, `off` none, `missing` toast; desktop `resolveRunFolder` `unavailable` on Node (C9); `resolveNodeRunFolder` imports without `utilityConversation` (N-4) | NR | - | run harness; import test |
| W2-T5 | Tier (K2, K3, K6-K8): Node card offers once and this-reply (a change; a delete with the switch on); this-reply covers the next call; no "always", and an "always" answer is denied with no row; planted `assistant:X` rows not honoured, no stale audit; with `nodeTierOpen` stubbed true both K7 (planted row read) and K8 ("always" offered) follow it (R-8); desktop unchanged | NR + CG | - | run harness, planted rows, module stub |
| W2-T6 | `NATIVE_FOLDER_CODES` = Rust arms; `workspace-full` text and `{refused}` tag | CG + NR | - | existing test edited |
| W2-T7 | **Journal lost update:** two page instances (`vi.resetModules`) over one Node store append for two workspaces interleaved; both in the index; retry rewrites the blob | RR | 8262c0059, journal called directly (`journaledWrite` has no platform gate) over two Node store instances: one entry instead of two | `nodeServerFixture`, two module graphs |
| W2-T8 | **Cross-page resolution (C3):** A appends pending and blocks before its backend call; B's `resolveHeld` runs; A completes; entry and blob present, settled; B's root unresolved | RR | 8262c0059: B removes A's entry and blob (`pre`); A's settle finds no entry | two graphs, backend gate seam |
| W2-T9 | Desktop journal without conditional writes, local clock | CG | passes before and after | existing suites |
| W2-T10 | Undo restores the pre-image; after switch off `not-consented` | NR | - | fixture |
| W2-T11 | Switch off between two calls: second refused, first completed | NR | - | fixture, run harness |
| W2-T12 | Delete step: `prepare` count; confirm line; removes folder, rows, journal; 500 keeps assistant, folder, grants, memory; 404 deletes, no line; no cap or failed caps: no line, no DELETE, deleted, folder an orphan; `prepare` timeout no-count line; `root:false` no line, `kept` deletes the assistant | NR | - | `assistantDelete` harness + fixture |
| W2-T13 | Each of `.bin` page/boot and `.rtb` install/boot on Node: switches off, files stay, rows cleared; `restore-clear` after the consent write (a failed consent write sends none); 404 ok; 500, 409, network, 2xx without integer `off`: `.bin` seal kept, `.rtb` `ok:false`, never `off` 0; refused-root server (WF11): `off` counted; `page-refused`/`boot-cancelled`: folder-links line only when a switch was on; boot entries authenticated; desktop unchanged | NR + CG | - | real entry functions + fixture |
| W2-T14 | Orphan list: orphan and `unknown` shown with counts; no delete/open control; disk unchanged; hidden off Node or empty | NR | - | jsdom + fixture |
| W2-T15 | Locale parity | CG | - | `localeParity` |
| W2-T16 | Seam: switched-on id gives the canon; off, sealed, 404, 500, malformed `on` give null; an answer with `epochs` (or without) is read; desktop bindings as before | NR + CG | - | fetch seam + fixture |
| W2-T17 | C1, C2, C5-C7 resolve the Node canon (gate passes a switched-on call); C8, C10, C11 unchanged for desktop | NR + CG | - | gate and jsdom harnesses |
| W2-T18 | P1-P5: workspace with deny path `secret/*`, a deny tool, a hook: read refused, list/search hide, write refused, hook refuses and adds context; no workspace: allowed; desktop judged by its workspace | NR + CG | - | gate harness, `DBState` workspaces |
| W2-T19 | `folderUndoBlocked` (K5) true for `assistant:X` during X's run on this page, false after | NR | - | controller unit |
| W2-T20 | Ceiling receives `ws = assistant:X` (K2, K3); audit `ws` = scope key, no canon (K4) | NR | - | gate harness, audit sink |
| W2-T21 | Writer clock +15 min; resolver on server clock skips the 2-minute-old entry; offset from `caps.now`; a blob minted by a page 2 h behind survives another page's boot sweep | NR | - | two graphs, fake clocks |
| W2-T22 | **Foreign eviction:** A's pending entry; B appends at `FOLDER_UNDO_CAPS.entries`; A's entry kept; boot trim keeps it | RR | 8262c0059, two graphs over one Node store: B's caps selection evicts A's pending entry and blob | two graphs, 50 entries via `journaledWrite` |
| W2-T23 | Runner (after S3b-2): runner key appends entry and blob with conditional writes and the audit; any other key 403 | NR (security) | - | fixture, runner key |
| W2-T24 | Boot gate (C4): Node page resolves a Node root; `runnerPage` skips; desktop unchanged | NR + CG | - | boot harness |
| W2-T25 | Global caps (P4): A's settled entry for `assistant:A`; B appends `FOLDER_UNDO_CAPS.entries` entries for `assistant:B`; A's entry evicted; A's Undo then offers nothing to restore and changes no file; the switch description carries the "Undo may no longer be available" line | CG (eviction; passes before and after) + NR (line) | eviction: passes before and after | two graphs, entries via `journaledWrite`; jsdom |
| W2-T26 | Run-scope assembly (R-2): attended inputs give the tool sets the owner gave (no workspace, pure on/off; workspace with and without a desktop folder; Node folder `bound`/`off`/`missing`); runner flags (`workspaceId` null, `files` true, Node `bound`) give pure, sub-task and folder tools, `files` false no folder tools; `pure` never with a workspace; `delegate`, `remind` only with `pure`; `U/runScope.ts` imports without `utilityConversation`; `resolveRunFolder` still exported from `utilityConversation`; the owner reads the five booleans after `resolveRunScopeFolders` and its abort check (a `subTasksEnabled` toggle while the folder resolution is pending is seen by the scope); an abort during the folder resolution returns before the toast, `assembleRunScope` and `applyTurnScope`, and an abort after the workspace folder sends no `fs/bound` or `fs/check` (Gate 1 r4 E1) | NR + CG (existing run suites) | existing suites pass before and after | unit with seams; import test; existing `utilityFolderRun.svelte.test.ts`; run harness with a gated folder resolution |
| W2-T27 | Switch off (R-8): rows written by `addFolderTierGrant` for `assistant:X` (file changes, and deletes with a delete-switch epoch) and a this-reply allowance; `setSwitch(X, false)` with a 2xx: both rows and the allowance gone, after the PUT; a 500 off: rows kept, no removal; a failing removal: logged, switch off | NR (security) | - | page seams over `nodeServerFixture`; real grant writer |
| M1-T1 | 307/302/308 to origin B with a slot header and body: marked 502, B gets 0 requests; `/proxy2` reaches B | NR + CG (`/proxy2`) | - | fixture + two fakes |
| M1-T2 | Same-origin 307 followed with body and headers; 6th hop marked | NR | - | fixture + fake |
| M1-T3 | Private literal and private-resolving name: marked 403 with env unset, pass with `=1`; loopback passes | NR | - | env, injected lookup |
| M1-T4 | Upstream 401/403/404/502 unmarked with bodies; upstream mark stripped; closed loopback port: marked 502 `PROXY_UPSTREAM_UNREACHABLE`, no message | NR | - | fixture + fake |
| M1-T5 | JSON, form and binary bodies byte-equal upstream; GET bodiless; first SSE event before upstream ends | NR | - | fixture + fake |
| M1-T6 | `Mcp-Session-Id`, `content-type` pass both ways | NR | - | fixture + fake |
| M1-T7 | Client abort closes upstream; `idleTimeoutMs` 600000 passed | NR | - | recording `requestChecked` |
| M1-T8 | No `risu-auth`: 401 before the body; page and runner keys 200 | NR (security) | - | fixture |
| M1-T9 | `Bearer ${RISU_X_KEY}` substituted upstream, never in a response; unresolvable name 400 | CG (shared seam) | - | env |
| M1-T10 | Caps carry `libraryProxy:1` | CG (changed expectation) | - | existing tests |
| M2-T1 | Sender request shape; marked refusals map (`PROXY_UPSTREAM_UNREACHABLE` -> `network`); unmarked 403 returned as a Response | NR | - | fetch seam |
| M2-T2 | Node page with the cap sends; without it, and on a plain web page, `appOnly` | NR + CG | - | `runServerTools` harness |
| M2-T3 | End to end: tools listed and a call returns (JSON and SSE fakes); stdio gives no tool, no notice | NR | - | fixture + fake MCP |
| M2-T4 | OAuth-bound record: zero sends, `signInAppOnly`; header-slot record runs | NR | - | fetch counter |
| M2-T5 | `privateProxy` false + private literal: `needsServerLan`, zero sends; true sends; server-refused name `needsServerLan` | NR | - | harness + fixture |
| M2-T6 | Raw record with slot `${X}`: `inRequest` before any fetch | NR | - | fetch counter |
| M2-T7 | Two GET streams, third `unreachable`; closing one frees a slot | NR | - | sender unit |
| M2-T8 | Node UI: stdio rows, starters, kind choice, LAN control hidden; OAuth row `needsSignIn`; desktop unchanged | NR + CG | - | jsdom suites |
| M2-T9 | Desktop and Android listing unchanged | CG | passes before and after | `runServerTools.svelte.test.ts`, transport suites |
| M2-T10 | Runner-page sender uses the runner's auth, never prompts | NR | - | sender unit (after S3a-2) |
| M2-T11 | Locale parity | CG | - | `localeParity` |
| W-D1 | Windows run of W1-T2, W1-T3, W1-T5, W1-T8 junctioned-save rows, bigint `ino` | DG | - | local PC |

## Mutants to kill

| Mutant | Must fail |
|---|---|
| `..` allowed; NFC check removed; reserved stems removed; token shape unchecked | W1-T1 |
| `lstat` link, `nlink`, `fstat` or realpath check removed; `nlink` applied to directories; number ino compare | W1-T2 (W-D1) |
| `not-exact` folded into success | W1-T3 |
| Create without `ENOENT` check; hash check after rename; reply before commit | W1-T4 |
| Cap check outside the queue; shrink refused; files cap ignored; no re-walk | W1-T5 |
| Switch checked at enqueue only; off deletes files; unreadable state overwritten; DELETE writes the state, or answers 409, while it is unreadable | W1-T6 |
| DELETE outside the queue; no trash; restore-clear touches files or answers a constant `off` | W1-T7 |
| Literal `savePath`, `dist` or code directory compared (the r4 rule); deny list inside save (`__x` or `__workspaces/sub` accepted); `dist` accepted; ancestor rule dropped; `mkdir` before the check; probe skipped | W1-T8 |
| Sweep over the whole root; trash matched by prefix; temps removed outside `<uuid>/` trees or inside `unknown` entries; age-gated; non-temps removed | W1-T9 |
| Runner key on a page route; `fs/bound` refused to the runner | W1-T10 |
| Intermediate parent unwalked; no realpath for creates; `read-many` sends in the queue | W1-T13 |
| `EACCES` mapped to `io` | W1-T14 |
| No case fold on win32; fold on linux; a compared path not resolved; containment without a separator boundary (`save2` refused); separator appended to an `R` already ending in one (`D:\`, `/` accepted); a resolution error thrown out of `checkWorkspaceRoot`; a dangling link joined literally | W1-T15 |
| Switch routes (or `restore-clear` alone) mounted only with a passed root; PUT on allowed with a refused root; DELETE leaves the row with a refused root | W1-T16 |
| Epoch re-minted on an on-to-on of a row already holding a valid epoch; on-to-on of a row with no valid epoch mints none; kept after off, DELETE or `restore-clear`; answered before its write is saved (memory first); load-time mint not written (differs across restarts); `epochs` lists an off id or is missing; mint written into an unreadable or newer file | W1-T17 |
| Factory always Tauri; handle accepted on Node (W2-T1); tools only with a workspace or offered to read-only, or `assistantFolder` dropping pure, checklist, remind, delegate or app-data tools without a workspace (W2-T3); consent folder wins on Node, `missing` ignored (W2-T4) | as named |
| `nodeTierOpen` placed in eligibility (this-reply lost); row lookup not skipped (planted row honoured); `offerAlways` without `nodeTierOpen`; K7 or K8 with an inlined `assistant:` test instead of `nodeTierOpen` | W2-T5 |
| `workspace-full` in the native list; tagged `error` | W2-T6 |
| `ifVersion` dropped; no retry; retry skips the blob | W2-T7 |
| Grace removed in `resolveHeld`; root resolved after a skip | W2-T8 |
| Conditional write without the capability; server clock off Node | W2-T9 |
| 404 thrown; step active without the `workspace` cap; step ordered after grants or memory; `kept` thrown | W2-T12 |
| Restore branch gated on availability or page mode; missing at one entry; 404 a failure; `off` not ORed into `removed`; `restore-clear` before the consent write; 409, network or malformed 2xx read as `off` 0 | W2-T13 |
| Orphan delete control; wrong id set | W2-T14 |
| Seam ignores `sealed`; failure gives a canon; non-UUID scope answered; an answer carrying `epochs` read as malformed | W2-T16 |
| `folderConsentHolds` bypassed for Node; `boundTo` desktop-only | W2-T17 |
| Absent `policyWorkspaceId` read as null; view of `assistant:..` used; `folderDenyViewOf` on `workspaceId` | W2-T18 |
| `folderUndoBlocked` without the assistant branch | W2-T19 |
| Audit `ws` holds the canon | W2-T20 |
| Local clock for the grace, entry ids or the sweep on Node | W2-T21 |
| Grace missing in `selectCaps` or trim | W2-T22 |
| Boot gate desktop-only; `runnerPage` ignored | W2-T24 |
| Switch description without the P4 line | W2-T25 |
| `pure` allowed with a workspace; `delegate` or `remind` without `pure`; assistant folder resolved with `files` false; `resolveRunFolder` re-export dropped; gate booleans read before the folder resolution; abort check after the folder resolution dropped (toast or scope applied after a stop); assistant folder resolved after an abort | W2-T26 |
| Rows taken back before the off is saved, or after a failed off; take-back skipped; switch turned back on after a failed removal | W2-T27 |
| `sameOriginOnly` not passed; compared with the previous hop; sent before the check; `/proxy2` given it | M1-T1 |
| `PROXY_JOB_POLICY` used; `allowPrivate` forced (M1-T3); upstream mark kept or set on upstream errors, connection failure passed to `next(err)` (M1-T4); body re-serialised (M1-T5); `idleTimeoutMs` dropped (M1-T7); auth after the parser (M1-T8); `applySecretRefs` skipped (M1-T9) | as named |
| Refusal by status, not mark; `redirect:'error'` dropped | M2-T1 |
| Gate Tauri-only or cap unchecked (M2-T2); stdio still `desktopOnly` (M2-T3); OAuth-bound record sent (M2-T4); page LAN consent used, `privateProxy` ignored (M2-T5); tripwire removed (M2-T6); SSE bound removed or counting POSTs (M2-T7); stdio rows or `signedIn` shown (M2-T8) | as named |

## Risks and trade-offs

| Risk | Effect | Mitigation / accepted |
|---|---|---|
| Host process races `lstat` then `open`/`rename` | link followed or file replaced in that window | accepted (MC-874); `O_NOFOLLOW` + `fstat` narrow it |
| Second server process on one save | queues race; the sweep removes its temps | accepted, documented |
| Journal CAS and server clock in shared code | desktop regression | only with `conditionalWrites` and on Node; W2-T9 |
| Journal caps server-wide: 50 entries / 50 MiB / 30 days for all assistants and schedules (`F/folderUndoPlan.ts:14`) | one busy assistant or a nightly scheduled run evicts another's older copies, pinned ones on other pages included | accepted for #2457 (nodews-design-P4, scope cut): the switch description says Undo may no longer be available (W2-T25); per-workspace caps are F6 |
| Another page evicts an entry an open Undo panel shows (pins are per page) | Undo says the copy is gone | accepted (INFERRED: Undo re-reads the index) |
| Undo copies outside the cap | disk beyond 1 GiB per assistant | bounded by `FOLDER_UNDO_CAPS`; documented |
| One `fs/bound` request per consent call | latency | in-memory state, like `fs/check` |
| Bind mount without write permission | `read-only` answers | root probe logs it; docs |
| Bind mount of part of save as the root (Linux/Docker, for example `-v ./save/__exports:/ws` with `RISU_WORKSPACE_ROOT=/ws`) | the root resolves outside save and passes; the start-up `rmSync(__exports)` (`S/server.cjs:333`) can empty it | accepted (Gate 1 r3 E2): operator docs say no part of save may be mounted or named as the root by another route |
| Case-insensitive mount on Linux (vfat/exFAT USB, CIFS, ext4 casefold) | a root spelled in another case than the cwd can name a protected path and pass (glibc `realpath` keeps the caller's spelling, INFERRED) | accepted (Gate 1 r3 E2): same docs line; linux compares exactly, as W1-T15 pins |
| Delete while the page cannot see the feature (caps fetch failed, or root refused after the caps read) | folder stays on disk | accepted: assistant deletable (I14); orphan list; docs |
| Case fold over a case-sensitive directory (win32/darwin) | deny rules: a root differing only in case from a protected path is refused; allow rule: a case variant of `__workspaces` may pass | accepted: refusals name the rule in the log; the accepted variant is a name nothing else in the server uses (Gate 1 r3 E3) |
| State file from a newer build (downgrade), or a downgrade to a server without W1b | every restore reports a failed switch clear (`.rtb` stops) until it is readable; a delete leaves the newer file's row for that id; a restore made while on a server without W1b reads 404 as `off` 0, so switches on before the downgrade are on again after the upgrade | accepted: MC-350 forbids overwriting it, and a silent `off` 0 on a W1b server would break MC-14766 after the upgrade; the leftover row is harmless (ids never reissued, folder removed, a restore clears it); downgrade-restore-upgrade on a never-shipped server is implausible (Gate 1 r3 E4, E5) |
| Load-time epoch write fails | the switched-on id has no epoch, so no standing grant is honoured until one is minted: by a PUT `{on:true}` for the id (an on-to-on mints one for a row without), by off and on, or by a server restart (the state file is loaded once, at start, which retries the mint) | accepted: fails closed (S3b plan (ii) reads `null` and honours nothing) (Gate 1 r4 E4) |
| Run-scope move (R-2) | an attended run's tool set changes | W2-T26 and the existing run suites as compatibility guards; the owner keeps only side effects, its abort check and its boolean read point (Gate 1 r4 E1) |
| S3b-1 after W2b | no "always" on Node until then | dark until S4b |
| Loopback = server host; any page script can use the route | as `/proxy2` today | MC-874, MC-14201; docs |
| Browser connection pool | SSE starves storage | bound of 2 (M2-T7) |

Critical contracts (opus-reviewer, every ticket): security boundary (containment, root rules, links, key roles, scope resolution, P1 choice, server-side destination and redirect rules, switch epoch); durability (rename commit, journal CAS); persisted lifecycle (switch file with epochs, delete, restore at four entries and any root state, switch-off row take-back).

## Build tickets and order

| Order | Ticket | Content | Prod / test | Tier, reviewer | Depends |
|---|---|---|---|---|---|
| 1 | W1a (#2457 engine) | section 2 W1a | 300-430 / 500-700 | Tier 2, opus-reviewer | none |
| 1 | M1 (#2460 server) | section 4 M1 | 80-130 / 220-320 | Tier 2, opus-reviewer | none; serialise with W1b and S3a on `S/server.cjs` |
| 2 | W1b (#2457 routes) | state with switch epochs (R-1), routes incl. `fs/bound` with `epochs`, root rules and availability, caps, limiter, sweep call, docs | 260-390 / 420-600 | Tier 2, opus-reviewer | W1a; S3a-1 #2452 (runner-key predicate) |
| 2 | M2 (#2460 page) | section 4 M2 | 170-280 / 320-450 | Tier 2, opus-reviewer | M1; `nodeCaps` from W2a if first, else M2 adds it |
| 3 | W2a (#2457 core) | factory, backend, `nodeCaps`, address, seam, policy choice, run-scope assembly (R-2), K1-K8, tier row closed, codes, journal; may absorb S3b-1b (i) conditional grant writes and its reproducer if its Gate 1 prefers (R-7; then about +30-50 / +60-90, INFERRED) | 380-570 / 730-1,020 | Tier 2, opus-reviewer | W1b; QS-4 (a) (answered) |
| 4 | W2b (#2457 lifecycle) | switch UI with the P4 line and the off-time row take-back (R-8), delete step + `prepare`, restore branch, orphan list, copy | 170-280 / 320-460 | Tier 2, opus-reviewer | W2a |
| any | S3b-1a (#2607, #2454 part 1a) | base only (S3b plan) | | | none: any time (S3b plan) |
| then | S3b-1b (#2608, #2454 part 1b) | epoch rows (R-1), settings switch | | | W1b (R-1), W2a, W2b (MC-14691) |
| then | S3b-2 (#2609, #2454 part 2) | D-12 widening, `runnerPage`, unattended path | | | per the S3b plan (S3a-2, W2a, S3b-1b and others) |
| then | #2571, S4b (#2455) | gate opens; W and M reachable | | | W2b, M2 |
| then | #2460 rest | sizing of the other matrix rows | | | S4b |

M1/M2 may build any time before S4b and stay dark. W2a+W2b or M1+M2 may merge as one PR if Gate 1 prefers.

Follow-ups for lane A to file:
- F1 "Node assistant workspace: browser upload, download and list panel" (MC-14763 scope cut; MC-14695).
- F2 "Node: stdio MCP servers as server processes, with an execution opt-in" (MC-14767 scope cut, MC-14241).
- F4 "Per-assistant Undo history list for Node workspaces" (MC-14769 scope cut).
- F5 "MCP OAuth sign-in and refresh on Node pages" (nodews-design-P3 scope cut: server-hosted redirect, token egress through the server).
- F6 "Per-workspace Undo journal caps on Node" (nodews-design-P4 scope cut; S3b plan R-3 and its follow-up 8): caps per root, so a scheduled run or busy assistant no longer evicts another workspace's copies.

## Advisor finding dispositions (r3)

All ADDRESSED in r3: B1 (consent seam and policy choice, every site tabled, W2-T17, W2-T18; audit `ws` K4, W2-T20; site count REBUTTED in part: 21 by the stated greps, adding `hookEngine.ts:200`, `folderUndoRun.svelte.ts:48-54`, C8-C11; r4 adds K6-K8); B2 (restore branch at all four entries, W2-T13); B3 (QS-4 (a), W2-T23, feed unaffected); simplify 1-4 and fix 1-3 (W1a; W1-T6..T8, W1-T13); insights 2, 3 (W2-T22, W2-T21); bigint ino, `EACCES`/`EROFS` (W1-T14, W-D1); W1a/W1b split; tier sequencing (K7, K8, W2-T5); investigation 4 (all readers async, no cache); investigation 2 (INFERRED, W2-T13); global caps (risk row, F4); X-3, X-4, X-6, X-7; N-4, N-11, N-14; QM1, QM2 (P2, P3, F5). Disagreement with the advisor: only the site count; its byte-store-binding fallback and QS-4 (b) seam are not taken.

## Premises

| Premise | Status |
|---|---|
| Consent functions async; 21 sites as tabled, plus K6-K8 | REOPENED r3 (`F/folderConsent.ts:475-516`, grep); K6-K8 REOPENED r4 (`M/toolAuthorize.ts:597-688`, `:767-779`) |
| Tier: `tier` only via eligibility, this-reply only via `tier`, unoffered "always" denied; import notice from `removed`, which reads only the consent file; `.rtb` stops name only the failing step; delete steps grants 100, memory 200; ids and sweep on `Date.now()` | REOPENED r4 (`M/toolAuthorize.ts:601-648`, `:770-779`, `:838`; `deviceConsentClear.ts:97-170`; `F/folderConsent.ts:551-578`; `rtbRestoreInstall.ts:346-399`, boot INFERRED; `assistantLifecycle.ts:91-154`; `F/folderGrants.ts:521-523`; `memoryLifecycle.ts:48-50`; `F/folderUndo.ts:212-214`, `:1319-1325`; `F/folderUndoPlan.ts:581-590`) |
| r5: `savePath`, `exportsPath`, `dist` are literal `path.join(process.cwd(), ...)` (`server.cjs` has no `realpathSync` or `__dirname`, grep 0 hits), `__exports` removed recursively at start; restore clear writes the consent file after the desktop branch and computes `removed` first, and `page-refused`/`boot-cancelled` list only `removed`; `/proxy2` passes other errors to `next(err)`, the global handler answers unmarked 413/500; `nodeServerFixture` runs in a prepared `workDir` | REOPENED r5 (`S/server.cjs:56`, `:105-116`, `:330-336`, `:1200-1216`, `:2305`, `:3342-3394`; `F/folderConsent.ts:551-590`; `deviceConsentClear.ts:97-170`; `nodeServerFixture.ts:107-121`, `:191-192`) |
| `realpathSync.native` returns on-disk case on Windows and resolves junctions | CONFIRMED on Windows/NTFS by Gate 1 r3's executed probe (Node v24.19.0); W1-T15 injects it, W-D1 checks it on the PC |
| On Linux glibc `realpath(3)` keeps the caller's spelling on a case-insensitive mount | INFERRED (Gate 1 r3 E2; not executed); recorded as an accepted limit |
| r6: `advertisedFor`'s `workspace === null` branch builds pure, checklist, remind, delegate and app-data tools and returns (`U/advertisedFor.ts:50-57`); the run owner's scope block (`U/utilityConversation.svelte.ts:1909-2014`) holds the gates (`:1980-1987`), `resolveRunFolder` (`:99`, `:1965`) and `buildTurnScope` (`:2000`); `resolveRunFolder` is imported by `L/WorkspaceManager.svelte:378` and `utilityFolderRun.svelte.test.ts:62`; `removeFolderTierGrant` takes back both slots and ends both allowances (`M/toolGrants.ts:456-477`), desktop unbind calls it through `dropFolderTierRow` (`F/folderConsent.ts:358`, `:372-380`, `:422`), and `addFolderTierGrant` validates the key the same way (`M/toolGrants.ts:439-445`); `WorkspaceToolGrants.svelte:64-71` reads `getFolderConsent` per tier workspace; `crypto` is required in `server.cjs` (`:15`) and `randomBytes` injected in `S/scheduleState.cjs:153` | REOPENED r6 |
| S3b plan r4 requests R-1..R-8 (copy `PLAN-S3b-S4a-r4.md` equal line for line to `ff732c2ff:Agents/stages/2454/PLAN-S3b-S4a.md`, 453 lines, 0 differences); nodes3b4a-P2 is a scope cut and P7 a product ruling; MC-14694's location superseded by MC-14760; QW-1 withdrawn for MC-14764 | REOPENED r6 (`Agents/mc/nodes3b4a-design.md:17`, `:31-37`, `:77-81`, `:107-111` at `ff732c2ff`) |
| `hookWorkspaceIdOf` returns the folder's workspace id; an unknown non-null id denies all | REOPENED r3 (`hookEngine.ts:17-19`, `workspacePolicy.ts:193-242`) |
| `folderUndoBlocked` compares `workspaceId`; conversation holds `assistantId` | REOPENED r3 (`folderUndoRun.svelte.ts:48-54`, `utilityConversation.svelte.ts:202`) |
| Four restore entries call `clearFolderConsentForRestore`; `.rtb` restore runs on Node | REOPENED r3 (grep; `rtbRestoreSweepNode.svelte.test.ts:48`) |
| Feed bumps on the commit key only; `/api/caps` has `now`; `read-only` exists; journal keys under `consent/folder-undo/` | REOPENED r3 |
| Tokens minted per call | REOPENED r3 for delete/move/remove-temp; write temp CONFIRMED by Gate 1 r1 (`mintWriteTemp()`, `F/folderUndo.ts:553`) |
| Auth available at a boot restore on Node | INFERRED (W2-T13) |
| Other unlabelled citations in sections 1-4 | REOPENED in r1/r2; base unchanged |
| Node store `ifVersion` atomicity; key-route filters; `consent/*` and `__` absent from `.bin`; ids lowercase UUID v4 | INHERITED FROM SIZING |
| D-12 predicate widened to the two families; runner-key and runner-page predicates; S3b-1b (i) size | INFERRED from the S3b and S3a plans (not at HEAD) |
| Library UI behind the Utility gate; `WorkspaceManager` folder UI behind `folderAvailable` | INFERRED (survey) |

## Open items

No product questions: the r6 root, failure and epoch rules follow from MC-14760, MC-14766, MC-350, the existing restore failure contract, nodews-design-P4 and the S3b plan r4's requests.

Coordination (not product):
- S3b-1 (the S3b plan's S3b-1b) opens both rows for `assistant:*` as its (ii) says: file changes stamped with the switch epoch (R-1), deletes with the delete switch's epoch; it should also label `assistant:*` groups in `WorkspaceToolGrants.svelte` with the assistant's name beside the epoch status (R-6).
- Answered by the S3b plan r4 (P7, (ii) "Workspace off"): a Node switch off takes back both `assistant:*` rows; W2b makes that call (R-8), so S3b-1 needs no edit to `setSwitch`.
- The S3b plan r4's consumed-interfaces table carries N-3, N-9, N-11, N-12 and N-14 as updated here; nothing further is requested of it.

Location survey (code-searcher) before W2a and M2: callers relying on "no workspace, no folder tools"; whether `WorkspaceManager.svelte`'s folder UI and the library UI are unreachable on Node before S4b; where stdio rows, starters, kind choice and LAN control render in `L/`. Before W1b: the name of S3a-1's runner-key predicate; before wiring `runnerPage`: S3a-2's runner-page predicate.
