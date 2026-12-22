CHANGE BEFORE GATE 1: keep the implicit-root model and the server engine; r1 does not run as written (the gate refuses every call under the `assistant:` scope key, the restore clear misses `.rtb`, the runner cannot write the journal under D0 D-12), and four engine choices should be simplified.

# Senior-advisor challenge: #2457 DESIGN.md r1 (nodews-adv-3, 2026-12-22)

Trigger: standing use (expensive-to-reverse plan before implementation). Direction only; no repository writes.

## Summary

- Three blocking defects (B1-B3), all cheap to fix now. No ruling needs reopening. One new maintainer question (P1), one already open in the sibling session (QS-4), one to mention (P2).
- Scope read: DESIGN.md r1, SIZING.md (targeted), the MC files named in the brief, `Agents/stages/2395/D0-DESIGN.md` D-12, the sibling `Agents/stages/2454/PLAN-S3b-S4a.md`, and source at 8262c0059 in worktree nodews-design. Reads and greps only. Source claims are VERIFIED by reading unless marked INFERRED or INHERITED.
- The sibling plan changed under me: I first read r1 (own Unit W, own grant key), and at the end of this run the file was r2, which drops Unit W, consumes this design, and raises X-1..X-7 and QS-4..QS-6. This report is aligned to r2 headers, conflict table and questions only; the rest of r2 was not re-read. New rulings seen there: MC-14697 (settings switch plus "Always for this assistant"), MC-14699 (server stays root).

## ROOT CAUSE (why r1 fails as written)

**B1. "The existing gate runs unchanged" is false: with `workspaceId = 'assistant:<uuid>'` every folder call is refused.** r1's premise row names three consumers of the scope key. I count fourteen, in two groups.
- Consent-store lookups, which know only desktop bindings: `toolAuthorize.ts:468` -> `folderGate.ts:28-31` -> `hasFolderConsent` (`folderConsent.ts:514`), so the gate answers `no-folder`; `folderUndo.ts:647` and `:415-420` (Undo authority); `folderUndo.ts:1333-1339` (boot); `ToolStepList.svelte:66` and `folderUndoRun.svelte.ts:128` (the Undo buttons; sibling X-7); `WorkspaceToolGrants.svelte:69` (settings list).
- Policy view: `toolAuthorize.ts:483-490` takes `hookWorkspaceIdOf` (`hookEngine.ts:18`), which returns the folder's workspace id. `getWorkspacePolicyView('assistant:..')` finds no record and returns `missing` with deny-all (`workspacePolicy.ts:171`, `:199-201`), and `denyByNameRefuses` (`toolAuthorize.ts:157-162`) refuses reads and writes alike; same view at `:497-503`, `:543` and `folderclient.ts:274-276`. r1 says the key "has no policy view"; the source comment there says "a view of no workspace denies everything".
- Also `advertisedFor.ts:59`, `folderTier.ts:105`, `folderDeleteSwitch.ts:206`, `toolAudit.ts:292` (audit `ws`).
All fail closed, so this is not a hole. It is undercounted critical-contract work and one undecided product point (P1).

**B2. The restore clear does not reach the server file for `.rtb`, and may not at boot.** r1 adds a sixth entry to `DEFAULT_IMPORT_CLEARS`. Only the `.bin` import uses that list (`backuplocal.ts:3909`, `:3970`). The `.rtb` restore has two separate hard-wired lists (`rtbRestoreInstall.ts:124-128`, `rtbBootRestore.ts:160-164`). MC-14766 names both formats. Also, `clearFolderConsentForRestore` documents that the start-up restore runs before the page mode is `store2`; a step gated on Node workspace availability (store2 plus cached caps) would be skipped there (INFERRED from that comment).

**B3. The runner cannot write the journal.** D0 D-12 (3) has the server refuse the runner key on `/api/write*` and `/api/remove*` (`D0-DESIGN.md:381`, `:424`; ships in S3a-2; no such code at HEAD). r1 never mentions it. On the runner the journal is then not `keep`, `folderTierEligible` is false (`folderTier.ts:99-106`), and no unattended change is covered, which is the case MC-14762 and MC-14691 exist for. Sibling r2 found the same (X-1, adding the awaited audit write; INHERITED) and asks QS-4. W2-T7/T8 use two page keys and prove nothing about the runner key.

## MISSED INSIGHT

