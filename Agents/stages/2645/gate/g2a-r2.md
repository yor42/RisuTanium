[APPROVE]

# Gate 2 round 2 (opus-reviewer): #2645 E6-1, remediation of round 1

Reviewer: opus-reviewer, fresh instance (workflow-dispatch irise6-g2a-r2). I did not write this code. Read-only in the repository; scratch only under `C:/Users/yor42/AppData/Local/Temp/irise6-g2a2-scratch/`. The round count continues: round 1 was [REJECT] on F1.

## Summary

- **F1 is closed.**
  - The settings tool's `theme` no longer carries an `enum`. The non-empty values are named in a module-level `THEME_DESCRIPTION`.
  - No `hybridIrisTools()` schema holds an empty enum value. The new walk test E6-T-ENUM checks this over every `internal:iris` tool that `advertisedFor` offers with propose.
  - The parse-time check (`scalarAllowed` in `parseSettingsArgs`) is unchanged.
  - Apply still enforces the check: Apply rebuilds through `parseSettingsArgs`, and the block re-check remains as well.
  - Against the pre-fix schema, E6-T-ENUM fails and the new S-T5 test fails too. I reproduced both myself.
- **E1 to E4 and N1 are handled.**
- **The three changed contracts are unaffected.** The only application-code changes in this round are one schema line plus its description constant, and one logged branch in `irisOwnedApply.ts:write`. Write order, the allow-lists, the persisted shapes and the writers are unchanged.
- **Diff identity.** The brief's hash prefix `B8184343C9B9DE6B` reproduces with PowerShell (`git diff df95629ab | Out-String`, UTF-8, SHA-256). The same diff piped through sha256sum in Git Bash gives `e927eaa3ffdecc3a`; this is the same encoding difference as in round 1. The diff was byte-identical at the start and the end of my review: 40 paths, +2840/-51.
- **No SUBSTANTIVE finding remains.** Non-blocking notes follow.

## Findings

None SUBSTANTIVE.

### Round 1 items: disposition

| Item | Status | Evidence |
|---|---|---|
| F1 empty enum value | CLOSED | `irisOwnedTools.ts`: `theme: { type: 'string', description: THEME_DESCRIPTION }`. Grep of `src` for an enum literal starting with `''` or `""`: 0 matches. The remaining `enum: [...X]` spreads in `src` are not built from `IRIS_THEME_OPTIONS`. E6-T-ENUM passes on this tree and fails on mutant M1, the pre-fix line restored byte for byte: `expected [ Array(1) ] to deeply equal []`. The closure condition is met. |
| Parse-time check kept | CONFIRMED | `irisSettingsProposal.ts:scalarAllowed`, case `theme`, still checks `IRIS_THEME_OPTIONS.includes(value)`. It is called from `parseSettingsArgs` and from the apply block (`settingsRefused`). `irisCardLive.ts:rebuildOwned` rebuilds every Apply proposal through `parseSettingsArgs`. Mutant M2 (theme accepts any string) is killed by two S-T5 tests. |
| E1 final newlines | CLOSED | `appDataAdmit.ts`, `appDataResolve.ts`, `irisCardApplyLoad.test.ts` and `irisCardsCompat.test.ts` each end in `\r\n`, with CR count = LF count (403/122/88/279). The new files written in this round are LF throughout, consistent within each file. |
| E2 G-T3 title | CLOSED | The title now names the Discard, and the body applies a real settings card. The fp comes from `parseSettingsArgs` → `snapshotSettings` → `ownedFpOf`, run through `applyHybridCard` with `applyOwnedCard` mocked. The test asserts `ownedApply 1`, `moduleListOps 0` and `personaList 0`, as round 1 asked. |
| E3 PR labels | CLOSED | `appDataPersona.test.ts`: list PR-T1, read PR-T2, unregistered PR-T3, redaction PR-T4, resolver PR-T5. These match PLAN-E6-r4's table. |
| E4 persona read-back | CLOSED (logging) | `write()` now logs `console.error` when `editPersona` returns false. The case is unreachable after block (a), as round 1 noted, and no test asserts the log. Acceptable for an editorial item. |
| N1 owned `isLive` | CLOSED | E6-T-LIVE starts a utility run for `c1` inside the injected load and expects `{kind:'ignored'}`, the card still pending and `temperature` still 80. The run is aborted in `afterEach`. My mutant M3 (`if (!context.isLive())` → `if (false)`) is killed by exactly this test. |

### Non-blocking improvements

- **NB1 (advisory).** Mutant M4 (the apply-block `scalarAllowed` re-check disabled) survives `irisOwnedSettings` (39/39). This gap existed before this round, and the remediation did not create it. While Apply always rebuilds through `parseSettingsArgs` (`rebuildOwned`), the block re-check cannot change behavior, so M4 is equivalent in reachable state. Benefit of a test (call `applyOwnedCard` directly with a hand-built proposal holding `theme: 'other'` and expect `ignored`, values untouched): it pins the defense in depth if a future path builds proposals without parse. Cost: one test.
- **N2 to N5** from round 1 are still unaddressed and stay optional. The remediation report says so.

## Maintainer questions

None.

## Rebuttals from the previous round

None. The remediation adopted every round 1 item, and the orchestrator's F1 decision was implemented as stated.

## Changed contracts after remediation

