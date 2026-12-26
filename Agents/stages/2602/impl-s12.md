AMENDMENT REQUESTED (stages 1 and 2 are implemented; one out-of-scope test line fails)

# #2602 stages 1 and 2 (server)

Worktree C:/Projects/RisuTanium/.claude/worktrees/pauseb3, branch claude/pauseb3, nothing committed. HEAD 83719e692; `git diff ccac28944 HEAD -- server src` was empty before the edits.

## Amendment needed
- File `src/ts/storage/tests/nodeOutboxToolOutcomes.test.ts`, test "the token is known to this build": it lists `KNOWN_NEEDS` in full.
- Failure: `expected [ 'tool-outcomes', ...(3) ] to deeply equal [ 'tool-outcomes', ...(2) ]`.
- Cause: the mandated `paused-run` token in `scheduleOutbox.cjs`.
- Smallest correction: the expected list becomes `['tool-outcomes', 'external-transfer', 'paused-call', 'paused-run']`. Not edited. PR CI fails until it is.

## Changes
- `server/node/schedulePauses.cjs`
  - strict check and rebuild of `pause.run` (`readRow`, `readRun`), own 16 KiB, request limit +16 KiB, group limit unchanged;
  - state `continuing` in `validEntry` (needs answer and claim);
  - claim of a Deny with a usable run; `proceed` (the `continue` route; `continue` is a reserved word); `again`;
  - `finish` with `body64` and `paused-run`; listing without `run`; header comment.
- `server/node/scheduleOutbox.cjs`: token `paused-run`.
- `server/node/server.cjs`: routes `continue` and `again` (runner key, recheck, revision transaction inside the store), finish limit = outbox's, `scheduleContinue: 1`, JSON 413 for `again` and `finish`.
- Tests: `schedulePausesServer.test.ts` (new blocks; P3 gains the two routes and the capability); `nodeGuardedRoutes.test.ts`, `nodeListPrefix.test.ts` (caps lists only).
- Fixtures (new): `tests/fixtures/pause016Entry.json` (1461 bytes), `pause016Record.json` (596 bytes, the header line).
  - Producer: real server, runner and page at HEAD (code of ccac28944) through `nodeRunnerPauseRig`, with a temporary test file that I created and removed afterwards.
  - Entry: answered `once`. Record: what that runner then landed. Synthetic content.

## Test ids
- T19a, T19b: covered. Against HEAD's three server files: `Tests 35 failed | 50 passed (85)` (routes, state, `run` check and capability missing). Server files then restored from a copy.
- Lost answers: claim repeat (today's P5), Deny claim no repeat, `continue` exists, `again` exists in every later state, directory-sync failure then repeat.
- A finish with the old claim after a stored `again`: refused, question kept. A restore generation change: `continuing` entry `dropped`.
- T27 (server part): a body without `paused-run` is refused (400).
- T20 (server part), class G: the two T20 tests pass on the base too.

## Mutants (each run on schedulePausesServer.test.ts, all killed, source restored)
| Mutant | Killing test |
|---|---|
| M7 limit 4 | "a fourth question is refused" (+ create with a fourth question) |
| M7 not checked on write | same two |
| M8 again keeps `expires` | "again asks under the same key with a new deadline" |
| M18 body from resuming | "a body is taken only from continuing and only with paused-run" |
| M18 body without token | same, and P11 |
| M18a broken run unreadable | "a stored run that is ... leaves the entry live" (3 rows) |
| extra: token unknown | 3 tests |
| extra: Deny claimed without run | "a stored run that is ...", "a Deny of such an entry is not claimed" |
| extra: listing keeps run | "a create stores the listed members of run only" |

## Commands (through lightrun.mjs, `--maxWorkers=2`)
- `vitest run schedulePausesServer.test.ts nodeGuardedRoutes.test.ts nodeListPrefix.test.ts`: exit 0, 200 passed.
- Importing tests (3 outbox test files, scheduledRunBootNode, scheduleToolReport, schedRunHeader, pauseWatch, pauseAnswer, nodeRunnerResume, nodeRunnerPause, nodeRunnerBoot): exit 1, 372 passed, 1 failed (the amendment above).
- Not run: `pnpm check`, build (not allowed by the coder rules; CI).
- CRLF kept in the edited files.

## Readings of the plan to confirm
1. `again` stores the pause rebuilt from the request, as create does. Unknown members of the old pause and run are not carried over; top-level entry members are. Answer, claim and continue keep everything.
2. "Usable run" for the Deny claim: known members well formed, any `asked` >= 1. On write `asked` is 1 to 3; create does not require 1.
3. `again` keeps `storedAt`; only `expires` is new.
4. A finish with `bodyBytes` 0 still ignores `body64`, as today.
5. A finish over the route limit answers the outbox's `schedule-outbox-too-large`; `again` answers `schedule-pause-too-large`.

## Open points for later stages
- **Stored format, decide before stage 4:** checklist 9 groups outside calls by tool and server when stored, and the string table shows "{count} calls". The plan's row shape has no count member, and the server's rebuild drops any member not in that shape. If the count is to be kept, the server needs the member (name not in the plan).
- T20 runner part (stage 10): the fixtures were made with the harness preset `gpt4o` and its arm hash. After the rig's default preset changes (stage 9), that test needs the option that selects this preset.
