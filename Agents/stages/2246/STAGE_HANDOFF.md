# Stage handoff: D1-2a consent lifecycle core (#2246, campaign #2150)

Branch `claude/d12` from `origin/main` `5dd7437d7`. One PR, one stage. Tier 2, critical contracts: the native folder allow set and grant store lifecycle, and the grant permission boundary. Decisions: `Agents/mc/d12.md` (MC-13170..MC-13173). D1-2 was split (MC-13170): the `.bin` import half is #2248 (D1-2b).

## What landed

- **Allow-set boot reconcile (`folderConsent.ts`).** After a `loaded` decode on a desktop store2 page, the first consent call retains exactly the bound canons, also with zero bindings, so a native root with no binding is cleared (Gate 1 advisory A4 of #2229). It never runs in `unwritable` or while sealed; a seal-skipped reconcile is owed to the next pick. `pickWorkspaceFolder()` awaits it; both picks in `WorkspaceManager.svelte` `chooseFolder` go through it.
- **TS grant client (`folderGrants.ts`, new).** `revokeAllFolderGrants`, `revokeFolderGrantsOfSubject`, `listFolderGrants`, `openFolderRun` (the one gated authority call, through `gatedCall`, which D1-3 and D1-4 reuse), a grants seal, memoized `ensureFolderPageReset`, `folderGrantsAtBoot` / `reconcileFolderGrantsAtBoot(liveIds, complete)` (D-19 skip rules: degraded load, unreadable entry), and the A1 delete step. Native calls only on desktop (`isDesktopTransport()`); grant calls also need store2.
- **page_reset (D-20, MC-13172).** A failed `folder_page_reset` fails grant use closed; the next grant call retries it. Workspace bindings are unaffected.
- **`.rtb` restore clear.** `clearFolderConsentForRestore` seals grants, calls `folder_grants_revoke_all` before `folder_forget_all` (also before the page is store2, the start-up restore), and returns `ok:false` on a failure so both `.rtb` paths stop as before; `ok:false` releases both seals.
- **A1 delete step (MC-13171).** A1's registry moved verbatim to `assistantDeleteSteps.ts` (re-exported by `assistantLifecycle.ts`) so `bootstrap.ts` `loadData` registers the grants step (order 100) without loading the Utility graph. `invalidate` is sync and idempotent; `remove` never throws, so a failed native revoke does not keep the assistant.
- **Texts (MC-13173).** `utility.workspaces.folderRefusedUnverifiable` and `folderRefusedOverlap` in en and all 7 locales; `workspacePickRefusal` maps both codes.
- Nothing persisted changes: grants file, roots file, consent file, `.bin` and `.rtb` formats unchanged. No Rust change.

## Instructions for later stages

- **D1-2b (#2248):** `.bin` import clears, `{onFailure:'keep-sealed'}`, seals E3, D-26 and the other import notices, O-B. `clearFolderConsentForRestore` already calls revoke_all and seals grants.
- **D1-3:** route the remaining wrappers (grant pick, create, narrow, revoke, run close, undo run) through `gatedCall` (L5); `invalidate` closes the subject's open runs once TS holds runs (L4); drop the subject's grant-owned undo journal entries on delete (L3).
- **D1-4:** the grant pick and create must first await the allow-set reconcile, or a root left unbound from an earlier launch can refuse them as `overlap` or count for the share rule (L10); the list view must consult the page-reset state, because after a failed reset `listFolderGrants` still shows the previous page's Session and Once grants (L11); a notice text when page_reset keeps failing (L9).
- **Delete UI stage (A2 or D1-4):** the "may come back after the app restarts" notice when the grants step's revoke was not saved (L1), and a confirmation line from the step's `describe` (L2). `deleteAssistant` has no production caller yet.

## Known limitations

- An unbind of another workspace while a pick dialog is open can retain without the in-flight root (pre-existing, L7).
- `folderRefusedUnverifiable`'s remedy fits the unreadable-mounted-volume branch loosely (L8); `folderRefusedOverlap` says "an assistant", while native `overlap` also covers utility-task grants (none can exist before D1-4).
- RR2b is a guard for the new pick ordering, not a base reproducer (it fails on base by a missing export).
- Equivalent mutants: M6a, MG2c, MG2d alone, MR5; M41c2 is defence in depth.

## Evidence

Gate verdicts, tests, red-on-base runs and mutant tables are in the PR body.
