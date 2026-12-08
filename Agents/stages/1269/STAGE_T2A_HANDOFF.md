# #1269 stage T6-2a handoff: consent, floor, folder gate and read client (dark)

## Completed

- PR on branch `claude/1269-t6-2a` (Refs #1269; the ticket stays open), base origin/main 28f457ed2. Its scope is the T6-2a row of the PLAN v10 addendum, plus one scope amendment (MC-9232).
- New files:
  - `src/ts/process/mcp/folder/folderFloor.ts`: the floor, a pure mirror of `floor.rs`.
  - `folder/folderConsent.ts`: consent v1 under `consent/folder-bindings.json`.
    - Bind, rebind (replace, MC-9231), unbind, and `removeWorkspaceFolderConsent`.
    - The seal, and `clearFolderConsentForRestore` (written, not wired).
    - `hasFolderConsent`, `getFolderConsent`, `folderAvailable`, `takeFolderConsentNotice`.
  - `folder/folderGate.ts`: consent step 3, the floor and root check step 9.
  - `mcp/folderclient.ts`: the read client; `getToolList()` returns `[]`.
  - Tests: `folder/tests/{folderFloor,folderConsent,folderclient}.test.ts`, the `folder/tests/folderWire.ts` helper, `mcp/tests/{toolGateFolder,mcpFolderClient}.test.ts`.
- Edited:
  - `toolCapability.ts`: seven folder rows and `FOLDER_READ_TOOLS`.
  - `toolPathArgs.ts`: the folder path arguments.
  - `toolAuthorize.ts`: the A5 order. `denyListRefuses` is split into a by-name half and a by-path half, with the floor between them and outside the view guard. `PATH_RULE_URLS` gains `internal:folder`.
  - `request/toolLoop.ts`: `ToolLoopFolder.canon`, the `floor` and `folder-missing` reasons, and `folderMissingToolContent`.
  - `toolAudit.ts`: `folder-missing`.
  - `mcp.ts`: the `internal:folder` case.
  - `folderBackend.ts`: `checkRoot` (MC-9232).
  - The floor fixture: the Kelvin-sign row.
  - Existing gate, capability, permission, hook, advertisedFor and grantsNotExported tests.
- `Agents/mc/1269-t62a.md`: MC-9230..9233.

## Dark-stage invariants (T6-2b lights them)

- Nothing advertises a folder tool:
  - `FolderClient.getToolList()` returns `[]`.
  - `advertisedFor.ts` is untouched.
  - The `getMCPTools` row guards both.
- No app code calls `bindFolder`, `unbindFolder`, `removeWorkspaceFolderConsent` or `clearFolderConsentForRestore`, or sets `toolLoop.folder`.
- There are no locale keys and no device row.

## Tests and evidence (Windows 11, worktree)

- Part 1: the `src/ts/process/mcp/folder` Vitest set passes 190 tests. `cargo test --lib folder` passes 89.
- Part 2: targeted gate, client, capability and hook tests pass. With the extended timeouts the heavy suites need, `src/ts/process/tests` passed 280 files and 6335 tests.
- Gate 2 reviewer's own run: 19 files, 636 tests passed. svelte-check (8 GB heap): 0 errors.
- Source-scan set before the push:
  - 186 files: every readFileSync test, plus areaParts, StudioPresetAdvancedForm.provider, localeParity and fieldRegistry.
  - 6215 passed, 3 skipped.
- Base demonstrations, using scratch copies of 28f457ed2 with consent and client stubs:
  - F-BE fails on the base.
  - toolGateFolder: 85 of 124 tests fail on the base, including F4, F5, F8 and the F11a floor rows.
- Mutants, run in scratch copies:
  - Every planned T6-2a mutant is killed. M28 was run by hand and killed by F22.
  - Equivalent survivors:
    - M96 backend-only and M96 client-only: they are two independent guards, and removing both is killed by F38.
    - The entry-only seal checks of bind and unbind: the in-step check gives the same result, and M-S2b is killed.
  - Gate 2's own mutants G1-G10 (step 3 removed, floor removed, folder class grantable, rebind skips forget, S1 fail-open and others) are all killed.

## Gates

- P6: NO (MC-9233).
- Gate 1:
  - Round 1: opus-reviewer [REJECT]. S1: rebind left the old root in the allow set.
  - Round 2: a fresh opus-reviewer returned [EDITORIAL]. E-a..E-d were applied in the implementation.
- Gate 2: opus-reviewer [EDITORIAL], with 0 substantive findings.
  - E1 (a stale comment) and E2 (the `authorizeToolCall` doc) were fixed in this PR.
  - E3 and E4 are carried below.

## Carried to T6-2b (must be handled when the read side lights)

- Gate 2 E3: `bindFolder` accepts an empty canon, which its own decoder rejects. That write would put the store into unwritable mode for the session. The bind UI must pass only a pick's canon, or refuse `''` before the write.
- Gate 2 E4: a folder call is not refused as `unadvertised` when `toolLoop.advertised` is undefined. Consent, floor, deny and the root check still apply. The run owner sets `folder` and `advertised` together, or the gate refuses `internal:folder` when `advertised` is undefined, as it does for workspace servers.
- Gate 1 round 2 E-b: a pick racing a narrowing operation (rebind, unbind, delete or refusal on another workspace) can leave an honoured binding without its allow-set entry. This fails closed: the next call gets `no-folder`, and picking again heals it. The bind UI keeps one pick-and-bind in flight at a time and does not run unbind or delete concurrently with it.
- Gate 1 round 2 E-a residual:
  - If a native forget fails (its roots-file write fails), the old root can come back from the roots file after a restart.
  - It stays until the next refusal, unbind or delete in loaded mode.
  - Exposure is page script only; the gate's consent step still refuses model calls.
- MC-9233: keep the T6-2b step texts text-only, and check alert paths for model-written text before lighting.
- Execution-time coded refusals from the client are plain text, so the step outcome is `ran`; T6-2b decides step tagging.
- `toolLoop.folder` is set once at run start and never reassigned, because the client re-reads it after the gate has judged it.

## Leftovers for later stages

- T6-4 (Gate 1 round 1, E8): `writtenTextKey` keys on `write_file` for `internal:folder` (toolAudit.ts), but the folder tool is `folder_write`. Folder writes log no content size until T6-4 fixes the key.
- folderclient.ts duplicates `splitLines`, `cutToBytes` and the search matcher from workspaceclient.ts. A later stage may export them.

## Next stage

T6-2b, which lights the read side, and T6-3a (Rust writes), which may run in parallel with it (PLAN v10 order). The roots-file move from MC-8870 is merged (#1536, #1549). Read PLAN.md v10, this file, `Agents/mc/1269-t62a.md` and the Gate 2 report's carries above. The maintainer is asked before each stage starts (MC-3621, MC-3622).
