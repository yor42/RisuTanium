STATUS: DONE (stage 3 of #2824 built, targeted tests pass, 12 mutants killed; not type-checked, no independent review)

## Summary
- A scheduled run now uses a picked sign-in server: bearer source built from the record's stored address, reasons named from the source's outcome, card box unlocked.
- Nothing committed. Nothing written outside the named files.
- Caveat (checklist 9): the existing handshake `console.log` in `mcplib` prints the server address. This stage does not add it and did not change it (file not in scope). See Open items 1.
- `Agents/stages/2824/mutants-2.md` is untracked in the worktree. It is not mine and I did not touch it.

## Checklist
1. Done. `recordReason` answers only `removed`, `program`, `changed` or null. `bearerFor(row.id, rawUrl)` is called right before `createLibraryTransport`, with `access.rawUrl`. Pick, hash check and arm reads are unchanged. A test with a non-normalised stored address proves the binding check holds (the mutant that passes `access.url` fails it).
2. Done. `notedBearer` writes `row.signIn` on every outcome: `sign-in`, `unreachable` (`retry`), `key-missing` (`secret-unavailable`), null on a token. Listing and `call` reset it and use `row.signIn ?? credentialReason(...)`. The listing budget still gives `timed-out`. No after-abort guard. A test shows a note from an earlier ping does not name a later call. `key-missing` cannot arise on a Node runner page as the key store stands (a sealed value reads as empty there, so `sign-in`); the mapping is tested with a mocked key read.
3. Done. `oauth: 'off'` unchanged. A server with its own header or bearer slot gets a null source (`oauthBoundShape`), and the T19 and T29 tests still pass.
4. Done. No `locked` or `disabled`; `isTicked` and `isChanged` use the definition hash for every row; the note shows only for a bound sign-in whose refresh slot holds no key.
5. Done. "Needs a sign-in. Runs go on without this server until you sign in to it in the server library." Checked against ui-copy: states outcome and remedy, matches the wording of `cardExternalKeyMissing`, uses the term "server library", straight quotes. The 7 other locales still carry the old text (translator). `localeParity` passed.
6. Done. `mcpTokens: 1` added to the exact `/api/caps` object in both tests; `toEqual` kept.
7. Done. R1 to R7 (R1 replaces T20), C1 to C3 (replace the two sign-in card tests), E1, E3; E2 kept. Extra tests: R1 with a non-normalised address, R2 with an empty slot, R3 mid-run expiry and budget, `key-missing`, the stale note, R4 with a cached token. Base results below.
8. Done, table below.
9. No token or secret in the report, a notice or the console (R5). No address or id in the report or in `console.warn` and `console.error`. `console.log` shows the address through the existing `mcplib` handshake line. No notice is added by this stage.

## Files changed (worktree, uncommitted)
- `src/ts/process/utility/schedules/runServices.ts`
- `src/lib/Utility/ScheduleRunServices.svelte`
- `src/lang/en.ts` (`cardExternalSignIn` only)
- `server/node/readme.md` (the run sentence only: "that needs a sign-in nobody has completed or one that has ended")
- `src/ts/process/utility/schedules/tests/runServices.svelte.test.ts`
- `src/lib/Utility/ScheduleRunCard.svelte.test.ts`
- `src/ts/storage/tests/nodeOAuthScheduled.test.ts`: E1, E3, and mocks its new imports need (`util`, `alert`, a partial `tauriByteTransport`)
- `src/ts/storage/tests/oauthFakeProvider.ts`: `ProviderHit.body`, so the same fake can answer as an MCP server
- `src/ts/storage/tests/nodeGuardedRoutes.test.ts`, `nodeListPrefix.test.ts`
- `runServicesRig.ts`: not changed.

Line endings kept (CRLF in the working tree; `oauthFakeProvider.ts` stays LF as it was). No pre-existing uncommitted edits in these files at start.

## Verification
All runs: `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`. Logs in `...\runneroauth\s3\`.

| Run | Files | Exit | Result |
|---|---|---|---|
| run6.log (worktree) | runServices, ScheduleRunCard, nodeOAuthScheduled | 0 | 3 files, 153 tests passed |
| guards.log (worktree, final tree) | runServices, schedRunHeader, nodeRunnerRun, nodeRunnerResume, nodeRunnerPause, ScheduleRunCard, ScheduledReplyServices, unattendedServices, gateBypassInventory, mcpWriterInventory, nodeCaps, nodeMcpTokens, nodeRunnerBackstop, nodeOAuthScheduled, nodeGuardedRoutes, nodeListPrefix, mcpOAuthNode, localeParity | 1 | 635 passed, 1 failed: gateBypassInventory "(g) the approvals writers ..." timed out at 20 s on a loaded machine |
| gate.log (rerun) | gateBypassInventory, `--testTimeout=120000` | 0 | 22 passed |

Not run: `pnpm check`, build, full suite (per brief). Not verified: a real provider, a real browser, a real runner page.

## Base failures (scratch copy of 98adb4fd9 with the new tests)
| Test | Result on base | As the plan names |
|---|---|---|
| R1 (listed and called) | no tool offered; diagnostic print: reason `sign-in`, 0 requests to the server, 0 token requests | yes |
| R1 (non-normalised address) | no tool offered | yes (same defect) |
| C1 | the box is disabled | yes |
| E1 | first run: no tools, reason `sign-in` | yes |
| E2 (re-checked after its file's mocks changed) | second page: `auth-required` | yes |

## Mutants (scratch copy `s3\m`; unmutated baseline there: 153 passed)
| Mutant | Killed by |
|---|---|
| ignore the noted reason | R2 (ended, refused, empty slot), R3 renewal after 401, key-missing (5 failed) |
| map `retry` to `sign-in` | R3 before listing, after 401, after expiry (3) |
| do not reset the note in `call` | stale-note test (1) |
| a token does not clear the note, and no reset | stale-note test (1) |
| unreadable secret as `sign-in` | key-missing test (1) |
| build no bearer | R1, R2, R3, R4, R6, R7, E1, E3 and others (19) |
| bearer from the normalised address | R1 non-normalised address (1) |
| `recordReason` answers `sign-in` again | R1 to R7, E1, E3 (18) |
| keep the old lock in the card (note and lock by binding) | C1, C3 (2) |
| lock while the note shows | C3 (1) |
| show the note for a signed-in server | C1, C3 (2) |
| `isTicked` without the hash | C2 and two existing changed-definition tests (3) |

No mutant survived. One background batch was stopped at the tool's 30 minute limit while waiting in the shared test queue; the two unfinished mutants were run again after restoring the copy. The scratch `node_modules` junctions are removed (as links); no process of mine is running.

## Open items (for the orchestrator; none blocks by my reading)
1. The `mcplib` handshake `console.log` prints the server's address for every picked server (own-key ones too). If checklist 9 must hold for `console.log`, that needs an amendment for `src/ts/process/mcp/mcplib.ts`: drop the address from that line.
2. A pick removed while a call waits for a token sends nothing, but may answer `error` ("the server connection was closed") and keep the log entry, because `call` marks the call dispatched before `client.request`. The reason reads `turned-off`. R6 accepts `refused` or `error`.
3. On a legacy SSE server, if the token fails exactly while answering a ping inside an otherwise good call, the server is named and dropped. Rare; one line for the PR body at most.
4. Still pending for the PR: the 7 locales, the release-note line (MC-16802).

## Assumptions
- "The run sentence" in the readme means only the clause about a sign-in; the sentence about `/proxy-library` is left as is.
