[APPROVE]

# Gate 2 r3 (closure): S4b-2 (TS sync steps), #2584 / #410 stage S4b

Reviewer: opus-reviewer, fresh instance, read-only on the repository. Dispatch `sync4b-g2-2r3`. Round 3 of the S4b-2 Gate 2
(round 2: `gate2-2-r2.md`, [REJECT] on F3-r2 only).

## Summary

F3-r2 is CLOSED. The round-2 mutants P1, P4, P5 and P6 now each fail the S4-SIDES/S4-GRANTS row by observation, not by a
throw. I also planted a call to each of the six approval clears through a computed dynamic import that the static guard cannot
see (S1-S6). Each one fails the spy assertion with a count of 1 for exactly that spy. That proves every `vi.mock` id resolves
to the module production code loads. A clear planted outside drive/sync (in `sideStores.applySideAction`) is caught too (S8).
The static guard reads real import specifiers and fails on each planted import form I tried (G1-G4). The remediation changed
only two test files, and no production file changed. E-r2-1 (row title) is closed as well. No new SUBSTANTIVE issue.

## Findings

None SUBSTANTIVE. No EDITORIAL findings.

### F3-r2 CLOSED (verification-gap from round 2)

- **Closure condition (r2):** "the row(s) pass, and P1, P4 each fail at least one row by observation, not by a throw." Met:
  - P1 (b7 clears `side.ui-prefs`): killed (1), by the S4-GRANTS row's byte snapshot. Received
    `[...,[]]` against expected `[...,[["risutanium.grid.sort","a local preference"]]]` (logs\P1.txt).
  - P4 (literal dynamic import of `clearScriptApprovalsForRestore`): killed (2). The spy row shows `"scriptApprovals": 1`.
    The guard row shows `pullCommit.ts -> ../../process/mcp/scriptApprovals`.
  - P5 (`clearWorkspaceStdioApprovalsForRestore`): the spy row shows `"stdio": 1`, and the guard names the import. The extra kills
    in other files (pullRecovery (e), two N21 vector rows) come from the real module throwing under node in files that do not
    mock it. In pullCommit.test.ts the kill is by observation.
  - P6 (P4 inside try/catch): killed (2), `"scriptApprovals": 1` plus the guard.
