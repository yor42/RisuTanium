STATUS: IMPLEMENTED, tests and pnpm check green (not independently reviewed)

# B-1a (#2301) implementation report, impl1

Worktree `C:\Projects\RisuAI\.claude\worktrees\b1a`, branch `claude/b1a`, HEAD `24e49c2d1` (plan snapshot `f220055ca` plus two merges). No git write. One environment action outside the named files: a `node_modules` junction to `C:\Projects\RisuAI\node_modules` (git-ignored, as in the other worktrees), needed to run vitest and svelte-check.

## Files changed (CRLF everywhere; new files converted to CRLF at the end)
New production (lines): `schedules/scheduleRunRule.ts` 76, `scheduleLedger.ts` 218, `scheduleClaimRegistry.ts` 162, `scheduleClaimPort.ts` 371, `request/requestTarget.ts` 53.
New tests (lines): `scheduleRunRule` 130, `scheduleRunHash` 102, `scheduleLedger` 164, `scheduleClaimPort` 853, `scheduleClaimRelease` 296, `scheduleModuleGraph` 58, `scheduleOwner` 63, `request/requestTarget.test.ts` 123, `request/requestTarget.request.test.ts` 205.
Edited (diff stat): `scheduleActions.ts` +4/-3, `scheduleState.ts` +51/-1 (one export, header comment), `scheduleRestoreClear.ts` +25/-4, `request.ts` +9/-8, `tests/scheduleList.test.ts` +12/-1 (T1c row and T1d row), `tests/scheduleStore.svelte.test.ts` +7/-1 (F5 row).

## Plan items and where they are
- S1 rule: `scheduleRunRule.ts` `runRule` (weekly 0-6 distinct, MC-13523; once needs a real calendar date; extras never inert; never throws). Table: `scheduleActions.ts` holds `run` only (frozen, null prototype); `remind` inert.
- S1 identity: `requestTarget.ts` `requestTargetIdentity` (`{aiModel, internalID, format, url, usageKey}`); `request.ts` computes it once before the reverse_proxy branch, both branches and `replyUsageModelKey` read it; branch structure, `leaseArgKey` order and `targ.modelInfo` writes kept; `usageModelKey` read moved before the key leases (F10). `request.ts` keeps `customURL = target.url ?? ''` (proxy) and `?? undefined` (xcustom) so the null of other routes never reaches it.
- S1 ledger: `scheduleLedger.ts` (no value imports): `ScheduleOwner`, `ownersEqual`, `classifyClaim` (5 classes), `readRunEntry` (shape only), `capsOf` (B3.7 defaults and ranges, floor/clamp, MC-13524), `dayOf` (E4 shape), `localDayKey`, `rollDay`, `claimKey`, record helpers. E8 stated in the file header (`claimed` is run-only).
- S2 helper: `scheduleState.ts` `updateScheduleState(decide, refusals, after?, onEnd?)`. `chain`, `sealed`, `decode`, `copyOwn`, `putState` stay private. Writer, state-file version and hook contracts untouched.
- S2 registry: `scheduleClaimRegistry.ts` (`granted`, `inFlight`, `abortScheduledRunsForRestore`, `convertStrandedClaims`, `setStrandedClaimListener`, `pageScheduleOwner` with lazy transport import and `crypto.getRandomValues`, `resetScheduleClaimsForTests`).
- S2 port: `scheduleClaimPort.ts` (`claim`, `noteAttempt`, `settle`, `recordOutcome`, `resolveAbandonedClaims`, `caps`, `createStateFileClaimPort`).
- S3: `scheduleRestoreClear.ts` `disarmSchedulesForRestore`: clear queued and sealed first, abort next, composed `release` lifts the seal synchronously then enqueues the conversion; `ok:false` enqueues the conversion and returns the result unchanged.