1. One seam fixes most of B1. Every consent-store consumer goes through `getFolderConsent`, `hasFolderConsent` or `listFolderBindings`. If those three answer an assistant scope on a Node page from the server's switch, the gate hold, Undo authority, journal boot loop, both Undo buttons and the settings list work without a branch at each caller, and the module's restore seal applies to Node for free. r1 instead branches at two of the seven sites and misses the rest.
2. The journal is a single-launch design, not two races. Besides the two r1 fixes: caps eviction protects only this page's `inFlight` and `pins` (`folderUndo.ts:221-229`, `:315`; `selectCaps`, `folderUndoPlan.ts:532-555`), so page B can evict page A's pending or pinned entry; and the caps are global, 50 entries and 50 MiB for every assistant and every schedule on the server (`folderUndoPlan.ts:14`).
3. The grace rule compares the writer's `entry.at` with the resolver's clock. Two devices are two clocks; skew past the window re-opens the corruption the rule closes (INFERRED). `/api/caps` already returns `now`.
4. Hard-link create leaves a state the sweep does not repair: between `link(temp, target)` and `unlink(temp)` the target has `nlink 2`, which the engine's own rule answers `link`. With `restart: always` (`docker-compose.yml`) the server is back in seconds, the 10-minute age gate keeps the temp, and the file stays refused until a later restart.
5. `express.static` serves `<cwd>/dist` without auth (`server.cjs:56`), and `save/__exports` is removed recursively at every start (`server.cjs:333`). r1's root rules accept `dist/x` and any top-level `__` directory inside `save`.

## RECOMMENDED STRATEGY (verdict per item)

**(a) Address model: KEEP model A; CHANGE how the scope key is resolved and when the row is first written.**
- Model B is rightly rejected: `FOLDER_GRANT_TOOLS` has no producer outside its definition (`folderclient.ts:123`). Sibling r2 now builds on model A, so the two plans agree.
- Resolve the scope in two places, not per caller: the consent module (insight 1) and the policy-view choice in `hookWorkspaceIdOf`. Recommended for the second: the run's own workspace (`toolLoop.workspace?.id`), or no view when the run has none (P1). State what the audit row's `ws` holds. The W2a plan lists all fourteen sites with one test each.
- Tier row: r2 keeps it in `consent/workspace-tool-grants.json` under `assistant:<id>` and adds `gen` plus conditional writes in S3b-1 (X-4, C6). That file is written `'unconditional'` today (`toolGrants.ts:387`). Simplest sequencing: W2a offers once and this-reply only for the Node folder and writes no row; S3b-1 introduces the row in its final shape with MC-14697's card option and switch. That removes W2-T5's store half and the gen-less rows X-4 has to disown. Dark until S4b either way. If the orchestrator keeps "always" in W2a, W2a must carry the conditional write itself.
- MC-14693: compatible. The ceiling receives the scope key and can only narrow (`folderTier.ts:83-93`).
- Regrettable if: a Node assistant later needs a second root; `node-workspace:<uuid>` leaves no room. No ruling asks for it.

**(b) Switch in `save/__workspace-state.json`: KEEP; CHANGE the restore wiring.**
- A server file is right: one writer process, enforced for every key, no dependence on a page format, and a stale runner cannot recreate a deleted assistant's folder.
- Put the Node clear inside `clearFolderConsentForRestore`, beside its desktop branch (`folderConsent.ts:564-573`), keyed on the Node transport and not on availability or page mode. All four restore entries already call it (`.bin` page and boot, `.rtb` install and boot): no sixth store, no new `ConsentStore` member, no new notice copy in eight locales. A 404 counts as nothing to clear; any other failure keeps the seal as the function already does. One test per entry.
- Alternative not recommended: the switch as a byte-store consent binding. Less code and restore works untouched, but it loses server enforcement and inherits unconditional writes. Fallback only if W1 must shrink.

**(c) Undo journal in the page byte store: KEEP for attended pages; the runner depends on QS-4, which must be answered before W2a's Gate 1.**
- A server-side re-implementation of the planner is not worth it; r1's reasoning holds.
- QS-4 (a) (runner key may write `consent/folder-undo/*` and the audit key) is the least-code path and I support it: the server already classifies decoded key names (`store2Keys.cjs`, `server.cjs:22`), and D-12's stated hazard is a second store2 writer, which these keys are not. r1's journal design then stands with the additions below.
- QS-4 (b) promises a later server-side journal. Then W2a should take the journal's store through one seam now (the journal uses only read, conditional write, delete and list), so the later ticket swaps the store instead of adding a second journal beside existing data.
- Additions under either answer: judge the grace age on the server's clock; apply the same grace to caps eviction and the boot trim; skip the boot pass on the runner (X-6); add a runner-key reproducer once S3a-2's predicate exists.
- Desktop impact: acceptable. `tauriFilesStore.ts:182` reports `conditionalWrites: false`, so the unconditional path is untouched. The retry must re-run the whole link, including the blob write.
- Regrettable if: W2a ships before QS-4 and the answer is (b).