- **Security boundary.** The write allow-list, the toggle rule, the generic refusal and the persona read limits are untouched by this round: the r1→r2 diff delta has 186 lines, read in full. Dropping `enum` widens only what the model may send. A value outside `IRIS_THEME_OPTIONS` is refused at propose, at read (rebuild) and in the apply block. Mutant M2 confirms the parse check is tested.
- **Persisted read, write and GC.** There is no change to `irisCards.ts`, the targets or the stored args. The stored `theme` value set is unchanged.
- **Dirty dependencies.** The writers are unchanged (`DBState.db` proxy assignment, `setModuleGlobal`, `editPersona`). The new branch only logs on a false return. The order (load → isLive → refused → stale → decide → write → readBack) is unchanged, and E6-T-LIVE now pins the `isLive` step.

## Evidence

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/irise6`, base `df95629ab`, uncommitted tree with 40 paths, PowerShell diff hash prefix `B8184343C9B9DE6B`. The worktree has its own `node_modules`: svelte 5.61.1, vitest 4.1.12, the repository's `vitest.config.ts` with the proxy patch. Host: Windows 11, Node.

**Host load.** About 40 to 100 `node -e for(;;);` busy-loop processes from another session (parent PID 36808, not mine and not touched) ran throughout this review. Timeouts in my runs come from host load.

1. **Targeted run in the worktree (execution).**
   - Command: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vitest/vitest.mjs run` on 11 files:
     - irisModuleToggleOracle, irisOwnedSettings, irisOwnedPersona, appDataPersona, IrisOwnedCard, irisCardSink, irisCardApplyLoad, toolCapability, irisCardsCompat, IrisTurnCards, advertisedForAppData.
     - Twelfth argument: localeParity, passed at a wrong path. It matched nothing and is covered by item 2.
   - Result: 10 files passed, 177/178 tests. The 1 failure is toolCapability TS-5 "every tool a real client lists…", a test timeout at 60 s.
   - Output: `targeted.txt`.
2. **toolCapability and localeParity rerun (execution).**
   - localeParity: passed.
   - TS-5: timed out again at 60 s.
   - Output: `targeted2.txt`.
3. **TS-5 load control (execution, `-t` filter, scratch copies).** TS-5 passes on both snapshots, and its time follows host load rather than the snapshot:

   | Run | Snapshot | Test time | Output |
   |---|---|---|---|
   | 1 | r2 | 47 s | `ts5-r2.txt` |
   | 2 | r1 | about 9 s | `ts5-r1snapshot.txt` |
   | 3 (back to back with 4) | r1 | 51 s | `ts5-r1b.txt` |
   | 4 (back to back with 3) | r2 | 10 s | `ts5-r2b.txt` |

   The r1→r2 delta does not touch `toolCapability.test.ts` or anything it reads besides a description string. **Conclusion: a load timeout, not a regression.** The remediation report saw the same class of timeouts.
4. **`pnpm check` equivalent (execution).**
   - Command: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree.
   - Result: `COMPLETED 12433 FILES 0 ERRORS 9 WARNINGS`, the same as round 1.
   - Output: `check.txt`.
5. **Reviewer mutants (execution, scratch copy `w/` only, each file restored).** Runner `runmut.mjs`, output `mut-out.txt`.

   | Mutant | Result |
   |---|---|
   | B0 baseline | 53/54. The 1 failure is E5-T21 in irisCardApplyLoad, timed out at 20 s under load. That file passed in the worktree run (item 1). |
   | M1 pre-fix schema (theme `enum: [...IRIS_THEME_OPTIONS]` restored) | killed: E6-T-ENUM and the new S-T5 test. **F1 RED confirmed.** |
   | M2 `scalarAllowed` theme accepts any string | killed: 2 S-T5 tests |
   | M3 `applyOwnedCard` skips `isLive` | killed: E6-T-LIVE. **N1 confirmed.** |
   | M4 apply-block `scalarAllowed` re-check disabled | SURVIVES (39/39). Equivalent under the rebuild invariant; see NB1 |

6. **Source checks (reasoning).**
   - r1→r2 diff delta (`r1-to-r2.diff`, 186 lines) read in full.
   - `advertisedFor.ts` maps `hybridIrisTools()` to `mcpURL: IRIS_URL` (`'internal:iris'`), so the walk test covers the whole set.
   - `irisCardLive.ts:rebuildOwned` parses before snapshotting.
   - `irisOwnedApply.ts` order and the E4 branch.
   - Line-ending byte counts (E1).
7. **Not re-run.** I did not re-run the full suite (PR CI is the full run, MC-2014). Round 1's accepted results are carried forward unchanged.

## Artifacts (outside the repository)

- `C:/Users/yor42/AppData/Local/Temp/irise6/g2a-r2.md` (this file)
- `C:/Users/yor42/AppData/Local/Temp/irise6-g2a2-scratch/`:
  - diffs: `full.diff`, `full2.diff`, `r1-to-r2.diff`
  - test outputs: `targeted.txt`, `targeted2.txt`, `ts5-r2.txt`, `ts5-r1snapshot.txt`, `ts5-r1b.txt`, `ts5-r2b.txt`
  - check and mutants: `check.txt`, `mut-out.txt`, `runmut.mjs`
  - working copies: `w/` (scratch copy of `src`, `patches` and configs, with a `node_modules` junction to the worktree), `vitecache/`
- I ran the round 1 scratch copy `irise6-g2a-scratch/w` as a control and did not modify it.
- The worktree was not modified: 40 paths, and the diff is byte-identical before and after. There were no git or index writes.