## Editorials
- E1: documented in the port header ("settle carries the tokens of the attempt no noteAttempt has carried"). The port adds whatever `decide` returns, so no port-level mutant can exist for "settle re-adds attempt n-1"; the T6b row "a noteAttempt that reaches the tokens cap ... the settle then adds none" pins that a settle returning 0 leaves `day.tokens` at the value the refused noteAttempt wrote. The caller obligation stays with B-1b.
- E2: I10/Risks wording is a PLAN edit (not in my write set): add to Risks "tokens of an attempt whose write is refused are not counted; at most one attempt per run, on a restore or a malformed day".
- E3: `settle` leaves `inFlight` through `onEnd` on every end, `granted` only after a successful write; tests "a failed write after decide ..." (`failWrite`) and "a decide that throws".
- E4: `dayOf`; T5 rows (null, array, scalar, loose date, negative/fractional/infinite runs, negative/NaN tokens, `1e400`); mutant E4 killed. Risks line about a clock moved back across midnight is a PLAN edit.
- E5: one T6 row per seal point for claim (start: `reads` unchanged; after read: held read; after write: T6a) and for noteAttempt (after read, after write); settle (start, after read). Mutants MA9a, MA9b, MA40, MA45, MA49b below.
- E6: UI follow-up carries 2280 G2 F2 and 2280 PLAN R5: PLAN/handoff text for the orchestrator.
- E7: `newEntry` in the port: new `prior` = converted entry without its own `prior`; an earlier readable `prior` is returned in `reports` first and replaced (test "an earlier prior is returned in the reports ... never nested").
- E8: `scheduleLedger.ts` header.
- E9: port header; tests assert refusals leave bytes unchanged, and the post-write `sealed` and `cap-tokens` answers keep what they wrote.

## Deviations from the plan, with reasons
1. `updateScheduleState` has a 4th optional parameter `onEnd` (runs in a `finally` inside the step). Reason: settle's ticket must leave `inFlight` at the end of the step on every path, including pre-read refusals and throws, which `decide`/`after` cannot reach; leaving it to a `finally` in the caller runs a few microtasks after the step and could let a queued conversion see the ticket still in flight. Smallest coherent addition; still one export.
2. `updateScheduleState` itself also refuses to write while sealed (`next !== null && !sealed`) in addition to the claim's own `sealedNow` check; defence in depth. MA9b is therefore killed only by removing both (mutant defined that way).
3. Result shapes the plan left open: `claim` always returns `reports` (empty on refusals); `noteAttempt` refusals `stale|day-unreadable|cap-tokens|sealed|unsupported|unreadable|failed`; `settle` returns `{ok:true}` or `{ok:false, reason: sealed|unsupported|unreadable|failed|unowned|declined}`; `resolveAbandonedClaims` and `caps` return `{ok, ...}` unions. A non-object `ledger` answers `unreadable` for claim/recordOutcome/resolve, and `stale` for noteAttempt.
4. `recordOutcome` applies only the ledger rules (no switch, arm, `future`, grace, day, caps), as the plan words it.
5. Conversions in the registry use `Date.now()` for `at` (the port uses the injected `now`); a listener report carries that `at`.
6. strictNullChecks is off in this repo: negative discriminant narrowing (`if (!x.ok)`) does not narrow, so a few spots use `=== false`.
7. Not mutated: MA10 (pre-step read, MB11): AS1 (two concurrent claims, one grant) and "the read is inside the locked step" pass today but I did not build the pre-read mutant. Everything else in the plan's mutant list was run.

## Test commands and counts (vitest 4.1.12, node, from the worktree via `node node_modules/vitest/vitest.mjs run ...`; pnpm absent through the junction)
- Final run: schedules dir (12 files) + `request/requestTarget*` + T10 suites (`binImportConsentBoot`, `binImportConsentPage`, `restoreClearsScheduleArms`, `storeRestore.svelte`, `catalogModels.request`, `providerOptions.request`, `secretRefProviders`, `request/usageCapture`, `recoveryController`, `usage/usageCapture`): 24 files, 723 tests passed, 0 failed. Output: `final-tests.txt`.
- Stage runs: S1 schedule dir + requestTarget files 124 then 291 passed; S2 port 74 then growing to 273 in the schedules dir; S3 release 12.
- T4 compatibility guard: `requestTarget.request.test.ts` run against `HEAD:request.ts` (request.ts temporarily restored in place, then put back): 8 passed, so the literal half passes on base and after.
- `pnpm check` equivalent: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`: exit 0, `COMPLETED 11733 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; the 9 warnings are pre-existing (six `*.svelte` test fixtures and three tsconfig overwrite notes), none in files I touched.

