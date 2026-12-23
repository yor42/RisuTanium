STATUS: killed 70 / survived 22 (+4 incidental/partial notes)

# W2a independent mutant run (#2617)

## Summary
- Scratch: `.../nodew2a/mutscratch` (copy of worktree src, server, src-tauri/tests+src, root configs; node_modules was a directory junction, link now removed; worktree untouched: git status count unchanged at 30, `node_modules/.bin` intact, no `_patch__` residue found).
- Baseline (unmutated, scratch): all 13 new/edited test files green (200 tests; folderBackend 63).
- Method: `mut.ps1` replaces one text occurrence in the scratch copy (CRLF-aware), runs `node node_modules/vitest/vitest.mjs run <files>`, restores. Logs: `.../nodew2a/mutlogs/<id>.txt`; per-batch output `batch1..4-out.txt`.
- The plan's mutant list is mapped to W2-T ids by the test names in the files. Test files: US=folderUndoShared, BN=folderBackendNode, CN=folderConsentNode, JB=folderJournalBootNode, TG=toolGateNodeFolder, ADV=advertisedForNodeFolder, RS=runScope, UB=folderUndoBlockedNode, CAPS=nodeCaps, ADDR=nodeWorkspaceAddress, FB/FA=folderBackend/folderApproval.
- Not directly checkable by the plan's test row (rows W2-T10, W2-T11, W2-T17, W2-T18, W2-T20 have no test; see survivors).

