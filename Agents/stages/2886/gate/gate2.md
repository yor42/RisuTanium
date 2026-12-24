[EDITORIAL]

# Gate 2, round 1: #2886 slow-plugin notice becomes opt-in

Snapshot: worktree `slownotice`, uncommitted tree against de795f4d7 (27 tracked files, including the 7 locales) plus untracked `Agents/mc/slownotice.md`. Plan: plan-v1 as amended by checklist C1 to C5.

## Summary
- The behavior is accepted. I found no defect in the off/on handling, the wiring, the two screens, the backup paths or the strings.
- One EDITORIAL finding (F1): two doc comments in `pluginWatchdog.ts` misstate when RESUME is sent. This is a comment-only fix; no new gate or test run is needed.
- One record item is open for the orchestrator: the MC-9892 follow-up issue.
- No Maintainer questions and no new-risk holds.

## Findings

### F1. EDITORIAL, fix the wording in this PR: `HeartbeatOptions` comments in `src/ts/plugins/apiV3/pluginWatchdog.ts`
- `isOn` says "while false nothing is sent or reported". `resume()` does not check `isOn`: with the switch off, a return from the background still calls `onResume`, and the host posts `HEARTBEAT_RESUME`. The plan accepts that behavior as a known limitation, so only the comment is wrong. "No ping is sent and nothing is reported" would be true.
- `onResume` still says only "Called when the page came back from the background". It is now also called on the first tick after the switch turns on.
- Closure: both comments match those two facts. No behavior change.

## Open item for the orchestrator (not a finding against the code)
- plan-v1 asked for MC-9892's undelivered "Stop for this session" action to be recorded as deferred, with its follow-up issue number. `Agents/mc/slownotice.md` only lists MC-9892 as related. My search of open issues for that action returned only #2886. Give it a disposition (issue or PR leftover line) before closeout.

## Non-blocking improvements (advisory)
- `databaseRapidCbsDefault.test.ts`: the comment "reproducer: red against a load default that writes the key" now also covers `pluginSlowNotice`. For that key the test passes on the base, so it is a guard. impl.md labels it correctly.
- Korean and Japanese `slowWarning` do not name what can be switched off (carried from Gate 1). With a warning switch on the same page they read a little ambiguously. Optional.

## Checklist against the diff
| Item | Result |
|---|---|
| C1 | Met. Silent delete beside `irisEnabled`, no default, not in `SETTINGS_FIELDS`, nothing shown while off |
| C2 | Met. Both page-wide input queries use `listBox`; a missing box would throw, not pass |
| C3 | Met. `pluginMetaAllowedKeys.test.ts` reads the real list from source |
| C4 | Met. `PluginSettings.valueNames` is unchanged and passes |
| C5 | Met. The stored `true` is asserted before the import |

## What I checked

**Heartbeat, by reading and against the real guest script.** I appended 35 probe cases in memory to `factory.resumeStall.test.ts`, which runs the shipped guest script against the real `SandboxHost` in jsdom. All passed:
- Never on, 8 s stall, then on: no event. A new 5.5 s block then warns.
- Stall while off, then on again, at 16 timer phases: no event.
- Off for 60 s, then on, then a 5.5 s block, at 16 phases: it warns.
- Background and return while off, then on: no event.
- Turned on, then backgrounded before the first tick: no event.

By reading: a late pong for a dropped ping fails the sequence check. The 20 s suspend gap is still tracked while off. A guest that was never pinged ignores RESUME. The getter reads `DBState.db` on every call, so replacing the database is handled. `v3.svelte.ts` is the only non-test caller. The payload cap code is not in the diff.