## Red-before-green: scratch mutants (in-place temporary edits, restored by the script; script and output `mutants.mjs`, `mutants-out.txt` in this folder)
Every mutant failed at least one repository test (KILLED), except as noted. Test set per mutant: whole schedules dir (identity mutants: `requestTarget.test`, `scheduleRunHash.test`, `requestTarget.request.test`).
MA1, MA2, MA3, MA42 (rule); MA4, MA5, MA6, MA7, MA8 (identity); MA9a (start seal: `reads` unchanged assertion), MA9b (after-read seal, both guards removed), MA11, MA12, MA13, MA14, MA15, MA16a/b/c, MA17, MA18, MA19a/b/c, MA20, MA41, MA43 (claim); MA40, MA44, MA45 (seal across the write, killed by T6a); MA46, MA47, MA48, MA49a, MA49b (tokens); MA21, MA22, MA23, MA24, MA25, MA26 (owner); MA27, MA28, MA29 (await before decide, killed by the "bytes getter queues a seal" row), MA30 (CAS); MA31, MA32, MA33, MA34a, MA34b, MA35, MA36 (release; MA32 first survived, then I added the row "a seal that arrives while the conversion reads keeps the claim and reports nothing until the next lift" and it is killed); MA37, MA38, MA39, E4-negative-runs. 55 mutants, 55 killed after the MA32 fix. The E1 "settle re-adds attempt n-1" mutant cannot exist in the port (see E1).
Gate 2 observation requested by the plan: T6a "the claim answers sealed, aborts nothing, is not in flight, and one release converts it once" fails against MA40 and MA44 (1 failure each).

## `git status --short` (end)
```
 M src/ts/process/request/request.ts
 M src/ts/process/utility/schedules/scheduleActions.ts
 M src/ts/process/utility/schedules/scheduleRestoreClear.ts
 M src/ts/process/utility/schedules/scheduleState.ts
 M src/ts/process/utility/schedules/tests/scheduleList.test.ts
 M src/ts/process/utility/schedules/tests/scheduleStore.svelte.test.ts
?? Agents/mc/b1a.md
?? Agents/stages/2301/
?? src/ts/process/request/requestTarget.request.test.ts
?? src/ts/process/request/requestTarget.test.ts
?? src/ts/process/request/requestTarget.ts
?? src/ts/process/utility/schedules/scheduleClaimPort.ts
?? src/ts/process/utility/schedules/scheduleClaimRegistry.ts
?? src/ts/process/utility/schedules/scheduleLedger.ts
?? src/ts/process/utility/schedules/scheduleRunRule.ts
?? src/ts/process/utility/schedules/tests/scheduleClaimPort.test.ts
?? src/ts/process/utility/schedules/tests/scheduleClaimRelease.test.ts
?? src/ts/process/utility/schedules/tests/scheduleLedger.test.ts
?? src/ts/process/utility/schedules/tests/scheduleModuleGraph.test.ts
?? src/ts/process/utility/schedules/tests/scheduleOwner.test.ts
?? src/ts/process/utility/schedules/tests/scheduleRunHash.test.ts
?? src/ts/process/utility/schedules/tests/scheduleRunRule.test.ts
```
`git diff --stat` shows only the six edited files above, and CRLF counts of all edited files equal their LF counts.

## Open items for the orchestrator
- PLAN-text edits not in my write set: E2 and E4 Risks lines, E6 carry-forwards in O3.
- Persisted-format and seal/commit-order contracts changed (CC1-CC6): Gate 2 goes to `opus-reviewer` per the plan.
- Accepted limitation unchanged: R8 (`flushed:false` counts as written with a warning).
- Amendment requests: none.

## Gate 2 remediation (orchestrator record, 2026-12-19)

The coder's remediation run was cut off by a container restart before it reported, so the orchestrator checked the result directly. All seven fixes from `g2-r1.md` are in the tree:
- E-1: the `requestTarget.ts` doc and test name now read "as the request path has always sent it".
- E-2: the `scheduleState.ts` header names `recordOutcome`.
- E-3: the `scheduleClaimPort.ts` header says "for `claim` and `noteAttempt` also after the write".
- E-4: the after-read settle test calls `release()` and asserts exactly one `failed: interrupted` report.
- E-5: added rows "a claim at exactly the arm instant is granted" and "a noteAttempt that lands exactly on the tokens cap answers cap-tokens".
- E-6: `resolveAbandonedClaims` asserts `sealed`.
- E-7: no `Record<string, any>` remains.

The orchestrator ran the mutants in place in `scheduleClaimPort.ts`, then restored the file byte for byte:
- G-M2 (`>=` to `>`): killed, 1 failed.
- G-M3 (`<` to `<=`): killed, 1 failed.
- G-M5 (`if (true) dropGranted`): killed, 2 failed.