## Results
| Mutant | Injected | File:function | Tests run | Result |
|---|---|---|---|---|
| CAS dropped | putIndex condition always unconditional | folderUndo.ts:putIndex | US | KILLED: append/done held-write tests, conflict-cap test |
| CAS bypassed, append writer | appendLink writes index unconditionally | appendLink | US | KILLED: append held write; conflict test |
| CAS bypassed, done writer | doneLink unconditional | doneLink | US | KILLED: done-mark held write |
| CAS bypassed, mark append writer (undo marks) | unconditional | undo mark link | US | SURVIVED |
| CAS bypassed, remove writer | removeLink unconditional | removeLink | US | SURVIVED |
| CAS bypassed, caps writer | capsLink unconditional | capsLink | US | SURVIVED |
| CAS bypassed, resolve writer | resolveHeld index write unconditional | resolveHeld | US | SURVIVED |
| CAS bypassed, boot trim writer | unconditional | folderJournalAtBoot | US | SURVIVED |
| CAS bypassed, remove-ids writer | unconditional | removeEntries link | US | SURVIVED |
| No retry | MAX_LINK_ATTEMPTS=1 | retryOnConflict | US | KILLED (3 tests) |
| Retry unbounded | cap check removed | retryOnConflict | US | KILLED: five-attempt test |
| Retry skips the blob | blob written once per entry | appendLink | US | KILLED: append held-write test |
| Grace removed | `if (false)` | resolveHeld | US | KILLED: T8 row 1, T21 (a) |
| Root marked resolved after a skip | `if (true)` | resolveHeld | US | SURVIVED |
| Grace on local clock | `Date.now() - entry.at` | resolveHeld | US | KILLED: T21 (a) |
| Local clock for model-write `at` | | folderUndo write path | US | KILLED: T21 (b) |
| Local clock for model-write id | | same | US | KILLED: T21 (b), (d) |
| Local clock for mark `at` | | undo marks | US | KILLED: T21 (b) |
| Local clock for undo restore entry `at` | | undo restore | US | KILLED: T21 (b) |
| Local clock for undo restore id | | undo restore | US | KILLED: T21 (b) |
| Local clock for mark id | | undo marks | US | KILLED: T21 (b) |
| stampNow always local | | stampNow | US | KILLED: T21 (b), (d) |
| journalNow without offset | | journalNow | US | KILLED: T21 (a)-(d) |
| Boot `now` local (trim and sweep share it) | | folderJournalAtBoot | US+JB | KILLED: T21 (c) |
| Boot sweep `now` local alone | | folderJournalAtBoot | US+JB | KILLED: T21 (c) |
| Boot trim `now` local alone | | folderJournalAtBoot | US+JB | SURVIVED (see survivors) |
| Offset shared across graphs (memo on globalThis) | | nodeStorage.ts:nodeCaps | CAPS+US | KILLED (11 failures, mostly the single-graph nodeCaps tests; the cross-graph T21 rows are not what fail first) |
| Primed before phase (rig check) | not injected | n/a | n/a | NOT INJECTED (no seam; R7 non-vacuity asserts exist) |
| sharedJournal always true | | sharedJournal | desktop suites (Journal, Engine, Durable, bootstrap.folderJournal) | KILLED: 4 boot/sweep/trim desktop tests |
| Grace applied without `conditionalWrites` | `shared=true` in resolveHeld | resolveHeld | same desktop suites | SURVIVED |
| journalNow without gate (caps fetch on desktop) | | journalNow | same | KILLED: 4 desktop boot tests |
| putIndex without gate | | putIndex | same | SURVIVED (desktop version is null, so equivalent) |
| retry without gate | | retryOnConflict | same | SURVIVED (desktop never conflicts) |
| Boot `node` default without caps | `nodeFolderPage()` only | folderJournalAtBoot | JB | KILLED: caps-failed row, caps-on row |
| Boot gate desktop only | | folderJournalAtBoot | JB | KILLED: Node sweeps row |
| runnerPage ignored | | folderJournalAtBoot | JB | KILLED: runner page row |
| selectCaps evicts pending | victim any state | folderUndoPlan.ts:selectCaps | US | SURVIVED |
| selectCaps counts pending | | selectCaps | US | SURVIVED (T22 is a CG, D2) |
| Factory always Tauri | | folderBackend.ts:createFolderBackend | BN | KILLED |
| Handle sent | | folderBackendNode.ts:rootOf | BN | KILLED |
| Non-Node canon sent | | rootOf | BN | KILLED |
| 404 read to io | | read | BN | KILLED: "a 404" |
| 5xx write gives a code | | sendWrite | BN | KILLED: 500, 502, unclassified, same-map |
| 401 write unknown | | sendWrite | BN | KILLED: "a 401 is io" |
| Unknown write code gives a code | | sendWrite | BN | KILLED (2) |
| writesOutstanding true | | createNodeFolderBackend | BN | KILLED |
| nodeCaps fetches per call | `??=` to `=` | nodeStorage.ts:nodeCaps | CAPS+US | KILLED (2) |
| nodeCaps failure throws | | readNodeCaps | CAPS+US | KILLED (2) |
| Failure not memoized | | nodeCaps | CAPS+US | KILLED |
| Offset sign flipped | | readNodeCaps | CAPS+US | KILLED (7, incl. T21 (a)-(c) and (e) rows) |
| Setter keeps stale memo | | setNodeCapsSourceForTests | CAPS+US | KILLED (7) |
| Offset midpoint replaced by `before` | | readNodeCaps | CAPS+US | SURVIVED |
| Seam ignores sealed | | folderConsent.ts:getFolderConsent | CN | KILLED (2) |
| Failure gives the canon | | getFolderConsent | CN | KILLED (10) |
| Non-UUID scope answered | id regex loosened | nodeWorkspaceAddress.ts | ADDR+CN | KILLED (4) |
| `epochs` judged | | readBoundWorkspaceIds | CN | KILLED (3) |
| Node entry stored (bindFolder called) | | getFolderConsent | CN | KILLED: consent bytes test |
| Stored `assistant:` binding honoured | | getFolderConsent | CN | KILLED |
| listFolderBindings skips Node | | listFolderBindings | CN | KILLED |
| `folderConsentHolds` bypassed for assistant scopes | | folderGate.ts:folderConsentHolds | TG+CN+BN | SURVIVED (W2-T17/T11 gate row absent) |
| `boundTo` Node canon false | | folderUndo.ts:boundTo | US+CN | SURVIVED (W2-T10 absent) |
| Policy view: absent read as null | | toolLoop.ts:folderPolicyWorkspaceIdOf | TG | SURVIVED |
| Policy view: `assistant:` view | | same | TG | SURVIVED |
| Policy view: null read as absent | | same | TG | SURVIVED |
| Policy view: folderclient keyed on workspaceId | | folderclient.ts:folderDenyViewOf | TG | SURVIVED |
| Policy view: hookEngine keyed on workspaceId | | hookEngine.ts:hookWorkspaceIdOf | TG | KILLED, but incidentally by the three tier tests (hook judges the scope key); no test asserts the hook/policy view itself |
| Audit `ws` holds the canon | derivedWs uses `folder.canon` | toolAudit.ts | TG | SURVIVED |
| Advert: workspace only | no-workspace branch loses folder tools | advertisedFor.ts | ADV | KILLED (2) |
| Advert: grants beside folder tools (no workspace) | | advertisedFor.ts | ADV | SURVIVED |
| Advert: order | folder tools last | advertisedFor.ts | ADV | KILLED |
| Advert: read-only run gets folder tools | | advertisedFor.ts | ADV | SURVIVED |
| Advert: workspace folder not first / assistant fill-in dropped | | advertisedFor.ts | ADV | KILLED |
| Advert: assistant folder wins over workspace folder | | advertisedFor.ts | ADV | SURVIVED |
| Consent folder loses (`assistantFolder ?? folder`) | | runScope.ts:assembleRunScope | RS | KILLED |
| `missing` ignored for the assistant | | resolveRunScopeFolders | RS | KILLED |
| `policyWorkspaceId` dropped | | nodeWorkspace.ts:resolveNodeRunFolder | RS | SURVIVED |
| toolFree builds a full scope | | assembleRunScope | RS | KILLED |
| pure with workspace | | assembleRunScope | RS | KILLED |
| delegate / remind without pure (2 mutants) | | assembleRunScope | RS | KILLED, both |
| Abort ignored / files off ignored (2 mutants) | | resolveRunScopeFolders | RS | KILLED, both |
| Toast removed | | utilityConversation.svelte.ts owner | utilityFolderRun + RS | KILLED (7 existing tests) |
| X/Y both-on scope row | not injected | n/a | n/a | NOT INJECTED; no test in runScope.test.ts is named for it |
| K7 tier row read for a scope | | toolAuthorize.ts | TG | KILLED |
| K8 without the check | | toolAuthorize.ts | TG | KILLED |
| Tier eligibility always open | | nodeTierOpen | ADDR+TG | KILLED (3) |
| Inlined test (`!ws.startsWith('assistant:')`) | | toolAuthorize.ts K7 | TG+ADDR | SURVIVED (behaviourally equal for real scope keys; only a non-UUID `assistant:x` differs) |
| `workspace-full` moved to native list | | folderWireParse.ts | FB+FA | KILLED |
| `workspace-full` tagged error | | folderApproval.ts:folderCodeTag | FB+FA | KILLED |
| folderUndoBlocked without assistant branch | | folderUndoRun.svelte.ts | UB | KILLED |
| Uppercase UUID accepted | regex `/i` | nodeWorkspaceAddress.ts | ADDR | KILLED |
| Node canon through `folderRootFold` | | folderUndo.ts:folderRootKey | ADDR+US | KILLED |