**(d) Engine safety: KEEP the shape; SIMPLIFY four points; FIX three.**
- Keep: one grammar on every host, lstat walk, realpath containment against a root resolved once, `nlink > 1` refusal for files found on disk, the per-workspace async queue (synchronous fs would stall every page on a Pi-class host), TOCTOU and second-process acceptances.
- Simplify 1: create by `lstat` = ENOENT then `rename`, inside the queue. Equal to `link` against every engine op, different only against a racing host process (already accepted), no `nlink 2` state, and it works on mounts without hard links. MC-14760 names an operator bind mount as the reason for the override. Drop the hard-link row from the code table.
- Simplify 2: drop the token replay map. The page mints a fresh token per call (`folderUndo.ts:477`, `:593-594`, `:1156`; the write site was not read, INFERRED for it) and resolves unknown outcomes by hash. Check the token's shape only.
- Simplify 3: sweep every temp at start, with no age gate. The gate protects only the second-process case r1 already accepts.
- Simplify 4: tally by one walk on first use per process, plus a re-walk before answering `workspace-full`. Drop the 60-second refresh and its test row. The cap is a runaway guard.
- Fix 1: check the switch when an op leaves the queue, not when it enters, and run `DELETE /:id` inside the same queue. Otherwise ops queued behind a 5 s walk run after revocation, and on Windows the folder rename can fail with files open after the switch row is already gone.
- Fix 2: inside `save/` allow exactly `__workspaces`; refuse a root at or inside `dist` and `server/`.
- Fix 3: state that a create makes missing parents inside the queue with each segment walked, that the realpath check for a create runs on the deepest existing parent, and that `read-many` buffers and leaves the queue before it sends.
- Windows: compare `dev`/`ino` with bigint stats; NTFS file ids exceed 2^53 (INFERRED, not executed).
- Docker: MC-14699 keeps the server root, so r1's Docker paragraph and its risk row are moot (X-3). Still map EACCES/EROFS to a read-only style code, not `io`, for operator bind mounts.

**(e) Keys and enforcement: KEEP.** Pages on every route, runner key on `fs/*` only, switch read per call on the server. With Fix 1 this meets MC-14243. No per-user work.

**(f) Split and order: CHANGE slightly.**
- W1a: the engine module with an injected fs and unit tests, no `server.cjs` edit. It need not wait for S3a-1 and gives the security review one focused file.
- W1b: state file, routes, caps, limiter, sweep, root rules, docs; after S3a-1.
- W2a is larger than estimated if the sites are branched one by one, about as estimated with the consent-module seam. W2b loses the sixth clear store.
- Order W before S3b stands (MC-14691). Pass X-3, X-4, X-6 and X-7 into r2 of this design.

Maintainer questions (not mine to decide):
- **P1 (new).** In a run with both a virtual workspace and the assistant's Node folder, do that workspace's deny rules and hooks judge the assistant-folder calls? r1 silently says no. Recommended: yes; none when the run has no workspace.
- **QS-4** (sibling session, security): answer before W2a's Gate 1.
- **P2 (mention).** Undo history on a server is one shared budget of 50 changes and 50 MiB across all assistants and schedules. MC-14769's later ticket is the natural place.

## NEXT INVESTIGATION (decidable)

1. Does a runner write to a `consent/` key bump the store2 feed or park attended pages? Read `handleWrite` and the feed bump (`server.cjs:2662-2676` and callers). Yes -> exclude those keys from the feed, or take the seam in (c). No -> QS-4 (a) is clean.
2. At a boot-time restore on a Node page, is the auth header available when `clearFolderConsentForRestore` runs? Yes -> wiring as in (b). No -> design an explicit server-side clear on the next authenticated call.
3. Does the write path ever re-send a token (`folderBackend.ts:304-317` and the journal's write site)? Yes -> keep the replay map.
4. Does any consumer need a consent answer without awaiting the server (a synchronous read)? Grep callers of the three consent functions. Yes -> cache with per-call revalidation at the gate only.

## DO NOT

- Do not branch on `startsWith('assistant:')` at each consumer: fourteen sites, of which r1 names six.
- Do not add a sixth consent store for the switch clear: it misses `.rtb` and costs eight locales of copy.
- Do not take W2a to Gate 1 before QS-4: answer (b) changes which journal seam W2a should build.
- Do not accept W2-T7/T8 as runner evidence: two page keys are not the runner key.
- Do not write gen-less `assistant:*` rows with unconditional writes in W2a.
- Do not combine hard-link create with the age-gated sweep: that pair produces the stuck `link` file.
- Do not add per-user isolation, provider checks or more link hardening: outside the posture and the 2026-12-22 ruling.

## UNCERTAINTY

- D-12 (3) is accepted design text, not code at HEAD (`runner-read-only`: zero matches in `server/node/*.cjs`).
- The sibling plan is moving; r2's body beyond its header, conflict table and questions was not re-read.
- Not read: `folderUndoPlan.ts` beyond caps, trim and sweep; the Rust engine; `handleWrite`; S3a-1's unmerged plan; the journal's write call site. Sizes are estimates.
- Hard-link support on Docker Desktop, SMB and exFAT mounts and bigint `ino` behaviour are general knowledge, not tested here.
- The consent-module seam assumes those three functions may await a server call on Node; item 4 checks it.
