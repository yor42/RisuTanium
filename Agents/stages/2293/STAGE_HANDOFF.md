# Stage handoff: D1-3c (#2293), next D2-1

Maintainer ruling MC-13422 split D1-3 into three stages. This file closes stage D1-3c; D1-3a's handoff is `Agents/stages/2284/STAGE_HANDOFF.md`, D1-3b's is `Agents/stages/2292/STAGE_HANDOFF.md`.

## Completed

- PR for branch `claude/d13c` (closes #2293), planned on origin/main f220055ca, merged with origin/main 24e49c2d1 (M3 #2311) before Gate 2.
- Sizing `SIZING.md` (investigator); plan `PLAN.md` (designer, revision 0).
- Gate 1 by a fresh `opus-reviewer`: round 1 [EDITORIAL] F1-F8 (`g1-r1.md`), applied in implementation.
- Gate 2 by fresh `opus-reviewer`s: round 1 [REJECT] (`g2-r1.md`): F1 empty German `restoreGrantHistoryClearFailed`; F2 no killing test for the undo-run module's barrier wiring. Both fixed; round 2 [EDITORIAL] (`g2-r2.md`): R1 applied in this file, R2 (one unwrapped comment line in `folderGrants.ts`) left.
- Maintainer rulings in `Agents/mc/d13c.md`: MC-13510 (v2 only with a grant entry), MC-13511 (engine and undo-run API only), MC-13512 (grant Undo waits while the subject has a run), MC-13513 (unreadable or newer journal or audit file fails the clear), MC-13514 (utility-task grant writes journal), MC-13515 (script-clear failure text reworded). MC-13516..13519 are unused.

## Changed contracts

- C1 persisted format: `consent/folder-undo/index.json` stays v1 while it holds only workspace entries and is written as v2 (owner `{kind:'grant', sub}`, `ws: null`) when it holds a grant-owned entry; strict decoder; v1 read forward; an older build reads v2 as `newer` and leaves it untouched.
- C2 grant write order: lock, barrier, `resolveHeld` through the write's handle, hash check, journal append, barrier again with no await before the native call. Session and Remember grant writes journal; Once stays `off`, and the client still refuses a Once binding that is not `off`.
- C3 security: undo-mode handles are opened only in `src/lib/Utility/folderUndoRun.svelte.ts`, one per pre-check and one per execution, each closed in `finally`; tickets carry the grant id, never a handle.
- C4 clears: the grant-history clear (`folderGrantHistory.ts`: grant-owned journal entries with their blobs, pinned and in-flight included, and grant audit entries; workspace history untouched) is the `.bin` consent-clear step after the folder links, and the `.rtb` page and boot step right after the folder clear, stopping the restore on failure.

## Files

Source: `src/ts/process/mcp/folder/{folderUndoPlan,folderUndo,folderApproval,folderGate,folderGrants,folderGrantHistory(new)}.ts`, `src/ts/process/mcp/{folderclient,toolAudit}.ts`, `src/lib/Utility/{folderUndoRun.svelte.ts,FolderUndoPanel.svelte}`, `src/ts/drive/{deviceConsentClear,rtbRestoreInstall,rtbBootRestore}.ts`, `src/lang/*` (3 new keys, `restoreScriptsClearFailed` reworded, 8 locales). Tests: new `folderUndoGrant.test.ts`, `folderUndoRunGrant.svelte.test.ts`, `grantHistoryClear.test.ts`; amended journal, plan, target, gate, delete, audit, clear, restore and reset suites (see the PR file list).

## Tests and evidence

- svelte-check 0 errors, 9 warnings (unchanged) on the merged tree.
- Targeted vitest over `src/ts/process/mcp`, `src/ts/drive`, `src/lib/Utility`, `src/lang`, the delete and bootstrap tests: 548 files; the only failures were 20-second timeouts in untouched heavy files (`rtbExport`, `binDatabaseStream`), which pass when run alone (116 files, 2314 tests).
- localeParity 7/7.
- Reproducers fail on base in scratch copies; mutants: stage A 32 of 33 killed (M27 equivalent), stage B all killed except M32 (equivalent); Gate 2's own set in `g2-r1.md` (X2/X3 now killed by the F2 rows).

## Known limitations

- L1 Boot reconcile revokes absent assistants' grants but leaves their journal entries inert until the trim or caps.
- L2 Utility-task entries are removed only by the trim, the caps or the clears (MC-13514).
- L3 No grant Undo surface before D2-1/D1-4 (MC-13511). The approval card shows undo for Session grant writes, which are unreachable until D2-1.
- L4 Grant audit entries recorded after the clear by a call already past its barrier, or caused by the seal, remain (log only, no authority).
- L5 The launch pass never resolves grant-root entries without a binding (D-23).
- L6 The undo handle's rights skip is native (N21); the TS tests use the fake.
- An unreadable or newer journal or audit file stops every full `.rtb` restore, also on Android where no grant exists, until the file is replaced; no in-app action clears it (MC-13513). The failure text covers the newer-file case.
- Equivalent or near-equivalent survivors named in `g2-r1.md` F5 (X4, X12, X16, X18).

## Instructions for D2-1

- Register `setFolderGrantRunProbe` with the open-runs registry; until then grant Undo fails closed. Acceptance row: "grant Undo waits while that subject has an open run; available otherwise" (MC-13512).
- The probe counts only the subject's tool runs, never the undo runs `folderUndoRun` opens.
- The probe reads reactive state, so the panel's Restore anyway and Skip enable when the run ends; add that row.
- `ToolLoopGrantEntry.rootKey` must equal `folderRootKey(view.canon)`; it now also drives physical resolution through the handle (acceptance row).
- Wire the step-list and manager Undo for grant writes (`ToolStepUndo` is still `{id, ws, run}`), or hand it to D1-4 explicitly (MC-13511).
- Unchanged from the 2292 handoff: the run registry and delete-step close (MC-13501), unique aliases per run, `FOLDER_GRANT_TOOLS` filtered by `folderToolRightsAllow`, the card line naming the folder by its label (MC-13500).