## Survivors and the assertion that kills each
1. Index writers other than append and done (remove, caps, resolve, boot trim, mark append, remove-ids): add per-writer held-write rows (the T7 plan row says "across the 8 writers"; the report admits only append, done, and conflict cap are covered). Kill: hold the writer's index write after its read, append from graph B, release, assert B's entry survives. Also assert a conflict on each writer ends in a retry.
2. Root marked resolved after a grace skip: after T8 row 1 / T21 (a), assert a second `resolveHeld` for the same root is not short-circuited (A's entry resolved once aged), or that `resolved` does not contain the root key.
3. Boot trim on the local clock: the trim uses a 30-day age, so no test can reach it with 15 min or 2 h skew. Add a row with an entry 30 days plus 1 h old and a page 2 h slow, expecting it kept (or the reverse), or accept that the sweep row covers the shared `now`.
4. Grace applied without `conditionalWrites`: a desktop-store row with a fresh foreign pending entry must still be resolved (T9).
5. Desktop `putIndex` and retry gates (G04, G05): equivalent mutants on a store whose index version is null and that never conflicts; only killable by a Tauri-like store with `version` set.
6. selectCaps pending (S01, S02): T22 only asserts survival, and does not push the caps over the limit. Kill: seed more than the entry cap with `done` entries plus A's pending entry; assert the pending one is still present after B's caps link.
7. Offset midpoint (`before`, not midpoint): add a delayed fetch stub (take 2 s) in the nodeCaps test and assert the offset uses the midpoint.
8. `folderConsentHolds` for an assistant scope (W2-T17 / T11): add a gate test with the real consent seam where `fs/bound` drops the id between two calls; assert the second call is `no-folder`.
9. `boundTo` Node canon (W2-T10): undo of a Node write restores the pre-image; assert undo status is not `not-bound`.
10. Policy view (W2-T18): add tests: scope folder with `policyWorkspaceId` absent judged by `workspaceId`, `null` means no deny view, a workspace id denies a path (P1 refusal), with a real `getWorkspacePolicyView` rule set. All four of P01-P04 survive; only P05 died, by accident.
11. Audit `ws` (W2-T20): assert the audit entry of a scoped call has `ws === 'assistant:<uuid>'`.
12. Advert: grants beside folder tools, read-only run gets folder tools, assistant folder beating a workspace folder: add assertions (grant entries with an assistant folder yield no grant tools; `readOnly:true` with `assistantFolder` yields only pure tools; with both folders the workspace folder's tools come first and the set holds no duplicates).
13. `policyWorkspaceId` dropped in `resolveNodeRunFolder`: RS "judged by the run workspace" does not assert it. Assert `folder.policyWorkspaceId === <run workspace id>` and `null` for no workspace.
14. Inlined tier test: equivalent for real keys; optional row `nodeTierOpen('assistant:not-a-uuid') === true` pins the delegation (ADDR already tests uppercase; add the non-UUID `assistant:` case).

## Vacuous or weak tests
- toolGateNodeFolder: `policyWorkspaceId: null` is set in the loop fixture, so the P1 behaviour is untouched; the file has no P1 assertion (T18) and no audit-ws assertion (T20). The tests named in the plan for T10, T11, T17, T18, T20 are absent, matching the implementer's report (deviation section).
- W2-T22 (folderUndoShared): passes under both selectCaps mutants, so it proves nothing about caps eviction as written.
- T21 (c)/(d) are meaningful (both kill the sweep mutants); T21 (a)/(b) and the nodeCaps sign mutants are well killed.
- Mutant U15 (first try, tagging the entry object) corrupted the index and failed all 10 tests; it was invalid and redone with a WeakSet (U15b, KILLED).

## Reproduction
Scratch scripts: `mut.ps1`, `batch1.ps1`..`batch4.ps1` in the same folder (the plan's multi-mutant rows were run as separate mutants).
