STATUS: STAGE B WRITTEN, NOT COMPILED, NOT RUN

# #2346 stage B implementation report (Kotlin op and bridge)

Nothing here was compiled or run: this machine has no JDK or Gradle. The CI `android-jvm` job (`:app:testUniversalDebugUnitTest`) is the first execution. Every test below is DESIGNED, NOT DEMONSTRATED, and no Kotlin mutant was run. I checked the code only by reading it against `recordOutcome`, `settle`, `ownedRow`, `OpsKit`, `SchedKit` and `CountingLock`.

## Files changed (all CRLF before and after; CR count equals LF count in each)
All under `src-tauri/gen/android/app/src/`.
- `main/.../SchedClaims.kt`:
  - Constants `SCHED_CODE_ABSENT`, `SCHED_CODE_CHANGED`, `SCHED_CODE_BUSY` and `SCHED_REASON_BY_YOU`.
  - Sealed `ResolveByYouResult { Resolved, Already, Refused(code) }`.
  - `SchedClaims.resolveByYou(id, slotKey, slotAt, state, reason, now)`, placed after `recordOutcome`.
- `main/.../BridgeScope.kt`: `BridgeCommand.SchedResolveByYou`, the method name in the `schedCommand` op list, and the six-argument parse row in `schedOpCommand`.
- `main/.../SchedBridge.kt`: dispatch branch (an exhaustive `when` over `SchedCommand`), the `resolveByYou` handler and the header comment.
- Tests: `SchedClaimsTest.kt`, `SchedClaimsBridgeOpsTest.kt`, `SchedBridgeOpsParseTest.kt`, `SchedBridgeTest.kt`.

## Wire match with stage A
`schedResolveByYou` sends `resolveByYou` with args [instance, id, slot, slotAt, state, reason|null] and requires a boolean `already`.
- Kotlin parse: arg 0 instance (text, max `SCHED_INSTANCE_MAX`), 1 valid id, 2 slot key, 3 `whole(0..SCHED_MAX_AT)`, 4 state (text, max 32), 5 `optionalText(SCHED_REASON_MAX)`. Exactly 6 args.
- Success answers `{"ok":true,"already":false|true}`. A refusal answers `{"ok":false,"code":...}`.
- Codes: `not-owned`, `bad-state`, `claims-unreadable`, `install-lost`, `absent`, `resolved`, `busy`, `changed`, `io`.

## Op semantics (B1)
The whole op runs in one `lock.withLock` with at most one write. Checks, in order:
1. State is missed or skipped, and id, slot key and instant are valid, else `bad-state`.
2. `load(false)`: `Fail` gives its code, `NoFile` gives `absent`. The op creates no file.
3. Any row of the id with an unreadable slotAt or a greater slotAt gives `resolved` (`>`, so the target's own row passes).
4. No row at `claimKeyOf` gives `absent`.
5. Row is done with reason `by-you` gives `Already`, no write.
6. Row is `claimed` gives `busy`. It is never turned done, so the job's `settle` still finds `claimed`.
7. State or reason differs from the asked pair (null reason matches an absent reason) gives `changed`.
8. Set state `done`, reason `by-you`, `at = now`, remove `reported`, write. A write failure gives `io`.

The op reads no switch, due store or day, and writes no counter. The row owner, unknown members and all other rows stay.

## Amendment from the coordinator on `owner`
`recordOutcome` uses its `owner` only to stamp the new row and does not guard on it. So the op takes no `owner` parameter: this resolves the plan's B1 signature, which listed one. `SchedBridge` still requires `pageOwner(instance)` (`not-owned` otherwise) in the same store-lock hold, before the op. K9 still holds.

## Test map: which assertion kills which mutant
Mutants are named in PLAN.md. K8 is a guard that passes before and after. K11 is a guard plus a new row.

| id | test (file) | kills |
|---|---|---|
| K1 | `resolveByYouMarksTheMissedRowDoneByYouAndKeepsTheRest` (SchedClaimsTest) | MK2 with `>=`: the target's own row would answer `resolved`. Also catches a wrong state, reason, at or `reported` handling, a lost owner or unknown member, and a second write (the fs log must be exactly temp, rename, syncDir). |
| K2 | `resolveByYouTakesTheStoreLockOnceAndWritesInsideIt` | MK1 (drop lock): `takes` would be 0 or 2 and the write would see `isHeldByCurrentThread` false. |
| K3 | `aNewerRowOfTheIdMakesTheOlderSlotResolvedAndOnlyTheNewestIsMarked` | MK2 with no scan: S1 would not be `resolved`, and a write would appear (bytes and log asserted). Also kills dropping the unreadable-slotAt branch. |
| K4 | `resolveByYouRefusesAClaimedRowAndTheJobStillSettlesIt` | MK3 (drop busy): the claimed row would turn done or answer `changed`; `busy` is asserted and the job's `settle` must still succeed. |
| K5 | `resolveByYouRefusesAChangedOrAbsentRowAndBadInputAndWritesNothing`, `aNullReasonMatchesARowWithoutOne` | MK4 (drop the state/reason check): a `skipped` or other-reason call would write; `changed` and unchanged bytes are asserted. Also covers `absent` (no file, no row, other slot key, other id), `resolved` (lower slotAt), `bad-state` and `claims-unreadable`. |
| K6 | `aRepeatedResolveByYouAnswersAlreadyAndWritesNothing` | MK5 (drop Already): the repeat would answer `changed` (state is done). |
| K7 | `resolveByYouIgnoresTheSwitchAndLeavesTheDayAlone`, `resolveByYouDoesNotCreateADayMember` | MK6: a switch check would refuse with the switch off, and a day write would change the day bytes or add a member. |
| K8 | `aResolvedSlotCannotBeClaimedByTheJob` | Guard: `claim` of the slot answers `resolved`. |
| K9 | `resolveByYouIsForTheRegisteredPageAndAnswersAlreadyOnARepeat`, `resolveByYouTakesTheStoreLockOnceThroughTheBridge`, plus new rows in `withoutAnInstall...` and `everyNewOperationAnswersOtherWhenThereIsNoState` (SchedClaimsBridgeOpsTest) | MK7 (drop `pageOwner`): the unregistered and wrong-instance calls would not answer `not-owned`. Also covers the `already` false and true answers, pass-through of `changed` and `absent`, the row's owner, and one lock take. |
| K10 | `resolveByYouRowsAreBoundedPerPosition`, two new valid rows, and `resolveByYou` in the arity and nested, boolean and fraction tests (SchedBridgeOpsParseTest) | MK8 (wrong parse index): the two valid rows have distinct values per position (reason `paused` against state `skipped`), so a shifted index parses to a different command or is malformed. |
| K11 | `resolveByYou` row appended to `opCalls` (SchedBridgeTest) | Guard that the new op on an absent install answers `absent` and creates no file. The throwing-state test now includes it (`other` plus the fixed log code). |

## Open items and risks
- Because nothing was compiled or run, a CI failure from a typo, a type mismatch or a wrong expectation is possible. These are the points I checked only by reading:
  - the `kit.fs.failWrite` lambda used as a lock probe (K2);
  - the sorted member list in K1;
  - the expected answer indices `answered[12]` in `SchedBridgeTest`.
- `SCHED_CODE_RESOLVED` is shared with the claim and recordOutcome refusals. A caller reading `resolved` after a successful send reads it as "slot settled elsewhere" (AMEND N3).
- The `SchedBridgeOpsParseTest` rewrite of a local helper name was done by a text replace on the whole file; line endings were checked afterwards (192 and 192).