**Backup and persistence.** `exportCopyOf` has one caller, and the delete acts on the copy (mutant G13 confirms the page's own value is protected). The full `.rtb`, settings-only `.rtb` and `.bin` import behaviors match MC-16211 and have tests. No load default is written. Sync carrying the field was not re-traced; it is inherited from sizing.

**Screens.** Both use the shared `CheckInput` with an accessible name, show on only for a stored `true`, and write nothing on mount. The new screen's row is at least 44 px high.

**Strings.** Checked against the ui-copy review questions. `Warn when a plugin is slow` is self-explanatory and adds no help text or caveat. All 7 locales carry the key with the same meaning, no interpolation is involved, and CRLF is kept in every changed file. `localeParity` now passes; impl.md's 7 failures predate the translator.

**Types.** By reading only. I found no mismatch in the app or test changes. CI must confirm with `pnpm check`.

**MC entries.** MC-16210's quote matches sizing.md, and the issue text supports it. MC-16211 and MC-16212 match the two questions and answers in the context copied to me. The full option text cited in MC-16211 was not available to me. Kinds and the notes "not the maintainer's words" are used correctly.

## Test runs (all `node node_modules/vitest/vitest.mjs run ... --maxWorkers=2`)
| Files | Result |
|---|---|
| v3.lifecycle, pluginWatchdog, factory.resumeStall, pluginMetaAllowedKeys, databaseRapidCbsDefault | 92 passed |
| exportIrisHistory, binImportAssistants, rtbRapidCbsRoundTrip, settingsExcludesRapidCbs | 58 passed |
| PluginsShellPage, PluginSettings sharedFixes, v21, names, valueNames | 67 passed |
| localeParity, schemeClasses, schemeHostCensus, settingsParts, factory.watchdog | 81 passed |

## My mutants (different from the implementer's; each logged as applied)
| Mutant | Result |
|---|---|
| G1 RESUME sent after the ping | killed (T2c, T3a) |
| G2 "was off" never cleared, RESUME every tick | killed (T2c, T3b) |
| G3 pong while off does not mark "was off" | survived, see below |
| G4 off check placed before the clock-gap bookkeeping | survived, see below |
| G5 `SandboxHost` drops the fourth argument | killed (T1a, T1c) |
| G6 `SandboxHost` captures the switch at start | killed (T1c, T3a) |
| G7 missing `isOn` treated as off | killed (7 existing tests) |
| G8 `.bin` writes `false` instead of deleting | killed (T4) |
| G9, G10 a click always writes `true` (new, legacy) | killed (T9, T10) |
| G11, G12 the box ignores a stored `true` (new, legacy) | killed (T9, T10) |
| G13 export also deletes the page's own value | killed (T4) |

The two survivors do not need a new test, by reasoning:
- G3 matters only when the switch goes off and on inside one 1.5 s tick, and that pong has just reset the guest's stall measure.
- G4 would only discount the guest stall reported with the first answer after a long off period, which RESUME has just cleared.

## Evidence limits
- I did not rerun the tests on the base or the implementer's M1 to M12. I read his mutant config; it requires exactly one match per mutant and logs what it applied. The reproducers' red-on-base result rests on impl.md. My G5 mutant, which disconnects the switch, independently turns T1a and T1c red on the intended assertions.
- `factory.bridge` was not rerun; its code is not in the diff.
- jsdom and happy-dom only; nothing was shown on an Android WebView. No `pnpm`, type check or build was run, as instructed.

## Artifacts
- This file.
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/slownotice/scratch/g2/`: `cfg.mjs`, `probe.txt`, `run.sh`, `out.txt`, `applied.log`, and one log per mutant (`G1.log` to `G13.log`, `P.log`).
- No repository file was written.

# Editorial closure check (after round 1): F1 CLOSED

Scope: comment changes made after the review above. No tests were run, and Gate 2 was not reopened.

- **Files changed since the review:** by modification time, only `src/ts/plugins/apiV3/pluginWatchdog.ts` and `src/ts/storage/tests/databaseRapidCbsDefault.test.ts` under `src`, `Agents` and `docs`. HEAD is still de795f4d7 and nothing is staged.
- **Comments only:** I compared both files' current diffs against de795f4d7 with the diffs I reviewed. Every code line is the same; only comment lines differ.
- **`onResume` comment, correct:** `resume()` calls it on a return from the background, and `tick` calls it once on the first tick after `isOn` turns true again. The guest's RESUME handler clears its stall measure in both cases.
- **`isOn` comment, correct:** `tick` and `pong` read it. While it is false, both return before any ping or event. `resume()` does not read it and still calls `onResume`, as the comment now says. A missing `isOn` counts as on.
- **`databaseRapidCbsDefault.test.ts` comment, correct:** it states the invariant the test asserts for both keys and no longer calls the test a reproducer.

Findings open: none. The MC-9892 follow-up record item above is unchanged by this check.