- **Coverage of the clears:** `DEFAULT_IMPORT_CLEARS` (deviceConsentClear.ts:36-42) lists five clears. The test mocks those five
  plus `clearDeviceConsentForImport` (the entry point that runs them). The `vi.mock` ids are
  `src/ts/process/mcp/{toolGrants,stdioApproval,scriptApprovals}`, `src/ts/process/mcp/folder/{folderConsent,folderGrantHistory}`
  and `src/ts/drive/deviceConsentClear`. They match the modules that deviceConsentClear.ts and rtbRestoreInstall.ts import
  (rtbRestoreInstall.ts:17-21), and Grep of the export definitions under src/ts/process/mcp confirms the same modules. The
  `src` alias is `/src` in vitest.config.ts. rtbRestoreInstall also calls `disarmSchedulesForRestore` and `auditRestore`. Neither
  is one of the stores DESIGN S4-GRANTS names (DESIGN.md:620: "the five approval stores and ui-prefs, plugin-permissions,
  connection-keys"), so they are outside this row.
- **Wrong-path check (the mocks are not vacuous):** for each spy, a mutant calls that clear through
  `const p = '<dir>' + '<name>'; await (await import(p)).<fn>()` from the b7 `writeSide`. The guard's regex cannot see that
  form, so only the spy can kill it:
  - S1 `"scriptApprovals": 1`, S2 `"stdio": 1`, S3 `"toolGrants": 1`, S4 `"folderConsent": 1`, S5 `"grantHistory": 1`,
    S6 `"deviceConsent": 1`;
  - S7 (S1 inside try/catch): `"scriptApprovals": 1`.
  If a mock id did not match the production module, the call would reach the real module and the count would stay 0.
- **Reach beyond drive/sync:** S8 adds a static `clearToolGrantsForRestore` call inside `applySideAction` (src/ts/drive/rtb,
  which the guard does not scan). It is killed (1) with `toolGrants: 1`, so the runtime spies cover the transitive path of a
  whole pull.
- **Static guard:** it walks every non-test `.ts`/`.svelte` file under src/ts/drive/sync. There are 21 sources (Grep count), so
  the `> 10` floor holds. It reads `from` / `import(` / `import '` / `require(` specifiers. Results:
  - G1 side-effect `import '../../process/mcp/toolGrants'` in syncSession.ts: killed;
  - G2 alias re-export `export { ... } from 'src/ts/process/mcp/folder/folderGrantHistory'` in syncSides.ts: killed;
  - G3 multi-line, double-quoted import of folderConsent in devSyncSandbox.ts: killed;
  - G4 type-only import of `"../deviceConsentClear.ts"` with an extension: killed;
  - S9 static import plus call of `clearDeviceConsentForImport`: killed by both rows (the spy shows `"deviceConsent": 1`). Other
    files failed to load (`window is not defined`), which is why that run counts 122 tests. That collateral does not matter for
    the kill.
- **FakeStorage:** `setItem` / `removeItem` now go over `data` (syncNativeFake.ts, FakeStorage). This matches `Storage` for
  string values, and `length` / `key` / `getItem` are unchanged.
  - F1 (P1 with the round-2 fake, no setItem/removeItem): SURVIVED, 397 of 397. So the fake change is what makes P1 visible.
  - F0 (round-2 fake, no mutant): 397 of 397 pass, so no row depends on the old throwing behaviour.
  - The other users of `sides.storage.data` (syncPush.test.ts:211-212, syncSides.test.ts:124-125, syncPullRows.test.ts:1597
    pre-commit S4-GRANTS snapshot) seed data or snapshot it. None of them relied on a throw. The pre-commit snapshot also gains
    sensitivity to a ui-prefs write. The full sync suite passes.

### E-r2-1 CLOSED

The row title now reads "... leaves every device-local store byte-identical and calls no approval clear"
(pullCommit.test.ts:353). This matches what the row checks.

## Remediation scope (no production change)

- **Byte comparison** of the whole `src` tree (7922 files) against the round-2 mirror `g2-2r2scratch\m\src`. Two files differ:
  tests\pullCommit.test.ts and tests\syncNativeFake.ts. Every other file is identical.
  - Caveat: the round-2 mirror's mutated files were restored from the worktree by r2's `Sync-Mirror`. This is the same
    baseline r2 used.
- **`git diff --stat`:** 19 files, +1210/-50. Round 2 read +1204/-50; the +6 is the FakeStorage methods.
  pullCommit.test.ts is untracked. The src-tauri numstat lines are unchanged.
- **Line endings:** pullCommit.test.ts has 1050 CRLF and 0 bare LF; syncNativeFake.ts has 2047 CRLF and 0 bare LF. Neither has a
  BOM, and both have 0 non-ASCII bytes.
- **Worktree state:** `git status --short` lists 26 entries (19 M, 7 ??), the same set as at the start. It was unchanged after my
  runs.

## Rebuttals from the previous round

None. fix3.md disputes no round-2 finding.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- The guard's specifier regex accepts only `'` and `"`. A backtick template dynamic import or a computed specifier passes it.
  Inside a whole pull, the spies catch such a call (S1-S7). The recovery path (pullRecovery.test.ts) runs without the spies, so a
  computed-import clear planted only in the recovery path would be caught by neither. Benefit: low, since writing that would be
  deliberate. Cost: either add `` ` `` to the regex, or add the same six `vi.mock` spies plus a zero-call assertion to one
  landed-recovery row.
- Carried from round 2, unchanged: log the swallowed error in the `internal` stop; add an in-run null-`preOid` replacing row
  (R34); `LandedContext.expectOf` is still never passed.
- An observation, not a finding: in my first full-suite run, two S4-HOLD rows in pullCommitHold.svelte.test.ts failed. Both
  were concurrent with my mutant batch on a machine running about 30 node processes. The first failure was a 40 s timeout on a
  cold boot; the second followed from it. The same rows passed when the file ran alone (11 of 11) and in a clean rerun
  (910 of 910). This round did not change that file. The cold-boot cost under load is a CI-flake risk only.

## Evidence (executed)

**Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b`, HEAD 387fcc2e6, plus the uncommitted S4b-2 diff:
- 19 tracked files, +1210/-50;
- untracked: devSyncSandbox.ts, pullCommit.ts, pullRecovery.ts, and the tests pullCommit.test.ts,
  pullCommitHold.svelte.test.ts, pullDurability.test.ts, pullRecovery.test.ts.

**Platform:** Windows 11, Node (repo junction `node_modules` to `C:\Projects\RisuAI\node_modules`), vitest 4.1.12.
pullCommit.test.ts runs under `@vitest-environment node`.

| command | result |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/ts/drive/sync --maxWorkers=2` (worktree root), run 1, under load | 2 failed / 908 passed: S4-HOLD timeout cascade, see the advisory above |
| same file alone: `... run src/ts/drive/sync/tests/pullCommitHold.svelte.test.ts` | 11 of 11 passed, exit 0 |
| same full command, run 2, after the mutants finished | 28 files, 910 of 910 passed, exit 0 |
| `pnpm check` with `NODE_OPTIONS=--max-old-space-size=8192` (worktree) | COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS (the known tsconfig "would overwrite input file" warnings and existing Svelte warnings), exit 0 |

Rust was not re-run: no src-tauri file changed since round 2 (identical numstat).

**Mutants:**
- Scratch mirror `g2-2r3scratch\m`, a fresh copy of the worktree: src, docs, patches, public, server, util and the root
  config files, with a `node_modules` junction.
- Runner `g2-2r3scratch\mut.ps1`. Each mutant is applied alone to sources freshly copied from the worktree.
- 8 test files: pullCommit, pullRecovery, pullCommitHold.svelte, pullDurability, syncPullRows, syncPull, syncPush,
  syncPushRows. 397 tests.
- Summary in `mresults.txt`; logs in `logs\<tag>.txt`.

| mutant | result |
|---|---|
| P0 none | 2 S4-HOLD rows timed out under load (the same flake as full run 1); every other mutant run passed them |
| P1 b7 clears side.ui-prefs | killed (1): S4-GRANTS byte snapshot |
| P4 literal import, clearScriptApprovalsForRestore | killed (2): spy (scriptApprovals 1) and guard |
| P5 literal import, clearWorkspaceStdioApprovalsForRestore | killed (5): spy (stdio 1) and guard; 3 collateral rows from the real module throwing in unmocked files |
| P6 P4 in try/catch | killed (2): spy and guard |
| S1-S5 computed import (guard-blind) of scriptApprovals, stdio, toolGrants, folderConsent, folderGrantHistory | each killed by the spy row with that spy at 1 (S2, S4 add collateral rows) |
| S6 computed import of clearDeviceConsentForImport | killed: deviceConsent 1 (plus collateral) |
| S7 S1 in try/catch | killed (1): spy |
| S8 toolGrants clear in sideStores.applySideAction (outside drive/sync) | killed (1): spy, toolGrants 1 |
| S9 static import plus call of clearDeviceConsentForImport | killed: spy (deviceConsent 1) and guard |
| G1 side-effect import of toolGrants | killed (1): guard |
| G2 `src/` alias re-export of folderGrantHistory | killed (1): guard |
| G3 multi-line double-quoted import of folderConsent (devSyncSandbox.ts) | killed (1): guard |
| G4 type-only import `../deviceConsentClear.ts` | killed (1): guard |
| F0 round-2 FakeStorage, no mutant | 397 of 397 pass |
| F1 P1 with the round-2 FakeStorage | SURVIVED, 397 of 397 (shows the fake change is what kills P1) |

The mirror's sources were restored after the last mutant (`Sync-Mirror`).

## Artifacts (outside the repository; no repository, git or index writes)

- `C:\Users\yor42\AppData\Local\Temp\sync4b\gate2-2-r3.md`: this report.
- Under `C:\Users\yor42\AppData\Local\Temp\sync4b\g2-2r3scratch\`:
  - `m\`: scratch mirror;
  - `mut.ps1`, `mut.log`, `mresults.txt`, `logs\*.txt`;
  - `vitest-all.txt` (run 1), `vitest-all2.txt` (run 2), `hold-alone.txt`, `check.txt`.
- Read, not modified: `C:\Users\yor42\AppData\Local\Temp\sync4b\g2-2r2scratch\m\` (round-2 baseline).
