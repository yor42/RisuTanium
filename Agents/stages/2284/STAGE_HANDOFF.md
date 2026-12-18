# Stage handoff: D1-3a (#2284), next D1-3b (#2292) then D1-3c (#2293)

Maintainer ruling MC-13422 (2026-12-18) split D1-3 into three stages. This file closes stage D1-3a.

## Completed

- PR for branch `claude/d13` (closes #2284), base origin/main 8b8bd50be.
- Gate 1: round 1 REJECT (undo-mode handles reachable through `openFolderRun`; pick-time codes counted toward the error cap), round 2 APPROVE. Gate 2: APPROVE, no substantive finding. Both by fresh `opus-reviewer`s.
- Changed contracts: (C-1) security boundary: every TS folder backend call names its folder by exactly one of a root string or a grant handle; both or neither answer `invalid` before any native call; root callers are unchanged; `openUndoRun` is the only TS code that sends `undo`. (C-2) audit entry format (`consent/tool-audit.json`, still v1): grant entries carry `sub`, `gr`, `rt`, `dur`, `ws: null`; new `dec` values `grant`, `narrow`; older builds keep and show such entries.

## Architectural decisions

- `src/ts/process/mcp/folder/folderRights.ts` (new leaf, no imports) holds `FolderRight` and `FOLDER_RIGHTS`.
- `folderBackend.ts`: `FolderAddress = {root} | {handle}`; a plain string stays a root.
- `folderGrants.ts`: `pickFolderGrant`, `createFolderGrant`, `narrowFolderGrant`, `revokeFolderGrant`, `closeFolderRun`, `openFolderRun` (no `undo` parameter), `openUndoRun(subject, grantId)`. Pick, create, run open and undo open go through `gatedCall`; narrow, single revoke and run close are ungated removals (Gate 1 OI-1).
- `toolLoop.ts`: `ToolLoopGrantEntry` / `ToolLoopGrants` (each entry also carries `duration`, Gate 1 OI-2); `grants?` on `ToolLoopState`, written only through `applyTurnScope` (MC-9281).
- `folderApproval.ts`: `bad-handle`, `grant-expired` refused/no-folder; `no-right`, `once-used` refused/floor with the model text "This folder access does not allow that; nothing was done."; `identity-changed` refused/folder-missing; the 8 pick-time codes refused without a reason. None counts toward the run's error cap; the 20 pre-grant codes keep their tags.
- `toolAudit.ts`: `sub` is `a:<id>` or `u:<id>` with id `[0-9A-Za-z_-]{1,64}`, else `invalid`; `rt` comma-joined right names; `sub` is clipped last, to no fewer than 8 points, to keep the 512-byte bound.
- No native change, no locale keys, no production caller yet (D2-1 opens runs).

## Tests and evidence

- `pnpm check` 0 errors. Targeted vitest: 50 files, 1686 tests pass (re-run independently by the session).
- Red on base: W9, C1-C4 fail on assertions; W1-W8, L1, L2, U1(c) fail for missing seams.
- Mutants: 38 planned mutants killed in scratch copies (implementer 10, test-warrior 28, none survived); the Gate 2 reviewer's own 13: 10 killed, 3 survived (known limitations below).
- Local runs used installed vite 8.3.5; the lockfile pins 8.3.7 (lane A install pending); CI uses the lockfile.

## Known limitations (PR body)

- G2-E1: the audit test does not pin the `sub` clip order or its 8-point floor.
- G2-E2: the address test has no mixed-type "both keys" row.
- EA3 with G2-E3: the `undo` source scan misses a same-module wrapper, a re-export and a shorthand `undo` property; W9 carries the behavioural half.
- EA1 / R4: the `sub` charset cannot tell a one-segment label from an id; ids outside the charset are audited as `invalid` (assistant ids are uuid v4; D2-1 should mint utility-task ids in the charset).
- R5: pre-existing multi-byte `conv`/`ws`/`hook` overflow of the 512-byte bound; an all-ASCII contrived maximum reaches 513 bytes.
- R8: pick-time codes on the tool path answer with the generic io text (unreachable from any tool path today).

## Instructions for D1-3b (#2292)

Gate and tools: tool alias argument; `folderclient.ts`, `folderGate.ts`, `toolAuthorize.ts` address the folder by the run's handle; the approval binding gains alias and handle and `writeTool` compares them; TS right check before the preview; single Once changes written `undo: 'off'` (BATCH-GRANT-DESIGN). Also take the open-runs registry and the grants delete step's `invalidate` closing the subject's runs (or hand them to D2-1 explicitly). Tier 2 security boundary: designer plan, `opus-reviewer` Gate 1 and Gate 2. Mode-neutral names (MC-13421).

## Instructions for D1-3c (#2293)

Undo journal index v2 with owner tag and nullable workspace id (MC-13423); `resolveHeld` grant branch; `folderUndoRun.svelte.ts` opens and closes undo runs through `openUndoRun`; availability; the grant-entry audit predicate (`typeof sub === 'string'`); the subject delete step drops the subject's grant-owned journal entries (2246 L3). Clears (MC-13420, MC-13424, MC-13425): grant-owned journal entries with their blobs and grant audit entries, in the `.bin` import consent clear (same ordered step, keep-sealed, fresh `removed`, a `binImportConsent` store-name key in all 8 locales, rows and resets in the page, boot and unit suites) and in the `.rtb` restore clear after the folder clear, stopping on failure. Serialize with R-1a1 (#2280) on `deviceConsentClear.ts`, the locale keys and the reset blocks.

## Unassigned

- R-D1-2 "grants ended" notification (D2-BOUNDARY-SIZING): no owner yet; lane A to assign.
- Audit display words for `grant`/`narrow` with en + 7 locales: D1-4.
